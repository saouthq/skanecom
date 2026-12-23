/* ============================================================================
   OÙ POSER LA BULLE WHATSAPP — elle couvrait le cœur d'une pièce, le bouton
   « Ajouter » d'une carte, l'offre « 3 pièces », « Tout le catalogue »
   (testeurs du 23/12, N021 et N036). À l'arrêt, elle prend la première place
   libre au-dessus de son coin ; à défaut, une place où elle ne cache que du
   texte ; si tout est pris par des boutons, elle s'efface jusqu'au prochain
   défilement : on doit toujours pouvoir toucher ce qu'elle couvrait.
   ========================================================================== */

/** Ce qu'une place cacherait : rien (une photo, un fond), un texte, ou quelque chose à toucher. */
export type Gene = "rien" | "texte" | "geste";

/** Combien elle monte, en pixels : son coin d'abord, puis au-dessus. */
export const HAUTEURS = [0, 64, 128, 192] as const;

/** La hauteur choisie, ou `null` : aucune place sans cacher un geste. */
export function placeDeLaBulle(genes: readonly Gene[]): number | null {
  const libre = genes.indexOf("rien");
  const i = libre >= 0 ? libre : genes.indexOf("texte");
  return i >= 0 ? HAUTEURS[i] : null;
}
