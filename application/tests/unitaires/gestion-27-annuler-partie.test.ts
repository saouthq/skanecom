import { describe, expect, test } from "bun:test";
import { annuleeFaite, causesPour, ceQuIlLira, colisAnnules } from "@/lib/gestion/annuler-partie";
import { fr } from "@/lib/i18n/fr";

/* Annuler une commande déjà partie (alpha, Nadia N108) : ce n'est pas un refus, et ce que le client lira se
   montre avant le geste, avec les mots de sa page. */

const RIEN = { payee: false, regle: null };
const compte = fr.compte.etatAnnulee;

describe("causesPour — ce qu'on peut cocher", () => {
  test("partie : quatre raisons ; prête au magasin : rien ne s'est perdu en route", () => {
    expect(causesPour(false).map((c) => c.cle)).toEqual(["jamais_arrivee", "perdue", "client", "autre"]);
    expect(causesPour(true).map((c) => c.cle)).toEqual(["client", "autre"]);
  });
});

describe("ceQuIlLira — la phrase, avant d'appuyer", () => {
  test("rien tant que la raison n'est pas dite", () => {
    expect(ceQuIlLira("", "", RIEN)).toBeNull();
    expect(ceQuIlLira("autre", "  ", RIEN)).toBeNull();
  });
  test("il n'a rien payé : rien à payer, et jamais « revenu à la boutique »", () => {
    expect(ceQuIlLira("jamais_arrivee", "", RIEN)).toBe("Annulée par la boutique : elle ne vous sera pas livrée, et vous n'avez rien à payer. Motif : Le colis n'est jamais arrivé.");
    expect(ceQuIlLira("autre", "Zone non desservie. ", RIEN)).toBe("Annulée par la boutique : elle ne vous sera pas livrée, et vous n'avez rien à payer. Motif : Zone non desservie.");
    expect(ceQuIlLira("client", "", RIEN)).toBe("Annulée à votre demande : rien ne vous sera livré ni demandé.");
  });
  test("une avance réglée, ou payée en ligne : l'argent lui revient, on ne dit pas « rien à payer »", () => {
    const avance = ceQuIlLira("perdue", "", { payee: false, regle: "20,000 TND" })!;
    expect(avance).toBe("Annulée par la boutique : elle ne vous sera pas livrée. Vous aviez déjà réglé 20,000 TND : la boutique vous rend cet argent. Motif : Le colis s'est perdu ou abîmé en route.");
    expect(ceQuIlLira("client", "", { payee: true, regle: null })).toBe("Annulée à votre demande : elle ne vous sera pas livrée. Vous l'aviez payée en ligne : la boutique vous rembourse.");
  });
  test("ce sont les mots de sa page de commande, à la date près", () => {
    expect(compte.boutique(null, "Le colis n'est jamais arrivé")).toBe(ceQuIlLira("jamais_arrivee", "", RIEN)!);
    expect(compte.demande(null)).toBe("Annulée, à votre demande : rien ne vous sera livré ni demandé.");
    expect(compte.regle(null, "20,000 TND", "Le colis s'est perdu ou abîmé en route", false)).toBe(ceQuIlLira("perdue", "", { payee: false, regle: "20,000 TND" })!);
    expect(compte.regle("8 février", "20,000 TND", null, true)).toBe("Annulée le 8 février, à votre demande : elle ne vous sera pas livrée. Vous aviez déjà réglé 20,000 TND : la boutique vous rend cet argent.");
    expect(compte.payee(null, null, "demande")).toContain("à votre demande");
    expect(compte.payee(null, null, "appel")).toContain("comme convenu au téléphone");
    expect(compte.payee(null, null, null)).toStartWith("Annulée par la boutique");
  });
});

describe("après le geste, et dans les chiffres", () => {
  test("le message suit le sort du colis", () => {
    expect([annuleeFaite("revient"), annuleeFaite("perdu"), annuleeFaite("revenu"), annuleeFaite(null)]).toEqual(["annuler-revient", "annuler-perdu", "annuler", "annuler"]);
  });
  test("comptés à part des refus, les perdus dits", () => {
    expect(colisAnnules(1)).toBe("1 colis annulé en route");
    expect(colisAnnules(1, 1)).toBe("1 colis annulé en route, perdu");
    expect(colisAnnules(3)).toBe("3 colis annulés en route");
    expect(colisAnnules(3, 1)).toBe("3 colis annulés en route, dont 1 perdu");
    expect(colisAnnules(3, 2)).toBe("3 colis annulés en route, dont 2 perdus");
    expect(colisAnnules(2, 2)).toBe("2 colis annulés en route, perdus");
  });
});
