/* ============================================================================
   LES CHIFFRES DE GOOGLE, LUS — ce que l'écran « Votre boutique dans Google »,
   la console (Référencement) et le rapport mensuel tirent des relevés de
   Search Console (lib/search-console.ts, migration …_search_console) : les
   sommes d'une période, la position pondérée par les apparitions (celle que
   Google donne pour la période), l'évolution, le verdict d'indexation.
   Rien d'autre que des additions et des moyennes des chiffres de Google.
   ========================================================================== */

const JOUR_MS = 86_400_000;
/** « 2026-12-07 » décalé de n jours. */
export const decaleJour = (jour: string, n: number) => new Date(Date.parse(`${jour}T00:00:00Z`) + n * JOUR_MS).toISOString().slice(0, 10);

export type JourLu = { jour: string; clics: number; apparitions: number; position: number | null;
  nom_clics: number | null; nom_apparitions: number | null; nom_position: number | null };
export type Periode = { du: string; au: string; jours: number; clics: number; apparitions: number; ctr: number | null;
  position: number | null; nom_clics: number | null; nom_apparitions: number | null; nom_position: number | null };

/** Une moyenne de positions pondérée par les apparitions : la position que Google donne pour la période. */
function pondere(jours: JourLu[], position: (j: JourLu) => number | null, poids: (j: JourLu) => number | null): number | null {
  let somme = 0;
  let total = 0;
  for (const j of jours) {
    const p = position(j);
    const w = poids(j) ?? 0;
    if (p === null || w <= 0) continue;
    somme += p * w;
    total += w;
  }
  return total > 0 ? Math.round((somme / total) * 10) / 10 : null;
}

/** Les chiffres de Google entre deux jours (compris). */
export function periode(jours: JourLu[], du: string, au: string): Periode {
  const dedans = jours.filter((j) => j.jour >= du && j.jour <= au);
  const clics = dedans.reduce((n, j) => n + j.clics, 0);
  const apparitions = dedans.reduce((n, j) => n + j.apparitions, 0);
  const avecNom = dedans.filter((j) => j.nom_apparitions !== null);
  return {
    du, au, jours: dedans.length, clics, apparitions, ctr: apparitions > 0 ? clics / apparitions : null,
    position: pondere(dedans, (j) => j.position, (j) => j.apparitions),
    nom_clics: avecNom.length ? avecNom.reduce((n, j) => n + (j.nom_clics ?? 0), 0) : null,
    nom_apparitions: avecNom.length ? avecNom.reduce((n, j) => n + (j.nom_apparitions ?? 0), 0) : null,
    nom_position: pondere(dedans, (j) => j.nom_position, (j) => j.nom_apparitions),
  };
}

/** Les 28 derniers jours complets et les 28 d'avant (s'ils ont été demandés à Google : sinon on ne
 *  compare pas), et chaque jour de la période — « connu » à partir du premier jour demandé. */
export function deuxPeriodes(jours: JourLu[], au: string, historiqueDepuis: string | null, n = 28) {
  const du = decaleJour(au, -(n - 1));
  const avantDu = decaleJour(du, -n);
  const parJour = new Map(jours.map((j) => [j.jour, j]));
  return {
    courante: periode(jours, du, au),
    precedente: historiqueDepuis && historiqueDepuis <= avantDu ? periode(jours, avantDu, decaleJour(du, -1)) : null,
    parJour: Array.from({ length: n }, (_, i) => {
      const jour = decaleJour(du, i);
      const j = parJour.get(jour);
      return { jour, clics: j?.clics ?? 0, apparitions: j?.apparitions ?? 0, connu: Boolean(j) || (historiqueDepuis !== null && jour >= historiqueDepuis) };
    }),
  };
}

/** L'évolution d'une position (plus petite = mieux) : « 1,2 place de mieux ». `null` sans les deux. */
export function evolutionPosition(maintenant: number | null | undefined, avant: number | null | undefined): { sens: -1 | 0 | 1; texte: string } | null {
  if (maintenant == null || avant == null) return null;
  const d = Math.round((avant - maintenant) * 10) / 10;
  if (d === 0) return { sens: 0, texte: "stable" };
  const ecart = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(Math.abs(d));
  return { sens: d > 0 ? 1 : -1, texte: `${ecart} place${Math.abs(d) >= 2 ? "s" : ""} ${d > 0 ? "de mieux" : "de moins bien"}` };
}

/** Ce que veut dire le verdict de Google sur une page (URL Inspection). */
export function verdictIndexation(verdict: string | null): { mot: string; ton: "vert" | "ambre" | "rouge" | "neutre" } {
  switch (verdict) {
    case "PASS": return { mot: "Dans Google", ton: "vert" };
    case "PARTIAL": return { mot: "Dans Google, avec des réserves", ton: "ambre" };
    case "FAIL": return { mot: "Refusée par Google", ton: "rouge" };
    case "NEUTRAL": return { mot: "Pas dans Google", ton: "ambre" };
    default: return { mot: "Pas encore vue par Google", ton: "neutre" };
  }
}

/** Le haut d'une échelle de graphique, rond (1, 2 ou 5 fois une puissance de dix) : 7 → 10, 46 → 50, 130 → 200 ; rien → 1. */
export function echelleRonde(max: number): number {
  if (!(max > 0)) return 1;
  const puissance = 10 ** Math.floor(Math.log10(max));
  const r = max / puissance;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * puissance;
}
