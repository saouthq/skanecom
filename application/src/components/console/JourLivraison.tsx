"use client";

import { useId, useState } from "react";
import { Icone } from "./Icone";
import { ditDepart, ditEcheance, ditEcheancePassee, ditMoisCorrige, ditMoisDeLivraison, ditMoisDuRefus, type JourDeLivraison } from "@/lib/gestion/livree-le";

/* ============================================================================
   « LIVRÉE LE » — le jour où le client l'a eue (…_livree_le.sql ; alpha,
   Mourad N088 : livrée le 30 janvier, cliquée le 1er février, la vente et sa
   TVA tombaient en février). Aujourd'hui est proposé : le plus souvent, un
   seul geste comme avant. Un mois déjà fini se dit avant de valider ; un
   départ noté plus tard que la livraison aussi, puisqu'il recule avec elle ;
   et l'échéance d'un compte pro, qui suit ce jour-là (clients N080).

   Le champ : livree_le. Sans script, il s'envoie tel quel ; la base tient les
   mêmes bornes.
   ========================================================================== */
export function LivreeLe({ jours, max, retrait = false, nombre = 1, formulaire, delai }: {
  /** Le jour de la commande, et ceux où son départ et sa confirmation sont notés ; rien pour un lot (la base laisse de côté un colis parti après). */
  jours?: JourDeLivraison | null;
  /** Aujourd'hui, à Tunis. */
  max: string;
  retrait?: boolean;
  nombre?: number;
  /** L'identifiant du formulaire, quand le champ est dehors (la barre de la liste). */
  formulaire?: string;
  /** Le client règle tant de jours après la livraison. */
  delai?: number | null;
}) {
  const id = useId();
  const min = jours?.min;
  const [jour, setJour] = useState(max);
  const phrase = [min ? ditDepart(jour, { ...jours!, max }, retrait, max) : null, min ? ditEcheancePassee(delai, jour, { min, max }, max) : null, ditMoisDeLivraison(jour, max, nombre, min)].filter(Boolean).join(" ");
  return (
    <div className="jl">
      <div className="champ jl-champ">
        <label htmlFor={`${id}-le`}>{retrait ? "Retirée le" : nombre > 1 || formulaire ? "Livrées le" : "Livrée le"}</label>
        <input id={`${id}-le`} type="date" name="livree_le" required min={min} max={max} value={jour} form={formulaire}
               onChange={(e) => setJour(e.currentTarget.value)} aria-describedby={phrase ? `${id}-mois` : undefined} />
      </div>
      {phrase ? <p id={`${id}-mois`} className="jl-mois" role="status"><Icone nom="calendrier" taille={14} /> {phrase}</p> : null}
    </div>
  );
}

const ARRETEE = { refusee: "Refusée le", abandonnee: "Abandonnée le", annulee: "Annulée le" };
/** Refusée, jamais retirée, ou annulée en route : le jour où c'est arrivé, pas celui du clic (alpha, Mourad N103). Le colis
 *  peut revenir plus tard. Le champ : refusee_le, ou annulee_le. */
export function ArreteeLe({ quoi, retrait = false, jours, max }: { quoi: keyof typeof ARRETEE; retrait?: boolean; jours?: JourDeLivraison | null; max: string }) {
  const id = useId();
  const min = jours?.min;
  const [jour, setJour] = useState(max);
  const phrase = [min ? ditDepart(jour, { ...jours!, max }, retrait, max) : null, retrait ? null : ditMoisDuRefus(jour, max, min, quoi === "annulee" ? "annulation" : "refus")].filter(Boolean).join(" ");
  return (
    <div className="jl">
      <div className="champ jl-champ">
        <label htmlFor={`${id}-le`}>{ARRETEE[quoi]}</label>
        <input id={`${id}-le`} type="date" name={quoi === "annulee" ? "annulee_le" : "refusee_le"} required min={min} max={max} value={jour}
               onChange={(e) => setJour(e.currentTarget.value)} aria-describedby={phrase ? `${id}-mois` : undefined} />
      </div>
      {phrase ? <p id={`${id}-mois`} className="jl-mois" role="status"><Icone nom="calendrier" taille={14} /> {phrase}</p> : null}
    </div>
  );
}

/** Notée le mauvais jour : il se corrige, tant que la facture qui le porte n'est pas faite. */
export function CorrigerLivreeLe({ action, statut, jour, aujourdhui, retrait, echeance }: {
  action: string; statut: string; jour: JourDeLivraison; aujourdhui: string; retrait: boolean;
  /** Ce que le client a encore à régler, et pour quand : l'échéance suit le jour corrigé. */
  echeance?: string | null;
}) {
  const id = useId();
  const avant = jour.le ?? jour.max;
  const [choisi, setChoisi] = useState(avant);
  const phrase = [ditDepart(choisi, jour, retrait, aujourdhui), ditEcheance(echeance, avant, choisi, jour, aujourdhui), ditMoisCorrige(avant, choisi, jour, aujourdhui)].filter(Boolean).join(" ");
  return (
    <details className="bo-pli" id="jour-livraison">
      <summary><Icone nom="calendrier" /> Corriger le jour {retrait ? "du retrait" : "de la livraison"} <Icone nom="bas" className="bo-pli-chevron" /></summary>
      {jour.possible ? (
        <form action={action} method="post" className="bo-formulaire">
          <input type="hidden" name="action" value="corriger-livraison" />
          <input type="hidden" name="statut" value={statut} />
          <div className="champ">
            <label htmlFor={`${id}-le`}>{retrait ? "Retirée le" : "Livrée le"}</label>
            <input id={`${id}-le`} type="date" name="livree_le" required min={jour.min} max={jour.max} value={choisi}
                   onChange={(e) => setChoisi(e.currentTarget.value)} aria-describedby={`${id}-aide`} />
          </div>
          <p id={`${id}-aide`} className="aide">Le mois de la vente, sa TVA{echeance ? ", l'échéance" : ""} et le délai de retour suivent ce jour-là. L&apos;historique garde l&apos;ancien.</p>
          {phrase ? <p className="jl-mois" role="status"><Icone nom="calendrier" taille={14} /> {phrase}</p> : null}
          <div className="bo-boutons"><button type="submit" className="btn btn-primaire">Corriger le jour</button></div>
        </form>
      ) : <p className="bo-action-aide">{jour.raison}</p>}
    </details>
  );
}
