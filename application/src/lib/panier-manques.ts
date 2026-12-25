import type { LigneDuJour, LignePanier } from "./panier-contrat";

/* ============================================================================
   CE QUI MANQUE AU PANIER — le panier vit dans le navigateur, il ne connaît
   pas le stock : 999 valises s'y affichaient sans broncher, et le refus
   n'arrivait qu'après « Confirmer » (testeurs du 23/12). POST /stock lui dit
   les lignes qui dépassent ce qui reste, et le prix du jour des autres
   (public.panier_du_jour).
   ========================================================================== */

/** Une ligne qui dépasse : ce qui reste (0 : plus en vente ; null : moins que demandé, sans dire combien). */
export type Manque = { variante_id: string; reste: number | null };
export type ReponseManques = { ok: true; manques: Manque[]; prix?: LigneDuJour[] } | { ok: false };

type Ligne = Pick<LignePanier, "varianteId" | "quantite">;

/** Ce qui a été demandé, et la réponse : une réponse ne vaut que pour les quantités qu'elle a lues. */
export type ManquesLus = { quantites: Record<string, number>; manques: Manque[] };

export const VIDES: ManquesLus = { quantites: {}, manques: [] };

export function manquesLus(lignes: Ligne[], manques: Manque[]): ManquesLus {
  return { quantites: Object.fromEntries(lignes.map((l) => [l.varianteId, l.quantite])), manques };
}

/** Ce qu'il faut dire d'une ligne : elle dépasse encore, d'après la dernière réponse. Ramenée à ce
 *  qui reste, elle se tait tout de suite, sans attendre qu'on redemande. */
export function manqueDe(ligne: Ligne, lus: ManquesLus): Manque | null {
  const m = lus.manques.find((x) => x.variante_id === ligne.varianteId);
  if (!m) return null;
  const depasse = m.reste === null ? ligne.quantite >= (lus.quantites[ligne.varianteId] ?? 0) : ligne.quantite > m.reste;
  return depasse ? m : null;
}
