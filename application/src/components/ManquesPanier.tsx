"use client";

import { useEffect, useState } from "react";
import { ramenePanier } from "@/lib/panier";
import type { LignePanier } from "@/lib/panier-contrat";
import { VIDES, manquesLus, type Manque, type ManquesLus, type ReponseManques } from "@/lib/panier-manques";
import { t } from "@/lib/i18n";

/** Les lignes du panier qui dépassent ce qui reste, redemandées quand il change — et seulement
 *  quand quelqu'un le regarde (`actif` : le tiroir ouvert, ou la confirmation d'un ajout). */
export function useManques(lignes: LignePanier[], actif: boolean): ManquesLus {
  const [lus, setLus] = useState<ManquesLus>(VIDES);
  const cle = actif ? lignes.map((l) => `${l.varianteId}:${l.quantite}`).join(",") : "";
  useEffect(() => {
    if (!cle) return;
    const arret = new AbortController();
    const demandees = cle.split(",").map((l) => ({ varianteId: l.split(":")[0], quantite: Number(l.split(":")[1]) }));
    // Un petit temps : « + + + » ne demande qu'une fois.
    const minuterie = window.setTimeout(() => {
      fetch("/stock", {
        method: "POST", signal: arret.signal, headers: { "content-type": "application/json" },
        body: JSON.stringify({ lignes: demandees.map((l) => ({ variante_id: l.varianteId, quantite: l.quantite })) }),
      })
        .then((r) => r.json() as Promise<ReponseManques>)
        // Muet (hors ligne, base lente) : le panier ne dit rien, la commande vérifiera.
        .then((rep) => { if (rep.ok) setLus(manquesLus(demandees, rep.manques)); })
        .catch(() => {});
    }, 250);
    return () => {
      window.clearTimeout(minuterie);
      arret.abort();
    };
  }, [cle]);
  return lus;
}

/** « Il n'en reste que 8. Ramener à 8 » : sous la ligne qui dépasse, un geste la corrige. */
export function LigneManque({ ligne, manque, onRetirer, onRamene }: {
  ligne: LignePanier;
  manque: Manque;
  /** Plus en vente : la retirer. Absent : le message seul. */
  onRetirer?: () => void;
  /** Ramenée : la confirmation d'un ajout redit son prix. */
  onRamene?: (quantite: number) => void;
}) {
  const reste = manque.reste;
  return (
    <p className="panier-manque" role="status">
      <span>{reste === null ? t.panier.pasAutant : reste === 0 ? t.commande.indisponible : t.commande.reste(reste)}</span>
      {reste ? (
        <button type="button" className="btn-lien" aria-label={t.panier.ramenerDe(ligne.libelle, reste)} onClick={() => { ramenePanier(ligne.varianteId, reste); onRamene?.(reste); }}>
          {t.commande.ramener(reste)}
        </button>
      ) : reste === 0 && onRetirer ? (
        <button type="button" className="btn-lien" aria-label={t.panier.retirer(ligne.libelle)} onClick={onRetirer}>{t.commande.retirer}</button>
      ) : null}
    </p>
  );
}
