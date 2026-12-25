import { describe, expect, test } from "bun:test";
import { fr } from "@/lib/i18n/fr";

/* Les phrases que les constats des testeurs (23/12) ont fait écrire : un seul article, plusieurs, un nombre. */

describe("le stock et les quantités", () => {
  test("ce qui reste, et le geste", () => {
    expect(fr.quantite.entier(2)).toBe("En pièces entières : 2.");
    expect([fr.quantite.minimum(1), fr.quantite.minimum(10)]).toEqual(["Une pièce au moins.", "Se commande par 10 au moins."]);
    expect([fr.quantite.maximum(7), fr.quantite.maximum(999)]).toEqual(["Il n'en reste que\u00a07.", "Au plus 999 pièces par article."]);
    expect(fr.panier.ramenerDe("Valise", 8)).toBe("Ramener à 8 : Valise");
    expect(fr.panier.aAjuster(1)).toStartWith("Un article dépasse");
    expect(fr.panier.aAjuster(2)).toStartWith("Des articles dépassent");
    expect(fr.commande.ramener(8)).toBe("Ramener à 8");
    expect(fr.commande.manqueReste("Valise", 8)).toBe("Valise : il n'en reste que\u00a08.");
    expect(fr.commande.manqueRien("Valise")).toBe("Valise : plus disponible.");
    expect(fr.commande.manquePasAutant("Valise")).toContain("baissez la quantité");
  });
});

describe("corriger sa commande", () => {
  test("les frais, le total, la proposition", () => {
    expect(fr.corriger.nouveauxFrais("8,000 TND", "offerte")).toBe("Livraison à cette adresse : 8,000 TND (avant : offerte).");
    expect(fr.corriger.nouveauTotal("197,000 TND")).toBe("Vous paierez 197,000 TND.");
    expect(fr.corriger.proposition("MAY-1")).toContain("MAY-1");
    expect(fr.corriger.propositionNom("MAY-1")).toContain("l'ancien nom");
    expect(fr.corriger.appliquee("MAY-1")).toBe("La commande MAY-1 est corrigée aussi.");
  });
});

describe("garder une trace de sa commande", () => {
  test("où part la confirmation, et le message WhatsApp déjà écrit", () => {
    expect(fr.garder.parEmail("amira@exemple.tn")).toBe("La confirmation part à amira@exemple.tn.");
    expect(fr.garder.parEmail(null)).toBe("La confirmation part à votre adresse e-mail.");
    expect(fr.garder.parEmailEnsuite("amira@exemple.tn")).toBe("Les nouvelles de cette commande vont à amira@exemple.tn.");
    expect(fr.garder.parEmailEnsuite(null)).toBe("Les nouvelles de cette commande vont à votre adresse e-mail.");
    expect(fr.garder.messageWhatsapp("MAY-1", "196,000 TND")).toContain("la commande MAY-1 (196,000 TND)");
  });
});

test("au tarif pro, le panier passe sous le seuil de la livraison offerte (N034)", () => {
  expect(fr.pro.seuilPro("500,000 TND", "17,500 TND")).toContain("il vous manque 17,500 TND");
});

describe("la recherche, quand rien ne répond", () => {
  test("des conseils, ou les noms les plus proches", () => {
    expect(fr.recherche.resultatsConseils(1, "x")).toContain("un de nos conseils y répond");
    expect(fr.recherche.resultatsConseils(2, "x")).toContain("2 de nos conseils y répondent");
    expect(fr.recherche.resultatsProches(1, "x")).toContain("La pièce au nom le plus proche");
    expect(fr.recherche.resultatsProches(2, "x")).toContain("Les 2 pièces");
  });
});

test("la fiche dit la rétractation comme les conditions de vente (N008)", () => {
  expect(fr.produit.retractationTexte(10)).toContain("10 jours ouvrables pour changer d'avis et être remboursé");
});

test("au lecteur d'écran, une carte dit la note une fois et la couleur de quelle pièce (N030)", () => {
  expect(fr.avis.noteDite("4,6", 12)).toBe("Noté 4,6 sur 5, 12 avis");
  expect(fr.catalogue.voirEnCouleur("Noir", "Valise cabine")).toBe("Noir — Valise cabine");
});

test("la remise d'une carte : « Jusqu'à » quand elle ne baisse pas le prix affiché (N023)", () => {
  expect(fr.catalogue.remise(9, true)).toBe("−9 %");
  expect(fr.catalogue.remise(9, false)).toBe("Jusqu'à −9 %");
});

test("le total d'un devis nomme chaque taux de TVA", () => {
  expect(fr.devis.tva("19 %")).toBe("TVA 19 %");
});

test("un droit de changer d'avis : ce qu'on a payé, qui paie le retour", () => {
  expect(fr.compte.retractationPrix("95,000 TND", false, 1)).toBe("Vous l'avez payé 95,000 TND. La boutique vous rembourse dans les dix jours ouvrables qui suivent le retour ; les frais de retour sont à votre charge.");
  expect(fr.compte.retractationPrix("95,000 TND", true, 2)).toContain("Vous les avez payés 95,000 TND.");
  expect(fr.compte.retractationPrix(null, true)).toStartWith("La boutique vous rembourse");
  expect(fr.compte.retractationPrix(null, true)).toEndWith("sont pour elle.");
});

test("sans e-mail, personne ne le préviendra : c'est dit (bêta, Hajer H035)", () => {
  expect(fr.garder.sansEmail(true)).toContain("est prête");
  expect(fr.garder.sansEmail(false)).toContain("votre colis");
});

test("un article sans photo : la demander, sa référence au bout", () => {
  expect(fr.photoAbsente.message("Le Comptoir", "Disjoncteur 20 A", "GNT-9")).toBe("Bonjour Le Comptoir, pouvez-vous m'envoyer une photo de cette pièce : Disjoncteur 20 A (réf. GNT-9) ? Merci.");
  expect(fr.photoAbsente.message("Le Comptoir", "Disjoncteur 20 A", null)).toEndWith("Disjoncteur 20 A ? Merci.");
});
