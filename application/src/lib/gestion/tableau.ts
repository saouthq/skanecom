import type { Role } from "@/lib/console/session";

/* ============================================================================
   LE TABLEAU DE BORD (B12) — ce que rend public.gestion_tableau_de_bord, et
   les mots pour le lire : des pourcentages à la française, des durées, des
   évolutions (« ▲ 12 % », « ▼ 3 pts »).
   ========================================================================== */

/** Qui lit le tableau de bord (la base revérifie). */
export const DIRECTION: Role[] = ["proprietaire", "admin", "lecture"];

export type Synthese = {
  recues: number;
  confirmees: number;
  livrees: number;
  refusees: number;
  annulees: number;
  en_cours: number;
  a_confirmer: number;
  encaisse_millimes: number;
  perdu_millimes: number;
  panier_moyen_millimes: number;
  taux_confirmation: number | null;
  taux_refus: number | null;
  confirmation_minutes: number | null;
};

/** Le livré d'une période, ventilé (private.argent_livre) : livré = reçu + chez les livreurs + retenu.
 *  Le remboursé aux clients est déjà déduit du livré et du reçu. */
export type ArgentLivre = {
  livre_millimes: number;
  recu_millimes: number;
  chez_livreurs_millimes: number;
  retenu_millimes: number;
  rembourse_millimes: number;
};

export type Tableau = {
  jours: number;
  argent?: ArgentLivre;
  du: string;
  au: string;
  courante: Partial<Synthese>;
  precedente: Partial<Synthese>;
  par_jour: { jour: string; recues: number; livrees: number }[];
  refus_origines: { origine: string; refus: number }[];
  gouvernorats: { code: string; nom: string; arrivees: number; refusees: number; taux_refus: number }[];
  produits: { produit: string; quantite: number; montant_millimes: number }[];
  /** D'où viennent les commandes : « vitrine », ou le canal d'une commande saisie par l'équipe. */
  canaux: { canal: string; commandes: number; livrees: number; encaisse_millimes: number }[];
};

const POURCENT = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });

/** 0,724 → « 72 % » ; sans valeur → « — ». */
export function pourcent(x: number | null | undefined): string {
  return x === null || x === undefined ? "—" : POURCENT.format(x);
}

/** 45 → « 45 min » ; 130 → « 2 h 10 » ; 3000 → « 2 j ». Espaces insécables :
 *  le nombre ne se sépare pas de son unité en bout de ligne (« 13 » / « h »). */
export function duree(minutes: number): string {
  // Arrondi d'abord, découpé ensuite : 119,6 min font « 2 h », pas « 1 h 60 ».
  const n = Math.round(minutes);
  if (n < 60) return `${Math.max(1, n)}\u00a0min`;
  if (n < 48 * 60) {
    const h = Math.floor(n / 60);
    const m = n % 60;
    return m ? `${h}\u00a0h\u00a0${String(m).padStart(2, "0")}` : `${h}\u00a0h`;
  }
  return `${Math.round(n / 1440)}\u00a0j`;
}

/** L'évolution d'un chiffre : relative (« 12 % »), ou en points pour un
 *  taux (« 4 pts »). `null` quand la période précédente ne dit rien. */
export function delta(maintenant: number | null | undefined, avant: number | null | undefined, points = false): { sens: -1 | 0 | 1; texte: string } | null {
  if (maintenant === null || maintenant === undefined || avant === null || avant === undefined) return null;
  if (points) {
    const d = Math.round((maintenant - avant) * 100);
    return { sens: d > 0 ? 1 : d < 0 ? -1 : 0, texte: d === 0 ? "stable" : `${Math.abs(d)} pt${Math.abs(d) > 1 ? "s" : ""}` };
  }
  if (avant === 0) return null;
  const r = (maintenant - avant) / avant;
  const arrondi = Math.round(r * 100);
  return { sens: arrondi > 0 ? 1 : arrondi < 0 ? -1 : 0, texte: arrondi === 0 ? "stable" : `${Math.abs(arrondi)} %` };
}

/** Les commandes passées entre deux dates (gestion_chiffres_periode) et ce qu'elles sont devenues. */
export type ChiffresPeriode = {
  du: string; au: string; jours: number;
  recues: number; livrees: number; refusees: number; annulees: number; en_cours: number;
  encaisse_millimes: number; en_cours_millimes: number; perdu_millimes: number; panier_moyen_millimes: number;
  argent?: ArgentLivre;
};

/** [libellé, millimes] : reçu, chez les livreurs, retenu, rendu — seulement ce qui n'est pas nul. */
export function ventilation(a: ArgentLivre | undefined): [string, number][] {
  if (!a) return [];
  return ([
    ["Reçu", a.recu_millimes],
    ["Chez les livreurs", a.chez_livreurs_millimes],
    ["Retenu par les livreurs", a.retenu_millimes],
    ["Rendu aux clients", a.rembourse_millimes],
  ] as [string, number][]).filter(([, m]) => Number(m) !== 0);
}
