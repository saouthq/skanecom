import { Confirmation } from "./Confirmation";
import { Icone } from "./Icone";
import { numeroLisible } from "@/lib/legal";

/* ============================================================================
   RÉINITIALISER UNE DOUBLE AUTHENTIFICATION — « j'ai perdu mon téléphone ».
   Avant le geste, l'écran rappelle de rappeler : au numéro que nous avons
   déjà, jamais à celui qui appelle (alpha, 28/12 : un voleur du mot de passe
   n'avait qu'à téléphoner). La case est exigée, ici et par la base ; ce qui
   suit est dit tel que cela se passe.
   ========================================================================== */
export function ReinitialiserDoubleAuth({ userId, email, retour, client }: {
  userId: string;
  email: string;
  retour: string;
  /** Le client de la boutique, s'il est noté sur sa fiche : qui rappeler, et où. Absent : l'équipe SkanEcom. */
  client?: { nom: string | null; telephone: string | null; email: string | null } | null;
}) {
  const numero = client?.telephone ? numeroLisible(client.telephone) : null;
  const quil = client?.email === email ? "Son numéro, sur sa fiche" : "Le numéro de la boutique, sur sa fiche";
  return (
    <Confirmation
      id={`double-auth-${userId}`}
      declencheur={<><Icone nom="bouclier" taille={14} /> Réinitialiser la double auth</>}
      titre={`Réinitialiser la double authentification de ${email} ?`}
      texte={<span>
        <b>Rappelez cette personne d&apos;abord, vous-même.</b> Celui qui vous appelle a peut-être volé son mot de passe : ne vous fiez pas au numéro affiché.{" "}
        {numero && client ? <>{quil}{client.nom ? ` (${client.nom})` : ""} : <a className="lien whitespace-nowrap" href={`tel:${client.telephone}`}>{numero}</a>.</>
          : client === undefined ? "Appelez-la au numéro que vous lui connaissez." : "Aucun numéro n'est noté sur sa fiche : joignez-la par un moyen que vous connaissiez déjà."}
      </span>}
      action="/equipe-plateforme/double-auth"
      champs={{ user_id: userId, retour }}
      bouton="Réinitialiser"
    >
      <label className="opt confirmation-case">
        <input type="checkbox" name="rappelee" value="1" required />
        <span>{numero ? `Je l'ai rappelée au ${numero}, et c'est bien elle qui demande.` : "Je l'ai jointe moi-même, et c'est bien elle qui demande."}</span>
      </label>
      <p className="confirmation-texte">
        Ensuite : ses appareils sont déconnectés, son mot de passe actuel ne vaut plus rien, et un lien part à {email} pour reprendre son compte.
        Une nouvelle application lui est demandée avant d&apos;entrer.
      </p>
    </Confirmation>
  );
}
