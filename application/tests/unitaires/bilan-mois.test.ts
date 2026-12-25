import { describe, expect, test } from "bun:test";
import { lignesDuMois, reservesDuMois, titreDuMois, type BilanMois } from "@/lib/gestion/bilan-mois";

/* Le mois en argent (bêta, Slim S035) : les lignes font le reste, et la page
   dit ce qu'elle ne compte pas. */

const mois = (x: Partial<BilanMois> = {}): BilanMois => ({
  mois: "2027-01", en_cours: false, premier: "2026-12", commandes: 12,
  ventes_millimes: 900_000, livraison_millimes: 84_000, livre_millimes: 984_000, tva_millimes: 0,
  achats_millimes: 500_000, ventes_couvertes_millimes: 900_000,
  livreurs: { colis: 10, a_verser: 0, sans_frais: 0, garde_millimes: 70_000, manque_millimes: 0, perdu_millimes: 0 },
  refusees: 0, reste_millimes: 414_000, ...x,
});
const montant = (m: number) => `${m / 1000} TND`;
const suivi = { actif: true, lisible: true };

describe("lignesDuMois", () => {
  test("ce qui entre, puis ce qui en sort : la somme fait ce qu'il reste", () => {
    const l = lignesDuMois(mois());
    expect(l.map((x) => x.cle)).toEqual(["ventes", "livraison", "achats", "livreurs"]);
    expect(l.reduce((n, x) => n + x.millimes, 0)).toBe(mois().reste_millimes);
  });
  test("la TVA et l'argent qu'on n'attend plus ont leur ligne", () => {
    const l = lignesDuMois(mois({ tva_millimes: 157_000, livreurs: { ...mois().livreurs, perdu_millimes: 9_000 } }));
    expect(l.find((x) => x.cle === "tva")?.millimes).toBe(-157_000);
    expect(l.find((x) => x.cle === "perdu")?.millimes).toBe(-9_000);
  });
  test("sans prix d'achat lisible : pas de ligne à zéro", () => {
    expect(lignesDuMois(mois({ achats_millimes: null })).map((x) => x.cle)).not.toContain("achats");
  });
  test("rien de dit sur ce que gardent les livreurs : pas de « 0 » qui ferait croire que c'est gratuit", () => {
    const l = lignesDuMois(mois({ livreurs: { ...mois().livreurs, garde_millimes: 0, sans_frais: 10, a_verser: 10 } }));
    expect(l.map((x) => x.cle)).not.toContain("livreurs");
  });
  test("un colis au singulier, plusieurs au pluriel", () => {
    expect(lignesDuMois(mois({ commandes: 1 }))[0].detail).toStartWith("1 commande livrée,");
    expect(lignesDuMois(mois({ livreurs: { ...mois().livreurs, a_verser: 3 } })).find((x) => x.cle === "livreurs")?.detail)
      .toBe("10 colis, dont 3 pas encore reversés, comptés au même prix");
  });
});

describe("reservesDuMois : ce que le chiffre ne compte pas", () => {
  test("toujours : le loyer, les salaires, la publicité", () => {
    expect(reservesDuMois(mois(), montant, suivi)).toEqual(["Le loyer, les salaires, la publicité et l'emballage n'y sont pas."]);
  });
  test("l'argent qui manque, les frais inconnus, les refus, les articles sans prix d'achat", () => {
    const r = reservesDuMois(mois({ refusees: 2, ventes_couvertes_millimes: 700_000, livreurs: { ...mois().livreurs, manque_millimes: 9_000, sans_frais: 4 } }), montant, suivi).join(" ");
    for (const x of ["encore 9 TND", "4 colis dont on ne sait pas", "2 colis refusés", "200 TND de ventes sans prix d'achat"]) expect(r).toContain(x);
  });
  test("un colis perdu n'est pas revenu (nadia N095)", () => {
    expect(reservesDuMois(mois({ refusees: 8, colis_perdus: 1 }), montant, suivi)[0]).toBe("Ce mois-là, 8 colis refusés, dont 1 perdu : si le livreur vous fait payer le retour, ce n'est pas déduit, ni ce que valait le colis perdu.");
    const deux = reservesDuMois(mois({ refusees: 2, colis_perdus: 2 }), montant, suivi)[0];
    expect(deux).toStartWith("Ce mois-là, 2 colis perdus : ");
    expect(deux).toEndWith("ni ce que valaient les colis perdus.");
  });
  test("un colis annulé en route n'est pas un refus, et son retour non plus n'est pas déduit (nadia N108)", () => {
    expect(reservesDuMois(mois({ annulees_parties: 1 }), montant, suivi)[0]).toBe("Ce mois-là, 1 colis annulé en route : si le livreur vous fait payer le retour, ce n'est pas déduit.");
    expect(reservesDuMois(mois({ refusees: 2, colis_perdus: 1, annulees_parties: 2, annulees_perdues: 1 }), montant, suivi)[0])
      .toBe("Ce mois-là, 2 colis refusés, dont 1 perdu et 2 colis annulés en route, dont 1 perdu : si le livreur vous fait payer le retour, ce n'est pas déduit, ni ce que valaient les colis perdus.");
  });
  test("les prix d'achat réservés à la direction ne se confondent pas avec « pas suivis »", () => {
    expect(reservesDuMois(mois({ achats_millimes: null }), montant, { actif: true, lisible: false }).join(" ")).toContain("réservés à la direction : ils ne sont pas déduits");
    expect(reservesDuMois(mois({ achats_millimes: null }), montant, { actif: true, lisible: false, ouvrables: true }).join(" ")).toContain("la direction, qui peut vous les ouvrir dans Réglages");
    expect(reservesDuMois(mois({ achats_millimes: null }), montant, { actif: false, lisible: false }).join(" ")).toContain("ne sont pas suivis");
  });
});

test("titreDuMois : « de janvier », « d'avril »", () => {
  expect(titreDuMois("janvier 2027")).toBe("Le mois de janvier 2027");
  expect(titreDuMois("avril 2027")).toBe("Le mois d'avril 2027");
});
