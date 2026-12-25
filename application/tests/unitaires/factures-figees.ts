import type { DocumentFacture } from "@/lib/factures";

/* Les factures gardées par factures-figees.test.ts, telles que la base les a figées, et ce qu'elles doivent donner.
   RIEN ICI NE SE MET À JOUR : on y ajoute (voir l'en-tête du test). */

const KHELIL = { nom: "Khelil Matériaux", raison_sociale: "Khelil Matériaux", forme_juridique: "SARL", adresse: "Route de Gabès km 4, Sfax", matricule_fiscal: "7654321B/A/M/000", rne: "7654321B", email: "contact@khelil.tn", telephone: "74400100" };
const NADIA = { nom: "Chez Nadia", raison_sociale: "Chez Nadia", forme_juridique: null, adresse: "12 rue de Marseille, Tunis", matricule_fiscal: "1234567A", rne: null, email: null, telephone: "+21671000000" };
const PIED = "Règlement par chèque ou virement à Khelil Matériaux S.A.R.L. RIB 08 700 0001. Merci de votre confiance.";
const doc = (d: Partial<DocumentFacture> & Pick<DocumentFacture, "contenu" | "numero" | "total_millimes" | "ht_millimes">): DocumentFacture => ({
  genre: "facture", emise_le: "2027-01-18T08:21:00Z", timbre_millimes: 0, client: d.contenu.client.nom, motif: null, jeton: "a".repeat(64), annulee_par: null, facture: null,
  commande: d.contenu.commande.numero, avoirs: [], jeton_facture: null, ...d,
});

export const DOCUMENTS: Record<string, DocumentFacture> = {
  "ancienne, à échéance, un acompte reçu": doc({
    numero: "FA-2027-0007", emise_le: "2027-02-08T08:30:00Z", total_millimes: 4_330_000, ht_millimes: 3_638_655, timbre_millimes: 1_000,
    contenu: {
      vendeur: KHELIL, client: { societe: true, nom: "Abid Électricité", matricule_fiscal: "2345678D/A/M/000", adresse: "Zone industrielle, Sfax", telephone: "+21698111222" },
      commande: { numero: "KHE-2027-00040", cree_le: "2027-02-08T08:10:00Z", livree_le: "2027-02-08T08:25:00Z", sur_place: false, mode_livraison: "domicile", code_promo: null, echange_de: null },
      lignes: [
        { genre: "article", nom: "Disjoncteur 16 A", detail: "Courbe C", sku: "K7403", quantite: 200, prix_millimes: 21_500, remise_millimes: 0, taux: 19, ht: 3_613_445, ttc: 4_300_000 },
        { genre: "livraison", nom: "Livraison", detail: null, sku: null, quantite: 1, prix_millimes: 30_000, remise_millimes: 0, taux: 19, ht: 25_210, ttc: 30_000 },
      ],
      taux: [{ taux: 19, ttc: 4_330_000, ht: 3_638_655 }],
      paiement: { mode: "echeance", paye: false, paye_par: null, reference: null, reglement: { moyen: "virement", delai: 30, echeance_le: "2027-03-10", regle_millimes: 2_000_000, reste_millimes: 2_330_000 }, par_avoir_millimes: 0, avoir: null },
      mention: PIED,
    },
  }),
  "ancienne, payée, deux taux": doc({
    numero: "FA-2027-0006", emise_le: "2027-02-08T08:12:00Z", total_millimes: 98_500, ht_millimes: 83_917, timbre_millimes: 1_000,
    contenu: {
      vendeur: KHELIL, client: { societe: true, nom: "École Les Oliviers", matricule_fiscal: null, adresse: null, telephone: "+21674222333" },
      commande: { numero: "KHE-2027-00031", cree_le: "2027-01-28T10:00:00Z", livree_le: "2027-02-08T08:00:00Z", sur_place: false, mode_livraison: "domicile", code_promo: "RENTREE", echange_de: null },
      lignes: [
        { genre: "article", nom: "Ampoule LED", detail: null, sku: "AMP-9", quantite: 10, prix_millimes: 9_000, remise_millimes: 4_500, taux: 19, ht: 71_849, ttc: 85_500 },
        { genre: "livraison", nom: "Livraison", detail: null, sku: null, quantite: 1, prix_millimes: 13_000, remise_millimes: 0, taux: 7, ht: 12_150, ttc: 13_000 },
      ],
      taux: [{ taux: 19, ttc: 85_500, ht: 71_849 }, { taux: 7, ttc: 13_000, ht: 12_150 }],
      paiement: { mode: "cod", paye: true, paye_par: null, reference: null, reglement: null, par_avoir_millimes: 0, avoir: null },
      mention: PIED,
    },
  }),
  "ancienne, un échange, sans TVA": doc({
    numero: "FA-2027-0004", total_millimes: 24_900, ht_millimes: 24_900, timbre_millimes: 1_000,
    contenu: {
      vendeur: NADIA, client: { societe: false, nom: "Salma Trabelsi", matricule_fiscal: null, adresse: "5 rue du Lac, 1053 Tunis", telephone: "+21622333444" },
      commande: { numero: "CHE-2027-00021", cree_le: "2027-01-18T08:00:00Z", livree_le: "2027-01-18T08:10:00Z", sur_place: true, mode_livraison: "retrait", code_promo: null, echange_de: "CHE-2027-00014" },
      lignes: [{ genre: "article", nom: "Robe longue", detail: "Bordeaux · 40", sku: "ROB-40", quantite: 1, prix_millimes: 92_900, remise_millimes: 68_000, taux: null, ht: 24_900, ttc: 24_900 }],
      taux: [{ taux: null, ttc: 24_900, ht: 24_900 }],
      paiement: { mode: "cod", paye: true, paye_par: "carte", reference: "0412", reglement: null, par_avoir_millimes: 0, avoir: null },
      mention: null,
    },
  }),
  "ancien avoir, une part rendue": doc({
    numero: "AV-2027-0001", genre: "avoir", total_millimes: 107_000, ht_millimes: 89_916, motif: "Retour du client", facture: "FA-2027-0001", jeton_facture: "b".repeat(64),
    contenu: {
      vendeur: KHELIL, client: { societe: true, nom: "Bâtiplus SARL", matricule_fiscal: "1234567A/M/000", adresse: "Avenue de Carthage, Sfax", telephone: "+21698000001" },
      commande: { numero: "KHE-2026-00001", cree_le: "2026-12-21T09:00:00Z", livree_le: "2026-12-23T11:00:00Z", sur_place: false, mode_livraison: "domicile", code_promo: null, echange_de: null },
      facture: { numero: "FA-2027-0001", emise_le: "2027-01-18T08:13:00Z" },
      lignes: [{ genre: "avoir", nom: "2 × Disjoncteur 16 A (Courbe C)", taux: 19, ht: 89_916, ttc: 107_000 }],
      taux: [{ taux: 19, ttc: 107_000, ht: 89_916 }],
      rendu: { mode: "especes", le: "2027-01-18T08:15:00Z", code: null, deduit_millimes: 27_000 },
      mention: PIED,
    },
  }),
  "timbre à la charge de la boutique, à échéance": doc({
    numero: "FA-2027-0008", emise_le: "2027-03-01T09:00:00Z", total_millimes: 972_000, ht_millimes: 816_807, timbre_millimes: 1_000,
    contenu: {
      regles: { timbre: "boutique", mention: "selon_reglement" },
      vendeur: { ...KHELIL, logo: { chemin: "khelil/marque/logo-1.png", ratio: 3.2, mode: "masque" } }, client: { societe: true, nom: "Bâtiplus SARL", matricule_fiscal: "1234567A/M/000", adresse: "Avenue de Carthage, Sfax", telephone: "+21698000001" },
      commande: { numero: "KHE-2027-00012", cree_le: "2027-01-18T08:10:00Z", livree_le: "2027-01-20T11:00:00Z", sur_place: false, mode_livraison: "domicile", code_promo: null, echange_de: null },
      lignes: [{ genre: "article", nom: "Gaine ICTA", detail: "25 mm", sku: "GAI-25", quantite: 12, prix_millimes: 81_000, remise_millimes: 0, taux: 19, ht: 816_807, ttc: 972_000 }],
      taux: [{ taux: 19, ttc: 972_000, ht: 816_807 }],
      paiement: { mode: "echeance", paye: false, paye_par: null, reference: null, reglement: { moyen: "cheque", delai: 30, echeance_le: "2027-02-19", regle_millimes: 0, reste_millimes: 972_000 }, par_avoir_millimes: 0, avoir: null },
      mention: PIED,
    },
  }),
  "timbre à la charge de la boutique, payée, une part avec un avoir": doc({
    numero: "FA-2027-0009", emise_le: "2027-03-01T09:05:00Z", total_millimes: 338_000, ht_millimes: 284_034, timbre_millimes: 1_000,
    contenu: {
      regles: { timbre: "boutique", mention: "selon_reglement" },
      vendeur: { ...KHELIL, logo: null }, client: { societe: false, nom: "Leïla Ayari", matricule_fiscal: null, adresse: null, telephone: null },
      commande: { numero: "KHE-2027-00050", cree_le: "2027-02-25T08:10:00Z", livree_le: "2027-02-28T11:00:00Z", sur_place: false, mode_livraison: "retrait", code_promo: null, echange_de: null },
      lignes: [{ genre: "article", nom: "Perceuse", detail: null, sku: "PER-1", quantite: 1, prix_millimes: 338_000, remise_millimes: 0, taux: 19, ht: 284_034, ttc: 338_000 }],
      taux: [{ taux: 19, ttc: 338_000, ht: 284_034 }],
      paiement: { mode: "cod", paye: true, paye_par: "especes", reference: null, reglement: null, par_avoir_millimes: 38_000, avoir: "AV-K7Q2" },
      mention: PIED,
    },
  }),
  "sans TVA ni timbre, un échange au magasin": doc({
    numero: "FA-2027-0010", emise_le: "2027-03-01T09:10:00Z", total_millimes: 24_900, ht_millimes: 24_900,
    contenu: {
      regles: { timbre: "boutique", mention: "selon_reglement" },
      vendeur: { ...NADIA, logo: { chemin: "nadia/marque/logo-2.png", ratio: 1.5, mode: "image" } }, client: { societe: false, nom: "Salma Trabelsi", matricule_fiscal: null, adresse: null, telephone: "+21622333444" },
      commande: { numero: "CHE-2027-00070", cree_le: "2027-03-01T08:00:00Z", livree_le: "2027-03-01T08:10:00Z", sur_place: true, mode_livraison: "retrait", code_promo: null, echange_de: "CHE-2027-00014" },
      lignes: [{ genre: "article", nom: "Robe longue", detail: "Bordeaux · 40", sku: "ROB-40", quantite: 1, prix_millimes: 97_900, remise_millimes: 73_000, rendue_millimes: 68_000, taux: null, ht: 24_900, ttc: 24_900 }],
      taux: [{ taux: null, ttc: 24_900, ht: 24_900 }],
      paiement: { mode: "cod", paye: true, paye_par: "carte", reference: "0412", reglement: null, par_avoir_millimes: 0, avoir: null },
      mention: "TVA non applicable, régime forfaitaire. Règlement par virement.",
    },
  }),
  "avoir sans TVA, toute la facture": doc({
    numero: "AV-2027-0004", genre: "avoir", emise_le: "2027-03-01T09:20:00Z", total_millimes: 24_900, ht_millimes: 24_900, motif: "Commande annulée", facture: "FA-2027-0010", jeton_facture: "b".repeat(64),
    contenu: {
      regles: { timbre: "boutique", mention: "selon_reglement" },
      vendeur: { ...NADIA, logo: null }, client: { societe: false, nom: "Salma Trabelsi", matricule_fiscal: null, adresse: null, telephone: "+21622333444" },
      commande: { numero: "CHE-2027-00070", cree_le: "2027-03-01T08:00:00Z", livree_le: null, sur_place: false, mode_livraison: "domicile", code_promo: null, echange_de: null },
      facture: { numero: "FA-2027-0010", emise_le: "2027-03-01T09:10:00Z" },
      lignes: [{ genre: "article", nom: "Robe longue", detail: "Bordeaux · 40", sku: "ROB-40", quantite: 1, prix_millimes: 24_900, remise_millimes: 0, taux: null, ht: 24_900, ttc: 24_900 }],
      taux: [{ taux: null, ttc: 24_900, ht: 24_900 }],
      rendu: { mode: "avoir", le: "2027-03-01T09:18:00Z", code: "AV-X2", deduit_millimes: 0 },
      mention: "TVA non applicable, régime forfaitaire. Règlement par virement.",
    },
  }),
};

export const RENDUS: Record<string, { feuille: string; courriel: string; message: string }> = {
  "ancienne, à échéance, un acompte reçu": {
    feuille: `
[Khelil Matériaux : logo-d-aujourd-hui.png]
Khelil Matériaux, SARL
Route de Gabès km 4, Sfax
+216 74 400 100
contact@khelil.tn
Matricule fiscal : 7654321B/A/M/000
Facture
FA-2027-0007
Le 8 février 2027
Commande KHE-2027-00040 du 8 février 2027
Livrée le 8 février 2027
Client
Abid Électricité
Matricule fiscal : 2345678D/A/M/000
Zone industrielle, Sfax
+216 98 111 222
Désignation | Qté | Prix unit. TTC | TVA | Total HT | Total TTC
Disjoncteur 16 A / Courbe C · K7403 / 200 × 21,500 · TVA 19 % · Total HT 3 613,445 | 200 | 21,500 | 19 % | 3 613,445 | 4 300,000
Livraison / 1 × 30,000 · TVA 19 % · Total HT 25,210 | 1 | 30,000 | 19 % | 25,210 | 30,000
Total HT | 3 638,655 TND
TVA 19 % sur 3 638,655 | 691,345 TND
Total TTC | 4 330,000 TND
Timbre fiscal | 1,000 TND
Total avec le timbre | 4 331,000 TND
Arrêtée la présente facture à la somme de : quatre mille trois cent trente et un dinars.
Reste 2 331,000 TND à régler par virement, avant le 10 mars 2027.
Règlement par chèque ou virement à Khelil Matériaux S.A.R.L. RIB 08 700 0001. Merci de votre confiance.
Montants en dinars tunisiens (TND).
Cachet et signature`,
    courriel: `
Votre facture FA-2027-0007 — Khelil Matériaux
Khelil Matériaux

Votre facture

Voici la facture FA-2027-0007 de votre commande KHE-2027-00040. Le bouton l'ouvre en entier : vous pouvez l'imprimer ou l'enregistrer en PDF.

200 × Disjoncteur 16 A (Courbe C) — 4 300,000 TND
1 × Livraison — 30,000 TND
Timbre fiscal : 1,000 TND
Total avec le timbre : 4 331,000 TND`,
    message: "4 331,000 TND",
  },
  "ancienne, payée, deux taux": {
    feuille: `
[Khelil Matériaux : logo-d-aujourd-hui.png]
Khelil Matériaux, SARL
Route de Gabès km 4, Sfax
+216 74 400 100
contact@khelil.tn
Matricule fiscal : 7654321B/A/M/000
Facture
FA-2027-0006
Le 8 février 2027
Commande KHE-2027-00031 du 28 janvier 2027
Livrée le 8 février 2027
Client
École Les Oliviers
+216 74 222 333
Désignation | Qté | Prix unit. TTC | TVA | Total HT | Total TTC
Ampoule LED / AMP-9 · remise 4,500 / 10 × 9,000 · TVA 19 % · Total HT 71,849 | 10 | 9,000 | 19 % | 71,849 | 85,500
Livraison / 1 × 13,000 · TVA 7 % · Total HT 12,150 | 1 | 13,000 | 7 % | 12,150 | 13,000
Total HT | 83,917 TND
TVA 19 % sur 71,849 | 13,651 TND
TVA 7 % sur 12,150 | 0,850 TND
Total TTC | 98,500 TND
Timbre fiscal | 1,000 TND
Total avec le timbre | 99,500 TND
Arrêtée la présente facture à la somme de : quatre-vingt-dix-neuf dinars et cinq cents millimes.
Payée à la livraison.
Remise du code RENTREE.
Règlement par chèque ou virement à Khelil Matériaux S.A.R.L. RIB 08 700 0001. Merci de votre confiance.
Montants en dinars tunisiens (TND).
Cachet et signature`,
    courriel: `
Votre facture FA-2027-0006 — Khelil Matériaux
Khelil Matériaux

Votre facture

Voici la facture FA-2027-0006 de votre commande KHE-2027-00031. Le bouton l'ouvre en entier : vous pouvez l'imprimer ou l'enregistrer en PDF.

10 × Ampoule LED — 85,500 TND
1 × Livraison — 13,000 TND
Timbre fiscal : 1,000 TND
Total avec le timbre : 99,500 TND`,
    message: "99,500 TND",
  },
  "ancienne, un échange, sans TVA": {
    feuille: `
[Chez Nadia : logo-d-aujourd-hui.png]
12 rue de Marseille, Tunis
+216 71 000 000
Matricule fiscal : 1234567A
Facture
FA-2027-0004
Le 18 janvier 2027
Vente CHE-2027-00021 du 18 janvier 2027
Client
Salma Trabelsi
5 rue du Lac, 1053 Tunis
+216 22 333 444
Désignation | Qté | Prix unitaire | Total
Robe longue / Bordeaux · 40 · ROB-40 · remise 68,000 / 1 × 92,900 | 1 | 92,900 | 24,900
Total | 24,900 TND
Timbre fiscal | 1,000 TND
Total avec le timbre | 25,900 TND
Arrêtée la présente facture à la somme de : vingt-cinq dinars et neuf cents millimes.
Payée au magasin, par carte (0412).
Échange de la commande CHE-2027-00014 : la pièce rendue est déduite.
Montants en dinars tunisiens (TND).
Cachet et signature`,
    courriel: `
Votre facture FA-2027-0004 — Khelil Matériaux
Khelil Matériaux

Votre facture

Bonjour Walid Gharbi, voici la facture FA-2027-0004 de votre commande CHE-2027-00021. Le bouton l'ouvre en entier : vous pouvez l'imprimer ou l'enregistrer en PDF.

1 × Robe longue (Bordeaux · 40) — 24,900 TND
Timbre fiscal : 1,000 TND
Total avec le timbre : 25,900 TND`,
    message: "25,900 TND",
  },
  "ancien avoir, une part rendue": {
    feuille: `
[Khelil Matériaux : logo-d-aujourd-hui.png]
Khelil Matériaux, SARL
Route de Gabès km 4, Sfax
+216 74 400 100
contact@khelil.tn
Matricule fiscal : 7654321B/A/M/000
Avoir
AV-2027-0001
Le 18 janvier 2027
Sur la facture FA-2027-0001 du 18 janvier 2027
Commande KHE-2026-00001 du 21 décembre 2026
Livrée le 23 décembre 2026
Client
Bâtiplus SARL
Matricule fiscal : 1234567A/M/000
Avenue de Carthage, Sfax
+216 98 000 001
Motif : Retour du client.
Désignation | TVA | Total HT | Total TTC
2 × Disjoncteur 16 A (Courbe C) / TVA 19 % · Total HT 89,916 | 19 % | 89,916 | 107,000
Total HT | 89,916 TND
TVA 19 % sur 89,916 | 17,084 TND
Total de l'avoir | 107,000 TND
Arrêté le présent avoir à la somme de : cent sept dinars.
27,000 TND déduits de ce qui restait à régler. 80,000 TND rendus en espèces le 18 janvier 2027.
Règlement par chèque ou virement à Khelil Matériaux S.A.R.L. RIB 08 700 0001. Merci de votre confiance.
Montants en dinars tunisiens (TND).
Cachet et signature`,
    courriel: `
Votre avoir AV-2027-0001 — Khelil Matériaux
Khelil Matériaux

Votre avoir

Voici l'avoir AV-2027-0001 de votre commande KHE-2026-00001. Le bouton l'ouvre en entier : vous pouvez l'imprimer ou l'enregistrer en PDF.

2 × Disjoncteur 16 A (Courbe C) — 107,000 TND
Total TTC : 107,000 TND`,
    message: "107,000 TND",
  },
  "timbre à la charge de la boutique, à échéance": {
    feuille: `
[Khelil Matériaux : logo-1.png, en noir]
Khelil Matériaux, SARL
Route de Gabès km 4, Sfax
+216 74 400 100
contact@khelil.tn
Matricule fiscal : 7654321B/A/M/000
Facture
FA-2027-0008
Le 1er mars 2027
Commande KHE-2027-00012 du 18 janvier 2027
Livrée le 20 janvier 2027
Client
Bâtiplus SARL
Matricule fiscal : 1234567A/M/000
Avenue de Carthage, Sfax
+216 98 000 001
Désignation | Qté | Prix unit. TTC | TVA | Total HT | Total TTC
Gaine ICTA / 25 mm · GAI-25 / 12 × 81,000 · TVA 19 % · Total HT 816,807 | 12 | 81,000 | 19 % | 816,807 | 972,000
Total HT | 816,807 TND
TVA 19 % sur 816,807 | 155,193 TND
Total TTC | 972,000 TND
Timbre fiscal, à notre charge | 1,000 TND
Net à payer | 972,000 TND
Arrêtée la présente facture à la somme de : neuf cent soixante-douze dinars.
À régler par chèque, avant le 19 février 2027.
Règlement par chèque ou virement à Khelil Matériaux S.A.R.L. RIB 08 700 0001. Merci de votre confiance.
Montants en dinars tunisiens (TND).
Cachet et signature`,
    courriel: `
Votre facture FA-2027-0008 — Khelil Matériaux
Khelil Matériaux

Votre facture

Voici la facture FA-2027-0008 de votre commande KHE-2027-00012. Le bouton l'ouvre en entier : vous pouvez l'imprimer ou l'enregistrer en PDF.

12 × Gaine ICTA (25 mm) — 972,000 TND
Timbre fiscal, à notre charge : 1,000 TND
Net à payer : 972,000 TND`,
    message: "972,000 TND",
  },
  "timbre à la charge de la boutique, payée, une part avec un avoir": {
    feuille: `
Khelil Matériaux
Khelil Matériaux, SARL
Route de Gabès km 4, Sfax
+216 74 400 100
contact@khelil.tn
Matricule fiscal : 7654321B/A/M/000
Facture
FA-2027-0009
Le 1er mars 2027
Commande KHE-2027-00050 du 25 février 2027
Retirée le 28 février 2027
Client
Leïla Ayari
Désignation | Qté | Prix unit. TTC | TVA | Total HT | Total TTC
Perceuse / PER-1 / 1 × 338,000 · TVA 19 % · Total HT 284,034 | 1 | 338,000 | 19 % | 284,034 | 338,000
Total HT | 284,034 TND
TVA 19 % sur 284,034 | 53,966 TND
Total TTC | 338,000 TND
Timbre fiscal, à notre charge | 1,000 TND
Net à payer | 338,000 TND
Arrêtée la présente facture à la somme de : trois cent trente-huit dinars.
38,000 TND réglés avec un avoir (AV-K7Q2). Payée au retrait, en espèces.
Merci de votre confiance.
Montants en dinars tunisiens (TND).
Cachet et signature`,
    courriel: `
Votre facture FA-2027-0009 — Khelil Matériaux
Khelil Matériaux

Votre facture

Bonjour Walid Gharbi, voici la facture FA-2027-0009 de votre commande KHE-2027-00050. Le bouton l'ouvre en entier : vous pouvez l'imprimer ou l'enregistrer en PDF.

1 × Perceuse — 338,000 TND
Timbre fiscal, à notre charge : 1,000 TND
Net à payer : 338,000 TND`,
    message: "338,000 TND",
  },
  "sans TVA ni timbre, un échange au magasin": {
    feuille: `
[Chez Nadia : logo-2.png]
12 rue de Marseille, Tunis
+216 71 000 000
Matricule fiscal : 1234567A
Facture
FA-2027-0010
Le 1er mars 2027
Vente CHE-2027-00070 du 1er mars 2027
Client
Salma Trabelsi
+216 22 333 444
Désignation | Qté | Prix unitaire | Total
Robe longue / Bordeaux · 40 · ROB-40 · pièce rendue déduite 68,000 · remise 5,000 / 1 × 97,900 | 1 | 97,900 | 24,900
Total | 24,900 TND
Arrêtée la présente facture à la somme de : vingt-quatre dinars et neuf cents millimes.
Payée au magasin, par carte (0412).
Échange de la commande CHE-2027-00014 : la pièce rendue est déduite.
TVA non applicable, régime forfaitaire.
Montants en dinars tunisiens (TND).
Cachet et signature`,
    courriel: `
Votre facture FA-2027-0010 — Khelil Matériaux
Khelil Matériaux

Votre facture

Bonjour Walid Gharbi, voici la facture FA-2027-0010 de votre commande CHE-2027-00070. Le bouton l'ouvre en entier : vous pouvez l'imprimer ou l'enregistrer en PDF.

1 × Robe longue (Bordeaux · 40) — 24,900 TND
Total : 24,900 TND`,
    message: "24,900 TND",
  },
  "avoir sans TVA, toute la facture": {
    feuille: `
Chez Nadia
12 rue de Marseille, Tunis
+216 71 000 000
Matricule fiscal : 1234567A
Avoir
AV-2027-0004
Le 1er mars 2027
Sur la facture FA-2027-0010 du 1er mars 2027
Commande CHE-2027-00070 du 1er mars 2027
Client
Salma Trabelsi
+216 22 333 444
Motif : Commande annulée.
Désignation | Qté | Prix unitaire | Total
Robe longue / Bordeaux · 40 · ROB-40 / 1 × 24,900 | 1 | 24,900 | 24,900
Total de l'avoir | 24,900 TND
Arrêté le présent avoir à la somme de : vingt-quatre dinars et neuf cents millimes.
Remis en avoir (AV-X2) le 1er mars 2027.
TVA non applicable, régime forfaitaire.
Montants en dinars tunisiens (TND).
Cachet et signature`,
    courriel: `
Votre avoir AV-2027-0004 — Khelil Matériaux
Khelil Matériaux

Votre avoir

Bonjour Walid Gharbi, voici l'avoir AV-2027-0004 de votre commande CHE-2027-00070. Le bouton l'ouvre en entier : vous pouvez l'imprimer ou l'enregistrer en PDF.

1 × Robe longue (Bordeaux · 40) — 24,900 TND
Total : 24,900 TND`,
    message: "24,900 TND",
  },
};
