import type { Raison } from "@/lib/commande";
import type { Reglement } from "@/lib/reglement";

/* ============================================================================
   LE DEVIS OUVERT PAR SON LIEN — ce que rend public.devis_par_lien (au serveur
   seul), et comment une réponse se lit. Le jeton : 64 signes tirés au hasard,
   un par devis envoyé ; il meurt avec lui (…_devis_a_la_main).
   ========================================================================== */

export const JETON_DEVIS = /^[0-9a-f]{64}$/;

export type LigneDuLien = { id: string; produit_nom: string; variante_libelle: string | null; sku: string | null; quantite: number; prix_millimes: number; prix_catalogue_millimes: number; tva: number | null };
export type DevisDuLien =
  | { numero: string; statut: "expire" | "annule"; valide_jusqu_au: string; motif?: string | null }
  | {
      numero: string; statut: "envoye" | "accepte" | "refuse"; cree_le: string; envoye_le: string | null; valide_jusqu_au: string;
      note: string | null; frais_livraison_millimes: number | null;
      /** Non fixés par la boutique, mais connus d'avance : son tarif est le même partout, ou la commande les a comptés. */
      frais_prevus_millimes?: number | null;
      tva_livraison: number | null; total_millimes: number; reglement: Reglement | null; commande: string | null;
      /** Des pièces sont à recevoir ; leur date, si un arrivage est annoncé. */
      a_venir?: { date_prevue: string | null } | null;
      client: { nom: string | null; raison_sociale: string | null; matricule_fiscal: string | null; telephone: string | null; email: string | null };
      lignes: LigneDuLien[];
    };

/** Un devis qui finit : « aujourd'hui », « demain », « après-demain » ; null plus tard. Le même mot chez le client et à la boutique. */
export function finProche(valide: string | null, maintenant: Date = new Date()): string | null {
  if (!valide) return null;
  const jour = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(maintenant);
  const n = Math.round((Date.parse(`${valide.slice(0, 10)}T00:00:00Z`) - Date.parse(`${jour}T00:00:00Z`)) / 86_400_000);
  return n === 0 ? "aujourd'hui" : n === 1 ? "demain" : n === 2 ? "après-demain" : null;
}

/** Un refus de la base à une réponse par le lien → le statut HTTP. */
export const STATUTS_LIEN: Partial<Record<Raison, number>> = {
  boutique: 404, devis: 404, module: 404, bloque: 403, passage: 403, deja: 409, total: 409, stock: 409, cle: 409, expire: 410, en_attente: 429, essais: 429,
};
