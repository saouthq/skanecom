/** Le taux de refus d'une boutique (console_tableau) : les colis refusés parmi ceux arrivés au bout, livrés ou
 *  refusés. Une vente au comptoir ne se refuse pas : elle ne compte pas (alpha, console N103). */
export type ColisFinis = { refusees: number; livrees: number; livres_colis?: number };

export const colisFinis = (x: ColisFinis): number => x.refusees + (x.livres_colis ?? x.livrees);

export function tauxRefus(x: ColisFinis): number | null {
  const n = colisFinis(x);
  return n ? x.refusees / n : null;
}
