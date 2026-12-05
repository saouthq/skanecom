/* Partagé par le backoffice (serveur) et ses composants (navigateur) : aucune dépendance. */

/** Les valeurs d'un axe tapées d'un coup (« S, M, L » ; une par ligne ; « ; »). Une virgule
 *  décimale reste dans sa valeur : « 38,5 », « 1,5 m », « 2,5 L » (un chiffre, une virgule, un
 *  seul chiffre). Sans doublons, sans vides. */
export function valeursSaisies(texte: string): string[] {
  const protege = texte.replace(/(\d),(\d)(?!\d)/g, "$1\u0000$2");
  return [...new Set(protege.split(/[,;\n]/).map((x) => x.replace(/\u0000/g, ",").trim()).filter(Boolean))];
}
