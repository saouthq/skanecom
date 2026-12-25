import { describe, expect, test } from "bun:test";
import { lisLignes } from "@/lib/console/import";
import { rapproche, trouveEntete } from "@/lib/console/import-colonnes";
import { litTableur } from "@/lib/console/tableur";
import { catalogueCsv, EXPORTS, tableurCsv, versCsv, type ExportCatalogue } from "@/lib/gestion/export";

/* L'export des données (B8) : un CSV qu'Excel ouvre tel quel en français —
   point-virgule, montants « 189,000 », dates à l'heure de Tunis, BOM UTF-8,
   CRLF, et jamais de formule interprétée par le tableur. */

const BOM = "﻿";
const NBSP = " ";

/** Un lecteur CSV minimal (guillemets doublés, « ; », CRLF) : ce que fait le tableur. */
function lireCsv(texte: string): string[][] {
  expect(texte.startsWith(BOM)).toBe(true);
  const corps = texte.slice(1);
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let cellule = "";
  let entreGuillemets = false;
  for (let i = 0; i < corps.length; i++) {
    const c = corps[i];
    if (entreGuillemets) {
      if (c === '"' && corps[i + 1] === '"') { cellule += '"'; i++; }
      else if (c === '"') entreGuillemets = false;
      else cellule += c;
    } else if (c === '"') entreGuillemets = true;
    else if (c === ";") { ligne.push(cellule); cellule = ""; }
    else if (c === "\r" && corps[i + 1] === "\n") { ligne.push(cellule); lignes.push(ligne); ligne = []; cellule = ""; i++; }
    else cellule += c;
  }
  expect(ligne).toEqual([]);
  expect(cellule).toBe("");
  return lignes;
}

/** La cellule d'une colonne (par sa clé) dans la première ligne de données. */
function cellule(quoi: string, ligne: Record<string, unknown>, cle: string): string {
  const [titres, donnees] = lireCsv(versCsv(quoi, [ligne]));
  const rang = titres.indexOf(EXPORTS[quoi].colonnes.find((c) => c.cle === cle)!.titre);
  expect(rang).toBeGreaterThanOrEqual(0);
  return donnees[rang];
}

describe("EXPORTS — les jeux proposés au téléchargement", () => {
  test("les neuf jeux de l'écran « Vos données » existent, chacun avec un titre et une aide", () => {
    expect(Object.keys(EXPORTS).filter((cle) => !EXPORTS[cle].periode)).toEqual(["commandes", "articles", "clients", "catalogue", "stock", "sav", "lettre", "versements", "reglements"]);
    for (const jeu of Object.values(EXPORTS)) {
      expect(jeu.titre.length).toBeGreaterThan(0);
      expect(jeu.aide.length).toBeGreaterThan(0);
      expect(jeu.colonnes.length).toBeGreaterThan(0);
    }
  });

  test("le registre des factures : une ligne par taux, un avoir en moins, les colonnes vides retirées", () => {
    const l = { date: "2026-12-24", genre: "facture", numero: "FA-2026-0005", commande: "K-1", nom: "Bâtiplus SARL", matricule_fiscal: "7654321B", taux: 19, ht: 55_462, tva: 10_538, ttc: 66_000, tva_le: "2026-12-26" };
    const [titres, facture] = lireCsv(versCsv("factures", [l]));
    expect(titres).toEqual(["Date", "Document", "Numéro", "Commande", "Client", "Matricule fiscal", "TVA (%)", "HT", "Montant de TVA", "TTC", "Livrée ou rendue le (TVA)"]);
    expect(facture).toEqual(["24/12/2026", "Facture", "FA-2026-0005", "K-1", "Bâtiplus SARL", "7654321B", "19", "55,462", "10,538", "66,000", "26/12/2026"]);
    expect(["pas_livree", "annulee", null].map((pourquoi) => cellule("factures", { ...l, tva_le: null, pourquoi }, "tva_le"))).toEqual(["pas encore livrée", "jamais : commande annulée", ""]);
    expect(cellule("factures", { ...l, genre: "avoir", ttc: -66_000, facture: "FA-2026-0005" }, "ttc")).toBe("-66,000");
    expect(cellule("factures", { ...l, timbre: 1_000 }, "timbre")).toBe("1,000");
  });

  test("la TVA du mois : une facture du mois qui n'y compte pas a ses colonnes, et n'ajoute rien à la déclaration (alpha, Nadia N110)", () => {
    const vente = { date: "2027-01-10T10:00:00Z", nature: "vente", numero: "K-1", nom: "Leïla", taux: 19, ht: 100_000, tva: 19_000, ttc: 119_000, paiement: "cod" };
    expect(lireCsv(versCsv("tva", [vente]))[0]).not.toContain("Facture");
    const hors = { date: "2027-01-18T10:00:00Z", nature: "facture_hors", numero: "K-2", nom: "Leïla", facture: "FA-0001", hors_ttc: 338_000, hors_tva: 53_966, compte_le: null, pourquoi: "pas_livree" };
    const [titres, une, deux] = lireCsv(versCsv("tva", [vente, hors]));
    expect(titres.slice(-4)).toEqual(["Facture", "TTC facturé, pas compté ici", "TVA facturée, pas comptée ici", "Comptée le"]);
    expect(une.slice(-4)).toEqual(["", "", "", ""]);
    expect(deux[1]).toBe("Facture du mois, pas comptée ici");
    expect(deux.slice(-4)).toEqual(["FA-0001", "338,000", "53,966", "pas encore livrée"]);
    expect(deux[titres.indexOf("Montant de TVA")]).toBe("");
  });

  test("chaque montant qui change un mois a sa date (alpha, Mourad N098)", () => {
    const c = { numero: "KHE-2027-00009", deduit: 398_000, deduit_le: "2027-01-18T08:20:10Z", rendu: null, rendu_le: null, regle: 3_250_000, regle_le: "2027-01-18" };
    expect(["deduit", "deduit_le", "rendu_le", "regle_le"].map((cle) => cellule("commandes", c, cle))).toEqual(["398,000", "18/01/2027 09:20", "", "18/01/2027"]);
    const rendus = [{ le: "2027-01-28T09:00:00Z", quoi: "rendu", montant: 80_000 }, { le: "2027-02-02T09:00:00Z", quoi: "deduit", montant: 20_000 }];
    expect(cellule("commandes", { ...c, rendus }, "rendus")).toBe("80,000 rendus le 28/01/2027 ; 20,000 déduits le 02/02/2027");
    expect(versCsv("commandes", [{ numero: "K-1" }])).not.toMatch(/Déduit le|En plusieurs fois|Dernier règlement/);
    expect(["rendues_le", "livree_le"].map((cle) => cellule("articles", { rendues_le: "2027-01-28T09:00:00Z", livree_le: "2027-01-04T09:00:00Z" }, cle))).toEqual(["28/01/2027 10:00", "04/01/2027 10:00"]);
    const v = { recu: 240_000, complements: [{ le: "2027-02-08", montant: 40_000 }], frais: 18_000, autres_frais: 8_000, autres_frais_raison: "Retour d'un colis refusé", solde_le: "2027-02-09T09:00:00Z" };
    expect(["complements", "autres_frais", "autres_frais_raison", "solde_le"].map((cle) => cellule("versements", v, cle))).toEqual(["40,000 reçus le 08/02/2027", "8,000", "Retour d'un colis refusé", "09/02/2027 10:00"]);
    expect(versCsv("versements", [{ recu: 1 }])).not.toMatch(/plus tard|autres frais|plus attendu/i);
  });

  test("un règlement reçu : son moyen et le motif de son annulation, en mots", () => {
    const csv = versCsv("reglements", [{ recu_le: "2026-12-23", client: "Bâtiplus SARL", moyen: "cheque", reference: "0012345", commande: "K-1", montant: 56000, recu_en_tout: 100000, annule_motif: "impaye" }]);
    expect(csv).toContain("23/12/2026;Bâtiplus SARL;;Chèque;0012345;K-1;56,000;100,000;");
    expect(csv).toContain(";Revenu impayé");
  });

  // « Total moins rendu 50 », sans rien de rendu à côté : la part déduite de sa dette ne se lisait nulle part.
  test("ce qui s'est déduit de sa dette a sa colonne, à côté de ce qui lui a été rendu", () => {
    const [titres, l] = lireCsv(versCsv("commandes", [{ numero: "K-1", total: 107000, deduit: 27000, rendu: 30000, rendu_le: "2026-12-24", reste: 50000 }]));
    const lu = (t: string) => l[titres.indexOf(t)];
    expect([lu("Déduit de ce qu'il devait"), lu("Rendu au client"), lu("Total, retours en moins")]).toEqual(["27,000", "30,000", "50,000"]);
    expect(lireCsv(versCsv("commandes", [{ numero: "K-1", total: 107000 }]))[0]).not.toContain("Déduit de ce qu'il devait");
    expect(["deduit", "deduit_especes", "deduit_virement", "deduit_avoir", "especes"].map((paiement) => cellule("commandes", { paiement }, "paiement")))
      .toEqual(["Déduit de ce qu'il devait", "Déduit, le reste rendu en espèces", "Déduit, le reste rendu par virement", "Déduit, le reste rendu en avoir", "Rendu en espèces"]);
  });

  test("la TVA, les factures et la caisse d'un mois, le stock d'un jour : chacun depuis son écran, hors de « Vos données »", () => {
    expect(Object.keys(EXPORTS).filter((cle) => EXPORTS[cle].periode)).toEqual(["tva", "factures", "caisse", "stock-au", "inventaire"]);
  });

  test("dans un même jeu, deux colonnes ne lisent jamais la même clé ni ne portent le même titre", () => {
    for (const jeu of Object.values(EXPORTS)) {
      expect(new Set(jeu.colonnes.map((c) => c.cle)).size).toBe(jeu.colonnes.length);
      expect(new Set(jeu.colonnes.map((c) => c.titre)).size).toBe(jeu.colonnes.length);
    }
  });

  test("le SAV dépend de son module, la lettre de son réglage ; les autres sont toujours là, les règlements reçus aussi (une commande payée d'avance)", () => {
    expect(EXPORTS.sav.module).toBe("sav");
    expect(EXPORTS.lettre.reglage).toBe("vitrine.lettre");
    expect([EXPORTS.reglements.reglage, EXPORTS.reglements.titre]).toEqual([undefined, "Règlements reçus"]);
    for (const cle of ["commandes", "articles", "clients", "catalogue", "stock", "versements"]) {
      expect(EXPORTS[cle].module).toBeUndefined();
      expect(EXPORTS[cle].reglage).toBeUndefined();
    }
  });
});

describe("versCsv — la forme du fichier", () => {
  test("le fichier commence par le BOM UTF-8 et chaque ligne finit par CRLF, la dernière comprise", () => {
    const csv = versCsv("articles", [{ numero: "SK-1" }]);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(3);
    expect(csv.replace(/\r\n/g, "")).not.toContain("\n");
  });

  test("la première ligne donne les titres des colonnes, séparés par des points-virgules", () => {
    const [tete] = lireCsv(versCsv("commandes", []));
    expect(tete).toEqual(EXPORTS.commandes.colonnes.filter((c) => !c.si_remplie).map((c) => c.titre));
    expect(versCsv("articles", [])).toBe(`${BOM}Commande;Date;Statut;Produit;Version;Référence;Quantité;Prix unitaire;Total;Payé, remise déduite;Paiement\r\n`);
  });

  test("sans ligne, il reste les titres seuls", () => {
    expect(lireCsv(versCsv("stock", []))).toHaveLength(1);
  });

  test("une ligne de données par enregistrement, dans l'ordre rendu par la base", () => {
    const lignes = lireCsv(versCsv("articles", [{ numero: "SK-2" }, { numero: "SK-1" }, { numero: "SK-3" }]));
    expect(lignes.slice(1).map((l) => l[0])).toEqual(["SK-2", "SK-1", "SK-3"]);
    for (const l of lignes) expect(l).toHaveLength(EXPORTS.articles.colonnes.filter((c) => !c.si_remplie).length);
  });

  test("un taux, une société : la colonne paraît dès qu'une ligne la remplit, pour toutes, et pas avant", () => {
    const [titres, avec, sans] = lireCsv(versCsv("commandes", [{ numero: "SK-1", tva_7: 26371, base_7: 376729, tva_19: null }, { numero: "SK-2", base_7: null }]));
    expect(titres).toContain("TVA 7 %");
    expect(titres).not.toContain("TVA 19 %");
    expect(titres).not.toContain("Matricule fiscal");
    expect(avec[titres.indexOf("TVA 7 %")]).toBe("26,371");
    expect(sans[titres.indexOf("HT à 7 %")]).toBe("");
    expect(sans).toHaveLength(titres.length);
    // Un montant nul est une réponse : la colonne paraît.
    expect(lireCsv(versCsv("commandes", [{ numero: "SK-3", tva: 0 }]))[0]).toContain("TVA");
  });

  test("les accents restent des accents (aucune translittération)", () => {
    expect(cellule("clients", { nom: "Amel Ben Salah — Sfax, Ksar Hellal, Ariana, Béja, Médenine" }, "nom"))
      .toBe("Amel Ben Salah — Sfax, Ksar Hellal, Ariana, Béja, Médenine");
  });
});

describe("versCsv — les valeurs, au format français", () => {
  test("un montant de 189000 millimes s'écrit 189,000", () => {
    expect(cellule("commandes", { total: 189000 }, "total")).toBe("189,000");
  });

  test("les milliers d'un montant sont séparés par une espace insécable : 1 249,000", () => {
    expect(cellule("commandes", { total: 1249000 }, "total")).toBe(`1${NBSP}249,000`);
  });

  test("un montant nul s'écrit 0,000 (et non une cellule vide)", () => {
    expect(cellule("commandes", { remise: 0 }, "remise")).toBe("0,000");
  });

  test("un montant venu de la base en texte (« 7500 ») est lu comme un nombre : 7,500", () => {
    expect(cellule("commandes", { frais_livraison: "7500" }, "frais_livraison")).toBe("7,500");
  });

  test("les millimes ne sont jamais tronqués : 5 millimes s'écrivent 0,005", () => {
    expect(cellule("articles", { prix_unitaire: 5 }, "prix_unitaire")).toBe("0,005");
  });

  test("une date s'écrit à l'heure de Tunis, jour/mois/année heure:minute, sans virgule", () => {
    expect(cellule("commandes", { date: "2026-09-15T13:30:00Z" }, "date")).toBe("15/09/2026 14:30");
  });

  test("une commande passée à 23 h 30 UTC est datée du lendemain à Tunis (00:30)", () => {
    expect(cellule("commandes", { livree_le: "2026-09-15T23:30:00Z" }, "livree_le")).toBe("16/09/2026 00:30");
  });

  test("un horodatage déjà exprimé à l'heure de Tunis garde son heure", () => {
    expect(cellule("clients", { depuis: "2026-01-02T09:05:00+01:00" }, "depuis")).toBe("02/01/2026 09:05");
  });

  test("un jour sans heure (« 2026-09-15 ») s'écrit 15/09/2026, sans décalage de fuseau", () => {
    expect(cellule("versements", { recu_le: "2026-09-15" }, "recu_le")).toBe("15/09/2026");
  });

  test("un jour donné avec une heure tardive reste ce jour-là (seuls ses dix premiers caractères comptent)", () => {
    expect(cellule("versements", { recu_le: "2026-09-15T23:59:00Z" }, "recu_le")).toBe("15/09/2026");
  });

  test("oui/non : vrai s'écrit « oui », faux « non », y compris venus en texte", () => {
    expect(cellule("clients", { compte: true }, "compte")).toBe("oui");
    expect(cellule("clients", { compte: "true" }, "compte")).toBe("oui");
    expect(cellule("clients", { compte: false }, "compte")).toBe("non");
    expect(cellule("clients", { compte: "false" }, "compte")).toBe("non");
    expect(cellule("catalogue", { en_vente: 0 }, "en_vente")).toBe("non");
  });

  test("un nombre nul s'écrit 0 : un stock à zéro n'est pas une cellule vide", () => {
    expect(cellule("catalogue", { stock: 0 }, "stock")).toBe("0");
    expect(cellule("articles", { quantite: 3 }, "quantite")).toBe("3");
  });

  test("une valeur absente, nulle ou vide donne une cellule vide, quel que soit son format", () => {
    for (const v of [null, undefined, ""]) {
      expect(cellule("commandes", { total: v }, "total")).toBe("");
      expect(cellule("commandes", { date: v }, "date")).toBe("");
      expect(cellule("versements", { recu_le: v }, "recu_le")).toBe("");
      expect(cellule("clients", { compte: v }, "compte")).toBe("");
      expect(cellule("commandes", { statut: v }, "statut")).toBe("");
      expect(cellule("commandes", { nom: v }, "nom")).toBe("");
    }
  });
});

describe("versCsv — les codes s'écrivent avec les mots de l'écran", () => {
  test("le comptable lit « Paiement à la livraison », pas « cod »", () => {
    expect(cellule("commandes", { paiement: "cod" }, "paiement")).toBe("Paiement à la livraison");
    expect(cellule("commandes", { paiement: "konnect" }, "paiement")).toBe("En ligne (Konnect)");
    expect(cellule("commandes", { paiement: "flouci" }, "paiement")).toBe("En ligne (Flouci)");
  });

  test("ce qui s'est payé au comptoir ou au retrait le dit : ni livreur, ni livraison (alpha, Mourad N053)", () => {
    const comptoir = { statut: "livree", sur_place: true, mode_livraison: "retrait", paiement: "comptoir" };
    expect(["statut", "mode_livraison", "paiement"].map((c) => cellule("commandes", comptoir, c))).toEqual(["Vendue au comptoir", "Vendue au comptoir", "Payée au comptoir"]);
    const retrait = { statut: "livree", sur_place: false, mode_livraison: "retrait", paiement: "retrait" };
    expect(["statut", "mode_livraison", "paiement"].map((c) => cellule("commandes", retrait, c))).toEqual(["Retirée", "Retrait en magasin", "Payée au retrait"]);
    expect(cellule("commandes", { sur_place: true, statut: "annulee", mode_livraison: "drone" }, "statut")).toBe("Annulée");
    expect(cellule("commandes", { mode_livraison: "drone" }, "mode_livraison")).toBe("drone");
    expect(cellule("tva", { nature: "retour", paiement: "avoir" }, "nature")).toBe("Remboursement");
    expect(cellule("tva", { nature: "retour", paiement: "avoir" }, "paiement")).toBe("Rendu en avoir");
  });

  test("le statut d'une commande : « livree » → Livrée, « recue » → À confirmer", () => {
    expect(cellule("commandes", { statut: "livree" }, "statut")).toBe("Livrée");
    expect(cellule("commandes", { statut: "recue" }, "statut")).toBe("À confirmer");
    expect(cellule("articles", { statut: "a_arbitrer" }, "statut")).toBe("À vérifier");
  });

  test("une commande différée vient de la vitrine, une saisie manuelle de l'équipe", () => {
    expect(cellule("commandes", { origine: "vitrine" }, "origine")).toBe("Vitrine");
    expect(cellule("commandes", { origine: "differee" }, "origine")).toBe("Vitrine");
    expect(cellule("commandes", { origine: "manuelle" }, "origine")).toBe("Saisie par l'équipe");
    expect(cellule("commandes", { origine: "import" }, "origine")).toBe("Import");
  });

  test("le canal, la livraison, le statut du paiement et l'origine d'un refus ont leurs mots", () => {
    expect(cellule("commandes", { canal: "whatsapp" }, "canal")).toBe("WhatsApp");
    expect(cellule("commandes", { canal: "tiktok" }, "canal")).toBe("TikTok");
    expect(cellule("commandes", { mode_livraison: "retrait" }, "mode_livraison")).toBe("Retrait en magasin");
    expect(cellule("commandes", { mode_livraison: "domicile" }, "mode_livraison")).toBe("À domicile");
    expect(cellule("commandes", { statut_paiement: "rembourse" }, "statut_paiement")).toBe("Remboursé");
    expect(cellule("commandes", { statut_paiement: "echoue" }, "statut_paiement")).toBe("Échoué");
    expect(cellule("commandes", { refus_origine: "client" }, "refus_origine")).toBe("Le client a refusé le colis");
    expect(cellule("commandes", { refus_origine: "injoignable" }, "refus_origine")).toBe("Client injoignable à la livraison");
  });

  test("la confiance d'un client, le motif d'un mouvement de stock et le statut d'une demande SAV", () => {
    expect(cellule("clients", { confiance: "surveille" }, "confiance")).toBe("À surveiller");
    expect(cellule("clients", { confiance: "bloque" }, "confiance")).toBe("Bloqué");
    expect(cellule("stock", { motif: "retour_refus" }, "motif")).toBe("Retour (refus à la livraison)");
    expect(cellule("stock", { motif: "correction" }, "motif")).toBe("Inventaire");
    expect(cellule("sav", { statut: "en_cours" }, "statut")).toBe("En cours");
    expect(cellule("sav", { souhait: "remboursement" }, "souhait")).toBe("Un remboursement");
  });

  test("un code que les mots ne connaissent pas passe tel quel, plutôt que de disparaître", () => {
    expect(cellule("commandes", { paiement: "cheque" }, "paiement")).toBe("cheque");
  });
});

describe("versCsv / tableurCsv — une cellule ne casse jamais le tableau", () => {
  test("un point-virgule dans un texte met la cellule entre guillemets", () => {
    const csv = versCsv("commandes", [{ note_client: "Appelez après 18 h; merci" }]);
    expect(csv).toContain(`"Appelez après 18 h; merci"`);
    expect(cellule("commandes", { note_client: "Appelez après 18 h; merci" }, "note_client")).toBe("Appelez après 18 h; merci");
  });

  test("un guillemet est doublé, et la cellule mise entre guillemets", () => {
    const texte = `J'accepte de recevoir "la lettre" de la boutique`;
    expect(versCsv("lettre", [{ consentement: texte }])).toContain(`"J'accepte de recevoir ""la lettre"" de la boutique"`);
    expect(cellule("lettre", { consentement: texte }, "consentement")).toBe(texte);
  });

  test("un retour à la ligne dans une adresse reste dans sa cellule", () => {
    const adresse = "12 rue de la Liberté\nImmeuble B\r\n2e étage";
    expect(cellule("commandes", { adresse }, "adresse")).toBe(adresse);
  });

  test("un texte qui commence par =, +, - ou @ est désamorcé d'une apostrophe (injection de formule)", () => {
    expect(cellule("commandes", { nom: "=HYPERLINK(\"http://x\")" }, "nom")).toBe(`'=HYPERLINK("http://x")`);
    expect(cellule("commandes", { nom: "@SOMME(A1:A9)" }, "nom")).toBe("'@SOMME(A1:A9)");
    expect(cellule("commandes", { nom: "+cmd|' /C calc'!A0" }, "nom")).toBe("'+cmd|' /C calc'!A0");
    expect(cellule("commandes", { nom: "-2+3" }, "nom")).toBe("'-2+3");
    expect(cellule("commandes", { nom: "-" }, "nom")).toBe("'-");
  });

  test("une tabulation ou un retour chariot en tête est aussi désamorcé", () => {
    expect(tableurCsv(["A"], [["\t=1"]])).toBe(`${BOM}A\r\n'\t=1\r\n`);
    expect(tableurCsv(["A"], [["\r=1"]])).toBe(`${BOM}A\r\n"'\r=1"\r\n`);
  });

  test("un téléphone « +216… » n'est pas une formule : il reste tel quel", () => {
    expect(cellule("commandes", { telephone: "+21655666777" }, "telephone")).toBe("+21655666777");
    expect(cellule("commandes", { telephone: "+216 55 666 777" }, "telephone")).toBe("+216 55 666 777");
  });

  test("un mouvement de stock « -2 » reste un nombre négatif, sans apostrophe", () => {
    expect(cellule("stock", { mouvement: -2 }, "mouvement")).toBe("-2");
    expect(cellule("stock", { mouvement: 15 }, "mouvement")).toBe("15");
  });

  test("un nombre décimal signé (« -12,5 », « +1.5 ») n'est pas pris pour une formule", () => {
    expect(tableurCsv(["A", "B"], [["-12,5", "+1.5"]])).toBe(`${BOM}A;B\r\n-12,5;+1.5\r\n`);
  });

  test("désamorcé puis entre guillemets quand la formule contient un séparateur", () => {
    expect(tableurCsv(["A"], [["=1;2"]])).toBe(`${BOM}A\r\n"'=1;2"\r\n`);
  });

  test("un écart de versement positif s'écrit comme un montant", () => {
    expect(cellule("versements", { ecart: 5000 }, "ecart")).toBe("5,000");
  });

  test("un écart négatif (versement manquant) s'écrit « -5,000 » avec un trait d'union, comme le mouvement « -2 », pour que le tableur le lise comme un nombre", () => {
    // Avant : « −5,000 » (U+2212, le signe moins typographique de formateMontant) : Excel le lit comme du texte
    // et la somme de la colonne « Écart » l'ignore.
    expect(cellule("versements", { ecart: -5000 }, "ecart")).toBe("-5,000");
    expect(versCsv("versements", [{ ecart: -5000 }])).not.toContain("−");
  });

  test("un écart négatif à milliers (« -1 249,000 ») reste un nombre, sans apostrophe de désamorçage", () => {
    expect(cellule("versements", { ecart: -1249000 }, "ecart")).toBe(`-1${NBSP}249,000`);
  });

  test("le désamorçage tient toujours : une formule à espace insécable n'est pas prise pour un nombre", () => {
    expect(tableurCsv(["A"], [[`-1${NBSP}A1`]])).toBe(`${BOM}A\r\n'-1${NBSP}A1\r\n`);
  });
});

describe("tableurCsv — un tableau quelconque (console : journal, tableau de bord)", () => {
  test("même format : BOM, points-virgules, CRLF final", () => {
    expect(tableurCsv(["Boutique", "Chiffre (TND)"], [["Maymar", "1 249,000"], ["Dar Alia", "0,000"]]))
      .toBe(`${BOM}Boutique;Chiffre (TND)\r\nMaymar;1 249,000\r\nDar Alia;0,000\r\n`);
  });

  test("sans ligne, il reste les titres", () => {
    expect(tableurCsv(["A", "B"], [])).toBe(`${BOM}A;B\r\n`);
  });

  test("les titres sont protégés comme les cellules", () => {
    expect(tableurCsv(["Note; détail", "=titre"], [])).toBe(`${BOM}"Note; détail";'=titre\r\n`);
  });

  test("une cellule vide reste vide", () => {
    expect(tableurCsv(["A", "B", "C"], [["", "x", ""]])).toBe(`${BOM}A;B;C\r\n;x;\r\n`);
  });
});

describe("catalogueCsv — tout le catalogue, relu par l'import", () => {
  const e: ExportCatalogue = {
    lieux: [{ id: "s", nom: "Magasin Sfax" }, { id: "g", nom: "Dépôt" }],
    axes: [{ cle: "taille", label: "Taille" }, { cle: "couleur", label: "Coloris" }],
    attributs: [{ cle: "puissance", label: "Puissance", unite: "W" }, { cle: "poids", label: "Poids", unite: "kg" }],
    pros: true, achats: true,
    lignes: [
      { reference: "P-1", produit: "Perceuse", rayon: "Outillage > Perceuses", marque: "Bosch", en_vitrine: true, en_vente: true, prix: 1_189_000, prix_barre: null, prix_pro: 1_100_000, prix_achat: 928_500,
        tva: 7, stock: 5, lieux: { s: 5 }, alerte_sous: 2, code_barres: "6191234500016", poids_grammes: 2600, options: {}, caracteristiques: { puissance: "750", poids: 2.6 },
        description: "Mandrin 13 mm ;\nlivrée \"nue\", sans batterie", photos: ["a/1.webp", "a/2.webp"], adresse: "perceuse" },
      { reference: "-G9", produit: "=Gants", rayon: null, marque: null, en_vitrine: false, en_vente: false, prix: 7900, prix_barre: 9000, prix_pro: null, prix_achat: null, tva: null, stock: 12,
        lieux: { s: 4, g: 8 }, alerte_sous: 0, code_barres: null, poids_grammes: null, options: { taille: "9", couleur: "Noir" }, caracteristiques: {}, description: null, photos: [], adresse: "gants" },
    ],
  };
  const csv = catalogueCsv(e, (c) => `https://fichiers.test/${c}`);

  test("une colonne par lieu, par déclinaison, par caractéristique ; les photos en adresses", () => {
    expect(csv.split("\r\n")[0]).toBe("\uFEFFRéférence;Désignation;Rayon;Marque;En vitrine;En vente;PV TTC;Prix barré TTC;Prix pro TTC;PA HT;TVA;Stock à vendre : Magasin Sfax;Stock à vendre : Dépôt;Alerte de stock sous;Code-barres;Poids (g);"
      + "Déclinaison : Taille;Déclinaison : couleur;Caractéristique : Puissance (W);Caractéristique : Poids (kg);Description;Photos (adresses);Adresse de la fiche");
    expect(csv).toContain("https://fichiers.test/a/1.webp https://fichiers.test/a/2.webp");
  });

  test("ce que la boutique n'a pas ne fait pas de colonne", () => {
    const tete = catalogueCsv({ ...e, lieux: [], axes: [], attributs: [], pros: false, achats: false }, (c) => c).split("\r\n")[0];
    expect(tete).toContain("Stock à vendre;");
    expect(tete).not.toMatch(/Prix pro|PA HT|Déclinaison|Caractéristique/);
  });

  test("redonné à l'import : chaque valeur revient à sa place, sans une alerte", () => {
    const tableauLu = litTableur(new TextEncoder().encode(csv));
    const contexte = { attributs: e.attributs.map((a) => ({ ...a, type: "nombre" as const })), lieux: e.lieux };
    expect(trouveEntete(tableauLu)).toBe(0);
    const colonnes = rapproche(tableauLu, 0, contexte);
    expect(colonnes.filter((c) => c.cible === "ignorer").map((c) => c.nom)).toEqual(["Photos (adresses)"]);
    const { lignes, axes, erreurs } = lisLignes(tableauLu, 0, colonnes, contexte.attributs);
    expect(erreurs).toEqual([]);
    expect(axes.map((a) => a.cle)).toEqual(["taille", "couleur"]);
    expect(lignes.flatMap((l) => [...l.erreurs, ...l.alertes])).toEqual([]);
    expect(lignes[0]).toMatchObject({
      reference: "P-1", produit: "Perceuse", adresse: "perceuse", rayon: [{ nom: "Outillage" }, { nom: "Perceuses" }], marque: "Bosch", publie: true, en_vente: true, prix_millimes: 1_189_000,
      prix_barre_millimes: null, prix_pro_millimes: 1_100_000, prix_achat_millimes: 928_500, tva: 7, stock: null, stock_a_vendre: true, stock_lieux: { s: 5, g: 0 }, seuil: 2, code_barres: "6191234500016",
      poids_grammes: 2600, options: {}, caracteristiques: { puissance: "750", poids: "2.6" }, description: "Mandrin 13 mm ;\nlivrée \"nue\", sans batterie",
    });
    expect(lignes[1]).toMatchObject({ reference: "-G9", produit: "=Gants", publie: false, en_vente: false, prix_barre_millimes: 9000, stock_lieux: { s: 4, g: 8 }, seuil: 0, options: { taille: "9", couleur: "Noir" } });
  });
});
