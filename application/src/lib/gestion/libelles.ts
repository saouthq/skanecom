import { formatePrix } from "@/lib/prix";
import type { Role } from "@/lib/console/session";
import type { MessageDu } from "@/lib/messages/commandes";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LE BACKOFFICE DES BOUTIQUES — ses libellés et ses petits outils.

   Outil de SkanEcom, en français (comme la console) : les mots du métier
   du paiement à la livraison, tels que l'équipe d'une boutique les dit.
   ========================================================================== */

export const LIBELLES_ROLE: Record<string, string> = {
  proprietaire: "Propriétaire",
  admin: "Administrateur",
  confirmateur: "Confirmation",
  preparateur: "Préparation",
  vendeur: "Magasin",
  comptable: "Comptabilité",
  lecture: "Lecture seule",
};

/** Qui appelle les clients et confirme leurs commandes : les appels, le
 *  compteur « à confirmer » et l'ordre d'appel ne se montrent qu'à eux (la
 *  lecture seule consulte, la préparation prépare). */
export const PEUT_CONFIRMER: Role[] = ["proprietaire", "admin", "confirmateur"];
/** Répondre à ce que le client dit de sa commande : le magasin aussi, pour les siennes (public.gestion_repondre_demande). */
export const PEUT_REPONDRE: Role[] = [...PEUT_CONFIRMER, "vendeur"];

export const LIBELLES_STATUT: Record<string, string> = {
  a_arbitrer: "À vérifier",
  recue: "À confirmer",
  confirmee: "Confirmée",
  expediee: "Expédiée",
  livree: "Livrée",
  refusee: "Refusée",
  annulee: "Annulée",
};

/** Une commande à retirer en magasin suit le même cycle, sous d'autres
 *  mots : prête au retrait, retirée, non retirée. */
const STATUTS_RETRAIT: Record<string, string> = {
  expediee: "Prête au retrait",
  livree: "Retirée",
  refusee: "Non retirée",
};

export function libelleStatut(statut: string, mode?: string | null): string {
  return (mode === "retrait" ? STATUTS_RETRAIT[statut] : undefined) ?? LIBELLES_STATUT[statut] ?? statut;
}

/** Les étapes de la liste, dans l'ordre du travail. */
export const ETAPES = [
  { cle: "a_confirmer", libelle: "À confirmer", vide: "Aucune commande à confirmer. Les nouvelles commandes arrivent ici." },
  { cle: "a_preparer", libelle: "À préparer", vide: "Aucune commande confirmée en attente de préparation." },
  // Les précommandes sur arrivage (réglage catalogue.precommandes) et les devis acceptés avant que tout soit en
  // stock : l'onglet ne paraît que s'il en attend.
  { cle: "precommandes", libelle: "Attendent des pièces", vide: "Aucune commande n'attend d'arrivage." },
  { cle: "expediees", libelle: "Expédiées", vide: "Aucune commande chez le livreur." },
  { cle: "cloturees", libelle: "Clôturées", vide: "Les commandes livrées, refusées ou annulées se retrouvent ici." },
  { cle: "toutes", libelle: "Toutes", vide: "Aucune commande pour le moment." },
] as const;

export type Etape = (typeof ETAPES)[number]["cle"];

export const LIBELLES_ORIGINE_REFUS: Record<string, string> = {
  client: "Le client a refusé le colis",
  livreur: "Problème du livreur",
  injoignable: "Client injoignable à la livraison",
  autre: "Autre raison",
};

/** Pourquoi une commande n'a pas été retirée (même origine en base qu'un
 *  refus à la livraison, sans le livreur). */
export const LIBELLES_ORIGINE_NON_RETRAIT: Record<string, string> = {
  client: "Le client a renoncé",
  injoignable: "Jamais venu, injoignable",
  autre: "Autre raison",
};

export const LIBELLES_RESULTAT: Record<string, string> = {
  confirmee: "Confirmée",
  injoignable: "Injoignable",
  /** Manqué, mais le client a écrit, relancé ou corrigé sa commande depuis (private.dernier_appel). */
  manifeste: "S'est manifesté depuis",
  rappeler: "À rappeler",
  refus: "Refus du client",
};

export const LIBELLES_CANAL: Record<string, string> = {
  appel: "Appel",
  whatsapp: "WhatsApp",
  sms: "SMS",
};

const HEURE = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });
const JOUR = dateFr({ day: "numeric", month: "short", timeZone: "Africa/Tunis" });
const JOUR_AN = dateFr({ day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Tunis" });
const JOUR_CLE = new Intl.DateTimeFormat("fr-CA", { timeZone: "Africa/Tunis" });

/** « à 14:02 » aujourd'hui, « hier à 09:15 », « 27 sept. à 18:40 » ensuite
 *  — à l'heure de Tunis ; l'année se lit quand ce n'est pas celle en cours
 *  (« 2 déc. 2025 » : sans elle, on croirait à une date à venir). */
export function quand(iso: string, maintenant = new Date()): string {
  const d = new Date(iso);
  const jour = JOUR_CLE.format(d);
  if (jour === JOUR_CLE.format(maintenant)) return `aujourd'hui à ${HEURE.format(d)}`;
  if (jour === JOUR_CLE.format(new Date(maintenant.getTime() - 86_400_000))) return `hier à ${HEURE.format(d)}`;
  const autreAnnee = jour.slice(0, 4) !== JOUR_CLE.format(maintenant).slice(0, 4);
  return `${(autreAnnee ? JOUR_AN : JOUR).format(d)} à ${HEURE.format(d)}`;
}

/** « il y a 12 min », « il y a 3 h », « il y a 2 j » : l'âge d'une commande
 *  qui attend, pour servir la plus ancienne d'abord. */
export function age(iso: string, maintenant = new Date()): string {
  const minutes = Math.max(0, Math.round((maintenant.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const heures = Math.round(minutes / 60);
  if (heures < 24) return `il y a ${heures} h`;
  return `il y a ${Math.round(heures / 24)} j`;
}

/** « +21655666777 » → « +216 55 666 777 ». */
export function telephoneLisible(numero: string): string {
  const huit = numero.replace(/\D/g, "").replace(/^216(?=\d{8}$)/, "");
  return /^\d{8}$/.test(huit) ? `+216 ${huit.slice(0, 2)} ${huit.slice(2, 5)} ${huit.slice(5)}` : numero;
}

/** Vendu au comptoir sans rien laisser : la base l'appelle « Client comptoir » (public.gestion_saisir_commande). */
export const dePassage = (c: { nom: string; telephone: string }): boolean => !c.telephone && c.nom === "Client comptoir";
/** Comment on l'appelle dans une phrase : son prénom, ou « le client » (alpha, Mourad N104 : « Prévenir Client »). */
export const prenomDuClient = (c: { nom: string; telephone: string }): string => (dePassage(c) ? "le client" : c.nom.trim().split(/\s+/)[0]);
/** « le client » en tête de phrase. */
export const enTete = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

export function lienAppel(numero: string): string {
  return `tel:${numero.replace(/[^\d+]/g, "")}`;
}

/** Le message WhatsApp de confirmation, prêt à envoyer. */
export function lienWhatsApp(numero: string, texte: string): string {
  return `https://wa.me/${numero.replace(/\D/g, "")}?text=${encodeURIComponent(texte)}`;
}

/** Le même message par SMS, dans l'application Messages du téléphone (qui n'a pas WhatsApp n'a que ça). */
export function lienSms(numero: string, texte: string): string {
  return `sms:${numero.replace(/[^\d+]/g, "")}?body=${encodeURIComponent(texte)}`;
}

/** « … notre retard. » : ce qu'on cite dans une phrase laisse son point à la phrase. */
export const sansPoint = (texte: string) => texte.trim().replace(/(?<!\.)\.$/, "");

/** Après plusieurs appels manqués : le dernier message, avec le jour où ses articles retournent en vente. */
export function messageDernierEssai(c: { prenom: string; boutique: string; numero: string; appels: number; limite: Date }): string {
  const jour = dateFr({ weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Tunis" }).format(c.limite);
  return (
    `Bonjour ${c.prenom}, ici ${c.boutique}. Nous vous avons appelé ${c.appels} fois pour votre commande ${c.numero}, sans vous joindre. ` +
    `Répondez-nous ici avant ${jour} : sans nouvelles, nous l'annulerons et remettrons ses articles en vente. Merci.`
  );
}

export function messageConfirmation(c: {
  prenom: string;
  boutique: string;
  numero: string;
  totalMillimes: number;
  articles: number;
  ville: string | null;
  /** La ville du magasin, pour une commande à retirer. */
  retraitA?: string | null;
  /** Rien à payer à la remise : réglée en ligne, ou plus tard ; ce qu'il doit alors, et comment (« par virement, 30 jours… »). */
  payee?: boolean;
  plusTard?: { reste_millimes: number; comment: string } | null;
  /** « C'est moi qui paie » : un cadeau que le client règle avant l'envoi, jamais à la livraison. */
  jePaie?: boolean;
}): string {
  const articles = `${c.articles} article${c.articles > 1 ? "s" : ""}`;
  const paiement = c.totalMillimes === 0 || (c.plusTard && c.plusTard.reste_millimes <= 0) ? "rien à régler"
    : c.payee ? "déjà payée en ligne"
    : c.plusTard ? `${formatePrix(c.plusTard.reste_millimes)} à régler ${c.plusTard.comment}`
    : c.jePaie ? `${formatePrix(c.totalMillimes)} à nous régler avant l'envoi`
    : `${formatePrix(c.totalMillimes)} à régler ${c.retraitA ? "au retrait" : "à la livraison"}`;
  if (c.retraitA) {
    return (
      `Bonjour ${c.prenom}, ici ${c.boutique}. Nous avons bien reçu votre commande ${c.numero} ` +
      `(${articles}, ${paiement}). ` +
      `Pouvez-vous nous confirmer que vous viendrez la retirer à notre magasin de ${c.retraitA} ? Merci.`
    );
  }
  return (
    `Bonjour ${c.prenom}, ici ${c.boutique}. Nous avons bien reçu votre commande ${c.numero} ` +
    `(${articles}, ${paiement}). ` +
    `Pouvez-vous nous confirmer la livraison à ${c.ville ?? "votre adresse"} ? Merci.`
  );
}

/** « Votre commande est prête » : le message WhatsApp d'une commande à
 *  retirer, une fois préparée. */
export function messagePrete(c: {
  prenom: string;
  boutique: string;
  numero: string;
  totalMillimes: number;
  /** Payée en ligne : rien à régler en la retirant. */
  payee?: boolean;
  /** Convenu avec un client professionnel : à une date, rien en la retirant ; comptant, ce qu'il doit et comment (« par chèque »). */
  plusTard?: { reste_millimes: number; comptant: boolean; par: string } | null;
  magasin: { nom?: string; adresse: string; ville: string; horaires: string | null };
}): string {
  const du = c.payee ? 0 : c.plusTard ? (c.plusTard.comptant ? c.plusTard.reste_millimes : 0) : c.totalMillimes;
  return (
    `Bonjour ${c.prenom}, ici ${c.boutique}. Votre commande ${c.numero} est prête : elle vous attend au magasin, ` +
    `${c.magasin.nom ? `${c.magasin.nom}, ` : ""}${c.magasin.adresse}, ${c.magasin.ville}${c.magasin.horaires ? ` (${c.magasin.horaires.charAt(0).toLowerCase()}${c.magasin.horaires.slice(1)})` : ""}. ` +
    // Un échange au même prix, une commande payée en ligne : ne pas réclamer d'argent.
    `${du <= 0 ? "Rien à régler en la retirant" : `À régler en la retirant${c.plusTard?.par ? `, ${c.plusTard.par}` : ""} : ${formatePrix(du)}`}. À bientôt !`
  );
}

/** Les refus de la base (indice HINT), dits pour l'équipe. */
export function messageRefus(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Votre rôle dans l'équipe ne permet pas ce geste.";
    case "change":
      // Le message de la base nomme le statut technique ; l'équipe, elle,
      // a besoin de savoir qu'un collègue vient d'agir.
      return "La commande a changé entre-temps : quelqu'un vient d'agir dessus. La fiche est à jour, vérifiez avant de recommencer.";
    case "deja":
      return "Un collègue lui a déjà répondu : relisez sa réponse ci-dessous.";
    case "commande":
      return "Cette commande n'existe pas dans cette boutique.";
    case "arrivage":
      return "Cette commande attend son arrivage : elle part quand ses pièces précommandées sont arrivées (Catalogue → Arrivages, Réceptionner).";
    default:
      return message;
  }
}

/** Les SMS et WhatsApp d'une commande, dans son historique. Chaque message a son libellé, sinon rien ne compile : l'équipe
 *  lisait « demande_suivi » pour celui qui prévient d'une demande faite sans se connecter. */
const LIBELLES_MESSAGE: Record<MessageDu["evenement"], string> = {
  recue: "commande reçue", confirmee: "confirmée", expediee: "remise au livreur", livree: "livrée", annulee: "annulée",
  modifiee: "modifiée", appel_manque: "appelé, sans vous joindre", retard: "en retard", refusee: "pas livrée", reponse: "votre réponse",
  demande_suivi: "demande faite au suivi",
};
/** Retirée au magasin, une commande n'est ni remise au livreur, ni livrée. */
const LIBELLES_MESSAGE_RETRAIT: Partial<typeof LIBELLES_MESSAGE> = { expediee: "prête au magasin", livree: "retirée", refusee: "pas retirée" };
export const libelleMessage = (evenement: string, retrait = false): string => {
  const e = evenement as MessageDu["evenement"];
  return (retrait ? LIBELLES_MESSAGE_RETRAIT[e] : undefined) ?? LIBELLES_MESSAGE[e] ?? evenement;
};
