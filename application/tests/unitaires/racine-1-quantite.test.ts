import { describe, expect, test } from "bun:test";
import { lisQuantite, saisieQuantite } from "@/lib/quantite";

describe("lisQuantite — le nombre tapé, et ce qu'on en fait (N003)", () => {
  test("un nombre entier est pris tel quel, chiffres arabes compris", () => {
    expect(lisQuantite("12")).toEqual({ quantite: 12, note: null });
    expect(lisQuantite("٣")).toEqual({ quantite: 3, note: null });
    expect(lisQuantite("1 000", 1, 5000)).toEqual({ quantite: 1000, note: null });
  });
  test("« 2,5 » : deux pièces, jamais vingt-cinq — et on le dit", () => {
    expect(lisQuantite("2,5")).toEqual({ quantite: 2, note: "entier" });
    expect(lisQuantite("2.9")).toEqual({ quantite: 2, note: "entier" });
  });
  test("« -3 », « 0 », « 0,5 » : le minimum, et on le dit", () => {
    for (const s of ["-3", "−3", "0", "0,5"]) expect(lisQuantite(s)).toEqual({ quantite: 1, note: "minimum" });
    expect(lisQuantite("4", 10)).toEqual({ quantite: 10, note: "minimum" });
  });
  test("au-delà de ce qui reste : ce qui reste, jamais sous le minimum", () => {
    expect(lisQuantite("999", 1, 7)).toEqual({ quantite: 7, note: "maximum" });
    expect(lisQuantite("50", 10, 3)).toEqual({ quantite: 10, note: "maximum" });
    expect(lisQuantite("7", 1, 7)).toEqual({ quantite: 7, note: null });
  });
  test("vide ou illisible : rien, la quantité d'avant reste", () => {
    for (const s of ["", "abc", "-", ",", "--3"]) expect(lisQuantite(s)).toBeNull();
  });
  test("pendant la frappe, seuls les signes d'un nombre passent", () => {
    expect(saisieQuantite("2,5 kg")).toBe("2,5");
    expect(saisieQuantite("123456789")).toBe("12345678");
  });
});
