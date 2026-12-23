import { chiffresLatins } from "./chiffres";

/* ============================================================================
   LA QUANTITÉ, TELLE QU'ON LA TAPE — « 2,5 » devenait 25 et « -3 » devenait 3 :
   le champ n'entendait que les chiffres, et ne disait rien (testeurs du 23/12).
   On lit le nombre écrit, on rend le nombre qu'on peut commander, et ce qu'il
   faut dire quand ce n'est pas le même.
   ========================================================================== */

export type QuantiteLue = {
  quantite: number;
  /** Pourquoi ce n'est pas le nombre tapé : une virgule, sous le minimum, au-delà de ce qui reste. */
  note: "entier" | "minimum" | "maximum" | null;
};

/** Ce qu'on garde pendant la frappe : les chiffres, la virgule, le point, le signe. */
export function saisieQuantite(saisie: string): string {
  return chiffresLatins(saisie).replace(/[−–]/g, "-").replace(/[^\d.,-]/g, "").slice(0, 8);
}

/** `null` : rien de lisible (un champ vidé), la quantité d'avant reste. */
export function lisQuantite(saisie: string, minimum = 1, maximum?: number): QuantiteLue | null {
  const texte = saisieQuantite(saisie).replace(",", ".");
  if (!/\d/.test(texte)) return null;
  const n = Number.parseFloat(texte);
  if (!Number.isFinite(n)) return null;
  const haut = maximum === undefined ? Number.POSITIVE_INFINITY : Math.max(minimum, maximum);
  if (n < minimum) return { quantite: minimum, note: "minimum" };
  if (n > haut) return { quantite: haut, note: "maximum" };
  return { quantite: Math.floor(n), note: Number.isInteger(n) ? null : "entier" };
}
