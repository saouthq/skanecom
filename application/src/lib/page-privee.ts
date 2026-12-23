/* ============================================================================
   UNE PAGE DONT L'ADRESSE EST LA CLÉ — le lien d'un devis (/devis/<jeton>,
   migration …_devis_a_la_main) : qui a l'adresse peut lire et accepter. Elle ne
   part donc ni à la mesure d'audience, ni aux pixels publicitaires, ni au
   journal des erreurs, ni dans l'en-tête Referer (src/proxy.ts).
   ========================================================================== */

export const pagePrivee = (chemin: string): boolean => /^\/devis\/[^/?#]/.test(chemin);

/** Le chemin sans sa clé : « /devis/… », « /_b/ma-boutique/devis/…/accepter ». */
export const cheminSansCle = (chemin: string): string => chemin.replace(/^((?:\/_b\/[^/]+)?\/devis\/)[^/?#]+/, "$1…");
