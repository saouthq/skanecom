import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { avisSigne, clientDeLAvis, signer } from "@/lib/console/avis-skanfact";

/* Les avis de SkanFact : l'en-tête `skanfact-signature: t=<s>,v1=<hex>`,
   HMAC-SHA256 de « <t>.<corps> » avec le secret de l'abonnement. La
   signature attendue est recalculée ici par node:crypto, indépendamment. */

const SECRET = "whsec_9f3c2a7b1e4d";
const CORPS = JSON.stringify({ type: "facture.emise", donnees: { client: { id: "1b4e28ba-2fa1-11d2-883f-0016d3cca427" }, montant: "189.000" } });
const T = 1_796_000_000; // secondes
const MAINTENANT = T * 1000;
const attendue = (secret: string, t: string | number, corps: string) => createHmac("sha256", secret).update(`${t}.${corps}`).digest("hex");

describe("signer — le HMAC-SHA256 de « t.corps », en hexadécimal minuscule", () => {
  test("la signature est celle que donne node:crypto pour le même secret, pris tel quel", async () => {
    expect(await signer(SECRET, String(T), CORPS)).toBe(attendue(SECRET, T, CORPS));
  });

  test("elle fait 64 caractères hexadécimaux minuscules", async () => {
    expect(await signer(SECRET, "1", "")).toMatch(/^[0-9a-f]{64}$/);
  });

  test("un corps accentué (« Réglée — 189,000 TND ») est signé en UTF-8", async () => {
    const corps = "{\"etat\":\"Réglée — 189,000 TND\"}";
    expect(await signer(SECRET, "42", corps)).toBe(attendue(SECRET, 42, corps));
  });

  test("le même avis donne toujours la même signature ; un autre horodatage, une autre", async () => {
    const a = await signer(SECRET, "100", CORPS);
    expect(await signer(SECRET, "100", CORPS)).toBe(a);
    expect(await signer(SECRET, "101", CORPS)).not.toBe(a);
  });
});

describe("avisSigne — un avis n'est cru que bien signé et frais", () => {
  const entete = (t: number | string = T, v1 = attendue(SECRET, t, CORPS)) => `t=${t},v1=${v1}`;

  test("un avis bien signé, à l'heure, est accepté", async () => {
    expect(await avisSigne(SECRET, entete(), CORPS, MAINTENANT)).toBe(true);
  });

  test("l'ordre des parties et les espaces autour ne comptent pas", async () => {
    expect(await avisSigne(SECRET, ` v1 = ${attendue(SECRET, T, CORPS)} , t = ${T} `, CORPS, MAINTENANT)).toBe(true);
  });

  test("une signature en majuscules est acceptée", async () => {
    expect(await avisSigne(SECRET, entete(T, attendue(SECRET, T, CORPS).toUpperCase()), CORPS, MAINTENANT)).toBe(true);
  });

  test("une partie inconnue (ou sans « = ») est ignorée", async () => {
    expect(await avisSigne(SECRET, `${entete()},v0=ancienne,bizarre`, CORPS, MAINTENANT)).toBe(true);
  });

  test("à 300 secondes d'écart (avant ou après), l'avis passe encore", async () => {
    expect(await avisSigne(SECRET, entete(T), CORPS, MAINTENANT + 300_000)).toBe(true);
    expect(await avisSigne(SECRET, entete(T), CORPS, MAINTENANT - 300_000)).toBe(true);
  });

  test("au-delà de cinq minutes d'écart, un avis rejoué est refusé, même bien signé", async () => {
    expect(await avisSigne(SECRET, entete(T), CORPS, MAINTENANT + 301_000)).toBe(false);
    expect(await avisSigne(SECRET, entete(T), CORPS, MAINTENANT + 3 * 3_600_000)).toBe(false);
    expect(await avisSigne(SECRET, entete(T), CORPS, MAINTENANT - 301_000)).toBe(false);
  });

  test("sans maintenant donné, l'horloge du serveur fait foi", async () => {
    const t = Math.floor(Date.now() / 1000);
    expect(await avisSigne(SECRET, entete(t), CORPS)).toBe(true);
    expect(await avisSigne(SECRET, entete(t - 3600), CORPS)).toBe(false);
  });

  test("un corps modifié d'un seul caractère est refusé", async () => {
    expect(await avisSigne(SECRET, entete(), CORPS.replace("189.000", "189.001"), MAINTENANT)).toBe(false);
  });

  test("signé avec un autre secret : refusé", async () => {
    expect(await avisSigne(SECRET, `t=${T},v1=${attendue("whsec_autre", T, CORPS)}`, CORPS, MAINTENANT)).toBe(false);
  });

  test("une signature tronquée ou rallongée est refusée", async () => {
    const v1 = attendue(SECRET, T, CORPS);
    expect(await avisSigne(SECRET, entete(T, v1.slice(0, 63)), CORPS, MAINTENANT)).toBe(false);
    expect(await avisSigne(SECRET, entete(T, `${v1}0`), CORPS, MAINTENANT)).toBe(false);
  });

  test("sans secret ou sans en-tête : refusé", async () => {
    expect(await avisSigne("", entete(), CORPS, MAINTENANT)).toBe(false);
    expect(await avisSigne(SECRET, null, CORPS, MAINTENANT)).toBe(false);
    expect(await avisSigne(SECRET, "", CORPS, MAINTENANT)).toBe(false);
  });

  test("un en-tête sans t ou sans v1 est refusé", async () => {
    expect(await avisSigne(SECRET, `v1=${attendue(SECRET, T, CORPS)}`, CORPS, MAINTENANT)).toBe(false);
    expect(await avisSigne(SECRET, `t=${T}`, CORPS, MAINTENANT)).toBe(false);
    expect(await avisSigne(SECRET, `t=,v1=${attendue(SECRET, T, CORPS)}`, CORPS, MAINTENANT)).toBe(false);
  });

  test("un horodatage qui n'est pas un entier positif est refusé (« -5 », « 1.5 », « 12a »)", async () => {
    for (const t of ["-5", "1.5", "12a", "1e9"]) {
      expect(await avisSigne(SECRET, `t=${t},v1=${attendue(SECRET, t, CORPS)}`, CORPS, MAINTENANT)).toBe(false);
    }
  });
});

describe("clientDeLAvis — le client SkanFact dont parle un avis", () => {
  const ID = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";

  test("lu dans client.id (facture.emise, facture.reglee)", () => {
    expect(clientDeLAvis({ client: { id: ID, nom: "Maymar" } })).toBe(ID);
  });
  test("lu dans client, quand c'est directement l'identifiant", () => {
    expect(clientDeLAvis({ client: ID })).toBe(ID);
  });
  test("lu dans clientId (reglement.enregistre)", () => {
    expect(clientDeLAvis({ clientId: ID })).toBe(ID);
  });
  test("un identifiant en majuscules est accepté tel quel", () => {
    expect(clientDeLAvis({ clientId: ID.toUpperCase() })).toBe(ID.toUpperCase());
  });
  test("client null ou numérique : on se rabat sur clientId", () => {
    expect(clientDeLAvis({ client: null, clientId: ID })).toBe(ID);
    expect(clientDeLAvis({ client: 42, clientId: ID })).toBe(ID);
  });
  test("ce qui n'est pas un UUID n'est pas un client (rien n'est deviné)", () => {
    expect(clientDeLAvis({ client: { id: "maymar" } })).toBeNull();
    expect(clientDeLAvis({ client: { id: 12 } })).toBeNull();
    expect(clientDeLAvis({ client: {} })).toBeNull();
    expect(clientDeLAvis({ clientId: `${ID} ` })).toBeNull();
    expect(clientDeLAvis({ clientId: `x${ID}` })).toBeNull();
  });
  test("des données absentes ou vides ne donnent aucun client", () => {
    expect(clientDeLAvis(null)).toBeNull();
    expect(clientDeLAvis(undefined)).toBeNull();
    expect(clientDeLAvis({})).toBeNull();
    expect(clientDeLAvis("texte")).toBeNull();
  });
});
