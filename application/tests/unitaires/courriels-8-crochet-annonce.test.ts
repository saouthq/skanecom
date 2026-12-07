import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Le crochet des e-mails (app/_console/crochets/courriel) — audit de sécurité
   du 07/12 (migration …_comptes_et_codes, test pgTAP 218) : un appel direct à
   Supabase Auth ne fait plus partir aucun e-mail. Un code de connexion de
   vitrine part seulement pour une adresse annoncée par une vitrine, cinq par
   heure au plus ; une invitation ou un mot de passe que GoTrue envoie
   lui-même, seulement s'ils ont été annoncés. La signature, la base, l'envoi
   et l'anti-robots sont simulés, puis rendus. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "COURRIELS_CROCHET_SECRET"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
process.env.COURRIELS_CROCHET_SECRET = "v1,whsec_c2VjcmV0";

const vraiCrochet = { ...(await import("@/lib/courriels/crochet")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
const vraiService = { ...(await import("@/lib/console/service")) };
const vraiTurnstile = { ...(await import("@/lib/turnstile")) };

let appels: { fn: string; args: Record<string, unknown> }[] = [];
let reponsesBase: Record<string, unknown> = {};
let envoyes: { a: string; sujet: string }[] = [];
let antiRobots = false;

mock.module("@/lib/courriels/crochet", () => ({ ...vraiCrochet, signatureValide: async () => true }));
mock.module("@/lib/courriels/envoi", () => ({
  ...vraiEnvoi,
  envoyer: async (e: { a: string; sujet: string }) => { envoyes.push(e); return { ok: true }; },
}));
mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      appels.push({ fn, args });
      return { data: reponsesBase[fn] ?? null, error: null };
    },
  }),
}));
mock.module("@/lib/turnstile", () => ({ ...vraiTurnstile, turnstileActif: () => antiRobots }));

const { POST } = await import("@/app/%5Fconsole/crochets/courriel/route");

afterAll(() => {
  mock.module("@/lib/courriels/crochet", () => vraiCrochet);
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/turnstile", () => vraiTurnstile);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  appels = [];
  reponsesBase = {};
  envoyes = [];
  antiRobots = false;
});

const evenement = (type: string) => ({
  user: { email: "leila@exemple.tn" },
  email_data: { email_action_type: type, token: "12345678", token_hash: "jeton", site_url: "https://console.skanecom.com" },
});
const crochet = (type: string) => POST(new Request("https://console.skanecom.com/crochets/courriel", {
  method: "POST", body: JSON.stringify(evenement(type)), headers: { "content-type": "application/json" },
}));

describe("un code de connexion de vitrine", () => {
  test("une adresse qu'aucune vitrine n'a annoncée (un appel direct à /otp) : rien ne part, 403", async () => {
    reponsesBase.console_code_courriel = { permis: false, raison: "annonce" };
    const r = await crochet("magiclink");
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: { http_code: 403, message: "Adresse non annoncée par une vitrine" } });
    expect(envoyes).toEqual([]);
    expect(appels).toEqual([{ fn: "console_code_courriel", args: { p_email: "leila@exemple.tn" } }]);
  });

  test("annoncée par une vitrine : le code part — même sans anti-robots", async () => {
    reponsesBase.console_code_courriel = { permis: true, boutique: "b1", verifiee: false };
    for (const type of ["magiclink", "email", "signup"]) {
      expect((await crochet(type)).status).toBe(200);
    }
    expect(envoyes.map((e) => e.a)).toEqual(["leila@exemple.tn", "leila@exemple.tn", "leila@exemple.tn"]);
  });

  test("le sixième de l'heure pour cette adresse : refusé, 429", async () => {
    reponsesBase.console_code_courriel = { permis: false, raison: "limite" };
    const r = await crochet("email");
    expect(r.status).toBe(429);
    expect(envoyes).toEqual([]);
  });

  test("l'anti-robots actif : une annonce non vérifiée ne suffit pas", async () => {
    antiRobots = true;
    reponsesBase.console_code_courriel = { permis: true, boutique: "b1", verifiee: false };
    expect((await crochet("magiclink")).status).toBe(403);
    reponsesBase.console_code_courriel = { permis: true, boutique: "b1", verifiee: true };
    expect((await crochet("magiclink")).status).toBe(200);
    expect(envoyes).toHaveLength(1);
  });

  test("la base ne répond pas : rien ne part", async () => {
    const r = await crochet("magiclink");
    expect(r.status).toBe(403);
    expect(envoyes).toEqual([]);
  });
});

describe("un lien d'accès que GoTrue envoie lui-même", () => {
  test("une invitation ou un mot de passe que personne n'a annoncé (POST /recover en direct) : rien ne part", async () => {
    for (const type of ["invite", "recovery"]) {
      const r = await crochet(type);
      expect(r.status).toBe(403);
    }
    expect(envoyes).toEqual([]);
    expect(appels).toEqual([
      { fn: "console_lien_annonce", args: { p_email: "leila@exemple.tn", p_type: "invite" } },
      { fn: "console_lien_annonce", args: { p_email: "leila@exemple.tn", p_type: "recovery" } },
    ]);
  });

  test("annoncé (le déploiement, pour le premier administrateur) : il part", async () => {
    reponsesBase.console_lien_annonce = true;
    expect((await crochet("invite")).status).toBe(200);
    expect(envoyes).toHaveLength(1);
  });
});

describe("ce qui suit une session ouverte n'est pas concerné", () => {
  test("une preuve récente, un changement d'adresse : ils partent sans annonce", async () => {
    expect((await crochet("reauthentication")).status).toBe(200);
    expect((await crochet("email_change")).status).toBe(200);
    expect(appels).toEqual([]);
    expect(envoyes).toHaveLength(2);
  });
});
