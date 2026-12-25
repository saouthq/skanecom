import { Confirmation } from "@/components/console/Confirmation";

/* ============================================================================
   COMMENT S'APPELLE CETTE PERSONNE (alpha, mourad N012) — sans nom, c'est son
   adresse e-mail qui signe ses gestes : l'inventaire, les versements, les
   commandes. Le patron le donne à l'invitation ou dans la liste de l'équipe ;
   le nom qu'elle se donne elle-même (« Mon compte ») passe toujours devant.
   ========================================================================== */

/** Dans la liste des membres, sous l'adresse : rien si la personne a choisi son nom. */
export function NomDuMembre({ userId, adresse, nom, action }: { userId: string; adresse: string; nom: string | null; action: string }) {
  return (
    <Confirmation
      id={`nom-${userId}`}
      declencheur={nom ? "Changer son nom" : "Lui donner un nom"}
      classeDeclencheur="btn-lien"
      etiquette={nom ? `Changer le nom de ${nom}` : `Donner un nom à ${adresse}`}
      titre={`Comment s'appelle ${adresse} ?`}
      texte="Son nom signe ses gestes à la place de son adresse : commandes, inventaires, versements. Si elle écrit le sien dans « Mon compte », c'est le sien qui compte."
      action={action}
      champs={{ user_id: userId }}
      bouton="Enregistrer"
      classeBouton="btn btn-primaire btn-petit"
    >
      <div className="champ">
        <label htmlFor={`nom-champ-${userId}`}>Son nom</label>
        <input id={`nom-champ-${userId}`} name="nom" className="entree" maxLength={60} autoComplete="off" spellCheck={false} defaultValue={nom ?? ""} placeholder="Rim Trabelsi" />
        {nom ? <p className="aide">Laissez vide pour revenir à son adresse.</p> : null}
      </div>
    </Confirmation>
  );
}

/** Dans l'invitation. */
export function ChampNom({ valeur }: { valeur?: string }) {
  return (
    <div className="champ">
      <label htmlFor="nom-membre">Son nom <span className="facultatif">facultatif</span></label>
      <input id="nom-membre" name="nom" maxLength={60} autoComplete="off" spellCheck={false} defaultValue={valeur ?? ""} placeholder="Rim Trabelsi" />
      <p className="aide">Il signera ses gestes dans le backoffice, à la place de son adresse.</p>
    </div>
  );
}
