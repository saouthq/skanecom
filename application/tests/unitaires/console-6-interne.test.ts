import { afterEach, describe, expect, test } from "bun:test";
import { jetonInterne, oublierJetonInterne, tirerJetonInterne } from "@/lib/console/interne";

/* Le jeton d'un appel que le Worker se fait à lui-même
   (lib/console/interne.ts) : tiré au hasard, gardé dans l'isolat, effacé. */

afterEach(() => {
  oublierJetonInterne();
});

describe("le jeton interne", () => {
  test("rien n'est gardé tant qu'aucun jeton n'est tiré", () => {
    expect(jetonInterne()).toBeUndefined();
  });

  test("le jeton tiré est celui que l'isolat garde", () => {
    const j = tirerJetonInterne();
    expect(jetonInterne()).toBe(j);
  });

  test("deux identifiants aléatoires à la suite : 72 caractères, difficile à deviner", () => {
    const j = tirerJetonInterne();
    expect(j).toHaveLength(72);
    expect(j).toMatch(/^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}){2}$/);
  });

  test("chaque tirage remplace le précédent, et ne le répète pas", () => {
    const vus = new Set<string>();
    for (let i = 0; i < 50; i++) vus.add(tirerJetonInterne());
    expect(vus.size).toBe(50);
    expect(jetonInterne()).toBe([...vus].at(-1)!);
  });

  test("oublié, le jeton n'est plus là — et l'oublier deux fois ne gêne pas", () => {
    tirerJetonInterne();
    oublierJetonInterne();
    expect(jetonInterne()).toBeUndefined();
    oublierJetonInterne();
    expect(jetonInterne()).toBeUndefined();
  });

  test("le jeton n'est rangé sous aucun nom ordinaire de l'isolat", () => {
    const j = tirerJetonInterne();
    const visibles = Object.keys(globalThis).filter((k) => (globalThis as Record<string, unknown>)[k] === j);
    expect(visibles).toEqual(["__skanecomJetonInterne"]);
  });
});
