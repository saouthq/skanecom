/* À part, et sans aucun import : le backoffice le lit dans le navigateur, par
   `lib/gestion/mots`, et `lib/photos` entraînait avec lui tous les textes de la vitrine. */

/** Les axes qui ne changent pas l'allure d'une pièce : une photo du polo bleu
 *  marine vaut pour toutes ses tailles. */
export const AXES_SANS_ALLURE = /^(taille|pointure|dimensions?|diam[eè]tre|longueur|largeur|capacit[eé]|contenance|volume|poids|quantit[eé]|conditionnement|format)$/i;
