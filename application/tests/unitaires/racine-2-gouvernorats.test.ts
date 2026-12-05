import { describe, expect, test } from "bun:test";
import { GOUVERNORATS_SECOURS, gouvernoratsOuSecours } from "@/lib/gouvernorats";

describe("GOUVERNORATS_SECOURS : les 24 gouvernorats, en secours", () => {
  test("il y en a vingt-quatre, chacun une fois", () => {
    expect(GOUVERNORATS_SECOURS).toHaveLength(24);
    expect(new Set(GOUVERNORATS_SECOURS.map((g) => g.code)).size).toBe(24);
    expect(new Set(GOUVERNORATS_SECOURS.map((g) => g.nom)).size).toBe(24);
  });
  test("les codes sont en minuscules, sans accent, à tirets", () => {
    for (const g of GOUVERNORATS_SECOURS) expect(g.code).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
  test("les noms gardent leurs accents : Béja, Gabès, Médenine, Kébili", () => {
    const noms = GOUVERNORATS_SECOURS.map((g) => g.nom);
    for (const n of ["Béja", "Gabès", "Médenine", "Kébili", "Le Kef", "Ben Arous", "Sidi Bouzid"]) expect(noms).toContain(n);
  });
  test("le Grand Tunis ouvre la liste, dans l'ordre de la base", () => {
    expect(GOUVERNORATS_SECOURS.slice(0, 4).map((g) => g.code)).toEqual(["tunis", "ariana", "ben-arous", "manouba"]);
    expect(GOUVERNORATS_SECOURS[23].code).toBe("kebili");
  });
});

describe("gouvernoratsOuSecours : la liste de la base, ou le secours", () => {
  test("la liste lue en base est reprise, nom_fr devenant nom", () => {
    expect(
      gouvernoratsOuSecours([
        { code: "sfax", nom_fr: "Sfax" },
        { code: "tunis", nom_fr: "Tunis" },
      ]),
    ).toEqual([
      { code: "sfax", nom: "Sfax" },
      { code: "tunis", nom: "Tunis" },
    ]);
  });
  test("l'ordre de la base est gardé", () => {
    const lus = [{ code: "b", nom_fr: "B" }, { code: "a", nom_fr: "A" }];
    expect(gouvernoratsOuSecours(lus).map((g) => g.code)).toEqual(["b", "a"]);
  });
  test("une lecture échouée (null, undefined) ou vide rend le secours", () => {
    expect(gouvernoratsOuSecours(null)).toBe(GOUVERNORATS_SECOURS);
    expect(gouvernoratsOuSecours(undefined)).toBe(GOUVERNORATS_SECOURS);
    expect(gouvernoratsOuSecours([])).toBe(GOUVERNORATS_SECOURS);
  });
  test("les lignes mal formées sont écartées", () => {
    expect(
      gouvernoratsOuSecours([
        { code: "sfax", nom_fr: "Sfax" },
        { code: 12, nom_fr: "Douze" },
        { code: "x", nom_fr: null },
      ]),
    ).toEqual([{ code: "sfax", nom: "Sfax" }]);
  });
  test("si aucune ligne n'est lisible, le secours prend le relais", () => {
    expect(gouvernoratsOuSecours([{ code: null, nom_fr: "Tunis" }])).toBe(GOUVERNORATS_SECOURS);
  });
});
