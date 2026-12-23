import { Confirmation } from "./Confirmation";
import { Icone } from "./Icone";
import { numeroLisible } from "@/lib/legal";

/* « J'ai perdu mon ancienne boîte e-mail » : la console donne l'accord à la
   place de l'ancienne boîte, seulement après avoir rappelé la personne ; la
   nouvelle confirme toujours, par le lien qu'elle reçoit. */
export function BoitePerdue({ userId, email, action, client }: {
  userId: string;
  email: string;
  action: string;
  client: { nom: string | null; telephone: string | null; email: string | null } | null;
}) {
  const numero = client?.telephone ? numeroLisible(client.telephone) : null;
  return (
    <Confirmation
      id={`adresse-${userId}`}
      declencheur={<><Icone nom="courriel" taille={14} /> Boîte e-mail perdue</>}
      titre={`Changer l'adresse de ${email} ?`}
      texte={<span>
        À faire seulement si cette personne n&apos;ouvre plus cette boîte ; sinon elle change son adresse elle-même, dans « Mon compte ».{" "}
        <b>Rappelez-la d&apos;abord, vous-même.</b>{" "}
        {numero && client ? <>Le numéro de la fiche{client.nom ? ` (${client.nom})` : ""} : <a className="lien whitespace-nowrap" href={`tel:${client.telephone}`}>{numero}</a>.</>
          : "Aucun numéro n'est noté sur la fiche : joignez-la par un moyen que vous connaissiez déjà."}
      </span>}
      action={action}
      champs={{ user_id: userId }}
      bouton="Envoyer le lien"
      classeBouton="btn btn-primaire btn-petit"
    >
      <div className="champ">
        <label htmlFor={`adresse-champ-${userId}`}>Sa nouvelle adresse</label>
        <input id={`adresse-champ-${userId}`} name="nouvelle" type="email" required maxLength={200} autoComplete="off" spellCheck={false} className="entree" placeholder="prenom@exemple.tn" />
      </div>
      <label className="opt confirmation-case">
        <input type="checkbox" name="rappelee" value="1" required />
        <span>{numero ? `Je l'ai rappelée au ${numero}, et c'est bien elle qui demande.` : "Je l'ai jointe moi-même, et c'est bien elle qui demande."}</span>
      </label>
      <p className="confirmation-texte">
        Ensuite : un lien part à la nouvelle adresse, et rien ne change avant qu&apos;elle confirme. Son mot de passe et sa double authentification restent les mêmes. L&apos;ancienne boîte est prévenue.
      </p>
    </Confirmation>
  );
}
