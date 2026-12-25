import { dateFr } from "@/lib/dates";
/* ============================================================================
   LES ARRIVAGES ANNONCÉS — ce que rend public.gestion_arrivages, et les mots
   des refus de gestion_enregistrer_arrivage, gestion_recevoir_arrivage et
   gestion_annuler_arrivage (…_precommandes.sql, migration 88).

   Un arrivage annoncé (un conteneur, un camion) dit ce qui va arriver et
   quand : avec le réglage catalogue.precommandes, ses déclinaisons épuisées
   se précommandent sur la vitrine, dans la limite de ce qu'il apporte. À la
   réception, les précommandes sont servies d'abord, dans l'ordre des
   commandes.
   ========================================================================== */

export type LigneArrivage = {
  variante_id: string;
  sku: string;
  produit: string;
  libelle: string | null;
  quantite: number;
  stock: number;
  /** Précommandé sur cet arrivage et pas encore servi. */
  precommandees: number;
};

export type Arrivage = {
  id: string;
  nom: string;
  date_prevue: string;
  note: string | null;
  statut: "attendu" | "recu" | "annule";
  recu_le: string | null;
  cree_le: string;
  lignes: LigneArrivage[];
  /** Les commandes qui l'attendent encore. */
  commandes: number;
};

export type EcranArrivages = {
  /** Le réglage catalogue.precommandes. */
  actif: boolean;
  arrivages: Arrivage[];
  /** Toutes les commandes qui attendent un arrivage. */
  en_attente: number;
};

export type ReceptionArrivage = {
  nom: string; pieces: number; declinaisons: number; servies: string[]; en_attente: number;
  /** Le suivi des achats allumé, et des pièces manquaient : le nouvel arrivage qui les attend. */
  reliquat: { id: string; nom: string; pieces: number; date_prevue: string } | null;
  /** Combien de prix d'achat moyens ont changé ; null pour qui ne les voit pas. */
  prix_changes: number | null;
};

const MESSAGES: Record<string, string> = {
  role: "Seuls le propriétaire, l'administrateur et la préparation annoncent et reçoivent les arrivages.",
  nom: "Le nom de l'arrivage : de 2 à 60 caractères (« Conteneur d'octobre »).",
  date: "La date prévue : aujourd'hui ou plus tard, dans l'année qui vient.",
  note: "La note est trop longue (300 caractères).",
  lignes: "Indiquez au moins une version et la quantité attendue.",
  quantite: "Une quantité est illisible : un nombre entier de pièces, de 1 à 100 000.",
  variante: "Une version a été retirée de la vente entre-temps : la liste est à jour.",
  double: "Une version apparaît deux fois.",
  introuvable: "Cet arrivage n'existe pas (ou plus) dans la boutique.",
  etat: "Cet arrivage est déjà reçu ou annulé.",
  pas_recu: "Cet arrivage n'est pas encore reçu : ses prix se changent dans « Changer ».",
  pas_recue: "Une version n'est pas arrivée avec cet arrivage : son prix ne se corrige pas ici.",
  change: "Ce prix a été corrigé pendant que vous écriviez : relisez-le ci-dessous. Rien n'est enregistré.",
  commentaire: "La note est trop longue (300 caractères).",
  prix_achat: "Un prix d'achat est illisible : écrivez par exemple 120,500.",
};

export function messageArrivage(indice: string | undefined, message: string): string {
  return (indice && MESSAGES[indice]) || message || "L'arrivage n'a pas pu être enregistré.";
}

const JOUR = dateFr({ weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Tunis" });
const JOUR_COURT = dateFr({ day: "numeric", month: "short", timeZone: "Africa/Tunis" });

/** « jeudi 17 octobre » : une date sans heure (AAAA-MM-JJ). */
export function jourArrivage(date: string): string {
  return JOUR.format(new Date(`${date.slice(0, 10)}T12:00:00`));
}

/** « 17 oct. » : la même, pour une pastille. */
export function jourArrivageCourt(date: string): string {
  return JOUR_COURT.format(new Date(`${date.slice(0, 10)}T12:00:00`));
}

/** Dans combien de jours (0 = aujourd'hui, négatif = en retard), à Tunis. */
export function joursAvant(date: string, maintenant: Date = new Date()): number {
  const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(maintenant);
  return Math.round((Date.parse(`${date.slice(0, 10)}T00:00:00Z`) - Date.parse(`${aujourdhui}T00:00:00Z`)) / 86_400_000);
}

/** La pastille d'un article à réassortir : quand il arrive ; le jour passé, qu'il se fait attendre. « Arrive le 15 févr. » se
 *  lisait encore le 1er mars (alpha, dernier tour). */
export function pastilleArrivage(date: string, maintenant: Date = new Date()): { texte: string; enRetard: boolean } {
  const enRetard = joursAvant(date, maintenant) < 0;
  return { texte: enRetard ? `Attendu depuis le ${jourArrivageCourt(date)}` : `Arrive le ${jourArrivageCourt(date)}`, enRetard };
}
