/* ============================================================================
   L'ARGENT DES LIVREURS (B12, 2e partie) — ce que rend
   public.gestion_encaissements, et les mots des refus de
   public.gestion_enregistrer_versement (…_encaissements.sql).
   ========================================================================== */

import { millimes } from "@/lib/console/import";
import { jourLisible } from "@/lib/jours";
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
  /** Porté sans rien à encaisser (…_frais_par_colis) : pourquoi. */
  motif?: "refuse" | "annule" | "en_ligne" | "echeance" | "echange" | "avance";
  /** Refusé : le colis est revenu, ou encore dehors (« Colis revenu ») ; null, la boutique ne le suit pas. */
  revenu?: boolean | null;
};

/** Pourquoi un colis porté ne rapporte rien : il se coche dans le versement si le livreur en compte la course. */
export const SANS_ENCAISSER: Record<NonNullable<ColisARecevoir["motif"]>, string> = {
  refuse: "refusé", annule: "annulé en route", en_ligne: "déjà payée en ligne", avance: "déjà payée à la boutique", echeance: "se règle plus tard", echange: "échange ou remplacement, sans rien à payer",
};

/** « refusé, pas encore rapporté » : « rapporté » s'écrivait avant que le colis soit revenu (alpha, Mourad N103). */
export function ditSansEncaisser(c: Pick<ColisARecevoir, "motif" | "revenu">): string {
  const mot = SANS_ENCAISSER[c.motif ?? "echange"];
  return c.revenu === true ? `${mot}, rapporté` : c.revenu === false ? `${mot}, pas encore rapporté` : mot;
}

export type GroupeARecevoir = {
  transporteur: string | null;
  nombre: number;
  total_millimes: number;
  plus_ancienne: string | null;
  /** Ce qu'il garde par colis, dit à son dernier versement ; null : jamais dit (…_frais_du_livreur). */
  frais_colis_millimes?: number | null;
  /** D'où vient ce prix (…_versement_et_comptes) ; null : jamais dit. */
  frais_proposes?: FraisProposes | null;
  commandes: ColisARecevoir[];
  /** Portés sans rien à encaisser depuis deux mois, dans aucun versement (alpha, Nadia N109). */
  sans_encaisser?: ColisARecevoir[];
};

/** Ce qu'il garde par colis, compté sur son dernier versement (private.frais_proposes). `dit` : ce qui avait été écrit pour
 *  les `nombre` colis cochés ; `oublies` : ceux qu'il avait portés aussi, sans rien à encaisser, et qu'on ne cochait pas. */
export type FraisProposes = { par_colis: number; dit: number; le: string; nombre: number; oublies: number; total: number };

/** Le prix proposé n'est pas celui qu'on avait écrit : d'où il vient (alpha, Nadia N115 : 55 gardés pour onze colis, 5,500
 *  écrits pour dix). Null : c'est celui du dernier versement, rien à expliquer. */
export function ditFraisProposes(f: FraisProposes | null | undefined, montant: (m: number) => string): string | null {
  if (!f || f.par_colis === f.dit) return null;
  return `Le ${jourLisible(f.le)}, il a gardé ${montant(f.total)} pour ${f.nombre + f.oublies} colis, dont ${f.oublies} sans rien à encaisser : ${montant(f.par_colis)} chacun.`;
}

/** Un montant qu'on ne peut pas lire, ou négatif : pourquoi le bouton reste gris (alpha, Nadia N115). Null : il se lit, ou
 *  il est encore vide. */
export function pasUnMontant(texte: string, negatif: string, exemple: string): string | null {
  const m = texte.trim() ? millimes(texte) : null;
  if (m === null || !Number.isNaN(m)) return null;
  return /^\s*[-−–]\s*\d/.test(texte) ? negatif : `« ${texte.trim()} » n'est pas un montant : écrivez ${exemple}.`;
}

/** Le premier champ du versement qui l'empêche de partir, dit en clair. */
export const refusDuVersement = (c: { garde: string; autres: string; recu: string }): string | null =>
  pasUnMontant(c.garde, "Ce qu'il garde par colis ne peut pas être négatif : mettez 0 s'il ne garde rien.", "ce qu'il garde par colis comme 5 ou 5,500")
  ?? pasUnMontant(c.autres, "Des frais ne s'écrivent pas en négatif. Il vous a versé plus, pour un colis perdu par exemple ? Comptez-le dans le montant reçu.", "ses autres frais comme 8 ou 8,500")
  ?? pasUnMontant(c.recu, "Le montant reçu ne peut pas être négatif.", "ce que vous avez reçu comme 895,500");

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
  /** Parmi ses frais, ce qui n'est pas « par colis » (le retour d'un refus…), et pourquoi (…_frais_par_colis). */
  autres_frais_millimes?: number;
  autres_frais_raison?: string | null;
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

/** Les versements de trente jours. `sans_frais` : ceux où personne n'a noté ce que le livreur garde, et leur écart, qui
 *  mêle ses frais et ce qui manque (…_recu_pour_de_vrai). */
export type TrenteJours = { nombre: number; recu_millimes: number; frais_millimes?: number; ecart_millimes: number; sans_frais?: number; ecart_sans_frais_millimes?: number };

export type Encaissements = {
  a_recevoir: GroupeARecevoir[];
  versements: Versement[];
  trente_jours: TrenteJours;
  /** Ce que les livreurs doivent encore sur des versements incomplets. */
  manque?: { nombre: number; millimes: number };
  /** Plusieurs lieux de stock (…_voir_par_magasin) : le choix ; null à un seul. Payé sur place : une caisse par lieu. */
  lieux?: ChoixLieu[] | null;
  au_magasin?: Caisse[] | null;
};

/** Un jour dans une caisse (private.caisse_du_jour) : ce qui est entré par moyen, les espèces rendues, ce qui doit rester. */
export type JourDeCaisse = {
  especes: number; carte: number; cheque: number; virement: number;
  /** Les espèces d'un client qui a payé avant la remise, ou d'un professionnel qui règle plus tard. */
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

/** Celle du vendeur ou du préparateur qui regarde (public.gestion_ma_caisse) : ce qu'il y a mis et en a sorti ; `d_autres`, ses collègues aussi ;
    `magasin`, toute la caisse, quand la boutique l'a réglé (equipe.caisse_du_magasin). */
export type MaCaisse = { nom: string | null; caisse: JourDeCaisse; hier: JourDeCaisse; d_autres: boolean; magasin: JourDeCaisse | null };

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

/** « Argent chez les livreurs » sur Aujourd'hui. Un seul échange peut faire pencher le compte : le livreur a rendu plus qu'il
 *  n'a touché, et la ligne disait « −24,900 TND, réclamez le versement » (alpha, Nadia N111). Ce qu'on doit à l'un ne se
 *  retire pas de ce que l'autre doit : chacun son compte, et seul l'argent à recevoir se réclame. */
export function argentDesLivreurs(groupes: Pick<GroupeARecevoir, "nombre" | "total_millimes" | "plus_ancienne">[], montant: (m: number) => string, maintenant = Date.now()): { nombre: number; titre: string; detail: string; alerte: boolean } | null {
  const nombre = groupes.reduce((n, g) => n + g.nombre, 0);
  if (!nombre) return null;
  const somme = (de: typeof groupes) => de.reduce((s, g) => s + g.total_millimes, 0);
  const aRecevoir = groupes.filter((g) => g.total_millimes >= 0), dus = groupes.filter((g) => g.total_millimes < 0);
  const aRendre = -somme(dus);
  const colis = aRecevoir.reduce((n, g) => n + g.nombre, 0);
  if (!colis) return { nombre, titre: "Compte avec les livreurs", detail: `Vous leur devez ${montant(aRendre)} TND, à déduire de leurs prochains colis.`, alerte: false };
  const jours = aRecevoir.reduce((m, g) => Math.max(m, joursDepuis(g.plus_ancienne, maintenant)), 0);
  const recevoir = somme(aRecevoir);
  // Des colis qui se compensent (un échange) : rien à réclamer.
  const alerte = jours > 10 && recevoir > 0;
  return {
    nombre: colis, titre: "Argent chez les livreurs", alerte,
    detail: `${montant(recevoir)} TND pour ${colis} colis livré${colis > 1 ? "s" : ""}`
      + (alerte ? ` · le plus ancien attend depuis ${jours} jours : réclamez le versement.` : " : à rapprocher au prochain versement.")
      + (aRendre ? ` Et vous devez ${montant(aRendre)} TND à ${dus.length > 1 ? "d'autres livreurs, à déduire de leurs" : "un autre livreur, à déduire de ses"} prochains colis.` : ""),
  };
}

const NUMERO_ENTIER = /[A-Z0-9]{2,6}-\d{4}-\d{3,}/g;

/** Les numéros de commande d'un bordereau collé, une fois chacun ; un rang garde tous ses chiffres (« 1000000 »). */
export const numerosColles = (texte: string): string[] => [...new Set(texte.toUpperCase().match(NUMERO_ENTIER) ?? [])];

/** Ce qui, sur un bordereau, ressemble à un numéro court sans en être un : une date, un téléphone, un montant. */
const PAS_UN_NUMERO = [
  /\d{4}-\d{2}-\d{2}(?!\d)|(?<!\d)\d{1,2}[/.]\d{1,2}[/.]\d{2,4}(?!\d)/g,
  /(?<!\d)(?:(?:\+|00)216[ .]?)?[2-9]\d[ .]?\d{3}[ .]?\d{3}(?!\d)/g,
  /(?<![\d.,])\d+(?:[.,]\d+)?\s*(?:DT|TND|DINARS?)(?![A-Z])/g,
  /(?<![\d.,])(?:0|[1-9]\d{0,2}(?:[ .]\d{3})*)[.,]\d{3}(?![.,]?\d)/g,
];

/** Le bordereau du livreur, lu en face de ses colis (alpha, Mourad N102 : « 36 » et « 00031;00033 » étaient laissés de côté
 *  sans un mot, et l'argent de ces colis restait « à recevoir »). Un numéro court est le rang de la commande : « 36 » ou
 *  « 00036 » pour KHE-2027-00036. Il n'est coché que s'il désigne UN seul colis de la liste.
 *  Un petit nombre dans une ligne qui dit autre chose (une quantité, un code postal) n'est jamais pris pour un numéro : cocher
 *  un colis de trop fausserait le versement. La ligne revient alors à l'écran, dans `perdus`, pour être regardée. */
export function lisBordereau(texte: string, liste: readonly string[]) {
  const trouves = new Set<string>();
  const inconnus = new Set<string>();
  const ambigus = new Set<string>();
  const courts = new Map<string, string>();
  const perdus: string[] = [];
  const rang = (numero: string) => Number(numero.slice(numero.lastIndexOf("-") + 1));

  const court = (lu: string, candidats: string[]) => {
    const seul = candidats.length === 1 ? candidats[0] : undefined;
    if (seul) {
      trouves.add(seul);
      courts.set(lu, seul);
    } else (candidats.length ? ambigus : inconnus).add(lu);
  };

  for (const ligne of texte.split(/\r?\n/)) {
    const entiers = numerosColles(ligne);
    for (const n of entiers) (liste.includes(n) ? trouves : inconnus).add(n);

    // Sans le préfixe : « 2027-00036 ».
    let sansPrefixe = 0;
    const suite = ligne.toUpperCase().replace(NUMERO_ENTIER, " ").replace(/(?<![\w-])\d{4}-\d{3,}/g, (lu) => {
      sansPrefixe++;
      court(lu, liste.filter((n) => n.endsWith(`-${lu}`)));
      return " ";
    });
    const reste = PAS_UN_NUMERO.reduce((t, motif) => t.replace(motif, "~"), suite);
    // « N° 36 », « 36 et 37 », « #36 » : des mots de liste, pas une phrase.
    const queDesNumeros = !/[\t|~]/.test(reste) && !/\p{L}/u.test(reste.replace(/(?<!\p{L})(?:N[°º]|N|ET)(?!\p{L})/gu, " "));
    const nombres = reste.match(/(?<![\p{L}\d])\d{1,7}(?![\p{L}\d])/gu) ?? [];
    // Les zéros de tête ne trompent pas : seul un numéro de commande s'écrit « 00036 ».
    const lus = nombres.filter((n) => queDesNumeros || /^0\d{4,}$/.test(n));
    for (const n of lus) court(n, liste.filter((x) => rang(x) === Number(n)));

    // Des chiffres qu'on n'a pas su lire (« Colis 37 », « KHE202700031 ») : la ligne revient à l'écran.
    if (/\d/.test(reste) && !entiers.length && !sansPrefixe && !lus.length) perdus.push(ligne.trim().replace(/\s+/g, " "));
  }
  return { trouves: [...trouves], courts: [...courts], inconnus: [...inconnus], ambigus: [...ambigus], perdus };
}

/** Le compte d'un versement, comme on le fait avec le livreur : l'attendu, ses frais (tant par colis porté, et les autres),
 *  ce qu'il doit rendre, l'écart. À rendre négatif (un échange où il a rendu plus qu'il n'a touché, des courses sans rien
 *  à encaisser) : c'est la boutique qui lui doit, et ce n'est pas un versement ; pas d'écart à lire (« avec ses 5 dinars,
 *  c'est −29,900 » : alpha, Nadia N102). */
export function compteDuVersement(attendu: number, colis: number, fraisColis: number | null, recu: number | null, autres = 0) {
  const frais = (fraisColis ?? 0) * colis + autres;
  const aRendre = attendu - frais;
  return { frais, aRendre, ecart: recu === null || aRendre < 0 ? null : recu - aRendre };
}

/** « Écart sur 30 jours » : le montant et ce qu'il veut dire. Ce qui manque ne se sait que des versements dont les frais
 *  sont notés ; ce que les autres ont retenu se dit à part, sans accuser (alpha, Mourad R6 : 33,000 de frais). */
export function ecartTrenteJours(t: TrenteJours, montant: (m: number) => string): { millimes: number; dit: string } {
  const frais = t.frais_millimes ?? 0;
  const sans = t.sans_frais ?? (frais ? 0 : t.nombre);
  if (sans >= t.nombre) {
    return { millimes: t.ecart_millimes, dit: t.ecart_millimes < 0 ? "retenu par les livreurs (frais, colis manquants)" : t.ecart_millimes > 0 ? "reçu en plus de l'attendu" : "rien de retenu" };
  }
  const nonDit = Math.min(0, t.ecart_sans_frais_millimes ?? 0);
  const ecart = t.ecart_millimes - nonDit;
  return {
    millimes: ecart,
    dit: [ecart < 0 ? "ce qui a manqué, en dehors de leurs frais" : ecart > 0 ? "reçu en plus de l'attendu" : "rien n'a manqué",
      frais ? `leurs frais : ${montant(frais)}` : null,
      nonDit < 0 ? `et ${montant(-nonDit)} retenus sur ${sans > 1 ? `${sans} versements où leurs frais n'étaient pas notés` : "un versement où leurs frais n'étaient pas notés"}` : null].filter(Boolean).join(" · "),
  };
}

/** Où en est un versement : son mot, et sa couleur. */
export function etatVersement(v: Pick<Versement, "ecart_millimes" | "manque_millimes" | "solde_le" | "annule_le" | "frais_colis_millimes" | "autres_frais_millimes">, montant: (m: number) => string): { texte: string; ton: "" | "vert" | "rouge" | "bleu" } {
  if (v.annule_le) return { texte: "Annulé", ton: "" };
  if (v.manque_millimes) return { texte: `Il manque ${montant(v.manque_millimes)}`, ton: "rouge" };
  if (v.ecart_millimes === 0) return { texte: "Le compte est bon", ton: "vert" };
  if (v.solde_le) return { texte: `${montant(v.ecart_millimes)}, plus attendus`, ton: "" };
  if (v.ecart_millimes < 0 && v.frais_colis_millimes === null && !v.autres_frais_millimes) return { texte: `${montant(-v.ecart_millimes)} retenus, frais non notés`, ton: "" };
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
  frais_trop: "Ses frais dépassent ce qu'il a encaissé sur ces colis : cochez-les avec ses prochains, ils s'en déduiront.",
  rien: "Il n'y avait rien à encaisser sur ces colis : ce qu'un client professionnel a réglé se note plus bas, « Dû par les professionnels ».",
  autres_frais: "Les autres frais sont illisibles : un montant en dinars.",
  raison: "Dites à quoi correspondent ces frais (120 caractères au plus).",
  ecart_frais: "C'est plus que l'écart de ce versement.",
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
