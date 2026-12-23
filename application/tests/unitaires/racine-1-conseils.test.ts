import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

/* Les conseils d'une boutique (lib/conseils.ts, migration …_conseils) : ce
   que la vitrine lit — un conseil, la liste, ceux qui citent une fiche ou un
   rayon, leurs produits avec prix et stock réels — et ce qui s'en déduit
   (temps de lecture, sommaire, « mis à jour »). Le client Supabase est le
   vrai (créé sans réseau) ; ses portes `rpc` et `from` sont remplacées le
   temps de ce fichier par un double qui note chaque appel. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const { supabase } = await import("@/lib/supabase");
const { apercuDe, chargeConseil, chercheConseils, conseilsCitant, listeConseils, minutesDeLecture, misAJourLe, produitsDuConseil, sommaire } = await import("@/lib/conseils");

type Reponse = { data: unknown; error: { message: string } | null };
type Chaine = [string, unknown[]][];
const rpcs: { nom: string; args: Record<string, unknown> }[] = [];
const lectures: { table: string; chaine: Chaine }[] = [];
let repondRpc: (nom: string) => Reponse = () => ({ data: null, error: null });
let repondTable: () => Reponse = () => ({ data: [], error: null });

function requete(table: string) {
  const chaine: Chaine = [];
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in"]) b[m] = (...a: unknown[]) => { chaine.push([m, a]); return b; };
  b.then = (ok: (r: Reponse) => unknown, ko: (e: unknown) => unknown) => {
    lectures.push({ table, chaine });
    return Promise.resolve(repondTable()).then(ok, ko);
  };
  return b;
}

const portes = { rpc: supabase.rpc, from: supabase.from };
beforeAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = (nom: string, args: Record<string, unknown>) => {
    rpcs.push({ nom, args });
    return Promise.resolve(repondRpc(nom));
  };
  (supabase as unknown as Record<string, unknown>).from = requete;
});
afterAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = portes.rpc;
  (supabase as unknown as Record<string, unknown>).from = portes.from;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
beforeEach(() => {
  rpcs.length = 0;
  lectures.length = 0;
  repondRpc = () => ({ data: null, error: null });
  repondTable = () => ({ data: [], error: null });
});

const JETON = "3f2b1c9e-0000-4000-8000-1234567890ab";
const CONSEIL = { slug: "choisir-sa-valise-cabine", titre_fr: "Comment choisir sa valise cabine", produits: ["valise-rigide-turenne-2-0"], rayons: [] };

describe("apercuDe — l'aperçu de l'éditeur, dans l'adresse interne", () => {
  test("« <boutique>~<jeton>.<version> » : la boutique et le jeton", () => {
    expect(apercuDe(`escale-bagages~${JETON}.7`)).toEqual({ boutique: "escale-bagages", jeton: JETON });
    expect(apercuDe(`escale-bagages~${JETON.toUpperCase()}.1`)).toEqual({ boutique: "escale-bagages", jeton: JETON.toUpperCase() });
  });
  test("sans jeton, ou un jeton qui n'en a pas la forme : pas un aperçu", () => {
    for (const s of [undefined, "", "escale-bagages", "escale-bagages~fin", "escale-bagages~pas-un-jeton.3"]) expect(apercuDe(s)).toBeNull();
  });
});

describe("chargeConseil — un conseil à son adresse", () => {
  test("publié : lu pour la boutique et l'adresse demandées", async () => {
    repondRpc = () => ({ data: CONSEIL, error: null });
    expect(await chargeConseil("b-1", "choisir-sa-valise-cabine")).toEqual(CONSEIL as never);
    expect(rpcs).toEqual([{ nom: "conseil_publique", args: { p_boutique_id: "b-1", p_slug: "choisir-sa-valise-cabine" } }]);
  });
  test("dans l'aperçu de l'éditeur : avec son brouillon, même hors ligne", async () => {
    repondRpc = () => ({ data: CONSEIL, error: null });
    await chargeConseil("b-1", "choisir-sa-valise-cabine", `escale-bagages~${JETON}.4`);
    expect(rpcs).toEqual([{ nom: "apercu_conseil", args: { p_slug: "escale-bagages", p_jeton: JETON, p_conseil: "choisir-sa-valise-cabine" } }]);
  });
  test("une adresse sans conseil : rien (la vitrine répond « introuvable »)", async () => {
    expect(await chargeConseil("b-1", "inconnu")).toBeNull();
    repondRpc = () => ({ data: undefined, error: null });
    expect(await chargeConseil("b-1", "inconnu")).toBeNull();
  });
  test("une adresse qui n'a pas la forme d'un conseil ne coûte pas de requête ; quatre-vingts caractères au plus", async () => {
    for (const slug of ["Valise", "valise_cabine", "-a", "a--b", "", "été", "a".repeat(81)]) expect(await chargeConseil("b-1", slug)).toBeNull();
    expect(rpcs).toEqual([]);
    await chargeConseil("b-1", "a".repeat(80));
    expect(rpcs).toHaveLength(1);
  });
  test("une erreur de la base fait tomber la page (elle s'affiche en erreur, pas en vide)", async () => {
    repondRpc = () => ({ data: null, error: { message: "permission denied" } });
    await expect(chargeConseil("b-1", "choisir")).rejects.toThrow("Conseil illisible : permission denied");
  });
});

describe("listeConseils — les conseils publiés, les plus récents d'abord", () => {
  test("la liste de la vitrine", async () => {
    repondRpc = () => ({ data: [{ slug: "a" }, { slug: "b" }], error: null });
    expect((await listeConseils("b-1")).map((c) => c.slug)).toEqual(["a", "b"]);
    expect(rpcs).toEqual([{ nom: "conseils_publics", args: { p_boutique_id: "b-1" } }]);
  });
  test("dans l'aperçu : celle que le brouillon publiera", async () => {
    await listeConseils("b-1", `escale-bagages~${JETON}.2`);
    expect(rpcs).toEqual([{ nom: "apercu_conseils", args: { p_slug: "escale-bagages", p_jeton: JETON } }]);
  });
  test("rien : une liste vide ; une erreur : la page tombe", async () => {
    expect(await listeConseils("b-1")).toEqual([]);
    repondRpc = () => ({ data: null, error: { message: "délai" } });
    await expect(listeConseils("b-1")).rejects.toThrow("Conseils illisibles : délai");
  });
});

describe("conseilsCitant — ceux qui citent une fiche ou un rayon", () => {
  test("une fiche : par son adresse, trois au plus par défaut", async () => {
    repondRpc = () => ({ data: [{ slug: "a" }], error: null });
    expect(await conseilsCitant("b-1", { produit: "valise-cabine" })).toEqual([{ slug: "a" }] as never);
    expect(rpcs).toEqual([{ nom: "conseils_publics", args: { p_boutique_id: "b-1", p_produit: "valise-cabine", p_rayon: null, p_limite: 3 } }]);
  });
  test("un rayon, une autre limite", async () => {
    await conseilsCitant("b-1", { rayon: "valises-rigides" }, 6);
    expect(rpcs[0].args).toEqual({ p_boutique_id: "b-1", p_produit: null, p_rayon: "valises-rigides", p_limite: 6 });
  });
  test("une erreur ne coûte que la suggestion : rien", async () => {
    repondRpc = () => ({ data: null, error: { message: "délai" } });
    expect(await conseilsCitant("b-1", { produit: "x" })).toEqual([]);
    repondRpc = () => ({ data: null, error: null });
    expect(await conseilsCitant("b-1", { produit: "x" })).toEqual([]);
  });
});

describe("chercheConseils — ceux qui répondent à une recherche", () => {
  test("la question telle quelle, trois au plus par défaut", async () => {
    repondRpc = () => ({ data: [{ slug: "a" }], error: null });
    expect(await chercheConseils("b-1", "comment choisir une valise")).toEqual([{ slug: "a" }] as never);
    await chercheConseils("b-1", "valise", 2);
    expect(rpcs).toEqual([
      { nom: "chercher_conseils", args: { p_boutique_id: "b-1", p_q: "comment choisir une valise", p_limite: 3 } },
      { nom: "chercher_conseils", args: { p_boutique_id: "b-1", p_q: "valise", p_limite: 2 } },
    ]);
  });
  test("une erreur ne coûte que la suggestion : rien", async () => {
    repondRpc = () => ({ data: null, error: { message: "délai" } });
    expect(await chercheConseils("b-1", "valise")).toEqual([]);
    repondRpc = () => ({ data: null, error: null });
    expect(await chercheConseils("b-1", "valise")).toEqual([]);
  });
});

describe("produitsDuConseil — les produits liés, avec leurs prix et leur stock réels", () => {
  test("lus dans la vue de la vitrine (publiés), rendus dans l'ordre du conseil ; un produit absent est sauté", async () => {
    repondTable = () => ({ data: [{ slug: "b", id: "2" }, { slug: "a", id: "1" }], error: null });
    expect((await produitsDuConseil("b-1", ["a", "retire", "b"])).map((p) => p.slug)).toEqual(["a", "b"]);
    expect(lectures).toEqual([{ table: "vitrine_produits", chaine: [["select", ["*"]], ["eq", ["boutique_id", "b-1"]], ["in", ["slug", ["a", "retire", "b"]]]] }]);
  });
  test("aucun produit lié : aucune requête", async () => {
    expect(await produitsDuConseil("b-1", [])).toEqual([]);
    expect(lectures).toEqual([]);
  });
  test("une erreur ne coûte que les cartes : rien", async () => {
    repondTable = () => ({ data: null, error: { message: "délai" } });
    expect(await produitsDuConseil("b-1", ["a"])).toEqual([]);
    repondTable = () => ({ data: null, error: null });
    expect(await produitsDuConseil("b-1", ["a"])).toEqual([]);
  });
});

describe("minutesDeLecture — deux cents mots par minute, une minute au moins", () => {
  test("arrondi à la minute", () => {
    expect(minutesDeLecture(0)).toBe(1);
    expect(minutesDeLecture(355)).toBe(2);
    expect(minutesDeLecture(1000)).toBe(5);
  });
});

describe("sommaire — les intertitres d'un conseil, et leurs ancres", () => {
  test("les « ## » seulement, sans leurs marques ; chaque ancre tirée de son texte", () => {
    const corps = "Une intro.\n\n## Le **poids** à vide\nDu texte.\n\n### Un sous-titre\n\n## Rigide [ou souple](/categorie/valises-souples)\n\n## *En* résumé";
    expect(sommaire(corps)).toEqual([
      { texte: "Le poids à vide", ancre: "le-poids-a-vide" },
      { texte: "Rigide ou souple", ancre: "rigide-ou-souple" },
      { texte: "En résumé", ancre: "en-resume" },
    ]);
  });
  test("deux intertitres du même nom : deux ancres distinctes ; un intertitre sans lettre latine : « partie »", () => {
    expect(sommaire("## Le poids\n\n## Le poids\n\n## ؟؟").map((x) => x.ancre)).toEqual(["le-poids", "le-poids-2", "partie"]);
  });
  test("sans intertitre : rien", () => {
    expect(sommaire("Un seul paragraphe.")).toEqual([]);
  });
});

describe("misAJourLe — « mis à jour » ne se dit qu'un autre jour que la publication", () => {
  test("le même jour : rien ; un jour après ou plus : la date du changement", () => {
    expect(misAJourLe({ publie_le: "2026-12-01T09:00:00Z", modifie_le: "2026-12-01T18:00:00Z" })).toBeNull();
    expect(misAJourLe({ publie_le: "2026-12-01T09:00:00Z", modifie_le: "2026-12-02T09:00:00Z" })).toBe("2026-12-02T09:00:00Z");
  });
});
