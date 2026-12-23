import { describe, expect, test } from "bun:test";
import { ouFaireLaFacture } from "../../src/lib/gestion/facture-ou";

/* « Il me faut une facture » : où elle se fait, selon la boutique (bêta, Slim S026). */
const base = { slug: "dar-ayadi", numero: "DAR-2027-00015", direction: true, ferme: undefined };
const rien = { actif: false, connecte: false, envois: [] };

describe("où se fait la facture", () => {
  test("faite : son numéro, et la commande qui la montre", () => {
    const r = ouFaireLaFacture({ ...base, sf: { actif: true, connecte: true, envois: [{ genre: "facture", etat: "fait", reponse: { facture: { numero: "F-2027-012" } } }] } });
    expect(r.phrase).toBe("La facture F-2027-012 est dans SkanFact.");
    expect(r.lien?.href).toBe("/gestion/dar-ayadi/commandes/DAR-2027-00015");
  });
  test("SkanFact relié : depuis la commande", () => {
    expect(ouFaireLaFacture({ ...base, sf: { actif: true, connecte: true, envois: [] } }).phrase).toContain("depuis la commande");
  });
  test("SkanFact allumé, pas relié : le relier — la direction seule a le chemin", () => {
    const sf = { actif: true, connecte: false, envois: [] };
    expect(ouFaireLaFacture({ ...base, sf }).lien).toEqual({ texte: "Relier SkanFact", href: "/gestion/dar-ayadi/skanfact" });
    expect(ouFaireLaFacture({ ...base, sf, direction: false }).lien).toBeNull();
  });
  test("hors formule : laquelle l'ouvre, où la voir, et quoi faire en attendant", () => {
    const r = ouFaireLaFacture({ ...base, sf: rien, ferme: { nom: "Complète" } });
    expect(r.phrase).toBe("Les factures automatiques, avec SkanFact, viennent avec la formule Complète. Pour celle-ci, faites-la comme d'habitude : le reçu porte tout ce qu'il faut recopier.");
    expect(r.lien?.href).toBe("/gestion/dar-ayadi/abonnement#droit-module.skanfact");
  });
  test("ouverte mais éteinte, ou dans aucune formule : la demande est prête", () => {
    for (const ferme of [undefined, null]) {
      const r = ouFaireLaFacture({ ...base, sf: rien, ferme });
      expect(r.lien?.href).toStartWith("/gestion/dar-ayadi/assistance/nouveau?sujet=Faire+mes+factures+avec+SkanFact&categorie=abonnement&texte=");
      expect(r.phrase).toContain("comme d'habitude");
    }
  });
  test("jamais de prix", () => {
    for (const ferme of [undefined, null, { nom: "Complète" }]) expect(ouFaireLaFacture({ ...base, sf: rien, ferme }).phrase).not.toMatch(/TND|DT|prix/);
  });
  test("état illisible : comme si rien n'était relié", () => {
    expect(ouFaireLaFacture({ ...base, sf: null }).phrase).toContain("comme d'habitude");
  });
});
