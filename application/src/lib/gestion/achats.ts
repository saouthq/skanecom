/* ============================================================================
   LES ACHATS (réglage achats.suivi, migration 125200) — prix d'achat, marges,
   fournisseurs. Lisibles du propriétaire et de l'administrateur seulement :
   la base refuse les autres (private.achats_exige).
   ========================================================================== */

import type { SupabaseClient } from "@supabase/supabase-js";

export type EtatAchats = { actif: boolean; lisible: boolean };

export async function etatAchats(sb: SupabaseClient, boutiqueId: string): Promise<EtatAchats> {
  const { data } = await sb.rpc("gestion_achats_etat", { p_boutique_id: boutiqueId });
  const e = (data ?? {}) as Partial<EtatAchats>;
  return { actif: Boolean(e.actif), lisible: Boolean(e.lisible) };
}

/** La marge en % du prix de vente (« 32 % »), ou null si l'on ne sait pas. */
export function tauxMarge(prixVente: number, cout: number | null | undefined): number | null {
  if (cout === null || cout === undefined || prixVente <= 0) return null;
  return Math.round(((prixVente - cout) / prixVente) * 1000) / 10;
}

export const libelleTaux = (t: number | null) => (t === null ? "—" : `${String(t).replace(".", ",")} %`);

export type MargeCommande = { ventes: number; ventes_couvertes: number; cout: number; marge: number; lignes: number; lignes_sans_cout: number };

export type Marges = {
  mois: { mois: string; ventes: number; ventes_couvertes: number; cout: number; commandes: number }[];
  produits: { produit_id: string; produit: string; pieces: number; ventes: number; marge: number }[];
  stock: { valeur_achat: number; valeur_vente: number; valeur_vente_couverte: number; pieces: number; declinaisons_sans_cout: number };
};

export type Fournisseur = {
  id: string; nom: string; telephone: string | null; email: string | null; note: string | null;
  attendus: number; pieces_attendues: number; montant_attendu: number; recus: number;
};

export type AchatsArrivages = {
  fournisseurs: { id: string; nom: string }[];
  arrivages: Record<string, {
    fournisseur_id: string | null; fournisseur: string | null;
    reliquat_de: string | null; reliquat_de_nom: string | null;
    reliquat: { id: string; nom: string; statut: string; pieces: number } | null;
    prix: Record<string, number>;
  }>;
};

const MESSAGES: Record<string, string> = {
  role: "Seuls le propriétaire et l'administrateur voient et changent les prix d'achat.",
  coupe: "Le suivi des achats est coupé : allumez-le dans Réglages → Stock et achats.",
  prix_achat: "Prix d'achat illisible : écrivez par exemple 120,500.",
  nom: "Le nom du fournisseur : de 2 à 80 caractères.",
  double: "Un fournisseur porte déjà ce nom.",
  introuvable: "Ce fournisseur n'existe plus.",
  fournisseur: "Ce fournisseur n'existe plus.",
  etat: "Cet arrivage est déjà reçu ou annulé.",
};
export function messageAchats(indice: string | undefined, brut: string): string {
  return (indice && MESSAGES[indice]) || brut;
}

/** Ce que le formulaire d'un arrivage reçoit avec le suivi des achats (sinon undefined : il n'en parle pas). */
export async function achatsPourArrivage(sb: SupabaseClient, boutiqueId: string, arrivageId?: string) {
  const etat = await etatAchats(sb, boutiqueId);
  if (!etat.lisible) return undefined;
  const [{ data: a }, { data: c }] = await Promise.all([
    sb.rpc("gestion_arrivages_achats", { p_boutique_id: boutiqueId }),
    sb.rpc("gestion_couts", { p_boutique_id: boutiqueId }),
  ]);
  const achats = a as AchatsArrivages | null;
  const ici = arrivageId ? achats?.arrivages[arrivageId] : undefined;
  return {
    fournisseurs: achats?.fournisseurs ?? [],
    fournisseur_id: ici?.fournisseur_id ?? null,
    prix: ici?.prix ?? {},
    couts: (c ?? {}) as Record<string, number | null>,
  };
}
