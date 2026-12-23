/* ============================================================================
   LA GESTION DU STOCK (…_stock_tableau.sql) — les formes de ce que la base
   rend : le tableau (chiffres, à commander, ce qui dort), la liste d'un
   inventaire, le journal.
   ========================================================================== */

import type { Magasin } from "@/lib/commande";

export type LigneACommander = {
  /** D'où elle vient d'ordinaire (gestion_origine_variantes) : le fournisseur de son dernier arrivage, sinon sa marque. */
  fournisseur?: string | null;
  marque?: string | null;
  variante_id: string;
  produit_id: string;
  nom: string;
  libelle: string | null;
  sku: string | null;
  rayon: string | null;
  photo: string | null;
  stock: number;
  seuil: number;
  vendus: number;
  attendent: number;
  /** Déjà commandé au fournisseur (arrivages annoncés) : déduit de la quantité proposée. */
  attendu?: number;
  couverture_jours: number | null;
  suggere: number;
  /** Ce qui fixe la quantité proposée : 45 jours de ventes, repasser au-dessus du seuil, les clients qui attendent. */
  raison?: "ventes" | "seuil" | "attente";
  prix_millimes: number;
  /** En rupture, rien vendu en 60 jours, personne n'attend : à vous de voir. */
  sans_vente: boolean;
};

/** Un colis refusé qui revient (réglage stock.retour_au_colis_revenu) : son stock attend. */
export type RetourAttendu = { numero: string; client: string; total_millimes: number; pieces: number; le: string | null };

export type LigneDormante = {
  variante_id: string;
  produit_id: string;
  nom: string;
  libelle: string | null;
  sku: string | null;
  rayon: string | null;
  photo: string | null;
  stock: number;
  valeur_millimes: number;
  derniere_vente: string | null;
};

export type LigneHorsVente = {
  variante_id: string; produit_id: string; nom: string; libelle: string | null; sku: string | null; photo: string | null;
  stock: number; valeur_millimes: number; raison: "produit" | "declinaison";
};

export type TableauStock = {
  chiffres: {
    references: number; pieces: number; valeur_millimes: number; ruptures: number; bas: number; a_commander: number; dormants: number;
    /** Promis à des commandes pas encore parties : encore sur l'étagère, plus à vendre. */
    reserve?: number;
    ruptures_a_commander?: number;
    /** En alerte, mais un arrivage annoncé les couvre. */
    en_commande?: number;
    /** Aucune référence n'a 60 jours de stock : « ce qui dort » ne peut rien dire encore. */
    trop_tot?: boolean;
    hors_vente_references?: number; hors_vente_pieces?: number;
  };
  a_commander: LigneACommander[];
  retours: RetourAttendu[];
  dormants: LigneDormante[];
  /** Du stock que la vitrine ne propose pas (déclinaison désactivée, produit retiré de la vitrine). */
  hors_vente?: LigneHorsVente[];
  /** Les commandes pas encore confirmées qui retiennent des pièces depuis plus de trois jours. */
  bloquees?: { numero: string; client: string; statut: string; pieces: number; le: string }[];
};

/** L'état du stock (…_etat_stock.sql) : article par article, chaque déclinaison dans sa case. */
export type VarianteEtat = {
  variante_id: string; libelle: string | null; sku: string | null; code_barres: string | null;
  /** À vendre. */
  stock: number;
  /** Promis à des commandes pas encore parties : encore sur l'étagère. */
  reserve: number;
  /** Ce qu'un arrivage annoncé apporte. */
  attendu: number;
  seuil: number; actif: boolean;
  /** { lieu: quantité à vendre } quand la boutique range son stock en plusieurs lieux. */
  lieux?: Record<string, number>;
};
export type ProduitEtat = {
  produit_id: string; nom: string; marque: string | null; rayon: string | null; photo: string | null; publie: boolean;
  stock: number; reserve: number; attendu: number; valeur_millimes: number; variantes: VarianteEtat[];
};
export type EtatStock = { total: number; pieces: number; reserve: number; attendu: number; valeur_millimes: number; produits: ProduitEtat[] };
/** Les lieux de stock (réglage stock.lieux, …_lieux_stock.sql). */
export type Lieu = {
  id: string; nom: string; sert_les_commandes: boolean; recoit_les_arrivages: boolean; pieces: number; references: number;
  /** Les clients peuvent y retirer leur commande (…_magasins_retrait), et ce qu'ils y lisent. */
  retrait: boolean; adresse: string | null; ville: string | null; gouvernorat: string | null; telephone: string | null; horaires: string | null;
  delai_heures: number; delai_transfert_heures: number;
  /** Les gouvernorats qu'il livre d'abord (codes, …_lieu_des_commandes). */
  dessert: string[];
};
export type EtatLieux = {
  actif: boolean;
  lieux: Lieu[];
  /** Le module retrait_magasin est ouvert à la boutique ; l'adresse de ses réglages, reprise au premier magasin. */
  retrait_module: boolean;
  retrait_reglages: Magasin | null;
};

/** Ce qu'il y a sur l'étagère, version par version et lieu par lieu (gestion_stock_a_corriger) : la fiche le
 *  montre dans des cases, le chiffre retapé passe par l'inventaire. */
export type StockACorriger = { variante_id: string; lieu_id: string | null; lieu: string | null; etagere: number; promis: number };

/** Les lieux d'une boutique, si elle range son stock en plusieurs endroits ; sinon aucun (un seul stock). */
export async function lieuxDe(sb: { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }> }, boutiqueId: string): Promise<Lieu[]> {
  const { data } = await sb.rpc("gestion_lieux", { p_boutique_id: boutiqueId });
  const e = data as EtatLieux | null;
  return e?.actif ? e.lieux : [];
}

/** Le réglage « plusieurs lieux » est-il allumé (même sans lieu encore) : l'onglet « Lieux » du stock. */
export async function lieuxActifs(sb: { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }> }, boutiqueId: string): Promise<boolean> {
  const { data } = await sb.rpc("gestion_lieux", { p_boutique_id: boutiqueId });
  return Boolean((data as EtatLieux | null)?.actif);
}

export const FILTRES_ETAT = [
  { cle: "tout", libelle: "Tout" },
  { cle: "rupture", libelle: "En rupture" },
  { cle: "bas", libelle: "Stock bas" },
  { cle: "promis", libelle: "Pièces promises" },
  { cle: "hors_vente", libelle: "Hors vente" },
] as const;

export type LigneInventaire = {
  variante_id: string;
  produit_id: string;
  nom: string;
  libelle: string | null;
  sku: string | null;
  stock: number;
  /** Promis à des commandes pas encore parties : ces pièces sont encore sur l'étagère. */
  reserve?: number;
  hors_vente?: boolean;
  rayon: string | null;
  photo: string | null;
};

export type MouvementJournal = {
  id: string;
  delta: number;
  stock_apres: number;
  motif: string;
  commentaire: string | null;
  created_at: string;
  commande: string | null;
  sku: string | null;
  nom: string;
  produit_id: string;
  libelle: string | null;
  auteur: string | null;
  /** Le lieu de la ligne, quand la boutique en a plusieurs. */
  lieu?: string | null;
};

export type JournalStock = { total: number; entrees: number; sorties: number; lignes: MouvementJournal[] };

export const MOTIFS: Record<string, string> = {
  reception: "Réception",
  vente: "Vente",
  retour_refus: "Retour (refus)",
  annulation: "Annulation",
  correction: "Inventaire",
  casse: "Casse",
  retour_client: "Retour d'un client",
  perte: "Perte ou vol",
  defectueux: "Défectueux",
  retour_fournisseur: "Retour au fournisseur",
  interne: "Échantillon, usage interne",
  transfert: "Transfert entre lieux",
};
