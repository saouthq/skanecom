import { describe, expect, test } from "bun:test";
import { bilanRevenus, devenue, limitesDuLivre, phraseVendu, retardDit, slugsPourEquipe, type BoutiqueRevenus, type DonneesRevenus, type LivreDesMois } from "@/lib/console/revenus";
import { MOT_OUVERTURE } from "@/lib/maintenance";

/* Les revenus : ce qui est vendu (un contrat qui court), ce qui ne l'est pas
   et pourquoi. Facturé et encaissé viennent de la base (test 402). */

const AUJ = "2027-02-08";
const contrat = (x: Partial<NonNullable<BoutiqueRevenus["skanfact"]>> = {}): BoutiqueRevenus["skanfact"] => ({ raison_sociale: "SARL", contrat: true, lue_le: null, reste: null, echu: null, retard: null, ...x });
const boutique = (slug: string, statut: string, formule: string | null, prix: number | null, x: Partial<BoutiqueRevenus> = {}): BoutiqueRevenus =>
  ({ slug, nom: slug, statut, formule, formule_nom: formule, prix, skanfact: null, ...x });
const donnees = (boutiques: BoutiqueRevenus[], prix: (number | null)[] = [49000, 199000]): DonneesRevenus => ({
  formules: [
    { code: "essentiel", nom: "Essentiel", prix: prix[0], actives: 9, en_preparation: 9, suspendues: 9 },
    { code: "complete", nom: "Complète", prix: prix[1], actives: 9, en_preparation: 9, suspendues: 9 },
  ],
  boutiques, skanfact: { reliees: 0, lues: 0, reste: "0", echu: "0", en_retard: 0, lue_le: null },
});

describe("bilanRevenus : vendu, c'est un contrat qui court (alpha, console N107)", () => {
  test("ouverte ne veut pas dire vendue : sans contrat, suspendue, sur le départ, offerte, elle ne compte pas", () => {
    const v = bilanRevenus(donnees([
      boutique("signee", "active", "complete", 199000, { skanfact: contrat() }),
      boutique("signee-bientot-ouverte", "en_preparation", "essentiel", 49000, { skanfact: contrat() }),
      boutique("sans-contrat", "active", "essentiel", 49000),
      boutique("reliee-sans-contrat", "active", "essentiel", 49000, { skanfact: contrat({ contrat: false }) }),
      boutique("promise", "active", "essentiel", 49000, { premiere_le: "2027-03-01" }),
      boutique("contrat-suspendu", "active", "essentiel", 49000, { skanfact: contrat({ suspendu: true }) }),
      boutique("suspendue", "suspendue", "essentiel", 49000, { skanfact: contrat() }),
      boutique("part", "active", "complete", 199000, { skanfact: contrat(), ferme_le: "2027-02-28" }),
      boutique("pretee", "active", "complete", 0, { skanfact: contrat() }),
    ]), new Set(), AUJ);
    expect(v).toMatchObject({ clientes: 9, vendues: 2, mensuel: 248000, aSigner: 3, aSignerMensuel: 147000, aucunPrix: false,
      totaux: { actives: 7, en_preparation: 1, suspendues: 1, vendues: 2 } });
    expect(Object.fromEntries(v.boutiques.map((b) => [b.slug, b.pas_vendue]))).toEqual({
      signee: null, "signee-bientot-ouverte": null, "sans-contrat": "Sans contrat", "reliee-sans-contrat": "Sans contrat",
      promise: "Pas encore de contrat : première facture convenue le 1er mars 2027", "contrat-suspendu": "Contrat suspendu",
      suspendue: "Suspendue", part: "Ferme le 28 févr. 2027", pretee: "Offerte",
    });
    expect(v.formules.map((f) => [f.code, f.actives, f.en_preparation, f.suspendues, f.vendues, f.revenu])).toEqual([["essentiel", 4, 1, 1, 1, 49000], ["complete", 3, 0, 0, 1, 199000]]);
  });
  test("ouverte pour l'équipe seulement : elle se range avec celles qui vont ouvrir", () => {
    const v = bilanRevenus(donnees([boutique("maymar", "active", "complete", 199000), boutique("khelil", "active", "complete", 199000), boutique("menuiserie", "suspendue", "essentiel", 42500)]), new Set(["khelil", "menuiserie"]), AUJ);
    expect(v.totaux).toMatchObject({ actives: 1, en_preparation: 1, suspendues: 1, vendues: 0 });
    expect(v.boutiques.filter((b) => b.pour_equipe).map((b) => b.slug)).toEqual(["khelil"]);
  });
  test("des prix à fixer, une boutique sans formule : dits, pas comptés", () => {
    const v = bilanRevenus(donnees([boutique("a", "active", "essentiel", null), boutique("b", "active", null, null), boutique("c", "en_preparation", null, null)], [null, null]), new Set(), AUJ);
    expect(v).toMatchObject({ vendues: 0, mensuel: 0, aSigner: 0, aucunPrix: true });
    expect(v.boutiques.map((b) => b.pas_vendue)).toEqual(["Prix à fixer", "Sans formule", "Sans formule"]);
  });
  test("aucune formule n'a de prix, mais une boutique a le sien : son montant, pas « Prix à fixer »", () => {
    const v = bilanRevenus(donnees([boutique("maymar", "active", "essentiel", 99000, { skanfact: contrat() })], [null, null]), new Set(), AUJ);
    expect(v).toMatchObject({ vendues: 1, mensuel: 99000, aucunPrix: false });
  });
});

describe("slugsPourEquipe", () => {
  test("seules les pages « Ouverture prochaine » ; une maintenance n'en est pas une", () => {
    expect([...slugsPourEquipe([{ slug: "a", message: MOT_OUVERTURE }, { slug: "b", message: "Inventaire" }, { slug: "c", message: null }])]).toEqual(["a"]);
    expect(slugsPourEquipe(null).size).toBe(0);
  });
});

test("quand un retard se signale, en mots (alpha, console N095)", () => {
  expect(retardDit(15)).toBe("dans « À surveiller » après 15 jours de retard");
  expect(retardDit(1)).toBe("dans « À surveiller » après 1 jour de retard");
  expect(retardDit(0)).toBe("dans « À surveiller » dès le premier jour de retard");
});

test("sous le total vendu : combien ont un contrat, sans mot à double sens", () => {
  expect(phraseVendu(1, 6)).toBe("1 boutique sur 6 a un contrat en cours. Une boutique suspendue, ou qui part, ne compte pas.");
  expect(phraseVendu(3, 6)).toStartWith("3 boutiques sur 6 ont un contrat en cours.");
  expect(phraseVendu(0, 6)).toStartWith("Aucune boutique n'a de contrat en cours.");
});

describe("mois par mois (alpha, console N093)", () => {
  const mois = (x: object = {}) => ({ mois: "2027-02-01", facture: 0, factures: 0, encaisse: 0, reglements: 0, annulees: 0, du: 0, dues: 0, inconnues: 0, ...x });
  const livre = (inconnues: number): LivreDesMois => ({ depuis: "2026-10-01", mois: [mois({ inconnues })], detail: null });
  test("la page dit d'où viennent ses nombres, et ce qu'elle n'a pas vu", () => {
    expect(limitesDuLivre(livre(0))).toBe("En TND, TVA et timbre compris. D'après ce que SkanFact a montré à la console depuis octobre 2026 ; avant, c'est dans SkanFact.");
    expect(limitesDuLivre(livre(1))).toEndWith("Une facture a été réglée sans que la console voie tout son règlement : elle ne compte pas dans le reste dû des mois passés.");
    expect(limitesDuLivre(livre(2))).toEndWith("2 factures ont été réglées sans que la console voie tout leur règlement : elles ne comptent pas dans le reste dû des mois passés.");
    // Ce soir, tout est su : le doute est celui d'un mois passé.
    expect(limitesDuLivre({ ...livre(0), mois: [mois(), mois({ inconnues: 1 })] })).toContain("Une facture a été réglée sans que la console voie");
    expect(limitesDuLivre({ ...livre(0), mois: [] })).toContain("depuis octobre 2026");
  });
  test("ce qu'une facture est devenue", () => {
    const p = { net: 236810, reste: 236810, annulee: false, sortie: false };
    expect([p, { ...p, reste: 100000 }, { ...p, reste: 0, sortie: true }, { ...p, annulee: true }, { ...p, annulee: true, sortie: true }].map((x) => devenue(x).dit))
      .toEqual(["À payer", "Payée en partie", "Soldée", "À ne pas payer : avoir à faire", "À ne pas payer"]);
  });
});
