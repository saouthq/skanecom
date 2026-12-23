/* Le matricule fiscal tunisien s'écrit de dix façons : « 1234567A/M/000 », « 1234567/A/M/000 »,
   « 1234567 a m 000 »… C'est le même. SkanFact n'ignore que les espaces et la casse : sans ces
   écritures, un client existant n'était pas retrouvé, et l'écran conseillait d'en créer un second
   (alpha, 23/12). */

const FORME = /^(\d{7,8})([A-Z])([A-Z]{0,2})(\d{3})?$/;

/** Sept ou huit chiffres, la lettre de contrôle, puis le reste : la même règle que la base, à la demande de
 *  compte pro comme sur la facture (public.facturation_lisible, public.demander_compte_pro). */
export function matriculeValide(brut: string): boolean {
  return brut.trim().length <= 30 && /^\d{7,8}[A-Z][A-Z0-9]{0,8}$/.test(brut.toUpperCase().replace(/[^A-Z0-9]/g, ""));
}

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

/** Sa forme unique, pour comparer : chiffres et lettres seuls, en capitales. « 1234567/a/m/000 » → « 1234567AM000 ». */
export const formeUnique = (brut: string): string => brut.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Ce qui désigne l'entreprise dans un matricule, quelle que soit sa suite (« /A/M/000 », rien, un autre
 *  établissement) : ses chiffres, sans zéro de tête, et sa lettre de contrôle. null si ce n'est pas un matricule. */
export function noyauMatricule(brut: string | null | undefined): string | null {
  // (« MF : 1234567/A/M/000 », recopié avec son étiquette)
  const m = FORME.exec(formeUnique(brut ?? "").replace(/^(MF|TVA|MATRICULE|MATRICULEFISCAL)(?=\d)/, ""));
  return m ? `${m[1].replace(/^0+/, "")}${m[2]}` : null;
}

/** Deux écritures du même matricule ? Fausse dès que l'une n'en est pas un. */
export function memeMatricule(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = noyauMatricule(a);
  return n !== null && n === noyauMatricule(b);
}
