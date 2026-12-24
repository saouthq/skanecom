/* ============================================================================
   LE SERVICE APRÈS-VENTE — les mots du backoffice et de la vitrine pour une
   demande (…_sav.sql) : ses étapes, comment elle s'est close.
   ========================================================================== */

import type { Role } from "@/lib/console/session";
import { formateMontant, valeurRendue } from "@/lib/prix";

export type StatutSav = "nouvelle" | "en_cours" | "resolue" | "refusee";

/** Qui traite une demande (la prendre en charge, noter, clore) : la lecture
 *  seule la consulte — la pastille « à rappeler » ne l'appelle pas. */
export const PEUT_TRAITER_SAV: Role[] = ["proprietaire", "admin", "confirmateur", "preparateur"];

export const ETAPES_SAV = [
  { cle: "nouvelles", libelle: "Nouvelles", vide: "Aucune demande en attente : tout le monde a été rappelé." },
  { cle: "en_cours", libelle: "En cours", vide: "Aucune demande en cours de traitement." },
  { cle: "closes", libelle: "Closes", vide: "Aucune demande close pour le moment." },
] as const;

export type EtapeSav = (typeof ETAPES_SAV)[number]["cle"];

export const LIBELLES_STATUT_SAV: Record<StatutSav, string> = {
  nouvelle: "Nouvelle",
  en_cours: "En cours",
  resolue: "Résolue",
  refusee: "Refusée",
};

/** Comment une demande est résolue. */
export const ISSUES_RESOLUE: Record<string, string> = {
  reparation: "Réparé",
  echange: "Échangé",
  remboursement: "Remboursé",
  conseil: "Conseil donné",
  autre: "Autre",
};

/** Pourquoi une demande est refusée. */
export const ISSUES_REFUS: Record<string, string> = {
  hors_garantie: "Hors garantie",
  mauvaise_utilisation: "Mauvaise utilisation",
  non_constate: "Défaut non constaté",
  autre: "Autre",
};

export function libelleIssue(statut: string, issue: string | null): string | null {
  if (!issue) return null;
  return (statut === "refusee" ? ISSUES_REFUS : ISSUES_RESOLUE)[issue] ?? issue;
}

export function etapeSavDe(statut: string): EtapeSav {
  return statut === "nouvelle" ? "nouvelles" : statut === "en_cours" ? "en_cours" : "closes";
}

/** L'article d'une demande, vu du retour (gestion_sav, clé « retour ») : ce qui reste à rendre et ce qui l'a été. */
export type RetourSav = {
  possible: boolean;
  /** Les pièces de la ligne qui ne sont pas encore revenues. */
  reste: number;
  /** Ce que le client a payé la pièce, remises comprises. */
  prix_millimes: number;
  /** La ligne : ses pièces, et ce qu'il en a payé en tout (private.valeurs_des_lignes). */
  quantite: number;
  valeur_millimes: number;
  /** On ne rend pas plus que cela sur la commande. */
  max_millimes: number;
  /** Il règle plus tard : ce qu'il doit encore, ce qu'il a déjà réglé. */
  du_millimes: number;
  regle_millimes: number;
  /** La part réglée avec un avoir. */
  par_avoir_millimes: number;
  en_catalogue: boolean;
  faits: { quantite: number; remis_en_stock: boolean; /** Remplacée sans être reprise. */ gardee?: boolean; mode: string; montant_millimes: number; le: string; autres: boolean; echange?: string;
    avoir?: { code: string; fin: string | null; solde_millimes: number } }[];
};

/** Comment rembourser au SAV : ce que la base accepte pour cette commande (gestion_retour_client), le plus juste d'abord.
 *  Une pièce déjà remboursée sur la commande : « Déjà remboursé » vient en premier. */
export function modesAuSav(r: Pick<RetourSav, "du_millimes" | "regle_millimes" | "par_avoir_millimes" | "faits">): [string, string][] {
  const modes: [string, string][] = [];
  if (r.faits.some((x) => x.montant_millimes > 0 && !x.echange)) modes.push(["deja", "Déjà remboursé, noté sur la commande"]);
  if (r.du_millimes > 0) modes.push(["deduit", "Déduit de ce qu'il doit encore"]);
  if (r.du_millimes <= 0 || r.regle_millimes > 0) modes.push(["especes", "En espèces"], ["virement", "Par virement"]);
  if (r.du_millimes <= 0 || r.regle_millimes > 0 || r.par_avoir_millimes > 0) modes.push(["avoir", "Un avoir, valable un an"]);
  return modes;
}

/** Le montant proposé : les pièces touchées, leur part entière de la ligne (comme le retour sur la commande), sans
 *  dépasser ce que la commande peut encore rendre. */
export function proposeAuSav(r: Pick<RetourSav, "reste" | "quantite" | "valeur_millimes" | "max_millimes" | "du_millimes">, quantite: number): number {
  const pieces = Math.min(Math.max(quantite, 1), Math.max(r.reste, 1));
  const plafond = r.du_millimes > 0 ? Math.min(r.max_millimes, r.du_millimes) : r.max_millimes;
  return Math.min(valeurRendue({ valeur: r.valeur_millimes, quantite: r.quantite, deja: r.quantite - r.reste }, pieces), plafond);
}

/** « 189,000 TND rendus en espèces », « 189,000 TND déduits de ce qu'il doit », « Échangé contre une autre pièce ». */
export function direFait(x: Pick<RetourSav["faits"][number], "mode" | "montant_millimes" | "echange">): string {
  if (x.echange || x.mode === "echange") return "Échangé contre une autre pièce";
  if (x.montant_millimes <= 0) return "Repris, rien n'est rendu";
  if (x.mode === "deduit") return `${formateMontant(x.montant_millimes)} TND déduits de ce qu'il doit`;
  return `${formateMontant(x.montant_millimes)} TND rendus ${x.mode === "virement" ? "par virement" : x.mode === "avoir" ? "en avoir" : "en espèces"}`;
}

/** Le message WhatsApp prêt à envoyer au client, au sujet de sa demande. */
export function messageSav(c: { prenom: string; boutique: string; numero: string; produit: string; /** Il en a déjà joint : on ne les redemande pas. */ photos?: boolean }): string {
  return `Bonjour ${c.prenom}, c'est ${c.boutique} au sujet de votre demande ${c.numero} (${c.produit}). `
    + (c.photos ? "Merci pour vos photos. Quand êtes-vous disponible ?" : "Pouvez-vous nous envoyer une photo du problème, et nous dire quand vous êtes disponible ?");
}

/** Le texte d'une erreur de la base, pour l'équipe. */
export function erreurSav(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Votre rôle ne permet pas ce geste : la lecture seule ne traite pas les demandes.";
    case "etape":
      return "La demande a changé entre-temps (un collègue a agi) : la fiche est à jour, relisez-la.";
    default:
      return message;
  }
}
