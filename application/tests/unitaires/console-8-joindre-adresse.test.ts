import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Où joindre SkanEcom (lib/console/joindre.ts) et les jetons d'un changement
   d'adresse de connexion (lib/console/adresse.ts). Le client de service est
   simulé, et rendu à la fin. */

const vraiService = { ...(await import("@/lib/console/service")) };
let reponse: () => Promise<{ data: unknown }> = async () => ({ data: null });
mock.module("@/lib/console/service", () => ({ ...vraiService, clientService: () => ({ rpc: () => reponse() }) }));
const { contactSkanEcom, moyensDeJoindre, moyensDirects, phraseJoindre } = await import("@/lib/console/joindre");
const { empreinteJeton, nouveauJeton } = await import("@/lib/console/adresse");
afterAll(() => { mock.module("@/lib/console/service", () => vraiService); });
beforeEach(() => { reponse = async () => ({ data: null }); });

const TOUT = { email: "bonjour@skanecom.tn", telephone: "+21671000000", whatsapp: "+21620000000" };

describe("joindre SkanEcom", () => {
  test("lu dans la base ; rien de réglé, ou la base muette : rien, et la page s'ouvre quand même", async () => {
    expect(await contactSkanEcom()).toEqual({ email: null, telephone: null, whatsapp: null });
    reponse = async () => ({ data: { telephone: "+21671000000" } });
    expect(await contactSkanEcom()).toEqual({ email: null, telephone: "+21671000000", whatsapp: null });
    reponse = async () => { throw new Error("la base ne répond pas"); };
    expect(await contactSkanEcom()).toEqual({ email: null, telephone: null, whatsapp: null });
  });

  test("chaque moyen se touche : l'appel, WhatsApp, l'e-mail", () => {
    expect(moyensDeJoindre(TOUT).map((m) => m.href)).toEqual(["tel:+21671000000", "https://wa.me/21620000000", "mailto:bonjour@skanecom.tn"]);
  });

  test("chez le commerçant, à côté de l'e-mail : le téléphone et le WhatsApp seulement (alpha, console N096)", () => {
    expect(moyensDirects(TOUT).map((m) => m.cle)).toEqual(["telephone", "whatsapp"]);
    expect(moyensDirects({ ...TOUT, telephone: null, whatsapp: null })).toEqual([]);
  });

  test("en une phrase, le téléphone d'abord", () => {
    expect(phraseJoindre(TOUT)).toBe("au +216 71 000 000, sur WhatsApp au +216 20 000 000 ou à bonjour@skanecom.tn");
    expect(phraseJoindre({ ...TOUT, telephone: null, whatsapp: null })).toBe("à bonjour@skanecom.tn");
    expect(phraseJoindre({ email: null, telephone: null, whatsapp: null })).toBeNull();
  });
});

describe("les jetons d'un changement d'adresse", () => {
  test("64 caractères tirés au hasard, jamais deux fois le même", () => {
    const [a, b] = [nouveauJeton(), nouveauJeton()];
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });

  test("la base n'en garde que l'empreinte ; ce qui n'est pas un jeton n'en a pas", async () => {
    const jeton = "0".repeat(64);
    expect(await empreinteJeton(jeton)).toBe("60e05bd1b195af2f94112fa7197a5c88289058840ce7c6df9693756bc6250f55");
    expect(await empreinteJeton("abc")).toBeNull();
    expect(await empreinteJeton(`${jeton}'`)).toBeNull();
  });
});
