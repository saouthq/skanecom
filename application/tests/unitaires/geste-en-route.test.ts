import { describe, expect, test } from "bun:test";
import { aDireAuLivreur, direAuLivreur, refusDuGeste, suiteDuGeste, totalDuBordereau } from "@/lib/gestion/geste-en-route";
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

describe("ce que le livreur ne sait que si on l'appelle", () => {
  const AVANT = "2027-02-21T10:00:00+01:00", APRES = "2027-02-22T15:00:00+01:00";
  const recu = (note_le: string, annule_le: string | null = null) => ({ avance: true, note_le, annule_le });
  const colis = { total: 40000, payeeAvance: false, changements: [], partieLe: PARTIE, recus: [] };
  test("rien n'a bougé depuis le départ : payée avant, défaite avant, ou à payer comme prévu", () => {
    expect(aDireAuLivreur(colis)).toBeNull();
    expect(aDireAuLivreur({ ...colis, payeeAvance: true, recus: [recu(AVANT)] })).toBeNull();
    expect(aDireAuLivreur({ ...colis, recus: [recu(AVANT, "2027-02-21T11:00:00+01:00")] })).toBeNull();
    expect(aDireAuLivreur({ ...colis, partieLe: null })).toBeNull();
  });
  test("payée depuis : il ne demande rien, son bordereau porte encore la somme (l'ancienne, si le prix a changé aussi)", () => {
    expect(aDireAuLivreur({ ...colis, payeeAvance: true, recus: [recu(APRES)] })).toEqual({ demande: 0, ecrit: 40000 });
    expect(aDireAuLivreur({ ...colis, total: 32500, payeeAvance: true, recus: [recu(APRES)], changements: [prix("2027-02-22T14:00:00+01:00", 40000, 32500)] })).toEqual({ demande: 0, ecrit: 40000 });
  });
  test("le paiement défait depuis : il demande, son bordereau dit que non ; défait puis renoté : rien à dire", () => {
    expect(aDireAuLivreur({ ...colis, recus: [recu(AVANT, APRES)] })).toEqual({ demande: 40000, ecrit: 0 });
    expect(aDireAuLivreur({ ...colis, payeeAvance: true, recus: [recu(AVANT, APRES), recu(APRES)] })).toBeNull();
    // Noté et défait en route : le bordereau demandait, il demande toujours.
    expect(aDireAuLivreur({ ...colis, recus: [recu(APRES, "2027-02-22T16:00:00+01:00")] })).toBeNull();
  });
  test("une base d'avant ne dit pas quand il a été noté : on ne devine pas, le prix se dit encore", () => {
    expect(aDireAuLivreur({ ...colis, total: 30000, recus: [{ avance: true, annule_le: null }], changements: [prix(APRES, 40000, 30000)] })).toEqual({ demande: 30000, ecrit: 40000 });
    expect(aDireAuLivreur({ ...colis, payeeAvance: true, recus: [{ avance: true, annule_le: null }] })).toBeNull();
  });
  test("en mots", () => {
    const dit = (demande: number, ecrit: number, paye = false) => Object.values(direAuLivreur({ demande, ecrit }, paye)).join(" ").replace(/[\u00a0\u202f]/g, " ");
    expect(dit(0, 40000, true)).toBe("Dites-le au livreur : rien à demander. C'est payé depuis le départ, son bordereau porte encore 40,000 TND.");
    expect(dit(0, 40000)).toBe("Dites-le au livreur : rien à demander. Le prix a changé depuis le départ, son bordereau porte encore 40,000 TND.");
    expect(dit(40000, 0)).toBe("Dites-le au livreur : 40,000 TND à demander. Son bordereau dit de ne rien demander.");
    expect(dit(328000, 338000)).toBe("Dites-le au livreur : 328,000 TND, et non plus 338,000 TND. Le prix a changé depuis le départ, son bordereau porte encore l'ancien.");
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
