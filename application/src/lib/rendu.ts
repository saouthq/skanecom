/** Un remboursement enregistré : tout ce qui revient au client, dont ce qui a été déduit de ce qu'il devait (…_echange_a_echeance). */
export type Rendu = { montant_millimes: number; deduit_millimes?: number | null; mode: string };
export const deduitDe = (r: Rendu): number => (r.mode === "deduit" ? r.montant_millimes : r.deduit_millimes ?? 0);
/** Ce qui est vraiment sorti : en espèces, par virement, ou en avoir. */
export const sortiDe = (r: Rendu): number => r.montant_millimes - deduitDe(r);

/** Un échange, du sous-total au total. Le crédit gardé par la base est ce que l'ancienne pièce couvre : au-dessus des articles,
 *  c'est une livraison retenue sur l'écart ; en dessous de la remise, un écart offert. */
export function partsEchange(c: { sous_total_millimes: number; frais_livraison_millimes: number; remise_millimes: number }, credit: number | null | undefined) {
  if (credit === null || credit === undefined) return { livraison: c.frais_livraison_millimes, ancienne: c.remise_millimes, offert: 0 };
  const retenu = Math.max(0, credit - c.sous_total_millimes);
  const offert = Math.max(0, c.remise_millimes - credit);
  return { livraison: c.frais_livraison_millimes + retenu, ancienne: c.remise_millimes - offert + retenu, offert };
}
