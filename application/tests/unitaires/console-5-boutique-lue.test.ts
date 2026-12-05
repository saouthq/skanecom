import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Une boutique vue de la console (public.console_boutique), lue par le
   client de service. La base est un faux `fetch` ; hors requête, parRequete
   exécute la lecture à chaque appel. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-essai.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";

const { boutiqueConsole } = await import("@/lib/console/boutique-lue");

type Envoi = { url: string; corps: unknown; entetes: Headers };
let envois: Envoi[] = [];
let reponse: () => Response = () => Response.json(null);

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-essai.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
  envois = [];
  reponse = () => Response.json(null);
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    envois.push({ url: String(url), corps: JSON.parse(String(init?.body ?? "null")), entetes: new Headers(init?.headers) });
    return reponse();
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

describe("boutiqueConsole — une boutique vue de la console", () => {
  test("elle appelle public.console_boutique avec l'identifiant d'adresse, par la clé de service", async () => {
    reponse = () => Response.json({ boutique: { id: "b1", slug: "maymar", nom: "Maymar" } });
    const r = await boutiqueConsole("maymar");
    expect(envois).toHaveLength(1);
    expect(envois[0].url).toBe("http://base-essai.invalid/rest/v1/rpc/console_boutique");
    expect(envois[0].corps).toEqual({ p_slug: "maymar" });
    expect(envois[0].entetes.get("apikey")).toBe("cle-service-de-test");
    expect(envois[0].entetes.get("x-application-name")).toBe("skanecom-console");
    expect(r).toEqual({ data: { boutique: { id: "b1", slug: "maymar", nom: "Maymar" } }, error: null });
  });

  test("une boutique inconnue : data vaut null, sans erreur", async () => {
    expect(await boutiqueConsole("inconnue")).toEqual({ data: null, error: null });
  });

  test("une erreur de la base est rendue telle quelle, sans lever", async () => {
    reponse = () => Response.json({ code: "42501", message: "Seul un administrateur…", details: null, hint: null }, { status: 403 });
    const r = await boutiqueConsole("maymar");
    expect(r.data).toBeNull();
    expect(r.error).toMatchObject({ code: "42501", message: "Seul un administrateur…" });
  });

  test("hors requête, chaque appel relit la base (aucune mémoire entre deux requêtes)", async () => {
    await boutiqueConsole("maymar");
    await boutiqueConsole("maymar");
    expect(envois).toHaveLength(2);
  });

  test("sans la clé de service, la lecture échoue en le disant", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await expect(boutiqueConsole("maymar")).rejects.toThrow("SUPABASE_SERVICE_ROLE_KEY");
    expect(envois).toHaveLength(0);
  });
});
