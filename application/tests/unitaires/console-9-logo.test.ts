import { describe, expect, test } from "bun:test";
import { modeDuLogo } from "@/lib/console/images-marque";

/* Un logo choisi se montre comme il est (console N099) : un rond vert avec un cadre, sur fond transparent, devenait
   un rond noir, « Monochrome » étant choisi d'office. Seul un tracé d'un seul ton sans couleur se peint. */

type Teinte = [number, number, number, number];
const VIDE: Teinte = [0, 0, 0, 0];
/** Des pixels, teinte par teinte : [combien, teinte]. */
const pixels = (...parts: [number, Teinte][]) => Uint8ClampedArray.from(parts.flatMap(([n, t]) => Array.from({ length: n }, () => t).flat()));

describe("modeDuLogo", () => {
  test("un rond vert avec un cadre foncé garde ses couleurs", () => {
    expect(modeDuLogo(pixels([400, VIDE], [500, [46, 125, 50, 255]], [100, [20, 20, 20, 255]]))).toBe("image");
  });
  test("une seule couleur, unie : elle aussi", () => {
    expect(modeDuLogo(pixels([600, VIDE], [400, [177, 74, 51, 255]]))).toBe("image");
  });
  test("une petite touche de couleur suffit, une poussière non", () => {
    expect(modeDuLogo(pixels([970, [10, 10, 10, 255]], [30, [220, 40, 40, 255]]))).toBe("image");
    expect(modeDuLogo(pixels([995, [10, 10, 10, 255]], [5, [220, 40, 40, 255]]))).toBe("masque");
  });
  test("un rond noir et son initiale blanche : la peindre d'une teinte en ferait une tache", () => {
    expect(modeDuLogo(pixels([900, [15, 15, 15, 255]], [100, [255, 255, 255, 255]]))).toBe("image");
  });
  test("un tracé noir, ou blanc, sur fond transparent : à la couleur du texte, comme avant", () => {
    expect(modeDuLogo(pixels([600, VIDE], [300, [0, 0, 0, 255]], [100, [26, 26, 26, 240]]))).toBe("masque");
    expect(modeDuLogo(pixels([600, VIDE], [400, [255, 255, 255, 255]]))).toBe("masque");
  });
  test("les bords à demi transparents et une image vide ne disent rien", () => {
    expect(modeDuLogo(pixels([200, [0, 0, 0, 255]], [100, [200, 30, 30, 90]]))).toBe("masque");
    expect(modeDuLogo(pixels([50, VIDE]))).toBe("masque");
  });
});
