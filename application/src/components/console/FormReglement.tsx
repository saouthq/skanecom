"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { formateMontant } from "@/lib/prix";
import { millimes } from "@/lib/console/import";
import { MOYENS, parMoyen } from "@/lib/reglement";
import { pasUnMontant } from "@/lib/gestion/encaissements";
import { CLASSES_ECHEANCE, ditDeTrop, ditFerme, etatEcheance, type CommandeDue, type JoursSansLivraison } from "@/lib/gestion/reglements";

/* ============================================================================
   NOTER LE RÈGLEMENT REÇU D'UN CLIENT PROFESSIONNEL — son chèque, son
   virement, sa traite, ses espèces : les commandes qu'il paie, combien, quand, son numéro.
   Un chèque en règle souvent plusieurs ; il peut aussi n'en régler qu'une part :
   la plus ancienne échéance d'abord (…_paiement_a_echeance.sql).

   Rien n'est coché d'avance ; cochées, le montant est proposé et se corrige.
   Un formulaire HTML (la base recalcule tout) ; la clé tirée par la page : un
   double envoi ne compte pas deux fois. Envoyé en place, il revient à zéro.
   ========================================================================== */
export function FormReglement({ action, commandes, base, jour, fermes, cle, toutes = false }: {
  action: string;
  commandes: CommandeDue[];
  /** /gestion/<slug>/commandes */
  base: string;
  /** Aujourd'hui à Tunis (AAAA-MM-JJ). */
  jour: string;
  /** Une échéance qui tombe un jour sans livraison le dit. */
  fermes?: JoursSansLivraison;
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
  const timbres = commandes.filter((c) => coches.has(c.numero)).reduce((s, c) => s + (c.timbre_en_plus_millimes ?? 0), 0);
  const texte = montant ?? (du ? formateMontant(du) : "");
  const m = texte.trim() ? millimes(texte) : null;
  const lisible = m !== null && !Number.isNaN(m) && m > 0;
  const reste = lisible ? du - m : null;
  const n = coches.size;
  const refus = pasUnMontant(texte, "Le montant reçu ne peut pas être négatif.", "ce que vous avez reçu comme 895,500");
  // Une traite est signée pour l'échéance de ce qu'elle paie ; sinon, dans un mois.
  const echeance = commandes.filter((c) => coches.has(c.numero)).map((c) => c.echeance_le ?? "").sort().at(-1) || "";
  const traiteLe = echeance > jour ? echeance : new Date(Date.parse(`${jour}T12:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
  const pose = (x: string) => { setMontant(null); setCoches((avant) => { const apres = new Set(avant); if (!apres.delete(x)) apres.add(x); return apres; }); };

  return (
    <form method="post" action={action} className="ec-form rg-form" data-actif={n > 0 ? "" : undefined}
          onReset={() => { setCoches(depart()); setMontant(null); setMoyen(commandes[0]?.moyen ?? "cheque"); }}>
      <input type="hidden" name="geste" value="regler" />
      <input type="hidden" name="cle" value={cle} />
      {toutes ? commandes.map((c) => <input key={c.numero} type="hidden" name="numeros" value={c.numero} />) : (
        <ul className="ec-colis">
          {commandes.map((c) => {
            const e = etatEcheance(c, jour, fermes);
            return (
              <li key={c.numero}>
                <label className="ec-colis-ligne" data-coche={coches.has(c.numero) ? "" : undefined}>
                  <input type="checkbox" name="numeros" value={c.numero} checked={coches.has(c.numero)} onChange={() => pose(c.numero)} />
                  <span className="ec-colis-qui">
                    <Link className="tabular-nums" href={`${base}/${encodeURIComponent(c.numero)}`}>{c.numero}</Link>
                    <span>{parMoyen(c.moyen)}{c.regle_millimes ? ` · ${formateMontant(c.regle_millimes)} déjà reçus` : ""}</span>
                    {e.ferme !== undefined ? <span className="ec-colis-entier">{ditFerme(e.ferme).replace(/^./, (l) => l.toUpperCase())}</span> : null}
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
                   placeholder="cochez d'abord" aria-invalid={refus ? true : undefined} onChange={(e) => setMontant(e.target.value)} />
          </div>
          <div className="champ">
            <label htmlFor={`${id}-le`}>Reçu le</label>
            <input id={`${id}-le`} type="date" name="recu_le" defaultValue={jour} max={jour} required />
          </div>
          {moyen === "traite" ? (
            <div className="champ">
              <label htmlFor={`${id}-traite`}>Échéance de la traite</label>
              <input key={traiteLe} id={`${id}-traite`} type="date" name="a_encaisser_le" defaultValue={traiteLe} min={jour} required />
            </div>
          ) : null}
          <div className="champ ec-reference">
            <label htmlFor={`${id}-ref`}>{moyen === "cheque" ? "N° du chèque" : moyen === "virement" ? "Référence du virement" : moyen === "traite" ? "N° de la traite" : "Référence"} <span className="facultatif">(facultatif)</span></label>
            <input id={`${id}-ref`} name="reference" maxLength={80} autoComplete="off" placeholder={moyen === "cheque" ? "0012345, BIAT" : ""} />
          </div>
        </div>
        {moyen === "cheque" || moyen === "traite" ? (
          <p className="aide rg-banque">{moyen === "cheque" ? "Un chèque se dépose dès qu'il est reçu : daté d'avance, il est interdit depuis février 2025. Pour être payé plus tard, demandez une traite."
            : "Elle compte comme réglée, et attend dans « À porter à la banque » jusqu'à son échéance. Si elle revient impayée, annulez-la : la commande redevient due."}</p>
        ) : null}
        <div className="ec-pied">
          <p className="ec-bilan" aria-live="polite">
            <span>{toutes ? "Reste dû" : `${n} commande${n > 1 ? "s" : ""}`} <b className="tabular-nums">{formateMontant(du)}</b></span>
            {refus ? <span className="ec-refus">{refus}</span> : <span className="ec-ecart" data-sens={n === 0 || reste === null ? "attente" : reste === 0 ? "nul" : reste > 0 ? "plus" : "moins"}>
              {n === 0 ? "Cochez ce que ce règlement paie" : reste === null ? "Tapez le montant reçu" : reste === 0 ? "Tout sera réglé" : reste > 0 ? `Il restera ${formateMontant(reste)} TND` : ditDeTrop(-reste, du, timbres)}
            </span>}
          </p>
          <button type="submit" className="btn btn-primaire" disabled={n === 0 || !lisible || (reste ?? 0) < 0}>Noter le règlement</button>
        </div>
      </div>
    </form>
  );
}
