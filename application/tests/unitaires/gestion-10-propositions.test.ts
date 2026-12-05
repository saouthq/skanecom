import { describe, expect, test } from "bun:test";
import { propositionsDeclinaisons } from "@/lib/gestion/propositions";

/* Ce qu'on propose pour les déclinaisons d'un produit : d'abord ce que fait
   déjà la boutique (les axes du même rayon valent trois points, ceux du
   reste du catalogue un), puis son métier, enfin les axes courants ; et
   pour chaque axe, les valeurs déjà employées, les plus fréquentes d'abord.
   Le client Supabase est un double : chaque table rend ce que le test lui
   donne, et chaque requête note ses filtres. */

type Requete = { table: string; ops: [string, unknown[]][] };

function fauxClient(tables: Record<string, unknown>) {
  const requetes: Requete[] = [];
  const sb = {
    from(table: string) {
      const r: Requete = { table, ops: [] };
      requetes.push(r);
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "limit", "in", "maybeSingle"]) {
        b[op] = (...args: unknown[]) => {
          r.ops.push([op, args]);
          return b;
        };
      }
      b.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? null, error: null }).then(ok, ko);
      return b;
    },
  };
  return { sb: sb as never, requetes };
}

const option = (produit_id: string, cle: string, label_fr: string | null, categorie_id: string | null, enTableau = false) => ({
  cle, label_fr, produit_id, produits: enTableau ? [{ categorie_id }] : { categorie_id },
});

const PRODUIT = { id: "p0", categorie_id: "c1", axes: [] as { label: string }[] };

describe("propositionsDeclinaisons — une boutique neuve", () => {
  test("sans rien au catalogue : les axes du métier (bento : la maison), puis les axes courants, six au plus", async () => {
    const { sb } = fauxClient({ themes: { code: "bento" } });
    expect(await propositionsDeclinaisons(sb, "b1", PRODUIT)).toEqual({
      axes: ["Parfum", "Taille", "Matière", "Couleur", "Format", "Longueur"],
      valeurs: {},
    });
  });

  test("le métier se lit aussi aux rayons de premier niveau : une bagagerie propose Taille, Couleur, Matière", async () => {
    const { sb } = fauxClient({
      themes: { code: "commerce" },
      categories: [{ slug: "valises-cabine", parent_id: null }, { slug: "valises-soute", parent_id: null }, { slug: "sacs-a-dos", parent_id: "x" }],
    });
    const p = await propositionsDeclinaisons(sb, "b1", PRODUIT);
    expect(p.axes.slice(0, 3)).toEqual(["Taille", "Couleur", "Matière"]);
  });

  test("un sous-rayon ne compte pas pour reconnaître le métier", async () => {
    const { sb } = fauxClient({
      themes: { code: "commerce" },
      categories: [{ slug: "valises-cabine", parent_id: "r1" }, { slug: "valises-soute", parent_id: "r1" }],
    });
    expect((await propositionsDeclinaisons(sb, "b1", PRODUIT)).axes.slice(0, 3)).toEqual(["Version", "Diamètre", "Longueur"]);
  });

  test("sans option au catalogue, aucune lecture des déclinaisons", async () => {
    const { sb, requetes } = fauxClient({ themes: { code: "bento" }, produit_options: [] });
    await propositionsDeclinaisons(sb, "b1", PRODUIT);
    expect(requetes.map((r) => r.table).sort()).toEqual(["categories", "produit_options", "themes"]);
  });

  test("les trois lectures sont limitées à la boutique", async () => {
    const { sb, requetes } = fauxClient({});
    await propositionsDeclinaisons(sb, "b-42", PRODUIT);
    for (const r of requetes) expect(r.ops).toContainEqual(["eq", ["boutique_id", "b-42"]]);
    expect(requetes.find((r) => r.table === "produit_options")!.ops).toContainEqual(["limit", [5000]]);
  });
});

describe("propositionsDeclinaisons — d'abord ce que fait déjà la boutique", () => {
  const options = [
    option("p1", "couleur", "Couleur", "c1"),
    option("p1", "taille", "Taille", "c1"),
    option("p2", "couleur", "Couleur", "c1", true),
    option("p3", "pointure", "Pointure", "c2"),
    option("p3", "couleur", "Couleur", "c2"),
    option("p4", "pointure", "Pointure", "c2"),
    option("p6", "couleur", "COULEUR", null),
    option("p0", "matiere", "Matière", "c1"),
    option("p5", "x", null, "c1"),
  ];

  test("un axe du même rayon vaut trois points, un autre un : Couleur (8), Taille (3), Pointure (2)", async () => {
    const { sb } = fauxClient({ themes: { code: "bento" }, produit_options: options });
    const p = await propositionsDeclinaisons(sb, "b1", PRODUIT);
    expect(p.axes).toEqual(["Couleur", "Taille", "Pointure", "Parfum", "Matière", "Format"]);
  });

  test("le même axe écrit autrement (« COULEUR », « couleur ») ne compte qu'une fois, sous son premier nom", async () => {
    const { sb } = fauxClient({ themes: { code: "bento" }, produit_options: options });
    const p = await propositionsDeclinaisons(sb, "b1", PRODUIT);
    expect(p.axes.filter((a) => a.toLowerCase() === "couleur")).toEqual(["Couleur"]);
  });

  test("les axes du produit lui-même ne sont jamais reproposés, accents et casse confondus", async () => {
    const { sb } = fauxClient({ themes: { code: "bento" }, produit_options: options });
    const p = await propositionsDeclinaisons(sb, "b1", { ...PRODUIT, axes: [{ label: "couleur" }, { label: "Matiere " }] });
    expect(p.axes).toEqual(["Taille", "Pointure", "Parfum", "Format", "Longueur", "Contenance"]);
  });

  test("les options du produit lui-même ne pèsent pas dans le classement des axes", async () => {
    const { sb } = fauxClient({
      themes: { code: "bento" },
      produit_options: [option("p0", "a", "Pointure", "c1"), option("p0", "b", "Pointure", "c1"), option("p9", "c", "Couleur", "c2")],
    });
    expect((await propositionsDeclinaisons(sb, "b1", PRODUIT)).axes[0]).toBe("Couleur");
  });

  test("un produit sans rayon ne profite pas du bonus du même rayon", async () => {
    const { sb } = fauxClient({
      themes: { code: "bento" },
      produit_options: [option("p1", "a", "Pointure", null), option("p2", "b", "Couleur", null), option("p3", "b", "Couleur", null)],
    });
    expect((await propositionsDeclinaisons(sb, "b1", { ...PRODUIT, categorie_id: null })).axes.slice(0, 2)).toEqual(["Couleur", "Pointure"]);
  });
});

describe("propositionsDeclinaisons — les valeurs déjà employées, axe par axe", () => {
  const options = [
    option("p1", "couleur", "Couleur", "c1"),
    option("p1", "taille", "Taille", "c1"),
    option("p2", "teinte", "Couleur", "c1"),
    option("p3", "pointure", "Pointure", "c2"),
    option("p0", "matiere", "Matière", "c1"),
  ];
  const variantes = [
    { produit_id: "p1", options: { couleur: "Noir", taille: "M" } },
    { produit_id: "p1", options: { couleur: "Noir", taille: "L" } },
    { produit_id: "p2", options: { teinte: "Bleu" } },
    { produit_id: "p2", options: { teinte: " Noir " } },
    { produit_id: "p3", options: { pointure: "42", couleur: "Rouge" } },
    { produit_id: "p3", options: { pointure: "   " } },
    { produit_id: "p0", options: { matiere: "Cuir" } },
    { produit_id: "p0", options: null },
    { produit_id: "p7", options: { couleur: "Vert" } },
  ];

  test("par le nom de l'axe (clé en minuscules, sans accent), les plus fréquentes d'abord", async () => {
    const { sb } = fauxClient({ produit_options: options, variantes });
    const { valeurs } = await propositionsDeclinaisons(sb, "b1", PRODUIT);
    expect(valeurs).toEqual({
      couleur: ["Noir", "Bleu"],
      taille: ["M", "L"],
      pointure: ["42"],
      matiere: ["Cuir"],
    });
  });

  test("une valeur vide ou faite d'espaces est ignorée ; les espaces autour d'une valeur aussi", async () => {
    const { sb } = fauxClient({ produit_options: options, variantes });
    const { valeurs } = await propositionsDeclinaisons(sb, "b1", PRODUIT);
    expect(valeurs.couleur).not.toContain(" Noir ");
    expect(valeurs.pointure).toEqual(["42"]);
  });

  test("seules les options déclarées comptent : une clé de déclinaison sans axe (« couleur » chez p3) est ignorée", async () => {
    const { sb } = fauxClient({ produit_options: options, variantes });
    expect((await propositionsDeclinaisons(sb, "b1", PRODUIT)).valeurs.couleur).not.toContain("Rouge");
  });

  test("la lecture des déclinaisons vise les produits qui ont des axes, dans la boutique", async () => {
    const { sb, requetes } = fauxClient({ produit_options: options, variantes });
    await propositionsDeclinaisons(sb, "b1", PRODUIT);
    const r = requetes.find((x) => x.table === "variantes")!;
    expect(r.ops).toContainEqual(["eq", ["boutique_id", "b1"]]);
    expect(r.ops).toContainEqual(["in", ["produit_id", ["p1", "p2", "p3", "p0"]]]);
    expect(r.ops).toContainEqual(["limit", [10000]]);
  });

  test("seize valeurs au plus par axe, les plus employées gardées", async () => {
    const nombreuses = Array.from({ length: 20 }, (_, i) => ({ produit_id: "p1", options: { taille: `T${i}` } }));
    nombreuses.push({ produit_id: "p1", options: { taille: "T19" } }, { produit_id: "p1", options: { taille: "T19" } });
    const { sb } = fauxClient({ produit_options: options, variantes: nombreuses });
    const { valeurs } = await propositionsDeclinaisons(sb, "b1", PRODUIT);
    expect(valeurs.taille).toHaveLength(16);
    expect(valeurs.taille[0]).toBe("T19");
    expect(valeurs.taille.slice(1)).toEqual(Array.from({ length: 15 }, (_, i) => `T${i}`));
  });

  test("une lecture des déclinaisons qui ne rend rien laisse les valeurs vides", async () => {
    const { sb } = fauxClient({ produit_options: options });
    expect((await propositionsDeclinaisons(sb, "b1", PRODUIT)).valeurs).toEqual({});
  });
});
