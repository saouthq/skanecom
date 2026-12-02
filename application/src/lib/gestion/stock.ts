/* ============================================================================
   LA GESTION DU STOCK (…_stock_tableau.sql) — les formes de ce que la base
   rend : le tableau (chiffres, à commander, ce qui dort), la liste d'un
   inventaire, le journal.
   ========================================================================== */

export type LigneACommander = {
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
};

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
};

export type JournalStock = { total: number; entrees: number; sorties: number; lignes: MouvementJournal[] };

export const MOTIFS: Record<string, string> = {
  reception: "Réception",
  vente: "Vente",
  retour_refus: "Retour (refus)",
  annulation: "Annulation",
  correction: "Inventaire",
  casse: "Casse",
};
