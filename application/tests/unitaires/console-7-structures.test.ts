import { describe, expect, test } from "bun:test";
import { STRUCTURES_CONSOLE } from "@/lib/console/structures";
import { STRUCTURES, structureDe } from "@/lib/theme";

/* Les structures d'une vitrine telles que la console les présente : à la
   création d'une boutique et dans la galerie des modèles. */

describe("STRUCTURES_CONSOLE — le choix d'une structure", () => {
  test("toutes les structures du thème sont proposées, dans le même ordre, sans doublon", () => {
    expect(STRUCTURES_CONSOLE.map((s) => s.code)).toEqual(STRUCTURES);
    expect(new Set(STRUCTURES_CONSOLE.map((s) => s.code)).size).toBe(STRUCTURES_CONSOLE.length);
  });

  test("l'éditorial ouvre la liste, le site vitrine sans vente la ferme", () => {
    expect(STRUCTURES_CONSOLE[0].code).toBe("editorial");
    expect(STRUCTURES_CONSOLE.at(-1)?.code).toBe("studio");
  });

  test("chaque code est reconnu par le thème tel quel", () => {
    for (const s of STRUCTURES_CONSOLE) expect(structureDe(s.code)).toBe(s.code);
  });

  test("chaque structure a une aide et un « pour qui », phrases complètes qui finissent par un point", () => {
    for (const s of STRUCTURES_CONSOLE) {
      expect(s.aide.trim()).toBe(s.aide);
      expect(s.pour.trim()).toBe(s.pour);
      expect(s.aide).toMatch(/^[A-ZÀ-Ý].*\.$/);
      expect(s.pour).toMatch(/^[A-ZÀ-Ý].*\.$/);
      expect(s.aide).not.toBe(s.pour);
    }
  });

  test("les aides sont toutes différentes : chaque structure se reconnaît à la sienne", () => {
    expect(new Set(STRUCTURES_CONSOLE.map((s) => s.aide)).size).toBe(STRUCTURES_CONSOLE.length);
    expect(new Set(STRUCTURES_CONSOLE.map((s) => s.pour)).size).toBe(STRUCTURES_CONSOLE.length);
  });

  test("la structure studio est dite sans vente, la monoproduit vendue par la publicité", () => {
    const de = (code: string) => STRUCTURES_CONSOLE.find((s) => s.code === code)!;
    expect(de("studio").aide).toContain("sans vente");
    expect(de("monoproduit").aide).toContain("publicité");
  });
});
