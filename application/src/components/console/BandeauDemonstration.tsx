import { Icone } from "./Icone";

/* Le backoffice d'une boutique de démonstration : dit, en tête de chaque
   page, que ce qu'on y voit est fictif — on peut tout essayer. Pas dans
   l'éditeur de la vitrine : il tient tout l'écran, un bandeau au-dessus
   lui coupait le bas (gestion.css). Au téléphone, il tient en deux lignes
   (la phrase courte, le bouton à côté) : en entier, il prenait un cinquième
   de chaque écran. */
export function BandeauDemonstration({ vitrine, fermer }: {
  vitrine?: string | null;
  /** SkanEcom y est entré pour la montrer : la boutique dont l'accès se referme ici. */
  fermer?: string | null;
}) {
  return (
    <div className="ann-pile ann-pile-demonstration ann-pile-compacte" role="region" aria-label="Boutique de démonstration">
      <div className="ann ann-preparation">
        <Icone nom="oeil" taille={16} />
        <p className="ann-texte">
          <b><span className="ann-long">Boutique de démonstration.</span><span className="ann-court">Démonstration.</span></b>{" "}
          <span className="ann-long">Les commandes, les clients et les chiffres sont fictifs : essayez tout, rien ne part chez un vrai client.</span>
          <span className="ann-court">Tout est fictif&nbsp;: essayez.</span>
        </p>
        {vitrine ? (
          <a href={vitrine} target="_blank" rel="noopener" className="btn btn-second btn-petit ann-vitrine">
            <Icone nom="externe" taille={14} /> Voir la vitrine
          </a>
        ) : null}
        {fermer ? (
          <form action={`/boutiques/${encodeURIComponent(fermer)}/support/fermer`} method="post">
            <button type="submit" className="btn btn-second btn-petit">Fermer</button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
