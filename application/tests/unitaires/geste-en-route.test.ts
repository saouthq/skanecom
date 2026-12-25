import { describe, expect, test } from "bun:test";
import { refusDuGeste, suiteDuGeste, totalDuBordereau } from "@/lib/gestion/geste-en-route";
import type { ChangementLu } from "@/lib/gestion/prevenir";

/** Une remise, colis en route (alpha, Nadia N099 et N115). */
const PARTIE = "2027-02-22T09:00:00+01:00";
const prix = (le: string, avant: number, apres: number): ChangementLu => ({ le, quoi: "prix", total_avant: avant, total_apres: apres });

describe("ce que porte le bordereau du livreur", () => {
  test("changé depuis le départ : l'ancien total, celui du premier changement", () => {
    const changements = [prix("2027-02-20T10:00:00+01:00", 350000, 338000), prix("2027-02-25T10:00:00+01:00", 338000, 328000), prix("2027-02-26T10:00:00+01:00", 328000, 320000)];
    expect(totalDuBordereau(changements, PARTIE, 320000)).toBe(338000);
  });
  test("rien à redire : changé avant le départ, remis comme avant, ou autre chose de changé", () => {
    expect(totalDuBordereau([prix("2027-02-20T10:00:00+01:00", 350000, 338000)], PARTIE, 338000)).toBeNull();
    expect(totalDuBordereau([prix("2027-02-25T10:00:00+01:00", 338000, 328000), prix("2027-02-25T10:05:00+01:00", 328000, 338000)], PARTIE, 338000)).toBeNull();
    expect(totalDuBordereau([{ le: "2027-02-25T10:00:00+01:00", quoi: "contact" }], PARTIE, 338000)).toBeNull();
    expect(totalDuBordereau(null, PARTIE, 338000)).toBeNull();
    expect(totalDuBordereau([prix(PARTIE, 1, 2)], null, 2)).toBeNull();
  });
});

test("ce qui se passera est dit avant d'enregistrer", () => {
  const leila = { prenom: "Leïla", total: 338000, retrait: false, echeance: false, avance: false };
  expect(suiteDuGeste(leila)).toContain("Appelez le livreur");
  expect(suiteDuGeste(leila)).toContain("338,000");
  expect(suiteDuGeste({ ...leila, retrait: true })).toContain("au comptoir");
  expect(suiteDuGeste({ ...leila, echeance: true })).toBe("Ce qu'il doit change tout de suite.");
  expect(suiteDuGeste({ ...leila, echeance: true, avance: true })).toContain("à lui rendre");
});

test("un refus dit pourquoi", () => {
  expect(refusDuGeste("facturee")).toContain("annulez-la d'abord");
  expect(refusDuGeste("role")).toContain("direction");
  expect(refusDuGeste("inconnu")).toContain("Réessayez");
  expect(refusDuGeste(null)).toContain("Réessayez");
});
