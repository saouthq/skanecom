/* ============================================================================
   L'ARGENT DES LIVREURS (B12, 2e partie) — ce que rend
   public.gestion_encaissements, et les mots des refus de
   public.gestion_enregistrer_versement (…_encaissements.sql).
   ========================================================================== */

import type { ChoixLieu } from "./lieux";

export type ColisARecevoir = {
  numero: string;
  client: string;
  ville: string | null;
  total_millimes: number;
  /** Un échange : ce que le livreur a rendu au client, déjà déduit du total (…_argent_a_rendre). */
  rendu_millimes?: number | null;
  livree_le: string | null;
  suivi: string | null;
};

export type GroupeARecevoir = {
  transporteur: string | null;
  nombre: number;
  total_millimes: number;
  plus_ancienne: string | null;
  /** Ce qu'il garde par colis, dit à son dernier versement ; null : jamais dit (…_frais_du_livreur). */
  frais_colis_millimes?: number | null;
  commandes: ColisARecevoir[];
};

/** L'argent arrivé après coup sur un versement incomplet, déjà compté dans le reçu. */
export type Complement = { montant: number; le: string; auteur: string | null };

export type Versement = {
  id: string;
  transporteur: string | null;
  recu_le: string;
  attendu_millimes: number;
  recu_millimes: number;
  /** Reçu moins attendu, une fois retiré ce que le livreur garde. */
  ecart_millimes: number;
  frais_colis_millimes?: number | null;
  frais_millimes?: number;
  /** Ce qu'il doit encore ; 0 si le compte est bon, si ses frais ne sont pas dits, ou si on ne l'attend plus. */
  manque_millimes?: number;
  complements?: Complement[];
  solde_le?: string | null;
  reference: string | null;
  note: string | null;
  numeros: string[];
  auteur: string | null;
  cree_le: string;
  annule_le: string | null;
  annule_par: string | null;
  /** Vu d'un seul lieu : ses colis dans ce versement, ce qu'on en attendait, ce qui en est arrivé. */
  part?: { nombre: number; attendu: number; recu: number } | null;
};

export type Encaissements = {
  a_recevoir: GroupeARecevoir[];
  versements: Versement[];
  trente_jours: { nombre: number; recu_millimes: number; frais_millimes?: number; ecart_millimes: number };
  /** Ce que les livreurs doivent encore sur des versements incomplets. */
  manque?: { nombre: number; millimes: number };
  /** Plusieurs lieux de stock (…_voir_par_magasin) : le choix ; null à un seul. Payé sur place : une caisse par lieu. */
  lieux?: ChoixLieu[] | null;
  au_magasin?: Caisse[] | null;
};

/** Un jour dans une caisse (private.caisse_du_jour) : ce qui est entré par moyen, les espèces rendues, ce qui doit rester. */
export type JourDeCaisse = {
  especes: number; carte: number; cheque: number; virement: number;
  /** Les espèces d'un client professionnel qui règle plus tard. */
  reglements: number;
  rendu: number; dans_la_caisse: number;
  /** Rendu sur des cartes ce jour-là : le total du terminal baisse d'autant, pas le tiroir (…_carte_dans_les_deux_sens). */
  carte_rendue?: number;
};
/** La caisse d'un magasin ; sans nom ni id, la seule de la boutique (…_caisse_du_magasin). */
export type Caisse = Omit<ChoixLieu, "id" | "nom"> & {
  id: string | null; nom: string | null; ventes: number; retraits: number; jour_millimes: number; trente_millimes: number;
  caisse: JourDeCaisse; hier: JourDeCaisse;
};

/** Qui enregistre et annule un versement (la base revérifie). */
export const TRESORERIE = ["proprietaire", "admin", "comptable"];

/** Le nom d'un livreur, ou ce qu'on dit quand il n'a pas été saisi. */
export function nomTransporteur(t: string | null): string {
  return t ?? "Transporteur non précisé";
}

const JOUR_TUNIS = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" });

/** Les jours écoulés depuis une date, au calendrier de Tunis (au moins 0) : livré le 2, vu le 9, c'est sept jours,
 *  même quelques heures plus tôt dans la journée (bêta, Slim S020 : « il y a 6 j »). */
export function joursDepuis(iso: string | null, maintenant = Date.now()): number {
  if (!iso) return 0;
  const minuit = (t: number) => Date.parse(`${JOUR_TUNIS.format(new Date(t))}T00:00:00Z`);
  return Math.max(0, Math.round((minuit(maintenant) - minuit(new Date(iso).getTime())) / 86_400_000));
}

/** Les numéros de commande d'un bordereau collé, une fois chacun ; un rang garde tous ses chiffres (« 1000000 »). */
export const numerosColles = (texte: string): string[] => [...new Set(texte.toUpperCase().match(/[A-Z0-9]{2,6}-\d{4}-\d{3,}/g) ?? [])];

/** Le compte d'un versement, comme on le fait avec le livreur : l'attendu, ses frais, ce qu'il doit rendre, l'écart.
 *  Un attendu négatif (un échange où il a rendu plus qu'il n'a touché) n'est pas un versement : pas d'écart à lire, et
 *  ses frais s'ajoutent à ce qu'on lui doit (« avec ses 5 dinars, c'est −29,900 » : alpha, Nadia N102). */
export function compteDuVersement(attendu: number, colis: number, fraisColis: number | null, recu: number | null) {
  const siens = (fraisColis ?? 0) * colis;
  const frais = attendu < 0 ? siens : Math.min(siens, attendu);
  const aRendre = attendu - frais;
  return { frais, aRendre, ecart: recu === null || attendu < 0 ? null : recu - aRendre };
}

/** Où en est un versement : son mot, et sa couleur. */
export function etatVersement(v: Pick<Versement, "ecart_millimes" | "manque_millimes" | "solde_le" | "annule_le">, montant: (m: number) => string): { texte: string; ton: "" | "vert" | "rouge" | "bleu" } {
  if (v.annule_le) return { texte: "Annulé", ton: "" };
  if (v.manque_millimes) return { texte: `Il manque ${montant(v.manque_millimes)}`, ton: "rouge" };
  if (v.ecart_millimes === 0) return { texte: "Le compte est bon", ton: "vert" };
  if (v.solde_le) return { texte: `${montant(v.ecart_millimes)}, plus attendus`, ton: "" };
  return { texte: `${v.ecart_millimes > 0 ? "+" : ""}${montant(v.ecart_millimes)}`, ton: v.ecart_millimes < 0 ? "rouge" : "bleu" };
}

const MESSAGES: Record<string, string> = {
  role: "Seuls le propriétaire et l'administrateur enregistrent l'argent reçu.",
  commandes: "Cochez les colis que couvre ce versement.",
  montant: "Le montant reçu est illisible.",
  date: "La date du versement ne peut être ni dans le futur, ni il y a plus d'un an.",
  deja: "Un de ces colis a déjà été rapproché entre-temps : la liste est à jour.",
  transporteur: "Un de ces colis est passé par un autre livreur.",
  negatif: "Ces colis ont rendu au client plus qu'ils n'ont rapporté : cochez-les avec les prochains colis de ce livreur, l'argent rendu s'en déduit.",
  commande: "Un de ces colis n'est plus à recevoir : la liste est à jour.",
  versement: "Ce versement a déjà été annulé.",
  frais: "Ce que le livreur garde par colis est illisible : un montant en dinars, 1 000 au plus.",
  complet: "Rien ne manque plus sur ce versement : la liste est à jour.",
  complement: "C'est plus que ce qui manque sur ce versement : le reste va avec ses prochains colis.",
  date_complement: "La date va du jour du versement à aujourd'hui.",
  texte: "La référence (80 caractères) ou la note (500) est trop longue.",
};

export function messageEncaissement(indice: string | undefined, message: string): string {
  return (indice && MESSAGES[indice]) || message || "L'enregistrement a échoué.";
}
