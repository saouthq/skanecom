import { activiteDite, adresseSansDemo, type AvantCliente } from "@/lib/console/cliente";
import { adresseProvisoire, gabaritProvisoire } from "@/lib/console/domaines-cloudflare";
import { Liste } from "./Liste";

/* « C'est une boutique cliente » (alpha, console N109). Un clic, sans question, laissait ouverte au public une
   boutique que personne n'identifiait. Le geste s'explique d'abord, puis la remet « en préparation » : son
   ouverture passe par le contrôle de toutes les autres. */
export function DevientCliente({ boutiqueId, slug, hote, avant, sansFormule }: {
  boutiqueId: string; slug: string;
  /** Son adresse principale d'aujourd'hui. */
  hote: string | null;
  avant: AvantCliente | null; sansFormule: boolean;
}) {
  const nette = adresseSansDemo(slug);
  const net = nette && adresseProvisoire(nette) !== hote ? nette : null;
  const gabarit = net ? gabaritProvisoire() : null;
  const [debut, fin] = (gabarit ?? "*").split("*");
  const activite = avant ? activiteDite(avant) : null;
  return (
    <details className="mt-appliquer dc-pli" data-reste-ouvert>
      <summary className="btn btn-second btn-bloc">C&apos;est une boutique cliente…</summary>
      <form action={`/boutiques/${slug}/demonstration`} method="post" className="formulaire dc-form" aria-label="En faire une boutique cliente">
        <input type="hidden" name="boutique_id" value={boutiqueId} />
        <input type="hidden" name="demonstration" value="false" />
        <input type="hidden" name="confirme" value="1" />
        <p><b>Un commerçant l&apos;a prise ?</b> Elle repasse «&nbsp;en préparation&nbsp;» : sa vitrine se ferme au public. «&nbsp;Ouvrir la boutique&nbsp;»
          dira ce qui manque (son propriétaire, ses mentions légales, ses conditions), comme pour toute boutique neuve.</p>
        {avant?.prospects.length ? (
          <div className="champ">
            <label htmlFor="dc-prospect">Qui l&apos;a prise ?</label>
            <Liste id="dc-prospect" name="prospect" className="entree" defaultValue={avant.prospects.length === 1 ? avant.prospects[0].id : ""}>
              <option value="">Personne de vos prospects</option>
              {avant.prospects.map((p) => <option key={p.id} value={p.id}>{p.nom}{p.ville ? ` · ${p.ville}` : ""}</option>)}
            </Liste>
            <span className="aide">Il passe «&nbsp;gagné&nbsp;», et ses coordonnées vont sur la fiche du client.</span>
          </div>
        ) : null}
        {gabarit ? (
          <div className="champ">
            <label htmlFor="dc-adresse">Son adresse, sans «&nbsp;demo&nbsp;»</label>
            <span className="dc-adresse">{debut ? <span>{debut}</span> : null}<input id="dc-adresse" name="adresse" className="entree" defaultValue={net!} maxLength={48} pattern="[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?" title="Des lettres sans accent, des chiffres, des tirets." autoCapitalize="none" spellCheck={false} /><span>{fin}</span></span>
            <span className="aide">L&apos;ancienne y mènera toujours. Vide : elle garde l&apos;ancienne. Son propre domaine s&apos;ajoute dans «&nbsp;Domaines&nbsp;».</span>
          </div>
        ) : null}
        {activite ? (
          <label className="opt"><input type="checkbox" name="vider" value="1" defaultChecked /> <span>Effacer ce qui a été inventé pour la montrer : {activite}. Son catalogue et sa marque restent.</span></label>
        ) : null}
        {sansFormule ? <p className="aide">Elle n&apos;a pas de formule : tout lui serait ouvert, sans prix. Choisissez la sienne dans «&nbsp;Formule&nbsp;» avant de l&apos;ouvrir.</p> : null}
        <button type="submit" className="btn btn-primaire btn-bloc">En faire une boutique cliente</button>
      </form>
    </details>
  );
}
