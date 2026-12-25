import { estUnJour, jourLisible, jourTunis } from "@/lib/jours";
import { duMois, nomDuMois } from "@/lib/gestion/tva-mois";

/* ============================================================================
   « LIVRÉE LE » (…_livree_le.sql ; alpha, Mourad N088) — le jour de la
   livraison, pas celui du clic : il décide du mois de la vente, de sa TVA, de
   sa marge, de l'échéance d'un compte pro et du délai de retour. Les bornes
   viennent de la base (gestion_commande, `jour_livraison`).
   ========================================================================== */

export type JourDeLivraison = {
  /** Le jour de la commande. */
  min: string;
  max: string;
  /** Le jour où son départ est noté (un retrait : sa confirmation). Livrée avant : lui aussi a été noté en retard, il recule. */
  partie?: string;
  /** Livrée : le jour noté, s'il peut encore se corriger, sinon pourquoi ; et ce qui l'empêche d'être plus tard. */
  le?: string; possible?: boolean; raison?: string | null; borne?: string | null;
};

const MIDI = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Africa/Tunis" });

/** Le jour seul (« le 30 janvier ») quand l'heure n'est pas connue : notée après coup, la base y met midi, ou l'heure du
 *  départ ; un départ qui recule prend celle de la livraison (`autre`, l'un pour l'autre). Sinon null : l'écran dit le jour
 *  et l'heure. */
export function jourSeul(quand: string, autre: string | null, maintenant = new Date()): string | null {
  const d = new Date(quand);
  const t = d.getTime();
  if (MIDI.format(d) !== "12:00:00" && t !== Date.parse(autre ?? "")) return null;
  return `le ${jourLisible(jourTunis(d), maintenant)}`;
}

/** Un mois déjà fini (« janvier 2027 ») ; null pour le mois en cours, et pour une date qu'on est en train de taper. */
export const moisFini = (jour: string, aujourdhui: string): string | null =>
  estUnJour(jour) && jour.slice(0, 7) < aujourdhui.slice(0, 7) ? nomDuMois(jour.slice(0, 7)) : null;

/** Un jour que le champ accepte : une date à moitié tapée, ou hors des bornes, ne fait rien dire. */
const permis = (jour: string, max: string, min = ""): boolean => estUnJour(jour) && jour >= min && jour <= max;

/** Livrée avant le départ noté : lui aussi a été noté en retard, et il recule avec elle. Dit avant de valider. */
export function ditDepart(jour: string, { min, max, partie }: Pick<JourDeLivraison, "min" | "max" | "partie">, retrait: boolean, aujourdhui: string): string | null {
  if (!partie || !permis(jour, max, min) || jour >= partie) return null;
  const [note, dit] = [partie, jour].map((j) => jourLisible(j, new Date(`${aujourdhui}T12:00:00Z`)));
  return retrait ? `Sa confirmation est notée le ${note} : elle passera aussi au ${dit}.` : `Son départ est noté le ${note} : il passera aussi au ${dit}.`;
}

const majuscule = (s: string) => s.replace(/^./, (l) => l.toUpperCase());
const PREVENIR = "Si votre comptable a déjà ce mois, prévenez-le.";

/** Le jour choisi tombe dans un mois déjà fini : ce que ça change, dit avant de valider. */
export function ditMoisDeLivraison(jour: string, aujourdhui: string, nombre = 1, min?: string): string | null {
  const mois = permis(jour, aujourdhui, min) ? moisFini(jour, aujourdhui) : null;
  if (!mois) return null;
  return `${majuscule(mois)} est fini : ${nombre > 1 ? "ces ventes y compteront, avec leur TVA et leur marge" : "cette vente y comptera, avec sa TVA et sa marge"}. ${PREVENIR}`;
}

/** Le jour corrigé : la vente quitte un mois pour un autre. Dans le même mois, seul le jour change. `aujourdhui` dit quels
 *  mois sont finis : le dernier jour permis, lui, peut être ancien (le jour où le livreur a rendu son argent). */
export function ditMoisCorrige(avant: string, jour: string, { min, max }: Pick<JourDeLivraison, "min" | "max">, aujourdhui: string): string | null {
  if (!permis(jour, max, min) || avant.slice(0, 7) === jour.slice(0, 7)) return null;
  const finis = [avant, jour].sort().map((j) => moisFini(j, aujourdhui)).filter((m) => m !== null);
  return `La vente passe ${duMois(nomDuMois(avant.slice(0, 7)))} à ${nomDuMois(jour.slice(0, 7))}, avec sa TVA et sa marge. ${finis.length > 1
    ? `Ces deux mois sont finis : leurs chiffres changent. Si votre comptable les a déjà, prévenez-le.`
    : `${majuscule(finis[0]!)} est fini, et ses chiffres changent. ${PREVENIR}`}`;
}
