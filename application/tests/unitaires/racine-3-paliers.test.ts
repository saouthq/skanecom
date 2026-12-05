import { describe, expect, test } from "bun:test";
import { paliersDe, remisePalier, totalAvecPaliers, type Palier } from "@/lib/paliers";

/* « 2 pour 99 DT » : une ligne de Q pièces prend le palier le plus haut qui
   ne dépasse pas Q, au prorata, et n'est jamais plus chère que sans palier. */

describe("paliersDe — les paliers lus en base, propres et rangés", () => {
  test("la forme de la base (quantite, prix_millimes) devient { quantite, prixMillimes }", () => {
    expect(paliersDe([{ quantite: 2, prix_millimes: 99_000 }])).toEqual([{ quantite: 2, prixMillimes: 99_000 }]);
  });

  test("la forme abrégée (q, prixMillimes) est lue aussi", () => {
    expect(paliersDe([{ q: 3, prixMillimes: 147_000 }])).toEqual([{ quantite: 3, prixMillimes: 147_000 }]);
  });

  test("des nombres écrits en texte sont lus comme des nombres", () => {
    expect(paliersDe([{ quantite: "2", prix_millimes: "99000" }])).toEqual([{ quantite: 2, prixMillimes: 99_000 }]);
  });

  test("les paliers sont rangés de la plus petite à la plus grande quantité", () => {
    const p = paliersDe([
      { quantite: 5, prix_millimes: 225_000 },
      { quantite: 2, prix_millimes: 99_000 },
      { quantite: 3, prix_millimes: 147_000 },
    ]);
    expect(p.map((x) => x.quantite)).toEqual([2, 3, 5]);
  });

  test("trois paliers au plus : les trois plus petites quantités sont gardées", () => {
    const p = paliersDe([2, 3, 4, 5].map((q) => ({ quantite: q, prix_millimes: q * 45_000 })));
    expect(p.map((x) => x.quantite)).toEqual([2, 3, 4]);
  });

  test("un palier d'une seule pièce, ou de plus de 50, est écarté (2 à 50 pièces)", () => {
    expect(paliersDe([{ quantite: 1, prix_millimes: 50_000 }])).toEqual([]);
    expect(paliersDe([{ quantite: 51, prix_millimes: 50_000 }])).toEqual([]);
    expect(paliersDe([{ quantite: 50, prix_millimes: 50_000 }])).toHaveLength(1);
  });

  test("une quantité ou un prix non entier, nul ou négatif est écarté", () => {
    expect(
      paliersDe([
        { quantite: 2.5, prix_millimes: 99_000 },
        { quantite: 2, prix_millimes: 99_000.5 },
        { quantite: 2, prix_millimes: 0 },
        { quantite: 2, prix_millimes: -1 },
        { quantite: 2 },
        { prix_millimes: 99_000 },
      ]),
    ).toEqual([]);
  });

  test("ce qui n'est pas une liste ne donne aucun palier", () => {
    for (const brut of [null, undefined, "2 pour 99", 42, { quantite: 2, prix_millimes: 99_000 }]) {
      expect(paliersDe(brut)).toEqual([]);
    }
  });

  test("les éléments vides ou nuls de la liste sont ignorés sans lever", () => {
    expect(paliersDe([null, undefined, 3, "x", { quantite: 2, prix_millimes: 99_000 }])).toEqual([{ quantite: 2, prixMillimes: 99_000 }]);
  });
});

describe("totalAvecPaliers — le total d'une ligne", () => {
  const offre: Palier[] = [{ quantite: 3, prixMillimes: 147_000 }];

  test("sans palier, le total est quantité × prix unitaire", () => {
    expect(totalAvecPaliers(59_000, 2, undefined)).toEqual({ total: 118_000, sansPalier: 118_000, palier: null });
    expect(totalAvecPaliers(59_000, 2, [])).toEqual({ total: 118_000, sansPalier: 118_000, palier: null });
  });

  test("sous la quantité du palier, le prix unitaire s'applique", () => {
    expect(totalAvecPaliers(59_000, 2, offre)).toEqual({ total: 118_000, sansPalier: 118_000, palier: null });
  });

  test("à la quantité du palier, c'est exactement son prix : 3 pour 147,000", () => {
    expect(totalAvecPaliers(59_000, 3, offre)).toEqual({ total: 147_000, sansPalier: 177_000, palier: offre[0] });
  });

  test("au-delà, le palier s'applique au prorata : 4 pièces à 147/3 = 196,000", () => {
    expect(totalAvecPaliers(59_000, 4, offre).total).toBe(196_000);
  });

  test("le prorata s'arrondit au millime le plus proche", () => {
    const p: Palier[] = [{ quantite: 3, prixMillimes: 100_000 }];
    // 4 × 100000 / 3 = 133333,33… → 133333
    expect(totalAvecPaliers(40_000, 4, p).total).toBe(133_333);
    // 5 × 100000 / 3 = 166666,67… → 166667
    expect(totalAvecPaliers(40_000, 5, p).total).toBe(166_667);
  });

  test("le palier le plus haut qui ne dépasse pas la quantité l'emporte", () => {
    const p: Palier[] = [
      { quantite: 2, prixMillimes: 110_000 },
      { quantite: 5, prixMillimes: 250_000 },
    ];
    expect(totalAvecPaliers(60_000, 4, p)).toEqual({ total: 220_000, sansPalier: 240_000, palier: p[0] });
    expect(totalAvecPaliers(60_000, 5, p)).toEqual({ total: 250_000, sansPalier: 300_000, palier: p[1] });
    expect(totalAvecPaliers(60_000, 7, p).palier).toBe(p[1]);
  });

  test("jamais plus cher que sans palier : un palier défavorable est ignoré", () => {
    const cher: Palier[] = [{ quantite: 2, prixMillimes: 130_000 }];
    expect(totalAvecPaliers(60_000, 2, cher)).toEqual({ total: 120_000, sansPalier: 120_000, palier: null });
    const egal: Palier[] = [{ quantite: 2, prixMillimes: 120_000 }];
    expect(totalAvecPaliers(60_000, 2, egal).palier).toBeNull();
  });

  test("la liste des paliers donnée n'est pas modifiée (pas de retournement en place)", () => {
    const p: Palier[] = [
      { quantite: 2, prixMillimes: 110_000 },
      { quantite: 5, prixMillimes: 250_000 },
    ];
    totalAvecPaliers(60_000, 5, p);
    expect(p.map((x) => x.quantite)).toEqual([2, 5]);
  });

  test("une quantité nulle coûte zéro", () => {
    expect(totalAvecPaliers(59_000, 0, offre)).toEqual({ total: 0, sansPalier: 0, palier: null });
  });
});

describe("remisePalier — l'économie, en pour cent arrondi", () => {
  test("3 pour 147,000 au lieu de 3 × 59,000 : 17 % d'économie", () => {
    expect(remisePalier(59_000, { quantite: 3, prixMillimes: 147_000 })).toBe(17);
  });

  test("2 pour 99,000 au lieu de 2 × 55,000 : 10 %", () => {
    expect(remisePalier(55_000, { quantite: 2, prixMillimes: 99_000 })).toBe(10);
  });

  test("un palier au prix plein ne fait aucune économie", () => {
    expect(remisePalier(50_000, { quantite: 2, prixMillimes: 100_000 })).toBe(0);
  });

  test("la moitié du prix fait 50 %", () => {
    expect(remisePalier(50_000, { quantite: 4, prixMillimes: 100_000 })).toBe(50);
  });
});
