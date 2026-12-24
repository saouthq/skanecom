/* ============================================================================
   UNE PAGE DONT L'ADRESSE EST LA CLÉ — le lien d'un devis (/devis/<jeton>,
   migration …_devis_a_la_main) : qui a l'adresse peut lire et accepter ; celui
   d'une facture (/facture/<jeton>, …_facture_simple) : un nom, une adresse, un
   matricule. Elle ne part donc ni à la mesure d'audience, ni aux pixels publicitaires, ni au
   journal des erreurs, ni dans l'en-tête Referer (src/proxy.ts).
   ========================================================================== */

export const pagePrivee = (chemin: string): boolean => /^\/(devis|facture)\/[^/?#]/.test(chemin);

/** Le chemin sans sa clé : « /devis/… », « /_b/ma-boutique/devis/…/accepter ». */
export const cheminSansCle = (chemin: string): string => chemin.replace(/^((?:\/_b\/[^/]+)?\/(?:devis|facture)\/)[^/?#]+/, "$1…");
