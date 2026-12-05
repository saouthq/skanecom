import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { clientService } from "@/lib/console/service";

/* Le client de service de la console (lib/console/service.ts). Aucune base
   n'est jointe : `fetch` est remplacé, le temps de chaque essai, par un
   double qui note la requête et répond comme PostgREST. L'adresse de la base
   est en .invalid : rien ne pourrait partir, même par erreur. */

const URL_ESSAI = "http://supabase.essai.invalid";
const CLE_ESSAI = "cle-service-essai";
const CLES = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const origine = Object.fromEntries(CLES.map((k) => [k, process.env[k]]));
const fetchOrigine = globalThis.fetch;

type Requete = { url: string; methode: string; entetes: Headers; corps: unknown };
let requetes: Requete[] = [];
let reponse: () => Response = () => Response.json({ ok: true });

beforeEach(() => {
  requetes = [];
  reponse = () => Response.json({ ok: true });
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_ESSAI;
  process.env.SUPABASE_SERVICE_ROLE_KEY = CLE_ESSAI;
  globalThis.fetch = (async (entree: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
    const corps = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body ?? null;
    requetes.push({ url, methode: init?.method ?? "GET", entetes: new Headers(init?.headers), corps });
    return reponse();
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
afterAll(remettre);

const rpc = () => requetes.filter((r) => r.url.includes("/rest/v1/rpc/"));

describe("clientService", () => {
  test("sans clé de service, une erreur dit quoi configurer", () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(() => clientService()).toThrow(
      "Console : SUPABASE_SERVICE_ROLE_KEY n'est pas configurée (secret du Worker ; en local : application/.dev.vars)",
    );
  });

  test("sans adresse de la base, la même erreur", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect(() => clientService("1.2.3.4")).toThrow(/SUPABASE_SERVICE_ROLE_KEY n'est pas configurée/);
  });

  test("une clé vide compte comme absente", () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "";
    expect(() => clientService()).toThrow(/n'est pas configurée/);
  });

  test("une fonction console_* est appelée en POST sur /rest/v1/rpc, arguments en corps", async () => {
    const { data, error } = await clientService("41.226.10.20").rpc("console_essai", { p_acteur: "a", p_n: 3 });
    expect(error).toBeNull();
    expect(data).toEqual({ ok: true });
    const [r] = rpc();
    expect(rpc()).toHaveLength(1);
    expect(r.url).toBe(`${URL_ESSAI}/rest/v1/rpc/console_essai`);
    expect(r.methode).toBe("POST");
    expect(r.corps).toEqual({ p_acteur: "a", p_n: 3 });
  });

  test("la requête porte la clé de service, le nom de l'application et l'adresse IP à tracer", async () => {
    await clientService("41.226.10.20").rpc("console_essai");
    const e = rpc()[0].entetes;
    expect(e.get("apikey")).toBe(CLE_ESSAI);
    expect(e.get("authorization")).toBe(`Bearer ${CLE_ESSAI}`);
    expect(e.get("x-application-name")).toBe("skanecom-console");
    expect(e.get("x-console-ip")).toBe("41.226.10.20");
  });

  test("sans adresse IP (ou null), l'en-tête est vide, jamais « undefined » ni « null »", async () => {
    await clientService().rpc("console_essai");
    await clientService(null).rpc("console_essai");
    expect(rpc().map((r) => r.entetes.get("x-console-ip"))).toEqual(["", ""]);
  });

  test("une erreur de la base revient dans `error`, sans lever", async () => {
    reponse = () => Response.json({ code: "P0001", message: "Administrateur requis", details: null, hint: null }, { status: 400 });
    const { data, error } = await clientService().rpc("console_essai");
    expect(data).toBeNull();
    expect(error?.message).toBe("Administrateur requis");
    expect(error?.code).toBe("P0001");
  });

  test("la clé est relue à chaque appel : la changer change le client suivant", async () => {
    await clientService().rpc("console_essai");
    process.env.SUPABASE_SERVICE_ROLE_KEY = "autre-cle";
    await clientService().rpc("console_essai");
    expect(rpc().map((r) => r.entetes.get("apikey"))).toEqual([CLE_ESSAI, "autre-cle"]);
  });
});
