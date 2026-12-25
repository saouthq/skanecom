import { estUnJour, jourLisible, jourTunis } from "@/lib/jours";
import { duMois, nomDuMois } from "@/lib/gestion/tva-mois";

/* ============================================================================
   « LIVRÉE LE » (…_livree_le.sql ; alpha, Mourad N088) — le jour de la
   livraison, pas celui du clic : il décide du mois de la vente, de sa TVA, de
   sa marge, de l'échéance d'un compte pro et du délai de retour. Les bornes
   viennent de la base (gestion_commande, `jour_livraison`).
   ========================================================================== */

export type JourDeLivraison = {
  /** Le colis est parti ce jour-là (un retrait : la commande est confirmée). */
  min: string;
  max: string;
  /** Livrée : le jour noté, s'il peut encore se corriger, sinon pourquoi ; et ce qui l'empêche d'être plus tard. */
  le?: string; possible?: boolean; raison?: string | null; borne?: string | null;
};

const MIDI = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Africa/Tunis" });

/** Le jour seul (« le 30 janvier ») quand l'heure n'est pas connue : notée après coup, la base y met midi, ou l'heure du
 *  départ. Sinon null : l'écran dit le jour et l'heure. */
export function jourSeul(livree: string, partie: string | null, maintenant = new Date()): string | null {
  const d = new Date(livree);
  const t = d.getTime();
  if (MIDI.format(d) !== "12:00:00" && t !== Date.parse(partie ?? "")) return null;
  return `le ${jourLisible(jourTunis(d), maintenant)}`;
}

/** Un mois déjà fini (« janvier 2027 ») ; null pour le mois en cours, et pour une date qu'on est en train de taper. */
export const moisFini = (jour: string, aujourdhui: string): string | null =>
  estUnJour(jour) && jour.slice(0, 7) < aujourdhui.slice(0, 7) ? nomDuMois(jour.slice(0, 7)) : null;

const majuscule = (s: string) => s.replace(/^./, (l) => l.toUpperCase());
const PREVENIR = "Si votre comptable a déjà ce mois, prévenez-le.";

/** Le jour choisi tombe dans un mois déjà fini : ce que ça change, dit avant de valider. */
export function ditMoisDeLivraison(jour: string, aujourdhui: string, nombre = 1): string | null {
  const mois = moisFini(jour, aujourdhui);
  if (!mois) return null;
  return `${majuscule(mois)} est fini : ${nombre > 1 ? "ces ventes y compteront, avec leur TVA et leur marge" : "cette vente y comptera, avec sa TVA et sa marge"}. ${PREVENIR}`;
}

/** Le jour corrigé : la vente quitte un mois pour un autre. Dans le même mois, seul le jour change. */
export function ditMoisCorrige(avant: string, jour: string, aujourdhui: string): string | null {
  if (!estUnJour(jour) || avant.slice(0, 7) === jour.slice(0, 7)) return null;
  const finis = [avant, jour].sort().map((j) => moisFini(j, aujourdhui)).filter((m) => m !== null);
  return `La vente passe ${duMois(nomDuMois(avant.slice(0, 7)))} à ${nomDuMois(jour.slice(0, 7))}, avec sa TVA et sa marge. ${finis.length > 1
    ? `Ces deux mois sont finis : leurs chiffres changent. Si votre comptable les a déjà, prévenez-le.`
    : `${majuscule(finis[0] ?? "")} est fini, et ses chiffres changent. ${PREVENIR}`}`;
}
