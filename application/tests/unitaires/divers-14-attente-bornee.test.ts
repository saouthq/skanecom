import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { AIDE, FICHIER_DU_CACHE, borneLesAttentes } from "@/lib/construction/attente-bornee";

/* Le cache des pages partage une lecture commencée entre les visites : coupée
   par un visiteur qui s'en va, elle ne finissait jamais, et toute la boutique
   l'attendait (alpha, clients N058). La retouche du paquet, faite à la
   construction : sur le vrai fichier, puis ce qu'elle change à l'attente. */

const fichier = new URL("../../node_modules/@cloudflare/workers-response-store/dist/binding.js", import.meta.url).pathname;
type Attente = <T>(attente: Promise<T>, oublie: () => void, sinon: T, ms?: number) => Promise<T>;
const attenteBornee = new Function(`${AIDE}; return attenteBornee;`)() as Attente;

describe("le paquet retouché à la construction", () => {
  test("ses deux attentes sans fin sont bornées, et le reste ne bouge pas", () => {
    expect(FICHIER_DU_CACHE.test(fichier)).toBe(true);
    const avant = readFileSync(fichier, "utf8");
    const apres = borneLesAttentes(avant);
    expect(apres).not.toContain("!await existing)");
    expect(apres).not.toContain("result = await pending;");
    expect(apres.match(/await attenteBornee\(/g)).toHaveLength(2);
    expect(apres.split("\n").length).toBe(avant.split("\n").length + AIDE.split("\n").length - 1);
  });
  test("un paquet qui a changé arrête la construction", () => {
    expect(() => borneLesAttentes("rien de connu")).toThrow("a changé");
  });
});

describe("attendre la lecture d'un autre", () => {
  test("elle arrive : on la prend, et rien n'est oublié", async () => {
    let oublies = 0;
    expect(await attenteBornee(Promise.resolve(false), () => { oublies++; }, true, 20)).toBe(false);
    await new Promise((r) => setTimeout(r, 40));
    expect(oublies).toBe(0);
  });
  test("coupée, elle n'arrive jamais : on l'oublie, et on lit soi-même", async () => {
    let oublies = 0;
    expect(await attenteBornee(new Promise<boolean>(() => {}), () => { oublies++; }, true, 20)).toBe(true);
    expect(oublies).toBe(1);
  });
  test("ratée : l'erreur passe, comme avant", async () => {
    expect(attenteBornee(Promise.reject(new Error("R2 absent")), () => {}, true, 20)).rejects.toThrow("R2 absent");
  });
});
