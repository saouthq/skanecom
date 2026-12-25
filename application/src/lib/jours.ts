import { dateFr } from "@/lib/dates";
/* ============================================================================
   LES JOURS OÙ L'ON NE LIVRE PAS — les fêtes tunisiennes à date fixe, et ceux
   que la boutique ajoute (réglage livraison.jours_fermes : les fêtes du
   calendrier lunaire, fixées à la lune quelques jours avant ; ses propres
   fermetures). La vitrine promettait une livraison le 1er janvier
   (testeurs du 28/12 : N042, N054).
   ========================================================================== */

const JOUR_TUNIS = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" });
/** Le jour qu'il est à Tunis, « 2027-01-31 » : les derniers jours et les périodes se comparent à lui. */
export const jourTunis = (maintenant: Date = new Date()): string => JOUR_TUNIS.format(maintenant);

/** Le dernier jour d'une promotion, de l'instant où elle finit (minuit, le lendemain à Tunis). */
export const dernierJourDe = (fin: string): string => jourTunis(new Date(Date.parse(fin) - 1000));

const JOUR_ECRIT = /^20\d{2}-\d{2}-\d{2}$/;
/** Un jour écrit « AAAA-MM-JJ », et qui existe (la base tient la même règle : private.jour_ecrit). */
export function estUnJour(v: unknown): v is string {
  if (typeof v !== "string" || !JOUR_ECRIT.test(v)) return false;
  // Un 30 février : selon le moteur, une date illisible ou le 2 mars.
  const t = Date.parse(`${v}T12:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
}

const JOUR_LU = dateFr({ day: "numeric", month: "long", timeZone: "UTC" });
const JOUR_AN = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** « 12 octobre » (l'année si ce n'est pas celle de `maintenant`). Le jour vient en AAAA-MM-JJ (heure de Tunis) : lu
 *  tel quel, en UTC. */
export function jourLisible(jour: string, maintenant: Date = new Date()): string {
  const d = new Date(`${jour}T12:00:00Z`);
  return (d.getUTCFullYear() === maintenant.getUTCFullYear() ? JOUR_LU : JOUR_AN).format(d);
}

/** Les fêtes à date fixe, « mois-jour ». */
export const FERIES_FIXES: ReadonlyMap<string, string> = new Map([
  ["01-01", "le Nouvel An"], ["03-20", "la fête de l'Indépendance"], ["04-09", "la journée des Martyrs"], ["05-01", "la fête du Travail"],
  ["07-25", "la fête de la République"], ["08-13", "la fête de la Femme"], ["10-15", "la fête de l'Évacuation"], ["12-17", "la fête de la Révolution"],
]);

export type Fermeture = { du: string; au: string; nom: string | null };
const LIGNE = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})(?: (.{1,40}))?$/;

/** Le jour d'après : « 2027-01-31 » donne « 2027-02-01 ». */
export function lendemain(jour: string): string {
  return new Date(Date.parse(`${jour}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Le réglage, une ligne par jour ou période : « 2027-03-10/2027-03-11 Aïd el-Fitr ». Une ligne illisible ne compte pas. */
export function lisFermetures(v: unknown): Fermeture[] {
  return (typeof v === "string" ? v.split("\n") : []).flatMap((l) => {
    const m = LIGNE.exec(l.trim());
    return m && m[1] <= m[2] ? [{ du: m[1], au: m[2], nom: m[3] ?? null }] : [];
  });
}

/** … et le chemin inverse : dans l'ordre, sans doublon, sans celles qui sont passées. */
export function ecrisFermetures(liste: Fermeture[], aujourdhui: string): string {
  return [...new Set(liste.filter((f) => f.au >= aujourdhui).sort((a, b) => a.du.localeCompare(b.du) || a.au.localeCompare(b.au))
    .map((f) => `${f.du}/${f.au}${f.nom ? ` ${f.nom}` : ""}`))].join("\n");
}

export type JoursFermes = { feries: boolean; fermetures: Fermeture[] };
export const AUCUN_JOUR_FERME: JoursFermes = { feries: false, fermetures: [] };

/** Pourquoi l'on ne livre pas ce jour-là (« Aïd el-Fitr ») ; vide, la boutique ne l'a pas dit ; null, un jour ordinaire. */
export function fermetureLe(j: JoursFermes, iso: string): string | null {
  const f = j.fermetures.find((x) => x.du <= iso && iso <= x.au);
  if (f) return f.nom ?? "";
  return (j.feries ? FERIES_FIXES.get(iso.slice(5)) : null) ?? null;
}
/** Livre-t-on ce jour-là (« 2027-01-01 ») ? Les samedis et dimanches se comptent à part (lib/livraison.ts). */
export const estFerme = (j: JoursFermes, iso: string): boolean => fermetureLe(j, iso) !== null;

/* Les fêtes du calendrier lunaire : leur jour de l'hégire, et combien de jours on ferme d'ordinaire. */
const FETES: { mois: number; jour: number; jours: number; nom: string }[] = [
  { mois: 10, jour: 1, jours: 2, nom: "Aïd el-Fitr" },
  { mois: 12, jour: 10, jours: 2, nom: "Aïd el-Idha" },
  { mois: 1, jour: 1, jours: 1, nom: "Nouvel An de l'hégire" },
  { mois: 3, jour: 12, jours: 1, nom: "Mouled" },
];
const JOUR_MS = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Les prochaines fêtes lunaires, à un jour près (la lune décide) : ce que l'écran propose d'ajouter. Vide si le serveur
 *  ne connaît pas ce calendrier. */
export function prochainesFetes(depuis: Date, nombre = 4, hegire: (d: Date) => { mois: number; jour: number } | null = jourHegire): Fermeture[] {
  const sortie: Fermeture[] = [];
  const base = Date.UTC(depuis.getUTCFullYear(), depuis.getUTCMonth(), depuis.getUTCDate(), 12);
  for (let i = 0; i < 366 && sortie.length < nombre; i += 1) {
    const d = new Date(base + i * JOUR_MS);
    const h = hegire(d);
    if (!h) return [];
    const fete = FETES.find((f) => f.mois === h.mois && f.jour === h.jour);
    if (fete) sortie.push({ du: iso(d), au: iso(new Date(d.getTime() + (fete.jours - 1) * JOUR_MS)), nom: fete.nom });
  }
  return sortie;
}

let format: Intl.DateTimeFormat | null = null;
/** Le jour et le mois de l'hégire (calendrier d'Oumm al-Qoura). */
export function jourHegire(d: Date): { mois: number; jour: number } | null {
  format ??= new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "numeric", timeZone: "UTC" });
  if (!format.resolvedOptions().calendar.startsWith("islamic")) return null;
  const p = Object.fromEntries(format.formatToParts(d).map((x) => [x.type, Number(x.value)]));
  return { mois: p.month, jour: p.day };
}

const JOUR = dateFr({ weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const jourClair = (x: string) => JOUR.format(new Date(`${x}T12:00:00Z`));
/** « mer. 10 mars 2027 », « du mer. 10 mars 2027 au jeu. 11 mars 2027 ». */
export const periodeClaire = (f: Pick<Fermeture, "du" | "au">): string => (f.du === f.au ? jourClair(f.du) : `du ${jourClair(f.du)} au ${jourClair(f.au)}`);
