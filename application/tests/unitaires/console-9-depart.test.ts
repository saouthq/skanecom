import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Le départ d'une boutique (alpha, N065 à N067) : ce qui se dit, ce qui
   s'écrit au commerçant, et l'effacement des fichiers. Le client de service et
   l'envoi des e-mails sont simulés, et rendus à la fin. */

const vraiService = { ...(await import("@/lib/console/service")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
let rpc: (nom: string, args?: Record<string, unknown>) => { data: unknown; error?: { message: string } | null } = () => ({ data: null });
let appels: [string, unknown][] = [];
let envois: { a: string; sujet: string; texte: string }[] = [];
let refuse: (a: string) => boolean = () => false;
mock.module("@/lib/console/service", () => ({ ...vraiService, clientService: () => ({ rpc: async (n: string, x?: Record<string, unknown>) => { appels.push([n, x]); return { error: null, ...rpc(n, x) }; } }) }));
mock.module("@/lib/courriels/envoi", () => ({ ...vraiEnvoi, envoyer: async (m: { a: string; sujet: string; texte: string }) => { envois.push(m); return refuse(m.a) ? { ok: false, raison: "adresse refusée" } : { ok: true }; } }));
const D = await import("@/lib/console/depart");
const S = await import("@/lib/console/depart-serveur");
const { paiementSkanEcom, tourFactures } = await import("@/lib/console/payer-serveur");
const { tourConditions } = await import("@/lib/console/conditions-serveur");
const C = await import("@/lib/courriels/plateforme");
const { effacerFichiers } = await import("@/lib/console/effacement");
const { vigilances } = await import("@/lib/console/pilotage");
const { changementsJournal } = await import("@/lib/console/journal");
afterAll(() => { mock.module("@/lib/console/service", () => vraiService); mock.module("@/lib/courriels/envoi", () => vraiEnvoi); });
beforeEach(() => { rpc = () => ({ data: null }); appels = []; envois = []; refuse = () => false; });

const RIEN = { a_confirmer: 0, a_preparer: 0, en_route: 0, total: 0, plus_ancienne: null, sav: 0, devis: 0 };
const K = { email: null, telephone: "+21671000000", whatsapp: null };

describe("ce qui est en cours, ce qui part, ce qui reste", () => {
  test("compté, au singulier et au pluriel ; rien en cours : rien à dire", () => {
    expect(D.enCoursDit(RIEN)).toEqual([]);
    expect(D.enCoursDit({ ...RIEN, a_confirmer: 1, a_preparer: 2, en_route: 1, sav: 1, devis: 3 }))
      .toEqual(["1 commande à confirmer", "2 commandes à préparer", "1 colis en route", "1 demande de service après-vente", "3 devis en attente"]);
    expect(D.enumere(["a"])).toBe("a");
    expect(D.enumere(["a", "b", "c"])).toBe("a, b et c");
  });

  test("les jours", () => {
    expect(D.jourEntier("2027-01-01")).toBe("1er janvier 2027");
    expect([0, 1, 12, -1, -3].map(D.echeance)).toEqual(["aujourd'hui", "demain", "dans 12 jours", "dépassé de 1 jour", "dépassé de 3 jours"]);
  });

  test("ce que l'effacement emporte et garde ; une démonstration n'a rien vendu", () => {
    const c = { commandes: 1, clients: 2, produits: 1, photos: 0, equipe: 3, tickets: 2, comptes: 1, ventes: 1, domaines: [] };
    const x = D.partent(c).join("\n");
    expect(x).toContain("2 clients : noms, téléphones");
    expect(x).toContain("1 compte qui n'a plus d'autre boutique");
    expect(x).toContain("2 demandes d'assistance");
    expect(D.partent({ ...c, comptes: 2, tickets: 0 }).join("\n")).toContain("2 comptes qui n'ont plus d'autre boutique");
    expect(D.partent({ ...c, comptes: 0 }).join("\n")).not.toContain("compte");
    expect(D.restent(2, false).map((r) => r.titre)).toEqual(["2 ventes", "Le journal", "Le contrat", "Le nom et l'adresse de la boutique"]);
    expect(D.restent(0, true)[0].titre).toBe("Le journal");
  });

  test("le délai que promettent des conditions", () => {
    expect(D.delaiPromis("SkanEcom lui remet un dernier export, puis efface les données dans les 90 jours, sauf la loi.")).toBe(90);
    expect(D.delaiPromis("efface les données dans les [nombre de jours] jours")).toBeNull();
    expect(D.delaiPromis(null)).toBeNull();
  });
});

describe("les e-mails au commerçant", () => {
  const b = { nom: "Atelier Ocre", message: "Merci.\nÀ bientôt.", enCours: { ...RIEN, en_route: 2 }, lien: "https://b.test/x" };
  test("suspendue : la raison, le mot, ce qui reste à faire, où nous joindre", () => {
    const m = C.courrielSuspendue({ ...b, motif: "Abonnement impayé" }, K);
    expect(m.sujet).toBe("La vitrine d'Atelier Ocre est suspendue");
    for (const x of ["Raison : abonnement impayé.", "À bientôt.", "2 colis en route", "+216 71 000 000"]) expect(m.texte).toContain(x);
    expect(C.courrielSuspendue({ ...b, message: null, enCours: RIEN, motif: "Autre raison" }, K).texte).not.toContain("Ce qui reste à faire");
  });
  test("fermée : la date, et le lien pour reprendre ses données", () => {
    const m = C.courrielFermee({ ...b, effacerAvant: "2027-03-23" }, K);
    expect(m.sujet).toContain("avant le 23 mars 2027");
    expect(m.texte).toContain("https://b.test/x");
  });
  test("rouverte ; effacée", () => {
    expect(C.courrielRouverte(b, K).texte).toContain("de nouveau en ligne");
    expect(C.courrielEffacee(b, K).texte).toContain("sans le nom des acheteurs");
  });
  test("le rappel dit s'il a déjà pris ses données", () => {
    const r = { nom: "Maymar", effacerAvant: "2027-03-23", jours: 7, exportLe: null as string | null, lien: "https://b.test/x" };
    expect(C.courrielRappelEffacement(r, K).texte).toContain("vous ne les avez pas encore téléchargées");
    const der = C.courrielRappelEffacement({ ...r, jours: 1, exportLe: "2027-01-02T10:00:00Z" }, K);
    expect(der.texte).toContain("Dernier jour");
    expect(der.texte).toContain("le 2 janvier 2027");
  });
});

describe("écrire aux propriétaires", () => {
  test("dit à qui c'est parti, et qui appeler", async () => {
    refuse = (a) => a === "b@x.tn";
    const r = await S.ecrireAuxProprietaires(["a@x.tn", "b@x.tn"], () => C.courrielRouverte({ nom: "Maymar", lien: "" }, K));
    expect(r.partis).toEqual(["a@x.tn"]);
    expect(r.phrase).toBe("Un e-mail est parti à a@x.tn. L'e-mail n'est pas parti à b@x.tn : prévenez-les par téléphone.");
    expect((await S.ecrireAuxProprietaires([], () => { throw new Error("jamais composé"); })).phrase).toContain("pas de propriétaire");
  });

  const du = (x: object) => ({ boutique_id: "b1", slug: "maymar", nom: "Maymar", effacer_avant: "2027-03-23", jours: 7, export_le: null, courriels: ["a@x.tn"], quand: "7", ...x });
  test("le tour des rappels : envoyé, noté ; refusé, retenté demain ; sans propriétaire, réglé", async () => {
    refuse = (a) => a === "b@x.tn";
    rpc = (n) => (n === "departs_a_rappeler" ? { data: [du({}), du({ boutique_id: "b2", courriels: ["b@x.tn"] }), du({ boutique_id: "b3", courriels: [] })] } : { data: null });
    expect(await S.tourRappelsDepart()).toEqual({ essayes: 3, partis: 2, raison: "Un rappel de départ n'est pas parti : retenté demain.", erreur: null });
    expect(appels.filter(([n]) => n === "depart_rappele").map(([, x]) => x)).toEqual([
      { p_boutique_id: "b1", p_quand: "7" }, { p_boutique_id: "b2", p_quand: "essai" }, { p_boutique_id: "b3", p_quand: "7" }]);
    // Une tâche de fond écrit ; elle n'efface jamais rien.
    expect(appels.some(([n]) => n.includes("effacer"))).toBe(false);
  });
  test("la base muette : dit, sans lever", async () => {
    rpc = () => ({ data: null, error: { message: "coupée" } });
    expect((await S.tourRappelsDepart()).erreur).toContain("coupée");
    rpc = () => ({ data: null });
    expect(await S.tourRappelsDepart()).toEqual({ essayes: 0, partis: 0, raison: null, erreur: null });
  });
});

describe("effacer les fichiers d'une boutique", () => {
  const depot = (pages: string[][]) => {
    const partis: string[] = [];
    return { partis, lister: async (_: string, suite: string | null) => { const i = Number(suite ?? 0); return { chemins: pages[i], suite: i + 1 < pages.length ? String(i + 1) : null }; }, retirer: async (c: string[]) => { partis.push(...c); } };
  };
  test("tout son dossier, page après page, sauf ce qu'une autre montre (et sa sœur à mi-largeur)", async () => {
    const d = depot([["maymar/a.webp", "maymar/p-1200.webp"], ["maymar/z.png"]]);
    expect(await effacerFichiers("maymar", ["maymar/p-1200.webp"], d)).toEqual({ effaces: 2, gardes: 1, fini: true, raison: null });
    expect(d.partis).toEqual(["maymar/a.webp", "maymar/z.png"]);
  });
  test("un chemin qui n'est pas à elle arrête tout, avant de rien retirer de la page", async () => {
    const d = depot([["maymar/a.webp", "maymar-2/b.webp"]]);
    const r = await effacerFichiers("maymar", [], d);
    expect([r.fini, r.effaces, d.partis.length]).toEqual([false, 0, 0]);
    expect(r.raison).toContain("maymar-2/b.webp");
  });
  test("le temps écoulé, ou une panne : ce qui est fait est compté, le reste attend un geste", async () => {
    const d = depot([["maymar/a.webp"], ["maymar/b.webp"]]);
    let t = 0;
    expect(await effacerFichiers("maymar", [], d, 1, () => t++)).toEqual({ effaces: 1, gardes: 0, fini: false, raison: "Le temps d'un passage est écoulé." });
    const casse = (e: unknown) => effacerFichiers("maymar", [], { lister: async () => { throw e; }, retirer: async () => {} });
    expect((await casse(new Error("R2 muet"))).raison).toBe("R2 muet");
    expect((await casse("coupé")).raison).toBe("coupé");
  });
});

describe("l'accueil de la console le rappelle", () => {
  const ligne = { id: "b1", slug: "maymar", nom: "Maymar", statut: "fermee", demonstration: false, creee_le: "2026-01-01T00:00:00Z", commandes: { a_confirmer: 0, attente_depuis: null }, mise_en_place: { faites: 0, total: 1, prochaine: null }, support: null, facturation: null } as never;
  const depart = { id: "b1", slug: "maymar", nom: "Maymar", demonstration: false, fermee_le: "2026-12-01T10:00:00Z", effacer_avant: "2027-03-01", jours: 40, effacable: true, export_le: null, efface_le: null, fichiers_restent: false };
  const lu = (x: object) => vigilances([ligne], Date.parse("2027-01-01T00:00:00Z"), { departs: [{ ...depart, ...x }] });
  test("à trente jours une information, à sept jours à surveiller, dépassée urgent", () => {
    expect(lu({})).toEqual([]);
    expect(lu({ jours: 25 })[0]).toMatchObject({ niveau: "info", court: "dans 25 jours", href: "/boutiques/maymar/depart", type: "depart" });
    expect(lu({ jours: 7, export_le: "2027-01-01T00:00:00Z" })[0]).toMatchObject({ niveau: "attention" });
    expect(lu({ jours: -3 })[0].niveau).toBe("urgent");
    expect(lu({ jours: -3 })[0].texte).toContain("n'ont pas encore été rendues");
  });
  test("une démonstration n'a rien promis ; effacée, seuls des fichiers restants se rappellent", () => {
    expect(lu({ jours: -3, demonstration: true })).toEqual([]);
    expect(lu({ efface_le: "2027-01-01T00:00:00Z" })).toEqual([]);
    expect(lu({ efface_le: "2027-01-01T00:00:00Z", fichiers_restent: true })[0].texte).toContain("terminez l'effacement");
    expect(vigilances([], 0, { departs: [{ ...depart, jours: 1 }] })).toEqual([]);
  });
});

describe("au journal", () => {
  test("ce qui est parti, compté ; le délai d'avant et d'après", () => {
    const d = (action: string, avant: object | null, apres: object | null) => changementsJournal({ action, cible: null, avant: avant as never, apres: apres as never });
    expect(d("boutique.effacee", null, { commandes: 11, clients: 1, sans_export: true })).toEqual(["11 commandes", "1 client", "sans export : le commerçant n'en voulait pas"]);
    expect(d("boutique.fichiers_effaces", null, { fichiers: 2 })).toEqual(["2 fichiers"]);
    expect(d("boutique.fichiers_effaces", null, null)).toEqual([]);
    expect(d("plateforme.delai_effacement", { jours: 90 }, { jours: 60 })).toEqual(["90 → 60 jours"]);
    expect([d("plateforme.site_prix", { oui: false }, { oui: true }), d("plateforme.site_prix", { oui: true }, { oui: false })]).toEqual([["cachés → montrés"], ["montrés → cachés"]]);
  });
});

describe("écrire une facture SkanEcom à son commerçant (console N073)", () => {
  const due = (x: object) => ({ boutique_id: "b1", slug: "maymar", nom: "Maymar", piece: "f1", numero: "FAC-2027-001", date: "2027-01-01", echeance: "2027-01-16", devise: "TND", net: "50.000", reste: "50.000", objet: null, courriels: ["a@x.tn"], ...x });
  const base = (dues: object[]) => (n: string) => ({ data: n === "factures_a_annoncer" ? dues : n === "paiement_skanecom" ? { titulaire: "SkanEcom SARL", banque: null, rib: "10006035183598478831" } : null });

  test("envoyée avec le RIB ; refusée, rendue pour l'heure suivante ; sans propriétaire, réglée", async () => {
    refuse = (a) => a === "b@x.tn";
    rpc = base([due({}), due({ boutique_id: "b2", piece: "f2", courriels: ["b@x.tn"] }), due({ boutique_id: "b3", piece: "f3", courriels: [] })]);
    expect(await tourFactures()).toEqual({ essayes: 3, partis: 2, raison: "Une facture n'a pas pu être écrite à son commerçant : réessayé dans une heure.", erreur: null });
    expect(envois[0].texte).toContain("10 006 0351835984788 31");
    expect(appels.filter(([n]) => n === "facture_non_annoncee").map(([, x]) => x)).toEqual([{ p_boutique_id: "b2", p_piece: "f2" }]);
  });
  test("pour une seule boutique, quand SkanFact prévient ; rien à écrire : le RIB n'est même pas lu", async () => {
    rpc = base([]);
    expect(await tourFactures("b1")).toEqual({ essayes: 0, partis: 0, raison: null, erreur: null });
    expect(appels).toEqual([["factures_a_annoncer", { p_boutique_id: "b1", p_limite: 10 }]]);
  });
  test("la base muette : dit, sans lever ; pas de RIB : null", async () => {
    rpc = () => ({ data: null, error: { message: "coupée" } });
    expect((await tourFactures()).erreur).toContain("coupée");
    expect(await paiementSkanEcom()).toBeNull();
    rpc = () => { throw new Error("injoignable"); };
    expect(await paiementSkanEcom()).toBeNull();
  });
});

describe("écrire les nouvelles conditions de service à chaque commerçant", () => {
  const due = (x: object) => ({ boutique_id: "b1", slug: "maymar", nom: "Maymar", version: 2, changements: "Le délai d'effacement passe à 60 jours.", courriels: ["a@x.tn"], ...x });
  test("envoyées ; refusées, rendues pour l'heure suivante ; sans propriétaire, rien à réessayer", async () => {
    refuse = (a) => a === "b@x.tn";
    rpc = (n) => ({ data: n === "conditions_a_annoncer" ? [due({}), due({ boutique_id: "b2", courriels: ["b@x.tn"] }), due({ boutique_id: "b3", courriels: [] })] : null });
    expect(await tourConditions()).toEqual({ essayes: 3, partis: 2, raison: "Les nouvelles conditions n'ont pas pu être écrites à un commerçant : réessayé dans une heure.", erreur: null });
    expect(envois[0].texte).toContain("Le délai d'effacement passe à 60 jours.");
    expect(appels.filter(([n]) => n === "conditions_non_annoncees").map(([, x]) => x)).toEqual([{ p_boutique_id: "b2", p_version: 2 }]);
  });
  test("rien à annoncer ; la base muette : dit, sans lever", async () => {
    expect(await tourConditions()).toEqual({ essayes: 0, partis: 0, raison: null, erreur: null });
    rpc = () => ({ data: null, error: { message: "coupée" } });
    expect((await tourConditions()).erreur).toContain("coupée");
  });
});
