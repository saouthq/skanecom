import { describe, expect, test } from "bun:test";
import { ecrituresDuMatricule, matriculeLisible } from "@/lib/matricule";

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
