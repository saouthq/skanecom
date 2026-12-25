"use client";

import { useState } from "react";
import { Icone } from "@/components/console/Icone";
import { ArreteeLe } from "@/components/console/JourLivraison";
import { enTete } from "@/lib/gestion/libelles";
import { typographie } from "@/lib/typographie";
import type { JourDeLivraison } from "@/lib/gestion/livree-le";
import { causesPour, ceQuIlLira, DEVENIRS, type Cause, type Colis, type Lectures } from "@/lib/gestion/annuler-partie";

/* ============================================================================
   ANNULER UNE COMMANDE DÉJÀ PARTIE (alpha, Nadia N108) — à côté de « Refusée à
   la livraison », qui n'est pas la même chose : pourquoi, où est le colis, et
   ce que le client lira. Formulaire ordinaire vers …/action.
   ========================================================================== */

export function AnnulerPartie({ action, statut, retrait, prenom, lues, aRendre, facture, transporteur, jours, aujourdhui }: {
  action: string; statut: string; retrait: boolean; prenom: string;
  /** Ce qu'il lira, selon la raison et le colis (annuler-partie-lu.ts) ; l'argent à lui rendre, dit à l'équipe. */
  lues: Lectures; aRendre: string | null;
  /** Sa facture, déjà faite : elle demandera un avoir. */
  facture: string | null;
  /** Son colis est créé chez ce transporteur. */
  transporteur: string | null;
  /** Le jour où c'est arrivé, et ses bornes : comme « Refusée le ». */
  jours?: JourDeLivraison | null; aujourdhui: string;
}) {
  const [cause, setCause] = useState<Cause | "">("");
  const [colis, setColis] = useState<Colis | "">("");
  const [motif, setMotif] = useState("");
  const lira = ceQuIlLira(lues, cause, colis, motif);
  return (
    <details className="bo-pli" id="annuler-partie">
      <summary><Icone nom="croix" /> Annuler la commande <Icone nom="bas" className="bo-pli-chevron" /></summary>
      <form action={action} method="post" className="bo-formulaire">
        <input type="hidden" name="action" value="annuler-partie" />
        <input type="hidden" name="statut" value={statut} />
        <p className="aide">Ce n&apos;est pas un refus : ni vos chiffres de refus, ni la fiche de {prenom} ne le comptent.</p>
        <fieldset className="choix bo-origines">
          <legend>Pourquoi ?</legend>
          {causesPour(retrait).map((c) => (
            <label key={c.cle} className="choix-carte">
              <input type="radio" name="cause" value={c.cle} required checked={cause === c.cle} onChange={() => setCause(c.cle)} /> <span><b>{c.titre}</b></span>
            </label>
          ))}
        </fieldset>
        {cause === "autre" ? (
          <div className="champ">
            <label htmlFor="motif-partie">Le motif, que le client lira</label>
            <input id="motif-partie" name="motif" required minLength={3} maxLength={500} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Adresse introuvable, zone non desservie…" />
          </div>
        ) : null}
        {retrait ? <p className="aide">Les pièces sont au magasin : elles reviennent en vente aussitôt.</p> : (
          <fieldset className="choix bo-origines">
            <legend>Où est le colis ?</legend>
            {DEVENIRS.map((d) => (
              <label key={d.cle} className="choix-carte">
                <input type="radio" name="colis" value={d.cle} required checked={colis === d.cle} onChange={() => setColis(d.cle)} /> <span><b>{d.titre}</b><span className="aide">{typographie(d.detail)}</span></span>
              </label>
            ))}
          </fieldset>
        )}
        <ArreteeLe quoi="annulee" retrait={retrait} jours={jours} max={aujourdhui} />
        {lira ? <p className="bo-lira" aria-live="polite"><b>{enTete(prenom)} lira</b> « {lira} »</p> : null}
        {aRendre ? <p className="aide">{aRendre}</p> : null}
        {facture ? <p className="aide">Sa facture {facture} est faite : après l&apos;annulation, la fiche vous propose l&apos;avoir.</p> : null}
        {transporteur ? <p className="aide">Le colis est déclaré chez {transporteur} : annulez-le aussi là-bas.</p> : null}
        <div className="bo-boutons">
          <button type="submit" className="btn btn-danger bo-danger">Annuler la commande</button>
        </div>
      </form>
    </details>
  );
}
