import { describe, expect, test } from "bun:test";
import { champJusqu, direPrets, resumeEcarts, type DonneesDroits, type DroitBoutique } from "@/lib/console/droits";

/* La formule personnalisée d'une boutique : combien de droits ajoutés ou
   retirés par rapport à sa formule (l'écart propre à la boutique). */

const droit = (code: string, exception: boolean | null, dans_formule = true): DroitBoutique => ({
  code, genre: "reglage", groupe: "vendre", libelle: code, description: null, disponible: true,
  dans_formule, exception, effectif: exception ?? dans_formule,
});
const donnees = (droits: DroitBoutique[]): DonneesDroits => ({ formule: { code: "pro", nom: "Pro", prix: 49_000 }, prix_boutique: null, droits });

describe("resumeEcarts — les écarts d'une boutique à sa formule", () => {
  test("aucun droit : aucun écart", () => {
    expect(resumeEcarts(donnees([]))).toEqual({ ajoutes: 0, retires: 0 });
  });

  test("true compte un ajout, false un retrait, null aucun écart", () => {
    const d = donnees([droit("a", true, false), droit("b", false), droit("c", null), droit("d", true, false), droit("e", null, false)]);
    expect(resumeEcarts(d)).toEqual({ ajoutes: 2, retires: 1 });
  });

  test("une boutique sans formule (tout ouvert) et sans écart ne compte rien", () => {
    const d: DonneesDroits = { formule: null, prix_boutique: 30_000, droits: [droit("a", null), droit("b", null)] };
    expect(resumeEcarts(d)).toEqual({ ajoutes: 0, retires: 0 });
  });

  test("seul un vrai booléen compte : une valeur absente n'est pas un retrait", () => {
    const sans = { ...droit("x", null), exception: undefined as unknown as null };
    expect(resumeEcarts(donnees([sans]))).toEqual({ ajoutes: 0, retires: 0 });
  });
});

describe("les droits prêtés", () => {
  test("chacun avec son dernier jour ; le champ porte le code du droit", () => {
    const jour = (j: string) => j.split("-").reverse().join("/");
    expect(direPrets([{ libelle: "Codes promo", jusqu_au: "2027-01-31" }, { libelle: "Devis", jusqu_au: "2027-02-15" }], jour)).toBe("Codes promo jusqu'au 31/01/2027, Devis jusqu'au 15/02/2027");
    expect(champJusqu("promo")).toBe("jusqu:promo");
  });
});
