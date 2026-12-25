import { supabase } from "./supabase";
import type { Lot } from "./lots";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   CATALOGUE — lecture, et tout ce qui se déduit d'une variante.

   Le filtrage, le tri, la pagination et les facettes se font EN BASE
   (public.liste_produits) : la quincaillerie aura des milliers de références,
   on ne charge jamais le catalogue entier. Chaque appel désigne sa boutique ;
   la RLS garantit en plus qu'un visiteur ne voit que du publié, d'une
   boutique active.

   ⚠️ AUCUN nombre affiché n'est écrit à la main : compte de modèles, de
   coloris, de pièces en stock, bornes de prix — tout vient de la base.
   ========================================================================== */

export type Categorie = {
  id: string;
  parent_id: string | null;
  slug: string;
  nom_fr: string | null;
  nom_ar: string | null;
  description_fr?: string | null;
  description_ar?: string | null;
  /** Le titre et la description « pour Google » (migration …_referencement_rayons_pages) ; vides : composés. */
  meta_titre_fr?: string | null;
  meta_description_fr?: string | null;
  image_chemin?: string | null;
  position?: number;
  nb_produits?: number;
};

export type OptionAxe = {
  cle: string;
  label_fr: string | null;
  label_ar: string | null;
  /** Une caractéristique filtrable (B9) : son unité et son type. */
  unite?: string | null;
  type?: "texte" | "nombre" | null;
};

/** Une ligne de la fiche technique d'un produit (B9). */
export type Caracteristique = {
  cle: string;
  label_fr: string | null;
  label_ar: string | null;
  unite: string | null;
  type: "texte" | "nombre";
  en_carte: boolean;
  valeur: string;
};


export type Variante = {
  id: string;
  sku: string;
  options: Record<string, string>;
  prix_millimes: number;
  prix_barre_millimes: number | null;
  stock: number;
  /** Bientôt épuisée (au seuil d'alerte ou en dessous) : le public ne lit plus le seuil, ni le stock
   *  exact au-dessus (50 = « assez ») — revue de Luna, doc. 6. */
  faible: boolean;
  poids_grammes: number | null;
  image_chemin: string | null;
  /** La quantité minimale d'une commande (1 = à l'unité ; migration 35). */
  quantite_min?: number;
  /** Son code-barres (migration …_referencement) : le GTIN des données structurées. */
  code_barres?: string | null;
  /** Épuisée, elle se précommande sur un arrivage annoncé (réglage
   *  catalogue.precommandes, migration 88) : sa date, ce qui reste à
   *  précommander. null sinon. */
  precommande?: Precommande | null;
};

export type Precommande = { date_prevue: string; reste: number };

export type Image = {
  chemin: string;
  variante_id: string | null;
  alt_fr: string | null;
  alt_ar: string | null;
};

/** Une ligne de la vue public.vitrine_produits. */
export type Produit = {
  id: string;
  slug: string;
  nom_fr: string | null;
  nom_ar: string | null;
  description_fr: string | null;
  description_ar: string | null;
  marque: string | null;
  mis_en_avant: boolean;
  position: number;
  created_at: string;
  meta_titre_fr: string | null;
  meta_description_fr: string | null;
  categorie: Pick<Categorie, "id" | "parent_id" | "slug" | "nom_fr" | "nom_ar"> | null;
  options: OptionAxe[];
  variantes: Variante[];
  images: Image[];
  caracteristiques: Caracteristique[];
  /** La note de ses avis publiés (module avis) ; null sans avis. Absente
   *  d'une base qui n'a pas encore la migration 40. */
  note?: { moyenne: number; total: number } | null;
  /** Les prix par quantité (« 2 pour 99 », migration 71) ; absents d'une
   *  base qui n'a pas encore la migration 71. */
  paliers?: { quantite: number; prix_millimes: number }[];
};

export type OptionFacette = { valeur: string; compte: number };

export type Liste = {
  total: number;
  page: number;
  par_page: number;
  produits: Produit[];
  facettes: {
    axes: OptionAxe[];
    options: Record<string, OptionFacette[]>;
    rayons: { slug: string; nom_fr: string | null; nom_ar: string | null; compte: number }[];
    prix: { min: number; max: number } | null;
  };
};

/** Critères tels que les attend public.liste_produits (prix en millimes). */
export type CriteresSql = {
  rayon?: string;
  options?: Record<string, string[]>;
  en_stock?: boolean;
  prix_min?: number;
  prix_max?: number;
  /** Seulement ce qui a un prix barré (« soldes », « promo »). */
  promo?: boolean;
  q?: string;
  /** Rien n'a répondu : le nom le plus proche du mot tapé (« valize »). */
  approche?: boolean;
};

export type TriSql = "nouveautes" | "selection" | "prix-asc" | "prix-desc" | "nom" | "pertinence";

/** L'adresse d'aujourd'hui d'un rayon, à partir d'une adresse qu'il a quittée
 *  (renommé au backoffice) : les liens déjà posés y mènent toujours. */
export async function rayonDeplace(boutiqueId: string, slug: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("rayon_par_ancienne_adresse", { p_boutique_id: boutiqueId, p_slug: slug });
  if (error) {
    console.error("rayon_par_ancienne_adresse", error.message);
    return null;
  }
  return typeof data === "string" && data ? data : null;
}

export async function listeProduits(
  boutiqueId: string,
  criteres: CriteresSql = {},
  tri: TriSql = "nouveautes",
  page = 1,
  parPage = 24,
): Promise<Liste> {
  const { data, error } = await supabase.rpc("liste_produits", {
    p_boutique_id: boutiqueId,
    p_filtres: criteres,
    p_tri: tri,
    p_page: page,
    p_par_page: parPage,
  });
  if (error) throw new Error(`Catalogue illisible : ${error.message}`);
  return data as Liste;
}

export async function chargeProduit(boutiqueId: string, slug: string): Promise<Produit | null> {
  const { data, error } = await supabase
    .from("vitrine_produits")
    .select("*")
    .eq("boutique_id", boutiqueId)
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`Produit illisible : ${error.message}`);
  return (data as Produit | null) ?? null;
}

/** Le dernier jour d'un prix barré (« 2027-01-31 »), si l'opération en a un. Demandé pour un prix barré seulement ;
 *  illisible, la fiche se passe de la date. */
export async function promoJusquAu(boutiqueId: string, produit: Pick<Produit, "id" | "variantes">): Promise<string | null> {
  if (!produit.variantes.some((v) => v.prix_barre_millimes && v.prix_barre_millimes > v.prix_millimes)) return null;
  const { data, error } = await supabase.rpc("promo_jusqu_au", { p_boutique_id: boutiqueId, p_produit_id: produit.id });
  if (error) console.error("promo_jusqu_au", error.message);
  return typeof data === "string" ? data : null;
}

/** « Souvent achetés ensemble » (migration 51) : les pièces que les commandes
 *  de la boutique réunissent avec celles de `slugs`, les plus souvent d'abord,
 *  publiées et en stock. Une erreur ne coûte que la suggestion : rien. */
export async function achetesEnsemble(boutiqueId: string, slugs: string[], limite = 4): Promise<Produit[]> {
  const { data: ensemble, error } = await supabase.rpc("achetes_ensemble", { p_boutique_id: boutiqueId, p_slugs: slugs, p_limite: limite });
  const ordre = error ? [] : ((ensemble ?? []) as { slug: string }[]).map((e) => e.slug);
  if (ordre.length === 0) return [];
  const { data } = await supabase.from("vitrine_produits").select("*").eq("boutique_id", boutiqueId).in("slug", ordre);
  const parSlug = new Map(((data ?? []) as Produit[]).map((p) => [p.slug, p]));
  return ordre.map((s) => parSlug.get(s)).filter((p): p is Produit => Boolean(p));
}

/** Les lots en vente qui comptent ces produits (module promotions,
 *  migration 86). Une erreur ne coûte que l'offre : rien. */
export async function lotsDesProduits(boutiqueId: string, slugs: string[]): Promise<Lot[]> {
  const { data, error } = await supabase.rpc("vitrine_lots", { p_boutique_id: boutiqueId, p_slugs: slugs });
  return error ? [] : ((data ?? []) as Lot[]);
}

/** Un produit retiré de la vitrine (plus publié) : son rayon (`null` : le catalogue), ou `undefined`
 *  si cette adresse n'a jamais été celle d'un produit (migration …_referencement). */
export async function produitRetire(boutiqueId: string, slug: string): Promise<{ rayon: string | null } | undefined> {
  const { data, error } = await supabase.rpc("produit_retire", { p_boutique_id: boutiqueId, p_slug: slug });
  return error || !data ? undefined : (data as { rayon: string | null });
}

/** Le plan du site : chaque produit publié, sa dernière modification, sa photo (migration …_referencement). */
export async function planDuSite(boutiqueId: string): Promise<{ slug: string; nom: string; maj: string; image: string | null }[]> {
  const { data, error } = await supabase.rpc("vitrine_plan", { p_boutique_id: boutiqueId });
  if (error) throw new Error(`Plan du site illisible : ${error.message}`);
  return (data ?? []) as { slug: string; nom: string; maj: string; image: string | null }[];
}

/** Les pages de marque à mettre au plan du site (migration …_referencement_boutique) : chaque marque
 *  assez fournie, dans tout le catalogue (`rayon` null) et dans chaque rayon. Vide si la boutique
 *  n'a qu'une marque, ou a coupé le réglage. */
export async function planMarques(boutiqueId: string, seuil: number): Promise<{ rayon: string | null; marque: string; produits: number }[]> {
  const { data, error } = await supabase.rpc("vitrine_plan_marques", { p_boutique_id: boutiqueId, p_seuil: seuil });
  return error ? [] : ((data ?? []) as { rayon: string | null; marque: string; produits: number }[]);
}

/** Une ligne du flux produits (Google Merchant Center) : un produit et ses déclinaisons en vente. */
export type LigneFlux = {
  slug: string;
  nom: string;
  description: string | null;
  marque: string | null;
  rayon: string | null;
  maj: string;
  images: string[];
  variantes: {
    id: string; sku: string; code_barres: string | null; options: Record<string, string>;
    prix_millimes: number; prix_barre_millimes: number | null; en_stock: boolean;
    poids_grammes: number | null; image_chemin: string | null;
  }[];
  /** Le libellé de chaque axe (« couleur » → « Couleur »). */
  options: Record<string, string>;
  /** La fiche technique (« Matière » → « Lin »). */
  caracteristiques: Record<string, string>;
};

/** Le flux produits, page par page (mille produits) ; vide si le réglage est coupé. */
export async function fluxProduits(boutiqueId: string, max = 5000): Promise<LigneFlux[]> {
  const tout: LigneFlux[] = [];
  for (let decalage = 0; decalage < max; decalage += 1000) {
    const { data, error } = await supabase.rpc("vitrine_flux", { p_boutique_id: boutiqueId, p_limite: 1000, p_decalage: decalage });
    if (error) throw new Error(`Flux produits illisible : ${error.message}`);
    const page = (data ?? []) as LigneFlux[];
    tout.push(...page);
    if (page.length < 1000) break;
  }
  return tout;
}

/* --------------------------------------------------------------------------
   CE QUI SE DÉDUIT D'UN PRODUIT (repris de Maymar)
   -------------------------------------------------------------------------- */

export type EtatStock = "en-stock" | "faible" | "rupture";

export function etatVariante(v: Variante): EtatStock {
  if (v.stock <= 0) return "rupture";
  if (v.faible) return "faible";
  return "en-stock";
}

export function stockTotal(p: Produit): number {
  return p.variantes.reduce((somme, v) => somme + Math.max(0, v.stock), 0);
}

/** Bientôt épuisé : chaque déclinaison qui reste l'est. Leur stock est alors exact, et la somme
 *  (« Plus que 3 ») aussi ; une seule au-dessus de son seuil, et le produit est « en stock ». */
export function etatProduit(p: Produit): EtatStock {
  const total = stockTotal(p);
  if (total <= 0) return "rupture";
  if (p.variantes.every((v) => v.stock <= 0 || v.faible)) return "faible";
  return "en-stock";
}

/** Ce que dit une CARTE (testeurs du 23/12) : « Plus que 8 » additionnait les tailles et les couleurs
 *  — une cliente en L n'en avait que 2. Le nombre ne se dit que d'une pièce sans rien à choisir ;
 *  à plusieurs déclinaisons, la carte se tait, et la fiche le dit une fois la taille choisie. */
export function etatCarte(p: Pick<Produit, "variantes">): { etat: EtatStock | "precommande"; restant: number } {
  const total = p.variantes.reduce((somme, v) => somme + Math.max(0, v.stock), 0);
  if (total <= 0) return { etat: p.variantes.some((v) => precommandeDe(v) !== null) ? "precommande" : "rupture", restant: 0 };
  const seule = p.variantes.length === 1 ? p.variantes[0] : null;
  return { etat: seule && seule.faible ? "faible" : "en-stock", restant: total };
}

/** Les axes dont la valeur se dit après « en » : « Plus que 2 en L », « en noir ». Un kit, un format : le nombre seul. */
const AXES_QUI_SE_DISENT = ["taille", "pointure", "couleur", "teinte"];

/** Ce que dit la FICHE. Une taille reste à choisir : le nombre serait celui d'une taille que personne n'a choisie
 *  (« Plus que 2 » était le S, il restait 4 M ; testeurs du 23/12, N047) — on dit seulement s'il y en a. Une fois
 *  choisie : le nombre, et de quoi. */
export function etatFiche(p: Pick<Produit, "variantes" | "options">, variante: Variante | null, choix: Record<string, string>, aChoisir: string[]):
  { etat: EtatStock | "precommande"; restant: number; pour: string | null } {
  if (aChoisir.length > 0) {
    const poses = p.options.map((o) => o.cle).filter((cle) => !aChoisir.includes(cle));
    const restantes = p.variantes.filter((v) => poses.every((cle) => v.options?.[cle] === choix[cle]));
    const { etat } = etatCarte({ variantes: restantes });
    return { etat: etat === "faible" ? "en-stock" : etat, restant: 0, pour: null };
  }
  if (!variante) return { etat: "rupture", restant: 0, pour: null };
  if (precommandeDe(variante)) return { etat: "precommande", restant: 0, pour: null };
  const axe = AXES_QUI_SE_DISENT.find((cle) => new Set(p.variantes.map((v) => v.options?.[cle]).filter(Boolean)).size > 1);
  return { etat: etatVariante(variante), restant: variante.stock, pour: (axe && variante.options?.[axe]) || null };
}

/** Le stock relu une fois la page affichée (public.stock_vitrine), par déclinaison. */
export type StockFrais = Record<string, { stock: number; faible: boolean; precommande?: Precommande }>;

/** Le produit de la page, gardée quelques minutes en cache, avec le stock de maintenant. Une
 *  déclinaison absente de la relecture n'est plus en vente : épuisée. Rien n'a bougé : le même objet. */
export function avecStockFrais<T extends { variantes: Variante[] }>(produit: T, frais: StockFrais | undefined): T {
  if (!frais) return produit;
  let change = false;
  const variantes = produit.variantes.map((v) => {
    const f = frais[v.id] ?? { stock: 0, faible: false };
    const precommande = f.precommande ?? null;
    const pareille = v.stock === f.stock && v.faible === f.faible
      && (v.precommande?.date_prevue ?? null) === (precommande?.date_prevue ?? null) && (v.precommande?.reste ?? null) === (precommande?.reste ?? null);
    if (pareille) return v;
    change = true;
    return { ...v, stock: f.stock, faible: f.faible, precommande };
  });
  return change ? { ...produit, variantes } : produit;
}

/** Prix affiché = le plus bas des variantes réellement commandables (jamais
 *  un champ saisi à la main qui pourrait dériver). */
export function prixDepuis(p: Produit): number | null {
  if (p.variantes.length === 0) return null;
  return Math.min(...p.variantes.map((v) => v.prix_millimes));
}

/** La remise d'une carte, en %, d'après le prix barré. `partout` : c'est celle du prix affiché (« dès », le
 *  plus bas). Sinon elle ne vaut que pour une autre déclinaison, et la carte dit « jusqu'à » : « −9 % » à côté
 *  de « dès 329 » se lisait comme la remise de la machine à 329, qui n'en avait aucune (alpha, clients N023). */
export function remiseCarte(p: { variantes: { prix_millimes: number; prix_barre_millimes?: number | null }[] }): { pourcent: number; partout: boolean } | null {
  const de = (v: { prix_millimes: number; prix_barre_millimes?: number | null }) =>
    v.prix_barre_millimes && v.prix_barre_millimes > v.prix_millimes ? Math.round((1 - v.prix_millimes / v.prix_barre_millimes) * 100) : 0;
  const pourcent = Math.max(0, ...p.variantes.map(de));
  if (pourcent === 0) return null;
  const bas = Math.min(...p.variantes.map((v) => v.prix_millimes));
  return { pourcent, partout: p.variantes.some((v) => v.prix_millimes === bas && de(v) === pourcent) };
}

export function prixJusqua(p: Produit): number | null {
  if (p.variantes.length === 0) return null;
  return Math.max(...p.variantes.map((v) => v.prix_millimes));
}

/** Valeurs distinctes d'un axe, dans l'ordre des variantes (donc l'ordre
 *  voulu par le backoffice : Cabine, Moyenne, Grande — jamais l'alphabet). */
export function valeursAxe(p: Produit, cle: string): string[] {
  const vues: string[] = [];
  for (const v of p.variantes) {
    const valeur = v.options?.[cle];
    if (valeur && !vues.includes(valeur)) vues.push(valeur);
  }
  return vues;
}

/** Stock cumulé d'une valeur d'axe : sert à barrer une valeur entièrement
 *  épuisée sans la cacher (la masquer ferait chercher ailleurs). */
export function stockPourValeur(p: Produit, cle: string, valeur: string): number {
  return p.variantes
    .filter((v) => v.options?.[cle] === valeur)
    .reduce((somme, v) => somme + Math.max(0, v.stock), 0);
}

/** Le choix qu'on aura en touchant une valeur : elle, avec les autres choix en cours. S'ils ne mènent
 *  à aucune version (la cabine choisie, puis la Soute M dont la seule taille est 66 cm), la version la
 *  plus proche : celle qui garde le plus de ces choix, en stock d'abord. Le bouton et le prix écrit
 *  sous lui le lisent tous les deux (clients N065 : « Cabine 1 289 » devenait 1 589 une fois choisie). */
export function choixAvec(p: Produit, choix: Record<string, string>, cle: string, valeur: string): Record<string, string> {
  const voulu = { ...choix, [cle]: valeur };
  if (p.variantes.some((v) => p.options.every((o) => !voulu[o.cle] || v.options?.[o.cle] === voulu[o.cle]))) return voulu;
  const note = (v: Variante) => p.options.filter((o) => o.cle !== cle && v.options?.[o.cle] === choix[o.cle]).length * 2 + (v.stock > 0 ? 1 : 0);
  const proche = p.variantes.filter((v) => v.options?.[cle] === valeur).sort((a, b) => note(b) - note(a))[0];
  if (!proche) return voulu;
  return { ...voulu, ...Object.fromEntries(p.options.map((o) => [o.cle, proche.options?.[o.cle] ?? voulu[o.cle]])) };
}

export function trouveVariante(p: Produit, choix: Record<string, string>): Variante | null {
  const cles = p.options.map((o) => o.cle);
  return (
    p.variantes.find((v) => cles.every((c) => (v.options?.[c] ?? "") === (choix[c] ?? ""))) ?? null
  );
}

/** La plus petite quantité qu'on peut commander de cette déclinaison. */
export function minimumVariante(v: Pick<Variante, "quantite_min"> | null | undefined): number {
  const m = v?.quantite_min;
  return typeof m === "number" && Number.isInteger(m) && m > 1 ? m : 1;
}

/** La précommande ouverte d'une déclinaison épuisée : ce qui reste à
 *  précommander couvre au moins son minimum. null sinon (en stock, rien
 *  d'annoncé, arrivage tout précommandé). */
export function precommandeDe(v: Pick<Variante, "precommande" | "quantite_min" | "stock"> | null | undefined): Precommande | null {
  const p = v?.precommande;
  if (!v || !p || typeof p.date_prevue !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.date_prevue) || !Number.isInteger(p.reste)) return null;
  const minimum = minimumVariante(v);
  return v.stock < minimum && p.reste >= minimum ? p : null;
}

/** Tout épuisé, mais une déclinaison au moins se précommande : la carte dit
 *  « En précommande » au lieu de « Épuisé ». */
export function sePrecommande(p: Pick<Produit, "variantes">): boolean {
  return p.variantes.some((v) => precommandeDe(v) !== null);
}

const JOUR_PREVU = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

/** « 17 octobre » : le jour prévu d'un arrivage (une date sans heure). */
export function jourPrevu(date: string): string {
  return JOUR_PREVU.format(new Date(`${date.slice(0, 10)}T12:00:00`));
}

/** La variante proposée d'emblée : la première EN STOCK, sinon la première. */
export function varianteParDefaut(p: Produit): Variante | null {
  return p.variantes.find((v) => v.stock > 0) ?? p.variantes[0] ?? null;
}

export function coloris(p: Produit): string[] {
  return valeursAxe(p, "couleur");
}
