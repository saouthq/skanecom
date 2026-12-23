import { describe, expect, test } from "bun:test";
import { avecRegard, cheminDeVitrine, voirSurVitrine } from "@/lib/gestion/regard";

/* « Voir sur la vitrine » : le lien du backoffice, et la page ouverte au membre par son regard. */

describe("voir sur la vitrine", () => {
  test("le lien passe par le backoffice, qui sait si la boutique est ouverte", () => {
    expect(voirSurVitrine("chez-nadia", "/produit/robe")).toBe("/gestion/chez-nadia/voir?chemin=%2Fproduit%2Frobe");
  });

  test("seulement une page de la vitrine : jamais une autre adresse", () => {
    expect(cheminDeVitrine("/produit/robe?declinaison=1")).toBe("/produit/robe?declinaison=1");
    for (const ailleurs of ["//ailleurs.tn", "/\\ailleurs.tn", "https://ailleurs.tn", "produit/robe", "/a b", "", null, undefined]) {
      expect(cheminDeVitrine(ailleurs)).toBe("/");
    }
  });

  test("le regard s'ajoute à l'adresse, avant l'ancre", () => {
    expect(avecRegard("/produit/robe", "j")).toBe("/produit/robe?apercu=j.0");
    expect(avecRegard("/categorie/robes?tri=prix#p-2", "j")).toBe("/categorie/robes?tri=prix&apercu=j.0#p-2");
  });
});
