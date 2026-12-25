import type { Role } from "@/lib/console/session";
import { enNombre } from "./mots";
import type { ChoixLieu } from "./lieux";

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
  /** Parmi elles, perdus par le livreur : ceux-là ne sont pas revenus (…_chiffres_qui_se_disent). */
  colis_perdus?: number;
  /** Confirmées en arrivant (saisies au téléphone, ou confirmées d'office) : hors du taux de confirmation. */
  confirmees_d_emblee?: number;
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

/** Le livré d'une période, ventilé (private.argent_livre) : livré = reçu + chez les livreurs + à régler + retenu.
 *  Le remboursé aux clients est déjà déduit du livré et du reçu. */
export type ArgentLivre = {
  livre_millimes: number;
  recu_millimes: number;
  chez_livreurs_millimes: number;
  /** Livré à un client professionnel qui règle à échéance, et pas encore réglé. */
  a_regler_millimes?: number;
  /** Attendu moins reçu sur les versements : ce que le livreur garde par colis, et ce qui manque. */
  retenu_millimes: number;
  /** Parmi le retenu : ses frais, convenus au versement (…_frais_du_livreur). */
  dont_frais_millimes?: number;
  /** Parmi le retenu : sur des versements où personne n'a noté ses frais ; on ne sait pas les séparer de ce qui manque. */
  retenu_sans_detail_millimes?: number;
  /** Réglé par un chèque ou une traite qui attend sa date : pas encore à la banque (…_recu_pour_de_vrai). */
  a_porter_millimes?: number;
  rembourse_millimes: number;
  /** Livré et payé avec un avoir : aucun dinar n'est entré (…_avoir_au_bout). */
  par_avoir_millimes?: number;
  /** Parmi le rendu : en avoir, ou déduit d'une dette ; aucun dinar n'est sorti. */
  rendu_avoir_millimes?: number;
  deduit_millimes?: number;
  /** Déduit sur les ventes de la période : pas la même somme, quand la pièce d'un échange est rapportée un autre mois. */
  deduit_ici_millimes?: number;
  /** Parmi le rendu : l'écart d'un échange que le livreur a avancé ; il est déjà en moins « Chez les livreurs ». */
  remis_livreur_millimes?: number;
};

/** Ce qui a été remis aux clients entre deux dates, retours déduits (private.remis_entre) : compté au jour de la
 *  livraison, pas à celui de la commande (bêta, Slim S029 : un colis livré hier manquait aux « 7 jours »). */
export type Remis = { nombre: number; montant_millimes: number; /** Une pièce contre une autre : à part, ce n'est pas une vente de plus (…_versement_et_comptes). */ echanges?: number };
/** « 17 commandes livrées et 2 échanges » : les mêmes mots au tableau de bord, au mois en argent et à la TVA, qui disaient
 *  17 d'un côté et 19 de l'autre (alpha, Nadia N115). */
export const ditLivrees = (nombre: number, echanges = 0, mot: "commande" | "vente" = "commande"): string =>
  [nombre || !echanges ? `${enNombre(nombre)} ${mot}${nombre > 1 ? "s" : ""}${mot === "commande" ? ` livrée${nombre > 1 ? "s" : ""}` : ""}` : null,
    echanges ? `${enNombre(echanges)} échange${echanges > 1 ? "s" : ""}` : null].filter(Boolean).join(" et ");

export type Tableau = {
  jours: number;
  argent?: ArgentLivre;
  remis: { courante: Remis; precedente: Remis };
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
  /** Plusieurs lieux de stock (…_voir_par_magasin) : le choix, et les lieux côte à côte ; null à un seul. */
  lieux?: ChoixLieu[] | null;
  par_lieu?: ParLieu[] | null;
};

export type ParLieu = ChoixLieu & { recues: number; livrees: number; retraits: number; comptoir: number; encaisse_millimes: number };

/** Les commandes de la période qui n'ont pas de lieu : passées avant que la boutique ne nomme les siens. */
export function sansLieu(recues: number | undefined, lieux: ParLieu[]): number {
  return Math.max(0, (recues ?? 0) - lieux.reduce((n, l) => n + l.recues, 0));
}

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

/** Les jours nommés sous le graphique : chacun sur une semaine, un par semaine sur un mois, un par mois au-delà. */
export function reperes(n: number): number[] {
  const pas = n <= 7 ? 1 : n <= 31 ? 7 : 30;
  const r = Array.from({ length: Math.ceil(n / pas) }, (_, i) => i * pas);
  // Le dernier jour ferme l'axe : le repère juste avant s'efface s'il le touche.
  if (n > 7) { if (n - 1 - r[r.length - 1] < pas / 2) r.pop(); r.push(n - 1); }
  return r;
}

/** « 8 colis refusés, dont 1 perdu » : perdu par le livreur, il n'est pas revenu (alpha, Nadia N095). */
export function colisRefuses(refuses: number, perdus = 0): string {
  const s = (n: number) => (n > 1 ? "s" : "");
  if (perdus > 0 && perdus >= refuses) return `${refuses} colis perdu${s(refuses)}`;
  return `${refuses} colis refusé${s(refuses)}${perdus > 0 ? `, dont ${perdus} perdu${s(perdus)}` : ""}`;
}

/** Ce que compte le taux de confirmation, sous le taux : « 36 confirmées » à côté de 87 % ne se comprenait pas quand les
 *  commandes confirmées en arrivant n'y sont pas (alpha, Nadia N102). */
export function calculConfirmation(c: { recues: number; confirmees: number; a_confirmer: number; confirmees_d_emblee?: number }): string[] {
  const s = (n: number) => (n > 1 ? "s" : "");
  const emblee = c.confirmees_d_emblee ?? 0;
  const confirmees = c.confirmees - emblee;
  const traitees = c.recues - c.a_confirmer - emblee;
  return [
    traitees > 0 ? `${confirmees} confirmée${s(confirmees)} sur ${traitees} traitée${s(traitees)}` : `${c.confirmees} confirmée${s(c.confirmees)}`,
    ...(traitees > 0 && emblee > 0 ? [`sans compter ${emblee} confirmée${s(emblee)} en arrivant`] : []),
  ];
}

/** Les commandes passées entre deux dates (gestion_chiffres_periode) et ce qu'elles sont devenues. */
export type ChiffresPeriode = {
  du: string; au: string; jours: number;
  recues: number; livrees: number; refusees: number; colis_perdus?: number; annulees: number; /** … alors que le colis était parti (…_annuler_apres_le_depart). */ annulees_parties?: number; en_cours: number;
  encaisse_millimes: number; en_cours_millimes: number; perdu_millimes: number; panier_moyen_millimes: number;
  argent?: ArgentLivre;
  remis: Remis;
};

/** [libellé, millimes] : reçu, chez les livreurs, retenu, rendu ; seulement ce qui n'est pas nul. Les lignes font le
 *  « livré » affiché au-dessus : le reçu est ce qui est entré, le rendu en ressort, avec son signe. (« Reçu 10,600,
 *  Rendu 4,900 » se lisait 5,700 quand il restait 10,600 : alpha, Mourad N050.) Un avoir n'est pas de l'argent :
 *  dépensé, il ne rentre pas dans la caisse ; donné, il n'en sort pas (« Reçu 516,000 », 446,500 en main : N082).
 *  Une traite non plus, tant qu'elle n'est pas portée à la banque (alpha, Mourad R5). */
export function ventilation(a: ArgentLivre | undefined): [string, number][] {
  if (!a) return [];
  const parAvoir = a.par_avoir_millimes ?? 0;
  const renduAvoir = a.rendu_avoir_millimes ?? 0;
  const deduit = a.deduit_millimes ?? 0;
  const deduitIci = a.deduit_ici_millimes ?? deduit;
  const remis = a.remis_livreur_millimes ?? 0;
  const frais = a.dont_frais_millimes ?? 0;
  const aPorter = a.a_porter_millimes ?? 0;
  // Ses frais dits, le reste est de l'argent qui manque (ou de trop) ; jamais dits, on ne sait pas les séparer :
  // « Manque aux versements 33,000 » accusait un livreur de ses propres frais (alpha, Mourad R6).
  const sansDetail = Math.max(0, a.retenu_sans_detail_millimes ?? (frais ? 0 : a.retenu_millimes));
  const reste = a.retenu_millimes - frais - sansDetail;
  return ([
    ["Reçu", a.recu_millimes + a.rembourse_millimes - parAvoir - deduitIci - remis - aPorter],
    ["Chèques et traites à porter à la banque", aPorter],
    ["Payé avec un avoir", parAvoir],
    ["Chez les livreurs", a.chez_livreurs_millimes],
    ["À régler par les professionnels", a.a_regler_millimes ?? 0],
    ["Frais des livreurs", frais],
    [frais || reste ? "Retenu, frais non notés" : "Retenu par les livreurs", sansDetail],
    [reste > 0 ? "Manque aux versements" : "Reçu en trop", reste],
    ["Rendu aux clients", -(a.rembourse_millimes - renduAvoir - deduit - remis)],
    ["Rendu en avoir", -renduAvoir],
    // La pièce d'un échange, rapportée un autre mois que la vente : sa dette baisse, aucun dinar ne bouge.
    [deduitIci > deduit ? "Déduit depuis, après un échange" : "Déduit de ventes d'avant", deduitIci - deduit],
  ] as [string, number][]).filter(([, m]) => Number(m) !== 0);
}
