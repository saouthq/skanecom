/* ============================================================================
   LES ACHATS (réglage achats.suivi, migration 125200) — prix d'achat, marges,
   fournisseurs. Lisibles du propriétaire et de l'administrateur seulement :
   la base refuse les autres (private.achats_exige).

   Un prix d'achat est HT, un prix de vente TTC : la marge se compte hors taxe
   dès que le taux de TVA est connu (migration 134200) ; sinon sur le TTC,
   comme avant, et l'écran le dit.
   ========================================================================== */

import type { SupabaseClient } from "@supabase/supabase-js";
import { formateMontant } from "@/lib/prix";
import { htDe } from "@/lib/tva";
import { typographie } from "@/lib/typographie";

export type EtatAchats = { actif: boolean; lisible: boolean };

export async function etatAchats(sb: SupabaseClient, boutiqueId: string): Promise<EtatAchats> {
  const { data } = await sb.rpc("gestion_achats_etat", { p_boutique_id: boutiqueId });
  const e = (data ?? {}) as Partial<EtatAchats>;
  return { actif: Boolean(e.actif), lisible: Boolean(e.lisible) };
}

/** Ce que la boutique sait de sa TVA (gestion_tva_etat). */
export type EtatTva = { defaut: number | null; articles: number; avec_taux: number };

/** Elle ne s'en occupe pas : ni taux habituel, ni taux sur un seul article. On ne lui parle alors ni de HT, ni de
 *  TTC : ce qu'elle a payé, ce qu'elle vend (bêta, Slim S007). */
export const sansTva = (e: EtatTva | null | undefined): boolean => Boolean(e) && e!.defaut === null && e!.avec_taux === 0;
export async function boutiqueSansTva(sb: SupabaseClient, boutiqueId: string): Promise<boolean> {
  return sansTva((await sb.rpc("gestion_tva_etat", { p_boutique_id: boutiqueId })).data as EtatTva | null);
}

/** La marge en % du prix de vente (« 32 % »), ou null si l'on ne sait pas. */
export function tauxMarge(prixVente: number, cout: number | null | undefined): number | null {
  if (cout === null || cout === undefined || prixVente <= 0) return null;
  return Math.round(((prixVente - cout) / prixVente) * 1000) / 10;
}

/** La marge d'un article : hors taxe si son taux de TVA est connu, sinon sur son prix TTC (`surTtc`). */
export function margeArticle(prixTtc: number, cout: number | null | undefined, tva: number | null | undefined): { taux: number | null; surTtc: boolean } {
  const ht = htDe(prixTtc, tva);
  return { taux: tauxMarge(ht ?? prixTtc, cout), surTtc: ht === null };
}

export const libelleTaux = (t: number | null) => (t === null ? "—" : `${String(t).replace(".", ",")} %`);

/** `base` : ce que rapportent les ventes au coût connu, hors taxe quand leur taux l'est ; `…sans_tva` : combien ne le sont pas. */
export type MargeCommande = {
  ventes: number; ventes_couvertes: number; base: number; cout: number; marge: number;
  lignes: number; lignes_sans_cout: number; lignes_sans_tva: number;
};

export type Marges = {
  tva_defaut: number | null;
  mois: { mois: string; ventes: number; ventes_couvertes: number; base: number; sans_tva: number; cout: number; commandes: number }[];
  produits: { produit_id: string; produit: string; pieces: number; ventes: number; base: number; sans_tva: number; marge: number }[];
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

/** Un changement du prix d'achat d'une déclinaison (gestion_couts_historique) ; `apres` null : retiré. */
export type ChangementCout = {
  variante_id: string; avant: number | null; apres: number | null; le: string;
  provenance: "depart" | "saisie" | "grille" | "fichier" | "defait" | "arrivage";
  arrivage: string | null; prix_arrivage: number | null;
};
const ORIGINES: Record<ChangementCout["provenance"], string> = {
  depart: "connu avant cet historique", saisie: "saisi sur la fiche", grille: "saisie en série", fichier: "venu d'un fichier importé",
  defait: "import annulé", arrivage: "à la réception d'un arrivage",
};
/** D'où vient ce prix d'achat : « moyenne après l'arrivage « Décembre », à 41,200 la pièce ». */
export function origineCout(c: ChangementCout): string {
  if (c.provenance !== "arrivage" || c.arrivage === null || c.prix_arrivage === null) return ORIGINES[c.provenance];
  return typographie(c.apres === c.prix_arrivage ? `prix de l'arrivage « ${c.arrivage} »` : `moyenne après l'arrivage « ${c.arrivage} », à ${formateMontant(c.prix_arrivage)} la pièce`);
}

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
  const [{ data: a }, { data: c }, horsTva] = await Promise.all([
    sb.rpc("gestion_arrivages_achats", { p_boutique_id: boutiqueId }),
    sb.rpc("gestion_couts", { p_boutique_id: boutiqueId }),
    boutiqueSansTva(sb, boutiqueId),
  ]);
  const achats = a as AchatsArrivages | null;
  const ici = arrivageId ? achats?.arrivages[arrivageId] : undefined;
  return {
    fournisseurs: achats?.fournisseurs ?? [],
    fournisseur_id: ici?.fournisseur_id ?? null,
    prix: ici?.prix ?? {},
    couts: (c ?? {}) as Record<string, number | null>,
    sans_tva: horsTva,
  };
}
