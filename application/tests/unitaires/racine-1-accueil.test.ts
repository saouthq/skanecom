import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { Produit } from "@/lib/catalogue";

/* L'accueil lit tout par le client Supabase de la vitrine : le vrai client
   (créé sans réseau), dont `rpc` et `from` sont remplacés le temps de ce
   fichier par un double. Le catalogue, les pages, les avis et les questions
   passent par leurs vrais modules. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const { supabase } = await import("@/lib/supabase");
const { AVIS_MIN, MARQUES_MIN, donneesAccueil, sansRepetition, sansVendu } = await import("@/lib/accueil");
const { GOUVERNORATS_SECOURS } = await import("@/lib/gouvernorats");

type Reponse = { data: unknown; error: { message: string } | null };
type Chaine = [string, unknown[]][];
const rpcs: { nom: string; args: Record<string, unknown> }[] = [];
const lectures: { table: string; chaine: Chaine; seule: boolean }[] = [];

/* ---- Une boutique simulée : son catalogue, ses pages, ses avis, ses marques --- */

let catalogue: Produit[] = [];
let pages: Record<string, unknown> = {};
let avisAccueil: Reponse = { data: null, error: null };
let avisProduit: Reponse = { data: null, error: null };
let marques: Reponse = { data: [], error: null };
let gouvernorats: Reponse = { data: [], error: null };
let produitEnPanne = new Set<string>();

function repondRpc(nom: string, args: Record<string, unknown>): Reponse {
  if (nom === "liste_produits") {
    const filtres = args.p_filtres as { rayon?: string };
    const liste = catalogue.filter((p) => !filtres.rayon || p.categorie?.slug === filtres.rayon).slice(0, args.p_par_page as number);
    return { data: { total: liste.length, page: 1, par_page: args.p_par_page, produits: liste }, error: null };
  }
  if (nom === "page_publique") return { data: pages[args.p_slug as string] ?? null, error: null };
  if (nom === "avis_accueil") return avisAccueil;
  if (nom === "avis_produit") return avisProduit;
  return { data: null, error: { message: `rpc inattendue : ${nom}` } };
}

function repondTable(table: string, chaine: Chaine, seule: boolean): Reponse {
  if (table === "vitrine_produits" && seule) {
    const slug = chaine.find(([m, a]) => m === "eq" && a[0] === "slug")?.[1][1] as string;
    if (produitEnPanne.has(slug)) return { data: null, error: { message: "délai dépassé" } };
    return { data: catalogue.find((p) => p.slug === slug) ?? null, error: null };
  }
  if (table === "vitrine_produits") return marques;
  if (table === "gouvernorats") return gouvernorats;
  return { data: null, error: { message: `table inattendue : ${table}` } };
}

function requete(table: string) {
  const chaine: Chaine = [];
  const fin = (seule: boolean) => {
    lectures.push({ table, chaine, seule });
    return Promise.resolve(repondTable(table, chaine, seule));
  };
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "not", "limit", "order", "in"]) b[m] = (...a: unknown[]) => { chaine.push([m, a]); return b; };
  b.maybeSingle = () => fin(true);
  b.then = (ok: (r: Reponse) => unknown, ko: (e: unknown) => unknown) => fin(false).then(ok, ko);
  return b;
}

const portes = { rpc: supabase.rpc, from: supabase.from };
let erreurs: ReturnType<typeof spyOn>;
beforeAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = (nom: string, args: Record<string, unknown>) => {
    rpcs.push({ nom, args });
    return Promise.resolve(repondRpc(nom, args));
  };
  (supabase as unknown as Record<string, unknown>).from = requete;
  erreurs = spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = portes.rpc;
  (supabase as unknown as Record<string, unknown>).from = portes.from;
  erreurs.mockRestore();
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
beforeEach(() => {
  rpcs.length = 0;
  lectures.length = 0;
  catalogue = [];
  pages = {};
  avisAccueil = { data: null, error: null };
  avisProduit = { data: null, error: null };
  marques = { data: [], error: null };
  gouvernorats = { data: [], error: null };
  produitEnPanne = new Set();
});

function produit(slug: string, variantes = 1, rayon: string | null = null): Produit {
  return {
    id: `id-${slug}`, slug, nom_fr: slug, nom_ar: null, description_fr: null, description_ar: null, marque: null, mis_en_avant: false,
    position: 0, created_at: "2026-10-01T00:00:00Z", meta_titre_fr: null, meta_description_fr: null,
    categorie: rayon ? { id: rayon, parent_id: null, slug: rayon, nom_fr: rayon, nom_ar: null } : null,
    options: [], images: [], caracteristiques: [],
    variantes: Array.from({ length: variantes }, (_, i) => ({ id: `${slug}-v${i}`, sku: `${slug}-${i}`, options: {}, prix_millimes: 189_000, prix_barre_millimes: null, stock: 3, faible: false, poids_grammes: null, image_chemin: null })),
  };
}

function cadre(sections: Record<string, unknown>[], o: { structure?: string; nbProduits?: number; pages?: { slug: string; genre: string }[]; avis?: boolean } = {}): Cadre {
  return {
    boutique: { id: "b1", slug: "maymar", nom: "Maymar", nb_produits: o.nbProduits ?? 12 },
    theme: { structure: o.structure ?? "editorial", sections },
    pages: o.pages ?? [],
    avis: o.avis ?? false,
  } as unknown as Cadre;
}

const avisCite = (id: string) => ({ id, note: 5, texte: "Parfaite pour la cabine.", auteur: "Amel B.", variante_libelle: null, cree_le: "2026-11-02", produit: { slug: "valise", nom_fr: "Valise", nom_ar: null, image: null } });
const questionsEnTexte = (n: number) => Array.from({ length: n }, (_, i) => `### Question ${i + 1} ?\nRéponse ${i + 1}.`).join("\n\n");

/* ---- Les tests ------------------------------------------------------------------ */

describe("donneesAccueil — un accueil sans section", () => {
  test("rien à lire, rien à montrer, aucune requête", async () => {
    const d = await donneesAccueil(cadre([]));
    expect(d.selections.size).toBe(0);
    expect(d.selectionVide).toBeNull();
    expect(d.avis).toBeNull();
    expect(d.questions.size).toBe(0);
    expect(d.marques).toEqual([]);
    expect(d.lookbooks.size).toBe(0);
    expect(d.pieces.size).toBe(0);
    expect(d.vente).toBeNull();
    expect(rpcs).toHaveLength(0);
    expect(lectures).toHaveLength(0);
  });

  test("les sections sans données (ouverture, rayons, texte) ne coûtent aucune requête", async () => {
    await donneesAccueil(cadre([{ type: "hero" }, { type: "rayons" }, { type: "texte" }, { type: "engagements" }]));
    expect(rpcs).toHaveLength(0);
    expect(lectures).toHaveLength(0);
  });
});

describe("donneesAccueil — les sélections", () => {
  test("une sélection lit la mise en avant du catalogue, huit pièces par défaut, rangée sous son rang", async () => {
    catalogue = Array.from({ length: 10 }, (_, i) => produit(`p${i}`));
    const d = await donneesAccueil(cadre([{ type: "hero" }, { type: "selection" }]));
    expect(rpcs).toEqual([{ nom: "liste_produits", args: { p_boutique_id: "b1", p_filtres: {}, p_tri: "selection", p_page: 1, p_par_page: 8 } }]);
    expect(d.selections.get(1)!.map((p) => p.slug)).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"]);
    expect(d.selections.has(0)).toBe(false);
  });

  test("une sélection d'un rayon, des nouveautés, en quatre pièces", async () => {
    catalogue = [produit("a", 1, "valises"), produit("b", 1, "sacs"), produit("c", 1, "valises")];
    const d = await donneesAccueil(cadre([{ type: "selection", rayon: "valises", tri: "nouveautes", nombre: 4 }]));
    expect(rpcs[0].args).toEqual({ p_boutique_id: "b1", p_filtres: { rayon: "valises" }, p_tri: "nouveautes", p_page: 1, p_par_page: 4 });
    expect(d.selections.get(0)!.map((p) => p.slug)).toEqual(["a", "c"]);
  });

  test("tout autre tri que « nouveautes » lit la mise en avant", async () => {
    await donneesAccueil(cadre([{ type: "selection", tri: "selection" }, { type: "selection", tri: "prix-asc" }]));
    expect(rpcs.map((r) => r.args.p_tri)).toEqual(["selection", "selection"]);
  });

  test("deux sélections, deux listes, chacune sous son rang", async () => {
    catalogue = [produit("a", 1, "valises"), produit("b", 1, "sacs")];
    const d = await donneesAccueil(cadre([{ type: "selection", rayon: "sacs" }, { type: "texte" }, { type: "selection", rayon: "valises" }]));
    expect(d.selections.get(0)!.map((p) => p.slug)).toEqual(["b"]);
    expect(d.selections.get(2)!.map((p) => p.slug)).toEqual(["a"]);
  });

  test("deux rangées de tout le catalogue, les mêmes articles : la seconde ne s'affiche pas (bêta, Hajer H004)", async () => {
    catalogue = Array.from({ length: 8 }, (_, i) => produit(`p${i}`, 1, i < 3 ? "vases" : "plaids"));
    const d = await donneesAccueil(cadre([{ type: "selection" }, { type: "rayons" }, { type: "selection", tri: "nouveautes" }, { type: "selection", rayon: "vases" }]));
    expect(d.selections.get(0)!).toHaveLength(8);
    expect(d.selections.get(2)).toEqual([]);
    // La rangée d'un rayon reste : elle y mène.
    expect(d.selections.get(3)!.map((p) => p.slug)).toEqual(["p0", "p1", "p2"]);
  });

  test("la moitié d'articles neufs au moins : la rangée reste", () => {
    const l = (...n: number[]) => n.map((i) => produit(`p${i}`));
    const sections = [{ type: "selection", textes: {} }, { type: "selection", textes: {}, tri: "nouveautes" }] as Parameters<typeof sansRepetition>[0];
    const juge = (a: Produit[], b: Produit[]) => sansRepetition(sections, new Map([[0, a], [1, b]])).get(1)!.length;
    expect(juge(l(1, 2, 3, 4), l(3, 4, 5, 6))).toBe(4);
    expect(juge(l(1, 2, 3, 4), l(2, 3, 4, 5))).toBe(0);
  });

  test("la page de vente ne repropose pas l'article qu'elle vend", () => {
    const l = [1, 2, 3, 4, 5].map((i) => ({ id: `p${i}` }));
    expect(sansVendu(l, "p1", 4).map((p) => p.id)).toEqual(["p2", "p3", "p4", "p5"]);
    expect(sansVendu(l, "p9", 4)).toHaveLength(4);
    expect(sansVendu(l, undefined, 4)).toHaveLength(4);
  });

  test("« Le catalogue arrive » : la première sélection, seulement quand la boutique n'a aucun produit publié", async () => {
    const sections = [{ type: "hero" }, { type: "selection" }, { type: "selection" }];
    expect((await donneesAccueil(cadre(sections, { nbProduits: 0 }))).selectionVide).toBe(1);
    expect((await donneesAccueil(cadre(sections, { nbProduits: 3 }))).selectionVide).toBeNull();
  });

  test("une boutique vide sans section de sélection n'a pas de sélection vide à montrer", async () => {
    expect((await donneesAccueil(cadre([{ type: "hero" }], { nbProduits: 0 }))).selectionVide).toBeNull();
  });

  test("une erreur du catalogue fait tomber l'accueil (pas de vitrine qui ment)", async () => {
    const original = (supabase as unknown as Record<string, unknown>).rpc;
    (supabase as unknown as Record<string, unknown>).rpc = () => Promise.resolve({ data: null, error: { message: "AbortError" } });
    try {
      await expect(donneesAccueil(cadre([{ type: "selection" }]))).rejects.toThrow("Catalogue illisible : AbortError");
    } finally {
      (supabase as unknown as Record<string, unknown>).rpc = original;
    }
  });
});

describe("donneesAccueil — les questions fréquentes", () => {
  test("la page choisie, ses cinq premières questions, et le compte de toutes", async () => {
    pages = { "questions-frequentes": { slug: "questions-frequentes", genre: "questions", titre_fr: "Vos questions", corps_fr: questionsEnTexte(7) } };
    const d = await donneesAccueil(cadre([{ type: "texte" }, { type: "questions", page: "questions-frequentes" }]));
    expect(rpcs).toEqual([{ nom: "page_publique", args: { p_boutique_id: "b1", p_slug: "questions-frequentes" } }]);
    const q = d.questions.get(1)!;
    expect(q.slug).toBe("questions-frequentes");
    expect(q.titre).toBe("Vos questions");
    expect(q.total).toBe(7);
    // La typographie française : une espace fine insécable avant le point d'interrogation.
    expect(q.liste.map((x) => x.question)).toEqual([1, 2, 3, 4, 5].map((i) => `Question ${i}\u202f?`));
  });

  test("le nombre de questions montrées se règle", async () => {
    pages = { faq: { slug: "faq", genre: "questions", titre_fr: "FAQ", corps_fr: questionsEnTexte(4) } };
    const q = (await donneesAccueil(cadre([{ type: "questions", page: "faq", nombre: 2 }]))).questions.get(0)!;
    expect(q.liste).toHaveLength(2);
    expect(q.total).toBe(4);
  });

  test("sans page choisie, la première page de questions publiée", async () => {
    pages = { aide: { slug: "aide", genre: "questions", titre_fr: "Aide", corps_fr: questionsEnTexte(2) } };
    const d = await donneesAccueil(cadre([{ type: "questions" }], { pages: [{ slug: "a-propos", genre: "texte" }, { slug: "aide", genre: "questions" }] }));
    expect(rpcs[0].args.p_slug).toBe("aide");
    expect(d.questions.get(0)!.total).toBe(2);
  });

  test("aucune page de questions publiée : la section se tait, sans requête", async () => {
    const d = await donneesAccueil(cadre([{ type: "questions" }], { pages: [{ slug: "a-propos", genre: "texte" }] }));
    expect(d.questions.size).toBe(0);
    expect(rpcs).toHaveLength(0);
  });

  test("une page introuvable, une page de texte, ou une page sans question : la section se tait", async () => {
    pages = {
      texte: { slug: "texte", genre: "texte", titre_fr: "À propos", corps_fr: questionsEnTexte(3) },
      vide: { slug: "vide", genre: "questions", titre_fr: "Vide", corps_fr: "Une introduction, sans question." },
    };
    const d = await donneesAccueil(cadre([{ type: "questions", page: "absente" }, { type: "questions", page: "texte" }, { type: "questions", page: "vide" }]));
    expect(d.questions.size).toBe(0);
  });

  test("une adresse de page mal formée ne coûte pas de requête", async () => {
    const d = await donneesAccueil(cadre([{ type: "questions", page: "Questions Fréquentes" }]));
    expect(d.questions.size).toBe(0);
    expect(rpcs).toHaveLength(0);
  });
});

describe("donneesAccueil — les avis de la boutique", () => {
  test("lus une fois pour toutes les sections, au plus grand nombre demandé", async () => {
    avisAccueil = { data: { total: 40, moyenne: 4.7, avis: [avisCite("a"), avisCite("b"), avisCite("c")] }, error: null };
    const d = await donneesAccueil(cadre([{ type: "avis", nombre: 3 }, { type: "avis", nombre: 8 }]));
    expect(rpcs).toEqual([{ nom: "avis_accueil", args: { p_boutique_id: "b1", p_limite: 8 } }]);
    expect(d.avis!.total).toBe(40);
    expect(d.avis!.avis).toHaveLength(3);
  });

  test("six avis par défaut", async () => {
    await donneesAccueil(cadre([{ type: "avis" }]));
    expect(rpcs[0].args.p_limite).toBe(6);
  });

  test(`il faut ${AVIS_MIN} citations au moins : une seule ferait une vitrine qui se vante`, async () => {
    expect(AVIS_MIN).toBe(2);
    avisAccueil = { data: { total: 1, moyenne: 5, avis: [avisCite("a")] }, error: null };
    expect((await donneesAccueil(cadre([{ type: "avis" }]))).avis).toBeNull();
    avisAccueil = { data: { total: 2, moyenne: 4.5, avis: [avisCite("a"), avisCite("b")] }, error: null };
    expect((await donneesAccueil(cadre([{ type: "avis" }]))).avis).not.toBeNull();
  });

  test("une erreur ne coûte que la section ; une boutique sans le module non plus", async () => {
    avisAccueil = { data: { total: 3, moyenne: 5, avis: [avisCite("a"), avisCite("b")] }, error: { message: "délai" } };
    expect((await donneesAccueil(cadre([{ type: "avis" }]))).avis).toBeNull();
    avisAccueil = { data: null, error: null };
    expect((await donneesAccueil(cadre([{ type: "avis" }]))).avis).toBeNull();
  });

  test("sans section d'avis, les avis ne sont pas lus", async () => {
    await donneesAccueil(cadre([{ type: "selection" }]));
    expect(rpcs.map((r) => r.nom)).not.toContain("avis_accueil");
  });
});

describe("donneesAccueil — les marques du catalogue", () => {
  const lignes = (noms: (string | null)[]) => ({ data: noms.map((marque) => ({ marque })), error: null });

  test("lues dans les produits publiés de la boutique, sans marque vide", async () => {
    marques = lignes(["Delsey", "Samsonite"]);
    await donneesAccueil(cadre([{ type: "marques" }]));
    expect(lectures).toEqual([{ table: "vitrine_produits", seule: false, chaine: [["select", ["marque"]], ["eq", ["boutique_id", "b1"]], ["not", ["marque", "is", null]], ["limit", [5000]]] }]);
  });

  test("la plus fournie d'abord, et l'écriture la plus fréquente d'une même marque (« DeWalt », pas « DEWALT »)", async () => {
    marques = lignes(["DeWalt", "DEWALT", "Stanley", "DeWalt", "stanley", "Bosch", " DeWalt "]);
    expect((await donneesAccueil(cadre([{ type: "marques" }]))).marques).toEqual([
      { nom: "DeWalt", compte: 4 }, { nom: "Stanley", compte: 2 }, { nom: "Bosch", compte: 1 },
    ]);
  });

  test("à compte égal, l'ordre alphabétique français (É entre A et Z)", async () => {
    marques = lignes(["Zeta", "Éclat", "Atlas"]);
    expect((await donneesAccueil(cadre([{ type: "marques" }]))).marques.map((m) => m.nom)).toEqual(["Atlas", "Éclat", "Zeta"]);
  });

  test("les marques vides ou faites d'espaces ne comptent pas", async () => {
    marques = lignes(["  ", "", null, "Delsey", "Samsonite"]);
    expect((await donneesAccueil(cadre([{ type: "marques" }]))).marques).toEqual([{ nom: "Delsey", compte: 1 }, { nom: "Samsonite", compte: 1 }]);
  });

  test(`il faut ${MARQUES_MIN} marques au moins : une boutique d'une seule marque ne montre pas la section`, async () => {
    expect(MARQUES_MIN).toBe(2);
    marques = lignes(["Delsey", "DELSEY", "delsey"]);
    expect((await donneesAccueil(cadre([{ type: "marques" }]))).marques).toEqual([]);
  });

  test("vingt-quatre marques au plus", async () => {
    marques = lignes(Array.from({ length: 30 }, (_, i) => `Marque ${String(i).padStart(2, "0")}`));
    expect((await donneesAccueil(cadre([{ type: "marques" }]))).marques).toHaveLength(24);
  });

  test("une erreur de lecture ne coûte que la section ; une réponse vide non plus", async () => {
    marques = { data: [{ marque: "A" }, { marque: "B" }], error: { message: "délai" } };
    expect((await donneesAccueil(cadre([{ type: "marques" }]))).marques).toEqual([]);
    marques = { data: null, error: null };
    expect((await donneesAccueil(cadre([{ type: "marques" }]))).marques).toEqual([]);
  });

  test("sans section de marques, les marques ne sont pas lues", async () => {
    await donneesAccueil(cadre([{ type: "hero" }]));
    expect(lectures).toHaveLength(0);
  });
});

describe("donneesAccueil — le lookbook", () => {
  const look = (points: { x: number; y: number; produit: string }[], image: unknown = { chemin: "maymar/accueil/look.jpg" }) => ({ type: "lookbook", image, points });

  test("chaque point avec sa pièce ; une pièce citée deux fois n'est lue qu'une fois", async () => {
    catalogue = [produit("veste"), produit("sac")];
    const d = await donneesAccueil(cadre([look([{ x: 10, y: 20, produit: "veste" }, { x: 50, y: 60, produit: "sac" }, { x: 70, y: 80, produit: "veste" }])]));
    const points = d.lookbooks.get(0)!;
    expect(points.map((p) => [p.x, p.y, p.produit.slug])).toEqual([[10, 20, "veste"], [50, 60, "sac"], [70, 80, "veste"]]);
    expect(lectures.filter((l) => l.seule)).toHaveLength(2);
  });

  test("le point d'un produit retiré se tait, les autres restent", async () => {
    catalogue = [produit("veste")];
    const d = await donneesAccueil(cadre([look([{ x: 10, y: 20, produit: "veste" }, { x: 50, y: 60, produit: "retire" }])]));
    expect(d.lookbooks.get(0)!.map((p) => p.produit.slug)).toEqual(["veste"]);
  });

  test("une pièce illisible (erreur de la base) se tait comme une pièce retirée", async () => {
    catalogue = [produit("veste"), produit("sac")];
    produitEnPanne = new Set(["sac"]);
    const d = await donneesAccueil(cadre([look([{ x: 10, y: 20, produit: "veste" }, { x: 50, y: 60, produit: "sac" }])]));
    expect(d.lookbooks.get(0)!.map((p) => p.produit.slug)).toEqual(["veste"]);
  });

  test("toutes les pièces retirées : le lookbook ne s'affiche pas", async () => {
    const d = await donneesAccueil(cadre([look([{ x: 10, y: 20, produit: "retire" }])]));
    expect(d.lookbooks.size).toBe(0);
  });

  test("sans photo ou sans point, rien n'est lu", async () => {
    catalogue = [produit("veste")];
    const d = await donneesAccueil(cadre([look([{ x: 1, y: 1, produit: "veste" }], null), look([])]));
    expect(d.lookbooks.size).toBe(0);
    expect(lectures).toHaveLength(0);
  });
});

describe("donneesAccueil — la pièce de la saison", () => {
  test("le produit choisi, publié, avec ses déclinaisons", async () => {
    catalogue = [produit("valise-cabine", 3)];
    const d = await donneesAccueil(cadre([{ type: "piece", produit: "valise-cabine" }]));
    expect(d.pieces.get(0)!.slug).toBe("valise-cabine");
    expect(d.vente).toBeNull();
  });

  test("un produit sans déclinaison, ou retiré, ne s'affiche pas", async () => {
    catalogue = [produit("sans-variante", 0)];
    const d = await donneesAccueil(cadre([{ type: "piece", produit: "sans-variante" }, { type: "piece", produit: "retire" }]));
    expect(d.pieces.size).toBe(0);
  });

  test("hors Monoproduit, une pièce sans produit choisi ne montre rien et ne lit rien", async () => {
    catalogue = [produit("valise")];
    const d = await donneesAccueil(cadre([{ type: "piece" }]));
    expect(d.pieces.size).toBe(0);
    expect(rpcs).toHaveLength(0);
    expect(lectures).toHaveLength(0);
  });

  test("une pièce aussi pointée sur le lookbook n'est lue qu'une fois", async () => {
    catalogue = [produit("veste")];
    await donneesAccueil(cadre([{ type: "lookbook", image: { chemin: "x.jpg" }, points: [{ x: 1, y: 1, produit: "veste" }] }, { type: "piece", produit: "veste" }]));
    expect(lectures.filter((l) => l.seule)).toHaveLength(1);
  });
});

describe("donneesAccueil — la page de vente (structure Monoproduit)", () => {
  test("une section « piece » sans produit choisi vend le premier mis en avant", async () => {
    catalogue = [produit("lampe", 2), produit("autre")];
    gouvernorats = { data: [{ code: "tunis", nom_fr: "Tunis" }, { code: "sfax", nom_fr: "Sfax" }], error: null };
    const d = await donneesAccueil(cadre([{ type: "hero" }, { type: "piece" }], { structure: "monoproduit" }));
    expect(rpcs[0]).toEqual({ nom: "liste_produits", args: { p_boutique_id: "b1", p_filtres: {}, p_tri: "selection", p_page: 1, p_par_page: 1 } });
    expect(d.pieces.get(1)!.slug).toBe("lampe");
    expect(d.pieces.has(-1)).toBe(false);
    expect(d.vente).toEqual({ avis: null, gouvernorats: [{ code: "tunis", nom: "Tunis" }, { code: "sfax", nom: "Sfax" }] });
    expect(lectures.find((l) => l.table === "gouvernorats")!.chaine).toEqual([["select", ["code, nom_fr"]], ["order", ["position"]]]);
  });

  test("sans section « piece », le produit vendu va en tête de page (rang -1)", async () => {
    catalogue = [produit("lampe")];
    const d = await donneesAccueil(cadre([{ type: "hero" }, { type: "texte" }], { structure: "monoproduit" }));
    expect(d.pieces.get(-1)!.slug).toBe("lampe");
    expect(d.vente).not.toBeNull();
  });

  test("les avis du produit vendu, comme sur sa fiche, quand la boutique a le module", async () => {
    catalogue = [produit("lampe")];
    avisProduit = { data: { total: 3, moyenne: 4.7, repartition: { "1": 0, "2": 0, "3": 0, "4": 1, "5": 2 }, avis: [] }, error: null };
    const d = await donneesAccueil(cadre([{ type: "hero" }], { structure: "monoproduit", avis: true }));
    expect(rpcs).toContainEqual({ nom: "avis_produit", args: { p_boutique_id: "b1", p_produit_id: "id-lampe", p_limite: 10 } });
    expect(d.vente!.avis!.moyenne).toBe(4.7);
  });

  test("sans le module avis, les avis du produit ne sont pas lus", async () => {
    catalogue = [produit("lampe")];
    const d = await donneesAccueil(cadre([{ type: "hero" }], { structure: "monoproduit", avis: false }));
    expect(rpcs.map((r) => r.nom)).not.toContain("avis_produit");
    expect(d.vente!.avis).toBeNull();
  });

  test("la liste des gouvernorats illisible : les 24 gouvernorats de secours, le formulaire reste utilisable", async () => {
    catalogue = [produit("lampe")];
    gouvernorats = { data: null, error: { message: "délai" } };
    const d = await donneesAccueil(cadre([{ type: "hero" }], { structure: "monoproduit" }));
    expect(d.vente!.gouvernorats).toEqual(GOUVERNORATS_SECOURS);
    expect(d.vente!.gouvernorats).toHaveLength(24);
  });

  test("un catalogue vide : rien à vendre, pas de page de vente", async () => {
    const d = await donneesAccueil(cadre([{ type: "hero" }, { type: "piece" }], { structure: "monoproduit" }));
    expect(d.pieces.size).toBe(0);
    expect(d.vente).toBeNull();
    const e = await donneesAccueil(cadre([{ type: "hero" }], { structure: "monoproduit" }));
    expect(e.pieces.size).toBe(0);
    expect(e.vente).toBeNull();
  });

  test("le premier produit sans déclinaison n'est pas vendu", async () => {
    catalogue = [produit("vide", 0)];
    const d = await donneesAccueil(cadre([{ type: "hero" }], { structure: "monoproduit" }));
    expect(d.pieces.size).toBe(0);
    expect(d.vente).toBeNull();
  });

  test("hors Monoproduit, une pièce de la saison n'ouvre pas de page de vente", async () => {
    catalogue = [produit("lampe")];
    const d = await donneesAccueil(cadre([{ type: "piece", produit: "lampe" }], { structure: "editorial", avis: true }));
    expect(d.pieces.size).toBe(1);
    expect(d.vente).toBeNull();
    expect(lectures.map((l) => l.table)).not.toContain("gouvernorats");
  });
});
