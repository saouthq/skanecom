/* ============================================================================
   LES MODULES À TERMINER — un module activé par SkanEcom qui attend encore
   quelque chose de la boutique pour se montrer (public.gestion_modules_a_finir,
   migration …_modules_prets) : où le régler, d'un lien.
   ========================================================================== */

export type ModuleAFinir = { module: string; libelle: string; manque: string };

/** Où la boutique règle ce qui manque à un module. */
export function lienModule(slug: string, module: string): string {
  const base = `/gestion/${slug}`;
  switch (module) {
    case "retrait_magasin": return `${base}/reglages/livraison#t-retrait`;
    case "conseil_whatsapp": return `${base}/reglages/contact`;
    case "paiement_en_ligne": return `${base}/reglages/paiement`;
    case "skanfact": return `${base}/skanfact`;
    default: return `${base}/reglages`;
  }
}

/** « Retrait en magasin : il manque l'adresse et la ville du magasin. » */
export const phraseModule = (m: ModuleAFinir) => `${m.libelle} : il manque ${m.manque}`;
