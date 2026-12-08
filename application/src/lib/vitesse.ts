/* ============================================================================
   LA VITESSE RÉELLE DES PAGES (migration …_referencement_vitesse) — ce que
   les navigateurs des visiteurs ont mesuré : la valeur que 75 % des pages
   vues ne dépassent pas, celle que Google retient pour classer (« Core Web
   Vitals »). Trois mesures, chacune avec ses deux seuils publics : rapide,
   à améliorer, lente. Lue au backoffice (Visites) et à la console
   (Référencement : toutes les boutiques d'un coup d'œil).
   ========================================================================== */

export type CleVitesse = "lcp" | "inp" | "cls";
export type MesureVitesse = { n: number; p75: number | null };
export type VerdictVitesse = "rapide" | "moyenne" | "lente";

/** Les seuils publics de Google : affichage 2,5 s / 4 s, réaction 200 / 500 ms, stabilité 0,10 / 0,25. */
export const SEUILS_VITESSE: Record<CleVitesse, readonly [number, number]> = { lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25] };
/** Assez de pages vues pour qu'un chiffre veuille dire quelque chose. */
export const MESURES_MINIMUM = 20;
export const CLES_VITESSE: CleVitesse[] = ["lcp", "inp", "cls"];

const DECIMAL = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const CENTIEME = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** « 2,6 s », « 180 ms », « 0,05 ». */
export function vitesseLisible(cle: CleVitesse, v: number): string {
  if (cle === "cls") return CENTIEME.format(v);
  return v >= 1000 ? `${DECIMAL.format(v / 1000)} s` : `${Math.round(v)} ms`;
}

export function verdictVitesse(cle: CleVitesse, v: number): VerdictVitesse {
  const [bon, moyen] = SEUILS_VITESSE[cle];
  return v <= bon ? "rapide" : v <= moyen ? "moyenne" : "lente";
}

/** La mesure compte-t-elle (assez de pages vues, une valeur) ? */
export const assezMesuree = (m: MesureVitesse | null | undefined): m is { n: number; p75: number } =>
  Boolean(m && m.n >= MESURES_MINIMUM && m.p75 !== null);

/** Le verdict d'un appareil : le pire des trois (Google ne dit « bonne » une page que si les trois le sont),
 *  parmi les mesures assez fournies ; `null` sans aucune. `pire` : la mesure qui le donne. */
export function verdictAppareil(m: Record<CleVitesse, MesureVitesse>): { verdict: VerdictVitesse | null; pire: CleVitesse | null; pages: number } {
  const ordre: VerdictVitesse[] = ["rapide", "moyenne", "lente"];
  let verdict: VerdictVitesse | null = null;
  let pire: CleVitesse | null = null;
  for (const cle of CLES_VITESSE) {
    const x = m[cle];
    if (!assezMesuree(x)) continue;
    const v = verdictVitesse(cle, x.p75);
    if (verdict === null || ordre.indexOf(v) > ordre.indexOf(verdict)) {
      verdict = v;
      pire = cle;
    }
  }
  return { verdict, pire, pages: Math.max(...CLES_VITESSE.map((c) => m[c]?.n ?? 0)) };
}
