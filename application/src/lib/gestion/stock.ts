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
  couverture_jours: number | null;
  suggere: number;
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

export type TableauStock = {
  chiffres: { references: number; pieces: number; valeur_millimes: number; ruptures: number; bas: number; a_commander: number; dormants: number };
  a_commander: LigneACommander[];
  retours: RetourAttendu[];
  dormants: LigneDormante[];
};

export type LigneInventaire = {
  variante_id: string;
  produit_id: string;
  nom: string;
  libelle: string | null;
  sku: string | null;
  stock: number;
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
