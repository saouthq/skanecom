/* ============================================================================
   « VOIR SUR LA VITRINE » — d'un écran du backoffice à la page de la vitrine
   qui le montre. Le lien passe par /gestion/<boutique>/voir, qui sait si la
   boutique est ouverte : ouverte, la page telle que les visiteurs la voient ;
   derrière une page d'attente (pas encore ouverte au public, maintenance), un
   regard de deux heures à ce membre (public.gestion_regard, migration
   …_regard_de_chacun). Avant, ce bouton menait la commerçante à sa propre
   page « ouvre bientôt » (alpha, 23/12).
   ========================================================================== */

/** Le lien d'un écran vers une page de la vitrine. */
export function voirSurVitrine(slug: string, chemin: string): string {
  return `/gestion/${slug}/voir?${new URLSearchParams({ chemin })}`;
}

/** Une page de la vitrine demandée dans une adresse : un chemin à nous (jamais « //ailleurs »), sinon l'accueil. */
export function cheminDeVitrine(voulu: string | null | undefined): string {
  return voulu && /^\/(?![/\\])[^\s\\]{0,300}$/.test(voulu) ? voulu : "/";
}

/** La page, ouverte à ce membre par son regard (« ?apercu=<jeton>.0 », lu par la façade). */
export function avecRegard(chemin: string, jeton: string): string {
  const [page, ancre] = chemin.split("#", 2);
  return `${page}${page.includes("?") ? "&" : "?"}apercu=${jeton}.0${ancre ? `#${ancre}` : ""}`;
}
