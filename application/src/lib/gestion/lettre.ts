import type { Role } from "@/lib/console/session";

/* ============================================================================
   LA LETTRE AU BACKOFFICE (…_lettre_information.sql) — les inscrits, leurs
   comptes, et qui peut retirer une adresse ou les exporter.
   ========================================================================== */

export type EcranLettre = {
  actif: boolean;
  compteurs: { inscrits: number; a_confirmer: number; nouveaux_30j: number; desinscrits_30j: number };
  semaines: { semaine: string; inscrits: number; desinscrits: number }[];
  trouves: number;
  abonnes: { id: string; email: string; inscrit_le: string; page: string | null }[];
};

/** Retirer une adresse, exporter la liste : propriétaire, administrateur. */
export const PEUT_RETIRER: Role[] = ["proprietaire", "admin"];

export function messageLettre(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Seuls le propriétaire et l'administrateur retirent une adresse.";
    case "inconnu":
      return "Cette adresse n'est plus inscrite : un collègue l'a peut-être déjà retirée.";
    default:
      return message;
  }
}

/** Une lettre écrite aux inscrits (migration …_lettre_envoi.sql). */
export type Campagne = {
  id: string; sujet: string; texte: string; lien: string | null; lien_libelle: string | null;
  statut: "brouillon" | "en_cours" | "envoyee" | "arretee";
  cree_le: string; modifie_le: string; lancee_le: string | null; finie_le: string | null; par: string | null;
  destinataires: number; partis: number; echecs: number;
};

export type EcranCampagnes = {
  inscrits: number;
  /** Le quota d'e-mails du mois (null : aucun plafond fixé), ce qui est parti, ce qui reste. */
  quota: number | null; envoyes: number; reste: number | null;
  /** Une lettre par jour : quand la prochaine pourra partir (null : maintenant). */
  prochaine_le: string | null;
  campagnes: Campagne[];
};

/** Écrire et envoyer la lettre : propriétaire, administrateur. */
export const PEUT_ECRIRE_LETTRE: Role[] = ["proprietaire", "admin"];

export function messageCampagne(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role": return "Seuls le propriétaire et l'administrateur écrivent et envoient la lettre.";
    case "sujet": case "texte": case "lien": case "lien_libelle": case "nombre":
    case "trop": case "inscrits": case "quota": case "volume": case "boutique": case "campagne":
      return `${message}.`;
    default: return message;
  }
}
