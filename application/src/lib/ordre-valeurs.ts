/* ============================================================================
   L'ORDRE DES VALEURS D'UN FILTRE — partagé par le panneau de filtres (client)
   et la liste (serveur) : les tailles de XS à XL, les mesures dans l'ordre,
   et les tranches d'une caractéristique chiffrée.
   ========================================================================== */

const TAILLES = ["XXS", "XS", "XS/S", "S", "S/M", "M", "M/L", "L", "L/XL", "XL", "XXL", "3XL"];

/** Les valeurs d'un axe dans l'ordre où on les lit : les tailles de XS à XL,
 *  les mesures du plus petit au plus grand (4 mm, 6 mm, 10 mm). Un rayon qui
 *  mêle les deux (des robes en S, M, L et un blazer en 46, 48) : les lettres
 *  d'abord, puis les chiffres. Sinon, l'ordre de la base. */
/** Les formats d'un bagage, du plus petit au plus grand. */
const FORMATS = ["SOUS-SIÈGE", "CABINE", "SOUTE S", "SOUTE M", "SOUTE L", "SOUTE XL"];

export function ordreNaturel<T extends { valeur: string }>(options: T[]): T[] {
  const format = (v: string) => FORMATS.indexOf(v.trim().toUpperCase());
  if (options.length && options.every((o) => format(o.valeur) >= 0)) {
    return [...options].sort((a, b) => format(a.valeur) - format(b.valeur));
  }
  const rang = (v: string) => TAILLES.indexOf(v.trim().toUpperCase());
  const nombre = (v: string) => Number.parseFloat(v.replace(",", "."));
  const lettre = (v: string) => rang(v) >= 0;
  const chiffre = (v: string) => Number.isFinite(nombre(v));
  if (!options.every((o) => lettre(o.valeur) || chiffre(o.valeur))) return options;
  return [...options].sort((a, b) => {
    const la = lettre(a.valeur), lb = lettre(b.valeur);
    if (la !== lb) return la ? -1 : 1;
    return la ? rang(a.valeur) - rang(b.valeur) : nombre(a.valeur) - nombre(b.valeur);
  });
}

/** Une caractéristique chiffrée aux nombreuses valeurs (la puissance : 500, 750,
 *  900… 2 600 W) : trois ou quatre tranches de nombres de pièces voisins, au
 *  lieu de quinze cases. Une tranche cochée, ce sont toutes ses valeurs. */
export type Tranche<T> = { de: number; a: number; options: T[]; premiere: boolean; derniere: boolean };
export function tranches<T extends { valeur: string }>(options: T[]): Tranche<T>[] {
  const n = options.length;
  const parts = n > 12 ? 4 : 3;
  const sortie: Tranche<T>[] = [];
  for (let i = 0; i < parts; i++) {
    const groupe = options.slice(Math.round((i * n) / parts), Math.round(((i + 1) * n) / parts));
    if (groupe.length === 0) continue;
    const val = (o: T) => Number.parseFloat(o.valeur.replace(",", "."));
    sortie.push({ de: val(groupe[0]), a: val(groupe[groupe.length - 1]), options: groupe, premiere: i === 0, derniere: i === parts - 1 });
  }
  return sortie;
}

