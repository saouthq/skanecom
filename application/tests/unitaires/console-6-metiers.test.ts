import { describe, expect, test } from "bun:test";
import { cePose, messageMetier, type Metier } from "@/lib/console/metiers";

/* Les préréglages par métier (lib/console/metiers.ts) : ce qu'ils posent, dit
   avec les bons pluriels ; leurs refus, en mots. */

const metier = (m: Partial<Metier>): Metier => ({
  code: "bagagerie", nom: "Bagagerie", description: "", gabarit: "editorial", accent: null,
  rayons: 0, sous_rayons: 0, caracteristiques: 0, sections: 0, ...m,
});

describe("cePose", () => {
  test("« 4 rayons et 7 sous-rayons · 3 caractéristiques · son accueil »", () => {
    expect(cePose(metier({ rayons: 4, sous_rayons: 7, caracteristiques: 3, sections: 5 }))).toBe(
      "4 rayons et 7 sous-rayons · 3 caractéristiques · son accueil",
    );
  });
  test("au singulier : « 1 rayon et 1 sous-rayon · 1 caractéristique »", () => {
    expect(cePose(metier({ rayons: 1, sous_rayons: 1, caracteristiques: 1 }))).toBe("1 rayon et 1 sous-rayon · 1 caractéristique");
  });
  test("sans sous-rayon, on n'en parle pas", () => {
    expect(cePose(metier({ rayons: 2, caracteristiques: 4 }))).toBe("2 rayons · 4 caractéristiques");
  });
  test("zéro reste au singulier, comme en français", () => {
    expect(cePose(metier({}))).toBe("0 rayon · 0 caractéristique");
  });
  test("l'accueil du gabarit (0 section) n'est pas annoncé", () => {
    expect(cePose(metier({ rayons: 3, sections: 0 }))).not.toContain("accueil");
    expect(cePose(metier({ rayons: 3, sections: 1 }))).toEndWith(" · son accueil");
  });
});

describe("messageMetier", () => {
  test("une boutique qui a déjà un catalogue : le préréglage ne vient que sur une boutique vide", () => {
    expect(messageMetier("catalogue", "check_violation")).toBe(
      "Cette boutique a déjà un catalogue : un préréglage ne vient que sur une boutique vide.",
    );
  });
  test("un métier inconnu", () => {
    expect(messageMetier("metier", "x")).toBe("Métier inconnu.");
  });
  test("sinon, le message de la base tel quel", () => {
    expect(messageMetier(undefined, "Boutique introuvable")).toBe("Boutique introuvable");
    expect(messageMetier("autre", "Refusé")).toBe("Refusé");
  });
});
