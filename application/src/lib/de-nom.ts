/** « de Maymar », « d'Outillage Pro » : la préposition devant un nom de
 *  boutique, élidée devant une voyelle (le h est laissé tel quel : une
 *  marque en h aspiré ne s'élide pas). Le y suivi d'une voyelle ne s'élide
 *  pas non plus : « de Yosra », mais « d'Yves ». */
export function deNom(nom: string): string {
  return /^([aeiouàâäéèêëîïôöùûüœæ]|y(?![aeiouàâäéèêëîïôöùûü]))/i.test(nom.trim()) ? `d'${nom}` : `de ${nom}`;
}
