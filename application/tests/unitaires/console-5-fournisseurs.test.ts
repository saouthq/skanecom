import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Les fournisseurs : un appel inoffensif à chacun (e-mails, SMS, SkanFact,
   Konnect, Cloudflare), ce qu'il dit (répond, clé refusée, injoignable), et
   le tour noté en base. Tout le réseau est un faux `fetch` routé par
   adresse : aucun appel ne sort, la base n'est pas touchée. */

const ENV = [
  "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "COURRIELS_ENVOI", "SMS_ENVOI",
  "SKANFACT_URL", "SKANFACT_ENTREPRISE", "SKANFACT_CLE", "CLOUDFLARE_DOMAINES",
] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
const BASE = "https://base-essai.invalid";
const LOCALE = "http://localhost:59999";

const { essayerFournisseurs } = await import("@/lib/console/fournisseurs");
import type { Essai } from "@/lib/console/fournisseurs";

type Envoi = { url: string; entetes: Headers; corps?: unknown; redirect?: RequestRedirect; signal?: AbortSignal | null };
let envois: Envoi[] = [];
let routes: Record<string, () => Response> = {};

beforeEach(() => {
  for (const k of ENV) delete process.env[k];
  process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
  envois = [];
  routes = {};
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    envois.push({ url: u, entetes: new Headers(init?.headers), corps: init?.body ? JSON.parse(String(init.body)) : undefined, redirect: init?.redirect, signal: init?.signal });
    const cle = Object.keys(routes).find((debut) => u.startsWith(debut));
    if (cle) return routes[cle]();
    if (u.includes("/rest/v1/rpc/fournisseurs_noter")) return new Response(null, { status: 204 });
    if (u.includes("/payments/000000000000000000000000")) return Response.json({ errors: [{ message: "Unauthorized" }] }, { status: 401 });
    throw new Error(`appel inattendu : ${u}`);
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

const de = (essais: Essai[], cle: Essai["cle"]) => essais.find((e) => e.cle === cle)!;
const envoiVers = (debut: string) => envois.find((e) => e.url.startsWith(debut))!;
const coupure = (nom: string) => () => { throw new DOMException("coupé", nom); };
const injoignable = () => { throw new TypeError("fetch failed"); };
/** La connexion tombe juste après les en-têtes : le statut est arrivé, mais le
 *  corps ne se lit plus (text() échoue) ni ne s'abandonne (cancel() échoue). */
const corpsCoupe = (status: number) => () =>
  new Response(new ReadableStream({ start(c) { c.error(new TypeError("connexion coupée")); } }), { status });

describe("essayerFournisseurs — rien de branché", () => {
  test("les cinq fournisseurs, dans l'ordre ; chacun dit pourquoi il ne répond pas", async () => {
    const essais = await essayerFournisseurs();
    expect(essais.map((e) => e.cle)).toEqual(["courriels", "sms", "skanfact", "konnect", "cloudflare"]);
    expect(de(essais, "courriels")).toEqual({ cle: "courriels", mode: "aucun", ok: false, duree_ms: null, detail: "Aucun fournisseur : aucun e-mail ne part (COURRIELS_ENVOI)." });
    expect(de(essais, "sms")).toEqual({ cle: "sms", mode: "aucun", ok: null, duree_ms: null, detail: "Non branché : les codes passent par Supabase Auth (SMS_ENVOI « aucun »)." });
    expect(de(essais, "skanfact")).toEqual({ cle: "skanfact", mode: "aucun", ok: null, duree_ms: null, detail: "Non branché (SKANFACT_URL « aucune »)." });
    expect(de(essais, "cloudflare")).toEqual({ cle: "cloudflare", mode: "aucun", ok: null, duree_ms: null, detail: "Non branché : les domaines se branchent à la main (CLOUDFLARE_DOMAINES « aucun »)." });
  });

  test("Konnect est toujours essayé : sans clé il refuse (401), et c'est la réponse attendue", async () => {
    const k = de(await essayerFournisseurs(), "konnect");
    expect(k).toMatchObject({ cle: "konnect", mode: "reel", ok: true, detail: null });
    expect(k.duree_ms).toBeGreaterThanOrEqual(0);
    expect(envoiVers("https://api.konnect.network/api/v2/payments/").url).toBe("https://api.konnect.network/api/v2/payments/000000000000000000000000");
  });

  test("le tour est noté en base, tel qu'il est rendu", async () => {
    const essais = await essayerFournisseurs();
    const note = envoiVers(`${BASE}/rest/v1/rpc/fournisseurs_noter`);
    expect(note.corps).toEqual({ p_essais: JSON.parse(JSON.stringify(essais)) });
  });

  test("la base injoignable ou sans clé de service : le tour est rendu quand même (le suivant le notera)", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(await essayerFournisseurs()).toHaveLength(5);
    process.env.SUPABASE_SERVICE_ROLE_KEY = "cle";
    routes[`${BASE}/rest/v1/rpc/fournisseurs_noter`] = () => Response.json({ message: "panne" }, { status: 500 });
    expect(await essayerFournisseurs()).toHaveLength(5);
  });
});

describe("les e-mails", () => {
  test("Resend répond : la clé est lue en Bearer, aucune redirection suivie", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_123:Maymar <bonjour@skanecom.com>";
    routes["https://api.resend.com/domains"] = () => Response.json({ data: [] });
    const e = de(await essayerFournisseurs(), "courriels");
    expect(e).toMatchObject({ mode: "reel", ok: true, detail: null });
    expect(typeof e.duree_ms).toBe("number");
    const envoi = envoiVers("https://api.resend.com/domains");
    expect(envoi.entetes.get("authorization")).toBe("Bearer re_123");
    expect(envoi.redirect).toBe("manual");
    expect(envoi.signal).toBeInstanceOf(AbortSignal);
  });

  test("une clé Resend « envoi seul » (restricted_api_key) est reconnue : elle envoie", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_envoi";
    routes["https://api.resend.com/domains"] = () => Response.json({ name: "restricted_api_key", message: "This API key is restricted to only send emails" }, { status: 401 });
    expect(de(await essayerFournisseurs(), "courriels")).toMatchObject({ ok: true, detail: "Clé d'envoi seule : reconnue par Resend (elle envoie, elle ne lit pas les domaines)." });
  });

  test("une clé Resend refusée : « Clé refusée (HTTP 401) »", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_fausse";
    routes["https://api.resend.com/domains"] = () => Response.json({ name: "validation_error", message: "API key is invalid" }, { status: 401 });
    expect(de(await essayerFournisseurs(), "courriels")).toMatchObject({ ok: false, detail: "Clé refusée (HTTP 401)" });
  });

  test("Resend en panne : « Répond HTTP 503 »", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_123";
    routes["https://api.resend.com/domains"] = () => new Response("indisponible", { status: 503 });
    expect(de(await essayerFournisseurs(), "courriels")).toMatchObject({ ok: false, detail: "Répond HTTP 503" });
  });

  test("Brevo : la clé passe dans « api-key » ; une clé refusée (403) le dit", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1";
    routes["https://api.brevo.com/v3/account"] = () => new Response(null, { status: 403 });
    const e = de(await essayerFournisseurs(), "courriels");
    expect(e).toMatchObject({ mode: "reel", ok: false, detail: "Clé refusée (HTTP 403)" });
    expect(envoiVers("https://api.brevo.com/v3/account").entetes.get("api-key")).toBe("xkeysib-1");
  });

  test("le relais local : son simulateur répond à la place de Resend", async () => {
    process.env.COURRIELS_ENVOI = "relais";
    process.env.NEXT_PUBLIC_SUPABASE_URL = `${LOCALE}/`;
    routes[`${LOCALE}/email-dev/resend/domains`] = () => Response.json({ data: [] });
    expect(de(await essayerFournisseurs(), "courriels")).toMatchObject({ mode: "local", ok: true });
  });

  test("l'aperçu : rien ne part, on n'appelle personne", async () => {
    process.env.COURRIELS_ENVOI = "apercu";
    const essais = await essayerFournisseurs();
    expect(de(essais, "courriels")).toEqual({ cle: "courriels", mode: "apercu", ok: null, duree_ms: null, detail: "Aperçu : les e-mails sont gardés pour la console, rien ne part." });
    expect(envois.some((e) => e.url.includes("resend") || e.url.includes("brevo"))).toBe(false);
  });

  test("pas de réponse dans le délai : « Pas de réponse en 8 secondes »", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_123";
    routes["https://api.resend.com/domains"] = coupure("TimeoutError");
    expect(de(await essayerFournisseurs(), "courriels")).toMatchObject({ ok: false, detail: "Pas de réponse en 8 secondes" });
  });

  test("un appel annulé se dit de même ; un réseau coupé : « Injoignable »", async () => {
    process.env.COURRIELS_ENVOI = "brevo:x";
    routes["https://api.brevo.com/v3/account"] = coupure("AbortError");
    expect(de(await essayerFournisseurs(), "courriels").detail).toBe("Pas de réponse en 8 secondes");
    routes["https://api.brevo.com/v3/account"] = injoignable;
    expect(de(await essayerFournisseurs(), "courriels")).toMatchObject({ ok: false, detail: "Injoignable" });
  });

  test("Resend répond mais son corps se coupe : illisible, il ne prouve pas une clé « envoi seul » — le statut seul parle", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_envoi";
    routes["https://api.resend.com/domains"] = corpsCoupe(401);
    expect(de(await essayerFournisseurs(), "courriels")).toMatchObject({ mode: "reel", ok: false, detail: "Clé refusée (HTTP 401)" });
    routes["https://api.resend.com/domains"] = corpsCoupe(200);
    expect(de(await essayerFournisseurs(), "courriels")).toMatchObject({ mode: "reel", ok: true, detail: null });
  });

  test("un corps qui ne se laisse pas abandonner (connexion tombée) n'empêche pas de lire le statut", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1";
    routes["https://api.brevo.com/v3/account"] = corpsCoupe(200);
    const e = de(await essayerFournisseurs(), "courriels");
    expect(e).toMatchObject({ mode: "reel", ok: true, detail: null });
    expect(e.duree_ms).toBeGreaterThanOrEqual(0);
    routes["https://api.brevo.com/v3/account"] = corpsCoupe(403);
    expect(de(await essayerFournisseurs(), "courriels")).toMatchObject({ ok: false, detail: "Clé refusée (HTTP 403)" });
  });
});

describe("les SMS", () => {
  test("Twilio : le compte lu par son identifiant, en authentification Basic", async () => {
    process.env.SMS_ENVOI = "twilio:AC123:jeton-secret:+21671000000";
    routes["https://api.twilio.com/2010-04-01/Accounts/AC123.json"] = () => Response.json({ sid: "AC123" });
    expect(de(await essayerFournisseurs(), "sms")).toMatchObject({ mode: "reel", ok: true, detail: null });
    expect(envoiVers("https://api.twilio.com/").entetes.get("authorization")).toBe(`Basic ${btoa("AC123:jeton-secret")}`);
  });

  test("Twilio : un identifiant de compte à caractères spéciaux est encodé dans l'adresse", async () => {
    process.env.SMS_ENVOI = "twilio:A C/1:j";
    routes["https://api.twilio.com/"] = () => new Response(null, { status: 401 });
    expect(de(await essayerFournisseurs(), "sms").detail).toBe("Clé refusée (HTTP 401)");
    expect(envoiVers("https://api.twilio.com/").url).toBe("https://api.twilio.com/2010-04-01/Accounts/A%20C%2F1.json");
  });

  test("Twilio sans identifiants : l'appel part quand même et dit le refus", async () => {
    process.env.SMS_ENVOI = "twilio";
    routes["https://api.twilio.com/"] = () => new Response(null, { status: 404 });
    expect(de(await essayerFournisseurs(), "sms")).toMatchObject({ ok: false, detail: "Répond HTTP 404" });
  });

  test("un essai qui lève (identifiants non encodables) est noté en échec, sans arrêter les autres", async () => {
    process.env.SMS_ENVOI = "twilio:compte€:jeton";
    const essais = await essayerFournisseurs();
    const s = de(essais, "sms");
    expect(s).toMatchObject({ cle: "sms", mode: "aucun", ok: false, duree_ms: null });
    expect(s.detail!.length).toBeGreaterThan(0);
    expect(s.detail!.length).toBeLessThanOrEqual(200);
    expect(essais).toHaveLength(5);
  });

  test("le relais local : les SMS vont au journal, rien n'est appelé", async () => {
    process.env.SMS_ENVOI = "relais";
    expect(de(await essayerFournisseurs(), "sms")).toEqual({ cle: "sms", mode: "local", ok: null, duree_ms: null, detail: "Local : les SMS vont au journal du relais (.outils/sms.log)." });
  });
});

describe("SkanFact", () => {
  const brancher = (url: string) => {
    process.env.SKANFACT_URL = url;
    process.env.SKANFACT_ENTREPRISE = "skanecom";
    process.env.SKANFACT_CLE = "sk_cle";
  };

  test("une recherche de client sans résultat : la clé est lue, rien n'est créé", async () => {
    brancher("https://skanfact.tn");
    routes["https://skanfact.tn/v1/entreprises/skanecom/clients"] = () => Response.json({ clients: [] });
    expect(de(await essayerFournisseurs(), "skanfact")).toMatchObject({ mode: "reel", ok: true, detail: null });
    const envoi = envoiVers("https://skanfact.tn/");
    expect(envoi.url).toBe("https://skanfact.tn/v1/entreprises/skanecom/clients?identifiant=skanecom-essai");
    expect(envoi.entetes.get("authorization")).toBe("Bearer sk_cle");
  });

  test("SkanFact en local (127.0.0.1 ou localhost) : mode local", async () => {
    brancher("http://127.0.0.1:59998");
    routes["http://127.0.0.1:59998/"] = () => Response.json({ clients: [] });
    expect(de(await essayerFournisseurs(), "skanfact").mode).toBe("local");
  });

  test("une clé refusée (401 ou 403) : « Clé refusée (HTTP …) »", async () => {
    brancher("https://skanfact.tn");
    routes["https://skanfact.tn/"] = () => new Response(null, { status: 403 });
    expect(de(await essayerFournisseurs(), "skanfact")).toMatchObject({ ok: false, detail: "Clé refusée (HTTP 403)" });
  });

  test("une panne : la raison de SkanFact en français", async () => {
    brancher("https://skanfact.tn");
    routes["https://skanfact.tn/"] = () => new Response(null, { status: 502 });
    expect(de(await essayerFournisseurs(), "skanfact")).toMatchObject({ ok: false, detail: "SkanFact ne répond pas pour l'instant (erreur 502)" });
    routes["https://skanfact.tn/"] = injoignable;
    expect(de(await essayerFournisseurs(), "skanfact").detail).toBe("SkanFact ne répond pas");
  });
});

describe("Konnect", () => {
  test("Konnect en panne (5xx) : « Répond HTTP 503 »", async () => {
    routes["https://api.konnect.network/"] = () => new Response(null, { status: 503 });
    expect(de(await essayerFournisseurs(), "konnect")).toMatchObject({ mode: "reel", ok: false, detail: "Répond HTTP 503" });
  });

  test("Konnect injoignable : « Injoignable »", async () => {
    routes["https://api.konnect.network/"] = injoignable;
    expect(de(await essayerFournisseurs(), "konnect")).toMatchObject({ ok: false, detail: "Injoignable" });
  });

  test("Konnect muet : « Pas de réponse en 8 secondes »", async () => {
    routes["https://api.konnect.network/"] = coupure("TimeoutError");
    expect(de(await essayerFournisseurs(), "konnect").detail).toBe("Pas de réponse en 8 secondes");
  });

  test("en local, le relais de la base joue Konnect", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = LOCALE;
    routes[`${LOCALE}/rest/v1/rpc/`] = () => new Response(null, { status: 204 });
    const k = de(await essayerFournisseurs(), "konnect");
    expect(k).toMatchObject({ mode: "local", ok: true });
    expect(envois.some((e) => e.url === `${LOCALE}/konnect-dev/api/v2/payments/000000000000000000000000`)).toBe(true);
  });
});

describe("Cloudflare", () => {
  test("branché : la zone est lue avec le jeton, l'identifiant encodé", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z 1:tok-cf";
    routes["https://api.cloudflare.com/"] = () => Response.json({ success: true, result: { id: "z 1" } });
    expect(de(await essayerFournisseurs(), "cloudflare")).toMatchObject({ mode: "reel", ok: true });
    const envoi = envoiVers("https://api.cloudflare.com/");
    expect(envoi.url).toBe("https://api.cloudflare.com/client/v4/zones/z%201");
    expect(envoi.entetes.get("authorization")).toBe("Bearer tok-cf");
  });

  test("un jeton refusé : « Clé refusée (HTTP 403) »", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z1:tok";
    routes["https://api.cloudflare.com/"] = () => new Response(null, { status: 403 });
    expect(de(await essayerFournisseurs(), "cloudflare").detail).toBe("Clé refusée (HTTP 403)");
  });

  test("le relais local : son simulateur de noms personnalisés répond", async () => {
    process.env.CLOUDFLARE_DOMAINES = "relais";
    process.env.NEXT_PUBLIC_SUPABASE_URL = LOCALE;
    routes[`${LOCALE}/cloudflare-dev/`] = () => Response.json({ success: true, result: [] });
    routes[`${LOCALE}/rest/v1/rpc/`] = () => new Response(null, { status: 204 });
    expect(de(await essayerFournisseurs(), "cloudflare")).toMatchObject({ mode: "local", ok: true });
    expect(envoiVers(`${LOCALE}/cloudflare-dev/`).url).toBe(`${LOCALE}/cloudflare-dev/client/v4/zones/dev/custom_hostnames?hostname=essai.local`);
  });
});
