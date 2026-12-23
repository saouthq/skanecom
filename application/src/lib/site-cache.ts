import { revalidateTag, unstable_cache } from "next/cache";

/* ============================================================================
   LE CACHE DU SITE PUBLIC DE SKANECOM — sa page se garde dix minutes
   (revalidate = 600). Ce qu'elle lit de la base (public.site_contenu) porte
   l'étiquette « site » : un geste de la console qui la change (une
   démonstration mise sur le site ou retirée, une formule enregistrée ou
   supprimée, le numéro de SkanEcom) l'expire, et la page suivante est rendue de nouveau.

   Un échec n'empêche jamais le geste (déjà enregistré en base) : le site
   suivra au plus tard dans dix minutes.
   ========================================================================== */

export const ETIQUETTE_SITE = "site";

/** Ce que la page lit, gardé dix minutes sous l'étiquette du site. */
export function contenuEnCache<T>(lire: () => Promise<T>): Promise<T> {
  return unstable_cache(lire, ["site-contenu-2"], { tags: [ETIQUETTE_SITE], revalidate: 600 })();
}

/** Expirer la page du site tout de suite (un geste de la console vient de changer ce qu'elle montre). */
export function rafraichirSite(): void {
  try {
    revalidateTag(ETIQUETTE_SITE, { expire: 0 });
  } catch (err) {
    console.error("site : le cache n'a pas pu être renouvelé", err);
  }
}
