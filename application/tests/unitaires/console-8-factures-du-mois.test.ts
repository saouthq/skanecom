import { describe, expect, test } from "bun:test";
import { auPrixConvenu, dejaParties, echeanceDansLeMois, factureDuMois, facturesDuMois, moisVoisin, partiesDites, type Echeance } from "@/lib/console/factures-du-mois";
import { decoupe, htAbonnement, phraseOffre, prixDit, ttcAbonnement } from "@/lib/console/formules";
import { lignesDuPrix, type ContratSkanFact } from "@/lib/console/skanfact";
import { prixFormuleTtc } from "@/lib/site";
import { MOT_OUVERTURE } from "@/lib/maintenance";

/* Ce qu'une boutique paie, dit partout pareil (lib/console/formules.ts), et
   ce qui sera facturé le mois prochain (lib/console/factures-du-mois.ts). */

const INS = "\u00a0";

describe("un prix, hors taxe ou tout compris", () => {
  test("49 tout compris : le hors taxe qui ne le dépasse pas, et le millime d'arrondi", () => {
    expect(htAbonnement(49_000)).toBe(41_176);
    expect(decoupe(41_176, 49_000)).toEqual({ ht: 41_176, tva: 7_823, arrondi: 1, ttc: 49_000 });
    expect(decoupe(49_000)).toEqual({ ht: 49_000, tva: 9_310, arrondi: 0, ttc: 58_310 });
    for (const ttc of [0, 1, 99_000, 119_000, 123_457, 199_999]) {
      const reste = ttc - ttcAbonnement(htAbonnement(ttc));
      expect(reste === 0 || reste === 1).toBe(true);
    }
  });

  test("le montant convenu d'abord, l'autre à côté", () => {
    expect(prixDit({ prix: 49_000 })?.phrase).toBe("49,000 TND HT par mois, soit 58,310 TND avec la TVA (19 %)");
    expect(prixDit({ prix: 41_176, ttc: 49_000, ttc_fixe: true })?.phrase).toBe("49,000 TND TTC par mois, dont 41,176 TND HT");
    expect(prixDit({ prix: null })).toBeNull();
    expect(prixDit(null)).toBeNull();
    expect(phraseOffre({ formule: "Essentiel", prix: 49_000 })).toBe("Formule Essentiel, 49,000 TND HT par mois (58,310 TND avec la TVA)");
    expect(phraseOffre({ formule: null, prix: 41_176, ttc: 49_000, ttc_fixe: true })).toBe("Sur mesure, 49,000 TND TTC par mois (dont 41,176 TND HT)");
    expect(phraseOffre({ formule: "Pro", prix: null })).toBeNull();
  });

  test("le site public dit aussi ce que la facture demandera", () => {
    expect(prixFormuleTtc(49_000)).toBe(`59,310${INS}TND à payer, TVA et timbre fiscal compris`);
    expect(prixFormuleTtc(null)).toBeNull();
  });
});

const boutique = (x: Partial<Echeance> = {}): Echeance => ({
  id: "1", slug: "nadia", nom: "Chez Nadia", statut: "active", attente: null, premiere_le: null, client: "cl", raison_sociale: "Nadia", contrat: "k1", prochaine_le: "2027-01-01", periode: "mois",
  offre: { formule: "Essentiel", prix: 41_176, ttc: 49_000, ttc_fixe: true, prochaine_le: "2027-01-01", periode: "mois" }, ...x,
});
const contrat = (x: Partial<ContratSkanFact> = {}): ContratSkanFact => ({
  id: "k1", client: "cl", objet: "Abonnement", periode: "mois", jour: 1, prochaine: "2027-01-01", derniere: null, actif: true, emettreSeul: true, refus: null, ecran: null,
  lignes: lignesDuPrix("Abonnement", 49_000, true, "19"), ...x,
});
const JANVIER = "2027-01";

describe("le mois d'un contrat", () => {
  test("les mois se suivent, l'année tourne", () => {
    expect(moisVoisin("2026-12")).toBe("2027-01");
    expect(moisVoisin("2027-01", -1)).toBe("2026-12");
  });
  test("mois, trimestre, année ; le 31 devient le dernier jour", () => {
    expect(echeanceDansLeMois("2026-12-15", "mois", 15, JANVIER)).toBe("2027-01-15");
    expect(echeanceDansLeMois("2026-12-31", "mois", 31, "2027-02")).toBe("2027-02-28");
    expect(echeanceDansLeMois("2026-12-01", "trimestre", 1, JANVIER)).toBeNull();
    expect(echeanceDansLeMois("2026-10-01", "trimestre", 1, JANVIER)).toBe("2027-01-01");
    expect(echeanceDansLeMois("2027-02-01", "mois", 1, JANVIER)).toBeNull();
  });
});

describe("ce qui sera facturé à une boutique", () => {
  const f = (b: Partial<Echeance> = {}, k: ContratSkanFact[] | null = [contrat()], mois = JANVIER) => factureDuMois(boutique(b), k, mois);

  test("son contrat au prix convenu : la facture part, au millime", () => {
    expect(f()).toMatchObject({ genre: "part", le: "2027-01-01", montant: { ht: 41_176, tva: 7_823, arrondi: 1, ttc: 49_000 }, souci: null });
    expect(f({}, [contrat({ emettreSeul: false })])).toMatchObject({ genre: "brouillon", souci: null });
  });

  test("un contrat à un autre prix, ou refusé par SkanFact : dit", () => {
    expect(f({}, [contrat({ lignes: lignesDuPrix("Abonnement", 49_000, false, "19") })]).souci).toContain("prix convenu");
    expect(auPrixConvenu({ ht: 49_000, tva: 0, arrondi: 0, ttc: 0 }, { prix: 49_000, ttc: 58_310 })).toBe(true);
    expect(f({}, [contrat({ refus: { le: "2026-12-01", echeance: "2026-12-01", motif: "matricule absent" } })]).souci).toContain("matricule absent");
    // Un contrat au trimestre ne se compare pas au prix du mois.
    expect(f({}, [contrat({ periode: "trimestre", lignes: lignesDuPrix("Abonnement", 147_000, true, "19") })]).souci).toBeNull();
  });

  test("suspendue, fermée ou pas ouverte, mais son contrat court : elle serait facturée pour rien", () => {
    expect(f({ statut: "suspendue" })).toMatchObject({ genre: "part", souci: expect.stringContaining("Boutique suspendue, mais son contrat court") });
    expect(f({ statut: "fermee" }).souci).toContain("Boutique fermée");
    expect(f({ attente: MOT_OUVERTURE }).souci).toContain("Pas encore ouverte");
    expect(f({ statut: "suspendue", contrat: null })).toMatchObject({ genre: "rien", souci: null, etat: "Boutique suspendue : rien ne part" });
  });

  test("ouverte et payante, mais rien ne la facture : pas de client, pas de contrat, contrat suspendu ou disparu", () => {
    expect(f({ client: null, contrat: null })).toMatchObject({ genre: "manque", etat: "Aucun client relié", montant: { ttc: 49_000 } });
    expect(f({ contrat: null })).toMatchObject({ genre: "manque", etat: "Aucun contrat" });
    expect(f({}, [contrat({ actif: false })])).toMatchObject({ genre: "manque", etat: "Contrat suspendu" });
    expect(f({}, [])).toMatchObject({ genre: "manque", etat: "Contrat introuvable" });
    expect(f({ statut: "suspendue" }, [])).toMatchObject({ genre: "rien", montant: null });
    expect(f({ contrat: null, offre: { formule: "Pro", prix: null, prochaine_le: null, periode: null } })).toMatchObject({ genre: "manque", etat: "Aucun prix fixé", href: "/boutiques/nadia/droits" });
  });

  test("rien à facturer, et c'est normal", () => {
    expect(f({ contrat: null, offre: { formule: "Offerte", prix: 0, prochaine_le: null, periode: null } })).toMatchObject({ genre: "rien", etat: "Gratuite" });
    expect(f({ contrat: null, premiere_le: "2027-03-01" })).toMatchObject({ genre: "rien", le: "2027-03-01", souci: null });
    expect(f({}, [contrat({ periode: "annee", prochaine: "2027-06-01" })])).toMatchObject({ genre: "rien", etat: "Pas d'échéance ce mois-ci" });
  });

  test("SkanFact muet : ce que la console savait", () => {
    expect(f({}, null)).toMatchObject({ genre: "part", le: "2027-01-01", montant: { ttc: 49_000 } });
    expect(f({ prochaine_le: null }, null)).toMatchObject({ genre: "manque", etat: "Contrat suspendu" });
    expect(f({ periode: null }, null).le).toBe("2027-01-01");
  });

  test("la liste : ce qui cloche devant, les totaux de ce qui part et de ce qui manque", () => {
    const r = facturesDuMois([boutique(), boutique({ slug: "encre", nom: "L'Encre", contrat: null }), boutique({ slug: "lac", nom: "Menuiserie", statut: "suspendue", contrat: null })], [contrat()], JANVIER);
    expect(r.lignes.map((l) => l.slug)).toEqual(["encre", "nadia", "lac"]);
    expect(r.partent).toEqual({ n: 1, ht: 41_176, tva: 7_823, arrondi: 1, ttc: 49_000, timbre: 1_000, a_payer: 50_000, reste: 0, inconnues: 0 });
    expect(r.manquent).toMatchObject({ n: 1, ttc: 49_000, a_payer: 50_000 });
    expect(r.parties.n).toBe(0);
    expect(r.soucis).toBe(1);
  });
});

/* Le 18 janvier, chez Khelil : FAC-2026-005 est partie le 1er (alpha, console N093). */
describe("ce qui est déjà parti ce mois-ci", () => {
  const pro = { offre: { formule: "Pro", prix: 199_000, ttc: 236_810, prochaine_le: "2027-02-01", periode: "mois" as const }, prochaine_le: "2027-02-01", lue_le: "2027-01-18T08:00:00Z" };
  const facture = (x: object = {}) => ({ numero: "FAC-2026-005", date: "2027-01-01", echeance: "2027-01-16", devise: "TND", net: "236.810", reste: "236.810", ...x });
  const k = (x: Partial<ContratSkanFact> = {}) => contrat({ prochaine: "2027-02-01", derniere: "2027-01-01", lignes: lignesDuPrix("Abonnement", 199_000, false, "19"), ...x });
  const mois = (b: Partial<Echeance>, c: ContratSkanFact[] | null = [k()], m = JANVIER) => facturesDuMois([boutique({ ...pro, ...b })], c, m);

  test("la facture du 1er se dit partie, avec son numéro et ce qui reste ; plus « Pas d'échéance ce mois-ci »", () => {
    const r = mois({ factures: [facture()] });
    expect(r.lignes).toHaveLength(1);
    expect(r.lignes[0]).toMatchObject({ genre: "partie", le: "2027-01-01", etat: "Partie : FAC-2026-005", montant: { ht: 199_000, tva: 37_810, ttc: 236_810 }, timbre: 0, a_payer: 236_810, souci: null });
    expect(r.lignes[0].detail).toBe("Reste 236,810 TND à payer, échéance le 16 janv. 2027.");
    expect(r.parties).toMatchObject({ n: 1, a_payer: 236_810, reste: 236_810 });
    expect(r.partent.n).toBe(0);
  });
  test("avec le timbre : le dinar se lit à part, et la somme est celle de la facture", () => {
    expect(mois({ factures: [facture({ net: "237.810", reste: "100.000", numero: null, echeance: null })] }).lignes[0]).toMatchObject({ etat: "Partie", timbre: 1_000, a_payer: 237_810, reste: 100_000, detail: "Reste 100,000 TND à payer." });
  });
  test("une facture à un autre prix : la somme, sans inventer son détail ; et l'abonnement parti ce jour-là se dit aussi", () => {
    const r = mois({ factures: [facture({ net: "500.000", reste: "500.000", date: "2027-01-10" })] });
    expect(r.lignes.map((l) => [l.genre, l.a_payer, l.montant === null])).toEqual([["partie", 500_000, true], ["partie", 237_810, false]]);
  });
  test("réglée depuis : elle n'est plus à payer, mais elle est bien partie", () => {
    expect(mois({ factures: [] }).lignes).toMatchObject([{ genre: "partie", le: "2027-01-01", etat: "Partie", a_payer: 237_810, reste: 0, detail: "Plus rien à payer dessus. Montant d'après son contrat." }]);
    expect(mois({ lue_le: null }).lignes[0].detail).toBe("Payée ou non : SkanFact ne l'a pas encore dit. Montant d'après son contrat.");
  });
  test("rien de relu depuis son échéance : on ne sait pas si elle est payée, et le total ne le dit pas", () => {
    const pasRelue = mois({ lue_le: null });
    expect(pasRelue.lignes[0]).toMatchObject({ genre: "partie", reste: null });
    expect(pasRelue.parties).toMatchObject({ n: 1, a_payer: 237_810, reste: 0, inconnues: 1 });
    expect(partiesDites(pasRelue.parties)).toBe("1 facture, 1 paiement pas encore relu chez SkanFact");
    expect(partiesDites(mois({ factures: [] }).parties)).toBe("1 facture, tout est payé");
    expect(partiesDites(mois({ factures: [facture()] }).parties)).toBe("1 facture, reste 236,810 TND à payer");
    expect(partiesDites({ ...pasRelue.parties, n: 3, reste: 100_000 })).toBe("3 factures, reste 100,000 TND à payer, 1 paiement pas encore relu chez SkanFact");
    expect(partiesDites({ n: 2, reste: 0, inconnues: 2 })).toBe("2 factures, 2 paiements pas encore relus chez SkanFact");
    expect(partiesDites(mois({ factures: [facture()] }, [k()], "2027-02").parties)).toBe("Aucune facture n'est encore partie ce mois-ci.");
  });
  test("le contrat du 1er refusé, et une autre facture le 10 : le refus se lit toujours", () => {
    const refus = { le: "2027-01-01", echeance: "2027-01-01", motif: "matricule absent" };
    const r = mois({ prochaine_le: "2027-01-01", factures: [facture({ net: "500.000", reste: "500.000", date: "2027-01-10" })] }, [k({ prochaine: "2027-01-01", derniere: null, refus })]);
    expect(r.lignes.map((l) => l.genre)).toEqual(["part", "partie"]);
    expect(r.lignes[0].souci).toContain("matricule absent");
  });
  test("un contrat qui prépare des brouillons : on ne dit pas qu'elle est partie", () => {
    expect(mois({}, [k({ emettreSeul: false })]).lignes).toMatchObject([{ genre: "brouillon", le: "2027-01-01", detail: "S'il n'est pas déjà émis." }]);
  });
  test("un autre mois, une autre devise : rien de parti", () => {
    expect(mois({ factures: [facture()] }, [k()], "2027-02").lignes).toMatchObject([{ genre: "part", le: "2027-02-01", a_payer: 237_810 }]);
    expect(dejaParties(boutique({ factures: [facture({ devise: "EUR" })] }), null, JANVIER)).toEqual([]);
  });
  test("SkanFact muet, et l'échéance notée encore au 1er : la même facture ne s'annonce pas deux fois", () => {
    expect(mois({ prochaine_le: "2027-01-01", factures: [facture()] }, null).lignes.map((l) => l.genre)).toEqual(["partie"]);
  });
  test("contrat supprimé après sa facture : le mois est couvert ; une autre facture ne couvre rien", () => {
    expect(mois({ contrat: null, factures: [facture()] }).lignes.map((l) => l.genre)).toEqual(["partie"]);
    expect(mois({ contrat: null, factures: [facture({ net: "20.000" })] }).lignes.map((l) => l.genre)).toEqual(["manque", "partie"]);
  });
  test("à ne pas payer : ni facturée, ni attendue ; elle se lit quand même (alpha, mourad N066)", () => {
    const r = mois({ factures: [facture({ consigne: "ne_pas_payer" })] });
    expect(r.lignes).toMatchObject([{ genre: "rien", detail: "Vous l'avez écrit au client : elle ne se compte ni ici, ni dans ses retards." }]);
    expect(r.parties).toMatchObject({ n: 0, reste: 0 });
  });
  test("il dit avoir payé : partie, due, et cela se lit (alpha, console N123)", () => {
    const l = mois({ factures: [facture({ dite_payee: "2027-01-12" })] }).lignes[0];
    expect(l.genre).toBe("partie");
    expect(l.detail).toEndWith("Il dit avoir payé le 12 janv. 2027.");
  });
  test("la première facture convenue est passée, et rien n'est parti (alpha, console N112)", () => {
    expect(mois({ contrat: null, prochaine_le: null, premiere_passee: "2027-01-05" }).lignes).toMatchObject([{ genre: "manque", le: "2027-01-05", etat: "Première facture pas partie",
      souci: "Convenue avec elle le 5 janv. 2027, et rien n'est parti : créez son abonnement, ou convenez d'une autre date sur sa fiche." }]);
  });
});
