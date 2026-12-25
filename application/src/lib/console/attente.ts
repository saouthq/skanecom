import { dateFr } from "@/lib/dates";
import { enNombre } from "@/lib/gestion/mots";
import { formateMontant } from "@/lib/prix";
/* ============================================================================
   LES COMMANDES QUI ATTENDENT L'ÉQUIPE D'UNE BOUTIQUE — ce que la base compte
   (private.commandes_en_attente), et quand le dire (alpha, clients N041 : cinq
   commandes, cinq jours, aucun appel, et l'accueil disait « à confirmer »).

   Deux jours ouvrés sans qu'une commande avance, c'est un arrêt (console N121 : à
   trois jours, le client avait déjà acheté ailleurs) : un vendredi soir se rattrape
   le lundi sans alarmer personne. La base donne la limite (private.limite_muette),
   la surveillance de l'heure la lit aussi (private.surveillance_commandes) et
   l'écrit par e-mail.
   ========================================================================== */

export type Attente = {
  a_confirmer: number; attente_depuis: string | null;
  a_preparer?: number; preparer_depuis?: string | null;
  /** La dernière fois que quelqu'un de la boutique a touché à une commande. */
  dernier_geste?: string | null;
  /** Des clients ont relancé la boutique, et attendent encore (…_relance_boutique). */
  relances?: number;
  /** Rien n'a bougé depuis cet instant : l'équipe est muette. Absent (la base d'avant) : trois jours. */
  limite_muette?: string | null;
  /** Ce que valent ses commandes à confirmer. */
  a_confirmer_millimes?: number;
  /** De quoi comprendre un arrêt (private.equipe_joignable) : la dernière visite de l'équipe (null : jamais), ce qui
   *  la prévient d'une commande, un numéro sur la fiche. Absent : pas compté. */
  equipe?: { vu_le: string | null; prevenue: boolean; numero: boolean;
    /** Le rappel des commandes qui attendent : « jamais », ou son nombre de jours ouvrés ; et le dernier parti. */
    rappel?: string; rappele_le?: string | null };
} & Colis;

/** Les colis partis chez le client (private.colis_en_route) : ce qu'ils doivent encore rapporter, et ceux qui dorment chez
 *  le transporteur (depuis plus de cinq jours, comme sur « Aujourd'hui » chez le commerçant). */
export type Colis = { en_route_millimes?: number; colis_en_retard?: number; colis_en_retard_millimes?: number; colis_depuis?: string | null };

/** « 12 colis partis depuis plus de 5 jours, le plus ancien depuis 21 jours, 405,700 TND à encaisser : un appel au
 *  transporteur » ; null : aucun ne dort (alpha, console N117). */
export function colisQuiDorment(a: Colis, maintenant: number): string | null {
  const n = a.colis_en_retard ?? 0;
  if (!n || !a.colis_depuis) return null;
  const montant = a.colis_en_retard_millimes ? `, ${formateMontant(a.colis_en_retard_millimes)} TND à encaisser` : "";
  return `${enNombre(n)} colis parti${n > 1 ? "s" : ""} depuis plus de 5 jours${n > 1 ? `, le plus ancien depuis ${jours(a.colis_depuis, maintenant)} jours` : ` (${jours(a.colis_depuis, maintenant)} jours)`}${montant} : un appel au transporteur`;
}

/** Pourquoi rien n'avance (alpha, console N071) : ce qui explique l'arrêt avant même d'appeler. */
export function causesDeLArret(a: Pick<Attente, "equipe">): string[] {
  const e = a.equipe;
  if (!e) return [];
  return [
    e.vu_le ? null : "personne ne s'est jamais connecté à son backoffice",
    e.prevenue ? null : "personne n'est prévenu quand une commande arrive (ni e-mail, ni téléphone)",
    e.numero ? null : "sa fiche n'a aucun numéro où l'appeler",
  ].filter((x) => x !== null);
}

/** « 2 clients relancent » ; null : aucun. */
export const relancesDites = (a: Pick<Attente, "relances">): string | null =>
  a.relances ? `${a.relances} client${a.relances > 1 ? "s relancent" : " relance"}` : null;

/** Une boutique fermée ne « traite plus » rien : elle a des commandes à finir avant l'effacement (alpha, console N102).
 *  « 2 commandes à confirmer et 1 à préparer » ; null : rien. */
export function resteAFinir(a: Attente): string | null {
  const c = a.a_confirmer, p = a.a_preparer ?? 0;
  return [
    c > 0 ? `${enNombre(c)} commande${c > 1 ? "s" : ""} à confirmer` : null,
    p > 0 ? `${enNombre(p)}${c > 0 ? "" : ` commande${p > 1 ? "s" : ""}`} à préparer` : null,
  ].filter(Boolean).join(" et ") || null;
}

const JOUR = 86_400_000;
const LE = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });
const le = (iso: string) => LE.format(new Date(iso)).replace(/^1 /, "1er ");
const jours = (iso: string, maintenant: number) => Math.floor((maintenant - new Date(iso).getTime()) / JOUR);

/** « 5 commandes à confirmer depuis 5 jours, 2 à préparer depuis 4 jours. Dernier geste de son équipe le 23 décembre.
 *  Sa fiche n'a aucun numéro où l'appeler » ;
 *  null : rien n'attend depuis deux jours ouvrés, ou l'équipe travaille encore (une fabrication qui dure n'est pas un arrêt). */
export function arretDeLEquipe(a: Attente, maintenant: number): string | null {
  const confirmer = a.a_confirmer > 0 && a.attente_depuis ? jours(a.attente_depuis, maintenant) : 0;
  const preparer = (a.a_preparer ?? 0) > 0 && a.preparer_depuis ? jours(a.preparer_depuis, maintenant) : 0;
  const limite = a.limite_muette ? new Date(a.limite_muette).getTime() : maintenant - 3 * JOUR;
  const avant = (iso: string | null | undefined) => !!iso && new Date(iso).getTime() < limite;
  // L'équipe a travaillé depuis : une commande oubliée se dit « à confirmer », pas « ne traite plus » (N082).
  if (!((a.a_confirmer > 0 && avant(a.attente_depuis)) || ((a.a_preparer ?? 0) > 0 && avant(a.preparer_depuis)))
    || (a.dernier_geste && !avant(a.dernier_geste))) return null;
  const quoi = [
    a.a_confirmer > 0 ? `${a.a_confirmer} commande${a.a_confirmer > 1 ? "s" : ""} à confirmer${confirmer >= 1 ? ` depuis ${confirmer} jour${confirmer > 1 ? "s" : ""}` : ""}` : null,
    (a.a_preparer ?? 0) > 0 ? `${a.a_preparer}${a.a_confirmer > 0 ? "" : ` commande${a.a_preparer! > 1 ? "s" : ""}`} à préparer${preparer >= 1 ? ` depuis ${preparer} jour${preparer > 1 ? "s" : ""}` : ""}` : null,
    relancesDites(a),
  ].filter(Boolean).join(", ");
  const causes = causesDeLArret(a);
  const pourquoi = causes.length ? `. ${causes[0].charAt(0).toUpperCase()}${causes.join(" ; ").slice(1)}` : "";
  // La boutique a déjà reçu son rappel : l'appeler, c'est la suite.
  const rappel = a.equipe?.rappele_le ? `. Rappel envoyé le ${le(a.equipe.rappele_le)}` : "";
  return `${quoi}. ${a.dernier_geste ? `Dernier geste de son équipe le ${le(a.dernier_geste)}` : "Son équipe n'a encore traité aucune commande"}${pourquoi}${rappel}`;
}
