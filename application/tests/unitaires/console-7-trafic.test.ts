import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { APPLICATION, configTrafic, lireReponse, lireTrafic, releverTrafic } from "@/lib/console/trafic";

/* Le trafic lu chez Cloudflare (lib/console/trafic.ts) : la clé lue dans les
   secrets, la réponse GraphQL triée (les Workers de SkanEcom seuls), les
   refus dits en français, la reprise d'une panne passagère. Un faux `fetch`
   tient lieu de Cloudflare et de la base ; l'attente de trois secondes entre
   deux essais est court-circuitée. */

const ENV = ["CLOUDFLARE_TRAFIC", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
const setTimeoutAvant = globalThis.setTimeout;
const remettreEnv = () => {
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
};
afterAll(() => {
  globalThis.fetch = fetchAvant;
  globalThis.setTimeout = setTimeoutAvant;
  remettreEnv();
});

const BASE = "http://base-essai.invalid";

describe("configTrafic — la clé en lecture (CLOUDFLARE_TRAFIC)", () => {
  afterEach(remettreEnv);

  test("« compte:<id>:<jeton> » : la lecture réelle chez Cloudflare", () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    expect(configTrafic()).toEqual({ mode: "reel", compte: "abc123", jeton: "jeton-xyz" });
  });

  test("les espaces autour du secret sont ignorés", () => {
    process.env.CLOUDFLARE_TRAFIC = "  compte:abc123:jeton-xyz\n";
    expect(configTrafic()).toEqual({ mode: "reel", compte: "abc123", jeton: "jeton-xyz" });
  });

  test("« relais » : la lecture simulée du poste de développement", () => {
    process.env.CLOUDFLARE_TRAFIC = "relais";
    expect(configTrafic()).toEqual({ mode: "local", compte: "dev", jeton: "relais-local-cloudflare" });
    process.env.CLOUDFLARE_TRAFIC = " relais ";
    expect(configTrafic().mode).toBe("local");
  });

  test("rien, « aucun », un genre inconnu ou une pièce manquante : non branché", () => {
    const aucun = { mode: "aucun", compte: "", jeton: "" };
    delete process.env.CLOUDFLARE_TRAFIC;
    expect(configTrafic()).toEqual(aucun);
    for (const v of ["", "aucun", "compte:abc", "compte::jeton", "compte:abc:", "cle:abc:jeton", "Compte:abc:jeton", "RELAIS"]) {
      process.env.CLOUDFLARE_TRAFIC = v;
      expect(configTrafic()).toEqual(aucun);
    }
  });

  test("le Worker principal s'appelle skanecom-application hors construction", () => {
    expect(APPLICATION).toBe("skanecom-application");
  });
});

const ligne = (script: string, heure: string, s: Record<string, number> = {}, q: Record<string, number | undefined> = {}) => ({
  sum: { requests: 120, errors: 2, subrequests: 340, ...s },
  quantiles: { cpuTimeP50: 4200, cpuTimeP99: 18750, ...q },
  dimensions: { datetimeHour: heure, scriptName: script },
});
const reponse = (lignes: unknown[]) => ({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: lignes }] } }, errors: null });

describe("lireReponse — les heures des Workers de SkanEcom", () => {
  test("une heure du Worker principal : requêtes, erreurs, sous-requêtes, temps de calcul en ms", () => {
    const r = lireReponse(reponse([ligne("skanecom-application", "2026-12-05T10:00:00Z")]));
    expect(r).toEqual({
      ok: true,
      heures: [{ heure: "2026-12-05T10:00:00Z", script: "skanecom-application", principal: true, requetes: 120, erreurs: 2, sous_requetes: 340, cpu_p50: 4.2, cpu_p99: 18.75 }],
    });
  });

  test("les autres Workers de SkanEcom sont gardés, mais pas comme principal", () => {
    const r = lireReponse(reponse([ligne("skanecom-routeur-apercu", "2026-12-05T10:00:00Z")]));
    expect(r.ok && r.heures[0]).toMatchObject({ script: "skanecom-routeur-apercu", principal: false });
  });

  test("les Workers d'autres projets du compte sont écartés", () => {
    const r = lireReponse(reponse([
      ligne("autre-projet", "2026-12-05T10:00:00Z"), ligne("SkanEcom-application", "2026-12-05T10:00:00Z"),
      ligne("skanecom-application", "2026-12-05T11:00:00Z"),
    ]));
    expect(r.ok && r.heures.map((h) => h.heure)).toEqual(["2026-12-05T11:00:00Z"]);
  });

  test("une ligne sans heure ou sans nom de Worker est écartée", () => {
    const r = lireReponse(reponse([
      { sum: { requests: 1 }, dimensions: { scriptName: "skanecom-application" } },
      { sum: { requests: 1 }, dimensions: { datetimeHour: "2026-12-05T10:00:00Z" } },
      { sum: { requests: 1 } },
    ]));
    expect(r).toEqual({ ok: true, heures: [] });
  });

  test("le temps de calcul (en µs chez Cloudflare) est arrondi au centième de milliseconde", () => {
    const r = lireReponse(reponse([ligne("skanecom-application", "h", {}, { cpuTimeP50: 12345, cpuTimeP99: 1 })]));
    expect(r.ok && [r.heures[0].cpu_p50, r.heures[0].cpu_p99]).toEqual([12.35, 0]);
  });

  test("un temps de calcul absent ou non fini reste inconnu (null), pas zéro", () => {
    const r = lireReponse(reponse([
      ligne("skanecom-application", "h1", {}, { cpuTimeP50: undefined, cpuTimeP99: Number.NaN }),
      { sum: { requests: 3 }, dimensions: { datetimeHour: "h2", scriptName: "skanecom-application" } },
    ]));
    expect(r.ok && r.heures.map((h) => [h.cpu_p50, h.cpu_p99])).toEqual([[null, null], [null, null]]);
  });

  test("les compteurs sont des entiers positifs : arrondis, jamais négatifs, zéro s'ils manquent", () => {
    const r = lireReponse(reponse([
      ligne("skanecom-application", "h1", { requests: 10.6, errors: -3, subrequests: 0.4 }),
      { dimensions: { datetimeHour: "h2", scriptName: "skanecom-application" } },
    ]));
    expect(r.ok && r.heures.map((h) => [h.requetes, h.erreurs, h.sous_requetes])).toEqual([[11, 0, 0], [0, 0, 0]]);
  });

  test("l'ordre rendu par Cloudflare est gardé", () => {
    const r = lireReponse(reponse([ligne("skanecom-application", "h3"), ligne("skanecom-application", "h1"), ligne("skanecom-application", "h2")]));
    expect(r.ok && r.heures.map((h) => h.heure)).toEqual(["h3", "h1", "h2"]);
  });

  test("un compte sans aucune invocation : une lecture réussie et vide", () => {
    expect(lireReponse({ data: { viewer: { accounts: [{}] } } })).toEqual({ ok: true, heures: [] });
  });

  test("une erreur GraphQL : « Cloudflare refuse la lecture » et son message", () => {
    expect(lireReponse({ data: null, errors: [{ message: "not authorized for that account" }] }))
      .toEqual({ ok: false, raison: "Cloudflare refuse la lecture : not authorized for that account" });
  });

  test("une erreur sans message dit « erreur » ; un message trop long est coupé à 200 caractères", () => {
    expect(lireReponse({ errors: [{}] })).toEqual({ ok: false, raison: "Cloudflare refuse la lecture : erreur" });
    const r = lireReponse({ errors: [{ message: "x".repeat(500) }] });
    expect(!r.ok && r.raison).toBe(`Cloudflare refuse la lecture : ${"x".repeat(200)}`);
  });

  test("une liste d'erreurs vide n'est pas une erreur", () => {
    expect(lireReponse({ ...reponse([]), errors: [] })).toEqual({ ok: true, heures: [] });
  });

  test("une réponse sans comptes, nulle ou d'une autre forme : illisible", () => {
    for (const j of [null, undefined, {}, { data: null }, { data: { viewer: {} } }, { data: { viewer: { accounts: {} } } }, "texte"]) {
      expect(lireReponse(j)).toEqual({ ok: false, raison: "Réponse illisible de Cloudflare." });
    }
  });

  test("aucun compte : l'identifiant du compte ne correspond pas à la clé", () => {
    expect(lireReponse({ data: { viewer: { accounts: [] } } }))
      .toEqual({ ok: false, raison: "Compte introuvable : l'identifiant du compte ne correspond pas à la clé." });
  });
});

/* ------------------------------------------------------ les lectures */

type Appel = { url: string; init: RequestInit; corps: Record<string, unknown> };
let appels: Appel[] = [];
let repondre: (a: Appel, n: number) => Response | Promise<Response> = () => Response.json(reponse([]));
let attentes: number[] = [];

beforeEach(() => {
  appels = [];
  attentes = [];
  repondre = () => Response.json(reponse([]));
  process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const a: Appel = { url: String(url), init: init ?? {}, corps: JSON.parse(String(init?.body ?? "{}")) };
    appels.push(a);
    return repondre(a, appels.length);
  }) as unknown as typeof fetch;
  // L'attente entre deux essais (3 s) passe tout de suite ; sa durée est notée.
  globalThis.setTimeout = ((f: () => void, ms?: number) => {
    attentes.push(ms ?? 0);
    queueMicrotask(f);
    return 0;
  }) as unknown as typeof setTimeout;
});
afterEach(() => {
  globalThis.setTimeout = setTimeoutAvant;
  remettreEnv();
});

const MAINTENANT = new Date("2026-12-05T10:42:17.123Z");
const cloudflare = (a: Appel) => !a.url.startsWith(BASE) || a.url.includes("/cloudflare-dev/");

describe("lireTrafic — les 25 dernières heures", () => {
  test("non branché : rien n'est demandé à Cloudflare, et la console dit quoi poser", async () => {
    delete process.env.CLOUDFLARE_TRAFIC;
    expect(await lireTrafic(MAINTENANT)).toEqual({ mode: "aucun", ok: null, detail: "Non branché : posez la clé en lecture (CLOUDFLARE_TRAFIC).", heures: [] });
    expect(appels).toHaveLength(0);
  });

  test("en vrai : un POST à l'API GraphQL de Cloudflare, la clé en Bearer, le compte en variable", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    repondre = () => Response.json(reponse([ligne("skanecom-application", "2026-12-05T10:00:00Z")]));
    const r = await lireTrafic(MAINTENANT);
    expect(r).toMatchObject({ mode: "reel", ok: true, detail: null });
    expect(r.heures).toHaveLength(1);
    expect(appels).toHaveLength(1);
    expect(appels[0].url).toBe("https://api.cloudflare.com/client/v4/graphql");
    expect(appels[0].init.method).toBe("POST");
    const h = new Headers(appels[0].init.headers);
    expect(h.get("authorization")).toBe("Bearer jeton-xyz");
    expect(h.get("content-type")).toBe("application/json");
    expect(h.get("user-agent")).toBe("SkanEcom-trafic/1");
    expect(appels[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(String(appels[0].corps.query)).toContain("workersInvocationsAdaptive");
  });

  test("la fenêtre : de l'heure pleine d'il y a 25 heures jusqu'à maintenant, à la seconde", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    await lireTrafic(MAINTENANT);
    expect(appels[0].corps.variables).toEqual({ compte: "abc123", depuis: "2026-12-04T09:00:00Z", jusque: "2026-12-05T10:42:17Z" });
  });

  test("en local : la même lecture, par le relais du poste", async () => {
    process.env.CLOUDFLARE_TRAFIC = "relais";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321//";
    await lireTrafic(MAINTENANT);
    expect(appels[0].url).toBe("http://127.0.0.1:54321/cloudflare-dev/client/v4/graphql");
    expect(new Headers(appels[0].init.headers).get("authorization")).toBe("Bearer relais-local-cloudflare");
    expect((appels[0].corps.variables as { compte: string }).compte).toBe("dev");
  });

  test("une réponse illisible de Cloudflare : un échec, avec sa raison", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    repondre = () => Response.json({ data: { viewer: { accounts: [] } } });
    expect(await lireTrafic(MAINTENANT)).toEqual({
      mode: "reel", ok: false, detail: "Compte introuvable : l'identifiant du compte ne correspond pas à la clé.", heures: [],
    });
  });

  test("HTTP 401 ou 403 : clé refusée", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    repondre = () => new Response("non", { status: 401 });
    expect((await lireTrafic(MAINTENANT)).detail).toBe("Clé refusée (HTTP 401)");
    repondre = () => Response.json({ errors: [{ message: "interdit" }] }, { status: 403 });
    expect((await lireTrafic(MAINTENANT)).detail).toBe("Clé refusée (HTTP 403)");
  });

  test("HTTP 400 « Authentication failed » (clé inconnue) ou codes 9106 / 10000 : clé refusée", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    repondre = () => Response.json({ errors: [{ code: 1, message: "Authentication failed" }] }, { status: 400 });
    expect((await lireTrafic(MAINTENANT)).detail).toBe("Clé refusée (HTTP 400)");
    repondre = () => Response.json({ errors: [{ code: 9106, message: "Missing X-Auth-Key" }] }, { status: 400 });
    expect((await lireTrafic(MAINTENANT)).detail).toBe("Clé refusée (HTTP 400)");
    repondre = () => Response.json({ errors: [{ code: 10000 }] }, { status: 400 });
    expect((await lireTrafic(MAINTENANT)).detail).toBe("Clé refusée (HTTP 400)");
  });

  test("une autre erreur HTTP : son code et son message, coupé à 160 caractères", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    repondre = () => Response.json({ errors: [{ code: 7, message: "bad query" }] }, { status: 400 });
    expect(await lireTrafic(MAINTENANT)).toEqual({ mode: "reel", ok: false, detail: "Cloudflare répond HTTP 400 : bad query", heures: [] });
    repondre = () => Response.json({ errors: [{ message: "y".repeat(400) }] }, { status: 400 });
    expect((await lireTrafic(MAINTENANT)).detail).toBe(`Cloudflare répond HTTP 400 : ${"y".repeat(160)}`);
    repondre = () => new Response("<html>", { status: 502 });
    expect((await lireTrafic(MAINTENANT)).detail).toBe("Cloudflare répond HTTP 502");
  });

  test("pas de réponse dans le délai : « Pas de réponse en 20 secondes »", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    repondre = () => { throw new DOMException("délai", "TimeoutError"); };
    expect(await lireTrafic(MAINTENANT)).toEqual({ mode: "reel", ok: false, detail: "Pas de réponse en 20 secondes", heures: [] });
    repondre = () => { throw new DOMException("coupé", "AbortError"); };
    expect((await lireTrafic(MAINTENANT)).detail).toBe("Pas de réponse en 20 secondes");
  });

  test("Cloudflare injoignable : le temps écoulé est dit", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    repondre = () => { throw new TypeError("fetch failed"); };
    const r = await lireTrafic(MAINTENANT);
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/^Cloudflare injoignable \(après \d+[.,]\d s\)$/);
  });

  test("le temps écoulé avant « Cloudflare injoignable » s'écrit à la française, avec une virgule (« 0,4 s »)", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    repondre = () => { throw new TypeError("fetch failed"); };
    expect((await lireTrafic(MAINTENANT)).detail).toMatch(/^Cloudflare injoignable \(après \d+,\d s\)$/);
  });
});

describe("lireTrafic — une panne passagère se retente", () => {
  beforeEach(() => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
  });

  test("un seul essai par défaut : pas de reprise, même sur une panne", async () => {
    repondre = () => new Response("", { status: 503 });
    expect((await lireTrafic(MAINTENANT)).detail).toBe("Cloudflare répond HTTP 503");
    expect(appels).toHaveLength(1);
    expect(attentes).toEqual([]);
  });

  test("deux essais : une erreur 5xx se retente après trois secondes, et la seconde lecture fait foi", async () => {
    repondre = (_a, n) => (n === 1 ? new Response("", { status: 500 }) : Response.json(reponse([ligne("skanecom-application", "h")])));
    const r = await lireTrafic(MAINTENANT, 2);
    expect(r).toMatchObject({ mode: "reel", ok: true, detail: null });
    expect(r.heures).toHaveLength(1);
    expect(appels).toHaveLength(2);
    expect(attentes).toEqual([3000]);
  });

  test("trop d'appels (429) se retente aussi", async () => {
    repondre = (_a, n) => (n === 1 ? new Response("", { status: 429 }) : Response.json(reponse([])));
    expect((await lireTrafic(MAINTENANT, 2)).ok).toBe(true);
    expect(appels).toHaveLength(2);
  });

  test("un délai dépassé se retente", async () => {
    repondre = (_a, n) => {
      if (n === 1) throw new DOMException("délai", "TimeoutError");
      return Response.json(reponse([]));
    };
    expect((await lireTrafic(MAINTENANT, 2)).ok).toBe(true);
  });

  test("deux échecs : le dernier est dit, avec le nombre d'essais", async () => {
    repondre = () => new Response("", { status: 503 });
    expect(await lireTrafic(MAINTENANT, 2)).toEqual({ mode: "reel", ok: false, detail: "Cloudflare répond HTTP 503 (2 essais)", heures: [] });
    expect(appels).toHaveLength(2);
  });

  test("trois essais permis : on s'arrête au premier qui réussit", async () => {
    repondre = (_a, n) => (n < 3 ? new Response("", { status: 502 }) : Response.json(reponse([])));
    expect((await lireTrafic(MAINTENANT, 3)).ok).toBe(true);
    expect(appels).toHaveLength(3);
    expect(attentes).toEqual([3000, 3000]);
  });

  test("une clé refusée ne se retente pas : réessayer n'y changerait rien", async () => {
    repondre = () => new Response("", { status: 401 });
    expect((await lireTrafic(MAINTENANT, 2)).detail).toBe("Clé refusée (HTTP 401)");
    expect(appels).toHaveLength(1);
  });

  test("une réponse lue mais refusée (erreur GraphQL) ne se retente pas", async () => {
    repondre = () => Response.json({ errors: [{ message: "quota" }] });
    expect((await lireTrafic(MAINTENANT, 2)).detail).toBe("Cloudflare refuse la lecture : quota");
    expect(appels).toHaveLength(1);
  });
});

describe("releverTrafic — lire, puis noter dans la base", () => {
  test("le relevé est noté par trafic_noter, tel qu'il a été lu", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    repondre = (a) => (a.url.startsWith(BASE) ? new Response(null, { status: 204 }) : Response.json(reponse([ligne("skanecom-application", "2026-12-05T10:00:00Z")])));
    const r = await releverTrafic();
    expect(r.ok).toBe(true);
    const note = appels.find((a) => a.url === `${BASE}/rest/v1/rpc/trafic_noter`);
    expect(note?.corps).toEqual({ p_mode: "reel", p_ok: true, p_detail: null, p_heures: r.heures });
    expect(appels.filter(cloudflare)).toHaveLength(1);
  });

  test("non branché : le relevé « aucun » est noté quand même", async () => {
    delete process.env.CLOUDFLARE_TRAFIC;
    repondre = () => new Response(null, { status: 204 });
    const r = await releverTrafic();
    expect(r.mode).toBe("aucun");
    expect(appels.map((a) => a.url)).toEqual([`${BASE}/rest/v1/rpc/trafic_noter`]);
    expect(appels[0].corps).toMatchObject({ p_mode: "aucun", p_ok: null });
  });

  test("la base absente ne fait pas échouer le relevé : le tour suivant le notera", async () => {
    delete process.env.CLOUDFLARE_TRAFIC;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(await releverTrafic()).toMatchObject({ mode: "aucun", ok: null });
  });

  test("les essais demandés sont transmis à la lecture", async () => {
    process.env.CLOUDFLARE_TRAFIC = "compte:abc123:jeton-xyz";
    let n = 0;
    repondre = (a) => (a.url.startsWith(BASE) ? new Response(null, { status: 204 }) : ++n === 1 ? new Response("", { status: 500 }) : Response.json(reponse([])));
    expect((await releverTrafic(2)).ok).toBe(true);
    expect(n).toBe(2);
  });
});
