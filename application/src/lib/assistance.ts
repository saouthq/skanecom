/* ============================================================================
   L'ASSISTANCE — les tickets entre l'équipe d'une boutique et SkanEcom
   (migration …_tickets.sql). Ce que les deux côtés partagent : les formes
   lues de la base, les libellés, les règles d'une pièce jointe.
   ========================================================================== */

export type EtatTicket = "ouvert" | "en_cours" | "attente" | "resolu";
export type CategorieTicket = "probleme" | "question" | "idee" | "abonnement";
export type CoteTicket = "boutique" | "skanecom";

export type ResumeTicket = {
  numero: number;
  sujet: string;
  categorie: CategorieTicket;
  bloquant: boolean;
  etat: EtatTicket;
  origine: CoteTicket;
  ouvert_le: string;
  ouvert_par: string | null;
  dernier_le: string;
  dernier_cote: CoteTicket;
  resolu_le: string | null;
  non_lu: boolean;
  messages: number;
  extrait: string | null;
};

export type MessageTicket = {
  id: string;
  cote: CoteTicket;
  /** Côté boutique : le nom du membre (SkanEcom répond sans nom) ; côté console : toujours. */
  auteur: string | null;
  moi: boolean;
  interne?: boolean;
  texte: string | null;
  capture: string | null;
  /** Un document joint (CSV, Excel, PDF) : son nom et son poids. Il se télécharge par une page qui revérifie qui demande. */
  fichier?: { nom: string; poids: number } | null;
  evenement: "pris" | "resolu" | "rouvert" | "efface" | null;
  cree_le: string;
};

export const CATEGORIES: { cle: CategorieTicket; libelle: string; court: string; aide: string }[] = [
  { cle: "probleme", libelle: "Un problème", court: "Problème", aide: "Quelque chose ne marche pas comme prévu." },
  { cle: "question", libelle: "Une question", court: "Question", aide: "Comment faire, où trouver, est-ce possible." },
  { cle: "idee", libelle: "Une idée", court: "Idée", aide: "Ce qui vous manque, ce qui vous ferait gagner du temps." },
  { cle: "abonnement", libelle: "Mon abonnement", court: "Abonnement", aide: "La formule, la facture, le paiement." },
];
export const LIBELLE_CATEGORIE = Object.fromEntries(CATEGORIES.map((c) => [c.cle, c.court])) as Record<CategorieTicket, string>;

/** L'état, dit à la boutique : ce qu'elle a à faire, ou ce que SkanEcom fait. */
export const ETAT_BOUTIQUE: Record<EtatTicket, { libelle: string; classe: string }> = {
  ouvert: { libelle: "Envoyé", classe: "ui-etat-ambre" },
  en_cours: { libelle: "Pris en charge", classe: "ui-etat-bleu" },
  attente: { libelle: "À vous de répondre", classe: "ui-etat-violet" },
  resolu: { libelle: "Résolu", classe: "ui-etat-vert" },
};

/** L'état, dit à SkanEcom. */
export const ETAT_CONSOLE: Record<EtatTicket, { libelle: string; classe: string }> = {
  ouvert: { libelle: "Nouveau", classe: "ui-etat-ambre" },
  en_cours: { libelle: "En cours", classe: "ui-etat-bleu" },
  attente: { libelle: "Attend la boutique", classe: "ui-etat-violet" },
  resolu: { libelle: "Résolu", classe: "ui-etat-vert" },
};

/** Une étape de la vie du ticket, écrite dans le fil. */
export function phraseEvenement(m: Pick<MessageTicket, "evenement" | "cote" | "auteur">, pour: CoteTicket): string {
  const qui = m.cote === "skanecom" ? (pour === "skanecom" && m.auteur ? `${m.auteur} (SkanEcom)` : "SkanEcom") : (m.auteur ?? "La boutique");
  switch (m.evenement) {
    case "pris": return `${qui} a pris le ticket en charge`;
    case "resolu": return `${qui} a marqué le ticket résolu`;
    case "rouvert": return `${qui} a rouvert le ticket`;
    case "efface": return "Message effacé par SkanEcom";
    default: return "";
  }
}

/** Le chemin d'une capture : `<boutique>/assistance/c-<32 caractères>.<ext>` — un nom
 *  que l'on ne devine pas (la capture peut montrer une commande, un client). */
export function cheminCapture(slug: string, extension: string): string {
  return `${slug}/assistance/c-${crypto.randomUUID().replace(/-/g, "")}.${extension}`;
}

/** Le chemin d'un document (chiffré) : `<boutique>/assistance/f-<32 caractères>.<ext>`. */
export const cheminDocument = (slug: string, extension: string) => cheminCapture(slug, extension).replace("/c-", "/f-");
/** Un document ne se déchiffre que pour sa boutique et sous son nom. */
export const contexteDocument = (chemin: string) => `ticket:${chemin}`;

/** « 34 Ko », « 2,1 Mo ». */
export function poidsLisible(octets: number): string {
  if (octets < 1024) return `${octets} octet${octets > 1 ? "s" : ""}`;
  const ko = octets / 1024;
  return ko < 1024 ? `${Math.round(ko)} Ko` : `${(ko / 1024).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;
}

/** « 35 min », « 3 h », « 2 j » : un délai entre deux instants. */
export function delai(debut: string, fin: string): string {
  const minutes = Math.max(0, Math.round((new Date(fin).getTime() - new Date(debut).getTime()) / 60_000));
  if (minutes < 1) return "moins d'une minute";
  if (minutes < 60) return `${minutes} min`;
  const heures = Math.round(minutes / 60);
  if (heures < 48) return `${heures} h`;
  return `${Math.round(heures / 24)} j`;
}
