/* ============================================================================
   CORRIGER SA COMMANDE tant que la boutique ne l'a pas confirmée (migration
   …_corriger_commande) — les formes échangées avec /commande/corriger, que
   « Mes commandes », le suivi sans compte et le carnet d'adresses appellent
   (components/CorrigerCommande.tsx).
   ========================================================================== */

/** Ce que la commande porte, et ce que le client corrige. */
export type AdresseCommande = { nom: string; ligne1: string; ligne2: string; ville: string; gouvernorat: string; code_postal: string };

export const ADRESSE_VIDE: AdresseCommande = { nom: "", ligne1: "", ligne2: "", ville: "", gouvernorat: "", code_postal: "" };

export type RaisonCorrection =
  | "reglage" | "confirmee" | "facturee" | "payee" | "devis" | "hors_zone" | "introuvable" | "anonyme" | "essais"
  | "nom" | "ligne1" | "ville" | "gouvernorat" | "code_postal" | "erreur";

export type ReponseCorrection =
  | { ok: true; enregistree: true; inchangee?: boolean; total_millimes: number }
  /** Rien d'écrit : ce que la livraison et le total deviendraient. */
  | { ok: true; enregistree: false; frais_avant_millimes: number; frais_livraison_millimes: number; total_avant_millimes: number; total_millimes: number }
  | { ok: false; raison: RaisonCorrection };

/** Les colonnes de la base (null compris) → des champs de formulaire. */
export function adresseDe(a: Partial<Record<keyof AdresseCommande, string | null>> | null | undefined): AdresseCommande {
  return Object.fromEntries(Object.keys(ADRESSE_VIDE).map((k) => [k, a?.[k as keyof AdresseCommande] ?? ""])) as AdresseCommande;
}

/** La même destination, aux espaces près : il n'y a rien à proposer. */
export function memeAdresse(a: AdresseCommande, b: AdresseCommande): boolean {
  return (Object.keys(ADRESSE_VIDE) as (keyof AdresseCommande)[]).every((k) => a[k].trim() === b[k].trim());
}

/** Le champ que désigne un refus, à montrer du doigt ; null si le refus ne vient pas d'un champ. */
export function champRefuse(raison: RaisonCorrection): keyof AdresseCommande | null {
  return raison in ADRESSE_VIDE ? (raison as keyof AdresseCommande) : null;
}
