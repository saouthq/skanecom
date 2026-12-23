/* ============================================================================
   LA FORMULE PERSONNALISÉE D'UNE BOUTIQUE — ce que rend
   public.console_droits_boutique (migration …_formule_personnalisee) : sa
   formule, son prix propre, et chaque droit (dans la formule ou non, son
   écart pour cette boutique, ce qui est ouvert au bout du compte).
   ========================================================================== */

import type { Offre } from "./formules";

export type DroitBoutique = {
  code: string; genre: "reglage" | "module"; groupe: string; libelle: string; description: string | null;
  disponible: boolean;
  /** Ouvert par sa formule (sans formule : tout l'est). */
  dans_formule: boolean;
  /** L'écart de cette boutique : true ajouté, false retiré, null aucun. */
  exception: boolean | null;
  /** Prêté : le dernier jour de ce droit ajouté (null : sans fin). */
  jusqu_au?: string | null;
  effectif: boolean;
};

export type DonneesDroits = {
  formule: { code: string; nom: string; prix: number | null } | null;
  prix_boutique: number | null;
  /** Son prix a été convenu tout compris (prix_boutique en est le hors taxe). */
  prix_ttc?: number | null;
  /** La date convenue de sa première facture. */
  premiere_le?: string | null;
  /** Ce qu'elle paie, au bout du compte (private.offre_de) ; null pour une démonstration. */
  offre?: Offre | null;
  droits: DroitBoutique[];
};

/** Le champ du dernier jour d'un droit prêté, dans le formulaire de la formule. */
export const champJusqu = (code: string) => `jusqu:${code}`;

/** Les prêts dits en une phrase : « Codes promo jusqu'au 31 janvier 2027 ». */
export const direPrets = (prets: { libelle: string; jusqu_au: string }[], jour: (j: string) => string) =>
  prets.map((p) => `${p.libelle} jusqu'au ${jour(p.jusqu_au)}`).join(", ");

export function resumeEcarts(d: DonneesDroits): { ajoutes: number; retires: number } {
  return {
    ajoutes: d.droits.filter((x) => x.exception === true).length,
    retires: d.droits.filter((x) => x.exception === false).length,
  };
}
