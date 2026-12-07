import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { empreinteVisiteur } from "@/lib/empreinte";

/* L'empreinte d'un visiteur (audit du 07/12) : son adresse IP signée par
   une clé du serveur, pour que la base compte ses commandes et ses
   inscriptions à la lettre sans jamais connaître l'adresse. */

const SECRET = "cle-de-service-d-essai";
const avant = process.env.SUPABASE_SERVICE_ROLE_KEY;

beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = SECRET;
});
afterAll(() => {
  if (avant === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  else process.env.SUPABASE_SERVICE_ROLE_KEY = avant;
});

const requete = (entetes: Record<string, string>) => new Request("https://essai-a.test/commande/passer", { method: "POST", headers: entetes });

/** Le HMAC-SHA-256 attendu, calculé à part. */
async function hmac(secret: string, message: string): Promise<string> {
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signe = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(message));
  return Buffer.from(signe).toString("hex");
}

describe("empreinteVisiteur : l'adresse du visiteur, signée, jamais en clair", () => {
  test("le HMAC-SHA-256 de « usage:adresse » par la clé du serveur, en hexadécimal", async () => {
    const e = await empreinteVisiteur(requete({ "cf-connecting-ip": "198.51.100.7" }), "commande");
    expect(e).toBe(await hmac(SECRET, "commande:198.51.100.7"));
    expect(e).toMatch(/^[0-9a-f]{64}$/);
    expect(e).not.toContain("198.51.100.7");
  });

  test("l'usage sépare les compteurs : la commande et la lettre n'ont pas la même empreinte", async () => {
    const r = requete({ "cf-connecting-ip": "198.51.100.7" });
    expect(await empreinteVisiteur(r, "commande")).not.toBe(await empreinteVisiteur(r, "lettre"));
  });

  test("la même adresse donne la même empreinte (la base peut compter), une autre adresse une autre", async () => {
    const a = await empreinteVisiteur(requete({ "cf-connecting-ip": "198.51.100.7" }), "lettre");
    expect(await empreinteVisiteur(requete({ "cf-connecting-ip": "198.51.100.7" }), "lettre")).toBe(a);
    expect(await empreinteVisiteur(requete({ "cf-connecting-ip": "198.51.100.8" }), "lettre")).not.toBe(a);
  });

  test("l'adresse donnée par Cloudflare passe avant x-forwarded-for, dont on prend la première", async () => {
    expect(await empreinteVisiteur(requete({ "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "203.0.113.9" }), "commande"))
      .toBe(await hmac(SECRET, "commande:198.51.100.7"));
    expect(await empreinteVisiteur(requete({ "x-forwarded-for": " 203.0.113.9 , 10.0.0.1" }), "commande"))
      .toBe(await hmac(SECRET, "commande:203.0.113.9"));
  });

  test("une autre clé de serveur, une autre empreinte : personne ne la recalcule sans la clé", async () => {
    const a = await empreinteVisiteur(requete({ "cf-connecting-ip": "198.51.100.7" }), "commande");
    process.env.SUPABASE_SERVICE_ROLE_KEY = "une-autre-cle";
    expect(await empreinteVisiteur(requete({ "cf-connecting-ip": "198.51.100.7" }), "commande")).not.toBe(a);
  });

  test("sans adresse connue, ou sans clé : aucune empreinte (la base ne limite pas par visiteur)", async () => {
    expect(await empreinteVisiteur(requete({}), "commande")).toBeNull();
    expect(await empreinteVisiteur(requete({ "x-forwarded-for": "  " }), "commande")).toBeNull();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(await empreinteVisiteur(requete({ "cf-connecting-ip": "198.51.100.7" }), "commande")).toBeNull();
  });
});
