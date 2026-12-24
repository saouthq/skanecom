import { afterAll, describe, expect, mock, test } from "bun:test";
import { strFromU8, unzipSync } from "fflate";

/* L'export entier (alpha, N067) : l'archive des données, celle des photos, et
   la réponse servie au commerçant comme à la console. */

const vraiFichiers = { ...(await import("@/lib/gestion/fichiers")) };
mock.module("@/lib/gestion/fichiers", () => ({ ...vraiFichiers, lireFichier: async (c: string) => (c.includes("perdue") ? null : new Uint8Array([1, 2, 3])) }));
const { archive, modeDEmploi, partiesDePhotos, tableEnCsv, toutExporter } = await import("@/lib/gestion/export-complet");
const { reponseExport } = await import("@/lib/gestion/export-serveur");
afterAll(() => { mock.module("@/lib/gestion/fichiers", () => vraiFichiers); });

const lis = async (r: Response | ReadableStream<Uint8Array>) => unzipSync(new Uint8Array(await new Response(r instanceof Response ? r.body : r).arrayBuffer()));
const REQ = new Request("https://gestion.test/gestion/maymar/export/tout");
const B = { id: "b1", slug: "maymar", nom: "Maymar" };

function base(o: { photos?: { chemin: string; nom: string }[]; total?: number; erreur?: { sur: string; hint?: string } } = {}) {
  const appels: [string, Record<string, unknown>][] = [];
  const rpc = async (nom: string, args: Record<string, unknown>) => {
    appels.push([nom, args]);
    if (o.erreur?.sur === nom) return { data: null, error: { message: "refusé", hint: o.erreur.hint } };
    const data = nom === "gestion_export_photos" ? { total: o.total ?? o.photos?.length ?? 0, photos: o.photos ?? [] }
      : nom === "gestion_export_catalogue" ? { lieux: [], axes: [], attributs: [], pros: false, achats: false, lignes: [] }
      : nom === "gestion_export" ? (args.p_quoi === "commandes" ? [{ numero: "MAY-1", total: 189000 }] : null)
      : nom === "gestion_export_tables" ? (args.p_dossier === "stock" ? { tables: { stock_mouvements: [{ id: args.p_page, note: "é" }] }, suite: args.p_page === 0 } : { tables: {}, suite: false })
      : null;
    return { data, error: null };
  };
  return { rpc, appels };
}

describe("l'archive des données", () => {
  test("les tableaux lisibles qui ont des lignes, chaque table telle quelle, un mode d'emploi ; notée une fois finie", async () => {
    const { rpc, appels } = base({ total: 2 });
    const r = (await reponseExport(rpc, B, "tout", 1, REQ)) as Response;
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="maymar-donnees-\d{4}-\d{2}-\d{2}\.zip"$/);
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(appels.some(([n]) => n === "gestion_export_fini")).toBe(false);
    const z = await lis(r);
    expect(Object.keys(z)).toEqual(["Commandes.csv", "tout/stock_mouvements.csv", "tout/stock_mouvements-2.csv", "LISEZ-MOI.txt"]);
    expect(strFromU8(z["Commandes.csv"])).toContain("MAY-1");
    expect(strFromU8(z["LISEZ-MOI.txt"])).toContain("2 photos, rangées par produit");
    expect(appels.at(-1)).toEqual(["gestion_export_fini", { p_boutique_id: "b1", p_quoi: "tout" }]);
  });

  test("le catalogue : l'adresse entière de chaque photo", async () => {
    const { rpc } = base();
    const ligne = { reference: "VAL-1", lieux: {}, options: {}, caracteristiques: {}, photos: ["maymar/a.webp"] };
    const avecUne = async (nom: string, args: Record<string, unknown>) =>
      nom === "gestion_export_catalogue" ? { data: { lieux: [], axes: [], attributs: [], pros: false, achats: false, lignes: [ligne] }, error: null } : rpc(nom, args);
    const z = await lis((await reponseExport(avecUne, B, "tout", 1, REQ)) as Response);
    const catalogue = Object.entries(z).find(([n]) => /catalogue/i.test(n) && n.endsWith(".csv"))!;
    expect(strFromU8(catalogue[1])).toMatch(/https:\/\/[^ ;"]*maymar\/a\.webp/);
  });

  test("une erreur en route coupe le téléchargement, et n'est pas notée comme rendue", async () => {
    const { rpc, appels } = base({ erreur: { sur: "gestion_export_tables", hint: "role" } });
    let referme = 0;
    const r = (await reponseExport(rpc, B, "tout", 1, REQ, async () => { referme += 1; })) as Response;
    await expect(lis(r)).rejects.toThrow();
    expect(appels.some(([n]) => n === "gestion_export_fini")).toBe(false);
    expect(referme).toBe(1);
  });

  test("un refus se dit avant d'envoyer quoi que ce soit", async () => {
    let referme = 0;
    expect(await reponseExport(base({ erreur: { sur: "gestion_export_photos", hint: "role" } }).rpc, B, "tout", 1, REQ, async () => { referme += 1; }))
      .toEqual({ erreur: "Seuls le propriétaire et l'administrateur exportent les données." });
    expect(await reponseExport(base({ erreur: { sur: "gestion_export_photos" } }).rpc, B, "photos", 1, REQ)).toEqual({ erreur: "refusé" });
    expect(referme).toBe(1);
  });

  test("sans rien noter quand personne ne le demande", async () => {
    const { rpc } = base();
    const z = await lis(archive((ajoute) => toutExporter(ajoute, { rpc, boutiqueId: "b1", nom: "Maymar", le: "ce jour", adressePhoto: (c) => c })));
    expect(strFromU8(z["LISEZ-MOI.txt"])).toContain("La boutique n'a aucune photo.");
  });

  // La base ne connaît que les exports qui se lisent d'un coup : la TVA, elle, se télécharge un mois à la fois.
  test("l'export d'un mois à la fois n'y est pas demandé : la base le refuserait et l'archive serait coupée", async () => {
    const { rpc, appels } = base();
    await lis(archive((ajoute) => toutExporter(ajoute, { rpc, boutiqueId: "b1", nom: "Maymar", le: "ce jour", adressePhoto: (c) => c })));
    const demandes = appels.filter(([n]) => n === "gestion_export").map(([, a]) => a.p_quoi);
    expect(demandes).toContain("commandes");
    expect(demandes).not.toContain("tva");
  });

  // Après l'effacement, SkanEcom n'en garde que les numéros : le commerçant part avec la liste (facture simple relue, 24/12).
  test("les factures : une ligne par document et par taux, toutes les années, et le mode d'emploi les nomme", async () => {
    const { rpc, appels } = base();
    const avec = async (nom: string, args: Record<string, unknown>) =>
      nom === "gestion_factures" ? { data: { mois: ["2027-01", "2026-12", "2026-11"] }, error: null }
      : nom === "gestion_export_factures" ? (appels.push([nom, args]), { data: [{ date: String(args.p_du), genre: "facture", numero: `FA-${String(args.p_du).slice(0, 4)}-0001`, ht: 81513, tva: 15487, ttc: 97000, taux: 19 }], error: null })
      : rpc(nom, args);
    const z = await lis((await reponseExport(avec, B, "tout", 1, REQ)) as Response);
    const csv = strFromU8(z["Factures et avoirs.csv"]);
    expect(csv).toContain("FA-2026-0001");
    expect(csv).toContain("FA-2027-0001");
    // La base refuse plus d'un an à la fois : une année après l'autre, la plus ancienne d'abord.
    expect(appels.filter(([n]) => n === "gestion_export_factures").map(([, a]) => [a.p_du, a.p_au])).toEqual([["2026-01-01", "2026-12-31"], ["2027-01-01", "2027-12-31"]]);
    expect(strFromU8(z["LISEZ-MOI.txt"])).toContain("Factures et avoirs.csv");
  });
  test("aucune facture : pas de fichier vide, le mode d'emploi le dit", async () => {
    const { rpc, appels } = base();
    const z = await lis((await reponseExport(rpc, B, "tout", 1, REQ)) as Response);
    expect(z["Factures et avoirs.csv"]).toBeUndefined();
    expect(appels.some(([n]) => n === "gestion_export_factures")).toBe(false);
    expect(strFromU8(z["LISEZ-MOI.txt"])).toContain("factures et avoirs");
  });

  test("une table telle quelle : toutes ses colonnes, un objet en JSON", () => {
    expect(tableEnCsv([{ a: 1 }, { a: null, b: { x: 1 } }])).toBe("\uFEFFa;b\r\n1;\r\n;\"{\"\"x\"\":1}\"\r\n");
  });

  test("le mode d'emploi dit ce qui est vide", () => {
    expect(modeDEmploi("Maymar", "ce jour", [{ titre: "Clients", aide: "a", lignes: 0 }], 1)).toContain("pas de fichier : clients.");
    expect(modeDEmploi("Maymar", "ce jour", [{ titre: "Clients", aide: "a", lignes: 1 }], 1)).toContain("1 photo, rangée par produit");
  });
});

describe("l'archive des photos", () => {
  test("rangées, et une photo disparue est dite sans rien arrêter ; plusieurs parties : notée à la dernière", async () => {
    expect([0, 1, 200, 201].map(partiesDePhotos)).toEqual([0, 1, 1, 2]);
    const photos = [{ chemin: "maymar/a.webp", nom: "produits/valise/1.webp" }, { chemin: "maymar/perdue.webp", nom: "produits/valise/2.webp" }];
    const un = base({ photos, total: 250 });
    const r = (await reponseExport(un.rpc, B, "photos", 1, REQ)) as Response;
    expect(r.headers.get("content-disposition")).toContain("maymar-photos-1-sur-2.zip");
    const z = await lis(r);
    expect(z["produits/valise/1.webp"]).toEqual(new Uint8Array([1, 2, 3]));
    expect(strFromU8(z["LISEZ-MOI.txt"])).toContain("produits/valise/2.webp");
    expect(un.appels.some(([n]) => n === "gestion_export_fini")).toBe(false);
    const deux = base({ photos: photos.slice(0, 1), total: 250 });
    await lis((await reponseExport(deux.rpc, B, "photos", 2, REQ)) as Response);
    expect(deux.appels.at(-1)![0]).toBe("gestion_export_fini");
  });

  test("aucune photo : l'archive le dit ; un téléchargement abandonné referme ce qui doit l'être", async () => {
    let referme = 0;
    const r = (await reponseExport(base().rpc, B, "photos", 1, REQ, async () => { referme += 1; })) as Response;
    expect(r.headers.get("content-disposition")).toContain("maymar-photos.zip");
    expect(strFromU8((await lis(r))["LISEZ-MOI.txt"])).toContain("Aucune photo");
    const flux = archive(async function* (ajoute) { try { ajoute("a.txt", "a"); yield; ajoute("b.txt", "b"); yield; } finally { referme += 1; } });
    const lecteur = flux.getReader();
    await lecteur.read();
    await lecteur.cancel();
    expect(referme).toBe(2);
  });
});
