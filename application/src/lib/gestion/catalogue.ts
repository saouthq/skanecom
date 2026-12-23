import type { Role } from "@/lib/console/session";
import { slug } from "@/lib/console/import";

/* ============================================================================
   LE CATALOGUE AU BACKOFFICE — types, libellés et petits outils des écrans
   (supabase/migrations/…_gestion_catalogue.sql).
   ========================================================================== */

export const FILTRES_CATALOGUE = [
  { cle: "tous", libelle: "Tous", vide: "Aucun produit pour le moment. Importez le fichier de votre caisse ou de votre fournisseur, ou créez le premier à la main." },
  { cle: "publies", libelle: "En vitrine", vide: "Aucun produit en vitrine." },
  { cle: "brouillons", libelle: "Brouillons", vide: "Aucun brouillon : tout est en vitrine." },
  { cle: "stock_bas", libelle: "Stock bas", vide: "Rien sous son seuil d'alerte." },
  { cle: "rupture", libelle: "En rupture", vide: "Aucun produit en rupture." },
  // (son onglet ne paraît que choisi : le lien des réglages de livraison y mène)
  { cle: "sans_poids", libelle: "Sans poids", vide: "Chaque version en vente a son poids." },
] as const;
export type FiltreCatalogue = (typeof FILTRES_CATALOGUE)[number]["cle"];

export type LigneProduit = {
  id: string;
  slug: string;
  nom: string;
  marque: string | null;
  publie: boolean;
  mis_en_avant: boolean;
  categorie: string | null;
  /** Le rayon (slug) et, pour un sous-rayon, le nom de son rayon parent : le regroupement de la liste. */
  rayon_slug?: string | null;
  rayon_parent?: string | null;
  image: string | null;
  nb_variantes: number;
  stock_total: number;
  variantes_bas: number;
  /** Déclinaisons actives à zéro (le produit garde du stock ailleurs). */
  variantes_epuisees?: number;
  prix_min: number | null;
  prix_max: number | null;
  modifie_le: string;
};

export type ListeProduits = {
  filtre: FiltreCatalogue;
  total: number;
  compteurs: Record<FiltreCatalogue, number>;
  produits: LigneProduit[];
  tri?: TriCatalogue;
  rayon?: string | null;
  marque?: string | null;
  /** Les rayons de la boutique dans son ordre, et ce que chacun compte (sous-rayons compris). */
  rayons?: { slug: string; nom: string; parent: string | null; compte: number }[];
  marques?: { nom: string; compte: number }[];
};

/* Les tris du catalogue : par rayon (l'ordre de la boutique, regroupé), ou à plat. */
export const TRIS_CATALOGUE = [
  { cle: "rayon", libelle: "Par rayon" },
  { cle: "nom", libelle: "Nom, de A à Z" },
  { cle: "prix-asc", libelle: "Prix croissant" },
  { cle: "prix-desc", libelle: "Prix décroissant" },
  { cle: "stock", libelle: "Stock, le plus bas d'abord" },
  { cle: "recent", libelle: "Derniers modifiés" },
] as const;
export type TriCatalogue = (typeof TRIS_CATALOGUE)[number]["cle"];

export type Declinaison = {
  id: string;
  sku: string;
  options: Record<string, string>;
  libelle: string | null;
  prix: number;
  prix_barre: number | null;
  stock: number;
  seuil: number;
  actif: boolean;
  poids: number | null;
  /** La quantité minimale d'une commande (1 = à l'unité). */
  minimum: number;
  /** Le prix des comptes professionnels (module comptes_pro), s'il y en a un. */
  prix_pro?: number | null;
};

export type FicheProduit = {
  id: string;
  slug: string;
  nom: string;
  description: string | null;
  marque: string | null;
  categorie_id: string | null;
  publie: boolean;
  mis_en_avant: boolean;
  version: string;
  cree_le: string;
  /** Le taux de TVA de l'article ; null : celui de la boutique (`tva_defaut`), s'il y en a un. */
  tva: number | null;
  tva_defaut: number | null;
  axes: { cle: string; label: string; valeurs: string[] }[];
  variantes: Declinaison[];
  images: { id: string; chemin: string; variante_id: string | null; alt: string | null }[];
  categories: { id: string; nom: string }[];
  mouvements: {
    le: string;
    sku: string;
    libelle: string | null;
    delta: number;
    stock_apres: number;
    motif: string;
    commentaire: string | null;
    commande: string | null;
    auteur: string | null;
  }[];
};

export const LIBELLES_MOTIF: Record<string, string> = {
  reception: "Réception",
  vente: "Vente",
  retour_refus: "Retour (refus à la livraison)",
  annulation: "Retour (commande annulée)",
  correction: "Inventaire",
  casse: "Casse",
  retour_client: "Retour d'un client",
  perte: "Perte ou vol",
  defectueux: "Défectueux (mis de côté)",
  retour_fournisseur: "Retour au fournisseur",
  interne: "Échantillon ou usage interne",
  transfert: "Transfert entre lieux",
};

export const MODES_STOCK = [
  { cle: "reception", libelle: "Réception", aide: "Ajouter les pièces reçues" },
  { cle: "inventaire", libelle: "Inventaire", aide: "Le nombre compté en rayon" },
  { cle: "casse", libelle: "Casse", aide: "Retirer des pièces abîmées" },
  { cle: "autre", libelle: "Autre…", aide: "Un retour, une perte, un défaut, un échantillon" },
] as const;

/** Les autres mouvements du métier (« Autre… ») : une entrée, quatre sorties. */
export const AUTRES_MOUVEMENTS = [
  { cle: "retour_client", libelle: "Retour d'un client (remis en vente)", sens: "+" },
  { cle: "perte", libelle: "Perte ou vol", sens: "−" },
  { cle: "defectueux", libelle: "Défectueux, mis de côté", sens: "−" },
  { cle: "retour_fournisseur", libelle: "Retour au fournisseur", sens: "−" },
  { cle: "interne", libelle: "Échantillon ou usage interne", sens: "−" },
] as const;

/** Qui modifie la fiche et les prix ; qui tient le stock. */
export const PEUT_MODIFIER: Role[] = ["proprietaire", "admin"];
export const PEUT_STOCKER: Role[] = ["proprietaire", "admin", "preparateur", "vendeur"];

/** L'état du stock d'une déclinaison, pour sa pastille. */
export function etatStock(stock: number, seuil: number, brouillon = false): { texte: string; classe: string } {
  // Un brouillon sans stock n'a rien vendu : il attend sa réception, ce n'est pas une alerte.
  if (stock <= 0 && brouillon) return { texte: "À recevoir", classe: "ui-etat ui-etat-point" };
  if (stock <= 0) return { texte: "Épuisée", classe: "ui-etat ui-etat-point ui-etat-rouge" };
  if (stock <= seuil) return { texte: `Stock bas · ${stock}`, classe: "ui-etat ui-etat-point ui-etat-ambre" };
  return { texte: `${stock} en stock`, classe: "ui-etat ui-etat-point ui-etat-vert" };
}

/** Le message à l'équipe pour un refus de la base. */
/* Les fiches techniques (B9) : les caractéristiques de la boutique
   (public.gestion_attributs), et celles d'un produit, avec leur valeur
   (public.gestion_fiche_technique). */
export type Attribut = {
  id: string;
  cle: string;
  label: string;
  unite: string | null;
  type: "texte" | "nombre";
  filtrable: boolean;
  en_carte: boolean;
  position: number;
  rayons: { id: string; nom: string }[];
  produits: number;
};

export type LigneTechnique = {
  id: string;
  cle: string;
  label: string;
  unite: string | null;
  type: "texte" | "nombre";
  valeur: string | null;
};

export type FicheTechnique = { version: string; attributs: LigneTechnique[] };

/** Un poids saisi, dans l'unité choisie : « 2,5 » en kg → 2500 g, « 800 » en g → 800 ; vide → null, illisible → NaN.
 *  L'unité écrite avec le nombre l'emporte (« 800 g » dans un champ réglé sur kg). */
export function grammesDe(texte: string, unite: string): number | null {
  const m = /^(\d+(?:[.,]\d{1,3})?)(kg|g)?$/i.exec(texte.replace(/[\s\u00a0\u202f]/g, ""));
  if (!texte.trim()) return null;
  if (!m) return Number.NaN;
  const n = Number(m[1].replace(",", "."));
  return Math.round((m[2] ?? unite).toLowerCase() === "g" ? n : n * 1000);
}

/** Le poids d'une déclinaison pour son champ : en kg à partir d'un kilo (« 2,5 »), en grammes dessous. */
export function poidsChamp(grammes: number | null | undefined): { valeur: string; unite: "kg" | "g" } {
  if (grammes === null || grammes === undefined) return { valeur: "", unite: "kg" };
  if (grammes < 1000) return { valeur: String(grammes), unite: "g" };
  return { valeur: String(grammes / 1000).replace(".", ","), unite: "kg" };
}

/** Ce qu'on saisit : un nombre à la française (« 14,4 »). */
export function valeurSaisie(l: Pick<LigneTechnique, "type" | "valeur">): string {
  return l.valeur === null ? "" : l.type === "nombre" ? l.valeur.replace(".", ",") : l.valeur;
}

export function messageCatalogue(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Votre rôle dans l'équipe ne permet pas ce geste.";
    case "change":
      return "La fiche a été modifiée entre-temps par un collègue : elle est à jour ci-dessous, vérifiez avant de recommencer.";
    case "produit":
      return "Ce produit n'existe pas dans cette boutique.";
    default:
      // La base dit « déclinaison » ; à l'écran, on dit « version » (lib/gestion/mots.ts).
      return message.replace(/déclinaison/g, "version").replace(/Déclinaison/g, "Version");
  }
}

/** Une référence proposée pour une déclinaison : la base, puis trois lettres
 *  par valeur (« VALISE-CABINE-GRA-NOI »). */
export function referenceProposee(base: string, valeurs: string[]): string {
  const tete = slug(base, 24).toUpperCase() || "REF";
  const queue = valeurs.map((v) => slug(v, 12).replace(/-/g, "").slice(0, 3).toUpperCase()).filter(Boolean);
  return [tete, ...queue].join("-").slice(0, 60);
}

/** Toutes les combinaisons des valeurs d'axes (produit cartésien). */
export function combinaisons(axes: { cle: string; valeurs: string[] }[]): Record<string, string>[] {
  return axes.reduce<Record<string, string>[]>(
    (acc, axe) => acc.flatMap((o) => axe.valeurs.map((v) => ({ ...o, [axe.cle]: v }))),
    [{}],
  );
}
