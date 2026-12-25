import { describe, expect, test } from "bun:test";
import { avisLogo, fondDuLogo, modeDuLogo, teintesDuLogo } from "@/lib/console/images-marque";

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

/* Le reste du premier tour : un logo en couleurs trop foncé pour le pied foncé d'une boutique technique se découvrait
   en ligne. L'éditeur le dit, d'après le fond où la vitrine le pose vraiment. */
describe("un logo que le fond de la vitrine avale", () => {
  const NUIT = { fond: "#F6F7F9", encre: "#101418" };
  const CLAIRE = { fond: "#FAF8F5", encre: "#1C1A17" };
  const bleuNuit: Teinte = [27, 42, 74, 255];
  const dore: Teinte = [212, 160, 60, 255];

  test("les teintes d'un logo détouré, avec leur part ; un logo plein porte son propre fond", () => {
    const t = teintesDuLogo(pixels([500, VIDE], [300, bleuNuit], [100, dore], [50, [200, 30, 30, 90]]));
    expect(t.map((x) => x.part)).toEqual([0.75, 0.25]);
    expect(t[0].hex).toBe("#222244");
    expect(teintesDuLogo(pixels([900, bleuNuit], [100, dore]))).toEqual([]);
    expect(teintesDuLogo(pixels([50, VIDE]))).toEqual([]);
  });
  test("le fond est celui de la page, sauf au gabarit technique : foncé en haut et en bas, plus encore en mode sombre", () => {
    expect(fondDuLogo("studio", CLAIRE)).toBe("#FAF8F5");
    expect(fondDuLogo("commerce", NUIT)).toBe("#101418");
    expect(fondDuLogo("technique", { fond: "#202020", encre: "#F2EFEA" })).toBe("#131313");
  });
  test("un nom bleu nuit et un signe doré : le nom se perd sur le foncé, pas sur le clair", () => {
    const t = teintesDuLogo(pixels([500, VIDE], [300, bleuNuit], [100, dore]));
    expect(avisLogo(t, fondDuLogo("commerce", NUIT))).toBe("Le haut et le bas de la vitrine sont foncés : une partie de ce logo ne s'y voit presque pas. Choisissez « Monochrome », il sera clair, ou déposez un logo plus clair.");
    expect(avisLogo(t, fondDuLogo("editorial", CLAIRE))).toBeNull();
  });
  test("l'inverse : un logo jaune pâle sur une page claire", () => {
    const t = teintesDuLogo(pixels([500, VIDE], [400, [255, 238, 170, 255]]));
    expect(avisLogo(t, fondDuLogo("bento", CLAIRE))).toBe("Le haut des pages est clair : ce logo ne s'y voit presque pas. Choisissez « Monochrome », il sera foncé, ou déposez un logo plus foncé.");
    expect(avisLogo(t, fondDuLogo("technique", NUIT))).toBeNull();
  });
  test("un petit filet perdu ne dit rien, une image illisible non plus", () => {
    expect(avisLogo(teintesDuLogo(pixels([500, VIDE], [80, bleuNuit], [400, dore])), "#101418")).toBeNull();
    expect(avisLogo([], "#101418")).toBeNull();
  });
});
