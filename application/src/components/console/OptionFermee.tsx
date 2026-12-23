import Link from "next/link";

/* ============================================================================
   UNE OPTION QUE LA FORMULE N'OUVRE PLUS — « La direction de la boutique les
   lance », lisait la direction elle-même (alpha, nadia N084). Ici : ce qui est
   fermé, et comment le redemander à SkanEcom. Aux autres : à qui en parler.
   ========================================================================== */

/** « Promotions » → la demande prête à envoyer à SkanEcom (Assistance). */
export const demandeOption = (slug: string, boutique: string, option: string) =>
  `/gestion/${slug}/assistance/nouveau?${new URLSearchParams({ sujet: `Rouvrir l'option ${option}`, categorie: "abonnement", texte: `Bonjour, je voudrais rouvrir l'option ${option} pour ${boutique}. Quel est son prix ?` })}`;

export function OptionFermee({ slug, boutique, option, direction }: { slug: string; boutique: string; option: string; direction: boolean }) {
  return (
    <div className="message message-attention bo-option-fermee" role="note">
      <div>
        <p><b>{option} : votre formule SkanEcom ne l&apos;ouvre plus.</b> Rien n&apos;est effacé : tout revient tel quel si elle rouvre.</p>
        {direction ? (
          <p className="bo-boutons">
            <Link className="btn btn-second btn-petit" href={demandeOption(slug, boutique, option)}>Demander à la rouvrir</Link>
            <Link className="lien" href={`/gestion/${slug}/abonnement`}>Voir ma formule</Link>
          </p>
        ) : <p>La direction de la boutique peut la redemander à SkanEcom.</p>}
      </div>
    </div>
  );
}
