import type { SupabaseClient } from "@supabase/supabase-js";

/** Un code-barres tel qu'une étiquette le porte (variantes_code_barres : 4 à 40 lettres, chiffres, points, tirets). */
export const CODE_BARRES = /^[0-9A-Za-z.-]{4,40}$/;

/** La déclinaison qui porte ce code-barres, ou null : les recherches du backoffice (recherche
 *  globale, journal du stock) trouvent ainsi l'article d'un code scanné, pas seulement sa référence. */
export async function articleDuCodeBarres(sb: SupabaseClient, boutiqueId: string, code: string):
  Promise<{ id: string; produit_id: string; sku: string; nom: string | null } | null> {
  const c = code.trim();
  if (!CODE_BARRES.test(c)) return null;
  const { data } = await sb.from("variantes").select("id, produit_id, sku")
    .eq("boutique_id", boutiqueId).ilike("code_barres", c.replace(/[%_\\]/g, "\\$&")).limit(1);
  const v = ((data ?? []) as { id: string; produit_id: string; sku: string }[])[0];
  if (!v) return null;
  // Son nom, pour le montrer (la référence seule ne dit rien à qui cherche).
  const { data: p } = await sb.from("produits").select("nom_fr, nom_ar").eq("boutique_id", boutiqueId).eq("id", v.produit_id).maybeSingle();
  const produit = p as { nom_fr: string | null; nom_ar: string | null } | null;
  return { ...v, nom: produit?.nom_fr ?? produit?.nom_ar ?? null };
}
