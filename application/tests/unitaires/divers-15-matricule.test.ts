import { describe, expect, test } from "bun:test";
import { ecrituresDuMatricule, formeUnique, matriculeLisible, matriculeValide, memeMatricule, noyauMatricule } from "@/lib/matricule";

describe("matriculeLisible — une seule écriture", () => {
  test("barres, espaces, casse : le même matricule", () => {
    for (const m of ["1234567A/M/000", "1234567/A/M/000", " 1234567 a m 000 ", "1234567AM000", "1234567-A-M-000"]) {
      expect(matriculeLisible(m)).toBe("1234567A/M/000");
    }
    expect(matriculeLisible("12345678/B/A/C/001")).toBe("12345678B/A/C/001");
    expect(matriculeLisible("1234567a")).toBe("1234567A");
  });
  test("ce qui n'en est pas un reste tel quel, en majuscules", () => {
    expect(matriculeLisible(" en  cours ")).toBe("EN COURS");
    expect(matriculeLisible("")).toBe("");
  });
});

describe("ecrituresDuMatricule — le retrouver ailleurs", () => {
  test("celle qu'on a tapée d'abord, puis les autres, sans doublon", () => {
    expect(ecrituresDuMatricule("1234567/A/M/000")).toEqual(["1234567/A/M/000", "1234567A/M/000", "1234567AM000"]);
    expect(ecrituresDuMatricule("1234567A/M/000")).toEqual(["1234567A/M/000", "1234567/A/M/000", "1234567AM000"]);
  });
  test("autre chose : tel quel ; rien : rien", () => {
    expect(ecrituresDuMatricule(" fr 99 ")).toEqual(["fr 99"]);
    expect(ecrituresDuMatricule("  ")).toEqual([]);
  });
});

describe("matriculeValide — le même contrôle à la demande de compte pro et à la facture (N031)", () => {
  test("les écritures courantes", () => {
    for (const m of ["1234567A/M/000", "1234567/a/m/000", "7654321 B M 000", "12345678A"]) expect(matriculeValide(m)).toBe(true);
  });
  test("sans sa lettre, trop court, trop long : non", () => {
    for (const m of ["7654321", "123456A", "ABCDEFGH", "", `1234567A${" ".repeat(30)}M`]) expect(matriculeValide(m)).toBe(false);
  });
});

describe("comparer deux matricules — une forme unique", () => {
  test("les barres, les espaces, la casse, l'étiquette et les zéros de tête ne comptent pas", () => {
    expect(formeUnique("1234567/a/m/000")).toBe("1234567AM000");
    for (const m of ["1234567/A/M/000", "1234567am000", "MF : 1234567 A M 000", "01234567A", "1234567A"]) expect(noyauMatricule(m)).toBe("1234567A");
    expect(memeMatricule("1234567/A/M/000", "1234567AM001")).toBe(true);
  });
  test("un autre chiffre, une autre lettre, ou rien : ce n'est pas le même", () => {
    expect(memeMatricule("1234567A", "1234568A")).toBe(false);
    expect(memeMatricule("1234567A", "1234567B")).toBe(false);
    expect(memeMatricule("CIN 09876543", "CIN 09876543")).toBe(false);
    expect(memeMatricule(null, undefined)).toBe(false);
  });
});
