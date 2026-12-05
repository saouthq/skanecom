import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { chiffrementPret, chiffrer, dechiffrer } from "@/lib/gestion/chiffre";

/* Le chiffrement des clés confiées par les commerçants (AES-GCM 256, la clé
   dans le secret SKANFACT_CHIFFRE). Le secret est posé et retiré ici, puis
   rendu à la fin. */

const avant = process.env.SKANFACT_CHIFFRE;
afterAll(() => {
  if (avant === undefined) delete process.env.SKANFACT_CHIFFRE;
  else process.env.SKANFACT_CHIFFRE = avant;
});

const secret = (octet: number, longueur = 32) => btoa(String.fromCharCode(...new Uint8Array(longueur).fill(octet)));
const SECRET_A = secret(7);
const SECRET_B = secret(9);

beforeEach(() => {
  process.env.SKANFACT_CHIFFRE = SECRET_A;
});

describe("chiffrementPret : le secret du Worker est-il posé ?", () => {
  test("un secret de 32 octets en base64 : prêt", async () => {
    expect(await chiffrementPret()).toBe(true);
  });

  test("des espaces autour du secret ne gênent pas", async () => {
    process.env.SKANFACT_CHIFFRE = `  ${SECRET_A}\n`;
    expect(await chiffrementPret()).toBe(true);
  });

  test("sans secret, ou un secret vide : pas prêt", async () => {
    delete process.env.SKANFACT_CHIFFRE;
    expect(await chiffrementPret()).toBe(false);
    process.env.SKANFACT_CHIFFRE = "   ";
    expect(await chiffrementPret()).toBe(false);
  });

  test("un secret qui n'est pas du base64 : pas prêt", async () => {
    process.env.SKANFACT_CHIFFRE = "pas du base64 !";
    expect(await chiffrementPret()).toBe(false);
  });

  test("un secret de la mauvaise longueur (16 ou 33 octets) : pas prêt", async () => {
    process.env.SKANFACT_CHIFFRE = secret(1, 16);
    expect(await chiffrementPret()).toBe(false);
    process.env.SKANFACT_CHIFFRE = secret(1, 33);
    expect(await chiffrementPret()).toBe(false);
  });
});

describe("chiffrer puis déchiffrer", () => {
  test("la clé d'API revient telle quelle pour la même boutique", async () => {
    const range = await chiffrer("sk_live_0123456789abcdef", "boutique-1");
    expect(range).not.toBeNull();
    expect(await dechiffrer(range!, "boutique-1")).toBe("sk_live_0123456789abcdef");
  });

  test("le rangé est du base64 : 12 octets d'IV, le chiffré et son étiquette de 16 octets", async () => {
    const range = (await chiffrer("abc", "b"))!;
    expect(range).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(atob(range).length).toBe(12 + 3 + 16);
  });

  test("le clair n'apparaît jamais dans le rangé", async () => {
    const range = (await chiffrer("cle-secrete-skanfact", "b"))!;
    expect(range).not.toContain("cle-secrete");
    expect(atob(range)).not.toContain("cle-secrete");
  });

  test("deux chiffrements du même texte diffèrent (IV tiré au hasard), et se déchiffrent tous deux", async () => {
    const a = (await chiffrer("même clé", "b"))!;
    const b = (await chiffrer("même clé", "b"))!;
    expect(a).not.toBe(b);
    expect(await dechiffrer(a, "b")).toBe("même clé");
    expect(await dechiffrer(b, "b")).toBe("même clé");
  });

  test("accents, arabe, emoji et texte vide passent intacts", async () => {
    for (const t of ["clé à accents é è ç", "مفتاح سري", "🔑 clé", "", "x".repeat(5000)]) {
      expect(await dechiffrer((await chiffrer(t, "b"))!, "b")).toBe(t);
    }
  });

  test("un chiffré recopié sur une autre boutique ne se déchiffre pas", async () => {
    const range = (await chiffrer("sk_live_x", "boutique-1"))!;
    expect(await dechiffrer(range, "boutique-2")).toBeNull();
    expect(await dechiffrer(range, "")).toBeNull();
  });

  test("avec un autre secret, rien ne se déchiffre", async () => {
    const range = (await chiffrer("sk_live_x", "b"))!;
    process.env.SKANFACT_CHIFFRE = SECRET_B;
    expect(await dechiffrer(range, "b")).toBeNull();
  });

  test("un chiffré abîmé, tronqué ou illisible : null, jamais une exception", async () => {
    const range = (await chiffrer("sk_live_x", "b"))!;
    const octets = Uint8Array.from(atob(range), (c) => c.charCodeAt(0));
    octets[octets.length - 1] ^= 1;
    expect(await dechiffrer(btoa(String.fromCharCode(...octets)), "b")).toBeNull();
    expect(await dechiffrer(range.slice(0, 10), "b")).toBeNull();
    expect(await dechiffrer("", "b")).toBeNull();
    expect(await dechiffrer("!!! pas du base64", "b")).toBeNull();
  });

  test("sans secret posé : ni chiffrement ni déchiffrement (null)", async () => {
    const range = (await chiffrer("sk_live_x", "b"))!;
    delete process.env.SKANFACT_CHIFFRE;
    expect(await chiffrer("sk_live_x", "b")).toBeNull();
    expect(await dechiffrer(range, "b")).toBeNull();
  });
});
