import { cache } from "react";
import { supabase } from "./supabase";
import { FORME_SLUG } from "./pages-forme";

/* ============================================================================
   LES PAGES D'UNE BOUTIQUE — « À propos », questions fréquentes… écrites au
   backoffice (migration 43), lues par la vitrine à leur adresse (/a-propos).
   Une adresse qui n'a pas la forme d'une page ne coûte pas de requête.
   ========================================================================== */

export type Page = {
  slug: string;
  genre: "texte" | "questions";
  titre_fr: string;
  titre_ar: string | null;
  corps_fr: string;
  corps_ar: string | null;
  modifiee_le: string;
};

/** `cache()` : les métadonnées et la page la lisent une seule fois par requête.
 *  `segment` : le premier segment de l'adresse interne — dans l'aperçu de
 *  l'éditeur (`<boutique>~<jeton>.<version>`, src/proxy.ts), la page se lit
 *  avec son brouillon, même hors ligne (migration 68). */
export const chargePage = cache(async (boutiqueId: string, slug: string, segment?: string): Promise<Page | null> => {
  if (!FORME_SLUG.test(slug) || slug.length > 60) return null;
  const [boutique, apercu] = (segment ?? "").split("~", 2);
  const jeton = apercu?.split(".")[0] ?? "";
  const { data, error } = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jeton)
    ? await supabase.rpc("apercu_page", { p_slug: boutique, p_jeton: jeton, p_page: slug })
    : await supabase.rpc("page_publique", { p_boutique_id: boutiqueId, p_slug: slug });
  if (error) throw new Error(`Page illisible : ${error.message}`);
  return (data as Page | null) ?? null;
});

/** Le premier paragraphe, sans ses marques : la description de la page (SEO).
 *  Comme à l'écran (texte-riche, blocs()), un paragraphe finit à une ligne
 *  vide ou à un intertitre (« ## », « ### » en début de ligne) : le texte
 *  écrit juste sous son intertitre compte. */
export function resumePage(corps: string): string {
  const premier = corps.replace(/\r\n?/g, "\n").split(/\n\s*\n|^[^\S\n]*#{2,3}[^\S\n]+\S.*$/m).map((b) => b.trim()).find(Boolean) ?? "";
  return premier.replace(/\*\*?|\[([^\]]+)\]\([^)]*\)/g, (m, lien) => lien ?? "").replace(/\s+/g, " ").slice(0, 180);
}
