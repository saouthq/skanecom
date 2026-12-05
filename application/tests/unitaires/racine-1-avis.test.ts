import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";

/* Le vrai client Supabase (créé sans réseau), dont `rpc` est remplacé le
   temps de ce fichier par un double qui note les appels. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const { supabase } = await import("@/lib/supabase");
const avis = await import("@/lib/avis");
const communs = await import("@/lib/avis-communs");

type Reponse = { data: unknown; error: { message: string } | null };
const rpcs: { nom: string; args: Record<string, unknown> }[] = [];
let reponse: Reponse = { data: null, error: null };
const porte = supabase.rpc;
let erreurs: ReturnType<typeof spyOn>;

beforeAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = (nom: string, args: Record<string, unknown>) => {
    rpcs.push({ nom, args });
    return Promise.resolve(reponse);
  };
  erreurs = spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  (supabase as unknown as Record<string, unknown>).rpc = porte;
  erreurs.mockRestore();
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
beforeEach(() => {
  rpcs.length = 0;
  reponse = { data: null, error: null };
  erreurs.mockClear();
});

const AVIS_PRODUIT = {
  total: 12,
  moyenne: 4.6,
  repartition: { "1": 0, "2": 1, "3": 0, "4": 2, "5": 9 },
  avis: [{ id: "a1", note: 5, texte: "Très solide, roulettes silencieuses.", auteur: "Amel B.", variante_libelle: "Cabine · Noir", cree_le: "2026-11-02T10:00:00Z", reponse: null, repondu_le: null }],
};

describe("chargeAvis — les avis publiés d'un produit, lus avec sa fiche", () => {
  test("demande la première page d'avis du produit, de la taille d'une page", async () => {
    reponse = { data: AVIS_PRODUIT, error: null };
    expect(await avis.chargeAvis("b1", "p1")).toEqual(AVIS_PRODUIT);
    expect(rpcs).toEqual([{ nom: "avis_produit", args: { p_boutique_id: "b1", p_produit_id: "p1", p_limite: communs.PAGE_AVIS } }]);
  });

  test("une boutique sans le module avis : null, la fiche ne montre rien", async () => {
    reponse = { data: null, error: null };
    expect(await avis.chargeAvis("b1", "p1")).toBeNull();
  });

  test("une panne des avis ne fait pas tomber la fiche : null, et la panne est tracée", async () => {
    reponse = { data: AVIS_PRODUIT, error: { message: "délai dépassé" } };
    expect(await avis.chargeAvis("b1", "p1")).toBeNull();
    expect(erreurs).toHaveBeenCalledWith("avis_produit : délai dépassé");
  });
});

describe("pageAvis — « Voir plus », un filtre et un décalage", () => {
  test("demande la page du filtre, à partir du décalage, de la taille d'une page", async () => {
    const page = { filtre: "5", total: 9, avis: [] };
    reponse = { data: page, error: null };
    expect(await avis.pageAvis("b1", "p1", "5", 10)).toEqual(page as never);
    expect(rpcs).toEqual([{ nom: "avis_produit_page", args: { p_boutique_id: "b1", p_produit_id: "p1", p_filtre: "5", p_decalage: 10, p_limite: 10 } }]);
  });

  test("chaque filtre de la liste part tel quel (« tous », « photos », une note)", async () => {
    reponse = { data: { filtre: "tous", total: 0, avis: [] }, error: null };
    for (const f of communs.FILTRES_AVIS) await avis.pageAvis("b1", "p1", f, 0);
    expect(rpcs.map((r) => r.args.p_filtre)).toEqual([...communs.FILTRES_AVIS]);
  });

  test("une réponse vide : null", async () => {
    expect(await avis.pageAvis("b1", "p1", "tous", 0)).toBeNull();
  });

  test("une erreur : null, et la trace", async () => {
    reponse = { data: null, error: { message: "boom" } };
    expect(await avis.pageAvis("b1", "p1", "photos", 20)).toBeNull();
    expect(erreurs).toHaveBeenCalledWith("avis_produit_page : boom");
  });
});

describe("noteLisible, reprise par lib/avis", () => {
  test("c'est la même fonction que celle des avis communs (une seule écriture de la note)", () => {
    expect(avis.noteLisible).toBe(communs.noteLisible);
    expect(avis.noteLisible(4.6)).toBe("4,6");
  });
});
