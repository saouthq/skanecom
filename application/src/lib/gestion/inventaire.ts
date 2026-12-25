import type { ChoixLieu } from "@/lib/gestion/lieux";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   CE QUI A ÉTÉ COMPTÉ (…_comptages.sql ; alpha, mourad N091) — sur la liste à
   compter, « Compté le 8 février par Bilel » ; à deux dans le même rayon,
   chacun voit ce que l'autre a enregistré. Et la feuille d'inventaire à
   donner au comptable : attendu, compté, écart, valeur au prix d'achat.
   Un écart énorme se demande avant de s'enregistrer.
   ========================================================================== */

const TUNIS = { timeZone: "Africa/Tunis" } as const;
const CLE_JOUR = new Intl.DateTimeFormat("en-CA", TUNIS);
const HEURE = dateFr({ hour: "2-digit", minute: "2-digit", ...TUNIS });
const JOUR = dateFr({ day: "numeric", month: "long", ...TUNIS });
const JOUR_AN = dateFr({ day: "numeric", month: "long", year: "numeric", ...TUNIS });
const COURT = dateFr({ day: "numeric", month: "short", ...TUNIS });

/** « à 09:16 » (aujourd'hui), « le 8 février », « le 8 février 2026 » (une autre année). */
export function quandCompte(iso: string, maintenant: Date): { phrase: string; court: string } {
  const le = new Date(iso);
  const jour = CLE_JOUR.format(le), auj = CLE_JOUR.format(maintenant);
  if (jour === auj) return { phrase: `à ${HEURE.format(le)}`, court: HEURE.format(le) };
  return { phrase: `le ${(jour.slice(0, 4) === auj.slice(0, 4) ? JOUR : JOUR_AN).format(le)}`, court: COURT.format(le) };
}

const SEMAINE = 7 * 24 * 60 * 60 * 1000;
/** Compté depuis une semaine : c'est l'inventaire en cours (la durée d'un comptage gardé sur l'appareil). */
export const estRecent = (iso: string, maintenant: Date) => maintenant.getTime() - new Date(iso).getTime() < SEMAINE;

export type Compte = { compte?: number; compte_le?: string; compte_par?: string | null };
/** Ce que la ligne en dit, prêt à afficher ; absent si elle n'a jamais été comptée. */
export type Fait = { phrase: string; court: string; recent: boolean; par: string };
export function faitDe(l: Compte, nomDe: (qui: string) => string, maintenant: Date): Fait | undefined {
  if (!l.compte_le) return undefined;
  const q = quandCompte(l.compte_le, maintenant);
  const par = l.compte_par ? nomDe(l.compte_par) : "";
  return { phrase: `Compté ${q.phrase}${par ? ` par ${par}` : ""} : ${l.compte ?? 0}`, court: q.court, recent: estRecent(l.compte_le, maintenant), par };
}

/** Où en est le rayon : ce qui est compté depuis une semaine, par qui, ce qui reste. */
export function avancement(faits: (Fait | undefined)[]): { comptees: number; reste: number; par: [string, number][] } {
  const recents = faits.filter((f): f is Fait => !!f?.recent);
  const par = new Map<string, number>();
  for (const f of recents) if (f.par) par.set(f.par, (par.get(f.par) ?? 0) + 1);
  return { comptees: recents.length, reste: faits.length - recents.length, par: [...par].sort((a, b) => b[1] - a[1]) };
}

/** Un écart qui ressemble à une faute de frappe : cinquante pièces, ou dix quand c'est la moitié de ce qu'on attendait. */
export function ecartEnorme(attendu: number, compte: number): boolean {
  const e = Math.abs(compte - attendu);
  return e >= 50 || (e >= 10 && e * 2 >= attendu);
}

/** Un code lu que l'écran n'a pas : inconnu de la boutique, ou l'article d'un autre rayon. `ici` : « pas dans ce rayon ».
 *  `article` : null, personne ne le porte ; undefined, on n'a pas pu demander. */
export function phraseCodeLu(code: string, article: { nom: string; rayon: string | null } | null | undefined, ici: string): string {
  if (article === null) return `« ${code} » : aucun article ne porte ce code.`;
  if (!article) return `« ${code} » : ${ici}.`;
  return `${article.nom} : ${ici}${article.rayon ? `, il est rangé dans « ${article.rayon} »` : ""}.`;
}

/* ---- La feuille ---- */
export type LigneFeuille = {
  rayon: string | null; produit_id: string; produit: string; declinaison: string | null; reference: string | null; code_barres: string | null; lieu: string | null;
  attendu: number; compte: number; ecart: number; compte_le: string; compte_par: string | null; vente: number; valeur_vente: number;
  /** Prix d'achat hors taxe et valeurs, en millimes ; null : pas de prix d'achat. Absents si `achats` est faux. */
  achat?: number | null; valeur_achat?: number | null; prix_du_jour?: boolean;
  /** L'écart au prix d'achat ; au prix de vente si `achats` est faux. */
  valeur_ecart: number | null;
};
export type FeuilleInventaire = {
  /** `achats` : la feuille est au prix d'achat. `achats_reserves` : la boutique les suit, mais ce rôle ne les lit pas. */
  du: string; au: string; achats: boolean; achats_reserves: boolean; lieux: ChoixLieu[] | null; lieu: { id: string; nom: string } | null;
  jours: { le: string; versions: number }[]; lignes: LigneFeuille[];
};
export type SommeFeuille = {
  versions: number; pieces: number; attendu: number; valeur: number; justes: number;
  /** Ce qui manque et ce qui est en trop : des pièces, et leur valeur. */
  manque: number; valeur_manque: number; trop: number; valeur_trop: number;
  /** Versions sans prix d'achat ; versions dont le prix a été écrit après le comptage. */
  sans_prix: number; prix_du_jour: number;
};

export function sommeFeuille(lignes: LigneFeuille[], achats: boolean): SommeFeuille {
  const s: SommeFeuille = { versions: lignes.length, pieces: 0, attendu: 0, valeur: 0, justes: 0, manque: 0, valeur_manque: 0, trop: 0, valeur_trop: 0, sans_prix: 0, prix_du_jour: 0 };
  for (const l of lignes) {
    s.pieces += l.compte;
    s.attendu += l.attendu;
    s.valeur += (achats ? l.valeur_achat : l.valeur_vente) ?? 0;
    if (l.ecart < 0) { s.manque -= l.ecart; s.valeur_manque -= l.valeur_ecart ?? 0; }
    else if (l.ecart > 0) { s.trop += l.ecart; s.valeur_trop += l.valeur_ecart ?? 0; }
    else s.justes += 1;
    if (achats && l.achat == null) s.sans_prix += 1;
    if (achats && l.prix_du_jour) s.prix_du_jour += 1;
  }
  return s;
}

/** Les lignes d'un même rayon ensemble, dans l'ordre où la base les rend. */
export function parRayon(lignes: LigneFeuille[]): { nom: string; lignes: LigneFeuille[] }[] {
  const g = new Map<string, LigneFeuille[]>();
  for (const l of lignes) g.set(l.rayon ?? "Sans rayon", [...(g.get(l.rayon ?? "Sans rayon") ?? []), l]);
  return [...g].map(([nom, ls]) => ({ nom, lignes: ls }));
}

/** Les jours demandés dans l'adresse, s'ils existent et ne sont pas dans l'avenir ; un seul jour : du = au. */
export function joursDemandes(du: string | undefined, au: string | undefined, aujourdhui: string): { du: string | null; au: string | null } {
  const bon = (d: string | undefined) => (d && /^20\d{2}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))
    && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d && d <= aujourdhui ? d : null);
  const a = bon(du), b = bon(au);
  if (a && b) return a <= b ? { du: a, au: b } : { du: b, au: a };
  return { du: a ?? b, au: b ?? a };
}
