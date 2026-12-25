import { describe, expect, test } from "bun:test";
import { arriveePrevue, fenetreLivraison, livraisonPrevue, retardDe, texteFenetre } from "@/lib/livraison";

/* Octobre 2026 : le jeudi 1er, vendredi 2, samedi 3, dimanche 4, lundi 5,
   mardi 6, mercredi 7… ; septembre finit un mercredi 30. */
const jourIso = (d: Date) => d.toISOString().slice(0, 10);
const fenetre = (min: number, max: number, instant: string) => {
  const f = fenetreLivraison(min, max, new Date(instant));
  return [jourIso(f.du), jourIso(f.au)];
};

describe("fenetreLivraison : le délai compté en jours ouvrés à partir d'aujourd'hui à Tunis", () => {
  test("commandé un jeudi, 1 à 3 jours : du vendredi au mardi (le week-end ne compte pas)", () => {
    expect(fenetre(1, 3, "2026-10-01T09:00:00Z")).toEqual(["2026-10-02", "2026-10-06"]);
  });
  test("commandé un vendredi, 1 jour : le lundi", () => {
    expect(fenetre(1, 1, "2026-10-02T09:00:00Z")).toEqual(["2026-10-05", "2026-10-05"]);
  });
  test("commandé un samedi ou un dimanche : le premier jour compté est le lundi", () => {
    expect(fenetre(1, 2, "2026-10-03T09:00:00Z")).toEqual(["2026-10-05", "2026-10-06"]);
    expect(fenetre(1, 2, "2026-10-04T09:00:00Z")).toEqual(["2026-10-05", "2026-10-06"]);
  });
  test("à 0 h 30 à Tunis (23 h 30 UTC la veille), c'est déjà le jour suivant qui compte", () => {
    // Mercredi 30 septembre, 23 h 30 UTC = jeudi 1er octobre, 0 h 30 à Tunis.
    expect(fenetre(1, 1, "2026-09-30T23:30:00Z")).toEqual(["2026-10-02", "2026-10-02"]);
    // Une heure plus tôt, encore mercredi à Tunis.
    expect(fenetre(1, 1, "2026-09-30T22:30:00Z")).toEqual(["2026-10-01", "2026-10-01"]);
  });
  test("un délai minimal de 0 (ou négatif) compte comme un jour", () => {
    expect(fenetre(0, 2, "2026-10-01T09:00:00Z")).toEqual(["2026-10-02", "2026-10-05"]);
    expect(fenetre(-3, 1, "2026-10-01T09:00:00Z")).toEqual(["2026-10-02", "2026-10-02"]);
  });
  test("un maximum sous le minimum ne fait pas finir la fenêtre avant son début", () => {
    expect(fenetre(3, 1, "2026-10-01T09:00:00Z")).toEqual(["2026-10-06", "2026-10-06"]);
  });
  test("deux semaines ouvrées enjambent deux week-ends", () => {
    expect(fenetre(5, 10, "2026-10-05T09:00:00Z")).toEqual(["2026-10-12", "2026-10-19"]);
  });
  test("les bornes tombent à midi UTC (pas de glissement de fuseau)", () => {
    const { du, au } = fenetreLivraison(1, 2, new Date("2026-10-01T09:00:00Z"));
    expect(du.getUTCHours()).toBe(12);
    expect(au.getUTCHours()).toBe(12);
  });
  test("aucun jour de la fenêtre n'est un samedi ou un dimanche", () => {
    for (let j = 0; j < 14; j++) {
      const instant = new Date(Date.UTC(2026, 9, 1 + j, 9));
      for (const [min, max] of [[1, 1], [1, 3], [2, 5]]) {
        const { du, au } = fenetreLivraison(min, max, instant);
        expect([0, 6]).not.toContain(du.getUTCDay());
        expect([0, 6]).not.toContain(au.getUTCDay());
      }
    }
  });
  test("sans date donnée, la fenêtre part de maintenant et commence demain au plus tôt", () => {
    const { du, au } = fenetreLivraison(1, 2);
    expect(du.getTime()).toBeGreaterThan(Date.now() - 86_400_000);
    expect(au.getTime()).toBeGreaterThan(du.getTime());
  });
});

describe("texteFenetre : « entre le jeu. 2 et le mar. 7 oct. »", () => {
  const texte = (min: number, max: number, instant: string) => texteFenetre(fenetreLivraison(min, max, new Date(instant)));

  test("deux jours du même mois : le mois une seule fois, à la fin", () => {
    expect(texte(1, 3, "2026-10-01T09:00:00Z")).toBe("entre le ven. 2 et le mar. 6 oct.");
  });
  test("l'exemple de l'en-tête (octobre 2025) se retrouve mot pour mot", () => {
    expect(texteFenetre({ du: new Date(Date.UTC(2025, 9, 2, 12)), au: new Date(Date.UTC(2025, 9, 7, 12)) })).toBe("entre le jeu. 2 et le mar. 7 oct.");
  });
  test("un seul jour : « le jeu. 1er oct. »", () => {
    expect(texte(1, 1, "2026-09-30T09:00:00Z")).toBe("le jeu. 1er oct.");
  });
  test("le premier du mois s'écrit « 1er », les autres jours en chiffres", () => {
    expect(texteFenetre({ du: new Date(Date.UTC(2026, 9, 1, 12)), au: new Date(Date.UTC(2026, 9, 1, 12)) })).toContain("1er");
    expect(texteFenetre({ du: new Date(Date.UTC(2026, 9, 11, 12)), au: new Date(Date.UTC(2026, 9, 11, 12)) })).toBe("le dim. 11 oct.");
    // Le 21 (ou le 31) ne devient pas « 21er ».
    expect(texteFenetre({ du: new Date(Date.UTC(2026, 9, 21, 12)), au: new Date(Date.UTC(2026, 9, 21, 12)) })).toBe("le mer. 21 oct.");
    expect(texteFenetre({ du: new Date(Date.UTC(2026, 9, 31, 12)), au: new Date(Date.UTC(2026, 9, 31, 12)) })).toBe("le sam. 31 oct.");
  });
  test("à cheval sur deux mois : chacun son mois", () => {
    expect(texte(1, 4, "2026-09-29T09:00:00Z")).toBe("entre le mer. 30 sept. et le lun. 5 oct.");
  });
  test("une fenêtre qui finit le 1er du mois suivant : « 1er » à la fin aussi", () => {
    expect(texteFenetre({ du: new Date(Date.UTC(2026, 8, 29, 12)), au: new Date(Date.UTC(2026, 9, 1, 12)) })).toBe("entre le mar. 29 sept. et le jeu. 1er oct.");
  });
  test("fin janvier, début février : « janv. » puis « févr. »", () => {
    const t = texteFenetre({ du: new Date(Date.UTC(2026, 0, 30, 12)), au: new Date(Date.UTC(2026, 1, 2, 12)) });
    expect(t).toBe("entre le ven. 30 janv. et le lun. 2 févr.");
  });
  test("fin décembre, début janvier : l'année change, le mois est écrit des deux côtés", () => {
    const t = texteFenetre({ du: new Date(Date.UTC(2026, 11, 31, 12)), au: new Date(Date.UTC(2027, 0, 4, 12)) });
    expect(t).toBe("entre le jeu. 31 déc. et le lun. 4 janv.");
  });
});

describe("livraisonPrevue : la date de la fiche, redite tant que le colis est attendu (bêta, Hajer H011)", () => {
  // Confirmée le lundi 28 décembre 2026 : le 1er janvier est férié.
  const p = { min: 2, max: 4, depuis: "2026-12-28T09:00:00Z", feries: true, fermes: null };
  const le = (jour: string) => livraisonPrevue(p, new Date(`${jour}T09:00:00Z`));
  test("avant la fenêtre : la même phrase que la fiche, le jour férié sauté", () => {
    expect(le("2026-12-28")).toBe("entre le mer. 30 déc. et le lun. 4 janv.");
  });
  test("la fenêtre entamée part d'aujourd'hui ; le dernier jour, un seul jour", () => {
    expect(le("2026-12-31")).toBe("entre le jeu. 31 déc. et le lun. 4 janv.");
    expect(le("2027-01-04")).toBe("le lun. 4 janv.");
  });
  test("passée : on ne l'annonce plus", () => {
    expect(le("2027-01-05")).toBeNull();
    expect(livraisonPrevue(null)).toBeNull();
  });
});

/* Les mêmes cas que private.arrivee_prevue (tests/431) : la date que lit le client est celle qui ouvre « Je n'en veux plus ». */
describe("le dernier jour annoncé, et le retard (alpha, clients N071)", () => {
  const prevue = (depuis: string, min: number, max: number, plus: { feries?: boolean; fermes?: string } = {}) => ({ depuis, min, max, feries: true, fermes: "", ...plus });
  test("arriveePrevue compte comme la base", () => {
    expect(arriveePrevue(prevue("2027-01-18T10:00:00+01:00", 2, 4))).toBe("2027-01-22");
    expect(arriveePrevue(prevue("2027-01-18T10:00:00+01:00", 2, 4, { fermes: "2027-01-21/2027-01-21 Inventaire" }))).toBe("2027-01-25");
    expect(arriveePrevue(prevue("2027-01-17T23:30:00Z", 2, 4))).toBe("2027-01-22");
    expect(arriveePrevue(prevue("2026-12-30T10:00:00+01:00", 1, 2))).toBe("2027-01-04");
    expect(arriveePrevue(prevue("2026-12-30T10:00:00+01:00", 1, 2, { feries: false }))).toBe("2027-01-01");
    expect(arriveePrevue(prevue("2026-12-30T10:00:00+01:00", 1, 2, { fermes: "2026-12-28/2027-01-10 Vacances" }))).toBe("2027-01-12");
  });
  test("retardDe : rien le jour même, la date dès le lendemain", () => {
    const p = prevue("2027-01-18T10:00:00+01:00", 2, 4);
    expect(retardDe(p, new Date("2027-01-22T20:00:00+01:00"))).toBeNull();
    expect(retardDe(p, new Date("2027-01-23T00:30:00+01:00"))).toBe("22 janvier");
    expect(retardDe(p, new Date("2027-02-08T10:00:00+01:00"))).toBe("22 janvier");
    expect(livraisonPrevue(p, new Date("2027-02-08T10:00:00+01:00"))).toBeNull();
  });
  test("le premier du mois se lit « 1er »", () => {
    expect(retardDe(prevue("2027-01-28T10:00:00+01:00", 1, 2), new Date("2027-02-08T10:00:00+01:00"))).toBe("1er février");
  });
  test("sans délai annoncé, aucun retard", () => {
    expect(retardDe(null)).toBeNull();
    expect(retardDe(undefined)).toBeNull();
  });
});
