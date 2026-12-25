/* ============================================================================
   LES DATES QU'ÉCRIT UN TEXTE DE LA VITRINE — « jusqu'au 28 février », « du
   1er au 31/01 », « fin février », « le 15 févr. ». Lues à deux moments :

   · quand le commerçant l'écrit : on lui propose de retirer le texte ce
     jour-là (components/console/DernierJour.tsx) ;
   · chaque matin : une date passée encore en ligne est dite dans
     « Aujourd'hui » (lib/gestion/promo-finie.ts ; alpha, Nadia N104, clients
     N076, console N114).

   Sans année, une date est la plus proche du jour, et le passé compte double
   (une annonce regarde devant elle) : le 31 décembre, lu en janvier, est celui
   d'avant ; lu en juin, celui qui vient. « Jusqu'au 31 août », écrit en
   février, se lisait « ce jour est passé ».
   ========================================================================== */

export type DateEcrite = {
  /** Les mots, tels qu'ils sont écrits. */
  mots: string;
  /** « 2027-02-28 » */
  jour: string;
  /** Elle dit jusqu'à quand (« jusqu'au 28 février ») ; faux : un jour, simplement (« le 15 février »). */
  fin: boolean;
};

const MOIS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
/** Sans accents ni majuscules, la même longueur : ce qu'on y trouve se relit au même endroit dans le texte. */
export const plat = (t: string): string => Array.from(t, (c) => { const p = c.normalize("NFD")[0].toLowerCase(); return p.length === c.length ? p : c; }).join("").replace(/[’ʼ]/g, "'").replace(/[\u00a0\u202f]/g, " ");

/** « février », « févr. », « fév ». */
const UN_MOIS = `(${[...MOIS, "janv", "fevr", "fev", "avr", "juil", "sept", "oct", "nov", "dec"].join("|")})(?![a-z])\\.?`;
const SEMAINE = "(?:(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\s+)?";
const FIN = String.raw`(?:jusqu'au|jusqu'a|\bau|avant le|\b(?:fin(?:it|issent)?|(?:se\s+)?termine(?:nt)?|prend fin|prennent fin|s'arrete(?:nt)?)\s+le|\bdernier jour\s*:?(?:\s*le)?)`;
/** Un jour et son mois : en lettres, ou en chiffres. */
const FINIT_LE = new RegExp(`${FIN}\\s+${SEMAINE}(\\d{1,2})(?:er)?(?:\\s+${UN_MOIS}(?:\\s+(20\\d{2}))?|([/.-])(\\d{1,2})(?:[/.-](20\\d{2}|\\d{2}))?)(?![\\d/])`, "g");
/** « fin février » : le dernier jour du mois. */
const FIN_DU_MOIS = new RegExp(`(?:jusqu'a\\s+(?:la\\s+)?|\\b)fin\\s+(?:de\\s+|du mois de\\s+)?${UN_MOIS}(?:\\s+(20\\d{2}))?`, "g");
/** « le 15 février ». Une histoire n'est pas une annonce : « depuis le 3 mars », « fondée le 12 mai ». */
const LE_JOUR = new RegExp(`(\\b(?:depuis|nee?s?|fondee?s?|creee?s?|ouverte?s?|lancee?s?|installee?s?|publiee?s?)\\s+)?\\ble\\s+${SEMAINE}(\\d{1,2})(?:er)?\\s+${UN_MOIS}(?:\\s+(20\\d{2}))?`, "g");

const deux = (n: number) => String(n).padStart(2, "0");
const midi = (jour: string) => Date.parse(`${jour}T12:00:00Z`);

/** Un jour écrit, l'année devinée. `j` au-delà de la fin du mois (30 février, « fin février ») : son dernier jour. */
function jourLu(j: number, mois: number, annee: string | undefined, aujourdhui: string): string | null {
  if (mois < 1 || mois > 12 || j < 1 || j > 31) return null;
  const cetteAnnee = Number(aujourdhui.slice(0, 4));
  const annees = annee ? [annee.length === 2 ? 2000 + Number(annee) : Number(annee)] : [cetteAnnee - 1, cetteAnnee, cetteAnnee + 1];
  const ecart = (d: string) => { const n = midi(d) - midi(aujourdhui); return n < 0 ? -2 * n : n; };
  return annees.map((a) => `${a}-${deux(mois)}-${deux(Math.min(j, new Date(Date.UTC(a, mois, 0)).getUTCDate()))}`).sort((a, b) => ecart(a) - ecart(b))[0];
}

/** Le mois d'un mot : « fevr » commence « fevrier ». */
const moisDe = (mot: string) => MOIS.findIndex((m) => m.startsWith(mot)) + 1;

/** Toutes les dates d'un texte, dans l'ordre où il les écrit. */
export function datesEcrites(texte: string, aujourdhui: string): DateEcrite[] {
  const p = plat(texte);
  const vues: (DateEcrite & { ou: number })[] = [];
  const garde = (m: RegExpMatchArray, jour: string | null, fin: boolean) => {
    if (jour) vues.push({ mots: texte.slice(m.index!, m.index! + m[0].length), jour, fin, ou: m.index! });
  };
  for (const m of p.matchAll(FINIT_LE)) {
    const apresJusqu = m[0].startsWith("jusqu");
    // « Raccords du 1/2 au 3/4 » : des pouces. Un mois d'un seul chiffre ne se croit qu'après « jusqu'au », ou avec l'année.
    // « au 20-30 » : une plage ; un point ou un tiret ne sépare une date qu'après « jusqu'au ».
    if (m[5] && ((m[5].length === 1 && !m[6]) || m[4] !== "/") && !apresJusqu) continue;
    garde(m, jourLu(Number(m[1]), m[2] ? moisDe(m[2]) : Number(m[5]), m[3] ?? m[6], aujourdhui), true);
  }
  for (const m of p.matchAll(FIN_DU_MOIS)) garde(m, jourLu(31, moisDe(m[1]), m[2], aujourdhui), true);
  for (const m of p.matchAll(LE_JOUR)) {
    // « fin le 28 février » est déjà lue, avec ce qui la précède.
    if (!m[1] && !vues.some((v) => v.ou < m.index! && v.ou + v.mots.length >= m.index! + m[0].length)) garde(m, jourLu(Number(m[2]), moisDe(m[3]), m[4], aujourdhui), false);
  }
  return vues.sort((a, b) => a.ou - b.ou).map(({ mots, jour, fin }) => ({ mots, jour, fin }));
}

const derniere = (d: DateEcrite[]): DateEcrite | null => d.reduce<DateEcrite | null>((a, b) => (!a || b.jour > a.jour ? b : a), null);
/** « Le 15 février », deux mois plus tard, est une histoire plus qu'une annonce. */
const RECENT = 60 * 86_400_000;

/** La dernière date passée qu'annonce encore un texte, ou null. Une fin à venir : il est encore juste. */
export function datePassee(texte: string, aujourdhui: string): DateEcrite | null {
  const dates = datesEcrites(texte, aujourdhui);
  const fins = dates.filter((d) => d.fin);
  const juge = derniere(fins.length ? fins : dates);
  if (!juge || juge.jour >= aujourdhui || (!juge.fin && midi(aujourdhui) - midi(juge.jour) > RECENT)) return null;
  return juge;
}

/** Jusqu'à quand le texte dit valoir : la dernière de ses fins, passée ou à venir. */
export const finEcrite = (texte: string, aujourdhui: string): DateEcrite | null => derniere(datesEcrites(texte, aujourdhui).filter((d) => d.fin));

/** Les mots d'un bloc : ses textes, sans la description de ses photos. */
export const textesDe = (t: Record<string, string> | undefined): string => Object.entries(t ?? {}).filter(([c, v]) => !c.startsWith("image_alt") && v.trim()).map(([, v]) => v.trim()).join(" · ");
