import type { Role } from "@/lib/console/session";
import type { Moyen, MoyenRecu, Reglement } from "@/lib/reglement";
import { jourLong } from "@/lib/reglement";
import { formateMontant } from "@/lib/prix";
import { fermetureLe, jourTunis, lisFermetures } from "@/lib/jours";

/* ============================================================================
   CE QUE DOIVENT LES CLIENTS PROFESSIONNELS (…_paiement_a_echeance.sql) : ce
   que rendent gestion_reglements_dus et gestion_reglement_commande, l'état
   d'une échéance en mots, et ceux des refus.
   ========================================================================== */

export type CommandeDue = {
  numero: string; statut: string; total_millimes: number; regle_millimes: number; reste_millimes: number;
  moyen: Moyen; delai: number | null; echeance_le: string | null; livree_le: string | null; cree_le: string;
  mode_livraison: string; retard_jours: number | null;
  /** Le timbre que sa facture ajoute au total : une facture d'avant …136200 (0, ou rien : aucun). */
  timbre_en_plus_millimes?: number;
};
export type ClientQuiDoit = {
  client_id: string | null; nom: string; raison_sociale: string | null; telephone: string;
  du_millimes: number; retard_millimes: number; commandes: CommandeDue[];
};
export type ReglementRecu = {
  id: string; client_id?: string | null; client?: string | null; moyen: MoyenRecu; montant_millimes: number; recu_le: string;
  reference: string | null; note: string | null; numeros?: string[]; auteur: string | null;
  annule_le: string | null; annule_motif: MotifAnnulation | null; annule_par?: string | null;
  /** Un chèque : le jour où il a été reçu ; une traite : son échéance. Et le jour où il est parti à la banque. */
  a_encaisser_le?: string | null; encaisse_le?: string | null;
  /** « Il a déjà payé », noté avant la remise (…_il_a_deja_paye). */
  avance?: boolean;
};
/** Un chèque ou une traite à porter à la banque (…_caisse_du_magasin). */
export type APorter = {
  id: string; moyen: MoyenRecu; montant_millimes: number; reference: string | null; recu_le: string; a_encaisser_le: string; numeros: string[]; client: string | null;
};
export type ReglementsDus = {
  actif: boolean; jour: string;
  du_millimes: number; retard_millimes: number; a_livrer_millimes: number; recu_trente_jours: number;
  clients: ClientQuiDoit[];
  a_rendre: { numero: string; client: string; montant_millimes: number; statut: string; avance?: boolean }[];
  a_porter?: APorter[];
  reglements: ReglementRecu[];
  jours_fermes?: JoursSansLivraison;
};
/** Les jours sans livraison de la boutique (private.jours_sans_livraison). */
export type JoursSansLivraison = { feries: boolean; fermes: string | null };
/** Le règlement d'une commande, sur sa fiche. */
export type ReglementDeCommande = {
  actif: boolean; pro: boolean; client: Reglement | null; a_echeance: boolean;
  moyen: MoyenRecu | null; delai: number | null; echeance_le: string | null;
  /** Payée avant la remise ; ce qui reste à payer d'avance (null : le geste n'a pas lieu d'être), ce qui est à rendre ; et les
   *  caisses entre lesquelles choisir (null : une seule). Une base d'avant n'en dit rien. */
  avance?: boolean; a_payer_millimes?: number | null; a_rendre_millimes?: number; caisses?: { id: string; nom: string }[] | null; lieu_id?: string | null;
  total_millimes: number;
  /** Ce qui a été déduit de sa dette ici ; et ce qui lui a été rendu, sorti de la caisse, viré ou en avoir. */
  deduit_millimes: number; rendu_millimes: number;
  regle_millimes: number; reste_millimes: number | null; retard_jours: number | null;
  reglements: (ReglementRecu & { entier_millimes: number; de_moi?: boolean; rendu_par?: MoyenRecu | null; lieu?: string | null;
    /** Quand il a été noté (l'heure : avant ou après le départ du colis). */ note_le?: string })[];
  /** Les e-mails qui lui ont rappelé son échéance (…_rappel_echeance). */
  rappels?: RappelEnvoye[];
  jours_fermes?: JoursSansLivraison;
  timbre_en_plus_millimes?: number;
};
export type RappelEnvoye = { evenement: "echeance_bientot" | "echeance_passee"; echeance: string | null; le: string };
/** « Échéance rappelée au client par e-mail le 5 mars 2027, puis le 11 mars 2027. » */
export const ditRappels = (rappels: RappelEnvoye[]): string => `Échéance rappelée au client par e-mail le ${rappels.map((r) => jourLong(jourTunis(new Date(r.le)))).join(", puis le ")}.`;
/** Ce qu'un client doit, livré (private.du_par_client). */
export type Du = { du_millimes: number; retard_millimes: number; commandes: number };

export type MotifAnnulation = "erreur" | "impaye" | "rendu";
export const MOTIFS_ANNULATION: { cle: MotifAnnulation; libelle: string; fait: string }[] = [
  { cle: "impaye", libelle: "Il est revenu impayé", fait: "Revenu impayé" },
  { cle: "erreur", libelle: "Je me suis trompé en le notant", fait: "Annulé, erreur de saisie" },
  { cle: "rendu", libelle: "Je l'ai rendu au client", fait: "Rendu au client" },
];

/** Qui accorde une échéance à une commande : la direction. */
export const PEUT_ACCORDER: Role[] = ["proprietaire", "admin"];

const JOURS = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const s = (n: number) => (n > 1 ? "s" : "");

export type EtatEcheance = { ton: "retard" | "bientot" | "loin" | "attente"; texte: string; ferme?: string };
/** L'échéance d'une commande due, en mots : ce qui presse d'abord. `ferme` : elle tombe un jour sans livraison, et
 *  lequel (alpha, Mourad N106 : le jour de l'Aïd, sans un mot). */
export function etatEcheance(c: Pick<CommandeDue, "statut" | "echeance_le" | "delai">, jour: string, fermes?: JoursSansLivraison): EtatEcheance {
  const nom = c.echeance_le && c.echeance_le >= jour && fermes ? fermetureLe({ feries: fermes.feries, fermetures: lisFermetures(fermes.fermes) }, c.echeance_le) : null;
  return { ...enMots(c, jour), ...(nom === null ? {} : { ferme: nom }) };
}
/** À côté de l'échéance, dans une liste. */
export const ditFerme = (nom: string): string => `jour sans livraison${nom ? ` : ${nom}` : ""}`;
/** Sur la fiche de la commande : ce que ça change. L'échéance ne bouge pas seule, elle est convenue et sur la facture. */
export const ditEcheanceFermee = (echeance: string, nom: string): string =>
  `Le ${jourLong(echeance)} est un de vos jours sans livraison${nom ? ` (${nom})` : ""}. S'il passe vous régler, convenez d'un autre jour.`;
function enMots(c: Pick<CommandeDue, "statut" | "echeance_le" | "delai">, jour: string): EtatEcheance {
  if (c.statut !== "livree") {
    return { ton: "attente", texte: c.delai === null && c.echeance_le ? `Pas encore livrée · due le ${jourLong(c.echeance_le)}`
      : c.delai ? `Pas encore livrée · due ${c.delai} jours après` : "Pas encore livrée · due à la livraison" };
  }
  if (!c.echeance_le) return { ton: "bientot", texte: "À régler" };
  const n = JOURS(jour, c.echeance_le);
  if (n < 0) return { ton: "retard", texte: `En retard de ${-n} jour${s(-n)}` };
  if (n === 0) return { ton: "bientot", texte: "Due aujourd'hui" };
  if (n <= 7) return { ton: "bientot", texte: n === 1 ? "Due demain" : `Due dans ${n} jours` };
  return { ton: "loin", texte: `Due le ${jourLong(c.echeance_le)}` };
}
export const CLASSES_ECHEANCE: Record<EtatEcheance["ton"], string> = {
  retard: "ui-etat ui-etat-point ui-etat-rouge", bientot: "ui-etat ui-etat-point ui-etat-ambre", loin: "ui-etat", attente: "ui-etat",
};

/** Quand porter un chèque ou une traite à la banque : tout de suite, ou à son échéance. */
export function quandPorter(x: Pick<APorter, "moyen" | "a_encaisser_le">, jour: string): EtatEcheance {
  const n = JOURS(jour, x.a_encaisser_le);
  if (x.moyen === "cheque") return { ton: "bientot", texte: n < -1 ? `Reçu il y a ${-n} jours` : n === -1 ? "Reçu hier" : "Reçu aujourd'hui" };
  if (n < 0) return { ton: "retard", texte: `Échue depuis ${-n} jour${s(-n)}` };
  if (n === 0) return { ton: "bientot", texte: "Échéance aujourd'hui" };
  if (n <= 7) return { ton: "bientot", texte: n === 1 ? "Échéance demain" : `Échéance dans ${n} jours` };
  return { ton: "loin", texte: `Échéance le ${jourLong(x.a_encaisser_le)}` };
}

export type TrancheDue = { cle: string; titre: string; total: number; commandes: (CommandeDue & { client: ClientQuiDoit })[] };
/** Les mêmes commandes, rangées par date : en retard, sans date (payée d'avance, et le paiement défait depuis : elle n'a
 *  jamais eu d'échéance), dans la semaine, dans le mois, plus tard, pas encore livrées. */
export function parDate(clients: ClientQuiDoit[], jour: string): TrancheDue[] {
  const tranches: TrancheDue[] = [["retard", "En retard"], ["maintenant", "À régler maintenant"], ["semaine", "Dans les 7 jours"], ["mois", "Dans les 30 jours"], ["loin", "Plus tard"], ["attente", "Pas encore livrées"]]
    .map(([cle, titre]) => ({ cle, titre, total: 0, commandes: [] }));
  for (const client of clients) {
    for (const c of client.commandes) {
      const n = c.echeance_le ? JOURS(jour, c.echeance_le) : 0;
      const cle = c.statut !== "livree" ? "attente" : !c.echeance_le ? "maintenant" : n < 0 ? "retard" : n <= 7 ? "semaine" : n <= 30 ? "mois" : "loin";
      const t = tranches.find((x) => x.cle === cle)!;
      t.total += c.reste_millimes;
      t.commandes.push({ ...c, client });
    }
  }
  for (const t of tranches) t.commandes.sort((a, b) => (a.echeance_le ?? "9999").localeCompare(b.echeance_le ?? "9999"));
  return tranches.filter((t) => t.commandes.length);
}

type Rappelee = Pick<CommandeDue, "numero" | "statut" | "reste_millimes" | "echeance_le" | "retard_jours">;
/** Ce qu'il y a à lui écrire de son argent : ce qui est en retard, seulement ; sinon ses échéances à venir, ou ce qui
 *  reste à régler quand aucune date n'a été convenue. Rien de livré : rien à dire. « Le lui rappeler » réclamait à Walid
 *  4 362 dinars pas encore dus (alpha, Mourad N089). */
export function aLuiEcrire<C extends Rappelee>(commandes: C[]): { retard: boolean; bouton: string; commandes: C[] } | null {
  const livrees = commandes.filter((c) => c.statut === "livree");
  const enRetard = livrees.filter((c) => c.retard_jours !== null);
  if (!livrees.length) return null;
  return enRetard.length
    ? { retard: true, bouton: "Lui rappeler ce qui est en retard", commandes: enRetard }
    : { retard: false, bouton: !livrees.some((c) => c.echeance_le) ? "Lui écrire ce qui reste à régler" : livrees.length > 1 ? "Lui écrire ses échéances" : "Lui écrire son échéance", commandes: livrees };
}

/** Le message WhatsApp : poli, chaque montant avec sa date. En retard, il demande ; sinon il tient au courant, et dit que rien n'est en retard. */
export function messageRappel(boutique: string, prenom: string, commandes: Rappelee[], montant: (m: number) => string): string {
  const bonjour = `Bonjour${prenom ? ` ${prenom}` : ""}, ici ${boutique}.`;
  const seule = commandes.length === 1 ? commandes[0] : null;
  const quand = (c: Rappelee) => (c.echeance_le ? jourLong(c.echeance_le) : null);
  // Aucune date convenue : ni « prochaine échéance », ni « rien n'est en retard ».
  if (!commandes.some(quand)) return `${bonjour} Il reste ${commandes.map((c) => `${montant(c.reste_millimes)} TND à régler pour la commande ${c.numero}`).join(" ; ")}. Si c'est déjà fait, dites-nous la date. Merci.`;
  if (!commandes.some((c) => c.retard_jours !== null)) {
    const dit = (c: Rappelee) => `${montant(c.reste_millimes)} TND ${quand(c) ? `le ${quand(c)}` : "à régler"} (commande ${c.numero})`;
    return `${bonjour} Pour information, ${seule ? "votre prochaine échéance" : "vos prochaines échéances"} : ${commandes.map(dit).join(" ; ")}. Rien n'est en retard. Merci.`;
  }
  const deja = "Si c'est déjà fait, dites-nous la date et le numéro du chèque ou du virement. Merci.";
  if (seule) return `${bonjour} Sauf erreur de notre part, il reste ${montant(seule.reste_millimes)} TND à régler pour la commande ${seule.numero}, attendus le ${quand(seule)}. ${deja}`;
  const total = commandes.reduce((t, c) => t + c.reste_millimes, 0);
  return `${bonjour} Sauf erreur de notre part, il reste ${montant(total)} TND à régler, dont la date est passée : ${commandes.map((c) => `${montant(c.reste_millimes)} TND attendus le ${quand(c)} (commande ${c.numero})`).join(" ; ")}. ${deja}`;
}

const MESSAGES: Record<string, string> = {
  role: "Seuls le propriétaire, l'administrateur et la comptabilité notent l'argent reçu.",
  reglement_role: "Seule la direction accorde un autre règlement que celui du client.",
  reglement_coupe: "Le règlement à échéance est éteint : Réglages, Paiement.",
  reglement_pro: "Le chèque, le virement et l'échéance sont pour les comptes professionnels ouverts : ouvrez le sien d'abord.",
  reglement: "Dites comment le client règle : espèces, chèque, virement ou traite.",
  echeance: "L'échéance : une date à partir d'aujourd'hui, dans l'année.",
  commandes: "Cochez les commandes que ce règlement paie.",
  moyen: "Dites comment il a réglé : espèces, chèque, virement ou traite.",
  lieu: "Cette caisse n'existe plus : choisissez-en une autre.",
  en_ligne: "Cette commande se paie en ligne : passez-la d'abord en paiement à la livraison.",
  echeance_avance: "Ce client règle la boutique plus tard : notez ce qu'il apporte dans « Règlement ».",
  plusieurs: "Un de ses règlements paie plusieurs commandes : annulez-le dans Encaissements.",
  traite: "L'échéance écrite sur la traite : une date après sa réception, dans l'année.",
  banque: "Ce chèque ou cette traite n'est plus dans la liste : elle est à jour.",
  montant: "Le montant reçu est illisible : écrivez par exemple 1 250,000.",
  date: "La date du règlement ne peut être ni dans le futur, ni il y a plus d'un an.",
  deja: "Une de ces commandes vient d'être réglée : la liste est à jour.",
  client: "Un règlement vient d'un seul client : cochez ses commandes à lui.",
  commande: "Une de ces commandes n'est plus à régler : la liste est à jour.",
  reglement_annule: "Ce règlement a déjà été annulé.",
  texte: "La référence (80 caractères) ou la note (500) est trop longue.",
  partie: "Le colis est parti : le livreur a déjà sa consigne, le règlement ne change plus.",
};

export function messageReglement(indice: string | undefined, message: string): string {
  // « Il a déjà payé » : les mêmes refus, avec la phrase de la base quand elle dit mieux.
  // « trop » et « change » portent un montant ou une raison : la phrase de la base.
  return (indice && MESSAGES[indice]) || (message ? `${message}.` : "L'enregistrement a échoué.");
}

/** Les refus d'« Il a déjà payé » : la base dit mieux les moyens (la carte, jamais la traite) et ce qu'il reste ; et qui encaisse
 *  au magasin n'est pas seulement la direction. */
export function messageDejaPaye(indice: string | undefined, message: string): string {
  if (indice === "role") return "Ce geste est à qui a noté ce paiement, ou à la direction.";
  if (indice === "moyen" || indice === "deja") return messageReglement(undefined, message);
  return messageReglement(indice === "echeance" ? "echeance_avance" : indice, message);
}

/** Il a payé plus que ce que ses commandes demandent. Le chèque suit sa facture, et une ancienne ajoutait le timbre : 973,000
 *  reçus pour 972,000. « 1,000 de trop » ne disait pas pourquoi, et le bouton restait éteint (alpha, Mourad N099, dernier tour). */
export function ditDeTrop(trop: number, du: number, timbres: number): string {
  return trop === timbres
    ? `${formateMontant(trop)} TND de trop : le timbre écrit sur sa facture, qui est à votre charge. Notez ${formateMontant(du)}.`
    : `${formateMontant(trop)} TND de trop`;
}
