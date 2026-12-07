import { describe, expect, test } from "bun:test";
import { SECTIONS, lignesJournal, valeursDe, type EtatReglages } from "@/lib/gestion/reglages";

/* Les garde-fous contre les commandes de robots (audit du 07/12,
   …_audit_abus) : trois réglages de la section Commandes, lus dans le
   formulaire et racontés dans le journal. */

const formulaire = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.append(k, v);
  return f;
};
type Entree = EtatReglages["journal"][number];
const ligne = (cle: string, avant: unknown, apres: unknown) =>
  lignesJournal(
    { le: "2026-12-07T10:00:00Z", action: "reglages.modifier", cible: null, avant: { [cle]: avant }, apres: { [cle]: apres }, auteur: "Amira" } as Entree,
    new Map(), new Map(),
  );

describe("les plafonds et la limite par visiteur, à l'écran des réglages", () => {
  test("dans la section Commandes, en nombres entiers", () => {
    for (const cle of ["commande.max_par_visiteur", "commande.max_par_article", "commande.max_pieces"]) {
      expect(SECTIONS.commandes).toContainEqual({ cle, genre: "entier" });
    }
  });

  test("lus dans le formulaire ; vide vaut 0 (sans limite) ; négatif, refusé", () => {
    expect(valeursDe("commandes", formulaire({ "commande.max_par_visiteur": "20", "commande.max_par_article": "5", "commande.max_pieces": "" }), () => true))
      .toEqual({ "commande.max_par_visiteur": 20, "commande.max_par_article": 5, "commande.max_pieces": 0 });
    expect(valeursDe("commandes", formulaire({ "commande.max_pieces": "-1" }), () => true)).toBe("Nombre illisible.");
  });

  test("le journal les nomme, et dit ce que veut dire 0", () => {
    expect(ligne("commande.max_par_visiteur", 10, 0)).toEqual(["Commandes par heure depuis une même connexion : 10 → sans limite"]);
    expect(ligne("commande.max_par_article", 999, 5)).toEqual(["Pièces par article dans une commande : 999 → 5"]);
    expect(ligne("commande.max_par_article", 5, 0)).toEqual(["Pièces par article dans une commande : 5 → 999 (la limite technique)"]);
    expect(ligne("commande.max_pieces", 2000, 0)).toEqual(["Pièces par commande : 2000 → sans plafond"]);
  });
});
