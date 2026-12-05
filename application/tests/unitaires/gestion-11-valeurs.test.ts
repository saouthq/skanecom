import { describe, expect, test } from "bun:test";
import { valeursSaisies } from "@/lib/gestion/valeurs";

/* Les valeurs d'un axe tapées d'un coup : séparées par des virgules, des
   points-virgules ou des lignes ; une virgule décimale (« 38,5 ») reste dans
   sa valeur ; sans doublons, sans vides. */

describe("valeursSaisies", () => {
  test("« S, M, L » → trois tailles, dans l'ordre", () => {
    expect(valeursSaisies("S, M, L")).toEqual(["S", "M", "L"]);
  });

  test("les séparateurs : virgule, point-virgule, retour à la ligne", () => {
    expect(valeursSaisies("Rouge;Bleu\nVert,Noir")).toEqual(["Rouge", "Bleu", "Vert", "Noir"]);
    expect(valeursSaisies("Rouge\r\nBleu")).toEqual(["Rouge", "Bleu"]);
  });

  test("une pointure décimale garde sa virgule : « 38,5 »", () => {
    expect(valeursSaisies("38, 38,5, 39")).toEqual(["38", "38,5", "39"]);
    expect(valeursSaisies("38,5; 39; 39,5")).toEqual(["38,5", "39", "39,5"]);
    expect(valeursSaisies("38,5")).toEqual(["38,5"]);
  });

  test("une mesure décimale avec son unité : « 1,5 m », « 2,5 L »", () => {
    expect(valeursSaisies("1,5 m, 2 m, 2,5 m")).toEqual(["1,5 m", "2 m", "2,5 m"]);
    expect(valeursSaisies("2,5 L\n5 L")).toEqual(["2,5 L", "5 L"]);
  });

  test("des pointures entières collées : « 36,37,38 » font trois valeurs", () => {
    expect(valeursSaisies("36,37,38")).toEqual(["36", "37", "38"]);
  });

  test("une virgule suivie de deux chiffres sépare : « 1,50 » n'est pas une décimale", () => {
    expect(valeursSaisies("1,50")).toEqual(["1", "50"]);
  });

  test("les doublons sont retirés (le premier reste à sa place)", () => {
    expect(valeursSaisies("S, M, S, L, M")).toEqual(["S", "M", "L"]);
    expect(valeursSaisies("38,5, 39, 38,5")).toEqual(["38,5", "39"]);
  });

  test("la casse distingue deux valeurs (« s » et « S » restent)", () => {
    expect(valeursSaisies("s, S")).toEqual(["s", "S"]);
  });

  test("les vides et les espaces sont retirés", () => {
    expect(valeursSaisies("  S ,, M ;; \n\n L  ")).toEqual(["S", "M", "L"]);
    expect(valeursSaisies("")).toEqual([]);
    expect(valeursSaisies(" , ; \n ")).toEqual([]);
  });

  test("les accents et l'arabe passent tels quels", () => {
    expect(valeursSaisies("Écru, Bleu nuit, أحمر")).toEqual(["Écru", "Bleu nuit", "أحمر"]);
  });

  test("idempotent : relire les valeurs jointes par « , » redonne les mêmes", () => {
    const une = valeursSaisies("S, M, 38,5, 1,5 m");
    expect(valeursSaisies(une.join(", "))).toEqual(une);
  });
});
