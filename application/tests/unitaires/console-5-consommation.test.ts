import { describe, expect, test } from "bun:test";
import {
  CANAUX,
  LIBELLES_DEPASSEMENT,
  NATURES,
  SEUIL_PROCHE,
  coutDepassement,
  entierSaisi,
  moisHistorique,
  niveauQuota,
  nomMois,
  nombre,
  partJauge,
  projection,
  type ConsoCanal,
  type FormuleQuotas,
} from "@/lib/console/consommation";

/* La consommation des envois : où en est un quota, la fin du mois au rythme
   actuel, le prix du dépassement (millimes), les mois en français. */

const ESP = " "; // l'espace fine insécable des milliers en fr-FR

const canal = (envoyes: number, quota: number | null): ConsoCanal => ({ envoyes, refuses: 0, par_nature: {}, dernier_le: null, quota, credits: 0, historique: [] });
const formule = (p: Partial<FormuleQuotas> = {}): FormuleQuotas => ({ code: "pro", nom: "Pro", prix: 49_000, emails: 5000, sms: 500, prix_sms: 80, prix_emails: 3_000, boutiques: 4, ...p });

describe("niveauQuota — où en est un quota", () => {
  test("sans quota fixé : libre, quel que soit le nombre d'envois", () => {
    expect(niveauQuota(0, null)).toBe("libre");
    expect(niveauQuota(1_000_000, null)).toBe("libre");
  });
  test("sous 80 % : tranquille", () => {
    expect(niveauQuota(0, 5000)).toBe("ok");
    expect(niveauQuota(3999, 5000)).toBe("ok");
  });
  test("à 80 % tout juste : proche", () => {
    expect(niveauQuota(4000, 5000)).toBe("proche");
    expect(niveauQuota(4999, 5000)).toBe("proche");
  });
  test("au quota tout juste : atteint ; un envoi de plus : dépassé", () => {
    expect(niveauQuota(5000, 5000)).toBe("atteint");
    expect(niveauQuota(5001, 5000)).toBe("depasse");
  });
  test("un quota de zéro est atteint d'emblée, dépassé au premier envoi", () => {
    expect(niveauQuota(0, 0)).toBe("atteint");
    expect(niveauQuota(1, 0)).toBe("depasse");
  });
  test("le seuil « proche » est de 80 %", () => {
    expect(SEUIL_PROCHE).toBe(0.8);
  });
});

describe("partJauge — la part de la jauge, de 0 à 100", () => {
  test("arrondie au pour-cent le plus proche", () => {
    expect(partJauge(1, 3)).toBe(33);
    expect(partJauge(2, 3)).toBe(67);
    expect(partJauge(1240, 5000)).toBe(25);
  });
  test("plafonnée à 100 au-delà du quota", () => {
    expect(partJauge(5000, 5000)).toBe(100);
    expect(partJauge(12_000, 5000)).toBe(100);
  });
  test("rien d'envoyé : jauge vide", () => {
    expect(partJauge(0, 5000)).toBe(0);
  });
  test("un quota de zéro : pleine dès le premier envoi, vide sinon", () => {
    expect(partJauge(0, 0)).toBe(0);
    expect(partJauge(3, 0)).toBe(100);
  });
});

describe("projection — la fin du mois au rythme actuel", () => {
  const mois = { courant: true, jours_ecoules: 10, jours_mois: 31 };
  test("au rythme des jours écoulés, arrondie à l'envoi près", () => {
    expect(projection(1000, mois)).toBe(3100);
    expect(projection(7, { courant: true, jours_ecoules: 3, jours_mois: 30 })).toBe(70);
    expect(projection(10, { courant: true, jours_ecoules: 3, jours_mois: 31 })).toBe(103);
  });
  test("un mois passé n'a pas de projection", () => {
    expect(projection(1000, { ...mois, courant: false })).toBeNull();
  });
  test("un mois de moins de trois jours est trop jeune pour projeter", () => {
    expect(projection(1000, { ...mois, jours_ecoules: 2 })).toBeNull();
    expect(projection(1000, { ...mois, jours_ecoules: 0 })).toBeNull();
  });
  test("aucun envoi : rien à projeter", () => {
    expect(projection(0, mois)).toBeNull();
  });
});

describe("coutDepassement — ce que coûte le dépassement, en millimes", () => {
  test("SMS : chaque SMS au-delà du quota, au prix unitaire (3 × 80 = 240 millimes)", () => {
    expect(coutDepassement(canal(503, 500), "sms", formule())).toBe(240);
  });
  test("e-mails : par millier commencé (1 au-delà compte un millier entier)", () => {
    expect(coutDepassement(canal(5001, 5000), "email", formule())).toBe(3_000);
    expect(coutDepassement(canal(6000, 5000), "email", formule())).toBe(3_000);
    expect(coutDepassement(canal(6001, 5000), "email", formule())).toBe(6_000);
  });
  test("au quota tout juste, ou en dessous : pas de dépassement", () => {
    expect(coutDepassement(canal(5000, 5000), "email", formule())).toBeNull();
    expect(coutDepassement(canal(10, 500), "sms", formule())).toBeNull();
  });
  test("sans quota, sans formule, ou sans prix fixé : rien n'est inventé", () => {
    expect(coutDepassement(canal(9000, null), "email", formule())).toBeNull();
    expect(coutDepassement(canal(9000, 5000), "email", undefined)).toBeNull();
    expect(coutDepassement(canal(9000, 5000), "email", formule({ prix_emails: null }))).toBeNull();
    expect(coutDepassement(canal(900, 500), "sms", formule({ prix_sms: null }))).toBeNull();
  });
  test("un prix de zéro donne un dépassement gratuit (0), pas « non fixé »", () => {
    expect(coutDepassement(canal(900, 500), "sms", formule({ prix_sms: 0 }))).toBe(0);
  });
});

describe("nombre — les nombres à la française", () => {
  test("5000 s'écrit « 5 000 » (espace fine insécable)", () => {
    expect(nombre(5000)).toBe(`5${ESP}000`);
  });
  test("les petits nombres et zéro restent tels quels", () => {
    expect(nombre(0)).toBe("0");
    expect(nombre(999)).toBe("999");
  });
  test("un million et une virgule décimale", () => {
    expect(nombre(1_234_567.5)).toBe(`1${ESP}234${ESP}567,5`);
  });
});

describe("nomMois — le mois en toutes lettres", () => {
  test("« 2026-10-01 » se lit « octobre 2026 »", () => {
    expect(nomMois("2026-10-01")).toBe("octobre 2026");
  });
  test("seule la date compte : un horodatage de Tunis le 1er janvier reste janvier", () => {
    expect(nomMois("2027-01-01T00:30:00+01:00")).toBe("janvier 2027");
  });
  test("les accents des mois sont gardés (« février », « août », « décembre »)", () => {
    expect(nomMois("2026-02-01")).toBe("février 2026");
    expect(nomMois("2026-08-01")).toBe("août 2026");
    expect(nomMois("2026-12-01")).toBe("décembre 2026");
  });
});

describe("moisHistorique — les six mois de l'historique, le dernier étant le mois lu", () => {
  test("pour octobre : de mai à octobre, abrégés sans point", () => {
    expect(moisHistorique("2026-10-01")).toEqual(["mai", "juin", "juil", "août", "sept", "oct"]);
  });
  test("à cheval sur deux années : de septembre à février", () => {
    expect(moisHistorique("2026-02-15")).toEqual(["sept", "oct", "nov", "déc", "janv", "févr"]);
  });
  test("toujours six mois, aucun ne se termine par un point", () => {
    const l = moisHistorique("2026-12-31");
    expect(l).toHaveLength(6);
    expect(l.at(-1)).toBe("déc");
    for (const m of l) expect(m.endsWith(".")).toBe(false);
  });
});

describe("entierSaisi — un nombre d'envois saisi", () => {
  test("« 5000 », « 5 000 », « 5.000 » se lisent 5000", () => {
    expect(entierSaisi("5000")).toBe(5000);
    expect(entierSaisi("5 000")).toBe(5000);
    expect(entierSaisi("5.000")).toBe(5000);
  });
  test("les espaces insécables (copiés d'un nombre affiché) sont tolérés", () => {
    expect(entierSaisi(`5${ESP}000`)).toBe(5000);
    expect(entierSaisi("5 000")).toBe(5000);
    expect(entierSaisi(nombre(1_234_567))).toBe(1_234_567);
  });
  test("vide, blanc ou absent : null (pas de quota)", () => {
    expect(entierSaisi("")).toBeNull();
    expect(entierSaisi("   ")).toBeNull();
    expect(entierSaisi(null)).toBeNull();
  });
  test("ce qui n'est pas un entier positif est illisible (NaN)", () => {
    expect(entierSaisi("abc")).toBeNaN();
    expect(entierSaisi("-5")).toBeNaN();
    expect(entierSaisi("1,5")).toBeNaN();
    expect(entierSaisi("5e3")).toBeNaN();
  });
  test("neuf chiffres au plus : 999 999 999 passe, un milliard est illisible", () => {
    expect(entierSaisi("999999999")).toBe(999_999_999);
    expect(entierSaisi("1000000000")).toBeNaN();
  });
  test("zéro est un quota (0), et les zéros de tête tombent", () => {
    expect(entierSaisi("0")).toBe(0);
    expect(entierSaisi("007")).toBe(7);
  });
  test("un fichier envoyé à la place d'un texte est illisible", () => {
    expect(entierSaisi(new File(["5000"], "quota.txt"))).toBeNaN();
  });
});

describe("les libellés de la consommation", () => {
  test("e-mail au singulier pour 0 et 1, e-mails au pluriel au-delà ; SMS invariable", () => {
    const email = CANAUX.find((c) => c.cle === "email")!;
    const sms = CANAUX.find((c) => c.cle === "sms")!;
    expect([0, 1, 2, 1000].map(email.unite)).toEqual(["e-mail", "e-mail", "e-mails", "e-mails"]);
    expect([1, 2].map(sms.unite)).toEqual(["SMS", "SMS"]);
    expect(CANAUX.map((c) => c.libelle)).toEqual(["E-mails", "SMS"]);
  });
  test("les six natures d'envoi sont toutes nommées, sans doublon", () => {
    expect(NATURES.map((n) => n.cle)).toEqual(["code", "commande", "equipe", "lettre", "essai", "autre"]);
    for (const n of NATURES) expect(n.libelle.length * n.aide.length).toBeGreaterThan(0);
  });
  test("les deux conduites au dépassement ont un nom court et une explication", () => {
    expect(LIBELLES_DEPASSEMENT.compter.court).toBe("Compter seulement");
    expect(LIBELLES_DEPASSEMENT.codes_par_email.court).toBe("Codes par e-mail");
    expect(LIBELLES_DEPASSEMENT.codes_par_email.long).toContain("e-mail");
  });
});
