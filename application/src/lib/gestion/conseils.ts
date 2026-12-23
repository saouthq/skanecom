import { caracteres } from "@/lib/caracteres";
import { FORME_SLUG } from "@/lib/pages-forme";

/* ============================================================================
   LES CONSEILS AU BACKOFFICE — ce que l'éditeur de la vitrine écrit
   (public.gestion_conseils, gestion_brouillon_conseil, migration …_conseils) :
   le contenu d'un conseil tel que l'écran le tient (des textes, jamais
   null), les règles que la base impose — reprises ici pour être dites sous
   le champ AVANT l'envoi (un long texte ne se perd jamais sur un refus) —,
   et le message à l'équipe pour un refus. La base reste juge.
   ========================================================================== */

/** Un conseil tel que l'éditeur l'écrit : les produits et les rayons liés par leur identifiant. */
export type ContenuConseil = {
  titre_fr: string;
  chapo_fr: string;
  corps_fr: string;
  couverture: string | null;
  couverture_alt_fr: string;
  /** Vide : la boutique signe. */
  auteur: string;
  produits: string[];
  rayons: string[];
  meta_titre_fr: string;
  meta_description_fr: string;
  publie: boolean;
};

export type ConseilEditeur = {
  id: string;
  slug: string;
  version: number;
  /** Sa première mise en ligne (null : jamais publié), le dernier changement de son contenu. */
  publie_le: string | null;
  modifie_le: string;
  en_ligne: ContenuConseil;
  brouillon: ContenuConseil | null;
};

export type ChoixProduit = { id: string; slug: string; nom: string; image: string | null; publie: boolean };
export type ChoixRayon = { id: string; slug: string; nom: string; actif: boolean; parent: string | null };
export type ConseilsGestion = { conseils: ConseilEditeur[]; produits: ChoixProduit[]; rayons: ChoixRayon[] };

export const LIMITES_CONSEIL = {
  titre: { min: 2, max: 110 },
  chapo: 320,
  corps: 40000,
  alt: 200,
  auteur: { min: 2, max: 80 },
  produits: 12,
  rayons: 6,
  slug: { min: 2, max: 80 },
  seoTitre: 70,
  seoDescription: 200,
} as const;

const texte = (v: unknown) => (typeof v === "string" ? v : "");
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Un conseil (ou son brouillon) lu en base : les null deviennent des textes vides. */
export function contenuConseil(brut: unknown): ContenuConseil {
  const b = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  return {
    titre_fr: texte(b.titre_fr), chapo_fr: texte(b.chapo_fr), corps_fr: texte(b.corps_fr),
    couverture: texte(b.couverture) || null, couverture_alt_fr: texte(b.couverture_alt_fr), auteur: texte(b.auteur),
    produits: ids(b.produits), rayons: ids(b.rayons),
    meta_titre_fr: texte(b.meta_titre_fr), meta_description_fr: texte(b.meta_description_fr),
    publie: b.publie === true,
  };
}

/** Ce que rend public.gestion_conseils, prêt pour l'écran. */
export function conseilsDe(brut: unknown): ConseilsGestion {
  const b = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const liste = (v: unknown) => (Array.isArray(v) ? v as Record<string, unknown>[] : []);
  return {
    conseils: liste(b.conseils).map((c) => ({
      id: texte(c.id), slug: texte(c.slug), version: Number(c.version) || 1,
      publie_le: texte(c.publie_le) || null, modifie_le: texte(c.modifie_le),
      en_ligne: contenuConseil(c.en_ligne), brouillon: c.brouillon ? contenuConseil(c.brouillon) : null,
    })),
    produits: liste(b.produits) as ChoixProduit[],
    rayons: liste(b.rayons) as ChoixRayon[],
  };
}

/** Un conseil neuf : son titre, le reste à écrire ; en ligne à la publication. */
export function conseilNeuf(titre: string): ContenuConseil {
  return contenuConseil({ titre_fr: titre.trim(), publie: true });
}

export function memesConseils(a: ContenuConseil, b: ContenuConseil): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export type ChampConseil = "titre" | "slug" | "chapo" | "corps" | "couverture" | "auteur" | "produits" | "rayons" | "seo_titre" | "seo_description";

/** Ce qui empêcherait la base d'enregistrer le conseil, champ par champ. `slug` : seulement à la création. */
export function problemesConseil(c: ContenuConseil, slug?: string): Partial<Record<ChampConseil, string>> {
  const sortie: Partial<Record<ChampConseil, string>> = {};
  const L = LIMITES_CONSEIL;
  const titre = caracteres(c.titre_fr.trim());
  if (titre < L.titre.min) sortie.titre = "Un titre, de deux lettres au moins.";
  else if (titre > L.titre.max) sortie.titre = `${L.titre.max} caractères au plus (il en a ${titre}).`;
  if (slug !== undefined) {
    const s = slug.trim();
    if (!FORME_SLUG.test(s)) sortie.slug = "Des minuscules sans accent, des chiffres et des tirets (« choisir-sa-valise »).";
    else if (s.length < L.slug.min || s.length > L.slug.max) sortie.slug = `De ${L.slug.min} à ${L.slug.max} caractères.`;
  }
  const chapo = caracteres(c.chapo_fr.trim());
  if (chapo > L.chapo) sortie.chapo = `${L.chapo} caractères au plus (il en a ${chapo}) : une introduction se lit d'un regard.`;
  if (caracteres(c.corps_fr) > L.corps) sortie.corps = `Texte trop long : ${L.corps.toLocaleString("fr-FR")} signes au plus.`;
  if (caracteres(c.couverture_alt_fr.trim()) > L.alt) sortie.couverture = `La description de l'image : ${L.alt} caractères au plus.`;
  const auteur = caracteres(c.auteur.trim());
  if (auteur > 0 && (auteur < L.auteur.min || auteur > L.auteur.max)) sortie.auteur = `Un nom de ${L.auteur.min} à ${L.auteur.max} caractères, ou rien (la boutique signe).`;
  if (c.produits.length > L.produits) sortie.produits = `${L.produits} produits au plus.`;
  if (c.rayons.length > L.rayons) sortie.rayons = `${L.rayons} rayons au plus.`;
  if (caracteres(c.meta_titre_fr.trim()) > L.seoTitre) sortie.seo_titre = `${L.seoTitre} caractères au plus.`;
  if (caracteres(c.meta_description_fr.trim()) > L.seoDescription) sortie.seo_description = `${L.seoDescription} caractères au plus.`;
  return sortie;
}

/** Le champ où dire le refus de la base (son indice), ou rien. */
export function champDuRefus(indice: string | null | undefined): ChampConseil | null {
  const champs: ChampConseil[] = ["titre", "slug", "chapo", "corps", "couverture", "auteur", "produits", "rayons", "seo_titre", "seo_description"];
  return champs.find((x) => x === indice) ?? null;
}

/** Le message à l'équipe pour un refus de la base. */
export function messageConseil(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Seuls le propriétaire et l'administrateur écrivent les conseils.";
    case "version":
      return "Ce conseil a été modifié entre-temps par quelqu'un d'autre : rechargez-le (copiez d'abord votre texte, pour ne pas le perdre).";
    case "theme":
      return "La boutique n'a pas encore de thème : SkanEcom le pose à sa mise en place.";
    default:
      return message;
  }
}

/** Le résumé qu'en montre Google sans description écrite pour lui : le chapô, coupé au mot. */
export function resumeGoogle(chapo: string, max = 160): string {
  const t = chapo.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const coupe = t.slice(0, max - 1);
  return `${coupe.slice(0, Math.max(coupe.lastIndexOf(" "), max - 30))}…`;
}
