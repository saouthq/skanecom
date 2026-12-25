import type { ChoixLieu } from "@/lib/gestion/lieux";

/* ============================================================================
   LA TVA DU MOIS (…_tva_du_mois.sql) — ce que rend gestion_tva_periode : taux
   par taux, ce qui a été vendu, ce qui a été rendu, ce qui reste à déclarer.
   La base calcule tout, en millimes ; ici, le mois demandé et ses phrases.
   ========================================================================== */

export type LigneTva = {
  taux: number;
  ventes_ht: number; ventes_tva: number; ventes_ttc: number;
  retours_ht: number; retours_tva: number; retours_ttc: number;
  /** À déclarer : les ventes moins les retours. */
  ht: number; tva: number; ttc: number;
};
export type TvaPeriode = {
  du: string; au: string; lieux: ChoixLieu[] | null;
  ventes: number; retours: number;
  taux: LigneTva[];
  total: { ht: number; tva: number; ttc: number; ventes_ttc: number; retours_ttc: number };
  /** Les articles sans taux : leur montant, sans HT ni TVA. */
  sans_taux: { ventes_ttc: number; retours_ttc: number } | null;
  livraison: { taux: number | null; ttc: number };
  par_avoir: number;
  /** Des factures ont été faites ce mois-là : la page des factures fait le rapprochement. */
  factures: boolean;
  skanfact: boolean;
};

const MOIS = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const cle = (an: number, mois: number) => `${an}-${String(mois).padStart(2, "0")}`;

/** Le mois demandé (« 2026-12 »), son premier et son dernier jour, ses voisins ; à défaut, ou dans l'avenir, le mois
 *  d'`aujourdhui` (AAAA-MM-JJ, à Tunis). Pas de mois suivant après celui-là. */
export function moisDeTva(demande: string | undefined, aujourdhui: string): { cle: string; nom: string; du: string; au: string; avant: string; apres: string | null; enCours: boolean } {
  const courant = aujourdhui.slice(0, 7);
  const c = /^20\d{2}-(0[1-9]|1[0-2])$/.test(demande ?? "") && demande! <= courant ? demande! : courant;
  const [an, mois] = c.split("-").map(Number);
  const dernier = new Date(Date.UTC(an, mois, 0)).getUTCDate();
  return {
    cle: c, nom: MOIS.format(new Date(Date.UTC(an, mois - 1, 1))), du: `${c}-01`, au: `${c}-${String(dernier).padStart(2, "0")}`,
    avant: mois === 1 ? cle(an - 1, 12) : cle(an, mois - 1),
    apres: c === courant ? null : mois === 12 ? cle(an + 1, 1) : cle(an, mois + 1),
    enCours: c === courant,
  };
}

/** « 2026-12 » → « décembre 2026 ». */
export const nomDuMois = (c: string): string => MOIS.format(new Date(`${c}-01T00:00:00Z`));

/** « décembre 2026 » → « de décembre 2026 », « d'octobre 2026 ». */
export const duMois = (nom: string): string => (/^[aeiouéh]/i.test(nom) ? `d'${nom}` : `de ${nom}`);
