/** « de Maymar », « d'Outillage Pro » : la préposition devant un nom de
 *  boutique, élidée devant une voyelle (le h est laissé tel quel : une
 *  marque en h aspiré ne s'élide pas). */
export function deNom(nom: string): string {
  return /^[aeiouyàâäéèêëîïôöùûüœæ]/i.test(nom.trim()) ? `d'${nom}` : `de ${nom}`;
}
