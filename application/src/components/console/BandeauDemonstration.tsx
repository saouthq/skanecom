import { Icone } from "./Icone";

/* Le backoffice d'une boutique de démonstration : dit, en tête de chaque
   page, que ce qu'on y voit est fictif — on peut tout essayer. Pas dans
   l'éditeur de la vitrine : il tient tout l'écran, un bandeau au-dessus
   lui coupait le bas (gestion.css). */
export function BandeauDemonstration({ vitrine }: { vitrine?: string | null }) {
  return (
    <div className="ann-pile ann-pile-demonstration" role="region" aria-label="Boutique de démonstration">
      <div className="ann ann-preparation">
        <Icone nom="oeil" taille={16} />
        <p className="ann-texte">
          <b>Boutique de démonstration.</b> Les commandes, les clients et les chiffres sont fictifs : essayez tout, rien ne part chez un vrai client.
        </p>
        {vitrine ? (
          <a href={vitrine} target="_blank" rel="noopener" className="btn btn-second btn-petit ann-vitrine">
            <Icone nom="externe" taille={14} /> Voir la vitrine
          </a>
        ) : null}
      </div>
    </div>
  );
}
