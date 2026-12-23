"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ECHEANCES, MOYENS, choixDe, type Reglement } from "@/lib/reglement";

/* ============================================================================
   LE RÈGLEMENT CONVENU (réglage paiement.echeance) — un moyen, une échéance :
   deux listes, et une date quand on la choisit. Le même bloc sur la saisie
   d'une commande, le devis, la fiche d'une commande et le compte professionnel
   (sans date : des conditions valent pour toutes ses commandes).

   Les champs : reglement_moyen, reglement_delai, reglement_date
   (lib/reglement.ts, lisReglement).
   ========================================================================== */
export function ChoixReglement({ initial, avecDate = true, aujourdhui, onChange }: {
  initial: Reglement | null;
  avecDate?: boolean;
  /** AAAA-MM-JJ, à l'heure de Tunis : la date la plus tôt. */
  aujourdhui?: string;
  onChange?: (r: { moyen: string; delai: string; date: string }) => void;
}) {
  const id = useId();
  const [r, setR] = useState(choixDe(initial));
  // Un envoi en place remet le formulaire à zéro (Retours.tsx) : les listes reviennent au règlement
  // enregistré, et se reposent (le navigateur, lui, les avait remises à leur premier choix).
  const [pose, setPose] = useState(0);
  const cadre = useRef<HTMLDivElement>(null);
  const garde = useRef(initial);
  useEffect(() => { garde.current = initial; });
  useEffect(() => {
    const f = cadre.current?.closest("form");
    const remet = () => { setR(choixDe(garde.current)); setPose((n) => n + 1); };
    f?.addEventListener("reset", remet);
    return () => f?.removeEventListener("reset", remet);
  }, []);
  const change = (n: Partial<typeof r>) => {
    const suivant = { ...r, ...n };
    setR(suivant);
    onChange?.(suivant);
  };
  return (
    <div className="rg-choix" ref={cadre} key={pose}>
      <div className="champ">
        <label htmlFor={`${id}-moyen`}>Moyen</label>
        <select id={`${id}-moyen`} name="reglement_moyen" value={r.moyen} onChange={(e) => change({ moyen: e.target.value as typeof r.moyen })}>
          {MOYENS.map((m) => <option key={m.cle} value={m.cle}>{m.libelle}</option>)}
        </select>
      </div>
      <div className="champ">
        <label htmlFor={`${id}-delai`}>Échéance</label>
        <select id={`${id}-delai`} name="reglement_delai" value={r.delai} onChange={(e) => change({ delai: e.target.value })}>
          {ECHEANCES.filter((x) => avecDate || x.cle !== "date").map((x) => <option key={x.cle} value={x.cle}>{x.libelle}</option>)}
        </select>
      </div>
      {avecDate && r.delai === "date" ? (
        <div className="champ">
          <label htmlFor={`${id}-date`}>Due le</label>
          <input id={`${id}-date`} name="reglement_date" type="date" required min={aujourdhui} value={r.date} onChange={(e) => change({ date: e.target.value })} />
        </div>
      ) : null}
      <p className="aide rg-choix-aide">
        {r.moyen === "especes" && r.delai === "0" ? "Le livreur encaisse à la remise, comme d'habitude." : "Le livreur n'encaisse rien ; la commande se suit dans Encaissements."}
        {r.moyen === "cheque" && r.delai !== "0" ? " Il vous donnera son chèque ce jour-là : daté d'avance, un chèque est interdit depuis février 2025. Pour un papier signé tout de suite, choisissez la traite." : null}
      </p>
    </div>
  );
}
