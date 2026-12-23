import { describe, expect, test } from "bun:test";
import { TRESORERIE, joursDepuis, messageEncaissement, nomTransporteur } from "@/lib/gestion/encaissements";

/* L'argent des livreurs : le nom d'un transporteur, l'ancienneté d'un colis
   à recevoir, qui tient la trésorerie, et les mots des refus. */

describe("nomTransporteur", () => {
  test("le nom saisi est rendu tel quel", () => {
    expect(nomTransporteur("Aramex")).toBe("Aramex");
    expect(nomTransporteur("First Delivery Tunisie")).toBe("First Delivery Tunisie");
  });

  test("sans transporteur saisi : « Transporteur non précisé »", () => {
    expect(nomTransporteur(null)).toBe("Transporteur non précisé");
  });
});

describe("joursDepuis : les jours écoulés, jamais négatifs", () => {
  const maintenant = Date.parse("2026-12-05T12:00:00Z");

  test("sans date : 0", () => {
    expect(joursDepuis(null, maintenant)).toBe(0);
    expect(joursDepuis("", maintenant)).toBe(0);
  });

  test("par tranches de 24 heures entières", () => {
    expect(joursDepuis("2026-12-05T08:00:00Z", maintenant)).toBe(0);
    expect(joursDepuis("2026-12-04T12:00:00Z", maintenant)).toBe(1);
    expect(joursDepuis("2026-12-04T12:00:01Z", maintenant)).toBe(0);
    expect(joursDepuis("2026-11-21T12:00:00Z", maintenant)).toBe(14);
  });

  test("une date à venir donne 0, pas un nombre négatif", () => {
    expect(joursDepuis("2026-12-10T00:00:00Z", maintenant)).toBe(0);
  });

  test("le décalage horaire écrit dans la date est respecté", () => {
    expect(joursDepuis("2026-12-04T13:00:00+01:00", maintenant)).toBe(1);
  });

  test("très ancien : un an fait 365 jours", () => {
    expect(joursDepuis("2025-12-05T12:00:00Z", maintenant)).toBe(365);
  });

  test("sans « maintenant », la date du jour sert", () => {
    expect(joursDepuis(new Date(Date.now() - 3 * 86_400_000 - 1000).toISOString())).toBe(3);
  });
});

describe("qui tient la trésorerie", () => {
  test("le propriétaire, l'administrateur et la comptabilité enregistrent et annulent un versement", () => {
    expect(TRESORERIE).toEqual(["proprietaire", "admin", "comptable"]);
  });
});

describe("messageEncaissement : les mots des refus", () => {
  test("chaque indice connu a sa phrase", () => {
    expect(messageEncaissement("role", "x")).toBe("Seuls le propriétaire et l'administrateur enregistrent l'argent reçu.");
    expect(messageEncaissement("commandes", "x")).toBe("Cochez les colis que couvre ce versement.");
    expect(messageEncaissement("montant", "x")).toBe("Le montant reçu est illisible.");
    expect(messageEncaissement("date", "x")).toBe("La date du versement ne peut être ni dans le futur, ni il y a plus d'un an.");
    expect(messageEncaissement("deja", "x")).toContain("déjà été rapproché");
    expect(messageEncaissement("transporteur", "x")).toBe("Un de ces colis est passé par un autre livreur.");
    expect(messageEncaissement("commande", "x")).toBe("Un de ces colis n'est plus à recevoir : la liste est à jour.");
    expect(messageEncaissement("versement", "x")).toBe("Ce versement a déjà été annulé.");
    expect(messageEncaissement("texte", "x")).toBe("La référence (80 caractères) ou la note (500) est trop longue.");
  });

  test("un indice inconnu rend le message brut ; sans message, « L'enregistrement a échoué. »", () => {
    expect(messageEncaissement("autre", "Brut")).toBe("Brut");
    expect(messageEncaissement(undefined, "Brut")).toBe("Brut");
    expect(messageEncaissement(undefined, "")).toBe("L'enregistrement a échoué.");
  });
});
