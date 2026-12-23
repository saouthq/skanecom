import { typographie } from "@/lib/typographie";

/* ============================================================================
   UNE CONFIRMATION — un geste rare et lourd (réinitialiser une double
   authentification…) demandé depuis une ligne de liste. Le formulaire est un
   popover HTML : il s'ouvre au-dessus de tout (aucune carte ne le rogne,
   au téléphone il reste à l'écran), se ferme par Échap, par un clic dehors
   ou par « Annuler », et marche sans JavaScript. Envoyé en place
   (EnvoiFormulaires), il se referme de lui-même.
   ========================================================================== */

export function Confirmation({
  id, declencheur, titre, texte, action, champs, bouton, classeDeclencheur = "btn btn-second btn-petit",
  classeBouton = "btn btn-danger btn-petit", etiquette, children,
}: {
  /** Unique dans la page : il relie le bouton à son popover. */
  id: string;
  declencheur: React.ReactNode;
  titre: string;
  texte: React.ReactNode;
  action: string;
  champs: Record<string, string>;
  bouton: string;
  classeDeclencheur?: string;
  /** Le nom du bouton pour un lecteur d'écran, quand son texte ne dit pas lequel (« Supprimer la zone Sahel »). */
  etiquette?: string;
  /** Un geste sans danger (une copie) : un bouton ordinaire, pas le rouge. */
  classeBouton?: string;
  /** Un choix à faire avant de valider (« avec le même stock »). */
  children?: React.ReactNode;
}) {
  return (
    <>
      <button type="button" popoverTarget={id} className={classeDeclencheur} aria-label={etiquette} title={etiquette}>{declencheur}</button>
      <form id={id} popover="auto" action={action} method="post" className="confirmation" role="dialog" aria-labelledby={`${id}-titre`}>
        {Object.entries(champs).map(([nom, valeur]) => <input key={nom} type="hidden" name={nom} value={valeur} />)}
        <p id={`${id}-titre`} className="confirmation-titre">{typographie(titre)}</p>
        <p className="confirmation-texte">{typeof texte === "string" ? typographie(texte) : texte}</p>
        {children}
        <div className="confirmation-gestes">
          <button type="button" popoverTarget={id} popoverTargetAction="hide" className="btn btn-second btn-petit">Annuler</button>
          <button type="submit" className={classeBouton}>{bouton}</button>
        </div>
      </form>
    </>
  );
}
