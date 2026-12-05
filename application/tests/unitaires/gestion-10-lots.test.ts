import { describe, expect, test } from "bun:test";
import { messageLots, pourcentage, valeurDu, type ProduitDuLot } from "@/lib/gestion/lots";

/* Les packs (« lots » en base) : deux à quatre produits vendus ensemble à
   un prix ; ce qu'ils valent achetés un à un, et la remise en pourcentage. */

const produit = (prix: number | null, publie = true, id = String(prix)): ProduitDuLot => ({
  id, slug: `p-${id}`, nom: `Produit ${id}`, publie, prix_min_millimes: prix, image: null,
});

describe("valeurDu — ce que valent les produits du pack achetés un à un", () => {
  test("la somme des prix les plus bas, en millimes : 189,000 + 59,500 = 248,500", () => {
    expect(valeurDu({ produits: [produit(189000), produit(59500)] })).toBe(248500);
  });

  test("quatre produits : la somme des quatre", () => {
    expect(valeurDu({ produits: [produit(1000), produit(2000), produit(3000), produit(4005)] })).toBe(10005);
  });

  test("un produit qui n'est plus en vitrine : pas de valeur (null), le pack ne s'applique plus", () => {
    expect(valeurDu({ produits: [produit(189000), produit(59500, false)] })).toBeNull();
  });

  test("un produit sans prix (plus aucune déclinaison en vente) : pas de valeur", () => {
    expect(valeurDu({ produits: [produit(189000), produit(null)] })).toBeNull();
  });

  test("un produit offert (0 millime) compte pour zéro, sans rendre le pack invalide", () => {
    expect(valeurDu({ produits: [produit(0), produit(25000)] })).toBe(25000);
  });

  test("un pack sans produit vaut zéro", () => {
    expect(valeurDu({ produits: [] })).toBe(0);
  });
});

describe("pourcentage — « −12 % » : ce que le pack retire", () => {
  test("248,500 TND de valeur, pack à 219,000 TND : −12 %", () => {
    expect(pourcentage(248500, 219000)).toBe("−12 %");
  });

  test("l'arrondi est au pour cent le plus proche : 12,5 % → −13 %, 12,4 % → −12 %", () => {
    expect(pourcentage(200000, 175000)).toBe("−13 %");
    expect(pourcentage(1000, 876)).toBe("−12 %");
  });

  test("le signe est le moins typographique (U+2212), pas un trait d'union", () => {
    expect(pourcentage(100, 50).charCodeAt(0)).toBe(0x2212);
    expect(pourcentage(100, 50)).toBe("−50 %");
  });

  test("une remise de moitié, une remise presque totale", () => {
    expect(pourcentage(300000, 150000)).toBe("−50 %");
    expect(pourcentage(100000, 1000)).toBe("−99 %");
  });
});

describe("messageLots — les refus de la base pour un pack", () => {
  test("un rôle insuffisant : un pack est un prix, il revient à la direction", () => {
    expect(messageLots("role", "x")).toBe("Votre rôle dans l'équipe ne permet pas ce geste : un pack est un prix, il revient à la direction.");
  });

  test("le module des promotions fermé, un pack disparu, des produits invalides", () => {
    expect(messageLots("module", "x")).toBe("Les promotions ne sont pas ouvertes pour cette boutique : SkanEcom les ouvre sur demande.");
    expect(messageLots("introuvable", "x")).toBe("Ce pack n'existe plus dans cette boutique.");
    expect(messageLots("produits", "x")).toBe("Un pack réunit de 2 à 4 produits différents, chacun en vente dans la boutique.");
  });

  test("un autre refus garde le message de la base", () => {
    expect(messageLots("prix", "Le prix doit être positif")).toBe("Le prix doit être positif");
    expect(messageLots(undefined, "Erreur")).toBe("Erreur");
  });
});
