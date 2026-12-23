import { describe, expect, test } from "bun:test";
import { HAUTEURS, placeDeLaBulle } from "@/lib/place-bulle";

describe("placeDeLaBulle — la bulle WhatsApp ne cache rien d'utile (N021, N036)", () => {
  test("son coin est libre : elle y reste", () => {
    expect(placeDeLaBulle(["rien", "geste", "rien", "rien"])).toBe(0);
  });
  test("un bouton, un texte dessous : elle monte à la première place libre", () => {
    expect(placeDeLaBulle(["geste", "texte", "rien", "rien"])).toBe(HAUTEURS[2]);
  });
  test("rien de libre : un texte plutôt qu'un bouton ; que des boutons, elle s'efface", () => {
    expect(placeDeLaBulle(["geste", "geste", "texte", "geste"])).toBe(HAUTEURS[2]);
    expect(placeDeLaBulle(["geste", "geste", "geste", "geste"])).toBeNull();
  });
});
