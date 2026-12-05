import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

/* Une lecture de la console (lib/console/lecture.ts) : une fonction
   public.console_* appelée une fois par requête pour les mêmes arguments.
   `headers()` de next/headers est remplacé par un double (`requete` : l'objet
   des en-têtes de la requête simulée ; null : hors requête, il lève comme le
   vrai) ; `fetch` aussi, qui compte les appels à la base (adresse en
   .invalid : rien ne peut partir). Tout est remis en place après. */

const vrai = { ...(await import("next/headers")) };
let requete: object | null = null;
mock.module("next/headers", () => ({
  ...vrai,
  headers: async () => {
    if (!requete) throw new Error("`headers` was called outside a request scope");
    return requete;
  },
}));
const { lecture } = await import("@/lib/console/lecture");

const CLES = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const origine = Object.fromEntries(CLES.map((k) => [k, process.env[k]]));
const fetchOrigine = globalThis.fetch;
let appels: { fonction: string; corps: unknown }[] = [];
let reponse: (fonction: string) => Response = (f) => Response.json({ fonction: f, n: appels.length });

beforeEach(() => {
  requete = null;
  appels = [];
  reponse = (f) => Response.json({ fonction: f, n: appels.length });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.essai.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-essai";
  globalThis.fetch = (async (entree: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
    const fonction = url.split("/rest/v1/rpc/")[1]?.split("?")[0] ?? url;
    appels.push({ fonction, corps: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    return reponse(fonction);
  }) as typeof fetch;
});

const remettre = () => {
  globalThis.fetch = fetchOrigine;
  for (const k of CLES) {
    if (origine[k] === undefined) delete process.env[k];
    else process.env[k] = origine[k];
  }
};
afterEach(remettre);
afterAll(() => {
  remettre();
  mock.module("next/headers", () => vrai);
});

describe("lecture", () => {
  test("rend ce que la fonction de la base rend, données et erreur", async () => {
    const r = await lecture("console_pilotage", { p_acteur: "a" });
    expect(r).toEqual({ data: { fonction: "console_pilotage", n: 1 }, error: null });
    expect(appels).toEqual([{ fonction: "console_pilotage", corps: { p_acteur: "a" } }]);
  });

  test("une erreur de la base revient dans `error`, sans lever", async () => {
    reponse = () => Response.json({ code: "42501", message: "Administrateur requis", details: null, hint: null }, { status: 403 });
    const r = await lecture("console_pilotage");
    expect(r.data).toBeNull();
    expect(r.error?.message).toBe("Administrateur requis");
  });

  test("hors requête (une tâche planifiée), chaque appel part", async () => {
    await lecture("console_pilotage", { p_acteur: "a" });
    await lecture("console_pilotage", { p_acteur: "a" });
    expect(appels).toHaveLength(2);
  });

  test("dans une requête, le layout et la page partagent la même lecture", async () => {
    requete = {};
    const [a, b] = await Promise.all([lecture("console_pilotage", { p_acteur: "a" }), lecture("console_pilotage", { p_acteur: "a" })]);
    const c = await lecture("console_pilotage", { p_acteur: "a" });
    expect(appels).toHaveLength(1);
    expect(a).toBe(b);
    expect(c).toBe(a);
  });

  test("d'autres arguments, une autre fonction ou une autre requête : une autre lecture", async () => {
    requete = {};
    await lecture("console_pilotage", { p_acteur: "a" });
    await lecture("console_pilotage", { p_acteur: "b" });
    await lecture("console_sante", { p_acteur: "a" });
    await lecture("console_sante");
    requete = {};
    await lecture("console_pilotage", { p_acteur: "a" });
    expect(appels.map((x) => x.fonction)).toEqual(["console_pilotage", "console_pilotage", "console_sante", "console_sante", "console_pilotage"]);
  });

  test("sans clé de service, la lecture échoue — et l'échec n'est pas gardé pour la requête", async () => {
    requete = {};
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await expect(lecture("console_pilotage")).rejects.toThrow(/SUPABASE_SERVICE_ROLE_KEY n'est pas configurée/);
    process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-essai";
    const r = await lecture("console_pilotage");
    expect(r.error).toBeNull();
    expect(appels).toHaveLength(1);
  });
});
