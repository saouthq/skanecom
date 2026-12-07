import { describe, expect, test } from "bun:test";
import { SECTIONS, lignesJournal, valeursDe, type EtatReglages } from "@/lib/gestion/reglages";

/* Les commandes jamais confirmées rendent leur stock (…_expiration_commandes) :
   le réglage commande.expiration_heures de la section Commandes, lu dans le
   formulaire et raconté dans le journal. 0 (le défaut) = jamais. */

const formulaire = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.append(k, v);
  return f;
};
type Entree = EtatReglages["journal"][number];
const ligne = (avant: unknown, apres: unknown) =>
  lignesJournal(
    { le: "2026-12-07T10:00:00Z", action: "reglages.modifier", cible: null, avant: { "commande.expiration_heures": avant }, apres: { "commande.expiration_heures": apres }, auteur: "Amira" } as Entree,
    new Map(), new Map(),
  );

describe("l'annulation des commandes non confirmées, à l'écran des réglages", () => {
  test("dans la section Commandes, en nombre entier", () => {
    expect(SECTIONS.commandes).toContainEqual({ cle: "commande.expiration_heures", genre: "entier" });
  });

  test("lue dans le formulaire ; vide vaut 0 (jamais) ; négative, refusée", () => {
    expect(valeursDe("commandes", formulaire({ "commande.expiration_heures": "48" }), () => true)).toEqual({ "commande.expiration_heures": 48 });
    expect(valeursDe("commandes", formulaire({ "commande.expiration_heures": "" }), () => true)).toEqual({ "commande.expiration_heures": 0 });
    expect(valeursDe("commandes", formulaire({ "commande.expiration_heures": "-1" }), () => true)).toBe("Nombre illisible.");
  });

  test("le journal la nomme, et dit ce que veut dire 0", () => {
    expect(ligne(0, 48)).toEqual(["Annulation des commandes non confirmées : jamais → après 48 heures"]);
    expect(ligne(48, 1)).toEqual(["Annulation des commandes non confirmées : après 48 heures → après 1 heure"]);
    expect(ligne(72, 0)).toEqual(["Annulation des commandes non confirmées : après 72 heures → jamais"]);
  });
});
