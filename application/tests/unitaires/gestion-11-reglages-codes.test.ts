import { describe, expect, test } from "bun:test";
import { SECTIONS, lignesJournal, valeursDe, type EtatReglages } from "@/lib/gestion/reglages";
import { fr } from "@/lib/i18n/fr";

/* Les codes de connexion par e-mail, limités par visiteur (…_codes_par_visiteur) :
   le réglage compte.max_codes_par_visiteur de la section Commandes, lu dans le
   formulaire et raconté dans le journal ; et la phrase que lit le client au-delà. */

const formulaire = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.append(k, v);
  return f;
};
type Entree = EtatReglages["journal"][number];
const ligne = (avant: unknown, apres: unknown) =>
  lignesJournal(
    { le: "2026-12-07T10:00:00Z", action: "reglages.modifier", cible: null, avant: { "compte.max_codes_par_visiteur": avant }, apres: { "compte.max_codes_par_visiteur": apres }, auteur: "Amira" } as Entree,
    new Map(), new Map(),
  );

describe("les codes par e-mail depuis une même connexion, à l'écran des réglages", () => {
  test("dans la section Commandes, en nombre entier, à côté des autres garde-fous", () => {
    const cles = SECTIONS.commandes.map((r) => r.cle);
    expect(SECTIONS.commandes).toContainEqual({ cle: "compte.max_codes_par_visiteur", genre: "entier" });
    expect(cles.indexOf("compte.max_codes_par_visiteur")).toBe(cles.indexOf("commande.max_par_visiteur") + 1);
  });

  test("lu dans le formulaire ; vide vaut 0 (sans limite) ; négatif, refusé", () => {
    expect(valeursDe("commandes", formulaire({ "compte.max_codes_par_visiteur": "10" }), () => true)).toEqual({ "compte.max_codes_par_visiteur": 10 });
    expect(valeursDe("commandes", formulaire({ "compte.max_codes_par_visiteur": "" }), () => true)).toEqual({ "compte.max_codes_par_visiteur": 0 });
    expect(valeursDe("commandes", formulaire({ "compte.max_codes_par_visiteur": "-3" }), () => true)).toBe("Nombre illisible.");
  });

  test("le journal le nomme, et dit ce que veut dire 0", () => {
    expect(ligne(10, 3)).toEqual(["Codes par e-mail par heure depuis une même connexion : 10 → 3"]);
    expect(ligne(3, 0)).toEqual(["Codes par e-mail par heure depuis une même connexion : 3 → sans limite"]);
  });

  test("au-delà, le client lit pourquoi, et quoi faire", () => {
    expect(fr.connexion.tropDeCodes).toBe("Trop de codes demandés depuis cette connexion : réessayez dans une heure, ou appelez la boutique.");
  });
});
