import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { titreBoutique } from "@/lib/console/titre-boutique";

/* Le titre de l'onglet d'une page de boutique dans la console
   (lib/console/titre-boutique.ts) : son nom, pas son identifiant d'adresse.
   La base (public.console_boutique) est un faux `fetch` ; hors requête, la
   lecture par requête (lib/par-requete.ts) s'exécute simplement. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
const BASE = "http://base-essai.invalid";

afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

let lu: unknown = null;
let statut = 200;
let demandes: { url: string; corps: Record<string, unknown> }[] = [];

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
  lu = null;
  statut = 200;
  demandes = [];
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    demandes.push({ url: String(url), corps: JSON.parse(String(init?.body ?? "{}")) });
    return statut === 200 ? Response.json(lu) : Response.json({ code: "P0001", message: "refusé", details: null, hint: null }, { status: statut });
  }) as unknown as typeof fetch;
});

describe("titreBoutique — « Équipe · Maison Selma »", () => {
  test("l'onglet puis le nom de la boutique, séparés d'un point médian", async () => {
    lu = { boutique: { nom: "Maison Selma" } };
    expect(await titreBoutique(Promise.resolve({ slug: "maison-selma" }), "Équipe")).toBe("Équipe · Maison Selma");
  });

  test("sans onglet : le nom seul", async () => {
    lu = { boutique: { nom: "Maymar" } };
    expect(await titreBoutique(Promise.resolve({ slug: "maymar" }))).toBe("Maymar");
    expect(await titreBoutique(Promise.resolve({ slug: "maymar" }), "")).toBe("Maymar");
  });

  test("la boutique est lue par console_boutique, avec son identifiant d'adresse", async () => {
    lu = { boutique: { nom: "Maymar" } };
    await titreBoutique(Promise.resolve({ slug: "maymar" }), "Support");
    expect(demandes).toEqual([{ url: `${BASE}/rest/v1/rpc/console_boutique`, corps: { p_slug: "maymar" } }]);
  });

  test("les accents et l'arabe du nom sont gardés tels quels", async () => {
    lu = { boutique: { nom: "Dar Âlia — دار عالية" } };
    expect(await titreBoutique(Promise.resolve({ slug: "dar-alia" }), "Réglages")).toBe("Réglages · Dar Âlia — دار عالية");
  });

  test("une boutique introuvable : l'identifiant d'adresse tient lieu de nom", async () => {
    lu = null;
    expect(await titreBoutique(Promise.resolve({ slug: "inconnue" }), "Équipe")).toBe("Équipe · inconnue");
  });

  test("une boutique sans nom, ou une réponse sans boutique : l'identifiant d'adresse", async () => {
    lu = { boutique: {} };
    expect(await titreBoutique(Promise.resolve({ slug: "sans-nom" }))).toBe("sans-nom");
    lu = { autre: 1 };
    expect(await titreBoutique(Promise.resolve({ slug: "sans-nom" }))).toBe("sans-nom");
  });

  test("la base refuse la lecture : l'identifiant d'adresse, sans lever", async () => {
    statut = 400;
    expect(await titreBoutique(Promise.resolve({ slug: "maymar" }), "Équipe")).toBe("Équipe · maymar");
  });
});
