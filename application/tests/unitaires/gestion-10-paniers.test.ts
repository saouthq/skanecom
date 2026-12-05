import { describe, expect, test } from "bun:test";
import { PEUT_RELANCER, messagePaniers, messageRelance, type LignePanier } from "@/lib/gestion/paniers";

/* Les paniers abandonnés : le message de relance (ce qu'il y avait, où le
   retrouver, une porte ouverte), qui relance, et les refus de la base. */

const NBSP = " ";
const ligne = (produit: string, libelle: string | null = null, quantite = 1): LignePanier => ({
  variante_id: produit, produit, slug: produit.toLowerCase(), libelle, quantite, prix_millimes: 1000, en_vente: true, image: null,
});

describe("qui relance", () => {
  test("ceux qui parlent aux clients : propriétaire, administrateur, confirmation", () => {
    expect(PEUT_RELANCER).toEqual(["proprietaire", "admin", "confirmateur"]);
  });
});

describe("messageRelance — le message envoyé au client", () => {
  test("le prénom, la boutique, l'article, le sous-total en dinars, le lien et la porte ouverte", () => {
    expect(messageRelance({ nom: "Amel Ben Salah", lignes: [ligne("Valise cabine", "Noir · 55 cm")], sous_total_millimes: 189000 }, "Maymar", "https://maymar.tn/panier"))
      .toBe(
        "Bonjour Amel, vous aviez laissé un panier chez Maymar : Valise cabine (Noir · 55 cm) (189,000 TND). " +
        "Il vous attend ici : https://maymar.tn/panier " +
        "Une question sur un article ou sur la livraison ? Répondez simplement à ce message.",
      );
  });

  test("le prénom prend une majuscule : « amel ben salah » → Amel", () => {
    expect(messageRelance({ nom: "amel ben salah", lignes: [ligne("Sac")], sous_total_millimes: 1000 }, "Maymar", null)).toMatch(/^Bonjour Amel, /);
  });

  test("les espaces autour du nom ne comptent pas", () => {
    expect(messageRelance({ nom: "   Youssef   Trabelsi ", lignes: [ligne("Sac")], sous_total_millimes: 1000 }, "Maymar", null)).toMatch(/^Bonjour Youssef, /);
  });

  test("un prénom accentué garde son accent : « éya » → Éya", () => {
    expect(messageRelance({ nom: "éya", lignes: [ligne("Sac")], sous_total_millimes: 1000 }, "Maymar", null)).toMatch(/^Bonjour Éya, /);
  });

  test("sans nom (ou un nom vide), « Bonjour, » tout court", () => {
    for (const nom of [null, "", "   "]) {
      expect(messageRelance({ nom, lignes: [ligne("Sac")], sous_total_millimes: 1000 }, "Maymar", null)).toMatch(/^Bonjour, vous aviez laissé/);
    }
  });

  test("sans lien, pas de phrase « Il vous attend ici »", () => {
    const m = messageRelance({ nom: "Amel", lignes: [ligne("Sac")], sous_total_millimes: 1000 }, "Maymar", null);
    expect(m).not.toContain("Il vous attend ici");
    expect(m).toBe("Bonjour Amel, vous aviez laissé un panier chez Maymar : Sac (1,000 TND). Une question sur un article ou sur la livraison ? Répondez simplement à ce message.");
  });

  test("une quantité supérieure à un se lit « × 2 » ; une seule pièce, rien", () => {
    const m = messageRelance({ nom: null, lignes: [ligne("Sac", null, 2)], sous_total_millimes: 1000 }, "Maymar", null);
    expect(m).toContain(": Sac × 2 (");
  });

  test("deux articles : « A et B »", () => {
    const m = messageRelance({ nom: null, lignes: [ligne("Sac"), ligne("Ceinture", "Marron", 3)], sous_total_millimes: 1000 }, "Maymar", null);
    expect(m).toContain(": Sac et Ceinture (Marron) × 3 (");
  });

  test("trois articles : les deux premiers « et 1 autre » (singulier)", () => {
    const m = messageRelance({ nom: null, lignes: [ligne("A"), ligne("B"), ligne("C")], sous_total_millimes: 1000 }, "Maymar", null);
    expect(m).toContain(": A, B et 1 autre (");
  });

  test("cinq articles : les deux premiers « et 3 autres » (pluriel)", () => {
    const m = messageRelance({ nom: null, lignes: ["A", "B", "C", "D", "E"].map((p) => ligne(p)), sous_total_millimes: 1000 }, "Maymar", null);
    expect(m).toContain(": A, B et 3 autres (");
  });

  test("le sous-total groupe ses milliers d'une espace insécable", () => {
    const m = messageRelance({ nom: null, lignes: [ligne("Valise")], sous_total_millimes: 1_249_500 }, "Maymar", null);
    expect(m).toContain(`(1${NBSP}249,500 TND)`);
  });
});

describe("messagePaniers — les refus de la base", () => {
  test("un rôle insuffisant, un panier déjà traité, un panier disparu", () => {
    expect(messagePaniers("role", "x")).toContain("relancer les clients revient à la direction et à la confirmation");
    expect(messagePaniers("etat", "x")).toBe("Ce panier a déjà été traité par un collègue.");
    expect(messagePaniers("introuvable", "x")).toBe("Ce panier n'existe plus : le client l'a peut-être vidé.");
  });

  test("un autre refus garde le message de la base", () => {
    expect(messagePaniers("module", "Module coupé")).toBe("Module coupé");
    expect(messagePaniers(undefined, "Erreur")).toBe("Erreur");
  });
});
