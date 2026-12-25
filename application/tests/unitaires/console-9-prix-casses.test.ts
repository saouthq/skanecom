import { describe, expect, test } from "bun:test";
import { phraseCommandesAuPrix } from "@/lib/console/import-ecran";
import { changementsJournal, detailComplet, lienJournal, libelleSignal } from "@/lib/console/journal";
import { chuteAnormale, manqueDesLignes, phraseLignePrix, phrasePrixCasses, phrasePrixChanges, phraseSuitePrix, type ChuteDePrix, type LignePrixCasse } from "@/lib/console/prix-casses";

/* Une lampe de 120,000 vendue 9,600 pendant une heure (alpha, console N110 et N111) : l'annulation, la commande,
   la console, le journal et le Diagnostic le disent. */
const lis = (t: string | null) => t?.replace(/\s/g, " ") ?? null;

describe("ce qu'un import a changé aux prix", () => {
  test("le nombre, et ceux tombés de moitié", () => {
    expect(phrasePrixChanges({ changes: 11, moitie: 11 })).toBe("11 prix changés, dont 11 tombés de moitié ou plus");
    expect(phrasePrixChanges({ changes: 1, moitie: 1 })).toBe("1 prix changé, dont 1 tombé de moitié ou plus");
    expect(lis(phrasePrixChanges({ changes: 3010, moitie: 0 }))).toBe("3 010 prix changés");
    expect(phrasePrixChanges({ changes: 0, moitie: 0 })).toBeNull();
    expect(phrasePrixChanges(null)).toBeNull();
  });
  test("les commandes passées à ces prix, et ce qu'il manque", () => {
    expect(lis(phraseCommandesAuPrix([{ manque: 110_400 }]))).toBe("1 commande passée entre-temps à ce prix. Il manque 110,400 TND par rapport aux prix d'avant.");
    expect(lis(phraseCommandesAuPrix([{ manque: 110_400 }, { manque: 9_600 }]))).toBe("2 commandes passées entre-temps à ces prix. Il manque 120,000 TND en tout par rapport aux prix d'avant.");
    // (un fichier trop cher : ce sont les clients qui ont payé trop)
    expect(lis(phraseCommandesAuPrix([{ manque: -5_000 }]))).toBe("1 commande passée entre-temps à ce prix. 5,000 TND payés en trop par rapport aux prix d'avant.");
    expect(phraseCommandesAuPrix([{ manque: 0 }])).toBe("1 commande passée entre-temps à ce prix.");
    expect(phraseCommandesAuPrix([])).toBeNull();
    expect(phraseCommandesAuPrix(undefined)).toBeNull();
  });
});

describe("au journal", () => {
  const importe = { action: "catalogue.importer", cible: "prix-fevrier.csv", apres: { import: "11111111-2222-3333-4444-555555555555", prix: { changes: 11, moitie: 11 } } };
  test("combien de prix, et le lien vers l'import", () => {
    expect(detailComplet(importe)).toBe("prix-fevrier.csv · 11 prix changés, dont 11 tombés de moitié ou plus");
    expect(lienJournal({ ...importe, boutique: { slug: "nadia" } })).toBe("/boutiques/nadia/import/11111111-2222-3333-4444-555555555555");
    expect(lienJournal(importe)).toBeNull();
    expect(lienJournal({ action: "boutique.statut", apres: { import: "x" }, boutique: { slug: "nadia" } })).toBeNull();
  });
  test("une ligne d'avant, ou un import sans prix changé, garde son fichier", () => {
    expect(detailComplet({ ...importe, apres: { import: "x" } })).toBe("prix-fevrier.csv");
    expect(changementsJournal({ ...importe, cible: null })).toEqual(["11 prix changés, dont 11 tombés de moitié ou plus"]);
  });
  test("l'annulation et ses commandes", () => {
    expect(detailComplet({ action: "catalogue.import_annule", cible: "prix-fevrier.csv", apres: { commandes: 3 } })).toBe("prix-fevrier.csv · 3 commandes passées entre-temps à ces prix");
    expect(changementsJournal({ action: "catalogue.import_annule", cible: null, apres: { commandes: 1 } })).toEqual(["1 commande passée entre-temps à ces prix"]);
    expect(detailComplet({ action: "catalogue.import_annule", cible: "prix-fevrier.csv", apres: { commandes: 0 } })).toBe("prix-fevrier.csv");
    expect(detailComplet({ action: "catalogue.import_annule", cible: "prix-fevrier.csv", apres: {} })).toBe("prix-fevrier.csv");
  });
  test("le signal se nomme", () => expect(libelleSignal("id:prix-casse")).toBe("Commandes à un prix cassé"));
});

describe("à la console", () => {
  test("les commandes pas parties à un prix corrigé", () => {
    expect(lis(phrasePrixCasses({ n: 2, manque: 220_800, numeros: ["A-12", "A-14"] }))).toBe("2 commandes à un prix corrigé depuis (A-12, A-14) : il manque 220,800 TND");
    expect(phrasePrixCasses({ n: 1, manque: 0, numeros: ["A-12"] })).toBe("1 commande à un prix corrigé depuis (A-12)");
    expect(phrasePrixCasses({ n: 7, manque: 0, numeros: ["1", "2", "3", "4", "5"] })).toBe("7 commandes à un prix corrigé depuis (1, 2, 3, 4, 5…)");
  });
  test("un fichier aux prix trop hauts : ce que les clients ont payé en trop se dit, à part de ce qui manque", () => {
    expect(lis(phrasePrixCasses({ n: 1, manque: 0, trop: 30_000, numeros: ["A-12"] }))).toBe("1 commande à un prix corrigé depuis (A-12) : 30,000 TND payés en trop");
    expect(lis(phrasePrixCasses({ n: 2, manque: 10_000, trop: 30_000, numeros: ["A-12", "A-14"] }))).toBe("2 commandes à un prix corrigé depuis (A-12, A-14) : il manque 10,000 TND, et 30,000 TND payés en trop");
  });
  test("une chute : dix prix, ou un cinquième du catalogue", () => {
    const c = (n: number, total: number): ChuteDePrix => ({ n, total, le: "2027-02-01T10:00:00Z", import: null, commandes: 0 });
    expect(chuteAnormale(c(11, 14))).toBe(true);
    expect(chuteAnormale(c(10, 5000))).toBe(true);
    expect(chuteAnormale(c(3, 15))).toBe(true);
    expect(chuteAnormale(c(3, 16))).toBe(false);
    expect(chuteAnormale(c(2, 2))).toBe(false);
    expect(chuteAnormale(null)).toBe(false);
  });
});

describe("sur la commande", () => {
  const lampe: LignePrixCasse = { article: "Lampe Nour", quantite: 1, paye: 9_600, normal: 120_000, corrige_le: "2027-02-01T10:00:00Z", fichier: "prix.csv" };
  test("chaque article, son prix payé et le bon", () => {
    expect(lis(phraseLignePrix(lampe))).toBe("Lampe Nour : 9,600 TND au lieu de 120,000 TND.");
    expect(lis(phraseLignePrix({ ...lampe, quantite: 2 }))).toBe("Lampe Nour (2 pièces) : 9,600 TND au lieu de 120,000 TND.");
    expect(manqueDesLignes([lampe, { ...lampe, quantite: 2 }])).toBe(331_200);
  });
  test("et maintenant : un petit prix s'honore ou se discute ; un prix trop haut se rend", () => {
    const c = { prenom: "Amel", expediee: false, retrait: false }, cher = { ...lampe, paye: 150_000 };
    expect(phraseSuitePrix([lampe], c)).toBe("La commande garde le petit prix : honorez-la, ou appelez Amel avant de l'expédier.");
    expect(phraseSuitePrix([lampe], { ...c, retrait: true })).toBe("La commande garde le petit prix : honorez-la, ou appelez Amel avant de la remettre.");
    expect(phraseSuitePrix([{ ...lampe, paye: 120_000 }], c)).toBe("La commande garde son prix : honorez-la, ou appelez Amel avant de l'expédier.");
    expect(phraseSuitePrix([lampe], { ...c, expediee: true })).toBe("Le colis est parti à ce prix.");
    expect(lis(phraseSuitePrix([cher], c))).toBe("La commande garde son prix : Amel paierait 30,000 TND de trop. Voyez ensemble avant de l'expédier.");
    expect(lis(phraseSuitePrix([cher], { ...c, retrait: true }))).toContain("avant de la remettre");
    expect(lis(phraseSuitePrix([cher], { ...c, expediee: true }))).toBe("Le colis est parti à ce prix : 30,000 TND de trop, à rendre à Amel.");
  });
});
