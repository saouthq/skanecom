import { describe, expect, test } from "bun:test";
import { delaiDeZone, delaisConnus, delaisEnClair, lisDelai, phraseDelai, type ZoneLivree } from "@/lib/delais";

/* Les délais annoncés (testeurs du 23/12, N034 et N039) : pour toute la Tunisie si chaque gouvernorat en a un ; sinon,
   pour qui on le sait. */
const zone = (nom: string, min: number | null, max: number | null, gouvernorats?: string[]): ZoneLivree =>
  ({ nom_fr: nom, nom_ar: null, delai_jours_min: min, delai_jours_max: max, gouvernorats });
const SAHEL = zone("Sahel", 1, 2, ["Sousse", "Monastir", "Mahdia"]);
const NORD = zone("Nord", 2, 3, ["Bizerte", "Béja", "Jendouba", "Le Kef", "Siliana"]);

describe("lisDelai", () => {
  test("« 2-4 »", () => {
    expect(lisDelai("2-4")).toEqual({ min: 2, max: 4 });
    expect(lisDelai(" 0-1 ")).toEqual({ min: 0, max: 1 });
  });
  test("vide, à l'envers, ou autre chose : rien", () => {
    for (const v of ["", "4-2", "2", "2 à 4", null, undefined, 3]) expect(lisDelai(v)).toBeNull();
  });
});

describe("delaiDeZone", () => {
  test("le sien, ou celui de partout ailleurs", () => {
    expect(delaiDeZone(SAHEL, { min: 2, max: 4 })).toEqual({ min: 1, max: 2 });
    expect(delaiDeZone(zone("Sud", null, 3), { min: 2, max: 4 })).toEqual({ min: 2, max: 4 });
    expect(delaiDeZone(undefined, { min: 2, max: 4 })).toEqual({ min: 2, max: 4 });
    expect(delaiDeZone(null, null)).toBeNull();
  });
});

describe("delaisConnus, et ce qu'on en dit", () => {
  test("Nadia : le Sahel seul, rien pour les autres", () => {
    const d = delaisConnus([SAHEL], true, null);
    expect(d.partout).toBeNull();
    expect(phraseDelai(d)).toBe("Sousse, Monastir, Mahdia : livré en 1 à 2 jours ouvrés");
    expect(delaisEnClair(d)).toBe("- Sousse, Monastir, Mahdia : 1 à 2 jours ouvrés\n\nPour une autre région, demandez-nous.");
  });
  test("avec « partout ailleurs » : tout le pays, du plus court au plus long", () => {
    const d = delaisConnus([SAHEL], true, { min: 2, max: 4 });
    expect(d.partout).toEqual({ min: 1, max: 4 });
    expect(phraseDelai(d)).toBe("Livré en 1 à 4 jours ouvrés");
    expect(delaisEnClair(d)).toBe("Livré en 1 à 4 jours ouvrés, partout en Tunisie.");
    expect(d.parZone.map((z) => z.ou)).toEqual(["Sousse, Monastir, Mahdia", "Partout ailleurs"]);
  });
  test("deux zones connues sur trois : rien en une ligne, tout dans la page de questions ; une grande zone garde son nom", () => {
    const d = delaisConnus([SAHEL, NORD, zone("Sud", null, null, ["Tozeur"])], false, null);
    expect(d.partout).toBeNull();
    expect(phraseDelai(d)).toBeNull();
    expect(delaisEnClair(d)).toBe("- Sousse, Monastir, Mahdia : 1 à 2 jours ouvrés\n- Nord : 2 à 3 jours ouvrés\n\nPour une autre région, demandez-nous.");
  });
  test("une zone vide ne compte pour personne, ni pour annoncer ni pour empêcher", () => {
    expect(delaisConnus([SAHEL, zone("Vide", 9, 12, [])], false, null).partout).toEqual({ min: 1, max: 2 });
    expect(delaisConnus([SAHEL, zone("Vide", null, null, [])], false, null).partout).toEqual({ min: 1, max: 2 });
  });
  test("aucune zone : le délai de la boutique vaut partout ; sans lui, rien", () => {
    const d = delaisConnus([], false, { min: 1, max: 1 });
    expect(phraseDelai(d)).toBe("Livré en 1 jour ouvré");
    expect(d.parZone).toEqual([{ ou: "Toute la Tunisie", min: 1, max: 1 }]);
    const rien = delaisConnus([], true, null);
    expect(phraseDelai(rien)).toBeNull();
    expect(delaisEnClair(rien)).toBeNull();
  });
  test("un jour, deux jours : l'accord ; une zone nommée en arabe seulement", () => {
    expect(phraseDelai(delaisConnus([zone("Tunis", 1, 1)], true, null))).toBe("Tunis : livré en 1 jour ouvré");
    expect(phraseDelai(delaisConnus([zone("Tunis", 2, 2)], true, null))).toBe("Tunis : livré en 2 jours ouvrés");
    expect(phraseDelai(delaisConnus([{ ...zone("", 1, 2), nom_fr: null, nom_ar: "تونس" }], true, null))).toBe("تونس : livré en 1 à 2 jours ouvrés");
    expect(delaisConnus([{ ...zone("", 1, 2), nom_fr: null }], true, null).parZone[0].ou).toBe("");
  });
});
