import { formateMontant } from "@/lib/prix";
import { LIBELLES_ORIGINE_REFUS, LIBELLES_STATUT } from "@/lib/gestion/libelles";
import { LIBELLES_MOTIF } from "@/lib/gestion/catalogue";
import { LIBELLES_STATUT_SAV } from "@/lib/gestion/sav";

/* ============================================================================
   L'EXPORT DES DONNÉES (B8) — les jeux que la base rend
   (…_gestion_export.sql), mis en colonnes pour un tableur.

   Le format est celui qu'Excel ouvre tel quel en français : point-virgule
   entre les colonnes, montants en « 189,000 », dates à l'heure de Tunis,
   UTF-8 avec BOM (les accents restent des accents), fins de ligne CRLF.
   ========================================================================== */

type Format = "texte" | "montant" | "date" | "jour" | "oui_non" | "nombre";
/** Une colonne codée (« cod », « livree ») s'écrit avec les mots de l'écran
 *  (revue de Luna, C3) : le comptable lit « Paiement à la livraison ». */
type Colonne = { cle: string; titre: string; format?: Format; mots?: Record<string, string> };

const ORIGINES: Record<string, string> = { vitrine: "Vitrine", differee: "Vitrine", manuelle: "Saisie par l'équipe", import: "Import" };
const CANAUX: Record<string, string> = {
  telephone: "Téléphone", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", magasin: "Magasin", autre: "Autre",
};
const LIVRAISONS: Record<string, string> = { domicile: "À domicile", retrait: "Retrait en magasin" };
const PAIEMENTS: Record<string, string> = { cod: "Paiement à la livraison", konnect: "En ligne (Konnect)", flouci: "En ligne (Flouci)" };
const STATUTS_PAIEMENT: Record<string, string> = { en_attente: "En attente", paye: "Payé", echoue: "Échoué", rembourse: "Remboursé" };
const CONFIANCES: Record<string, string> = { normal: "Normale", surveille: "À surveiller", bloque: "Bloqué" };

export const EXPORTS: Record<string, { titre: string; aide: string; colonnes: Colonne[]; module?: string; reglage?: string }> = {
  commandes: {
    titre: "Commandes",
    aide: "Une ligne par commande : client, adresse, montants, étapes.",
    colonnes: [
      { cle: "numero", titre: "Numéro" }, { cle: "date", titre: "Date", format: "date" }, { cle: "statut", titre: "Statut", mots: LIBELLES_STATUT },
      { cle: "origine", titre: "Origine", mots: ORIGINES }, { cle: "canal", titre: "Canal", mots: CANAUX }, { cle: "saisie_par", titre: "Saisie par" },
      { cle: "nom", titre: "Nom" }, { cle: "telephone", titre: "Téléphone" },
      { cle: "email", titre: "E-mail" }, { cle: "mode_livraison", titre: "Livraison", mots: LIVRAISONS },
      { cle: "adresse", titre: "Adresse" }, { cle: "complement", titre: "Complément" },
      { cle: "ville", titre: "Ville" }, { cle: "gouvernorat", titre: "Gouvernorat" }, { cle: "code_postal", titre: "Code postal" },
      { cle: "zone", titre: "Zone" }, { cle: "sous_total", titre: "Sous-total", format: "montant" },
      { cle: "frais_livraison", titre: "Frais de livraison", format: "montant" }, { cle: "remise", titre: "Remise", format: "montant" }, { cle: "code_promo", titre: "Code promo" },
      { cle: "total", titre: "Total", format: "montant" }, { cle: "paiement", titre: "Paiement", mots: PAIEMENTS },
      { cle: "statut_paiement", titre: "Statut du paiement", mots: STATUTS_PAIEMENT }, { cle: "transporteur", titre: "Transporteur" },
      { cle: "suivi", titre: "Numéro de suivi" }, { cle: "refus_origine", titre: "Refus : origine", mots: LIBELLES_ORIGINE_REFUS },
      { cle: "refus_commentaire", titre: "Refus : commentaire" }, { cle: "motif_annulation", titre: "Motif d'annulation" },
      { cle: "note_client", titre: "Note du client" }, { cle: "confirmee_le", titre: "Confirmée le", format: "date" },
      { cle: "expediee_le", titre: "Expédiée le", format: "date" }, { cle: "livree_le", titre: "Livrée le", format: "date" },
      { cle: "conditions_acceptees_le", titre: "Conditions acceptées le", format: "date" },
    ],
  },
  articles: {
    titre: "Articles des commandes",
    aide: "Une ligne par article commandé, pour compter ce qui se vend.",
    colonnes: [
      { cle: "numero", titre: "Commande" }, { cle: "date", titre: "Date", format: "date" }, { cle: "statut", titre: "Statut", mots: LIBELLES_STATUT },
      { cle: "produit", titre: "Produit" }, { cle: "declinaison", titre: "Déclinaison" }, { cle: "reference", titre: "Référence" },
      { cle: "quantite", titre: "Quantité", format: "nombre" }, { cle: "prix_unitaire", titre: "Prix unitaire", format: "montant" },
      { cle: "total", titre: "Total", format: "montant" },
    ],
  },
  clients: {
    titre: "Clients",
    aide: "Coordonnées, commandes, refus, confiance, note de l'équipe.",
    colonnes: [
      { cle: "nom", titre: "Nom" }, { cle: "telephone", titre: "Téléphone" }, { cle: "email", titre: "E-mail" },
      { cle: "compte", titre: "Compte", format: "oui_non" }, { cle: "commandes", titre: "Commandes", format: "nombre" },
      { cle: "refus", titre: "Refus", format: "nombre" }, { cle: "confiance", titre: "Confiance", mots: CONFIANCES },
      { cle: "depuis", titre: "Client depuis", format: "date" }, { cle: "note", titre: "Note de l'équipe" },
    ],
  },
  catalogue: {
    titre: "Catalogue",
    aide: "Une ligne par déclinaison : prix, stock, seuil d'alerte.",
    colonnes: [
      { cle: "produit", titre: "Produit" }, { cle: "adresse", titre: "Adresse" }, { cle: "en_vitrine", titre: "En vitrine", format: "oui_non" },
      { cle: "marque", titre: "Marque" }, { cle: "rayon", titre: "Rayon" }, { cle: "reference", titre: "Référence" },
      { cle: "declinaison", titre: "Déclinaison" }, { cle: "prix", titre: "Prix", format: "montant" },
      { cle: "prix_barre", titre: "Prix barré", format: "montant" }, { cle: "stock", titre: "Stock", format: "nombre" },
      { cle: "alerte_sous", titre: "Alerte sous", format: "nombre" }, { cle: "en_vente", titre: "En vente", format: "oui_non" },
      { cle: "poids_grammes", titre: "Poids (g)", format: "nombre" },
    ],
  },
  stock: {
    titre: "Journal du stock",
    aide: "Chaque réception, vente, retour, inventaire et casse.",
    colonnes: [
      { cle: "date", titre: "Date", format: "date" }, { cle: "reference", titre: "Référence" }, { cle: "produit", titre: "Produit" },
      { cle: "motif", titre: "Motif", mots: LIBELLES_MOTIF }, { cle: "mouvement", titre: "Mouvement", format: "nombre" },
      { cle: "stock_apres", titre: "Stock après", format: "nombre" }, { cle: "commande", titre: "Commande" },
      { cle: "auteur", titre: "Auteur" }, { cle: "commentaire", titre: "Commentaire" },
    ],
  },
  sav: {
    titre: "Service après-vente",
    aide: "Une ligne par demande : l'article, ce qu'a dit le client, comment elle s'est close.",
    module: "sav",
    colonnes: [
      { cle: "numero", titre: "Demande" }, { cle: "date", titre: "Date", format: "date" }, { cle: "statut", titre: "Statut", mots: LIBELLES_STATUT_SAV },
      { cle: "issue", titre: "Issue" }, { cle: "commande", titre: "Commande" }, { cle: "nom", titre: "Nom" },
      { cle: "telephone", titre: "Téléphone" }, { cle: "produit", titre: "Produit" }, { cle: "declinaison", titre: "Déclinaison" },
      { cle: "reference", titre: "Référence" }, { cle: "numero_serie", titre: "Numéro de série" },
      { cle: "description", titre: "Description" }, { cle: "cloturee_le", titre: "Close le", format: "date" },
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
    aide: "Un versement par ligne : le livreur, le reçu, l'attendu, l'écart, les colis couverts.",
    colonnes: [
      { cle: "recu_le", titre: "Reçu le", format: "jour" }, { cle: "transporteur", titre: "Transporteur" },
      { cle: "recu", titre: "Reçu", format: "montant" }, { cle: "attendu", titre: "Attendu", format: "montant" },
      { cle: "ecart", titre: "Écart", format: "montant" }, { cle: "colis", titre: "Colis", format: "nombre" },
      { cle: "commandes", titre: "Commandes" }, { cle: "reference", titre: "Référence" }, { cle: "note", titre: "Note" },
      { cle: "auteur", titre: "Saisi par" }, { cle: "saisi_le", titre: "Saisi le", format: "date" },
      { cle: "annule_le", titre: "Annulé le", format: "date" },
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

/** Un tableau quelconque, au même format (la console : journal, tableau de bord). */
export function tableurCsv(titres: string[], lignes: string[][]): string {
  return "\uFEFF" + [titres, ...lignes].map((l) => l.map(cellule).join(";")).join("\r\n") + "\r\n";
}

export function versCsv(quoi: string, lignes: Record<string, unknown>[]): string {
  // Le lieu (journal du stock, commandes) : la base ne le donne qu'à une boutique qui en a plusieurs.
  const colonnes: Colonne[] = lignes.some((l) => "lieu" in l) ? [...EXPORTS[quoi].colonnes, { cle: "lieu", titre: "Lieu" }] : EXPORTS[quoi].colonnes;
  const tete = colonnes.map((c) => cellule(c.titre)).join(";");
  const corps = lignes.map((l) => colonnes.map((c) => {
    const brut = l[c.cle];
    return cellule(c.mots && typeof brut === "string" ? (c.mots[brut] ?? brut) : valeur(brut, c.format));
  }).join(";"));
  return "﻿" + [tete, ...corps].join("\r\n") + "\r\n";
}
