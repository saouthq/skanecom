/* ============================================================================
   LE DOUBLE APPUI — par réflexe, on tape deux fois sur « Ajouter au panier » :
   deux valises (testeurs du 23/12, deux personnes). Le second appui sur le
   même bouton, dans la foulée, ne compte pas. Passé ce temps, le panier a
   déjà répondu : qui appuie encore en veut une de plus.
   ========================================================================== */

export const FOULEE_MS = 700;

const derniers = new Map<string, number>();

/** Ce geste (« ajouter telle déclinaison ») vient-il d'être fait ? Le note au passage. */
export function doubleAppui(geste: string, maintenant = Date.now()): boolean {
  const avant = derniers.get(geste);
  derniers.set(geste, maintenant);
  return avant !== undefined && maintenant - avant >= 0 && maintenant - avant < FOULEE_MS;
}
