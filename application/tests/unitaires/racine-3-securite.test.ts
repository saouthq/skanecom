import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Audit de sécurité du 07/12, côté façade (src/proxy.ts) et session de la
   console (lib/console/session.ts) :
   · les en-têtes de sécurité sur toute réponse de la façade (nosniff,
     Referrer-Policy sans écraser une règle plus stricte, HSTS en https
     seulement, sans includeSubDomains ni preload), les frame-ancestors
     intacts ;
   · les cookies de session de la console et du backoffice : HttpOnly,
     Secure en https, SameSite=Lax, sous le même nom — et pas ceux des
     vitrines, dont le navigateur lit la session.
   L'annuaire, la maintenance, les portes, les cookies de la requête
   (next/headers) et la session GoTrue (@supabase/ssr) sont simulés, puis
   rendus à la fin. */

// Copiés avant de simuler : mock.module remplace les exports en place.
const vraisEntetes = { ...(await import("next/headers")) };
const vraiSsr = { ...(await import("@supabase/ssr")) };
const vraiesPortes = { ...(await import("@/lib/console/portes")) };
const vraiAnnuaire = { ...(await import("@/lib/annuaire")) };
const vraieMaintenance = { ...(await import("@/lib/maintenance")) };

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "cle-anon-de-test";
const fetchAvant = globalThis.fetch;

type OptionsClient = { cookieOptions?: Record<string, unknown>; cookies: { getAll: () => unknown; setAll: (l: unknown[]) => void } };
let clientsCrees: OptionsClient[] = [];
let adresseDeLaConsole: string | null = "https://console.skanecom.com";
let cookiesPoses: { name: string; value: string; options: Record<string, unknown> }[] = [];

mock.module("next/headers", () => ({
  ...vraisEntetes,
  headers: async () => new Headers(),
  cookies: async () => ({
    getAll: () => [],
    set: (name: string, value: string, options: Record<string, unknown>) => cookiesPoses.push({ name, value, options }),
  }),
}));
mock.module("@supabase/ssr", () => ({
  ...vraiSsr,
  createServerClient: (_url: string, _cle: string, options: OptionsClient) => {
    clientsCrees.push(options);
    return { auth: { getUser: async () => ({ data: { user: null }, error: null }) } };
  },
}));
mock.module("@/lib/console/portes", () => ({
  ...vraiesPortes,
  HOTE_CONSOLE: "console.skanecom.test", HOTE_GESTION: "app.skanecom.test", PORTES_SEPAREES: true,
  adresseConsole: () => adresseDeLaConsole,
}));
mock.module("@/lib/annuaire", () => ({
  ...vraiAnnuaire,
  resoudre: async (hote: string) => (hote.startsWith("maymar.") ? { etat: "boutique", slug: "maymar", principal: hote } : { etat: "inconnu" }),
}));
mock.module("@/lib/maintenance", () => ({ ...vraieMaintenance, etatMaintenance: async () => ({ plateforme: null, boutiques: {} }) }));

const { NextRequest } = await import("next/server");
const { proxy } = await import("@/proxy");
const { clientSession } = await import("@/lib/console/session");
const { clientAcheteur } = await import("@/lib/supabase-acheteur");

afterAll(() => {
  mock.module("next/headers", () => vraisEntetes);
  mock.module("@supabase/ssr", () => vraiSsr);
  mock.module("@/lib/console/portes", () => vraiesPortes);
  mock.module("@/lib/annuaire", () => vraiAnnuaire);
  mock.module("@/lib/maintenance", () => vraieMaintenance);
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  clientsCrees = [];
  cookiesPoses = [];
  adresseDeLaConsole = "https://console.skanecom.com";
  globalThis.fetch = fetchAvant;
});

/** Une requête à la façade : `https://maymar.test/x`, l'hôte en en-tête comme le navigateur l'envoie. */
const demande = (adresse: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  proxy(new NextRequest(adresse, { method: init.method ?? "GET", headers: { host: new URL(adresse).host, ...init.headers } }));

describe("la façade : les en-têtes de sécurité, sur toute réponse", () => {
  test("une page de vitrine en https : nosniff, l'adresse réduite à son domaine hors du site, HSTS un an — sans includeSubDomains ni preload", async () => {
    const r = await demande("https://maymar.test/produit/valise");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(r.headers.get("strict-transport-security")).toBe("max-age=31536000");
  });

  test("les frame-ancestors restent les siens : la vitrine se laisse encadrer par elle-même et la console, la console par personne", async () => {
    expect((await demande("https://maymar.test/")).headers.get("content-security-policy")).toBe(
      "frame-ancestors 'self' https://console.skanecom.test https://app.skanecom.test");
    const console = await demande("https://console.skanecom.test/boutiques");
    expect(console.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(console.headers.get("x-frame-options")).toBe("DENY");
  });

  test("en http (en local) : pas de HSTS, le reste oui", async () => {
    for (const adresse of ["http://maymar.localhost/", "http://console.skanecom.test/connexion", "http://localhost/_b/maymar"]) {
      const r = await demande(adresse);
      expect(r.headers.has("strict-transport-security")).toBe(false);
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("referrer-policy")).not.toBeNull();
    }
  });

  test("une règle plus stricte déjà posée n'est pas écrasée : same-origin pour la console, le backoffice et le tunnel de commande", async () => {
    for (const adresse of ["https://console.skanecom.test/connexion", "https://app.skanecom.test/gestion", "https://maymar.test/commande", "https://maymar.test/compte"]) {
      const r = await demande(adresse);
      expect(r.headers.get("referrer-policy")).toBe("same-origin");
      expect(r.headers.get("strict-transport-security")).toBe("max-age=31536000");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  test("même ce que la façade sert elle-même : 404 d'une adresse interne, sonde, redirection, page d'une adresse inconnue", async () => {
    const reponses = [
      await demande("https://maymar.test/_console/etat"),
      await demande("https://maymar.test/.well-known/skanecom"),
      await demande("https://app.skanecom.test/"),
      await demande("https://app.skanecom.test/etat"),
      await demande("https://inconnue.test/"),
    ];
    expect(reponses.map((r) => r.status)).toEqual([404, 200, 307, 404, 404]);
    for (const r of reponses) {
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(r.headers.get("strict-transport-security")).toBe("max-age=31536000");
    }
  });
});

describe("les cookies de session de la console et du backoffice", () => {
  test("la façade, en rafraîchissant la session : HttpOnly, Secure en https, SameSite=Lax — console et backoffice", async () => {
    await demande("https://console.skanecom.test/boutiques");
    await demande("https://app.skanecom.test/gestion");
    expect(clientsCrees.map((c) => c.cookieOptions)).toEqual([
      { httpOnly: true, secure: true, sameSite: "lax" },
      { httpOnly: true, secure: true, sameSite: "lax" },
    ]);
  });

  test("la façade, en http (en local) : pas « Secure », sinon le navigateur refuserait le cookie", async () => {
    await demande("http://console.skanecom.test/boutiques");
    expect(clientsCrees[0].cookieOptions).toEqual({ httpOnly: true, secure: false, sameSite: "lax" });
  });

  test("aucun nom de cookie imposé : les sessions ouvertes gardent le leur", async () => {
    await demande("https://console.skanecom.test/boutiques");
    await clientSession();
    for (const c of clientsCrees) expect(c.cookieOptions).not.toHaveProperty("name");
  });

  test("les vitrines n'y passent pas : la façade n'y ouvre aucune session, et le client de l'acheteur garde ses cookies lisibles", async () => {
    await demande("https://maymar.test/commande");
    expect(clientsCrees).toEqual([]);
    await clientAcheteur();
    expect(clientsCrees[0].cookieOptions).toBeUndefined();
  });

  test("clientSession (pages et gestionnaires de la console et du backoffice) : HttpOnly, SameSite=Lax, Secure si la console est en https", async () => {
    await clientSession();
    expect(clientsCrees[0].cookieOptions).toEqual({ httpOnly: true, secure: true, sameSite: "lax" });
    adresseDeLaConsole = "http://console.localhost:4200";
    await clientSession();
    expect(clientsCrees[1].cookieOptions).toEqual({ httpOnly: true, secure: false, sameSite: "lax" });
    adresseDeLaConsole = null;
    await clientSession();
    expect(clientsCrees[2].cookieOptions).toEqual({ httpOnly: true, secure: false, sameSite: "lax" });
  });

  test("@supabase/ssr les applique bien : une session posée part en cookies HttpOnly, Secure, SameSite=Lax, sous le nom d'avant", async () => {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const jeton = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "u-1", exp: Math.floor(Date.now() / 1000) + 3600, aal: "aal1", session_id: "s-1" })}.c2lnbmF0dXJl`;
    globalThis.fetch = (async () => Response.json({ id: "u-1", aud: "authenticated", role: "authenticated", email: "selma@maymar.tn", app_metadata: {}, user_metadata: {}, created_at: "2026-12-07T00:00:00Z" })) as unknown as typeof fetch;
    // La vraie bibliothèque (non simulée) : les cookies qu'elle écrit, avec ou sans les options.
    const poser = async (cookieOptions?: { httpOnly: boolean; secure: boolean; sameSite: "lax" }) => {
      const poses: { name: string; options: Record<string, unknown> }[] = [];
      const sb = vraiSsr.createServerClient("http://base-essai.invalid", "cle-anon-de-test", {
        ...(cookieOptions ? { cookieOptions } : {}),
        cookies: { getAll: () => [], setAll: (liste) => { for (const { name, options } of liste) poses.push({ name, options: options as Record<string, unknown> }); } },
      });
      expect((await sb.auth.setSession({ access_token: jeton, refresh_token: "rafraichir" })).error).toBeNull();
      return poses;
    };
    const avant = await poser();
    const apres = await poser({ httpOnly: true, secure: true, sameSite: "lax" });
    expect(avant.length).toBeGreaterThan(0);
    expect(avant[0].options).toMatchObject({ httpOnly: false });
    expect(apres.map((p) => p.name)).toEqual(avant.map((p) => p.name));
    for (const p of apres) expect(p.options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
  });
});
