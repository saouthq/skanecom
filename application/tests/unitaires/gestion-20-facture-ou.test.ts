import { describe, expect, test } from "bun:test";
import { ouFaireLaFacture, type EtatFactureSimple } from "../../src/lib/gestion/facture-ou";

/* « Il me faut une facture » : où elle se fait (bêta, Slim S026). Dans toutes les formules, depuis la commande. */
const base = { slug: "dar-ayadi", numero: "DAR-2027-00015" };
const FICHE = "/gestion/dar-ayadi/commandes/DAR-2027-00015";
const rien = { actif: false, connecte: false, envois: [] };
const ou = (simple: EtatFactureSimple, sf: Parameters<typeof ouFaireLaFacture>[0]["sf"] = rien) => ouFaireLaFacture({ ...base, sf, simple });

describe("où se fait la facture", () => {
  test("pas encore faite : depuis la commande, tout de suite, sans parler de formule", () => {
    const r = ou({ en_cours: null, empechee: null });
    expect(r).toEqual({ phrase: "Elle se fait depuis la commande.", lien: { texte: "Faire la facture", href: `${FICHE}#facture` } });
    // L'identité ou les taux manquent : c'est la carte qui le dit, avec le chemin.
    for (const empechee of ["vendeur", "tva"]) expect(ou({ en_cours: null, empechee })).toEqual(r);
  });
  test("faite ici : son numéro, et la page qui l'imprime", () => {
    expect(ou({ en_cours: "FA-2027-0012", empechee: null })).toEqual({ phrase: "La facture FA-2027-0012 est faite.", lien: { texte: "L'ouvrir", href: `${FICHE}/facture/FA-2027-0012` } });
  });
  test("faite dans SkanFact : son numéro là-bas, et la commande qui la montre", () => {
    const sf = { actif: true, connecte: true, envois: [{ genre: "facture", etat: "fait", reponse: { facture: { numero: "F-2027-012" } } }] };
    expect(ou({ en_cours: null, empechee: "skanfact_faite" }, sf)).toEqual({ phrase: "La facture F-2027-012 est dans SkanFact.", lien: { texte: "Voir la commande", href: FICHE } });
    expect(ou({ en_cours: null, empechee: "skanfact_faite" }).phrase).toBe("Sa facture est dans SkanFact.");
    expect(ou({ en_cours: null, empechee: "skanfact" }, { ...sf, envois: [] }).phrase).toBe("La facture se fait depuis la commande, avec SkanFact.");
  });
  test("pas facturable : pourquoi", () => {
    expect(ou({ en_cours: null, empechee: "statut" }).phrase).toContain("une fois confirmée");
    expect(ou({ en_cours: null, empechee: "echange" }).phrase).toContain("celle de la première commande reste bonne");
    for (const empechee of ["rien", "rembourse"]) expect(ou({ en_cours: null, empechee })).toMatchObject({ lien: null, phrase: expect.stringContaining("rien à facturer") });
  });
  test("état illisible : le chemin de la commande, quand même", () => {
    expect(ou(null, null).lien?.href).toBe(`${FICHE}#facture`);
  });
});
