import { describe, expect, test } from "bun:test";
import { jourArrivage, jourArrivageCourt, joursAvant, messageArrivage, pastilleArrivage } from "@/lib/gestion/arrivages";

/* Les arrivages annoncés : les dates (à Tunis) et les mots des refus. */

describe("jourArrivage : « jeudi 17 octobre », une date sans heure", () => {
  test("le jour de la semaine et le mois s'écrivent en toutes lettres, en français", () => {
    expect(jourArrivage("2024-10-17")).toBe("jeudi 17 octobre");
    expect(jourArrivage("2026-12-05")).toBe("samedi 5 décembre");
    expect(jourArrivage("2027-01-01")).toBe("vendredi 1er janvier");
  });

  test("une date avec une heure garde son jour (seuls les dix premiers caractères comptent)", () => {
    expect(jourArrivage("2026-12-05T23:59:00Z")).toBe("samedi 5 décembre");
    expect(jourArrivage("2026-12-06T00:30:00+01:00")).toBe("dimanche 6 décembre");
  });

  test("un 29 février d'année bissextile existe", () => {
    expect(jourArrivage("2028-02-29")).toBe("mardi 29 février");
  });
});

describe("jourArrivageCourt : « 17 oct. », pour une pastille", () => {
  test("le mois abrégé à la française (avec son point, sauf les mois courts)", () => {
    expect(jourArrivageCourt("2026-10-17")).toBe("17 oct.");
    expect(jourArrivageCourt("2026-02-03")).toBe("3 févr.");
    expect(jourArrivageCourt("2026-05-03")).toBe("3 mai");
    expect(jourArrivageCourt("2026-06-03")).toBe("3 juin");
    expect(jourArrivageCourt("2026-07-03")).toBe("3 juil.");
  });

  test("la même date que la forme longue", () => {
    expect(jourArrivageCourt("2026-12-05T23:59:00Z")).toBe("5 déc.");
  });
});

describe("pastilleArrivage : un article à réassortir", () => {
  test("le jour passé, il se fait attendre : « Arrive le 15 févr. » se lisait encore le 1er mars (alpha, dernier tour)", () => {
    const le = (jour: string) => pastilleArrivage("2027-02-15", new Date(`${jour}T09:00:00Z`));
    expect(le("2027-02-12")).toEqual({ texte: "Arrive le 15 févr.", enRetard: false });
    expect(le("2027-02-15")).toEqual({ texte: "Arrive le 15 févr.", enRetard: false });
    expect(le("2027-03-01")).toEqual({ texte: "Attendu depuis le 15 févr.", enRetard: true });
    expect(pastilleArrivage("2020-01-02").enRetard).toBe(true);
  });
});

describe("joursAvant : dans combien de jours, à Tunis", () => {
  const maintenant = new Date("2026-12-05T10:00:00Z");

  test("aujourd'hui vaut 0, demain 1, la semaine prochaine 7", () => {
    expect(joursAvant("2026-12-05", maintenant)).toBe(0);
    expect(joursAvant("2026-12-06", maintenant)).toBe(1);
    expect(joursAvant("2026-12-12", maintenant)).toBe(7);
  });

  test("un arrivage en retard donne un nombre négatif", () => {
    expect(joursAvant("2026-12-01", maintenant)).toBe(-4);
    expect(joursAvant("2025-12-05", maintenant)).toBe(-365);
  });

  test("à 23 h 30 UTC il est déjà le lendemain à Tunis (UTC+1) : la date du lendemain est « aujourd'hui »", () => {
    const tard = new Date("2026-12-05T23:30:00Z");
    expect(joursAvant("2026-12-06", tard)).toBe(0);
    expect(joursAvant("2026-12-05", tard)).toBe(-1);
  });

  test("à 22 h 59 UTC, Tunis est encore le même jour", () => {
    expect(joursAvant("2026-12-05", new Date("2026-12-05T22:59:00Z"))).toBe(0);
  });

  test("l'heure d'une date complète ne compte pas : seul le jour", () => {
    expect(joursAvant("2026-12-06T23:00:00Z", maintenant)).toBe(1);
  });

  test("le passage d'année et de mois est compté juste", () => {
    expect(joursAvant("2027-01-01", new Date("2026-12-31T12:00:00Z"))).toBe(1);
    expect(joursAvant("2027-03-01", new Date("2027-02-28T12:00:00Z"))).toBe(1);
  });

  test("sans « maintenant », la date du jour à Tunis vaut 0", () => {
    const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date());
    expect(joursAvant(aujourdhui)).toBe(0);
  });
});

describe("messageArrivage : les mots des refus", () => {
  test("chaque indice connu a sa phrase", () => {
    expect(messageArrivage("role", "x")).toBe("Seuls le propriétaire, l'administrateur et la préparation annoncent et reçoivent les arrivages.");
    expect(messageArrivage("nom", "x")).toBe("Le nom de l'arrivage : de 2 à 60 caractères (« Conteneur d'octobre »).");
    expect(messageArrivage("date", "x")).toBe("La date prévue : aujourd'hui ou plus tard, dans l'année qui vient.");
    expect(messageArrivage("lignes", "x")).toBe("Indiquez au moins une version et la quantité attendue.");
    expect(messageArrivage("quantite", "x")).toBe("Une quantité est illisible : un nombre entier de pièces, de 1 à 100 000.");
    expect(messageArrivage("variante", "x")).toContain("retirée de la vente");
    expect(messageArrivage("double", "x")).toBe("Une version apparaît deux fois.");
    expect(messageArrivage("introuvable", "x")).toBe("Cet arrivage n'existe pas (ou plus) dans la boutique.");
    expect(messageArrivage("etat", "x")).toBe("Cet arrivage est déjà reçu ou annulé.");
  });

  test("la note trop longue se dit pareil, qu'elle vienne de « note » ou de « commentaire »", () => {
    expect(messageArrivage("note", "x")).toBe("La note est trop longue (300 caractères).");
    expect(messageArrivage("commentaire", "x")).toBe(messageArrivage("note", "y"));
  });

  test("un indice inconnu rend le message brut ; sans message, une phrase par défaut", () => {
    expect(messageArrivage("autre", "Brut")).toBe("Brut");
    expect(messageArrivage(undefined, "Brut")).toBe("Brut");
    expect(messageArrivage(undefined, "")).toBe("L'arrivage n'a pas pu être enregistré.");
    expect(messageArrivage("autre", "")).toBe("L'arrivage n'a pas pu être enregistré.");
  });
});
