import { cache } from "react";
import { supabase } from "./supabase";
import { blocs } from "./texte-riche";
import { slugDe } from "./pages-forme";
import type { Produit } from "./catalogue";

/* ============================================================================
   LES CONSEILS D'UNE BOUTIQUE — « Comment choisir sa valise cabine »,
   « Entretenir une perceuse sans fil » : un genre de page à part, écrit dans
   l'éditeur de la vitrine (migration …_conseils), servi à /conseils/<slug>,
   listé à /conseils, cité par les fiches et les rayons dont il parle.

   Ce module lit (la vitrine, l'aperçu de l'éditeur) et compose ce qui se
   déduit d'un conseil : son temps de lecture, son sommaire, ses dates.
   ========================================================================== */

export type Conseil = {
  slug: string;
  titre_fr: string;
  titre_ar: string | null;
  chapo_fr: string;
  chapo_ar: string | null;
  corps_fr: string;
  corps_ar: string | null;
  couverture: string | null;
  couverture_alt_fr: string | null;
  /** Qui l'a écrit ; `null` : la boutique. */
  auteur: string | null;
  /** Sa première mise en ligne, puis le dernier changement de son contenu (posées par la base). */
  publie_le: string;
  modifie_le: string;
  meta_titre_fr: string | null;
  meta_description_fr: string | null;
  /** Les adresses de ses produits liés en vitrine, dans l'ordre du conseil. */
  produits: string[];
  /** Ses rayons liés, actifs. */
  rayons: { slug: string; nom_fr: string | null; nom_ar: string | null }[];
};

/** Ce qu'une liste montre d'un conseil : sa carte. */
export type CarteConseil = Pick<Conseil, "slug" | "titre_fr" | "titre_ar" | "chapo_fr" | "chapo_ar" | "couverture" | "couverture_alt_fr" | "auteur" | "publie_le" | "modifie_le"> & {
  /** Le nombre de mots de son texte (le temps de lecture). */
  mots: number;
};

const FORME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** L'aperçu de l'éditeur : `<boutique>~<jeton>.<version>` (src/proxy.ts) ; sinon `null`. */
export function apercuDe(segment?: string): { boutique: string; jeton: string } | null {
  const [boutique, apercu] = (segment ?? "").split("~", 2);
  const jeton = apercu?.split(".")[0] ?? "";
  return UUID.test(jeton) ? { boutique, jeton } : null;
}

/** Un conseil à son adresse : publié (la vitrine), ou tel que son brouillon le montre (l'aperçu de
 *  l'éditeur, même hors ligne). Une adresse qui n'a pas la forme d'un conseil ne coûte pas de requête.
 *  `cache()` : les métadonnées et la page le lisent une seule fois par requête. */
export const chargeConseil = cache(async (boutiqueId: string, slug: string, segment?: string): Promise<Conseil | null> => {
  if (!FORME.test(slug) || slug.length > 80) return null;
  const apercu = apercuDe(segment);
  const { data, error } = apercu
    ? await supabase.rpc("apercu_conseil", { p_slug: apercu.boutique, p_jeton: apercu.jeton, p_conseil: slug })
    : await supabase.rpc("conseil_publique", { p_boutique_id: boutiqueId, p_slug: slug });
  if (error) throw new Error(`Conseil illisible : ${error.message}`);
  return (data as Conseil | null) ?? null;
});

/** Les conseils publiés, les plus récents d'abord (dans l'aperçu : ceux que le brouillon met en ligne). */
export const listeConseils = cache(async (boutiqueId: string, segment?: string): Promise<CarteConseil[]> => {
  const apercu = apercuDe(segment);
  const { data, error } = apercu
    ? await supabase.rpc("apercu_conseils", { p_slug: apercu.boutique, p_jeton: apercu.jeton })
    : await supabase.rpc("conseils_publics", { p_boutique_id: boutiqueId });
  if (error) throw new Error(`Conseils illisibles : ${error.message}`);
  return (data ?? []) as CarteConseil[];
});

/** Les conseils qui citent une fiche (`produit`, son adresse) ou un rayon (`rayon`). Une erreur ne
 *  coûte que la suggestion : rien. */
export async function conseilsCitant(boutiqueId: string, cible: { produit?: string; rayon?: string }, limite = 3): Promise<CarteConseil[]> {
  const { data, error } = await supabase.rpc("conseils_publics", {
    p_boutique_id: boutiqueId, p_produit: cible.produit ?? null, p_rayon: cible.rayon ?? null, p_limite: limite,
  });
  return error ? [] : ((data ?? []) as CarteConseil[]);
}

/** Les conseils publiés qui répondent à une recherche (public.chercher_conseils), les plus proches
 *  d'abord. Une erreur ne coûte que la suggestion : rien. */
export async function chercheConseils(boutiqueId: string, q: string, limite = 3): Promise<CarteConseil[]> {
  const { data, error } = await supabase.rpc("chercher_conseils", { p_boutique_id: boutiqueId, p_q: q, p_limite: limite });
  return error ? [] : ((data ?? []) as CarteConseil[]);
}

/** Les produits liés à un conseil, avec leurs prix et leur stock réels (la vue de la vitrine :
 *  publiés seulement), dans l'ordre du conseil. Une erreur ne coûte que les cartes : rien. */
export async function produitsDuConseil(boutiqueId: string, slugs: string[]): Promise<Produit[]> {
  if (slugs.length === 0) return [];
  const { data, error } = await supabase.from("vitrine_produits").select("*").eq("boutique_id", boutiqueId).in("slug", slugs);
  if (error) return [];
  const parSlug = new Map(((data ?? []) as Produit[]).map((p) => [p.slug, p]));
  return slugs.map((s) => parSlug.get(s)).filter((p): p is Produit => Boolean(p));
}

/** Le temps de lecture, en minutes : 200 mots par minute, une minute au moins. */
export function minutesDeLecture(mots: number): number {
  return Math.max(1, Math.round(mots / 200));
}

export type Intertitre = { texte: string; ancre: string };

/** Les intertitres (« ## ») d'un texte, chacun son ancre (unique : « le-poids », « le-poids-2 »),
 *  sans leurs marques de mise en forme : le sommaire du conseil, et les ancres de ses titres. */
export function sommaire(corps: string): Intertitre[] {
  const vues = new Map<string, number>();
  return blocs(corps).flatMap((b) => {
    if (b.genre !== "h2") return [];
    const texte = b.texte.replace(/\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\([^)]*\)/g, (_, g, i, l) => g ?? i ?? l).trim();
    const base = slugDe(texte) || "partie";
    const n = (vues.get(base) ?? 0) + 1;
    vues.set(base, n);
    return [{ texte, ancre: n === 1 ? base : `${base}-${n}` }];
  });
}

const JOUR = 24 * 60 * 60 * 1000;

/** « Mis à jour » ne se dit que d'un conseil dont le contenu a changé un autre jour que sa publication. */
export function misAJourLe(c: Pick<Conseil, "publie_le" | "modifie_le">): string | null {
  return new Date(c.modifie_le).getTime() - new Date(c.publie_le).getTime() >= JOUR ? c.modifie_le : null;
}
