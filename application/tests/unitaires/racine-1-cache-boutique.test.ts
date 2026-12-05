import { afterAll, describe, expect, mock, test } from "bun:test";

/* `unstable_cache` n'a pas de cache hors d'un rendu Next : il est remplacé
   ici, le temps de ce fichier, par un double qui note ses arguments (puis le
   vrai module est remis en place pour les fichiers suivants). */

const vrai = { ...(await import("next/cache")) };
const poses: { cles: string[]; options: { tags?: string[]; revalidate?: number | false } }[] = [];
mock.module("next/cache", () => ({
  ...vrai,
  unstable_cache: (fn: () => Promise<unknown>, cles: string[], options: { tags?: string[]; revalidate?: number | false }) => {
    poses.push({ cles, options });
    return () => fn();
  },
}));
const { etiquetteBoutique, etiqueterBoutique } = await import("@/lib/cache-boutique");

afterAll(() => {
  mock.module("next/cache", () => vrai);
});

describe("etiquetteBoutique — l'étiquette de cache que portent toutes les pages d'une boutique", () => {
  test("l'étiquette d'une boutique est « boutique:<slug> »", () => {
    expect(etiquetteBoutique("maymar")).toBe("boutique:maymar");
  });

  test("deux boutiques n'ont jamais la même étiquette", () => {
    expect(etiquetteBoutique("maymar")).not.toBe(etiquetteBoutique("dar-alia"));
  });

  test("le slug est gardé tel quel, tirets compris", () => {
    expect(etiquetteBoutique("phone-house-tunis")).toBe("boutique:phone-house-tunis");
  });
});

describe("etiqueterBoutique — poser l'étiquette sur la page en cours de rendu", () => {
  test("la pose rend vrai (son seul résultat)", async () => {
    expect(await etiqueterBoutique("maymar")).toBe(true);
  });

  test("la pose porte l'étiquette de la boutique, et elle seule", async () => {
    poses.length = 0;
    await etiqueterBoutique("dar-alia");
    expect(poses).toHaveLength(1);
    expect(poses[0].options.tags).toEqual(["boutique:dar-alia"]);
  });

  test("la clé du cache désigne la boutique : deux boutiques ne partagent pas une entrée", async () => {
    poses.length = 0;
    await etiqueterBoutique("maymar");
    await etiqueterBoutique("dar-alia");
    expect(poses[0].cles).toEqual(["etiquette-boutique", "maymar"]);
    expect(poses[1].cles).toEqual(["etiquette-boutique", "dar-alia"]);
  });

  test("l'entrée se renouvelle d'elle-même toutes les cinq minutes", async () => {
    poses.length = 0;
    await etiqueterBoutique("maymar");
    expect(poses[0].options.revalidate).toBe(300);
  });
});
