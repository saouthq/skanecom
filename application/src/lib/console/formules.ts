/* ============================================================================
   LES FORMULES — ce que SkanEcom vend (supabase/migrations/…_formules.sql).
   Une formule ouvre des droits : des fonctions que le commerçant allume
   dans ses réglages, et des modules que la console active.
   ========================================================================== */

import { enNombre } from "@/lib/gestion/mots";
import { formateMontant } from "@/lib/prix";

/* Le prix d'une formule est HORS TAXE : c'est celui de la facture que SkanFact établit, la TVA en plus.
   Il se dit « HT » partout, et le TTC à côté là où un commerçant le lit (alpha, 23/12 : « 49,000 TND par
   mois » se lisait TTC, la facture disait 58,310). */
export const TVA_ABONNEMENT = 19;
export const ttcAbonnement = (millimesHt: number): number => Math.round((millimesHt * (100 + TVA_ABONNEMENT)) / 100);

/** Le plus grand hors taxe dont le tout compris ne dépasse pas ce prix (private.abonnement_ht) : 49,000 n'a pas de
 *  hors taxe juste au millime (41,176 donne 48,999 ; 41,177 donne 49,001). */
export function htAbonnement(millimesTtc: number, taux: number = TVA_ABONNEMENT): number {
  const ttc = (ht: number) => ht + Math.round((ht * taux) / 100);
  let ht = Math.floor((millimesTtc * 100) / (100 + taux)) + 1;
  while (ht > 0 && ttc(ht) > millimesTtc) ht -= 1;
  return ht;
}

/** Un prix, comme la facture le découpe : le hors taxe, la TVA, et le millime d'arrondi (sans TVA) qui fait
 *  tomber juste un prix convenu tout compris. */
export type Decoupe = { ht: number; tva: number; arrondi: number; ttc: number };
export function decoupe(ht: number, ttcConvenu: number | null = null, taux: number = TVA_ABONNEMENT): Decoupe {
  const tva = Math.round((ht * taux) / 100);
  const ttc = ttcConvenu ?? ht + tva;
  return { ht, tva, arrondi: ttc - ht - tva, ttc };
}

/** Ce qu'une boutique paie (private.offre_de) : sa formule, son prix mensuel, sa prochaine facture. */
export type Offre = {
  formule: string | null;
  /** Hors taxe. */
  prix: number | null;
  /** Tout compris ; absent d'un accord d'avant (…_factures_du_mois). */
  ttc?: number | null;
  /** C'est le prix tout compris qui a été convenu, pas le hors taxe. */
  ttc_fixe?: boolean;
  prochaine_le: string | null;
  /** La date vient de ce qu'on a convenu : aucun contrat ne la porte encore. */
  convenue?: boolean;
  /** La première facture convenue pour ce jour n'est jamais partie (private.premiere_facture_passee). */
  premiere_passee?: string | null;
  periode: "mois" | "trimestre" | "annee" | null;
};
type Prix = Pick<Offre, "prix" | "ttc" | "ttc_fixe">;

/** Le prix par mois, dit partout de la même façon : le montant convenu d'abord, l'autre à côté.
 *  « 49,000 TND HT », « soit 58,310 TND avec la TVA (19 %) » ; ou « 49,000 TND TTC », « dont 41,176 TND HT ».
 *  null tant qu'aucun prix n'est fixé. */
export function prixDit(o: Prix | null | undefined): { montant: string; suite: string; phrase: string } | null {
  if (!o || o.prix === null || o.prix === undefined) return null;
  const ttc = o.ttc ?? ttcAbonnement(o.prix);
  const [montant, suite] = o.ttc_fixe
    ? [`${formateMontant(ttc)} TND TTC`, `dont ${formateMontant(o.prix)} TND HT`]
    : [`${formateMontant(o.prix)} TND HT`, `soit ${formateMontant(ttc)} TND avec la TVA (${TVA_ABONNEMENT} %)`];
  return { montant, suite, phrase: `${montant} par mois, ${suite}` };
}

/** « Formule Essentiel, 49,000 TND HT par mois (58,310 TND avec la TVA) » ; rien tant qu'aucun prix n'est fixé. */
export function phraseOffre(o: (Prix & Pick<Offre, "formule">) | null | undefined): string | null {
  const p = prixDit(o);
  return p && o ? `${o.formule ? `Formule ${o.formule}` : SANS_FORMULE}, ${p.montant} par mois (${p.suite.replace(/^soit /, "").replace(` (${TVA_ABONNEMENT} %)`, "")})` : null;
}

export type Droit = {
  code: string;
  genre: "reglage" | "module";
  groupe: string;
  libelle: string;
  description: string | null;
  disponible: boolean;
};

export type Formule = {
  code: string;
  nom: string;
  description: string | null;
  prix: number | null;
  position: number;
  droits: string[];
  boutiques: number;
  /** Les envois compris par mois (null : pas encore décidé), réglés dans la page Consommation. */
  quotas?: { emails: number | null; sms: number | null; prix_sms: number | null; prix_emails: number | null };
};

export type DonneesFormules = {
  formules: Formule[];
  droits: Droit[];
  boutiques: { id: string; slug: string; nom: string; formule: string | null; demonstration: boolean; statut?: string }[];
};

export const GROUPES_DROITS: { cle: string; titre: string; aide: string }[] = [
  { cle: "fideliser", titre: "Faire revenir", aide: "Ce qui ramène l'acheteur." },
  { cle: "vendre", titre: "Vendre plus", aide: "Ce qui fait passer de la fiche à la commande." },
  { cle: "mesurer", titre: "Mesurer", aide: "Savoir ce que rapportent la vitrine et la publicité." },
  { cle: "modules", titre: "Modules", aide: "Activés par la console, dans la limite de la formule." },
];

/** Un module fermé à une boutique, dit à la console : hors de sa formule (et la première qui l'ouvre), ou dans sa
 *  formule mais retiré à elle seule. On disait « Hors formule, vient avec Pro » d'une boutique en Pro (alpha, N103). */
export function pourquoiFerme(droit: string, sienne: { nom: string; droits: string[] } | null, formules: { nom: string; droits: string[] }[]): { titre: string; aide: string; geste: string } {
  if (!sienne || sienne.droits.includes(droit)) {
    return { titre: "Retiré à cette boutique", aide: sienne ? `La formule ${sienne.nom} l'ouvre` : "« Sur mesure » l'ouvre", geste: "Lui rendre et activer" };
  }
  const autre = formules.find((f) => f.droits.includes(droit));
  return { titre: "Hors formule", aide: autre ? `Vient avec ${autre.nom}` : "Aucune formule ne l'ouvre", geste: "Lui ouvrir et activer" };
}

/** Ce qui est fermé à une boutique, dit à elle : ce qu'une formule supérieure ouvre, et le reste (retiré à elle seule, ou
 *  dans aucune formule), que SkanEcom ouvre sur demande. `requises` : la formule qui ouvre chacune, null s'il n'y en a pas.
 *  On comptait tout ensemble : une boutique en Pro lisait qu'une « formule supérieure » l'attendait (alpha, N103). */
export function fermeesDites(requises: unknown[]): string {
  const avec = requises.filter((r) => r !== null).length;
  const reste = requises.length - avec;
  return [
    avec ? `${enNombre(avec)} fonction${avec > 1 ? "s viennent" : " vient"} avec une formule supérieure` : null,
    reste ? `${enNombre(reste)} ${avec ? "autre" : "fonction"}${reste > 1 ? "s s'ouvrent" : " s'ouvre"} sur demande` : null,
  ].filter(Boolean).join(", ");
}

/** « Sur mesure » : une boutique sans formule, où tout est ouvert. */
export const SANS_FORMULE = "Sur mesure";
