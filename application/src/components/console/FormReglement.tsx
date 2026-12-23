"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { formateMontant } from "@/lib/prix";
import { millimes } from "@/lib/console/import";
import { MOYENS, parMoyen } from "@/lib/reglement";
import { CLASSES_ECHEANCE, etatEcheance, type CommandeDue } from "@/lib/gestion/reglements";

/* ============================================================================
   NOTER LE RÈGLEMENT REÇU D'UN CLIENT PROFESSIONNEL — son chèque, son
   virement, ses espèces : les commandes qu'il paie, combien, quand, son numéro.
   Un chèque en règle souvent plusieurs ; il peut aussi n'en régler qu'une part :
   la plus ancienne échéance d'abord (…_paiement_a_echeance.sql).

   Rien n'est coché d'avance ; cochées, le montant est proposé et se corrige.
   Un formulaire HTML (la base recalcule tout) ; la clé tirée par la page : un
   double envoi ne compte pas deux fois. Envoyé en place, il revient à zéro.
   ========================================================================== */
export function FormReglement({ action, commandes, base, jour, cle, toutes = false }: {
  action: string;
  commandes: CommandeDue[];
  /** /gestion/<slug>/commandes */
  base: string;
  /** Aujourd'hui à Tunis (AAAA-MM-JJ). */
  jour: string;
  cle: string;
  /** Sur la fiche d'une commande : elle seule, déjà cochée. */
  toutes?: boolean;
}) {
  const id = useId();
  const depart = () => new Set(toutes ? commandes.map((c) => c.numero) : []);
  const [coches, setCoches] = useState<Set<string>>(depart);
  const [montant, setMontant] = useState<string | null>(null);
  const [moyen, setMoyen] = useState<string>(commandes[0]?.moyen ?? "cheque");
  const du = commandes.filter((c) => coches.has(c.numero)).reduce((s, c) => s + c.reste_millimes, 0);
  const texte = montant ?? (du ? formateMontant(du) : "");
  const m = texte.trim() ? millimes(texte) : null;
  const lisible = m !== null && !Number.isNaN(m) && m > 0;
  const reste = lisible ? du - m : null;
  const n = coches.size;
  const pose = (x: string) => { setMontant(null); setCoches((avant) => { const apres = new Set(avant); if (!apres.delete(x)) apres.add(x); return apres; }); };

  return (
    <form method="post" action={action} className="ec-form rg-form" data-actif={n > 0 ? "" : undefined}
          onReset={() => { setCoches(depart()); setMontant(null); setMoyen(commandes[0]?.moyen ?? "cheque"); }}>
      <input type="hidden" name="geste" value="regler" />
      <input type="hidden" name="cle" value={cle} />
      {toutes ? commandes.map((c) => <input key={c.numero} type="hidden" name="numeros" value={c.numero} />) : (
        <ul className="ec-colis">
          {commandes.map((c) => {
            const e = etatEcheance(c, jour);
            return (
              <li key={c.numero}>
                <label className="ec-colis-ligne" data-coche={coches.has(c.numero) ? "" : undefined}>
                  <input type="checkbox" name="numeros" value={c.numero} checked={coches.has(c.numero)} onChange={() => pose(c.numero)} />
                  <span className="ec-colis-qui">
                    <Link className="tabular-nums" href={`${base}/${encodeURIComponent(c.numero)}`}>{c.numero}</Link>
                    <span>{parMoyen(c.moyen)}{c.regle_millimes ? ` · ${formateMontant(c.regle_millimes)} déjà reçus` : ""}</span>
                  </span>
                  <span className="ec-colis-quand"><span className={CLASSES_ECHEANCE[e.ton]}>{e.texte}</span></span>
                  <span className="ec-colis-montant tabular-nums">{formateMontant(c.reste_millimes)} <span className="discret">TND</span></span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div className="ec-bas">
        <div className="ec-saisie rg-saisie">
          <div className="champ">
            <label htmlFor={`${id}-moyen`}>Reçu</label>
            <select id={`${id}-moyen`} name="moyen" value={moyen} onChange={(e) => setMoyen(e.target.value)}>
              {MOYENS.map((x) => <option key={x.cle} value={x.cle}>{x.par.replace(/^./, (l) => l.toUpperCase())}</option>)}
            </select>
          </div>
          <div className="champ">
            <label htmlFor={`${id}-montant`}>Montant <span className="facultatif">TND</span></label>
            <input id={`${id}-montant`} className="tabular-nums" name="montant" inputMode="decimal" autoComplete="off" required value={texte}
                   placeholder="cochez d'abord" onChange={(e) => setMontant(e.target.value)} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-le`}>Reçu le</label>
            <input id={`${id}-le`} type="date" name="recu_le" defaultValue={jour} max={jour} required />
          </div>
          <div className="champ ec-reference">
            <label htmlFor={`${id}-ref`}>{moyen === "cheque" ? "N° du chèque" : moyen === "virement" ? "Référence du virement" : "Référence"} <span className="facultatif">(facultatif)</span></label>
            <input id={`${id}-ref`} name="reference" maxLength={80} autoComplete="off" placeholder={moyen === "cheque" ? "0012345, BIAT" : ""} />
          </div>
        </div>
        <div className="ec-pied">
          <p className="ec-bilan" aria-live="polite">
            <span>{toutes ? "Reste dû" : `${n} commande${n > 1 ? "s" : ""}`} <b className="tabular-nums">{formateMontant(du)}</b></span>
            <span className="ec-ecart" data-sens={n === 0 || reste === null ? "attente" : reste === 0 ? "nul" : reste > 0 ? "plus" : "moins"}>
              {n === 0 ? "Cochez ce que ce règlement paie" : reste === null ? "Tapez le montant reçu" : reste === 0 ? "Tout sera réglé" : reste > 0 ? `Il restera ${formateMontant(reste)} TND` : `${formateMontant(-reste)} TND de trop`}
            </span>
          </p>
          <button type="submit" className="btn btn-primaire" disabled={n === 0 || !lisible || (reste ?? 0) < 0}>Noter le règlement</button>
        </div>
      </div>
    </form>
  );
}
