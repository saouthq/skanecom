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
  /** Les jours où elle est notée expédiée (prête, pour un retrait) et confirmée : ceux d'après le jour choisi reculent. Une
   *  base d'avant …136283 ne les dit pas. */
  expediee?: string | null; confirmee?: string | null;
  /** Livrée : le jour noté, s'il peut encore se corriger, sinon pourquoi ; et ce qui l'empêche d'être plus tard. */
  le?: string; possible?: boolean; raison?: string | null; borne?: string | null;
};

/** Ce que la base écrit à l'historique d'un jour corrigé. Une suite peut venir après : son départ qui recule (…136283), son
 *  échéance qui passe d'un jour à l'autre (…136205) ; l'écran garde la suite et retire ces mots, que le titre dit déjà. */
export const JOUR_CORRIGE = / : jour corrigé(?=\. |$)/;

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

export type Etapes = Pick<JourDeLivraison, "min" | "max" | "partie" | "expediee" | "confirmee">;
/** Livrée, refusée ou annulée avant le départ noté : lui aussi a été noté en retard, et il recule avec elle, sa confirmation
 *  de même (console N128). Dit avant de valider ; l'historique le garde. */
export function ditDepart(jour: string, { min, max, partie, expediee, confirmee }: Etapes, retrait: boolean, aujourdhui: string): string | null {
  if (!permis(jour, max, min)) return null;
  const dit = (j: string) => jourLisible(j, new Date(`${aujourdhui}T12:00:00Z`));
  // Prête au magasin, elle n'est partie nulle part.
  const depart = retrait ? { nom: "Sa préparation", note: "notée", le: expediee } : { nom: "Son départ", note: "noté", le: expediee ?? partie };
  const confirmation = { nom: "Sa confirmation", note: "notée", le: confirmee ?? (retrait ? partie : null) };
  const [a, b] = [depart, confirmation].filter((e) => e.le && jour < e.le);
  if (!a) return null;
  if (!b) return `${a.nom} est ${a.note} le ${dit(a.le!)} : ${a.note === "noté" ? "il" : "elle"} passera aussi au ${dit(jour)}.`;
  const suite = `${retrait ? "elles" : "ils"} passeront aussi au ${dit(jour)}.`;
  return a.le === b.le ? `${a.nom} et sa confirmation sont ${a.note}s le ${dit(a.le!)} : ${suite}`
    : `${a.nom} est ${a.note} le ${dit(a.le!)} et sa confirmation le ${dit(b.le!)} : ${suite}`;
}

/** `jours` jours après (ou avant) ce jour-là. */
export const decaleJour = (jour: string, jours: number): string => new Date(Date.parse(`${jour}T12:00:00Z`) + jours * 86_400_000).toISOString().slice(0, 10);

/** Un compte pro qui règle 30 jours après la livraison : son échéance suit le jour choisi (alpha, clients N080 : du 10 mars
 *  au 18 février, donc déjà passée, sans un mot). `echeance` : celle d'aujourd'hui, avec le jour de livraison `avant`. */
export function ditEcheance(echeance: string | null | undefined, avant: string, jour: string, { min, max }: Pick<JourDeLivraison, "min" | "max">, aujourdhui: string): string | null {
  if (!echeance || !permis(jour, max, min) || jour === avant) return null;
  const apres = decaleJour(echeance, Math.round((Date.parse(jour) - Date.parse(avant)) / 86_400_000));
  const [vieille, neuve] = [echeance, apres].map((j) => jourLisible(j, new Date(`${aujourdhui}T12:00:00Z`)));
  return `L'échéance du client passe du ${vieille} au ${neuve}${apres < aujourdhui ? ", déjà passée : sa commande sera en retard de règlement" : ""}. Pensez à le prévenir : la fiche vous donnera le message.`;
}

/** À « Livrée le », un jour ancien : le client n'a déjà plus le temps de régler. */
export function ditEcheancePassee(delai: number | null | undefined, jour: string, { min, max }: Pick<JourDeLivraison, "min" | "max">, aujourdhui: string): string | null {
  if (!delai || !permis(jour, max, min)) return null;
  const echeance = decaleJour(jour, delai);
  return echeance >= aujourdhui ? null
    : `Le client règle ${delai} jours après la livraison : son échéance sera le ${jourLisible(echeance, new Date(`${aujourdhui}T12:00:00Z`))}, déjà passée.`;
}

const majuscule = (s: string) => s.replace(/^./, (l) => l.toUpperCase());
const PREVENIR = "Si votre comptable a déjà ce mois, prévenez-le.";

/** Le jour choisi tombe dans un mois déjà fini : ce que ça change, dit avant de valider. */
export function ditMoisDeLivraison(jour: string, aujourdhui: string, nombre = 1, min?: string): string | null {
  const mois = permis(jour, aujourdhui, min) ? moisFini(jour, aujourdhui) : null;
  if (!mois) return null;
  return `${majuscule(mois)} est fini : ${nombre > 1 ? "ces ventes y compteront, avec leur TVA et leur marge" : "cette vente y comptera, avec sa TVA et sa marge"}. ${PREVENIR}`;
}

/** « Refusée le », « Annulée le » : le colis revenu, et la course du livreur, comptent ce mois-là (alpha, Mourad N103). Un retrait
 *  abandonné n'a coûté aucune course, et le bilan n'en parle pas. */
export function ditMoisDuRefus(jour: string, aujourdhui: string, min?: string, quoi: "refus" | "annulation" = "refus"): string | null {
  const mois = permis(jour, aujourdhui, min) ? moisFini(jour, aujourdhui) : null;
  return mois ? `${majuscule(mois)} est fini : ${quoi === "refus" ? "ce refus" : "cette annulation"} y comptera, avec la course du livreur. Le bilan de ce mois change.` : null;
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
