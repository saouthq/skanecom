import { describe, expect, test } from "bun:test";
import { htDe, libelleTva, tauxTva, ttcDe, ventilation } from "@/lib/tva";

/* La TVA : le hors taxe d'un prix TTC, et un total ventilé par taux (réglage catalogue.tva_defaut, migration 134200). */

describe("tauxTva : un taux reçu de la base ou d'un formulaire", () => {
  test("les quatre taux tunisiens, en nombre ou en texte", () => {
    expect([19, "13", 7, "0", 0].map(tauxTva)).toEqual([19, 13, 7, 0, 0]);
  });
  test("vide, absent ou inconnu : null", () => {
    expect([null, undefined, "", "18", 20, "abc"].map(tauxTva)).toEqual([null, null, null, null, null, null]);
  });
});

test("libelleTva : le taux en mots, l'exonération dite", () => {
  expect(libelleTva(19)).toBe("19 %");
  expect(libelleTva(0)).toBe("0 % (exonéré)");
});

describe("htDe et ttcDe", () => {
  test("les articles de Mourad : 412,750 à 7 % font 385,748 HT, 45,000 à 19 % font 37,815", () => {
    expect(htDe(412_750, 7)).toBe(385_748);
    expect(htDe(45_000, 19)).toBe(37_815);
    expect(htDe(45_000, 0)).toBe(45_000);
  });
  test("sans taux, pas de hors taxe : null, jamais une devinette", () => {
    expect(htDe(45_000, null)).toBeNull();
    expect(htDe(45_000, undefined)).toBeNull();
  });
  test("un prix HT redevient le TTC affiché", () => {
    expect(ttcDe(100_000, 19)).toBe(119_000);
    expect(ttcDe(37_815, 19)).toBe(45_000);
  });
});

describe("ventilation : HT, TVA et TTC d'un total", () => {
  test("plusieurs taux, le plus fort d'abord ; HT + TVA font le TTC au millime", () => {
    const v = ventilation([{ ttc: 3_330_000, tva: 7 }, { ttc: 60_000, tva: 19 }, { ttc: 45_000, tva: 19 }, { ttc: 5_000, tva: 0 }])!;
    expect(v.ttc).toBe(3_440_000);
    expect(v.tva.map((x) => x.taux)).toEqual([19, 7]);
    expect(v.ht + v.tva.reduce((s, x) => s + x.montant, 0)).toBe(v.ttc);
    expect(v.tva[1]).toEqual({ taux: 7, base: 3_112_150, montant: 217_850 });
  });
  test("mille totaux au hasard : jamais un millime d'écart", () => {
    let graine = 7;
    const hasard = (n: number) => (graine = (graine * 1103515245 + 12345) % 2147483648) % n;
    for (let i = 0; i < 1000; i++) {
      const lignes = Array.from({ length: 1 + hasard(6) }, () => ({ ttc: hasard(900_000), tva: [19, 13, 7, 0][hasard(4)] }));
      const v = ventilation(lignes)!;
      expect(v.ht + v.tva.reduce((s, x) => s + x.montant, 0)).toBe(lignes.reduce((s, l) => s + l.ttc, 0));
    }
  });
  test("une ligne sans taux, ou aucune ligne : rien, plutôt qu'un hors taxe à moitié su", () => {
    expect(ventilation([{ ttc: 1000, tva: 19 }, { ttc: 1000, tva: null }])).toBeNull();
    expect(ventilation([{ ttc: 1000, tva: undefined }])).toBeNull();
    expect(ventilation([])).toBeNull();
  });
});
