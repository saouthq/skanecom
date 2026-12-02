import { Icone } from "./Icone";
import { dateJournal } from "@/lib/console/libelles";
import { MOT_OUVERTURE } from "@/lib/maintenance";

/* En tête du backoffice quand la vitrine est en maintenance (posée par
   l'équipe SkanEcom : toute la plateforme, ou cette boutique) : les clients
   voient une page d'attente ; le backoffice, lui, reste ouvert. */
export function BandeauMaintenance({ plateforme, message, depuis }: { plateforme: boolean; message: string | null; depuis: string }) {
  // Ouverte « pour l'équipe seulement » : la boutique n'a jamais ouvert au public — ce n'est pas une panne.
  if (!plateforme && (message ?? "").trim() === MOT_OUVERTURE) {
    return (
      <div className="ann-pile" role="region" aria-label="Ouverture de la vitrine">
        <div className="ann ann-conditions" data-niveau="maintenance">
          <Icone nom="outil" taille={16} />
          <p className="ann-texte">
            <b>Votre boutique n&apos;est pas encore ouverte au public.</b>{" "}
            Vos visiteurs voient une page « Ouverture prochaine », avec vos contacts. Vous, vous la voyez en entier dans
            Apparence, et tout le backoffice fonctionne. Prêt à ouvrir ? Dites-le à SkanEcom : l&apos;ouverture prend une minute.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="ann-pile" role="region" aria-label="Maintenance de la vitrine">
      <div className="ann ann-conditions" data-niveau="maintenance">
        <Icone nom="outil" taille={16} />
        <p className="ann-texte">
          <b>{plateforme ? "SkanEcom est en maintenance" : "Votre vitrine est en maintenance"} depuis le {dateJournal(depuis)}.</b>{" "}
          {message ? <>« {message} » </> : null}
          Vos clients voient une page d&apos;attente le temps de l&apos;intervention ; le backoffice reste ouvert, rien n&apos;est perdu.
        </p>
      </div>
    </div>
  );
}
