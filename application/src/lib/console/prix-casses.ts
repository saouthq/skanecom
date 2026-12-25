import { enNombre } from "@/lib/gestion/mots";
import { formateMontant } from "@/lib/prix";

/* ============================================================================
   LES PRIX CASSÉS PAR ERREUR (…_commandes_au_prix_casse.sql) — un fichier de
   prix dix fois trop bas, corrigé une heure après : les commandes passées
   entre-temps, elles, ont gardé ce prix (alpha, console N110). Et la chute
   elle-même, tant qu'elle dure (N111 : onze prix à −92 %, « Tout va bien »).
   ========================================================================== */

/** Les prix de vente qu'un import a changés sur des articles déjà là, dont ceux tombés de moitié ou plus. */
export type PrixChanges = { changes: number; moitie: number };
/** « 11 prix changés, dont 11 tombés de moitié ou plus ». Rien si aucun prix n'a bougé. */
export function phrasePrixChanges(p: PrixChanges | null | undefined): string | null {
  if (!p?.changes) return null;
  return `${enNombre(p.changes)} prix changé${p.changes > 1 ? "s" : ""}${p.moitie ? `, dont ${enNombre(p.moitie)} tombé${p.moitie > 1 ? "s" : ""} de moitié ou plus` : ""}`;
}

/** Les commandes pas encore parties, à un prix corrigé depuis (private.prix_casses) ; `trop` : ce que des clients ont payé en plus
 *  (un fichier aux prix trop hauts), dit à part de ce qui manque. */
export type PrixCasses = { n: number; manque: number; trop?: number; numeros: string[] };

/** « 2 commandes à un prix corrigé depuis (A-0012, A-0014) : il manque 220,800 TND ». */
export function phrasePrixCasses(p: PrixCasses): string {
  const dites = p.numeros.join(", ") + (p.n > p.numeros.length ? "…" : "");
  const suite = [p.manque > 0 ? `il manque ${formateMontant(p.manque)} TND` : null, p.trop ? `${formateMontant(p.trop)} TND payés en trop` : null].filter(Boolean).join(", et ");
  return `${enNombre(p.n)} commande${p.n > 1 ? "s" : ""} à un prix corrigé depuis (${dites})${suite ? ` : ${suite}` : ""}`;
}

/** Les prix tombés de moitié ou plus ces sept jours, et restés là (private.chute_de_prix). */
export type ChuteDePrix = { n: number; total: number; le: string; import: { id: string; fichier: string } | null; commandes: number };

/* À partir de combien c'est une erreur probable, et non un prix qu'on revoit : dix prix, ou un cinquième du catalogue
   (trois prix au moins). Un prix barré, une période de soldes n'y sont jamais comptés : la base les écarte. */
const CHUTE_NOMBRE = 10;
const CHUTE_MINIMUM = 3;
const CHUTE_PART = 0.2;
export function chuteAnormale(c: ChuteDePrix | null | undefined): c is ChuteDePrix {
  return !!c && (c.n >= CHUTE_NOMBRE || (c.n >= CHUTE_MINIMUM && c.n >= c.total * CHUTE_PART));
}

/** Une ligne d'une commande, payée à un prix corrigé depuis (public.gestion_commande_prix). */
export type LignePrixCasse = { article: string; quantite: number; paye: number; normal: number; corrige_le: string; fichier: string | null };

/** « Lampe Nour : 9,600 TND au lieu de 120,000 TND. » */
export const phraseLignePrix = (l: LignePrixCasse): string =>
  `${l.article}${l.quantite > 1 ? ` (${enNombre(l.quantite)} pièces)` : ""} : ${formateMontant(l.paye)} TND au lieu de ${formateMontant(l.normal)} TND.`;

/** Ce que ces lignes ont payé de moins (plus de zéro) ou de trop (moins de zéro). */
export const manqueDesLignes = (lignes: LignePrixCasse[]): number => lignes.reduce((n, l) => n + (l.normal - l.paye) * l.quantite, 0);

/** Et maintenant ? Le petit prix : honorer, ou appeler. Un prix trop haut : c'est au client qu'il manque de l'argent. */
export function phraseSuitePrix(lignes: LignePrixCasse[], c: { prenom: string; expediee: boolean; retrait: boolean }): string {
  const manque = manqueDesLignes(lignes);
  if (manque < 0) {
    return c.expediee
      ? `Le colis est parti à ce prix : ${formateMontant(-manque)} TND de trop, à rendre à ${c.prenom}.`
      : `La commande garde son prix : ${c.prenom} paierait ${formateMontant(-manque)} TND de trop. Voyez ensemble avant de ${c.retrait ? "la remettre" : "l'expédier"}.`;
  }
  return c.expediee ? "Le colis est parti à ce prix." : `La commande garde ${manque > 0 ? "le petit prix" : "son prix"} : honorez-la, ou appelez ${c.prenom} avant de ${c.retrait ? "la remettre" : "l'expédier"}.`;
}
