import { describe, expect, test } from "bun:test";
import { auPrixConvenu, echeanceDansLeMois, factureDuMois, facturesDuMois, moisVoisin, type Echeance } from "@/lib/console/factures-du-mois";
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

  test("le site public dit aussi le prix avec la TVA", () => {
    expect(prixFormuleTtc(49_000)).toBe(`58,310${INS}TND avec la TVA`);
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
    expect(r.partent).toEqual({ n: 1, ht: 41_176, tva: 7_823, arrondi: 1, ttc: 49_000 });
    expect(r.manquent).toMatchObject({ n: 1, ttc: 49_000 });
    expect(r.soucis).toBe(1);
  });
});
