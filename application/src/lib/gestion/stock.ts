/* ============================================================================
   LA GESTION DU STOCK (…_stock_tableau.sql) — les formes de ce que la base
   rend : le tableau (chiffres, à commander, ce qui dort), la liste d'un
   inventaire, le journal.
   ========================================================================== */

import type { Magasin } from "@/lib/commande";
import type { ChoixLieu } from "@/lib/gestion/lieux";
import type { PeriodeHoraires } from "@/lib/horaires";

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
  /** Vu d'un lieu : ce que les autres en ont (à faire venir plutôt qu'à commander) ; null pour toute la boutique. */
  ailleurs?: number | null;
  seuil: number;
  vendus: number;
  /** Sur combien de jours : ceux où l'article était là, de 14 à 60 (…_rythme_des_ventes). */
  jours?: number;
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

/** Un colis qui revient, refusé (réglage stock.retour_au_colis_revenu) ou annulé en route : son stock attend. */
export type RetourAttendu = { numero: string; client: string; total_millimes: number; pieces: number; le: string | null; annulee?: boolean };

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
  /** Le lieu regardé (null : toute la boutique), et ceux qu'on peut choisir (null : le sien seul, ou pas deux lieux). */
  lieu?: ChoixLieu | null;
  lieux?: ChoixLieu[] | null;
  chiffres: {
    references: number; pieces: number; valeur_millimes: number; ruptures: number; bas: number; a_commander: number; dormants: number;
    /** Promis à des commandes pas encore parties : encore sur l'étagère, plus à vendre. */
    reserve?: number;
    ruptures_a_commander?: number;
    /** Sous leur seuil d'alerte, sans vente récente ni client qui attend : pas proposées. */
    bas_sans_vente?: number;
    /** À commander parce qu'elles manqueront avant trois semaines, au rythme des ventes ; les autres sont sous leur seuil (…_rythme_des_ventes). */
    bientot?: number;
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
  /** Vu d'un lieu : il en a déjà eu (sinon, zéro pièce n'est pas une rupture). */
  tenu?: boolean;
  /** { lieu: quantité à vendre } quand la boutique range son stock en plusieurs lieux. */
  lieux?: Record<string, number>;
};
export type ProduitEtat = {
  produit_id: string; nom: string; marque: string | null; rayon: string | null; photo: string | null; publie: boolean;
  stock: number; reserve: number; attendu: number; valeur_millimes: number; variantes: VarianteEtat[];
};
export type EtatStock = { /** Le lieu dont ce sont les totaux ; null : toute la boutique. */ lieu?: ChoixLieu | null; total: number; pieces: number; reserve: number; attendu: number; valeur_millimes: number; produits: ProduitEtat[] };
/** Les lieux de stock (réglage stock.lieux, …_lieux_stock.sql). */
export type Lieu = {
  id: string; nom: string; sert_les_commandes: boolean; recoit_les_arrivages: boolean; pieces: number; references: number;
  /** Les clients peuvent y retirer leur commande (…_magasins_retrait), et ce qu'ils y lisent. */
  retrait: boolean; adresse: string | null; ville: string | null; gouvernorat: string | null; telephone: string | null; horaires: string | null;
  /** Les siens pendant la période de la boutique, s'ils diffèrent (…_horaires_d_une_periode). */
  horaires_periode?: string | null;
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
  /** La période posée dans Réglages, Contact (ramadan, été), passée, en cours ou à venir. */
  periode?: PeriodeHoraires | null;
};

const sansAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** L'adresse de retrait des réglages est celle d'un de ces lieux : lequel ? Sa ville, déjà écrite, ou lue dans son
 *  nom (« Magasin Sfax ») ; un lieu seul, c'est lui. null : on ne sait pas, l'écran le demande. */
export function lieuDesReglages(lieux: Pick<Lieu, "id" | "nom" | "ville">[], ville: string | null | undefined): string | null {
  if (!ville) return null;
  if (lieux.length === 1) return lieux[0].id;
  const v = sansAccent(ville.trim());
  const trouves = lieux.filter((l) => (l.ville ? sansAccent(l.ville.trim()) === v : sansAccent(l.nom).split(/[^a-z0-9]+/).join(" ").includes(v.replace(/[^a-z0-9]+/g, " "))));
  return trouves.length === 1 ? trouves[0].id : null;
}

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
  /** Le dernier comptage enregistré ici : combien, quand, par qui (…_comptages). */
  compte?: number;
  compte_le?: string;
  compte_par?: string | null;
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

/** Les articles sous leur seuil d'alerte, et ceux dont une déclinaison au moins est épuisée. */
export type ArticlesEnAlerte = { bas: number; rupture: number };

/** Où lire ce que la carte « Stock à réassortir » ne montre pas : la liste des épuisés, celle des stocks bas. Chaque lien annonce le nombre de la liste qu'il ouvre. */
export function resteDuStock(s: { ruptures: number; bas: number; pieces: { stock: number }[]; articles?: ArticlesEnAlerte }): { filtre: "rupture" | "bas"; texte: string }[] {
  const epuisees = s.pieces.filter((p) => p.stock <= 0).length;
  const dit = (n: number | undefined, un: string, plusieurs: string) => (n === 1 ? un : `${n ? `Les ${n.toLocaleString("fr-FR")} ` : "Tous les "}${plusieurs}`);
  return [
    ...(s.ruptures > epuisees ? [{ filtre: "rupture" as const, texte: dit(s.articles?.rupture, "L'article épuisé", "articles épuisés") }] : []),
    ...(s.bas > s.pieces.length - epuisees ? [{ filtre: "bas" as const, texte: dit(s.articles?.bas, "L'article sous son seuil", "articles sous leur seuil") }] : []),
  ];
}
