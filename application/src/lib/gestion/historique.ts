/** L'historique d'une commande : un geste qui ne change pas l'étape (articles modifiés, numéro ajouté, colis créé chez le
 *  transporteur…) porte son propre nom. Le titre de l'étape, « Confirmée », faisait croire à une seconde confirmation.
 *  La base écrit « Le geste : ce qui a changé » : le début fait le titre, la suite le détail. */
export function nommeLeGeste(commentaire: string): { titre: string; detail: string | null } {
  const coupe = commentaire.indexOf(" : ");
  if (coupe < 1 || coupe > 60) return { titre: commentaire, detail: null };
  return { titre: commentaire.slice(0, coupe), detail: commentaire.slice(coupe + 3) };
}
