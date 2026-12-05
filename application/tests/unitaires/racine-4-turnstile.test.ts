import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { cleSiteTurnstile, ipDuVisiteur, turnstileActif, verifierTurnstile } from "@/lib/turnstile";

/* Turnstile côté serveur : deux secrets du Worker (TURNSTILE_CLE_SITE,
   TURNSTILE_SECRET), lus dans process.env ; la vérification du jeton passe
   par fetch, remplacé ici par un double. */

const ENV = ["TURNSTILE_CLE_SITE", "TURNSTILE_SECRET"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;

function poser(cle: string | undefined, secret: string | undefined) {
  if (cle === undefined) delete process.env.TURNSTILE_CLE_SITE;
  else process.env.TURNSTILE_CLE_SITE = cle;
  if (secret === undefined) delete process.env.TURNSTILE_SECRET;
  else process.env.TURNSTILE_SECRET = secret;
}

type Envoi = { url: string; methode?: string; corps: URLSearchParams; signal?: AbortSignal | null };
let envois: Envoi[] = [];
let reponse: () => Promise<Response> = async () => Response.json({ success: true });
let journal: ReturnType<typeof spyOn>;

beforeEach(() => {
  poser("0x4AAAAAAA-site", "0x4AAAAAAA-secret");
  envois = [];
  reponse = async () => Response.json({ success: true });
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    envois.push({ url: String(url), methode: init?.method, corps: init?.body as URLSearchParams, signal: init?.signal });
    return reponse();
  }) as unknown as typeof fetch;
  journal = spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  journal.mockRestore();
});
afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

describe("turnstileActif : les deux clés posées", () => {
  test("la clé du site et le secret posés : la vérification est active", () => {
    expect(turnstileActif()).toBe(true);
  });

  test("l'une ou l'autre absente : inactive", () => {
    poser(undefined, "s");
    expect(turnstileActif()).toBe(false);
    poser("c", undefined);
    expect(turnstileActif()).toBe(false);
    poser(undefined, undefined);
    expect(turnstileActif()).toBe(false);
  });

  test("« aucune » ou « aucun » comptent comme absentes", () => {
    poser("aucune", "s");
    expect(turnstileActif()).toBe(false);
    poser("c", "aucun");
    expect(turnstileActif()).toBe(false);
  });

  test("une clé faite d'espaces compte comme absente", () => {
    poser("   ", "s");
    expect(turnstileActif()).toBe(false);
  });
});

describe("cleSiteTurnstile : la clé publique pour la page", () => {
  test("rendue sans ses espaces quand la vérification est active", () => {
    poser("  0x4AAA-cle  ", "secret");
    expect(cleSiteTurnstile()).toBe("0x4AAA-cle");
  });

  test("null quand le secret manque, même si la clé du site est posée", () => {
    poser("0x4AAA-cle", "");
    expect(cleSiteTurnstile()).toBeNull();
  });
});

describe("verifierTurnstile : le jeton du visiteur", () => {
  test("vérification inactive : vrai d'office, sans appeler Cloudflare", async () => {
    poser(undefined, undefined);
    expect(await verifierTurnstile(undefined, null)).toBe(true);
    poser("c", "aucune");
    expect(await verifierTurnstile("jeton", "1.2.3.4")).toBe(true);
    expect(envois).toEqual([]);
  });

  test("un jeton absent, vide ou qui n'est pas du texte est refusé sans appel", async () => {
    expect(await verifierTurnstile(undefined, null)).toBe(false);
    expect(await verifierTurnstile("", null)).toBe(false);
    expect(await verifierTurnstile(123, null)).toBe(false);
    expect(await verifierTurnstile({ jeton: "x" }, null)).toBe(false);
    expect(envois).toEqual([]);
  });

  test("un jeton de plus de 2048 signes est refusé ; 2048 tout juste est envoyé", async () => {
    expect(await verifierTurnstile("x".repeat(2049), null)).toBe(false);
    expect(envois).toHaveLength(0);
    expect(await verifierTurnstile("x".repeat(2048), null)).toBe(true);
    expect(envois).toHaveLength(1);
  });

  test("le jeton part en POST vers siteverify, avec le secret et l'adresse du visiteur", async () => {
    poser("site", "  le-secret ");
    expect(await verifierTurnstile("jeton-abc", "41.226.10.20")).toBe(true);
    expect(envois).toHaveLength(1);
    const [e] = envois;
    expect(e.url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(e.methode).toBe("POST");
    expect(e.corps.get("secret")).toBe("le-secret");
    expect(e.corps.get("response")).toBe("jeton-abc");
    expect(e.corps.get("remoteip")).toBe("41.226.10.20");
    expect(e.signal).toBeInstanceOf(AbortSignal);
  });

  test("sans adresse connue, rien n'est envoyé pour remoteip", async () => {
    await verifierTurnstile("jeton", null);
    expect(envois[0].corps.has("remoteip")).toBe(false);
  });

  test("Cloudflare refuse le jeton (success: false) : refusé", async () => {
    reponse = async () => Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await verifierTurnstile("deja-servi", null)).toBe(false);
    expect(journal).not.toHaveBeenCalled();
  });

  test("Cloudflare injoignable : le visiteur passe, et le journal le dit", async () => {
    globalThis.fetch = mock(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await verifierTurnstile("jeton", null)).toBe(true);
    expect(journal).toHaveBeenCalledTimes(1);
    expect(String(journal.mock.calls[0][0])).toContain("Turnstile injoignable");
    expect(String(journal.mock.calls[0][0])).toContain("fetch failed");
  });

  test("une réponse illisible (pas du JSON) : le visiteur passe, le journal dit le code HTTP", async () => {
    reponse = async () => new Response("<html>502</html>", { status: 502 });
    expect(await verifierTurnstile("jeton", null)).toBe(true);
    expect(String(journal.mock.calls[0][0])).toContain("HTTP 502");
  });

  test("une réponse JSON sans « success » booléen : le visiteur passe aussi", async () => {
    reponse = async () => Response.json({ success: "true" });
    expect(await verifierTurnstile("jeton", null)).toBe(true);
    expect(journal).toHaveBeenCalledTimes(1);
  });

  test("le message d'une panne est tronqué (120 signes de l'erreur au plus)", async () => {
    globalThis.fetch = mock(async () => {
      throw new Error("x".repeat(500));
    }) as unknown as typeof fetch;
    await verifierTurnstile("jeton", null);
    const message = String(journal.mock.calls[0][0]);
    expect(message.length).toBeLessThan(200);
  });
});

describe("ipDuVisiteur : l'adresse donnée par Cloudflare", () => {
  const requete = (entetes: Record<string, string>) => new Request("https://maymar.tn/contact", { headers: entetes });

  test("cf-connecting-ip d'abord", () => {
    expect(ipDuVisiteur(requete({ "cf-connecting-ip": "41.226.10.20", "x-forwarded-for": "10.0.0.1" }))).toBe("41.226.10.20");
  });

  test("à défaut, la première adresse de x-forwarded-for, sans ses espaces", () => {
    expect(ipDuVisiteur(requete({ "x-forwarded-for": " 197.0.0.5 , 10.0.0.1, 10.0.0.2" }))).toBe("197.0.0.5");
  });

  test("aucune en-tête : null", () => {
    expect(ipDuVisiteur(requete({}))).toBeNull();
  });
});
