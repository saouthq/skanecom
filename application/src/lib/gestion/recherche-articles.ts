/* ============================================================================
   CHERCHER UN ARTICLE, LA MÊME RÈGLE PARTOUT dans le backoffice (alpha, mourad
   N090 : « ampoule E27 » se trouvait dans « Saisir une commande », pas dans
   « Modifier les articles » ni « Échanger » ; une employée répondait « on n'en
   a pas » devant un rayon plein). Chaque mot tapé doit se lire dans le nom, la
   marque, la référence ou la version, dans n'importe quel ordre, sans accents,
   le pluriel laissé de côté : la règle de private.dit et private.article_dit,
   que suivent les listes cherchées par la base.
   ========================================================================== */

// (comme public.sans_accents : « œillet » se cherche « oeillet », l'apostrophe courbe vaut la droite)
const sansAccents = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/’/g, "'").replace(/ß/g, "ss");

/** Les mots d'une recherche : « Ampoules E27 » donne « ampoule » et « e27 ». */
export function motsCherches(recherche: string): string[] {
  return sansAccents(recherche).split(/\s+/).filter(Boolean).map((m) => (m.length > 3 ? m.replace(/[sx]$/, "") : m));
}

/** Tous ces mots se lisent-ils dans ces textes ? (sans mot : oui) */
export function seLit(mots: string[], ...textes: (string | null | undefined)[]): boolean {
  if (!mots.length) return true;
  const texte = sansAccents(textes.filter(Boolean).join(" "));
  return mots.every((m) => texte.includes(m));
}

type Version = { id: string; sku: string | null; libelle: string | null };
type Produit = { nom: string; marque?: string | null; variantes: Version[] };
export type VersionTrouvee<P extends Produit> = { produit: P; declinaison: P["variantes"][number] };

/** Les versions trouvées, l'article du code-barres d'abord ; `max` au plus. */
export function chercheVersions<P extends Produit>(produits: P[], recherche: string, { duCode = null, max }: { duCode?: string | null; max: number }): VersionTrouvee<P>[] {
  const mots = motsCherches(recherche);
  if (!mots.length) return [];
  const lui: VersionTrouvee<P>[] = [], r: VersionTrouvee<P>[] = [];
  for (const produit of produits) {
    for (const declinaison of produit.variantes) {
      if (duCode && declinaison.id === duCode) lui.push({ produit, declinaison });
      else if (r.length < max && seLit(mots, produit.nom, produit.marque, declinaison.sku, declinaison.libelle)) r.push({ produit, declinaison });
    }
    if (r.length >= max && (!duCode || lui.length)) break;
  }
  return [...lui, ...r].slice(0, max);
}

/** Une liste de produits, filtrée : celui dont une version au moins se lit dans la recherche. */
export function produitTrouve(mots: string[], p: Produit): boolean {
  return p.variantes.some((v) => seLit(mots, p.nom, p.marque, v.sku, v.libelle)) || (!p.variantes.length && seLit(mots, p.nom, p.marque));
}
