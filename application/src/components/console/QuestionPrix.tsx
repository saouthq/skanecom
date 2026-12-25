import { OuvreQuestion } from "./OuvreQuestion";
import { ditPrixSurprenant, type PrixTape } from "@/lib/gestion/achats";
import { enNombre } from "@/lib/gestion/mots";

/* ============================================================================
   LE BOUTON QUI ENREGISTRE DES PRIX D'ACHAT, et la question avant, quand l'un
   d'eux surprend : 175 tapé au lieu de 17,5 à la réception (alpha, Mourad
   N100). La même qu'à l'inventaire : on relit, ou on confirme. Le popover vit
   dans le formulaire ; « Oui, enregistrer » l'envoie. Sans rien de surprenant,
   un bouton d'envoi ordinaire.
   ========================================================================== */

/** Au-delà, la boîte ne se lit plus d'un regard. */
const MONTRES = 5;

export function QuestionPrix({ id, surprenants, ht, disabled, envoi = false, children }: {
  /** Unique dans la page : il relie le bouton à sa boîte. */
  id: string;
  surprenants: PrixTape[];
  /** « HT », ou rien pour une boutique sans TVA. */
  ht: string;
  disabled: boolean;
  envoi?: boolean;
  /** Ce que dit le bouton. */
  children: React.ReactNode;
}) {
  const n = surprenants.length;
  if (n === 0 || disabled) return <button type="submit" className="btn btn-primaire" disabled={disabled} aria-busy={envoi || undefined}>{children}</button>;
  return (
    <>
      <OuvreQuestion id={`${id}-sur`}>{children}</OuvreQuestion>
      <div id={`${id}-sur`} popover="auto" className="confirmation" role="dialog" aria-labelledby={`${id}-sur-titre`}>
        <p id={`${id}-sur-titre`} className="confirmation-titre">{n > 1 ? "Ces prix d'achat sont très différents" : "Ce prix d'achat est très différent"}</p>
        <ul className="inv-enormes">
          {surprenants.slice(0, MONTRES).map((p) => <li key={p.nom}>{p.nom} : <b className="tabular-nums">{ditPrixSurprenant(p, ht)}</b></li>)}
          {n > MONTRES ? <li className="discret">et {enNombre(n - MONTRES)} autre{n > MONTRES + 1 ? "s" : ""}</li> : null}
        </ul>
        <p className="confirmation-texte">Le prix d&apos;achat moyen et la marge suivront. Sûr de vous ?</p>
        <div className="confirmation-gestes">
          <button type="button" popoverTarget={`${id}-sur`} popoverTargetAction="hide" className="btn btn-second btn-petit">Revoir</button>
          <button type="submit" className="btn btn-primaire btn-petit">Oui, enregistrer</button>
        </div>
      </div>
    </>
  );
}
