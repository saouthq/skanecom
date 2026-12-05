import { describe, expect, test } from "bun:test";
import { PEUT_PREVENIR, messageReassort, messageRetour, telephoneLisible } from "@/lib/gestion/reassort";

/* Le réassort : les demandes « Prévenez-moi de son retour » — le numéro
   lisible, le message à envoyer, qui prévient, et les refus de la base. */

describe("qui prévient les clients", () => {
  test("ceux qui leur parlent : propriétaire, administrateur, confirmation", () => {
    expect(PEUT_PREVENIR).toEqual(["proprietaire", "admin", "confirmateur"]);
  });
});

describe("telephoneLisible — « +21620300001 » → « 20 300 001 »", () => {
  test("le format enregistré perd son indicatif et se groupe 2-3-3", () => {
    expect(telephoneLisible("+21620300001")).toBe("20 300 001");
  });

  test("huit chiffres seuls, ou déjà espacés", () => {
    expect(telephoneLisible("55666777")).toBe("55 666 777");
    expect(telephoneLisible("+216 98 123 456")).toBe("98 123 456");
    expect(telephoneLisible("216-71-234-567")).toBe("71 234 567");
  });

  test("un numéro de huit chiffres qui commence par 216 reste entier", () => {
    expect(telephoneLisible("21612345")).toBe("21 612 345");
  });

  test("un numéro étranger ou incomplet est laissé tel quel", () => {
    expect(telephoneLisible("+33612345678")).toBe("+33612345678");
    expect(telephoneLisible("2030001")).toBe("2030001");
    expect(telephoneLisible("")).toBe("");
  });
});

describe("messageRetour — la bonne nouvelle au client", () => {
  test("la pièce avec sa déclinaison, la boutique et le lien de la fiche", () => {
    expect(messageRetour({ produit: "Valise cabine", libelle: "Noir · 55 cm" }, "Maymar", "https://maymar.tn/produits/valise-cabine"))
      .toBe("Bonjour, bonne nouvelle : Valise cabine (Noir · 55 cm) est de retour chez Maymar. À retrouver ici : https://maymar.tn/produits/valise-cabine");
  });

  test("sans déclinaison, le produit seul", () => {
    expect(messageRetour({ produit: "Sac de voyage", libelle: null }, "Maymar", null))
      .toBe("Bonjour, bonne nouvelle : Sac de voyage est de retour chez Maymar.");
  });

  test("sans lien, pas de « À retrouver ici »", () => {
    expect(messageRetour({ produit: "Sac", libelle: "Bleu" }, "Dar Alia", null)).not.toContain("À retrouver ici");
  });
});

describe("messageReassort — les refus de la base", () => {
  test("un rôle insuffisant, des demandes déjà traitées", () => {
    expect(messageReassort("role", "x")).toContain("prévenir les clients revient à la direction et à la confirmation");
    expect(messageReassort("etat", "x")).toBe("Ces demandes ont déjà été traitées par un collègue.");
  });

  test("un autre refus garde le message de la base", () => {
    expect(messageReassort("variante", "Déclinaison inconnue")).toBe("Déclinaison inconnue");
    expect(messageReassort(undefined, "Erreur")).toBe("Erreur");
  });
});
