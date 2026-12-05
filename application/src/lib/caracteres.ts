/* ============================================================================
   LA LONGUEUR D'UN TEXTE, comptée comme la base la compte (char_length, base
   en UTF-8) : en caractères. String.length compte des unités UTF-16, si bien
   qu'un émoji (« 🚚 ») y vaut deux, un drapeau quatre. Les limites dites à
   l'écran avant l'envoi (en-tête et pied de page, pages de la boutique) se
   mesurent ici, pour ne refuser que ce que la base refuserait.
   ========================================================================== */

export function caracteres(texte: string): number {
  return [...texte].length;
}
