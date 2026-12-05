import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

/* La vitrine rendue de nouveau après un geste de l'équipe
   (lib/console/vitrine-cache.ts) : l'étiquette de la boutique expirée tout
   de suite, et un échec qui n'empêche jamais le geste. Le cache de Next est
   simulé (puis rendu à la fin). */

const vraiCache = { ...(await import("next/cache")) };
let appels: { etiquette: string; profil: unknown }[] = [];
let echec: unknown = null;
mock.module("next/cache", () => ({
  ...vraiCache,
  revalidateTag: (etiquette: string, profil: unknown) => {
    appels.push({ etiquette, profil });
    if (echec) throw echec;
  },
}));

const { rafraichirVitrine } = await import("@/lib/console/vitrine-cache");
const { etiquetteBoutique } = await import("@/lib/cache-boutique");

afterAll(() => {
  mock.module("next/cache", () => vraiCache);
});

beforeEach(() => {
  appels = [];
  echec = null;
});

describe("rafraichirVitrine — renouveler toutes les pages d'une boutique", () => {
  test("l'étiquette de la boutique est expirée tout de suite (expire: 0)", () => {
    rafraichirVitrine("maymar");
    expect(appels).toEqual([{ etiquette: "boutique:maymar", profil: { expire: 0 } }]);
  });

  test("l'étiquette est celle que portent les pages de la vitrine", () => {
    rafraichirVitrine("dar-alia");
    expect(appels[0].etiquette).toBe(etiquetteBoutique("dar-alia"));
  });

  test("une seule boutique est touchée, pas les autres", () => {
    rafraichirVitrine("maymar");
    rafraichirVitrine("phone-house");
    expect(appels.map((a) => a.etiquette)).toEqual(["boutique:maymar", "boutique:phone-house"]);
  });

  test("un échec du cache ne lève pas : le geste est déjà enregistré, l'échec est écrit au journal", () => {
    echec = new Error("hors d'une requête");
    const journal = spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => rafraichirVitrine("maymar")).not.toThrow();
      expect(journal).toHaveBeenCalledTimes(1);
      expect(journal).toHaveBeenCalledWith("vitrine : le cache n'a pas pu être renouvelé", "maymar", echec);
    } finally {
      journal.mockRestore();
    }
  });

  test("rien n'est rendu : la fonction ne fait que demander le renouvellement", () => {
    expect(rafraichirVitrine("maymar")).toBeUndefined();
  });
});
