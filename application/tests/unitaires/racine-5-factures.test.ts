import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FeuilleFacture } from "@/components/FeuilleFacture";
import { montantEnLettres, nombreEnLettres } from "@/lib/en-lettres";
import { JETON_FACTURE, NUMERO_FACTURE, jourFacture, lienFacture, mentionDite, netAPayer, oteDeLaLigne, phrasePaiement, phraseRendu, reglementDepuis, sansTva, timbreEnPlus, type ContenuFacture, type DocumentFacture, type PaiementFacture } from "@/lib/factures";
import { ceQuiManque, ditTimbre, ditTimbres, messageFacture, timbreCompris } from "@/lib/gestion/factures";
import { t } from "@/lib/i18n";
import { cheminSansCle, pagePrivee } from "@/lib/page-privee";
import { documentsOuvrables, phraseFacture, type DocumentDit } from "@/lib/suites";

/* La facture simple (migration …_facture_simple) : ce que la feuille, l'e-mail et le compte en disent. */
const clair = (x: string | null) => (x ?? "").replace(/[\u00a0\u202f]/g, " ");
const JETON = "b".repeat(64);

/* Imprimée sur plusieurs pages, la feuille en grille écrivait le total par-dessus la dernière ligne ; et la barre
   promotionnelle de la « technique » sortait au-dessus du nom de la boutique (facture simple relue, 24/12). */
describe("la feuille imprimée", () => {
  const impression = (nom: string) => {
    const css = readFileSync(new URL(`../../src/app/${nom}.css`, import.meta.url), "utf8");
    return css.slice(css.indexOf("@media print"));
  };
  test("en blocs, jamais en grille, au backoffice comme sur le lien du client", () => {
    expect(impression("feuille-devis")).toContain(".fd { display: block;");
    expect(impression("feuille-devis")).toContain(".fd > :not(:first-child) { margin-block-start: 6mm; }");
    expect(impression("devis-lien")).toContain(".dl-page { display: block; }");
  });
  test("aucune barre de la boutique autour", () => {
    for (const barre of [".ed-annonce", ".te-utilitaire", ".barre-onglets", ".barre-comparaison", ".commande-retrouvee"]) expect(impression("devis-lien")).toContain(barre);
  });
});

/* Le RIB et le délai de paiement s'imprimaient sur l'avoir, où le client n'a rien à payer (mourad R2) ; et la pièce
   rendue d'un échange s'y lisait « remise » (nadia N101). */
describe("la feuille d'une facture, et de son avoir", () => {
  const EXONEREE = "TVA non applicable, régime forfaitaire.";
  const MENTION = `${EXONEREE} Règlement par virement, RIB 08 000 0000000000000 00`;
  const feuille = (genre: "facture" | "avoir", taux: number | null, echange_de: string | null = null) => clair(renderToStaticMarkup(createElement(FeuilleFacture, { d: {
    numero: "FA-2026-0001", genre, emise_le: "2026-12-24T10:00:00Z", total_millimes: 24_900, ht_millimes: 20_924, timbre_millimes: 0, client: "Ines", motif: null, jeton: JETON, annulee_par: null, facture: null,
    commande: "DAR-2", avoirs: [], jeton_facture: null,
    contenu: {
      regles: { timbre: "boutique", mention: "selon_reglement" },
      vendeur: { nom: "Dar", raison_sociale: "Dar SARL", adresse: "Tunis", matricule_fiscal: "1234567A/M/000" }, client: { societe: false, nom: "Ines", matricule_fiscal: null, adresse: null, telephone: null },
      commande: { numero: "DAR-2", cree_le: "2026-12-24T10:00:00Z", livree_le: null, sur_place: true, mode_livraison: "retrait", echange_de },
      lignes: [{ genre: genre === "avoir" ? "avoir" : "article", nom: "Bottes", quantite: 1, prix_millimes: 92_900, remise_millimes: genre === "avoir" ? 0 : 68_000, ...(echange_de ? { rendue_millimes: 68_000 } : {}), taux, ht: 20_924, ttc: 24_900 }],
      taux: [{ taux, ttc: 24_900, ht: 20_924 }], mention: MENTION, rendu: null,
    } } satisfies DocumentFacture })));
  test("la mention se lit sur la facture, pas sur l'avoir", () => {
    expect(feuille("facture", 19)).toContain(MENTION);
    expect(feuille("avoir", 19)).not.toContain("RIB");
  });
  test("sauf sans TVA : elle dit pourquoi, et l'avoir le dit aussi, sans le RIB", () => {
    expect(feuille("avoir", null)).toContain(EXONEREE);
    expect(feuille("avoir", null)).not.toContain("RIB");
  });
  test("un échange : la pièce rendue est déduite, ce n'est pas une remise", () => {
    expect(feuille("facture", 19, "DAR-1")).toContain("pièce rendue déduite 68,000");
    expect(feuille("facture", 19, "DAR-1")).not.toContain("remise 68,000");
    expect(feuille("facture", 19)).toContain("remise 68,000");
  });
});

describe("un montant en toutes lettres", () => {
  test("l'orthographe d'usage : et un, soixante et onze, quatre-vingts, deux cents, mille", () => {
    const dits: [number, string][] = [
      [0, "zéro"], [1, "un"], [16, "seize"], [17, "dix-sept"], [21, "vingt et un"], [30, "trente"], [42, "quarante-deux"], [61, "soixante et un"], [70, "soixante-dix"], [71, "soixante et onze"],
      [77, "soixante-dix-sept"], [80, "quatre-vingts"], [81, "quatre-vingt-un"], [91, "quatre-vingt-onze"], [99, "quatre-vingt-dix-neuf"], [100, "cent"], [101, "cent un"], [180, "cent quatre-vingts"],
      [200, "deux cents"], [203, "deux cent trois"], [1000, "mille"], [1001, "mille un"], [1200, "mille deux cents"], [2000, "deux mille"], [80_000, "quatre-vingt mille"], [200_000, "deux cent mille"],
      [380_400, "trois cent quatre-vingt mille quatre cents"], [1_000_000, "un million"], [2_300_071, "deux millions trois cent mille soixante et onze"],
    ];
    for (const [n, mots] of dits) expect(nombreEnLettres(n)).toBe(mots);
  });
  test("dinars et millimes : le singulier, rien de trop", () => {
    expect(montantEnLettres(193_300)).toBe("cent quatre-vingt-treize dinars et trois cents millimes");
    expect(montantEnLettres(67_000)).toBe("soixante-sept dinars");
    expect(montantEnLettres(1_001)).toBe("un dinar et un millime");
    expect(montantEnLettres(250)).toBe("deux cent cinquante millimes");
    expect(montantEnLettres(0)).toBe("zéro dinar");
    expect(montantEnLettres(1_000_000_000)).toBe("un million de dinars");
  });
});

const contenu = (paiement: Partial<PaiementFacture> | null, commande: Partial<ContenuFacture["commande"]> = {}): ContenuFacture => ({
  vendeur: { nom: "Dar Ayadi", raison_sociale: "Dar Ayadi SUARL", adresse: "3 rue de Rome, Tunis", matricule_fiscal: "1234567A" },
  client: { societe: false, nom: "Leïla Ayari", matricule_fiscal: null, adresse: null, telephone: null },
  commande: { numero: "DAR-1", cree_le: "2026-12-20T10:00:00Z", livree_le: null, sur_place: false, mode_livraison: "domicile", ...commande },
  lignes: [], taux: [{ taux: null, ttc: 67_000, ht: 67_000 }],
  ...(paiement ? { paiement: { mode: "cod", paye: false, paye_par: null, reference: null, reglement: null, par_avoir_millimes: 0, avoir: null, ...paiement } } : {}),
});
const paie = (...a: Parameters<typeof contenu>) => clair(phrasePaiement({ contenu: contenu(...a), total_millimes: 67_000, timbre_millimes: 0 }));

describe("ce que la facture dit du paiement", () => {
  test("à la livraison, au retrait, au magasin, en ligne", () => {
    expect(paie({})).toBe("À payer à la livraison, en espèces.");
    expect(paie({ paye: true })).toBe("Payée à la livraison.");
    expect(paie({}, { mode_livraison: "retrait" })).toBe("À payer au retrait.");
    expect(paie({ paye: true, paye_par: "carte" }, { mode_livraison: "retrait" })).toStartWith("Payée au retrait, ");
    expect(paie({ paye: true, paye_par: "especes" }, { sur_place: true, mode_livraison: "retrait" })).toStartWith("Payée au magasin, ");
    expect(paie({ mode: "konnect", paye: true })).toBe("Payée en ligne.");
    expect(paie({ mode: "konnect" })).toBe("À payer en ligne.");
  });
  // La facture de l'école disait « Payée à la livraison » et, dessous, « Règlement par chèque ou virement » (alpha, clients N078).
  test("la phrase au bas ne redit pas comment la payer quand elle l'est", () => {
    const RIB = "Règlement par chèque ou virement à Khelil Matériaux S.A.R.L. BIAT Sfax, RIB 08 700 0001 (essai).";
    const bas = (mention: string | null, ...a: Parameters<typeof contenu>) => mentionDite({ genre: "facture", total_millimes: 67_000, contenu: { ...contenu(...a), regles: { mention: "selon_reglement" }, mention } });
    const reglement = { moyen: "virement" as const, delai: 30, echeance_le: "2027-01-20" };
    // Reste à payer : elle dit comment.
    for (const p of [{}, { mode: "konnect" }, { reglement }, { reglement: { ...reglement, reste_millimes: 7_000 } }, null]) expect(bas(RIB, p)).toBe(RIB);
    // Payée, soldée, ou vendue au magasin.
    for (const p of [{ paye: true }, { mode: "konnect", paye: true }, { reglement, paye: true }, { reglement: { ...reglement, reste_millimes: 0 } }, { par_avoir_millimes: 67_000, avoir: "AV12" }]) expect(bas(RIB, p)).toBeNull();
    expect(bas(RIB, {}, { sur_place: true })).toBeNull();
    // Le reste s'y lit toujours : un merci, un régime fiscal, une pénalité, et le M. d'un nom ne coupe pas sa phrase.
    expect(bas(`Merci de votre confiance. ${RIB}`, { paye: true })).toBe("Merci de votre confiance.");
    expect(bas("Exonérée de TVA. Paiement à 30 jours.\nÀ régler à M. Khelil.\nÀ bientôt !", { paye: true })).toBe("Exonérée de TVA. À bientôt !");
    for (const x of ["TVA payée par virement au Trésor.", "Tout retard de paiement par chèque est facturé.", "Nos conditions de paiement sont affichées au magasin.", "Paiements comptants acceptés."]) expect(bas(x, { paye: true })).toBe(x);
    // Comment la boutique rend l'argent : ça ne sert qu'une fois payée.
    for (const x of ["Les remboursements se font par virement sous 14 jours.", "Article remboursé par chèque.", "Garantie 1 an : gardez le reçu du chèque."]) expect(bas(`${RIB} ${x}`, { paye: true })).toBe(x);
    expect(bas("  ", { paye: true })).toBeNull();
    expect(bas(null, {})).toBeNull();
  });
  test("à échéance ; réglée depuis", () => {
    const reglement = { moyen: "virement" as const, delai: 30, echeance_le: "2027-01-20" };
    expect(paie({ reglement })).toBe("À régler par virement, avant le 20 janvier 2027.");
    expect(paie({ reglement, paye: true })).toBe("Réglée par virement.");
    // Rapportée avant la facture, sa part en avoir rendue : elle demandait encore le reste (relecture de la facture simple).
    expect(paie({ reglement: { ...reglement, reste_millimes: 0 }, par_avoir_millimes: 20_000, avoir: "AV12" })).toBe("20,000 TND réglés avec un avoir (AV12). Rien ne reste à régler.");
    expect(paie({ reglement: { ...reglement, reste_millimes: 67_000 } })).toBe("À régler par virement, avant le 20 janvier 2027.");
  });
  // Faite après un retour : elle disait « Réglée par virement » pour 107 dinars quand 80 étaient entrés, et « Reste 67 » pour 37.
  test("une pièce rapportée avant la facture : ce qui est déjà déduit n'est plus à régler", () => {
    const r = (regle_millimes: number, reste_millimes: number) => ({ moyen: "virement" as const, delai: 30, echeance_le: "2027-01-20", regle_millimes, reste_millimes });
    expect(paie({ paye: true, reglement: r(40_000, 0) })).toBe("40,000 TND réglés par virement, le reste déduit.");
    expect(paie({ paye: true, reglement: r(67_000, 0) })).toBe("Réglée par virement.");
    expect(paie({ reglement: r(0, 0) })).toBe("Rien ne reste à régler.");
    expect(paie({ reglement: r(20_000, 47_000) })).toBe("Reste 47,000 TND à régler par virement, avant le 20 janvier 2027.");
    expect(paie({ reglement: r(20_000, 17_000) })).toBe("Reste 17,000 TND à régler par virement, avant le 20 janvier 2027, 30,000 TND déjà déduits.");
    expect(paie({ reglement: r(0, 37_000) })).toBe("Reste 37,000 TND à régler par virement, avant le 20 janvier 2027, 30,000 TND déjà déduits.");
  });
  test("un avoir en paie une partie, ou tout", () => {
    expect(paie({ paye: true, par_avoir_millimes: 20_000, avoir: "AV12" })).toBe("20,000 TND réglés avec un avoir (AV12). Payée à la livraison.");
    expect(paie({ par_avoir_millimes: 67_000 })).toBe("67,000 TND réglés avec un avoir.");
    expect(phrasePaiement({ contenu: contenu(null), total_millimes: 67_000, timbre_millimes: 0 })).toBeNull();
  });
  test("un échange : la pièce rendue n'est pas une remise, un écart offert en est une", () => {
    expect(oteDeLaLigne({ remise_millimes: 92_900, rendue_millimes: 68_000 })).toEqual({ rendue: 68_000, remise: 24_900 });
    // Faite avant qu'on les sépare, elle disait « remise » : elle le dit toujours ; une vente ordinaire ; rien d'ôté.
    expect(oteDeLaLigne({ remise_millimes: 68_000 })).toEqual({ rendue: 0, remise: 68_000 });
    expect(oteDeLaLigne({})).toEqual({ rendue: 0, remise: 0 });
  });
  // Le 18 janvier elle disait 339,000 ; le 1er mars, 338,000, sous le même numéro (alpha, Nadia N112).
  test("le timbre : en plus sur une facture d'avant, à la charge de la boutique ensuite", () => {
    const d = { total_millimes: 338_000, timbre_millimes: 1_000 }, regles = { timbre: "boutique" as const };
    expect([timbreEnPlus(d), netAPayer(d)]).toEqual([1_000, 339_000]);
    expect([timbreEnPlus({ ...d, regles }), netAPayer({ ...d, regles })]).toEqual([0, 338_000]);
    expect(netAPayer({ ...d, contenu: { regles } })).toBe(338_000);
    // Dans le journal, et dans le résumé du mois.
    expect([ditTimbre(d), ditTimbre({ ...d, regles }), ditTimbre({ timbre_millimes: 0 })].map((x) => x && clair(x))).toEqual(["+ 1,000 TND de timbre", "timbre 1,000 TND", null]);
    const mois = (timbre_millimes: number, timbre_en_plus_millimes?: number) => clair(ditTimbres({ timbre_millimes, timbre_en_plus_millimes }));
    expect(mois(3_000)).toBe("Timbres fiscaux, à votre charge : 3,000 TND.");
    expect(mois(3_000, 3_000)).toBe("Timbres demandés en plus à vos clients : 3,000 TND.");
    expect(mois(5_000, 3_000)).toBe("Timbres fiscaux : 2,000 TND à votre charge, 3,000 TND demandés en plus à vos clients.");
    expect(ditTimbres({ timbre_millimes: 0 })).toBeNull();
  });
  test("où en est son règlement aujourd'hui : à côté de la feuille, et seulement s'il a changé", () => {
    const r = { moyen: "cheque" as const, delai: 30, echeance_le: null, regle_millimes: 0, reste_millimes: 67_000 };
    const depuis = (c: ContenuFacture, aujourdhui: DocumentFacture["aujourdhui"], o: Partial<DocumentFacture> = {}) =>
      clair(reglementDepuis({ genre: "facture", annulee_par: null, contenu: c, total_millimes: 67_000, timbre_millimes: 0, aujourdhui, ...o })) || null;
    // Faite avant la livraison : l'échéance est tombée depuis ; un acompte ; réglée.
    expect(depuis(contenu({ reglement: r }), { payee: false, reglement: { ...r, echeance_le: "2027-02-19" } })).toBe("à régler par chèque, avant le 19 février 2027");
    expect(depuis(contenu({ reglement: r }), { payee: false, reglement: { ...r, echeance_le: "2027-02-19", regle_millimes: 20_000, reste_millimes: 47_000 } })).toBe("reste 47,000 TND à régler par chèque, avant le 19 février 2027");
    expect(depuis(contenu({ reglement: r }), { payee: true, reglement: { ...r, regle_millimes: 67_000, reste_millimes: 0 } })).toBe("réglée par chèque");
    // Rien de neuf ; payée à la porte ; un avoir ; annulée ; la feuille la disait déjà payée ; l'ancienne base ne le dit pas.
    expect(depuis(contenu({ reglement: r }), { payee: false, reglement: r })).toBeNull();
    expect(depuis(contenu({}), { payee: true, reglement: null })).toBe("payée");
    expect(depuis(contenu({}), { payee: false, reglement: null })).toBeNull();
    expect(depuis(contenu({}), { payee: true, reglement: null }, { genre: "avoir" })).toBeNull();
    expect(depuis(contenu({}), { payee: true, reglement: null }, { annulee_par: "AV-1" })).toBeNull();
    expect(depuis(contenu({ paye: true }), { payee: true, reglement: null })).toBeNull();
    expect(depuis(contenu({ paye: true, reglement: r }), { payee: true, reglement: { ...r, regle_millimes: 67_000, reste_millimes: 0 } })).toBeNull();
    expect(depuis(contenu({}), undefined)).toBeNull();
  });
  // La facture croise ce qui se défait après elle : la feuille figée dit « Réglée par virement » pour toujours.
  test("… payée d'avance, puis le paiement défait ; annulée ou refusée, son avoir pas encore fait", () => {
    const du = { moyen: "virement" as const, delai: 0, echeance_le: null, regle_millimes: 0, reste_millimes: 67_000, avance: true };
    const recu = { ...du, regle_millimes: 67_000, reste_millimes: 0, regle_par: "virement" as const, regle_le: "2027-03-01" };
    const depuis = (c: Partial<PaiementFacture>, aujourdhui: DocumentFacture["aujourdhui"], commande: Partial<ContenuFacture["commande"]> = {}) => {
      const k = contenu(c);
      return clair(reglementDepuis({ genre: "facture", annulee_par: null, contenu: { ...k, commande: { ...k.commande, ...commande } }, total_millimes: 67_000, timbre_millimes: 0, aujourdhui })) || null;
    };
    const payee = { paye: true, reglement: recu };
    // Rien n'a bougé : rien à dire. Livrée, et le paiement n'était jamais arrivé.
    expect(depuis(payee, { payee: true, reglement: recu, statut: "livree", a_rendre_millimes: 0 })).toBeNull();
    expect(depuis(payee, { payee: false, reglement: du, statut: "livree", a_rendre_millimes: 0 })).toBe("à régler à la boutique");
    expect(depuis(payee, { payee: false, reglement: { ...du, regle_millimes: 20_000, reste_millimes: 47_000 }, statut: "livree" })).toBe("reste 47,000 TND à régler à la boutique");
    // Pas encore remise : elle est redevenue une commande qui se paie à la remise ; et payée à la porte, la feuille dit encore vrai.
    expect(depuis(payee, { payee: false, reglement: null, statut: "expediee", a_regler: true })).toBe("à régler à la livraison");
    expect(depuis(payee, { payee: false, reglement: null, statut: "confirmee", a_regler: true }, { mode_livraison: "retrait" })).toBe("à régler au retrait");
    expect(depuis(payee, { payee: true, reglement: null, statut: "livree" })).toBeNull();
    // Convenue à 30 jours, puis payée au livreur : elle disait « à régler », elle est payée.
    expect(depuis({ reglement: { ...du, moyen: "cheque", delai: 30, avance: false } }, { payee: true, reglement: null, statut: "livree" })).toBe("payée");
    // En ligne, remboursée après un retour : ce n'est pas à cette phrase de le dire.
    expect(depuis({ mode: "konnect", paye: true }, { payee: false, reglement: null, statut: "livree" })).toBeNull();
    // Annulée ou refusée : on ne réclame plus rien, et ce qui était payé lui revient.
    expect(depuis(payee, { payee: true, reglement: recu, statut: "annulee", a_rendre_millimes: 67_000 })).toBe("la commande est annulée, 67,000 TND à rendre");
    expect(depuis(payee, { payee: false, reglement: null, statut: "annulee", a_rendre_millimes: 0 })).toBe("la commande est annulée, rien n'est à régler");
    expect(depuis({ reglement: { ...du, moyen: "cheque", delai: 30, avance: false } }, { payee: false, reglement: du, statut: "refusee", a_rendre_millimes: 0 })).toBe("la commande n'a pas été livrée, rien n'est à régler");
    expect(depuis({}, { payee: false, reglement: null, statut: "refusee" }, { mode_livraison: "retrait" })).toBe("la commande n'a pas été retirée, rien n'est à régler");
  });
  // Les deux chantiers ensemble (alpha, dernier tour) : « Il a déjà payé », facturée « Réglée par chèque », et le chèque revient impayé.
  // Le livreur réclamait 30,500 et le lien de la facture ne disait rien (Nadia N112 et N113).
  test("réglée le jour de la facture, et plus aujourd'hui : c'est dit à côté", () => {
    const avance = { moyen: "cheque" as const, delai: 0, echeance_le: null, regle_millimes: 67_000, reste_millimes: 0, avance: true, regle_le: "2027-03-01", regle_par: "cheque" as const, reference: "1234567 BIAT" };
    const dit = (p: Partial<PaiementFacture>, a: Partial<NonNullable<DocumentFacture["aujourdhui"]>>, o: Partial<DocumentFacture> = {}, c: Partial<ContenuFacture["commande"]> = {}) => {
      const feuille = contenu(p);
      return clair(reglementDepuis({ genre: "facture", annulee_par: null, contenu: { ...feuille, commande: { ...feuille.commande, ...c } }, total_millimes: 67_000, timbre_millimes: 0, aujourdhui: { reglement: null, payee: false, ...a }, ...o })) || null;
    };
    expect(dit({ paye: true, reglement: avance }, { payee: true, reglement: avance, a_regler: false })).toBeNull();
    expect(dit({ paye: true, reglement: avance }, { a_regler: true })).toBe("à régler à la livraison");
    expect(dit({ paye: true, reglement: avance }, { a_regler: true }, {}, { mode_livraison: "retrait" })).toBe("à régler au retrait");
    // À échéance, le règlement annulé après coup ; remboursée depuis : plus rien n'est attendu, on ne réclame pas.
    expect(dit({ paye: true, reglement: { ...avance, avance: undefined } }, { reglement: { ...avance, avance: undefined, regle_millimes: 0, reste_millimes: 67_000, echeance_le: "2027-03-31" }, a_regler: true })).toBe("à régler par chèque, avant le 31 mars 2027");
    expect(dit({ paye: true }, { a_regler: false })).toBeNull();
    // Elle attendait la livraison, elle l'attend toujours.
    expect(dit({}, { a_regler: true })).toBeNull();
    // Tout réglé avec un avoir : rien à dire de plus.
    expect(dit({ par_avoir_millimes: 67_000 }, { payee: true })).toBeNull();
  });
  // Elle demandait 339,000, sa commande et le livreur 338,000 (alpha, Nadia N112, Mourad N099).
  test("une ancienne facture pas encore réglée : ce qu'il reste à payer, sans le timbre qu'elle ajoutait", () => {
    const r = { moyen: "cheque" as const, delai: 30, echeance_le: "2027-03-10", regle_millimes: 0, reste_millimes: 67_000 };
    const dit = (p: Partial<PaiementFacture>, a: Partial<NonNullable<DocumentFacture["aujourdhui"]>>, regles?: ContenuFacture["regles"]) =>
      clair(reglementDepuis({ genre: "facture", annulee_par: null, contenu: { ...contenu(p), regles }, total_millimes: 67_000, timbre_millimes: 1_000, aujourdhui: { reglement: null, payee: false, ...a } })) || null;
    expect(dit({}, { a_regler: true })).toBe("67,000 TND à régler à la livraison, sans le timbre de 1,000 TND (il est à la charge de la boutique)");
    expect(dit({ reglement: r }, { reglement: r, a_regler: true })).toBe("67,000 TND à régler par chèque, avant le 10 mars 2027, sans le timbre de 1,000 TND (il est à la charge de la boutique)");
    expect(dit({ reglement: r }, { reglement: { ...r, regle_millimes: 20_000, reste_millimes: 47_000 }, a_regler: true })).toBe("reste 47,000 TND à régler par chèque, avant le 10 mars 2027, sans le timbre de 1,000 TND (il est à la charge de la boutique)");
    // Payée, il n'y a plus rien à démêler ; une neuve n'ajoute pas le timbre.
    expect(dit({}, { payee: true, a_regler: false })).toBe("payée");
    expect(dit({ paye: true }, { payee: true, a_regler: false })).toBeNull();
    expect(dit({}, { a_regler: true }, { timbre: "boutique" })).toBeNull();
    // Sur la carte de la commande, à côté de « 339,000 ».
    const d = { genre: "facture" as const, total_millimes: 338_000, timbre_millimes: 1_000 };
    expect([timbreCompris(d), timbreCompris({ ...d, regles: { timbre: "boutique" } }), timbreCompris({ ...d, genre: "avoir" })].map((x) => x && clair(x))).toEqual(["dont 1,000 TND de timbre", null, null]);
  });
  test("un avoir : comment l'argent revient", () => {
    const le = "2026-12-24T23:30:00Z"; // (le 25 à Tunis)
    expect(phraseRendu({ mode: "especes", le, code: null })).toBe("Rendu en espèces le 25 décembre 2026.");
    expect(phraseRendu({ mode: "virement", le, code: null })).toContain("par virement le 25 décembre");
    expect(phraseRendu({ mode: "carte", le, code: null })).toBe("Rendu sur la carte le 25 décembre 2026.");
    expect(phraseRendu({ mode: "avoir", le, code: "K7" })).toBe("Remis en avoir (K7) le 25 décembre 2026.");
    expect(phraseRendu({ mode: "deduit", le, code: null })).toBe("Déduit de ce qui restait à régler, le 25 décembre 2026.");
    // Une part déduite, le reste rendu.
    const mixte = (mode: string, code: string | null = null) => clair(phraseRendu({ mode, le, code, deduit_millimes: 27_000 }, 107_000));
    expect(mixte("especes")).toBe("27,000 TND déduits de ce qui restait à régler. 80,000 TND rendus en espèces le 25 décembre 2026.");
    expect(mixte("carte")).toEndWith("80,000 TND rendus sur la carte le 25 décembre 2026.");
    expect(mixte("virement")).toEndWith("80,000 TND rendus par virement le 25 décembre 2026.");
    expect(mixte("avoir", "K7")).toEndWith("80,000 TND remis en avoir (K7) le 25 décembre 2026.");
    expect(phraseRendu({ mode: "aucun", le, code: null })).toBeNull();
    expect(phraseRendu(null)).toBeNull();
  });
});

describe("le document", () => {
  test("son numéro, sa clé, son lien, sa date à Tunis", () => {
    expect(NUMERO_FACTURE.test("FA-2026-0001") && NUMERO_FACTURE.test("AV-2027-10000")).toBe(true);
    expect(NUMERO_FACTURE.test("FA-2026-1") || NUMERO_FACTURE.test("DEV-00001") || NUMERO_FACTURE.test("FA-2026-0001/x")).toBe(false);
    expect(JETON_FACTURE.test(JETON)).toBe(true);
    expect(lienFacture("https://dar.tn/", JETON)).toBe(`https://dar.tn/facture/${JETON}`);
    expect(lienFacture(null, JETON)).toBeNull();
    expect(lienFacture("https://dar.tn", null)).toBeNull();
    expect(jourFacture("2026-12-31T23:30:00Z")).toBe("1er janvier 2027");
  });
  test("sans aucun taux, pas de hors taxe", () => {
    expect(sansTva({ taux: [{ taux: null, ttc: 1, ht: 1 }] })).toBe(true);
    expect(sansTva({ taux: [{ taux: 19, ttc: 119, ht: 100 }] })).toBe(false);
  });
  test("son adresse est sa clé : ni aux mesures, ni au journal des erreurs", () => {
    expect(pagePrivee(`/facture/${JETON}`)).toBe(true);
    expect(pagePrivee("/facture")).toBe(false);
    expect(cheminSansCle(`/facture/${JETON}`)).toBe("/facture/…");
    expect(cheminSansCle(`/_b/dar/facture/${JETON}`)).toBe("/_b/dar/facture/…");
  });
  test("le message WhatsApp : ce que c'est, combien (le timbre est à la charge de la boutique), et le lien", () => {
    const d = { numero: "FA-2026-0005", genre: "facture", commande: "DAR-1", total_millimes: 66_000, timbre_millimes: 1_000, regles: { timbre: "boutique" } } as Parameters<typeof messageFacture>[0];
    expect(clair(messageFacture(d, "Atelier Ocre", "https://x.tn/facture/y"))).toBe("Bonjour, voici votre facture FA-2026-0005 d'Atelier Ocre, pour la commande DAR-1 (66,000 TND) :\nhttps://x.tn/facture/y\nVous pouvez l'imprimer ou l'enregistrer en PDF.");
    expect(messageFacture({ ...d, genre: "avoir", numero: "AV-2026-0001" }, "Selma", "x")).toContain("votre avoir AV-2026-0001 de Selma");
    // À échéance : pour quand ; réglée, on ne réclame rien (alpha, Mourad N089).
    const reglement = { moyen: "virement" as const, delai: 30, echeance_le: "2027-03-10", regle_millimes: 0, reste_millimes: 66_000 };
    const dit = (o: object, r: object | null = reglement) => clair(messageFacture({ ...d, reglement: r && { ...reglement, ...r }, ...o } as Parameters<typeof messageFacture>[0], "Selma", "x"));
    expect(dit({})).toContain("(66,000 TND, à régler pour le 10 mars 2027) :");
    expect(dit({}, { reste_millimes: 16_000, regle_millimes: 50_000 })).toContain("(66,000 TND, reste 16,000 TND à régler pour le 10 mars 2027) :");
    expect(dit({}, { reste_millimes: 0 })).toContain("(66,000 TND, déjà réglée) :");
    expect(dit({}, { echeance_le: null })).toContain("(66,000 TND, à régler par virement, 30 jours après la livraison) :");
    for (const o of [{ genre: "avoir" }, { annulee_par: "AV-1" }]) expect(dit(o)).toContain("(66,000 TND) :");
  });
});

describe("ce que le client en lit sur sa commande", () => {
  const doc = (o: Partial<DocumentDit> = {}): DocumentDit => ({ numero: "FA-2026-0005", genre: "facture", le: "2026-12-24", total_millimes: 66_000, annulee: false, jeton: JETON, ...o });
  test("faite dans la boutique : elle s'ouvre, personne n'a à la lui remettre", () => {
    expect(phraseFacture({ societe: null, numero: "FA-2026-0005", remise_le: null, documents: [doc()] })).toBe("Facture FA-2026-0005.");
    expect(phraseFacture({ societe: "Bâtiplus SARL", numero: "FA-2026-0005", remise_le: null, documents: [doc()] })).toBe("Facture FA-2026-0005, au nom de Bâtiplus SARL.");
  });
  test("annulée par un avoir, pas encore refaite", () => {
    expect(phraseFacture({ societe: null, numero: null, remise_le: null, documents: [doc({ annulee: true }), doc({ numero: "AV-2026-0001", genre: "avoir" })] })).toBe("La facture FA-2026-0005 est annulée par un avoir.");
  });
  test("annulée ici, puis faite chez SkanFact : c'est celle-là, la bonne", () => {
    const documents = [doc({ annulee: true }), doc({ numero: "AV-2026-0001", genre: "avoir" })];
    expect(phraseFacture({ societe: "Bâtiplus SARL", numero: "F-12", remise_le: null, documents })).toBe("Facture n° F-12, au nom de Bâtiplus SARL : la boutique vous la remet.");
    expect(phraseFacture({ societe: null, numero: "F-12", remise_le: null, documents })).toBe("Facture F-12.");
  });
  test("la facture valable d'abord ; l'annulée reste, et son lien le dit (alpha, clients N068)", () => {
    const documents = [doc({ numero: "FA-2027-0004", annulee: true }), doc({ numero: "AV-2027-0003", genre: "avoir" }), doc({ numero: "FA-2027-0005" }), doc({ numero: "FA-2027-0009", jeton: undefined })];
    const ordre = documentsOuvrables({ societe: null, numero: "FA-2027-0005", remise_le: null, documents });
    expect(ordre.map((d) => t.suites.facture.ouvrir(d.genre, d.numero, d.annulee))).toEqual(["Ouvrir la facture FA-2027-0005", "Ouvrir la facture FA-2027-0004 (annulée)", "Ouvrir l'avoir AV-2027-0003"]);
    expect(documentsOuvrables({ societe: "Bâtiplus SARL", numero: null, remise_le: null })).toEqual([]);
  });
  test("ni société, ni document : rien à dire", () => {
    expect(phraseFacture({ societe: null, numero: null, remise_le: null })).toBe("");
  });
});

describe("ce qui manque à la boutique pour facturer (alpha, Nadia N102)", () => {
  test("un seul manque se dit au singulier, et à son genre", () => {
    expect(ceQuiManque(["legal.matricule_fiscal"])).toEqual({ phrase: "Il manque votre matricule fiscal : la loi demande de le lire sur la facture.", lien: "L'écrire" });
    expect(ceQuiManque(["legal.adresse"]).phrase).toBe("Il manque votre adresse : la loi demande de la lire sur la facture.");
  });
  test("plusieurs, au pluriel", () => {
    expect(ceQuiManque(["legal.raison_sociale", "legal.adresse", "legal.matricule_fiscal"])).toEqual({
      phrase: "Il manque votre raison sociale, votre adresse et votre matricule fiscal : la loi demande de les lire sur la facture.", lien: "Les écrire" });
  });
});
