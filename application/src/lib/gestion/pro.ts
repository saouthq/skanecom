import type { Role } from "@/lib/console/session";
import type { Moyen } from "@/lib/reglement";
import { enPhrase } from "@/lib/typographie";

/* ============================================================================
   LES COMPTES PROFESSIONNELS AU BACKOFFICE (module comptes_pro) — types,
   libellés et messages des écrans (supabase/migrations/…_comptes_pro.sql).
   ========================================================================== */

export type StatutPro = "demande" | "valide" | "refuse" | "retire";

export type ComptePro = {
  statut: StatutPro;
  raison_sociale: string;
  matricule_fiscal: string | null;
  metier: string | null;
  /** L'adresse de son siège : celle de ses factures. */
  adresse?: { ligne1: string; ville: string; code_postal: string | null } | null;
  message: string | null;
  motif: string | null;
  demande_le: string;
  /** Sans réponse, il a relancé la boutique (ou complété sa demande). */
  relance_le?: string | null;
  decide_le: string | null;
  decide_par?: string | null;
  /** « equipe » : ouvert par la boutique, sans demande du client. */
  origine?: "client" | "equipe";
  /** L'adresse que la boutique a donnée pour qu'il se connecte. */
  acces_email?: string | null;
  /** Ses conditions de règlement (réglage paiement.echeance) ; null : à la livraison. */
  reglement_moyen?: Moyen | null;
  reglement_delai?: number | null;
};

export type LigneComptePro = ComptePro & {
  client_id: string;
  nom: string | null;
  telephone: string;
  commandes: number;
  refus: number;
  niveau_risque: "normal" | "surveille" | "bloque";
  /** Il s'est déjà connecté à la vitrine : ses prix pro s'y affichent. */
  en_ligne?: boolean;
};

export type FiltrePro = "demandes" | "valides" | "refuses";

export const FILTRES_PRO: { cle: FiltrePro; libelle: string; vide: string }[] = [
  { cle: "demandes", libelle: "Demandes", vide: "Aucune demande en attente : elles arrivent depuis « Mes commandes » de la boutique en ligne. Un client que vous connaissez n'a rien à demander : « Ouvrir un compte »." },
  { cle: "valides", libelle: "Comptes ouverts", vide: "Aucun compte professionnel ouvert." },
  { cle: "refuses", libelle: "Refusés ou retirés", vide: "Aucun compte refusé ni retiré." },
];

export type ListeComptesPro = {
  filtre: FiltrePro;
  actif: boolean;
  compteurs: Record<FiltrePro, number>;
  /** Combien de comptes sous ce filtre (la liste en rend une page). */
  total: number;
  comptes: LigneComptePro[];
};

export type FicheComptePro = {
  actif: boolean;
  /** Comment on se connecte à la vitrine (réglage compte.verification). */
  verification?: string | null;
  /** La boutique fait des échéances (réglage paiement.echeance). */
  echeance?: boolean;
  compte: ComptePro | null;
  journal: { le: string; avant: { statut: StatutPro } | null; apres: { statut: StatutPro; motif: string | null } | null; auteur: string | null }[];
};

export const LIBELLES_STATUT_PRO: Record<StatutPro, string> = {
  demande: "Demande en attente",
  valide: "Compte ouvert",
  refuse: "Refusée",
  retire: "Retiré",
};

export const CLASSES_STATUT_PRO: Record<StatutPro, string> = {
  demande: "ui-etat ui-etat-point ui-etat-ambre",
  valide: "ui-etat ui-etat-point ui-etat-vert",
  refuse: "ui-etat ui-etat-point ui-etat-rouge",
  retire: "ui-etat",
};

/** Qui ouvre, refuse ou retire un compte pro, et fixe les prix pro : un prix. */
export const PEUT_DECIDER_PRO: Role[] = ["proprietaire", "admin"];

/** Les trois champs d'un siège (components/console/ChampsSiege.tsx) ; null : tous vides. La base juge le reste. */
export function lisSiege(f: { get(cle: string): unknown }): { ligne1: string; ville: string; code_postal: string } | null {
  const t = (cle: string) => String(f.get(cle) ?? "").trim();
  const siege = { ligne1: t("ligne1"), ville: t("ville"), code_postal: t("code_postal") };
  return siege.ligne1 || siege.ville || siege.code_postal ? siege : null;
}

/** Par où il se connectera : son numéro, son adresse, ou l'un des deux ; null : il lui faut une adresse que la boutique n'a pas. */
export function accesDe(verification: string | null | undefined, email: string | null | undefined): string | null {
  if (verification === "sms") return "avec ce numéro";
  if (verification === "email") return email ? `avec l'adresse ${email}` : null;
  return email ? `avec ce numéro ou l'adresse ${email}` : "avec ce numéro";
}
/** Le message WhatsApp prêt, quand la boutique lui a ouvert son compte. */
export function messageCompteOuvert(boutique: string, prenom: string, vitrine: string | null, acces: string | null): string {
  return `Bonjour${prenom ? ` ${prenom}` : ""}, ici ${boutique}. Votre compte professionnel est ouvert : connectez-vous${acces ? ` ${acces}` : ""}${vitrine ? ` sur ${vitrine}/compte` : " sur notre boutique en ligne"}, et vos prix professionnels s'affichent partout.`;
}

/** Le même, pour une demande refusée : la raison est déjà dans son compte, WhatsApp la dit aussi. */
export function messageDemandeRefusee(boutique: string, prenom: string, motif: string | null): string {
  return `Bonjour${prenom ? ` ${prenom}` : ""}, ici ${boutique}. Nous avons lu votre demande de compte professionnel, et nous ne pouvons pas l'ouvrir pour l'instant${motif ? ` : ${enPhrase(motif)}` : "."} Vous pouvez nous répondre ici.`;
}

/** Aucun message n'a pu partir tout seul : ce que l'équipe envoie elle-même (alpha, clients N033). */
export function messageDecisionPro(boutique: string, prenom: string, vitrine: string | null, compte: Pick<ComptePro, "statut" | "motif">): string | null {
  if (compte.statut === "valide") return messageCompteOuvert(boutique, prenom, vitrine, null);
  return compte.statut === "refuse" ? messageDemandeRefusee(boutique, prenom, compte.motif) : null;
}

export function messagePro(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Votre rôle dans l'équipe ne permet pas ce geste : un compte professionnel ouvre des prix, il revient à la direction.";
    case "change":
      return "Le compte a changé entre-temps (un collègue, ou le client) : il est à jour ci-dessous, vérifiez avant de recommencer.";
    case "module":
      return "Le module des comptes professionnels n'est pas actif pour cette boutique.";
    case "client":
      return "Ce client n'existe pas dans cette boutique.";
    case "nom":
    case "telephone":
    case "email":
    case "raison_sociale":
    case "adresse":
    case "pro":
    case "bloque":
    case "deja":
      return `${message}.`;
    default:
      return message;
  }
}
