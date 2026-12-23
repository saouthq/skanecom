import Link from "next/link";
import { Icone } from "./Icone";

/* En tête du backoffice d'une boutique pas encore ouverte au public : sa
   vitrine n'est à personne (« en préparation »), ou à son équipe seulement
   (« ouverte pour l'équipe »). Une seule forme pour les deux : au téléphone,
   une ligne et le bouton vers ce qui reste à faire. Avant, le second état
   posait un pavé orange de sept lignes en tête de TOUS les écrans, sans
   bouton, jusque chez les employés (alpha, 23/12). Il ne paraît qu'à ceux qui
   préparent l'ouverture : le propriétaire et l'administrateur. */
export function BandeauPreparation({ nom, visible, premiersPas }: {
  nom: string;
  /** L'équipe voit déjà la vitrine. */
  visible: boolean;
  premiersPas: string;
}) {
  return (
    <div className="ann-pile ann-pile-compacte" role="region" aria-label="Boutique pas encore ouverte">
      <div className="ann ann-preparation">
        <Icone nom="horloge" taille={16} />
        <p className="ann-texte">
          <b><span className="ann-long">{nom} n&apos;est pas encore ouverte au public.</span><span className="ann-court">Pas encore ouverte</span></b>{" "}
          <span className="ann-long">{visible
            ? "Vos visiteurs ont une page « Ouverture prochaine » ; votre équipe et vous la voyez en entier dans l'éditeur de la vitrine."
            : "Personne ne la voit : préparez-la tranquillement."}</span>
        </p>
        <Link className="btn btn-second btn-petit" href={premiersPas}>Vos premiers pas</Link>
      </div>
    </div>
  );
}
