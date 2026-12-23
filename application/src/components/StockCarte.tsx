"use client";

import { EtatStock } from "./EtatStock";
import { avecStockFrais, etatCarte, type Variante } from "@/lib/catalogue";
import { useStockFrais } from "@/lib/stock-frais";
import { t } from "@/lib/i18n";

/* ============================================================================
   LE STOCK DIT PAR UNE CARTE — au stock de maintenant (lib/stock-frais.ts) :
   la page se garde cinq minutes, la dernière pièce peut s'être vendue entre-
   temps. Le nombre (« Plus que 2 ») ne se dit que d'une pièce sans rien à
   choisir : à plusieurs tailles, il ne voudrait rien dire (lib/catalogue.ts,
   etatCarte).
   ========================================================================== */

type Props = { produitId: string; variantes: Variante[] };

function useEtatCarte({ produitId, variantes }: Props) {
  const frais = useStockFrais([produitId])[produitId];
  return etatCarte(avecStockFrais({ variantes }, frais));
}

/** La pastille posée sur la photo (gabarit éditorial) : l'état s'il mérite un mot, sinon la remise. */
export function MarqueurCarte({ reduction, ...carte }: Props & { reduction: number | null }) {
  const { etat, restant } = useEtatCarte(carte);
  const texte = etat === "precommande" ? t.precommande.etat
    : etat === "rupture" ? t.stock.epuise
    : etat === "faible" ? t.stock.faible(restant)
    : reduction ? `−${reduction} %` : null;
  return texte ? <span className="ed-marqueur" data-etat={etat}>{texte}</span> : null;
}

/** L'état écrit sous la carte (gabarit technique). */
export function EtatCarte(carte: Props) {
  const { etat, restant } = useEtatCarte(carte);
  return etat === "precommande" ? <span className="etat etat-precommande">{t.precommande.etat}</span> : <EtatStock etat={etat} restant={restant} />;
}
