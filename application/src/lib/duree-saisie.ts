/* ============================================================================
   LE TEMPS DE REMPLIR UN FORMULAIRE PUBLIC (contact, « Vous voulez la même ? »,
   « Demander ma boutique »). En dessous de deux secondes, le serveur croit à un
   robot : il répond « reçu » sans rien garder. Une vraie personne peut aller
   plus vite (le téléphone remplit nom et numéro tout seul, le formulaire vient
   de s'afficher) : elle lisait « C'est noté » et sa demande était perdue. La
   page attend donc le temps qui manque, bouton « Envoi… », avant de partir.
   Restent contre les robots : le champ piège, Turnstile, le compte par visiteur,
   et ce délai pour qui poste sans passer par la page.
   ========================================================================== */

/** En dessous, un envoi est celui d'un robot. */
export const SAISIE_MINIMUM_MS = 2000;

/** Depuis `depart` (millisecondes), le temps passé sur le formulaire, au moins celui d'une personne. */
export async function dureeDeSaisie(depart: number): Promise<number> {
  const manque = SAISIE_MINIMUM_MS + 100 - (Date.now() - depart);
  if (manque > 0) await new Promise((suite) => setTimeout(suite, manque));
  return Date.now() - depart;
}
