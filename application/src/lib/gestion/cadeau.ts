/* ============================================================================
   UN CADEAU, ET LA NOTE DU CLIENT (…_cadeau ; alpha, Nadia N106)

   Ce qui se lit sur le colis n'est pas ce que lit le livreur. L'étiquette
   d'un cadeau ne dit ni le prix, ni ce qu'il y a dedans, ni ce que le client a
   écrit : la personne qui le reçoit la lit avant d'ouvrir. Tout cela reste sur
   la tournée du livreur.

   La note d'un client est écrite à la boutique : elle ne va sur le colis que
   si l'équipe l'y laisse, et l'équipe la voit avant d'imprimer.
   ========================================================================== */

export type PourLeLivreur = {
  nom?: string;
  /** Qui a commandé, quand quelqu'un d'autre reçoit. */
  commande_par?: { nom: string; telephone: string } | null;
  note_client?: string | null;
  /** Ce que la boutique dit au livreur : elle remplace la note du client. */
  consigne?: string | null;
  cadeau?: boolean;
  /** Faux : l'équipe a gardé la note du client pour elle. */
  note_au_livreur?: boolean;
};

/** La note du client que lira le livreur : aucune si l'équipe l'a ôtée, ou si sa consigne la remplace. */
export const noteLue = (c: PourLeLivreur): string | null =>
  c.consigne || c.note_au_livreur === false ? null : c.note_client?.trim().replace(/\s+/g, " ") || null;

/** La case « Pour le livreur », préremplie de ce qu'il lit déjà : jamais d'une note que l'équipe a gardée pour elle. */
export const consigneDeDepart = (c: PourLeLivreur): string => c.consigne ?? (c.note_au_livreur === false ? "" : c.note_client ?? "");

/** Ce qui s'imprime sur l'étiquette, sous l'adresse : rien pour un cadeau. */
export function surLEtiquette(c: PourLeLivreur): { consigne: string | null; note: string | null } {
  return c.cadeau ? { consigne: null, note: null } : { consigne: c.consigne || null, note: noteLue(c) };
}

/** Les notes à relire avant d'imprimer : celles qui vont sur l'étiquette, et celles qu'on en a ôtées. */
export const notesARelire = <T extends PourLeLivreur>(commandes: T[]): T[] =>
  commandes.filter((c) => !c.cadeau && !c.consigne && Boolean(c.note_client?.trim()));

/** Qui a écrit cette note : qui a commandé, pas la personne qui reçoit le colis. */
export const quiEcrit = (c: PourLeLivreur): string => c.commande_par?.nom ?? c.nom ?? "";

const NUMERO = /^[A-Z0-9-]{3,40}$/;

/** D'où vient le geste : la page des bordereaux, avec ses seuls réglages connus. null : la fiche de la commande. */
export function versBordereaux(slug: string, suite: string | null): string | null {
  if (suite === null) return null;
  const lu = new URLSearchParams(suite);
  const p = new URLSearchParams();
  for (const n of lu.getAll("n").filter((x) => NUMERO.test(x)).slice(0, 200)) p.append("n", n);
  const etape = lu.get("etape");
  if (etape === "a_preparer" || etape === "expediees") p.set("etape", etape);
  const lieu = lu.get("lieu");
  if (lieu && /^[0-9a-f-]{36}$/.test(lieu)) p.set("lieu", lieu);
  return `/gestion/${slug}/bordereaux${p.size ? `?${p}` : ""}`;
}
