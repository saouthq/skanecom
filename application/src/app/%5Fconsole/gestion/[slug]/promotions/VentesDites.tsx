import { formateMontant } from "@/lib/prix";
import { partLivree } from "@/lib/gestion/promotions";

/** Ce que veulent dire « commandé » et « livré », la même règle pour les prix barrés, les codes et les packs : en toutes lettres, une bulle au survol ne se lit pas au téléphone (alpha, Nadia N100). */
export const CeQuiSeCompte = () => (
  <p className="aide">Ces chiffres se comptent sans les commandes annulées, les colis refusés, ni ce que vos clients ont rendu. Un échange ne compte pas deux fois : la première vente reste, à son prix.</p>
);

/** « 8 pièces commandées · 462,000 TND · dont 4 livrées, 260,000 TND » : à poser dans une `ligne-points`. Le montant d'un pack ou d'une opération est celui des articles ; celui d'un code, de la commande. */
export function VentesDites({ quoi, commandees, montant, livrees, livre }: {
  /** « pièces commandées », « commandes avec un code » : accordé par qui appelle. */
  quoi: string; commandees: number; montant: number; livrees: number; livre: number;
}) {
  const part = partLivree(commandees, livrees);
  return (
    <>
      <span><b className="tabular-nums">{commandees}</b> {quoi}</span>
      <span><b className="tabular-nums">{formateMontant(montant)}</b> TND</span>
      <span>{part.texte}{part.montant ? <>, <b className="tabular-nums">{formateMontant(livre)}</b> TND</> : null}</span>
    </>
  );
}
