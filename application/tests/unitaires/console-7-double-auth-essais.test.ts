import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* La vérification du code de la double authentification
   (app/_console/double-authentification/verifier) — audit du 07/12 : la base
   compte les essais (…_essais_double_auth, test pgTAP 215) ; la route le lui
   demande AVANT de vérifier le code, et remet le compteur à zéro APRÈS une
   vérification réussie. La session (clientSession) et les cookies sont
   simulés, puis rendus à la fin. */

const vraisEntetes = { ...(await import("next/headers")) };
const vraieSession = { ...(await import("@/lib/console/session")) };

let appels: string[] = [];
let refusEssai: { message: string; hint?: string } | null = null;
let codeBon = true;

mock.module("next/headers", () => ({
  ...vraisEntetes,
  cookies: async () => ({ get: () => undefined, delete: () => {} }),
}));
mock.module("@/lib/console/session", () => ({
  ...vraieSession,
  clientSession: async () => ({
    rpc: async (fn: string) => {
      appels.push(fn);
      return { data: null, error: fn === "compte_essai_double_auth" ? refusEssai : null };
    },
    auth: {
      mfa: {
        challengeAndVerify: async () => {
          appels.push("challengeAndVerify");
          return { data: null, error: codeBon ? null : { message: "Invalid TOTP code entered" } };
        },
      },
    },
  }),
}));

const { POST } = await import("@/app/%5Fconsole/double-authentification/verifier/route");

afterAll(() => {
  mock.module("next/headers", () => vraisEntetes);
  mock.module("@/lib/console/session", () => vraieSession);
});

beforeEach(() => {
  appels = [];
  refusEssai = null;
  codeBon = true;
});

const envoyer = (code: string) => {
  const corps = new FormData();
  corps.set("facteur", "f-1");
  corps.set("code", code);
  return POST(new Request("https://console.skanecom.com/double-authentification/verifier", {
    method: "POST", body: corps,
    headers: { origin: "https://console.skanecom.com", host: "console.skanecom.com", accept: "application/json" },
  }));
};

describe("double-authentification/verifier — le compteur d'essais", () => {
  test("le compteur est demandé AVANT la vérification ; réussie, il est remis à zéro APRÈS", async () => {
    const r = await envoyer("123 456");
    expect(await r.json()).toEqual({ ok: true, suite: "/" });
    expect(appels).toEqual(["compte_essai_double_auth", "challengeAndVerify", "compte_double_auth_reussie"]);
  });

  test("un code faux : refusé, et le compteur n'est pas remis à zéro (l'essai reste compté)", async () => {
    codeBon = false;
    expect(await (await envoyer("000000")).json()).toEqual({ ok: false, erreur: "Code incorrect ou expiré : réessayez avec le code suivant." });
    expect(appels).toEqual(["compte_essai_double_auth", "challengeAndVerify"]);
  });

  test("trop d'essais : le code n'est même pas vérifié, et le message de la base dit quand réessayer", async () => {
    refusEssai = { message: "Trop d'essais : réessayez dans 12 minutes.", hint: "essais" };
    expect(await (await envoyer("123456")).json()).toEqual({ ok: false, erreur: "Trop d'essais : réessayez dans 12 minutes." });
    expect(appels).toEqual(["compte_essai_double_auth"]);
  });

  test("le compteur ne répond pas : le code n'est pas vérifié (rien ne passe sans compte)", async () => {
    refusEssai = { message: "permission denied for function compte_essai_double_auth" };
    expect(await (await envoyer("123456")).json()).toEqual({ ok: false, erreur: "Le code n'a pas pu être vérifié : rechargez la page, puis réessayez." });
    expect(appels).toEqual(["compte_essai_double_auth"]);
  });

  test("un code mal formé n'est pas un essai : refusé avant le compteur", async () => {
    expect(await (await envoyer("12345")).json()).toEqual({ ok: false, erreur: "Le code fait six chiffres." });
    expect(appels).toEqual([]);
  });
});
