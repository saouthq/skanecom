import { describe, expect, test } from "bun:test";
import { decaleJour, ditEcheance, ditEcheancePassee } from "@/lib/gestion/livree-le";
import { TITRE_SUJET, dejaPrevenu, messageEcheance } from "@/lib/gestion/prevenir";
import { phraseEcheance } from "@/lib/suites";
import type { EcheanceChangee } from "@/lib/reglement";

// Une échéance qui se déplace se dit (…_echeance_deplacee ; alpha, clients N080 : « Livrée le » corrigé du 8 février au
// 19 janvier, et l'échéance passée du 10 mars au 18 février sans un mot).
const LE = "2027-03-01";
const J = { min: "2027-01-18", max: LE };
const E: EcheanceChangee = { avant: "2027-03-10", apres: "2027-02-18", raison: "livraison", le: "2027-03-01T09:00:00Z", livree_le: "2027-01-19" };

describe("avant de corriger le jour", () => {
  test("l'ancienne échéance, la nouvelle, et si elle est déjà passée", () => {
    expect(ditEcheance("2027-03-10", "2027-02-08", "2027-01-19", J, LE))
      .toBe("L'échéance du client passe du 10 mars au 18 février, déjà passée : sa commande sera en retard de règlement. Pensez à le prévenir : la fiche vous donnera le message.");
    expect(ditEcheance("2027-03-10", "2027-02-08", "2027-02-10", J, LE)).toBe("L'échéance du client passe du 10 mars au 12 mars. Pensez à le prévenir : la fiche vous donnera le message.");
    // Le jour même : elle n'est pas passée.
    expect(ditEcheance("2027-03-10", "2027-02-08", "2027-01-30", J, LE)).not.toContain("déjà passée");
  });

  test("rien à dire : pas d'échéance, le même jour, une date à moitié tapée ou hors des bornes", () => {
    expect(ditEcheance(null, "2027-02-08", "2027-01-19", J, LE)).toBeNull();
    expect(ditEcheance("2027-03-10", "2027-02-08", "2027-02-08", J, LE)).toBeNull();
    expect(ditEcheance("2027-03-10", "2027-02-08", "", J, LE)).toBeNull();
    expect(ditEcheance("2027-03-10", "2027-02-08", "2027-01-10", J, LE)).toBeNull();
  });

  test("notée livrée un jour ancien : elle peut l'être déjà", () => {
    expect(ditEcheancePassee(30, "2027-01-19", J, LE)).toBe("Le client règle 30 jours après la livraison : son échéance sera le 18 février, déjà passée.");
    expect(ditEcheancePassee(30, "2027-02-20", J, LE)).toBeNull();
    expect(ditEcheancePassee(null, "2027-01-19", J, LE)).toBeNull();
    expect(ditEcheancePassee(0, "2027-01-19", J, LE)).toBeNull();
  });

  test("un jour décalé passe les mois et les heures d'été", () => {
    expect(decaleJour("2027-01-31", 1)).toBe("2027-02-01");
    expect(decaleJour("2027-03-10", -20)).toBe("2027-02-18");
    expect(decaleJour("2026-12-31", 60)).toBe("2027-03-01");
  });
});

describe("prévenir le client", () => {
  const c = { prenom: "Abid", boutique: "Khelil Matériaux", numero: "KM-1042", resteMillimes: 1250000, aujourdhui: LE };
  test("le message : pourquoi, la nouvelle date au lieu de l'ancienne, et la question si elle est passée", () => {
    expect(messageEcheance({ ...c, echeance: E }).replace(/\u202f|\u00a0/g, " ")).toBe(
      "Bonjour Abid, ici Khelil Matériaux. Nous avons corrigé le jour de livraison de votre commande KM-1042 : vous l'avez reçue le 19 janvier 2027. L'échéance change donc : 1 250,000 TND à régler avant le 18 février 2027, au lieu du 10 mars 2027. Cette date est déjà passée : dites-nous quand vous pouvez régler.");
    const m = messageEcheance({ ...c, echeance: { ...E, raison: "reglement", apres: "2027-04-09" } });
    expect(m).toContain("Le règlement convenu pour votre commande KM-1042 a changé : ");
    expect(m).toEndWith("à régler avant le 9 avril 2027, au lieu du 10 mars 2027.");
  });

  test("la carte dit de quoi, et ce qui a été fait", () => {
    expect(TITRE_SUJET.echeance("Abid")).toBe("Prévenir Abid : la date où il doit régler a changé");
    expect(dejaPrevenu({ sujet: "echeance", depuis: E.le, courriel: null, message: null, note: { canal: "whatsapp", le: E.le, auteur: null }, reste: false }, () => null, new Date("2027-03-01T10:00:00Z")))
      .toStartWith("Échéance changée : client prévenu sur WhatsApp");
  });
});

describe("dans son compte", () => {
  test("la date qui a changé, et la raison", () => {
    expect(phraseEcheance(E, LE)).toBe("L'échéance a changé le 1er mars : à régler avant le 18 février 2027, au lieu du 10 mars 2027. La boutique a corrigé le jour où vous avez reçu la commande : le 19 janvier 2027. Cette date est déjà passée : voyez avec la boutique.");
    expect(phraseEcheance({ ...E, raison: "reglement", apres: "2027-04-09" }, LE)).toBe("L'échéance a changé le 1er mars : à régler avant le 9 avril 2027, au lieu du 10 mars 2027. La boutique a changé le règlement convenu.");
  });
});
