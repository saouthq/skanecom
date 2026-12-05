import { describe, expect, test } from "bun:test";
import { signatureValide, signer } from "@/lib/courriels/crochet";

/* Le crochet « Send Email » de Supabase Auth : la signature des Standard
   Webhooks (HMAC-SHA256 de « id.horodatage.corps », secret « v1,whsec_… »),
   plusieurs signatures possibles, cinq minutes de tolérance. */

// Le vecteur publié par Standard Webhooks (svix) : il fixe le calcul exact.
const SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const ID = "msg_p5jXN8AQM9LWM0D4loKWxJek";
const HORODATAGE = "1614265330";
const CORPS = '{"test": 2432232314}';
const ATTENDUE = "g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";
const MAINTENANT = Number(HORODATAGE) * 1000;

const entetes = (p: Record<string, string | null> = {}) => {
  const h = new Headers();
  const valeurs: Record<string, string | null> = { "webhook-id": ID, "webhook-timestamp": HORODATAGE, "webhook-signature": `v1,${ATTENDUE}`, ...p };
  for (const [k, v] of Object.entries(valeurs)) if (v !== null) h.set(k, v);
  return h;
};

describe("signer — HMAC-SHA256 en base64, selon Standard Webhooks", () => {
  test("le vecteur de référence donne la signature publiée", async () => {
    expect(await signer(SECRET, ID, HORODATAGE, CORPS)).toBe(ATTENDUE);
  });
  test("le secret au format de Supabase (« v1,whsec_… ») donne la même signature", async () => {
    expect(await signer(`v1,${SECRET}`, ID, HORODATAGE, CORPS)).toBe(ATTENDUE);
  });
  test("le secret nu, sans préfixe, aussi", async () => {
    expect(await signer(SECRET.replace(/^whsec_/, ""), ID, HORODATAGE, CORPS)).toBe(ATTENDUE);
  });
  test("un corps différent d'un seul caractère change la signature", async () => {
    expect(await signer(SECRET, ID, HORODATAGE, '{"test": 2432232315}')).not.toBe(ATTENDUE);
  });
  test("un corps accentué est signé en UTF-8", async () => {
    const a = await signer(SECRET, ID, HORODATAGE, '{"nom":"Amel Bouazizi","ville":"Sfax é"}');
    const b = await signer(SECRET, ID, HORODATAGE, '{"nom":"Amel Bouazizi","ville":"Sfax e"}');
    expect(a).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(a).not.toBe(b);
  });
  test("un secret qui n'est pas du base64 lève une erreur", async () => {
    await expect(signer("v1,whsec_pas*du*base64", ID, HORODATAGE, CORPS)).rejects.toThrow();
  });
});

describe("signatureValide — ce que le crochet accepte", () => {
  test("la bonne signature, à l'heure : acceptée", async () => {
    expect(await signatureValide(`v1,${SECRET}`, entetes(), CORPS, MAINTENANT)).toBe(true);
  });
  test("parmi plusieurs signatures séparées d'une espace, une seule bonne suffit", async () => {
    const h = entetes({ "webhook-signature": `v1,${"A".repeat(43)}= v1,${ATTENDUE}` });
    expect(await signatureValide(SECRET, h, CORPS, MAINTENANT)).toBe(true);
  });
  test("une signature d'une autre version (v1a, v2) n'est pas prise", async () => {
    expect(await signatureValide(SECRET, entetes({ "webhook-signature": `v2,${ATTENDUE}` }), CORPS, MAINTENANT)).toBe(false);
    expect(await signatureValide(SECRET, entetes({ "webhook-signature": `v1a,${ATTENDUE}` }), CORPS, MAINTENANT)).toBe(false);
  });
  test("une signature sans virgule (sans version) est refusée", async () => {
    expect(await signatureValide(SECRET, entetes({ "webhook-signature": ATTENDUE }), CORPS, MAINTENANT)).toBe(false);
  });
  test("une signature fausse de même longueur est refusée", async () => {
    const fausse = `${ATTENDUE.slice(0, -2)}X=`;
    expect(await signatureValide(SECRET, entetes({ "webhook-signature": `v1,${fausse}` }), CORPS, MAINTENANT)).toBe(false);
  });
  test("une signature tronquée (autre longueur) est refusée", async () => {
    expect(await signatureValide(SECRET, entetes({ "webhook-signature": `v1,${ATTENDUE.slice(0, 20)}` }), CORPS, MAINTENANT)).toBe(false);
  });
  test("un corps modifié après signature est refusé", async () => {
    expect(await signatureValide(SECRET, entetes(), '{"test": 1}', MAINTENANT)).toBe(false);
  });
  test("un autre identifiant de message est refusé (la signature le couvre)", async () => {
    expect(await signatureValide(SECRET, entetes({ "webhook-id": "msg_autre" }), CORPS, MAINTENANT)).toBe(false);
  });
  test("un autre secret est refusé", async () => {
    expect(await signatureValide("whsec_QXV0cmVTZWNyZXRBdXRyZVNlY3JldA==", entetes(), CORPS, MAINTENANT)).toBe(false);
  });
  test("un secret illisible ne lève pas : refusé", async () => {
    expect(await signatureValide("v1,whsec_***", entetes(), CORPS, MAINTENANT)).toBe(false);
  });
  test("un en-tête manquant (id, horodatage ou signature) : refusé", async () => {
    for (const manque of ["webhook-id", "webhook-timestamp", "webhook-signature"]) {
      expect(await signatureValide(SECRET, entetes({ [manque]: null }), CORPS, MAINTENANT)).toBe(false);
    }
  });
  test("un horodatage illisible : refusé", async () => {
    expect(await signatureValide(SECRET, entetes({ "webhook-timestamp": "hier" }), CORPS, MAINTENANT)).toBe(false);
  });
});

describe("signatureValide — cinq minutes de tolérance (un envoi rejoué ne repart pas)", () => {
  test("300 secondes d'écart, dans un sens ou dans l'autre : encore accepté", async () => {
    expect(await signatureValide(SECRET, entetes(), CORPS, MAINTENANT + 300_000)).toBe(true);
    expect(await signatureValide(SECRET, entetes(), CORPS, MAINTENANT - 300_000)).toBe(true);
  });
  test("301 secondes d'écart : refusé, même bien signé", async () => {
    expect(await signatureValide(SECRET, entetes(), CORPS, MAINTENANT + 301_000)).toBe(false);
    expect(await signatureValide(SECRET, entetes(), CORPS, MAINTENANT - 301_000)).toBe(false);
  });
  test("une signature fraîchement calculée pour maintenant est acceptée à l'heure courante", async () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const s = await signer(SECRET, "msg_frais", ts, "{}");
    const h = entetes({ "webhook-id": "msg_frais", "webhook-timestamp": ts, "webhook-signature": `v1,${s}` });
    expect(await signatureValide(SECRET, h, "{}")).toBe(true);
  });
});
