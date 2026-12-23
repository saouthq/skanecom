/* Le matricule fiscal tunisien s'écrit de dix façons : « 1234567A/M/000 », « 1234567/A/M/000 »,
   « 1234567 a m 000 »… C'est le même. SkanFact n'ignore que les espaces et la casse : sans ces
   écritures, un client existant n'était pas retrouvé, et l'écran conseillait d'en créer un second
   (alpha, 23/12). */

const FORME = /^(\d{7,8})([A-Z])([A-Z]{0,2})(\d{3})?$/;

/** L'écriture retenue partout : « 1234567A/M/000 ». Ce qui n'est pas un matricule est rendu tel
 *  quel, en majuscules, sans espaces en trop. */
export function matriculeLisible(brut: string): string {
  const propre = brut.trim().replace(/\s+/g, " ").toUpperCase();
  const m = FORME.exec(propre.replace(/[^A-Z0-9]/g, ""));
  if (!m) return propre;
  return [m[1] + m[2], ...m[3], ...(m[4] ? [m[4]] : [])].join("/");
}

/** Toutes les façons courantes d'écrire ce matricule, la sienne d'abord : pour le chercher ailleurs. */
export function ecrituresDuMatricule(brut: string): string[] {
  const lisible = matriculeLisible(brut);
  const m = FORME.exec(lisible.replace(/[^A-Z0-9]/g, ""));
  if (!m) return brut.trim() ? [brut.trim()] : [];
  const suite = [...m[3], ...(m[4] ? [m[4]] : [])];
  return [...new Set([brut.trim().toUpperCase(), lisible, [m[1], m[2], ...suite].join("/"), m[1] + m[2] + suite.join("")])];
}
