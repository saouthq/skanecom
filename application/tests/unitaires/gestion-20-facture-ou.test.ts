import { describe, expect, test } from "bun:test";
import { factureDAbord, factureGarde, ouFaireLaFacture, type EtatFactureSimple } from "../../src/lib/gestion/facture-ou";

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
  test("SkanFact relié mais coupé : le reconnecter, pas une commande où il n'y a rien à toucher (facture simple relue, 24/12)", () => {
    const sf = { actif: true, connecte: false, envois: [] };
    const simple = { en_cours: null, empechee: "skanfact" };
    expect(ou(simple, sf)).toEqual({ phrase: "Vos factures se font dans SkanFact, qui est coupé : reconnectez-le.", lien: { texte: "Ouvrir SkanFact", href: "/gestion/dar-ayadi/skanfact" } });
    // Le magasin n'ouvre pas cet écran : à qui le demander, sans lien qui le renverrait à l'accueil.
    expect(ouFaireLaFacture({ ...base, sf, simple, peutRelier: false })).toEqual({ phrase: "Vos factures se font dans SkanFact, qui est coupé : la direction le reconnecte.", lien: null });
  });
  test("en lecture seule : qui la fait, sans promettre un bouton", () => {
    const r = ouFaireLaFacture({ ...base, sf: rien, simple: { en_cours: null, empechee: null }, peutFaire: false });
    expect(r.lien).toEqual({ texte: "Voir la commande", href: FICHE });
    expect(r.phrase).toContain("Pas encore faite");
    // Faite, elle s'ouvre comme pour les autres.
    expect(ouFaireLaFacture({ ...base, sf: rien, simple: { en_cours: "FA-2027-0012", empechee: null }, peutFaire: false }).lien?.texte).toBe("L'ouvrir");
  });
  test("pas facturable : pourquoi", () => {
    expect(ou({ en_cours: null, empechee: "statut" }).phrase).toContain("une fois confirmée");
    expect(ou({ en_cours: null, empechee: "echange" }).phrase).toBe("Rien n'a été payé en plus sur cet échange : il ne se facture pas. Tout se lit sur la première commande.");
    for (const empechee of ["rien", "rembourse"]) expect(ou({ en_cours: null, empechee })).toMatchObject({ lien: null, phrase: expect.stringContaining("rien à facturer") });
  });
  test("état illisible : le chemin de la commande, quand même", () => {
    expect(ou(null, null).lien?.href).toBe(`${FICHE}#facture`);
  });
});

/* Une commande facturée ici : l'écran conseillait d'annuler la commande et de la ressaisir (facture simple relue, 24/12). */
describe("changer la commande après sa facture", () => {
  const lisible = (p: string) => p.replace(/[\u00a0\u202f]/g, " ");
  test("les articles, l'adresse : la facture d'abord, jamais la commande à ressaisir", () => {
    expect(lisible(factureDAbord("FA-2027-0012", true)))
      .toBe("Déjà facturée : pour corriger, annulez d'abord la FA-2027-0012 dans la carte Facture.");
  });
  test("qui ne peut pas l'annuler sait à qui le demander", () => {
    for (const p of [factureDAbord("FA-2027-0012", false), factureGarde("FA-2027-0012", "l'ancien moyen de paiement", false)]) {
      expect(p).toMatch(/la direction ou (à )?la comptabilité/);
      expect(p).not.toContain("annulez-la");
    }
  });
  test("le paiement change, la facture garde l'ancien", () => {
    expect(lisible(factureGarde("FA-2027-0012", "l'ancien moyen de paiement", true)))
      .toBe("La facture FA-2027-0012 garde l'ancien moyen de paiement : si le client en a besoin, annulez-la et refaites-la.");
  });
});
