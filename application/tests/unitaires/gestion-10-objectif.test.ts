import { describe, expect, test } from "bun:test";
import { PEUT_FIXER, duMois, enTnd, moisSuivant, nomMois, nomMoisCourt, suggestion } from "@/lib/gestion/objectif";

/* L'objectif du mois : les mots pour le lire (mois, prépositions, dinars
   ronds) et le chiffre proposé à une boutique qui n'en a pas encore. */

/** Les séparateurs de milliers d'Intl (espace fine insécable) ramenés à une espace simple, pour lire. */
const lisible = (s: string) => s.replace(/[  ]/g, " ");

describe("qui fixe l'objectif", () => {
  test("le propriétaire et l'administrateur seulement", () => {
    expect(PEUT_FIXER).toEqual(["proprietaire", "admin"]);
  });
});

describe("enTnd — un objectif se dit en dinars ronds", () => {
  test("12 450 300 millimes → « 12 450 TND »", () => {
    expect(lisible(enTnd(12_450_300))).toBe("12 450 TND");
  });

  test("les milliers sont séparés par une espace insécable (jamais coupés en fin de ligne)", () => {
    const chiffre = enTnd(12_450_300).replace(/ TND$/, "");
    expect(chiffre).not.toContain(" ");
    expect(chiffre).toMatch(/^12[  ]450$/);
  });

  test("l'arrondi est au dinar le plus proche : 499 millimes → 0, 500 → 1, 1 499 → 1, 1 500 → 2", () => {
    expect(enTnd(499)).toBe("0 TND");
    expect(enTnd(500)).toBe("1 TND");
    expect(enTnd(1499)).toBe("1 TND");
    expect(enTnd(1500)).toBe("2 TND");
  });

  test("zéro : « 0 TND » ; un million de dinars : « 1 000 000 TND »", () => {
    expect(enTnd(0)).toBe("0 TND");
    expect(lisible(enTnd(1_000_000_000))).toBe("1 000 000 TND");
  });
});

describe("nomMois, nomMoisCourt — le mois d'une date « 2026-10-01 »", () => {
  test("« 2026-10-01 » → « octobre », « oct. »", () => {
    expect(nomMois("2026-10-01")).toBe("octobre");
    expect(nomMoisCourt("2026-10-01")).toBe("oct.");
  });

  test("les douze mois, en toutes lettres et en minuscules", () => {
    const mois = Array.from({ length: 12 }, (_, i) => nomMois(`2026-${String(i + 1).padStart(2, "0")}-01`));
    expect(mois).toEqual(["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]);
  });

  test("les mois courts gardent leur point d'abréviation, sauf ceux qui sont déjà courts", () => {
    expect(nomMoisCourt("2026-05-01")).toBe("mai");
    expect(nomMoisCourt("2026-06-01")).toBe("juin");
    expect(nomMoisCourt("2026-07-01")).toBe("juil.");
    expect(nomMoisCourt("2026-02-01")).toBe("févr.");
  });

  test("un horodatage complet est lu par sa date seule (aucun décalage de fuseau)", () => {
    expect(nomMois("2026-10-01T00:00:00+01:00")).toBe("octobre");
    expect(nomMois("2026-09-30T23:30:00Z")).toBe("septembre");
  });
});

describe("duMois — la préposition devant un mois", () => {
  test("devant une voyelle, « d' » : d'avril, d'août, d'octobre", () => {
    expect(duMois("2026-04-01")).toBe("d'avril");
    expect(duMois("2026-08-01")).toBe("d'août");
    expect(duMois("2026-10-01")).toBe("d'octobre");
  });

  test("devant une consonne, « de » : de mars, de janvier, de décembre", () => {
    expect(duMois("2026-03-01")).toBe("de mars");
    expect(duMois("2026-01-01")).toBe("de janvier");
    expect(duMois("2026-12-01")).toBe("de décembre");
  });
});

describe("moisSuivant — le premier jour du mois qui suit", () => {
  test("« 2026-10-01 » → « 2026-11-01 »", () => {
    expect(moisSuivant("2026-10-01")).toBe("2026-11-01");
  });

  test("décembre passe à janvier de l'année suivante", () => {
    expect(moisSuivant("2026-12-01")).toBe("2027-01-01");
  });

  test("un horodatage complet est lu par sa date seule", () => {
    expect(moisSuivant("2026-02-01T00:00:00+01:00")).toBe("2026-03-01");
  });

  test("appliqué douze fois, on revient au même mois l'année suivante", () => {
    let m = "2026-01-01";
    for (let i = 0; i < 12; i++) m = moisSuivant(m);
    expect(m).toBe("2027-01-01");
  });
});

describe("suggestion — le livré du mois dernier, plus 10 %, arrondi à un nombre rond", () => {
  test("rien à proposer sans mois dernier (zéro ou négatif)", () => {
    expect(suggestion(0)).toBeNull();
    expect(suggestion(-5000)).toBeNull();
  });

  test("sous mille dinars, à la dizaine supérieure : 196 TND livrés → 220 TND (et non 300)", () => {
    expect(suggestion(196_000)).toBe(220_000);
  });

  test("entre mille et dix mille dinars, à la centaine supérieure : 5 000 TND → 5 500 TND", () => {
    expect(suggestion(5_000_000)).toBe(5_500_000);
    expect(suggestion(4_321_000)).toBe(4_800_000);
  });

  test("à partir de dix mille dinars, au millier supérieur : 12 450 TND → 14 000 TND", () => {
    expect(suggestion(12_450_000)).toBe(14_000_000);
  });

  test("le pas suit le chiffre visé (après les 10 %) : 950 TND visent 1 045 TND, arrondis à 1 100", () => {
    expect(suggestion(950_000)).toBe(1_100_000);
  });

  test("un tout petit mois (1 millime) propose 10 TND, le premier nombre rond", () => {
    expect(suggestion(1)).toBe(10_000);
  });

  test("la suggestion n'est jamais en dessous du livré plus 10 %", () => {
    for (const livre of [1_234, 87_650, 999_999, 1_000_001, 7_777_777, 9_999_999, 123_456_789]) {
      const s = suggestion(livre)!;
      expect(s).toBeGreaterThanOrEqual(livre * 1.1);
    }
  });

  test("quand le livré plus 10 % tombe déjà rond sans erreur d'arrondi, il est gardé : 300 TND → 330, 1 000 → 1 100, 10 000 → 11 000", () => {
    expect(suggestion(300_000)).toBe(330_000);
    expect(suggestion(1_000_000)).toBe(1_100_000);
    expect(suggestion(10_000_000)).toBe(11_000_000);
  });

  test("100 TND livrés proposent 110 TND (et non 120) — 100 000 × 1,1 vaut 110 000,00000000001 en flottant, qui passait au pas suivant", () => {
    expect(suggestion(100_000)).toBe(110_000);
  });

  test("200 TND livrés proposent 220 TND (et non 230)", () => {
    expect(suggestion(200_000)).toBe(220_000);
  });

  test("3 000 TND livrés proposent 3 300 TND (et non 3 400)", () => {
    expect(suggestion(3_000_000)).toBe(3_300_000);
  });

  test("tous les livrés dont le plus 10 % tombe rond le gardent tel quel (les 14 pièges sous 100 000 TND)", () => {
    for (const dinars of [100, 200, 400, 700, 800, 900, 3_000, 6_000, 7_000, 30_000, 50_000, 60_000, 90_000, 100_000]) {
      expect(suggestion(dinars * 1000)).toBe(dinars * 1100);
    }
  });
});
