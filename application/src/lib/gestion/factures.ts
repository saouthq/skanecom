import { deNom } from "@/lib/de-nom";
import { formatePrix } from "@/lib/prix";
import type { DocumentFacture, FactureLue } from "@/lib/factures";

/* ============================================================================
   LES FACTURES AU BACKOFFICE (migration …_facture_simple) — ce que la base rend
   à la carte d'une commande (gestion_facture_commande), à la page d'un document
   (gestion_facture) et au registre (gestion_factures) ; le message WhatsApp qui
   porte son lien au client.
   ========================================================================== */

/** Ce qui empêche de la faire ici. `skanfact_en_route` : elle partait vers SkanFact quand la boutique l'a débranché ;
 *  quelqu'un regarde si elle y est, puis elle se fait ici. */
export type FactureEmpechee = "skanfact_faite" | "skanfact" | "skanfact_en_route" | "statut" | "echange" | "rien" | "rembourse" | "vendeur" | "tva";
export type RaisonAvoir = "annulee" | "refusee" | "rendu";

export type FactureDeCommande = {
  en_cours: string | null;
  empechee: FactureEmpechee | null;
  /** Tout l'argent de la commande est rendu : il n'y a plus rien à facturer, ici ou chez SkanFact. */
  tout_rendu: boolean;
  /** L'identité qui manque, par clé de réglage. */
  manque: string[];
  sans_tva: boolean;
  /** La boutique a répondu à « Facturez-vous la TVA ? » (private.tva_dite). */
  tva_dite: boolean;
  /** Des articles de la boutique portent un taux : une commande sans aucun taux est peut-être un oubli. */
  tva_ailleurs: boolean;
  timbre_millimes: number;
  client: { societe: boolean; nom: string | null; matricule_fiscal: string | null; adresse: string | null; telephone: string | null };
  /** Connu comme société (compte pro, fiche, dernière facture), et la commande ne le dit pas ; matricule null : il manque ou n'est pas complet. */
  societe_connue: { raison_sociale: string; matricule_fiscal: string | null; adresse: { ligne1: string; ville: string; code_postal: string | null } | null } | null;
  documents: FactureLue[];
  /** Annulée ou refusée depuis : toute la facture, sans remboursement à désigner. `mode` : comment l'argent est rendu. */
  a_faire: { remboursement_id: string | null; montant_millimes: number; /** La part déduite de ce qu'il devait. */ deduit_millimes?: number | null; le: string; raison: RaisonAvoir; mode: string | null }[];
};

export type DocumentGere = DocumentFacture & Pick<FactureLue, "envoyee_le" | "envoyee_a"> & { email: string | null; telephone: string | null; vitrine_ouverte: boolean; hote: string | null };

export type LigneRegistre = FactureLue & { commande: string; matricule_fiscal: string | null };
export type RegistreFactures = {
  nombre: number; factures: number; avoirs: number; ht_millimes: number; total_millimes: number; timbre_millimes: number;
  documents: LigneRegistre[];
  /** « 2026-12 », la plus récente d'abord. */
  mois: string[];
  a_faire: { commande: string; facture: string; client: string; montant_millimes: number; le: string; raison: RaisonAvoir }[];
};

/** La facture part sans TVA : ce qu'on en dit avant de la faire (alpha, console N100). `attention` : à regarder d'abord,
 *  une facture faite ne se corrige plus. « Votre boutique n'en facture pas » ne se dit que si c'est vrai de tous ses articles. */
export function sansTvaDit(s: Pick<FactureDeCommande, "sans_tva" | "tva_dite" | "tva_ailleurs">): { attention: boolean; phrase: string; geste: string } | null {
  if (!s.sans_tva) return null;
  if (!s.tva_dite) return { attention: true, phrase: "Facturez-vous la TVA ? Répondez avant de faire cette facture : pour l'instant, elle part sans TVA.", geste: "Répondre" };
  if (s.tva_ailleurs) return { attention: true, phrase: "Cette facture part sans TVA : ses articles n'ont pas de taux, alors que d'autres articles de votre boutique en ont un.", geste: "Vérifier" };
  return { attention: false, phrase: "Sans TVA : votre boutique n'en facture pas.", geste: "Changer" };
}

/** Le message WhatsApp : ce que c'est, combien, et le lien. */
export function messageFacture(d: DocumentFacture, boutique: string, lien: string): string {
  const quoi = d.genre === "avoir" ? "votre avoir" : "votre facture";
  return `Bonjour, voici ${quoi} ${d.numero} ${deNom(boutique)}, pour la commande ${d.commande} (${formatePrix(d.total_millimes)}) :\n${lien}\nVous pouvez l'imprimer ou l'enregistrer en PDF.`;
}
