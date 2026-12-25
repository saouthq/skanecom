/* ============================================================================
   L'ADRESSE D'UNE SOCIÉTÉ, EN TROIS CHAMPS — ligne1, ville, code_postal : sur
   une facture (commandes/[numero]/Facture.tsx), dans son compte professionnel
   (ComptePro.tsx) et quand on le lui ouvre (clients/pros/ouvrir).
   Tout ou rien : la base demande la rue et la ville ensemble.
   ========================================================================== */
export type AdresseSociete = { ligne1: string; ville: string; code_postal: string | null };

export function ChampsSiege({ id, titre, facultatif, adresse, aide }: {
  id: string; titre: string; facultatif: string; adresse: AdresseSociete | null | undefined; aide?: string;
}) {
  return (
    <fieldset className="bo-facture-adresse" aria-describedby={aide ? `${id}-aide` : undefined}>
      <legend>{titre} <span className="facultatif">{facultatif}</span></legend>
      <div className="champ">
        <label htmlFor={`${id}-ligne1`}>Rue</label>
        <input id={`${id}-ligne1`} name="ligne1" maxLength={200} autoComplete="off" defaultValue={adresse?.ligne1 ?? ""} />
      </div>
      <div className="bo-facture-ligne">
        <div className="champ">
          <label htmlFor={`${id}-ville`}>Ville</label>
          <input id={`${id}-ville`} name="ville" maxLength={80} autoComplete="off" defaultValue={adresse?.ville ?? ""} />
        </div>
        <div className="champ">
          <label htmlFor={`${id}-cp`}>Code postal</label>
          <input id={`${id}-cp`} name="code_postal" inputMode="numeric" maxLength={4} autoComplete="off" defaultValue={adresse?.code_postal ?? ""} />
        </div>
      </div>
      {aide ? <p id={`${id}-aide`} className="aide">{aide}</p> : null}
    </fieldset>
  );
}
