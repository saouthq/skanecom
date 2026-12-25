import Link from "next/link";
import { Confirmation } from "@/components/console/Confirmation";
import { etatVersement, nomTransporteur, type Versement } from "@/lib/gestion/encaissements";
import { formateMontant, formatePrix } from "@/lib/prix";
import { dateFr } from "@/lib/dates";
import { moisFini } from "@/lib/gestion/livree-le";
import { duMois } from "@/lib/gestion/tva-mois";

/* ============================================================================
   UN VERSEMENT REÇU, au journal des encaissements — ce qu'il couvre, ce que
   le livreur en a gardé, et s'il manque de l'argent : « je te les donne
   lundi » (bêta, Slim S025). Le complément s'ajoute ici, à sa date, sans
   annuler le versement ; ou bien on cesse de l'attendre, et l'écart reste.
   ========================================================================== */

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

export function VersementRecu({ v, slug, action, saisit, aujourdhui, nomDe }: {
  v: Versement; slug: string; action: string; saisit: boolean;
  /** AAAA-MM-JJ, à l'heure de Tunis. */
  aujourdhui: string;
  nomDe: (qui: string) => string | null | undefined;
}) {
  const etat = etatVersement(v, formatePrix);
  const manque = v.manque_millimes ?? 0;
  const nom = nomTransporteur(v.transporteur);
  const nonDits = (v.frais_colis_millimes ?? null) === null && !v.autres_frais_millimes;
  // Ses frais dits plus tard entrent au mois du versement. Jamais notés, tout ce qu'il a retenu y comptait déjà : n'en dire
  // qu'une partie en sort le reste, qui devient ce qu'il vous doit.
  const fini = moisFini(v.recu_le, aujourdhui);
  return (
    <li className="ec-versement" data-annule={v.annule_le ? "" : undefined}>
      <div className="ec-versement-tete">
        <span className="ec-versement-quoi">
          <b>{nom}</b>
          <span className="discret">
            {JOUR.format(new Date(v.recu_le))}{v.reference ? ` · ${v.reference}` : ""}{v.auteur ? ` · ${nomDe(v.auteur)}` : ""}
          </span>
        </span>
        <span className="ec-versement-montant tabular-nums">{formateMontant(v.recu_millimes)} <span className="discret">TND</span></span>
        <span className={`ui-etat ${etat.ton ? `ui-etat-${etat.ton}` : ""}`}>{etat.texte}</span>
      </div>
      {v.complements?.length ? (
        <ul className="ec-complements" role="list" aria-label="Arrivé après coup">
          {v.complements.map((c, i) => (
            <li key={i}>dont <b className="tabular-nums">{formatePrix(c.montant)}</b> le {JOUR.format(new Date(c.le))}{c.auteur ? `, noté par ${nomDe(c.auteur)}` : ""}</li>
          ))}
        </ul>
      ) : null}
      {manque && saisit ? (
        <div className="ec-complement">
          <form method="post" action={action}>
            <input type="hidden" name="geste" value="completer" />
            <input type="hidden" name="versement" value={v.id} />
            <div className="champ">
              <label htmlFor={`complement-${v.id}`}>Il a rendu <span className="facultatif">TND</span></label>
              <input id={`complement-${v.id}`} className="tabular-nums" name="montant" inputMode="decimal" autoComplete="off" required defaultValue={formateMontant(manque)} />
            </div>
            <div className="champ">
              <label htmlFor={`complement-le-${v.id}`}>Le</label>
              <input id={`complement-le-${v.id}`} type="date" name="recu_le" min={v.recu_le} max={aujourdhui} defaultValue={aujourdhui} required />
            </div>
            <button type="submit" className="btn btn-second">Ajouter au versement</button>
          </form>
          <Confirmation
            id={`solder-versement-${v.id}`}
            declencheur="Ne plus l'attendre"
            titre="Ne plus attendre cet argent ?"
            texte={<>Les <b>{formatePrix(manque)}</b> qui manquent au versement de <b>{nom}</b> ne vous seront plus rappelés. L&apos;écart reste écrit au journal, et sort du bilan du mois.</>}
            action={action}
            champs={{ geste: "solder", versement: v.id }}
            bouton="Oui, ne plus l'attendre"
          />
        </div>
      ) : null}
      {/* L'écart n'était que des frais (le retour d'un colis refusé…) : le dire, même longtemps après (alpha, Mourad N096). */}
      {saisit && !v.annule_le && v.ecart_millimes < 0 ? (
        <details className="ec-versement-colis ec-en-frais">
          <summary>C&apos;étaient des frais ?</summary>
          <form method="post" action={action} className="ec-complement">
            <input type="hidden" name="geste" value="ecart-en-frais" />
            <input type="hidden" name="versement" value={v.id} />
            <div className="champ">
              <label htmlFor={`frais-${v.id}`}>Ses frais <span className="facultatif">TND</span></label>
              <input id={`frais-${v.id}`} className="tabular-nums" name="montant" inputMode="decimal" autoComplete="off" required defaultValue={formateMontant(-v.ecart_millimes)} />
            </div>
            <div className="champ ec-raison">
              <label htmlFor={`raison-${v.id}`}>Pour quoi</label>
              <input id={`raison-${v.id}`} name="raison" maxLength={120} required placeholder={nonDits ? "ses frais par colis" : "retour d'un colis refusé"} />
            </div>
            <button type="submit" className="btn btn-second">Compter en frais</button>
            {nonDits ? <p className="aide">Moins que ça ? Le reste devient « Il manque »{fini ? <>, et sort de « Ce que les livreurs ont gardé » {duMois(fini)}</> : null}.</p>
              : fini ? <p className="aide">Ils comptent au mois du versement, {fini} : « Ce que les livreurs ont gardé » y change.</p> : null}
          </form>
        </details>
      ) : null}
      <details className="ec-versement-colis">
        <summary>
          {v.numeros.length} colis · attendu {formateMontant(v.attendu_millimes)} TND
          {v.frais_millimes ? ` · ses frais ${formateMontant(v.frais_millimes)}` : ""}{v.autres_frais_millimes ? ` (dont ${formateMontant(v.autres_frais_millimes)} : ${v.autres_frais_raison})` : ""}
          {v.part ? ` · dont ${v.part.nombre} de ce lieu (${formateMontant(v.part.attendu)} TND)` : ""}
        </summary>
        <p className="ec-numeros">
          {v.numeros.map((n) => (
            <Link key={n} href={`/gestion/${slug}/commandes/${encodeURIComponent(n)}`}>{n}</Link>
          ))}
        </p>
        {saisit && !v.annule_le ? (
          <div className="ec-annuler">
            <span className="discret">Une erreur de saisie ? Ses colis redeviendront à recevoir ; il reste au journal.</span>
            <Confirmation
              id={`annuler-versement-${v.id}`}
              declencheur="Annuler ce versement"
              titre="Annuler ce versement ?"
              texte={<>Le versement de <b>{nom}</b> est annulé : ses colis redeviennent « à recevoir », et il reste au journal, barré. Vous pourrez le ressaisir.</>}
              action={action}
              champs={{ geste: "annuler", versement: v.id }}
              bouton="Oui, annuler le versement"
            />
          </div>
        ) : null}
        {v.annule_le ? <p className="discret">Annulé{v.annule_par ? ` par ${nomDe(v.annule_par)}` : ""}.</p> : null}
      </details>
    </li>
  );
}
