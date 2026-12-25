"use client";

import { useEffect, useState } from "react";
import { metPanierAuJour, ramenePanier } from "@/lib/panier";
import type { LignePanier } from "@/lib/panier-contrat";
import { VIDES, manquesLus, type Manque, type ManquesLus, type ReponseManques } from "@/lib/panier-manques";
import { formatePrix } from "@/lib/prix";
import { t } from "@/lib/i18n";

/* Le panneau et la page /panier regardent le même panier au même moment : une seule question pour les deux (le vrai
   stock ne se dit qu'un nombre de fois par visiteur). */
let derniere: { cle: string; le: number; reponse: Promise<ReponseManques> } | null = null;
function demande(cle: string, lignes: { varianteId: string; quantite: number }[]): Promise<ReponseManques> {
  if (derniere?.cle === cle && Date.now() - derniere.le < 3000) return derniere.reponse;
  const reponse = fetch("/stock", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ lignes: lignes.map((l) => ({ variante_id: l.varianteId, quantite: l.quantite })) }),
  })
    .then((r) => r.json() as Promise<ReponseManques>)
    // Muet (hors ligne, base lente) : le panier ne dit rien, la commande vérifiera.
    .catch((): ReponseManques => ({ ok: false }));
  derniere = { cle, le: Date.now(), reponse };
  return reponse;
}

/** Les lignes du panier qui dépassent ce qui reste, redemandées quand il change — et seulement
 *  quand quelqu'un le regarde (`actif` : le tiroir ouvert, la page du panier, la commande). Au
 *  passage, chaque ligne prend son prix du jour (lib/panier.ts : metPanierAuJour). */
export function useManques(lignes: LignePanier[], actif: boolean): ManquesLus {
  const [lus, setLus] = useState<ManquesLus>(VIDES);
  const cle = actif ? lignes.map((l) => `${l.varianteId}:${l.quantite}`).join(",") : "";
  useEffect(() => {
    if (!cle) return;
    let parti = false;
    const demandees = cle.split(",").map((l) => ({ varianteId: l.split(":")[0], quantite: Number(l.split(":")[1]) }));
    // Un petit temps : « + + + » ne demande qu'une fois.
    const minuterie = window.setTimeout(() => {
      void demande(cle, demandees).then((rep) => {
        if (parti || !rep.ok) return;
        setLus(manquesLus(demandees, rep.manques));
        metPanierAuJour(rep.prix ?? []);
      });
    }, 250);
    return () => {
      parti = true;
      window.clearTimeout(minuterie);
    };
  }, [cle]);
  return lus;
}

/** Ce qu'une ligne a de différent de ce qu'il a connu : son prix (« était à 116, il est à 145,500 »), sa quantité
 *  (« vous en aviez pris 40 »). Deux nombres, rien sur la cause. `manque` : il en est parti d'autres depuis, et la
 *  ligne le dit déjà (« il n'en reste que 6 ») ; elle ne dit pas deux restes différents. */
export function LigneChangee({ ligne, manque = false }: { ligne: LignePanier; manque?: boolean }) {
  return (
    <>
      {ligne.prixAvant ? <span className="panier-change">{t.panier.prixChange(formatePrix(ligne.prixAvant), formatePrix(ligne.prixMillimesAjout))}</span> : null}
      {ligne.dejaPris && !manque ? <span className="panier-change">{t.panier.moinsQuAvant(ligne.dejaPris, ligne.quantite)}</span> : null}
    </>
  );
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
