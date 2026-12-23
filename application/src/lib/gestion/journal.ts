import { changementsJournal, detailJournal, libelleAction } from "@/lib/console/journal";
import { lignesJournal, SECTIONS } from "./reglages";
import { groupeDe, type Groupe } from "./reglages-ecrans";

/* ============================================================================
   LE JOURNAL DE LA BOUTIQUE (…_journal_de_la_boutique.sql) — tous les
   changements, page après page : ceux de l'équipe et ceux de SkanEcom. Une
   page de réglages y lit les siens : ses clés, et les gestes qui vont avec
   (les zones de la livraison, le compte Konnect du paiement…).
   ========================================================================== */

export type LigneDuJournal = {
  id: number; le: string; action: string; cible: string | null;
  avant: Record<string, unknown> | null; apres: Record<string, unknown> | null;
  /** Un membre de l'équipe (`auteur` : son adresse), SkanEcom, ou personne (une tâche de fond, un compte effacé). */
  qui: "membre" | "skanecom" | "systeme"; auteur: string | null;
};
export type PageDuJournal = { lignes: LigneDuJournal[]; suite: number | null };

export type VueJournal = "tout" | "reglages" | "skanecom";
export const VUES_JOURNAL: { cle: VueJournal; titre: string; vide: string }[] = [
  { cle: "tout", titre: "Tout", vide: "Rien n'a encore changé dans la boutique." },
  { cle: "reglages", titre: "Les réglages", vide: "Aucun réglage changé : la boutique suit ceux de départ." },
  { cle: "skanecom", titre: "Par SkanEcom", vide: "SkanEcom n'a rien changé dans votre boutique." },
];
/** La vue demandée ; « tout » est à la direction (la base le revérifie). */
export function vueJournal(demandee: string | undefined, direction: boolean): VueJournal {
  const vue = VUES_JOURNAL.find((v) => v.cle === demandee)?.cle ?? "tout";
  return direction ? vue : "reglages";
}

/* Les gestes, en plus des réglages, qui appartiennent à une page. */
const GENRES_DU_GROUPE: Partial<Record<Groupe, string[]>> = {
  livraison: ["reglages.zone", "reglages.tranche", "reglages.gouvernorats", "transporteur.", "lieu.retrait", "lieu.desserte"],
  paiement: ["konnect."],
  stock: ["lieu.creer", "lieu.modifier", "lieu.retirer"],
  equipe: ["equipe.", "support.ouvert", "support.ferme"],
};

/** Ce qu'une page de réglages demande au journal : ses clés, et ses gestes. */
export function journalDuGroupe(groupe: Groupe): { p_cles: string[]; p_genres: string[] } {
  const p_cles = Object.entries(SECTIONS).flatMap(([section, champs]) => (groupeDe(section) === groupe ? champs.map((c) => c.cle) : []));
  return { p_cles, p_genres: GENRES_DU_GROUPE[groupe] ?? [] };
}

/** Une ligne, en phrases : « Tarif de livraison : 7,000 TND → 8,000 TND », « Formule changée : Essentiel → Pro ». */
export function phrasesDuJournal(
  l: LigneDuJournal,
  noms: { zones: Map<string, string>; gouvernorats: Map<string, string>; formules?: Map<string, string>; droits?: Map<string, string> },
): string[] {
  if (l.action.startsWith("reglages.")) return lignesJournal(l, noms.zones, noms.gouvernorats);
  const changements = changementsJournal(l, noms).join(", ");
  const detail = l.action.startsWith("support.") ? [detailJournal(l.action, l.cible), changements].filter(Boolean).join(" : ") : changements || detailJournal(l.action, l.cible, noms);
  return [`${libelleAction(l.action)}${detail ? ` : ${detail}` : ""}`];
}

/** Qui l'a fait. `nomDe` : le nom que chaque membre s'est donné (lib/gestion/noms.ts). */
export function signatureDuJournal(l: Pick<LigneDuJournal, "qui" | "auteur" | "apres">, nomDe: (qui: string | null) => string | null): string {
  if (l.qui === "skanecom") return "SkanEcom";
  if (l.qui === "membre") return nomDe(l.auteur) ?? "Un membre de l'équipe";
  return l.apres?.d_office === true ? "À l'heure prévue, tout seul" : "Automatique";
}
