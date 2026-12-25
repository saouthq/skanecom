import { describe, expect, test } from "bun:test";
import { aideDuSiege, ditEcartTva, type EcartTva } from "@/lib/gestion/factures";
import { duMois, moisDeTva, nomDuMois, phraseHorsDuMois, quandElleCompte, type DocumentHorsDuMois } from "@/lib/gestion/tva-mois";
import { typographie } from "@/lib/typographie";

/* La TVA du mois (alpha, Mourad N053) : le mois demandé, ses bornes, ses voisins. */

describe("moisDeTva", () => {
  test("le mois en cours par défaut : il n'est pas fini, il n'a pas de suivant", () => {
    expect(moisDeTva(undefined, "2026-12-23")).toEqual({ cle: "2026-12", nom: "décembre 2026", du: "2026-12-01", au: "2026-12-31", avant: "2026-11", apres: null, enCours: true });
  });
  test("un mois passé, février bissextile, les années voisines", () => {
    expect(moisDeTva("2026-11", "2026-12-23")).toMatchObject({ du: "2026-11-01", au: "2026-11-30", avant: "2026-10", apres: "2026-12", enCours: false });
    expect(moisDeTva("2028-02", "2028-05-01")).toMatchObject({ au: "2028-02-29" });
    expect(moisDeTva("2026-01", "2026-12-23")).toMatchObject({ avant: "2025-12", apres: "2026-02" });
    expect(moisDeTva("2025-12", "2026-12-23")).toMatchObject({ avant: "2025-11", apres: "2026-01" });
  });
  test("illisible ou dans l'avenir : le mois en cours", () => {
    for (const m of ["", "2026-13", "2026-1", "décembre", "2027-01", "1999-05"]) expect(moisDeTva(m, "2026-12-23").cle).toBe("2026-12");
  });
});

describe("duMois : « TVA de décembre 2026 », « TVA d'octobre 2026 »", () => {
  test("l'élision devant une voyelle", () => {
    expect(["décembre 2026", "octobre 2026", "avril 2026", "août 2026"].map(duMois)).toEqual(["de décembre 2026", "d'octobre 2026", "d'avril 2026", "d'août 2026"]);
  });
});

describe("des factures à la TVA du mois (alpha, Mourad N077)", () => {
  const dit = (e: Partial<EcartTva> & Pick<EcartTva, "genre">, mois = "2027-01") => ditEcartTva({ mois: null, ttc: -495_500, tva: -79_113, commandes: 1, documents: [], ...e }, mois);
  test("un mois en clair", () => expect(nomDuMois("2026-12")).toBe("décembre 2026"));
  test("déjà déclaré le mois d'avant : ne pas le déclarer deux fois ; livré après : dans la TVA de ce mois-là", () => {
    expect(dit({ genre: "autre_mois", mois: "2026-12" })).toEqual({ quoi: "Déjà dans la TVA de décembre 2026", detail: "Livré ou rendu ce mois-là, facturé ce mois-ci : ne le déclarez pas deux fois." });
    expect(dit({ genre: "autre_mois", mois: "2027-02" })).toEqual({ quoi: "Dans la TVA de février 2027", detail: "Facturé ce mois-ci, livré ou rendu après." });
  });
  test("chaque marche a sa phrase", () => {
    expect(dit({ genre: "faites_ailleurs", mois: "2026-10" })).toEqual({ quoi: "Livré ou rendu ce mois-ci, facturé en octobre 2026", detail: null });
    expect(dit({ genre: "sans_facture", commandes: 1204 }).detail).toBe(`${(1204).toLocaleString("fr-FR")} commandes, ce qui a été rendu est déduit.`);
    expect(dit({ genre: "skanfact" }).detail).toBe("1 commande.");
    expect(dit({ genre: "echanges_en_cours" }).detail).toBe("1 commande : l'avoir se fera quand la nouvelle pièce sera remise.");
    const quoi = (["pas_livrees", "annulees", "avoirs_a_faire", "echanges_en_cours", "sans_taux", "autres"] as const).map((genre) => dit({ genre }).quoi);
    expect(quoi).toEqual(["Pas encore livré", "Commandes annulées ou refusées", "Rendu au client, sans avoir encore", "Rendu pour un échange en cours", "Articles sans taux de TVA", "Autre écart"]);
  });
});

describe("des factures datées du mois, hors de sa TVA (alpha, Nadia N110)", () => {
  const d = (o: Partial<DocumentHorsDuMois> = {}): DocumentHorsDuMois => ({ numero: "FA-0001", genre: "facture", commande: "K-1", client: "Leïla", emise_le: "2027-01-18T09:00:00Z", ttc: 338_000, tva: 53_966, tva_le: null, pourquoi: "pas_livree", ...o });
  const clair = (x: string) => x.replace(/[\u00a0\u202f]/g, " ");
  test("combien, et de quel mois", () => {
    expect(clair(phraseHorsDuMois({ nombre: 2, ttc: 351_000, tva: 56_042, documents: [d(), d({ numero: "FA-0004" })] }, "janvier 2027"))).toBe("2 factures datées de janvier 2027 ne sont pas dans ces chiffres : 351,000 TND, dont 56,042 TND de TVA.");
    expect(clair(phraseHorsDuMois({ nombre: 1, ttc: 13_000, tva: 2_076, documents: [d()] }, "avril 2027"))).toBe("1 facture datée d'avril 2027 n'est pas dans ces chiffres : 13,000 TND, dont 2,076 TND de TVA.");
    expect(phraseHorsDuMois({ nombre: 2, ttc: 0, tva: 0, documents: [d(), d({ genre: "avoir" })] }, "avril 2027")).toStartWith("2 documents datés d'avril");
  });
  test("quand elles compteront : à la livraison, un autre mois, jamais ; à l'heure de Tunis", () => {
    expect(quandElleCompte(d(), "2027-01")).toBe("pas encore livré : comptera ici le mois de la livraison");
    expect(quandElleCompte(d({ pourquoi: "autre_mois", tva_le: "2027-01-31T23:30:00Z" }), "2027-01")).toBe("dans la TVA de février 2027");
    expect(quandElleCompte(d({ pourquoi: "autre_mois", tva_le: "2026-12-22T09:00:00Z" }), "2027-01")).toBe("déjà dans la TVA de décembre 2026");
    expect(quandElleCompte(d({ pourquoi: "annulee" }), "2027-01")).toStartWith("commande annulée ou refusée");
  });
});

describe("l'adresse d'une facture au nom d'une société (alpha, Mourad R1)", () => {
  test("son siège ; à défaut l'adresse de livraison, et on le dit ; à un retrait au magasin, il n'y en a pas", () => {
    expect(aideDuSiege("Zone industrielle, Sousse", true)).toBe("Son siège, noté dans son compte professionnel.");
    expect(aideDuSiege("Chantier, Sfax", false)).toBe("C'est l'adresse de livraison. Si le siège de la société est ailleurs, écrivez-le ici.");
    expect(aideDuSiege(null, false)).toBe(typographie("Le siège de cette société n'est pas noté : écrivez-le ici."));
  });
});
