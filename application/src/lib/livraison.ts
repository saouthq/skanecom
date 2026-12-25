import { AUCUN_JOUR_FERME, estFerme, jourLisible, jourTunis, lisFermetures, type JoursFermes } from "./jours";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LA FENÊTRE DE LIVRAISON — « livré entre le jeu. 2 et le mar. 7 oct. » :
   le délai de la boutique (l'enveloppe réelle de ses zones, en jours ouvrés,
   lib/boutique.ts) compté à partir d'aujourd'hui à l'heure de Tunis, du
   lundi au vendredi (le premier jour compté est le prochain jour ouvré),
   sans les jours fériés ni ceux où la boutique ne livre pas (lib/jours.ts).
   ========================================================================== */

const JOUR_MS = 86_400_000;
const JOUR = dateFr({ weekday: "short", day: "numeric", timeZone: "UTC" });
const JOUR_MOIS = dateFr({ weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const MOIS = new Intl.DateTimeFormat("fr-FR", { month: "numeric", timeZone: "UTC" });

/** Aujourd'hui à Tunis, à midi UTC (l'arithmétique des jours sans fuseau). */
function aujourdhuiTunis(maintenant: Date): Date {
  const [a, m, j] = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(maintenant).split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, j, 12));
}

/** Le n-ième jour ouvré (lundi–vendredi, hors jours fermés) après `depart`. */
function joursOuvres(depart: Date, n: number, fermes: JoursFermes): Date {
  let d = depart;
  for (let compte = 0; compte < n; ) {
    d = new Date(d.getTime() + JOUR_MS);
    const jour = d.getUTCDay();
    if (jour !== 0 && jour !== 6 && !estFerme(fermes, d.toISOString().slice(0, 10))) compte++;
  }
  return d;
}

export function fenetreLivraison(min: number, max: number, maintenant = new Date(), fermes: JoursFermes = AUCUN_JOUR_FERME): { du: Date; au: Date } {
  const base = aujourdhuiTunis(maintenant);
  return { du: joursOuvres(base, Math.max(1, min), fermes), au: joursOuvres(base, Math.max(1, min, max), fermes) };
}

/** « entre le jeu. 2 et le mar. 7 oct. », « le jeu. 1er oct. ». */
export function texteFenetre({ du, au }: { du: Date; au: Date }): string {
  if (du.getTime() === au.getTime()) return `le ${JOUR_MOIS.format(au)}`;
  const memeMois = MOIS.format(du) === MOIS.format(au);
  return `entre le ${(memeMois ? JOUR : JOUR_MOIS).format(du)} et le ${JOUR_MOIS.format(au)}`;
}

/** Le délai d'une commande confirmée, tel que la base le rend (private.livraison_prevue). */
export type LivraisonPrevue = { min: number; max: number; depuis: string; feries: boolean; fermes: string | null };

const fenetrePrevue = (p: LivraisonPrevue) => fenetreLivraison(p.min, p.max, new Date(p.depuis), { feries: p.feries, fermetures: lisFermetures(p.fermes) });

/** La même fenêtre que sur la fiche, comptée depuis la confirmation. Passée, c'est un retard (retardDe). */
export function livraisonPrevue(p: LivraisonPrevue | null | undefined, maintenant = new Date()): string | null {
  if (!p) return null;
  const f = fenetrePrevue(p);
  const auj = aujourdhuiTunis(maintenant);
  if (f.au < auj) return null;
  return texteFenetre(f.du < auj ? { du: auj, au: f.au } : f);
}

/** Le dernier jour annoncé, « 2027-01-22 » (la base compte pareil : private.arrivee_prevue). */
export const arriveePrevue = (p: LivraisonPrevue): string => fenetrePrevue(p).au.toISOString().slice(0, 10);

/** « 22 janvier » : le dernier jour annoncé, quand il est passé (alpha, clients N071). null : pas en retard, ou rien d'annoncé. */
export function retardDe(p: LivraisonPrevue | null | undefined, maintenant = new Date()): string | null {
  const jour = p ? arriveePrevue(p) : null;
  return jour && jour < jourTunis(maintenant) ? jourAnnonce(jour, maintenant) : null;
}

/** « 2027-01-22 » en « 22 janvier », « 1er février ». */
export const jourAnnonce = (jour: string, maintenant = new Date()): string => jourLisible(jour, maintenant).replace(/^1 /, "1er ");
