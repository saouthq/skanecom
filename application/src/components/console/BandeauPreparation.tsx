import Link from "next/link";
import { Icone } from "./Icone";

/* En tête du backoffice d'une boutique encore « en préparation » : sa vitrine
   n'est pas encore visible, et ce qui reste à faire avant l'ouverture est à
   un geste (« Vos premiers pas », en tête d'Aujourd'hui). Il disparaît quand
   SkanEcom ouvre la boutique. Au téléphone, une ligne et le bouton. */
export function BandeauPreparation({ nom, reglages }: { nom: string; reglages: string | null }) {
  return (
    <div className="ann-pile ann-pile-compacte" role="region" aria-label="Boutique en préparation">
      <div className="ann ann-preparation">
        <Icone nom="horloge" taille={16} />
        <p className="ann-texte">
          <b><span className="ann-long">{nom} est en préparation.</span><span className="ann-court">En préparation.</span></b>{" "}
          <span className="ann-long">Les visiteurs ne voient pas encore la vitrine : SkanEcom l&apos;ouvre quand tout est prêt.</span>
          <span className="ann-court">Invisible des visiteurs.</span>
        </p>
        {reglages ? <Link className="btn btn-second btn-petit" href={reglages}>Vos premiers pas</Link> : null}
      </div>
    </div>
  );
}
