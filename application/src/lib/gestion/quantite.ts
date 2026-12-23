/* ============================================================================
   UNE QUANTITÉ TAPÉE — un nombre entier de pièces, rien d'autre. Une case qui
   efface ce qu'elle ne comprend pas ment : « 2,5 » devenait 25, un code-barres
   lu dans la case du compté devenait 619 123 pièces (alpha, mourad N068). On
   garde donc ce qui est tapé, on le dit faux, et il ne part pas.
   ========================================================================== */

import { chiffresLatins } from "@/lib/chiffres";

/** Un nombre entier de pièces, six chiffres au plus. */
export const QUANTITE = /^\d{1,6}$/;

/** Ce qu'on garde de la frappe : tout, sauf les espaces (« 1 200 » se tape, et vaut 1200). */
export const saisieQuantite = (brut: string) => chiffresLatins(brut).replace(/\s/g, "").slice(0, 14);

/** Tapé, mais pas un nombre entier de pièces. */
export const quantiteIllisible = (v: string | undefined) => !!v && !QUANTITE.test(v);

export const MOT_ENTIER = "Un nombre entier de pièces, en chiffres : 2, pas 2,5.";
