import { describe, expect, test } from "bun:test";
import { GROUPES_DROITS, SANS_FORMULE, phraseOffre } from "@/lib/console/formules";

/* Les formules : les groupes de droits, dans l'ordre de la page, et le nom
   d'une boutique sans formule. */

describe("GROUPES_DROITS — les groupes de droits d'une formule", () => {
  test("quatre groupes, dans l'ordre de la page : faire revenir, vendre plus, mesurer, modules", () => {
    expect(GROUPES_DROITS.map((g) => g.cle)).toEqual(["fideliser", "vendre", "mesurer", "modules"]);
    expect(GROUPES_DROITS.map((g) => g.titre)).toEqual(["Faire revenir", "Vendre plus", "Mesurer", "Modules"]);
  });

  test("chaque groupe a une aide, phrase finie", () => {
    for (const g of GROUPES_DROITS) expect(g.aide).toMatch(/^\p{Lu}.+\.$/u);
  });

  test("les clés sont uniques", () => {
    expect(new Set(GROUPES_DROITS.map((g) => g.cle)).size).toBe(GROUPES_DROITS.length);
  });
});

describe("SANS_FORMULE", () => {
  test("une boutique sans formule s'appelle « Sur mesure » (le filtre de l'accueil dit « sur-mesure »)", () => {
    expect(SANS_FORMULE).toBe("Sur mesure");
  });
});

describe("phraseOffre — ce qu'une boutique paie, en une phrase", () => {
  test("la formule, le HT et le TTC ; sans formule, « Sur mesure »", () => {
    expect(phraseOffre({ formule: "Essentiel", prix: 49000 })).toBe("Formule Essentiel, 49,000 TND HT par mois (58,310 TND avec la TVA)");
    expect(phraseOffre({ formule: null, prix: 42500 })).toBe("Sur mesure, 42,500 TND HT par mois (50,575 TND avec la TVA)");
  });
  test("aucun prix : rien à dire", () => {
    expect(phraseOffre({ formule: "Pro", prix: null })).toBeNull();
    expect(phraseOffre(null)).toBeNull();
    expect(phraseOffre(undefined)).toBeNull();
  });
});
