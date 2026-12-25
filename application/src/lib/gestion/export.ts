import { formateMontant } from "@/lib/prix";
import { cleAxe } from "@/lib/console/import";
import { LIBELLES_ORIGINE_REFUS, libelleStatut } from "@/lib/gestion/libelles";
import { LIBELLES_MOTIF } from "@/lib/gestion/catalogue";
import { LIBELLES_STATUT_SAV, SOUHAITS_SAV } from "@/lib/gestion/sav";
import { MOTIFS_ANNULATION } from "@/lib/gestion/reglements";
import { MOYENS, PAYE_PAR } from "@/lib/reglement";

/* ============================================================================
   L'EXPORT DES DONNÉES (B8) — les jeux que la base rend
   (…_gestion_export.sql), mis en colonnes pour un tableur.

   Le format est celui qu'Excel ouvre tel quel en français : point-virgule
   entre les colonnes, montants en « 189,000 », dates à l'heure de Tunis,
   UTF-8 avec BOM (les accents restent des accents), fins de ligne CRLF.
   ========================================================================== */

type Format = "texte" | "montant" | "date" | "jour" | "oui_non" | "nombre";
/** Une colonne codée (« cod », « livree ») s'écrit avec les mots de l'écran
 *  (revue de Luna, C3) : le comptable lit « Paiement à la livraison ». `si_remplie` : la colonne ne paraît
 *  que si une ligne la remplit (un taux de TVA que la boutique n'emploie pas, un lieu quand il n'y en a qu'un).
 *  `qui` : l'adresse e-mail de qui l'a fait, que versCsv écrit avec son nom quand on le connaît. */
type Colonne = { cle: string; titre: string; format?: Format; mots?: Record<string, string>; de?: (l: Record<string, unknown>) => string; si_remplie?: boolean; qui?: boolean };

/** Le statut avec les mots de l'écran : au retrait et au comptoir, une commande n'est ni « Expédiée » ni « Livrée ». */
const statutDe = (l: Record<string, unknown>) => {
  const statut = String(l.statut ?? "");
  return l.sur_place && statut === "livree" ? "Vendue au comptoir" : libelleStatut(statut, l.mode_livraison as string | null);
};
/** Ce qu'il faut à la comptabilité, sur chaque commande et chaque article (…_tva_du_mois). */
const SOCIETE: Colonne[] = [{ cle: "societe", titre: "Société", si_remplie: true }, { cle: "matricule", titre: "Matricule fiscal", si_remplie: true }];

/** Le jour où une facture compte dans la TVA ; sinon, pourquoi elle n'y est pas. */
const compteeLe = (le: unknown, pourquoi: unknown) => (le ? valeur(le, "jour") : pourquoi === "annulee" ? "jamais : commande annulée" : pourquoi ? "pas encore livrée" : "");

/** « 80,000 rendus le 28/01/2026 ; 20,000 rendus le 02/02/2026 » : plusieurs mouvements dans une case, chacun avec son jour (alpha, Mourad N098). */
const chacunSonJour = (l: unknown) => ((l ?? []) as { le: string; montant: number; quoi?: "rendu" | "deduit" }[])
  .map((x) => `${valeur(x.montant, "montant")} ${x.quoi === "deduit" ? "déduits" : x.quoi ? "rendus" : "reçus"} le ${/T/.test(x.le) ? DATE.format(new Date(x.le)).slice(0, 10) : valeur(x.le, "jour")}`).join(" ; ");

const ORIGINES: Record<string, string> = { vitrine: "Vitrine", differee: "Vitrine", manuelle: "Saisie par l'équipe", import: "Import" };
const CANAUX: Record<string, string> = {
  telephone: "Téléphone", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", magasin: "Magasin", autre: "Autre",
};
const LIVRAISONS: Record<string, string> = { domicile: "À domicile", retrait: "Retrait en magasin", comptoir: "Vendue au comptoir" };
const PAIEMENTS: Record<string, string> = { cod: "Paiement à la livraison", retrait: "Payée au retrait", comptoir: "Payée au comptoir",
  especes: "Rendu en espèces", carte: "Rendu sur la carte", virement: "Rendu par virement", avoir: "Rendu en avoir",
  // Il réglait plus tard : tout, ou une part, s'est déduite de ce qu'il devait.
  deduit: "Déduit de ce qu'il devait", deduit_especes: "Déduit, le reste rendu en espèces", deduit_carte: "Déduit, le reste rendu sur la carte", deduit_virement: "Déduit, le reste rendu par virement", deduit_avoir: "Déduit, le reste rendu en avoir", konnect: "En ligne (Konnect)", flouci: "En ligne (Flouci)", echeance: "À échéance", avance: "Payée d'avance" };
const PAYEES_PAR = Object.fromEntries(PAYE_PAR.map((m) => [m.cle, m.libelle]));
const MOYENS_REGLEMENT = { ...Object.fromEntries(MOYENS.map((m) => [m.cle, m.libelle])), carte: "Carte" };
const STATUTS_PAIEMENT: Record<string, string> = { en_attente: "En attente", paye: "Payé", echoue: "Échoué", rembourse: "Remboursé" };
const CONFIANCES: Record<string, string> = { normal: "Normale", surveille: "À surveiller", bloque: "Bloqué" };

export const EXPORTS: Record<string, { titre: string; aide: string; colonnes: Colonne[]; module?: string; reglage?: string; /** Un mois à la fois : hors de la liste des données. */ periode?: boolean }> = {
  commandes: {
    titre: "Commandes",
    aide: "Une ligne par commande : client, société, adresse, montants, TVA de chaque taux, ce qui a été rendu, étapes.",
    colonnes: [
      { cle: "numero", titre: "Numéro" }, { cle: "date", titre: "Date", format: "date" }, { cle: "statut", titre: "Statut", de: statutDe },
      { cle: "origine", titre: "Origine", mots: ORIGINES }, { cle: "canal", titre: "Canal", mots: CANAUX }, { cle: "saisie_par", titre: "Saisie par", qui: true },
      { cle: "nom", titre: "Nom" }, { cle: "telephone", titre: "Téléphone" },
      { cle: "email", titre: "E-mail" }, { cle: "mode_livraison", titre: "Livraison", de: (l) => LIVRAISONS[l.sur_place ? "comptoir" : String(l.mode_livraison ?? "")] ?? String(l.mode_livraison ?? "") },
      ...SOCIETE,
      { cle: "adresse", titre: "Adresse" }, { cle: "complement", titre: "Complément" },
      { cle: "ville", titre: "Ville" }, { cle: "gouvernorat", titre: "Gouvernorat" }, { cle: "code_postal", titre: "Code postal" },
      { cle: "zone", titre: "Zone" }, { cle: "sous_total", titre: "Sous-total", format: "montant" },
      { cle: "frais_livraison", titre: "Frais de livraison", format: "montant" }, { cle: "remise", titre: "Remise", format: "montant" }, { cle: "code_promo", titre: "Code promo" },
      { cle: "par_avoir", titre: "Dont réglé avec un avoir", format: "montant", si_remplie: true }, { cle: "total", titre: "Total", format: "montant" },
      { cle: "ht", titre: "Total HT", format: "montant", si_remplie: true }, { cle: "tva", titre: "TVA", format: "montant", si_remplie: true },
      { cle: "base_19", titre: "HT à 19 %", format: "montant", si_remplie: true }, { cle: "tva_19", titre: "TVA 19 %", format: "montant", si_remplie: true },
      { cle: "base_13", titre: "HT à 13 %", format: "montant", si_remplie: true }, { cle: "tva_13", titre: "TVA 13 %", format: "montant", si_remplie: true },
      { cle: "base_7", titre: "HT à 7 %", format: "montant", si_remplie: true }, { cle: "tva_7", titre: "TVA 7 %", format: "montant", si_remplie: true },
      { cle: "base_0", titre: "Exonéré (0 %)", format: "montant", si_remplie: true }, { cle: "sans_taux", titre: "Sans taux de TVA (TTC)", format: "montant", si_remplie: true },
      { cle: "deduit", titre: "Déduit de ce qu'il devait", format: "montant", si_remplie: true }, { cle: "deduit_le", titre: "Déduit le", format: "date", si_remplie: true },
      { cle: "rendu", titre: "Rendu au client", format: "montant" }, { cle: "rendu_le", titre: "Rendu le", format: "date" },
      { cle: "rendus", titre: "En plusieurs fois", de: (l) => chacunSonJour(l.rendus), si_remplie: true }, { cle: "reste", titre: "Total, retours en moins", format: "montant" },
      { cle: "paiement", titre: "Paiement", mots: PAIEMENTS },
      // Au magasin : en espèces, par carte, par chèque ou par virement (…_caisse_du_magasin).
      { cle: "paye_par", titre: "Payée au magasin", mots: PAYEES_PAR, si_remplie: true }, { cle: "paye_reference", titre: "Référence du paiement", si_remplie: true },
      { cle: "statut_paiement", titre: "Statut du paiement", mots: STATUTS_PAIEMENT },
      // Un client professionnel qui règle à échéance (paiement.echeance) ; vide pour toutes les autres.
      { cle: "reglement_moyen", titre: "Règlement convenu", mots: MOYENS_REGLEMENT }, { cle: "echeance_le", titre: "Échéance", format: "jour" },
      { cle: "regle", titre: "Réglé", format: "montant" }, { cle: "regle_le", titre: "Dernier règlement le", format: "jour", si_remplie: true }, { cle: "transporteur", titre: "Transporteur" },
      { cle: "suivi", titre: "Numéro de suivi" }, { cle: "refus_origine", titre: "Refus : origine", mots: LIBELLES_ORIGINE_REFUS },
      { cle: "refus_commentaire", titre: "Refus : commentaire" }, { cle: "motif_annulation", titre: "Motif d'annulation" },
      { cle: "note_client", titre: "Note du client" }, { cle: "confirmee_le", titre: "Confirmée le", format: "date" },
      { cle: "expediee_le", titre: "Expédiée le", format: "date" }, { cle: "livree_le", titre: "Livrée le", format: "date" },
      { cle: "close_le", titre: "Refusée ou annulée le", format: "date", si_remplie: true },
      { cle: "conditions_acceptees_le", titre: "Conditions acceptées le", format: "date" },
    ],
  },
  articles: {
    titre: "Articles des commandes",
    aide: "Une ligne par article commandé, avec son taux de TVA et son hors taxe, pour compter ce qui se vend.",
    colonnes: [
      { cle: "numero", titre: "Commande" }, { cle: "date", titre: "Date", format: "date" }, { cle: "statut", titre: "Statut", de: statutDe }, ...SOCIETE,
      { cle: "produit", titre: "Produit" }, { cle: "declinaison", titre: "Version" }, { cle: "reference", titre: "Référence" },
      { cle: "quantite", titre: "Quantité", format: "nombre" }, { cle: "prix_unitaire", titre: "Prix unitaire", format: "montant" },
      { cle: "total", titre: "Total", format: "montant" }, { cle: "net", titre: "Payé, remise déduite", format: "montant" },
      { cle: "taux", titre: "TVA (%)", format: "nombre", si_remplie: true }, { cle: "ht", titre: "HT", format: "montant", si_remplie: true },
      { cle: "tva", titre: "Montant de TVA", format: "montant", si_remplie: true }, { cle: "rendues", titre: "Pièces rendues", format: "nombre", si_remplie: true },
      // Une vente compte le jour de la livraison, pas celui de la commande.
      { cle: "rendues_le", titre: "Rendues le", format: "date", si_remplie: true }, { cle: "livree_le", titre: "Livrée le", format: "date", si_remplie: true }, { cle: "paiement", titre: "Paiement", mots: PAIEMENTS },
    ],
  },
  // Pas dans Réglages → Données : il se télécharge d'un mois à la fois, depuis « TVA du mois ».
  tva: {
    titre: "TVA du mois",
    aide: "Une ligne par vente et par taux, une ligne en moins par remboursement : la somme des colonnes est la déclaration. Les factures du mois qui n'y comptent pas suivent, à part.",
    periode: true,
    colonnes: [
      { cle: "date", titre: "Date", format: "date" }, { cle: "nature", titre: "Nature", mots: { vente: "Vente", retour: "Remboursement", facture_hors: "Facture du mois, pas comptée ici", avoir_hors: "Avoir du mois, pas compté ici" } }, { cle: "numero", titre: "Commande" },
      { cle: "nom", titre: "Client" }, { cle: "societe", titre: "Société" }, { cle: "matricule", titre: "Matricule fiscal" },
      { cle: "taux", titre: "TVA (%)", format: "nombre" }, { cle: "ht", titre: "HT", format: "montant" }, { cle: "tva", titre: "Montant de TVA", format: "montant" },
      { cle: "ttc", titre: "TTC", format: "montant" }, { cle: "paiement", titre: "Paiement", mots: PAIEMENTS },
      // Datées du mois et hors de sa TVA : dans leurs colonnes à elles, pour que la somme des autres reste la déclaration.
      { cle: "facture", titre: "Facture", si_remplie: true }, { cle: "hors_ttc", titre: "TTC facturé, pas compté ici", format: "montant", si_remplie: true },
      { cle: "hors_tva", titre: "TVA facturée, pas comptée ici", format: "montant", si_remplie: true }, { cle: "pourquoi", titre: "Comptée le", de: (l) => (l.pourquoi ? compteeLe(l.compte_le, l.pourquoi) : ""), si_remplie: true },
    ],
  },
  factures: {
    titre: "Factures et avoirs",
    aide: "Une ligne par document et par taux de TVA ; un avoir se retire.",
    periode: true,
    colonnes: [
      { cle: "date", titre: "Date", format: "jour" }, { cle: "genre", titre: "Document", mots: { facture: "Facture", avoir: "Avoir" } }, { cle: "numero", titre: "Numéro" },
      { cle: "facture", titre: "Sur la facture", si_remplie: true }, { cle: "commande", titre: "Commande" }, { cle: "nom", titre: "Client" }, { cle: "matricule_fiscal", titre: "Matricule fiscal" },
      { cle: "taux", titre: "TVA (%)", format: "nombre", si_remplie: true }, { cle: "ht", titre: "HT", format: "montant" }, { cle: "tva", titre: "Montant de TVA", format: "montant" },
      { cle: "ttc", titre: "TTC", format: "montant" }, { cle: "timbre", titre: "Timbre fiscal", format: "montant", si_remplie: true },
      { cle: "timbre_par", titre: "Timbre, pour qui", mots: { boutique: "À la charge de la boutique", client: "Demandé au client, en plus du TTC" }, si_remplie: true }, { cle: "motif", titre: "Motif", si_remplie: true },
      // Le jour qui la fait entrer dans la TVA, ou pourquoi elle n'y est pas encore (…_factures_hors_du_mois).
      { cle: "tva_le", titre: "Livrée ou rendue le (TVA)", de: (l) => compteeLe(l.tva_le, l.pourquoi) },
    ],
  },
  // Un mois à la fois, depuis « La caisse du mois » (…_caisse_du_mois.sql).
  caisse: {
    titre: "Caisse des magasins",
    aide: "Une ligne par jour et par magasin : les espèces, la carte, le chèque, et ce qui a été rendu.",
    periode: true,
    colonnes: [
      { cle: "jour", titre: "Jour", format: "jour" }, { cle: "lieu", titre: "Magasin", si_remplie: true }, { cle: "especes", titre: "Espèces reçues", format: "montant" },
      { cle: "reglements", titre: "Payé en espèces avant ou après la remise", format: "montant", si_remplie: true }, { cle: "rendu", titre: "Rendu en espèces à des clients", format: "montant" },
      { cle: "dans_la_caisse", titre: "Espèces dans la caisse", format: "montant" }, { cle: "carte", titre: "Par carte", format: "montant" }, { cle: "carte_rendue", titre: "Rendu sur des cartes", format: "montant", si_remplie: true },
      { cle: "cheque", titre: "Par chèque", format: "montant", si_remplie: true }, { cle: "virement", titre: "Par virement", format: "montant", si_remplie: true },
    ],
  },
  // Celui-là aussi demande une date, dans « Stock à une date » (…_stock_au.sql).
  "stock-au": {
    titre: "Stock à une date",
    aide: "Une ligne par version : les pièces de ce soir-là, leur prix d'achat moyen hors taxe et leur valeur.",
    periode: true,
    colonnes: [
      { cle: "rayon", titre: "Rayon" }, { cle: "produit", titre: "Produit" }, { cle: "declinaison", titre: "Version" }, { cle: "reference", titre: "Référence" }, { cle: "code_barres", titre: "Code-barres" },
      { cle: "a_vendre", titre: "À vendre", format: "nombre" }, { cle: "promises", titre: "Vendues, pas encore parties", format: "nombre" }, { cle: "en_livraison", titre: "En livraison", format: "nombre" },
      { cle: "pieces", titre: "Pièces", format: "nombre" }, { cle: "achat", titre: "PA HT", format: "montant", si_remplie: true }, { cle: "valeur_achat", titre: "Valeur d'achat HT", format: "montant", si_remplie: true },
      { cle: "vente", titre: "PV TTC", format: "montant" }, { cle: "valeur_vente", titre: "Valeur de vente TTC", format: "montant" },
    ],
  },
  // La feuille d'inventaire : du premier au dernier jour où l'on a compté (…_comptages.sql).
  inventaire: {
    titre: "Feuille d'inventaire",
    aide: "Une ligne par version comptée : attendu, compté, écart, et leur valeur.",
    periode: true,
    colonnes: [
      { cle: "rayon", titre: "Rayon" }, { cle: "produit", titre: "Produit" }, { cle: "declinaison", titre: "Version" }, { cle: "reference", titre: "Référence" }, { cle: "code_barres", titre: "Code-barres" },
      { cle: "lieu", titre: "Lieu", si_remplie: true }, { cle: "attendu", titre: "Attendu", format: "nombre" }, { cle: "compte", titre: "Compté", format: "nombre" }, { cle: "ecart", titre: "Écart", format: "nombre" },
      { cle: "achat", titre: "PA HT", format: "montant", si_remplie: true }, { cle: "valeur_achat", titre: "Valeur d'achat HT", format: "montant", si_remplie: true },
      { cle: "vente", titre: "PV TTC", format: "montant" }, { cle: "valeur_vente", titre: "Valeur de vente TTC", format: "montant" }, { cle: "valeur_ecart", titre: "Valeur de l'écart", format: "montant" },
      { cle: "compte_le", titre: "Compté le", format: "date" }, { cle: "compte_par", titre: "Compté par", qui: true },
    ],
  },
  clients: {
    titre: "Clients",
    aide: "Coordonnées, commandes, refus, confiance, note de l'équipe.",
    colonnes: [
      { cle: "nom", titre: "Nom" }, { cle: "raison_sociale", titre: "Raison sociale" }, { cle: "matricule_fiscal", titre: "Matricule fiscal" },
      // (« telephone » : celui à appeler ; l'autre ne se remplit que s'il est différent, private.telephone_a_appeler)
      { cle: "telephone", titre: "Téléphone" }, { cle: "telephone_fiche", titre: "Numéro de sa fiche" }, { cle: "email", titre: "E-mail" },
      { cle: "compte", titre: "Compte", format: "oui_non" }, { cle: "commandes", titre: "Commandes", format: "nombre" },
      { cle: "refus", titre: "Refus", format: "nombre" }, { cle: "confiance", titre: "Confiance", mots: CONFIANCES },
      { cle: "depuis", titre: "Client depuis", format: "date" }, { cle: "note", titre: "Note de l'équipe" },
    ],
  },
  catalogue: {
    titre: "Catalogue",
    aide: "Une ligne par référence : prix, prix pro et d'achat, TVA, stock par lieu, code-barres, poids, description, photos. Corrigé dans Excel, il se redonne à « Importer un fichier ».",
    // (les colonnes que l'import relit ; catalogueCsv y ajoute les lieux, les déclinaisons et la fiche technique)
    colonnes: [
      { cle: "reference", titre: "Référence" }, { cle: "produit", titre: "Désignation" }, { cle: "rayon", titre: "Rayon" }, { cle: "marque", titre: "Marque" },
      { cle: "en_vitrine", titre: "En vitrine", format: "oui_non" }, { cle: "en_vente", titre: "En vente", format: "oui_non" },
      { cle: "prix", titre: "PV TTC", format: "montant" }, { cle: "prix_barre", titre: "Prix barré TTC", format: "montant" },
      { cle: "prix_pro", titre: "Prix pro TTC", format: "montant" }, { cle: "prix_achat", titre: "PA HT", format: "montant" }, { cle: "tva", titre: "TVA", format: "nombre" },
      { cle: "stock", titre: "Stock à vendre", format: "nombre" }, { cle: "alerte_sous", titre: "Alerte de stock sous", format: "nombre" },
      { cle: "code_barres", titre: "Code-barres" }, { cle: "poids_grammes", titre: "Poids (g)", format: "nombre" },
      { cle: "description", titre: "Description" }, { cle: "photos", titre: "Photos (adresses)" }, { cle: "adresse", titre: "Adresse de la fiche" },
    ],
  },
  stock: {
    titre: "Journal du stock",
    aide: "Chaque réception, vente, retour, inventaire et casse.",
    colonnes: [
      { cle: "date", titre: "Date", format: "date" }, { cle: "reference", titre: "Référence" }, { cle: "produit", titre: "Produit" },
      { cle: "motif", titre: "Motif", mots: LIBELLES_MOTIF }, { cle: "mouvement", titre: "Mouvement", format: "nombre" },
      { cle: "stock_apres", titre: "Stock après", format: "nombre" }, { cle: "lieu", titre: "Lieu" }, { cle: "commande", titre: "Commande" },
      { cle: "auteur", titre: "Auteur", qui: true }, { cle: "commentaire", titre: "Commentaire" },
    ],
  },
  sav: {
    titre: "Service après-vente",
    aide: "Une ligne par demande : l'article, ce qu'a dit le client, comment elle s'est close.",
    module: "sav",
    colonnes: [
      { cle: "numero", titre: "Demande" }, { cle: "date", titre: "Date", format: "date" }, { cle: "statut", titre: "Statut", mots: LIBELLES_STATUT_SAV },
      { cle: "issue", titre: "Issue" }, { cle: "commande", titre: "Commande" }, { cle: "nom", titre: "Nom" },
      { cle: "telephone", titre: "Téléphone" }, { cle: "produit", titre: "Produit" }, { cle: "declinaison", titre: "Version" },
      { cle: "reference", titre: "Référence" }, { cle: "numero_serie", titre: "Numéro de série" },
      { cle: "description", titre: "Description" }, { cle: "souhait", titre: "Souhait du client", mots: SOUHAITS_SAV },
      { cle: "cloturee_le", titre: "Close le", format: "date" },
    ],
  },
  lettre: {
    titre: "Lettre d'information",
    aide: "Les inscrits confirmés, et la preuve de leur accord : la phrase cochée, la page, la date.",
    reglage: "vitrine.lettre",
    colonnes: [
      { cle: "email", titre: "E-mail" }, { cle: "inscrit_le", titre: "Inscrit le", format: "date" },
      { cle: "demande_le", titre: "Demandé le", format: "date" }, { cle: "page", titre: "Page" },
      { cle: "consentement", titre: "Accord accepté" },
    ],
  },
  versements: {
    titre: "Versements des livreurs",
    aide: "Un versement par ligne : le livreur, le reçu, l'attendu, ses frais, l'écart, les colis couverts.",
    colonnes: [
      { cle: "recu_le", titre: "Reçu le", format: "jour" }, { cle: "transporteur", titre: "Transporteur" },
      { cle: "recu", titre: "Reçu", format: "montant" }, { cle: "attendu", titre: "Attendu", format: "montant" },
      { cle: "complements", titre: "Dont reçu plus tard", de: (l) => chacunSonJour(l.complements), si_remplie: true },
      { cle: "frais", titre: "Frais du livreur", format: "montant" }, { cle: "autres_frais", titre: "Dont autres frais", format: "montant", si_remplie: true }, { cle: "autres_frais_raison", titre: "Autres frais : pour quoi", si_remplie: true },
      { cle: "ecart", titre: "Écart", format: "montant" }, { cle: "solde_le", titre: "Écart plus attendu depuis le", format: "date", si_remplie: true }, { cle: "colis", titre: "Colis", format: "nombre" },
      { cle: "commandes", titre: "Commandes" }, { cle: "reference", titre: "Référence" }, { cle: "note", titre: "Note" },
      { cle: "auteur", titre: "Saisi par", qui: true }, { cle: "saisi_le", titre: "Saisi le", format: "date" },
      { cle: "annule_le", titre: "Annulé le", format: "date" },
    ],
  },
  reglements: {
    titre: "Règlements reçus",
    aide: "Ce qui est payé avant ou après la remise, sans le livreur ni le comptoir : une ligne par commande payée, avec la référence.",
    colonnes: [
      { cle: "recu_le", titre: "Reçu le", format: "jour" }, { cle: "client", titre: "Client" }, { cle: "raison_sociale", titre: "Raison sociale" },
      { cle: "moyen", titre: "Par", mots: MOYENS_REGLEMENT }, { cle: "reference", titre: "Référence" },
      // « Il a déjà payé » (…_il_a_deja_paye) : avant la remise, et dans la caisse de quel magasin.
      { cle: "avance", titre: "Payé avant la remise", format: "oui_non", si_remplie: true }, { cle: "lieu", titre: "Reçu au magasin" },
      { cle: "a_encaisser_le", titre: "À porter à la banque le", format: "jour", si_remplie: true }, { cle: "encaisse_le", titre: "Porté à la banque le", format: "jour", si_remplie: true },
      { cle: "commande", titre: "Commande" },
      { cle: "montant", titre: "Montant sur la commande", format: "montant" }, { cle: "recu_en_tout", titre: "Montant du règlement", format: "montant" },
      // Une part rendue autrement : c'est le chèque entier qu'on porte à la banque.
      { cle: "papier", titre: "Écrit sur le chèque", format: "montant", si_remplie: true },
      { cle: "note", titre: "Note" }, { cle: "auteur", titre: "Saisi par", qui: true }, { cle: "saisi_le", titre: "Saisi le", format: "date" },
      { cle: "annule_le", titre: "Annulé le", format: "date" }, { cle: "annule_motif", titre: "Annulé parce que", mots: Object.fromEntries(MOTIFS_ANNULATION.map((m) => [m.cle, m.fait])) },
      { cle: "rendu_par", titre: "Rendu", mots: PAYEES_PAR, si_remplie: true }, { cle: "annule_par", titre: "Annulé par", qui: true, si_remplie: true },
    ],
  },
};

const DATE = new Intl.DateTimeFormat("fr-FR", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis",
});

/** Un jour sans heure (« 2026-09-15 ») : tel quel, sans fuseau. */
const JOUR = new Intl.DateTimeFormat("fr-FR", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" });

function valeur(v: unknown, format: Format = "texte"): string {
  if (v === null || v === undefined || v === "") return "";
  switch (format) {
    case "montant":
      // Le moins d'écran (U+2212) n'est pas un signe pour Excel : un écart
      // négatif deviendrait du texte, ignoré par SOMME(). Le tableur veut « - ».
      return formateMontant(Number(v)).replace("−", "-");
    case "date":
      return DATE.format(new Date(String(v))).replace(",", "");
    case "jour":
      return JOUR.format(new Date(`${String(v).slice(0, 10)}T00:00:00Z`));
    case "oui_non":
      return v === true || v === "true" ? "oui" : "non";
    default:
      return String(v);
  }
}

/** Une cellule CSV : entre guillemets si elle contient un séparateur, un
 *  guillemet ou un retour à la ligne ; et jamais interprétée comme une
 *  formule par le tableur (=, +, -, @ en tête : injection de formule). */
function cellule(texte: string): string {
  // (un nombre, un téléphone « +216… », un mouvement « -2 » ou un écart
  // « -1 249,000 » — milliers à l'espace insécable — ne sont pas des formules)
  const sure = /^[=+\-@\t\r]/.test(texte) && !/^[-+]?\d[\d  ]*([,.]\d+)?$/.test(texte) ? `'${texte}` : texte;
  return /[";\r\n]/.test(sure) ? `"${sure.replace(/"/g, '""')}"` : sure;
}

/** Ce que rend gestion_export_catalogue (…_export_catalogue.sql). */
export type ExportCatalogue = {
  lieux: { id: string; nom: string }[]; axes: { cle: string; label: string }[]; attributs: { cle: string; label: string; unite: string | null }[];
  pros: boolean; achats: boolean;
  lignes: (Record<string, unknown> & { lieux: Record<string, number>; options: Record<string, string>; caracteristiques: Record<string, unknown>; photos: string[] })[];
};

/** Tout le catalogue, dans des colonnes que l'import reconnaît (lib/console/import-colonnes.ts) : redonné tel quel,
 *  il ne change rien. `adressePhoto` : l'adresse complète d'une photo, depuis son chemin. */
export function catalogueCsv(e: ExportCatalogue, adressePhoto: (chemin: string) => string): string {
  type Ligne = ExportCatalogue["lignes"][number];
  const colonnes: { titre: string; de: (l: Ligne) => string }[] = [];
  for (const c of EXPORTS.catalogue.colonnes) {
    if ((c.cle === "prix_pro" && !e.pros) || (c.cle === "prix_achat" && !e.achats)) continue;
    if (c.cle === "stock" && e.lieux.length) {
      for (const lieu of e.lieux) colonnes.push({ titre: `Stock à vendre : ${lieu.nom}`, de: (l) => String(l.lieux[lieu.id] ?? 0) });
      continue;
    }
    if (c.cle === "description") {
      // Le nom de la déclinaison redonne sa clé à l'import ; sinon (« Coloris » pour « couleur »), la clé elle-même.
      for (const x of e.axes) colonnes.push({ titre: `Déclinaison : ${cleAxe(x.label) === x.cle ? x.label : x.cle}`, de: (l) => l.options[x.cle] ?? "" });
      for (const x of e.attributs) colonnes.push({ titre: `Caractéristique : ${x.label}${x.unite ? ` (${x.unite})` : ""}`, de: (l) => valeur(l.caracteristiques[x.cle]) });
    }
    colonnes.push({ titre: c.titre, de: c.cle === "photos" ? (l) => l.photos.map(adressePhoto).join(" ") : (l) => valeur(l[c.cle], c.format) });
  }
  return tableurCsv(colonnes.map((c) => c.titre), e.lignes.map((l) => colonnes.map((c) => c.de(l))));
}

/** Un tableau quelconque, au même format (la console : journal, tableau de bord). */
export function tableurCsv(titres: string[], lignes: string[][]): string {
  return "\uFEFF" + [titres, ...lignes].map((l) => l.map(cellule).join(";")).join("\r\n") + "\r\n";
}

/** `nomDe` : qui a fait le geste, par son nom (lib/gestion/noms.ts) ; le comptable lit un nom, pas une adresse e-mail. */
export function versCsv(quoi: string, lignes: Record<string, unknown>[], nomDe?: (qui: string) => string): string {
  // Le lieu (journal du stock, commandes) : sa colonne ne paraît que si une ligne en a un. À un seul stock, le
  // fichier est celui d'avant.
  const prevues = EXPORTS[quoi].colonnes.filter((c) => !c.si_remplie || lignes.some((l) => l[c.cle] !== null && l[c.cle] !== undefined));
  const colonnes: Colonne[] = !lignes.some((l) => l.lieu) ? prevues.filter((c) => c.cle !== "lieu")
    : prevues.some((c) => c.cle === "lieu") ? prevues : [...prevues, { cle: "lieu", titre: "Lieu" }];
  const tete = colonnes.map((c) => cellule(c.titre)).join(";");
  const corps = lignes.map((l) => colonnes.map((c) => {
    const brut = l[c.cle];
    if (c.de) return cellule(c.de(l));
    if (c.qui && nomDe && typeof brut === "string") return cellule(nomDe(brut));
    return cellule(c.mots && typeof brut === "string" ? (c.mots[brut] ?? brut) : valeur(brut, c.format));
  }).join(";"));
  return "﻿" + [tete, ...corps].join("\r\n") + "\r\n";
}
