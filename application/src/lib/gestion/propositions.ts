import type { SupabaseClient } from "@supabase/supabase-js";
import { exemplesProduit } from "@/lib/gestion/exemples";

/* ============================================================================
   CE QU'ON PROPOSE POUR LES DÉCLINAISONS D'UN PRODUIT (Skander, 04/12 : « le
   plus simple, et pré-proposé selon le cas »). Rien d'inventé : d'abord ce
   que fait déjà la boutique — les axes des produits du même rayon, puis de
   tout le catalogue, et les valeurs qu'elle emploie déjà pour chacun —,
   ensuite son métier (les exemples du formulaire « Nouveau produit »), enfin
   quelques axes courants.
   ========================================================================== */

export type PropositionsDeclinaisons = {
  /** Les axes proposés, du plus probable au moins probable (sans ceux du produit). */
  axes: string[];
  /** Pour chaque axe (nom en minuscules), les valeurs déjà employées dans la boutique, les plus fréquentes d'abord. */
  valeurs: Record<string, string[]>;
};

const COURANTS = ["Couleur", "Taille", "Format", "Longueur", "Contenance", "Modèle"];
const cle = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export async function propositionsDeclinaisons(
  sb: SupabaseClient, boutiqueId: string, produit: { id: string; categorie_id: string | null; axes: { label: string }[] },
): Promise<PropositionsDeclinaisons> {
  const [{ data: opts }, { data: theme }, { data: rayons }] = await Promise.all([
    sb.from("produit_options").select("cle, label_fr, produit_id, produits!inner(categorie_id)").eq("boutique_id", boutiqueId).limit(5000),
    sb.from("themes").select("code").eq("boutique_id", boutiqueId).maybeSingle(),
    sb.from("categories").select("slug, parent_id").eq("boutique_id", boutiqueId),
  ]);
  type Opt = { cle: string; label_fr: string | null; produit_id: string; produits: { categorie_id: string | null } | { categorie_id: string | null }[] };
  const lignes = (opts ?? []) as Opt[];

  // Les axes : trois points pour un produit du même rayon, un pour le reste du catalogue.
  const score = new Map<string, { nom: string; n: number }>();
  for (const o of lignes) {
    if (!o.label_fr || o.produit_id === produit.id) continue;
    const cat = Array.isArray(o.produits) ? o.produits[0]?.categorie_id : o.produits?.categorie_id;
    const k = cle(o.label_fr);
    const s = score.get(k) ?? { nom: o.label_fr, n: 0 };
    s.n += cat && cat === produit.categorie_id ? 3 : 1;
    score.set(k, s);
  }
  const metier = exemplesProduit(theme?.code, ((rayons ?? []) as { slug: string; parent_id: string | null }[]).filter((r) => !r.parent_id).map((r) => r.slug)).axes;
  const pris = new Set(produit.axes.map((a) => cle(a.label)));
  const axes: string[] = [];
  for (const nom of [...[...score.values()].sort((a, b) => b.n - a.n).map((s) => s.nom), ...metier, ...COURANTS]) {
    if (!pris.has(cle(nom)) && !axes.some((x) => cle(x) === cle(nom))) axes.push(nom);
  }

  // Les valeurs déjà employées, axe par axe (par le nom de l'axe : « Couleur » chez tous les produits).
  const parProduit = new Map<string, { cle: string; nom: string }[]>();
  for (const o of lignes) if (o.label_fr) parProduit.set(o.produit_id, [...(parProduit.get(o.produit_id) ?? []), { cle: o.cle, nom: o.label_fr }]);
  const valeurs: Record<string, Map<string, number>> = {};
  if (parProduit.size) {
    const { data: vars } = await sb.from("variantes").select("produit_id, options").eq("boutique_id", boutiqueId)
      .in("produit_id", [...parProduit.keys()].slice(0, 1000)).limit(10000);
    for (const v of (vars ?? []) as { produit_id: string; options: Record<string, string> | null }[]) {
      for (const a of parProduit.get(v.produit_id) ?? []) {
        const val = v.options?.[a.cle]?.trim();
        if (!val) continue;
        const k = cle(a.nom);
        (valeurs[k] ??= new Map()).set(val, (valeurs[k].get(val) ?? 0) + 1);
      }
    }
  }
  return {
    axes: axes.slice(0, 6),
    valeurs: Object.fromEntries(Object.entries(valeurs).map(([k, m]) => [k, [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v).slice(0, 16)])),
  };
}
