import { contactQuiChange } from "./contact-change";
import { t } from "./i18n";
import { formatePrix } from "./prix";
import { deduitDe, sortiDe } from "./rendu";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   CE QUI SUIT LA COMMANDE, VU DU CLIENT (private.commande_pour_acheteur) — sa
   facture, ce que la boutique a changé, ce qu'il a dit et ce qu'elle lui a
   répondu, son échange. Les mêmes phrases dans « Mes commandes », au suivi
   sans compte et dans les e-mails.
   ========================================================================== */

/** Sa facture : demandée au nom d'une société ; faite (son numéro, ici ou chez SkanFact) ; remise.
 *  Faite ici, ses documents : la facture, ses avoirs, et le jeton de leur lien (jamais au suivi sans compte). */
export type DocumentDit = { numero: string; genre: "facture" | "avoir"; le: string; total_millimes: number; annulee: boolean; jeton?: string };
export type FactureDite = { societe: string | null; numero: string | null; remise_le: string | null; documents?: DocumentDit[] };
export type Changement = { le: string; quoi: "adresse" | "contact" | "articles" | "magasin" | "livraison" | "prix"; /** « client » : corrigé par lui (…_a_qui_on_livre). */ par?: string | null; avant?: string; apres?: string; total_avant?: number; total_apres?: number };
/** `correction` : ce que le client a corrigé lui-même ; la boutique le lit, lui seulement si elle y a répondu.
 *  `a_corriger`, `a_annuler` : demandé au suivi, sans compte ; la boutique l'applique après avoir rappelé (…_suivi_sans_compte).
 *  `boutique` : elle a écrit la première, dans `reponse` (…_ecrire_la_premiere). */
export type GenreDemande = "relance" | "non_recue" | "retard" | "echange" | "message" | "correction" | "a_corriger" | "a_annuler" | "plus_voulue" | "boutique";
export type DemandeDite = {
  genre: GenreDemande; message: string | null; cree_le: string; traitee_le: string | null; issue: "acceptee" | "refusee" | null; reponse: string | null;
  /** Au suivi sans compte : on lui a répondu, sans que les mots s'y lisent. */
  repondue?: boolean;
  piece: string | null; voulue: string | null; echange: string | null;
};
export type SuitesClient = {
  /** Au suivi seulement : la commande d'un compte ; où la réponse de la boutique se lit. */
  compte?: boolean;
  reponse_ou?: "compte" | "courriel" | "telephone" | "boutique";
  facture?: FactureDite | null;
  changements?: Changement[];
  demandes?: DemandeDite[];
  /** Ce que le client peut dire maintenant de sa commande. */
  peut_dire?: GenreDemande[];
  retractation_reponse?: string | null;
  /** Toutes ses réponses, la plus ancienne d'abord (bêta, Hajer H037 : la seconde effaçait la première). */
  retractation_reponses?: { le: string; texte: string }[];
  /** Peut-il l'annuler lui-même : maintenant ; à partir de quand (il a relancé) ; s'il relançait. */
  annulable?: boolean;
  annulable_des?: string | null;
  annulable_apres_relance?: boolean;
  /** La boutique a essayé de l'appeler pour confirmer, sans le joindre. */
  appel_manque?: string | null;
  /** Elle a noté de le rappeler : le jour de la note (…_appel_manque_ecrit). */
  appel_prevu?: string | null;
  /** L'échange, s'il se demande encore : jusqu'à quand, et les autres versions en stock de chaque ligne. */
  echange_possible?: { jusqu_a: string; versions: Record<string, { id: string; libelle: string; /** Sa différence de prix avec la pièce achetée, par pièce. */ ecart_millimes?: number }[]>;
    /** Combien de pièces de chaque ligne il peut encore échanger. */ restes?: Record<string, number> } | null;
  /** Cette commande EST un échange : d'où vient la pièce, ce qu'il reste à rendre au livreur. */
  echange_de?: string | null;
  a_rendre?: { nom: string; libelle: string | null; quantite: number }[] | null;
  /** Remplacée sans être reprise : il garde l'ancienne. */
  gardee?: boolean;
  /** Ce que l'ancienne pièce couvre (lib/rendu.ts, partsEchange). */
  echange_credit_millimes?: number | null;
  /** … et ce que la boutique lui rend, la nouvelle pièce coûtant moins (…_argent_a_rendre). */
  rendu?: RenduDit | null;
  /** Le livreur passe reprendre une pièce, et ce qu'il lui remet (…_reprise). */
  reprise?: { pieces: { nom: string; libelle: string | null; quantite: number }[]; a_rendre_millimes: number } | null;
  /** Les échanges faits sur cette commande. */
  echanges?: { numero: string; statut: string }[] | null;
};

/** L'écart d'un échange contre moins cher : combien, et comment il revient. */
export type RenduDit = { montant_millimes: number; /** La part déduite de ce qu'il devait encore. */ deduit_millimes?: number; mode: string; code: string | null };

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });
export const jourDit = (iso: string): string => JOUR.format(new Date(iso)).replace(/^1 /, "1er ");
const HEURE = new Intl.DateTimeFormat("fr-FR", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Tunis" });
/** « 5 janvier à 9 h 05 » */
export const momentDit = (iso: string): string => t.suites.moment(jourDit(iso), HEURE.format(new Date(iso)).replace(":", " h ").replace(/ h 00$/, " h"));

/** La boutique laisse la commande sans nouvelles : il peut la relancer, ou l'a relancée sans réponse. */
export const boutiqueTarde = (s: SuitesClient): boolean =>
  (s.peut_dire ?? []).includes("relance") || (s.demandes ?? []).some((d) => d.genre === "relance" && !d.traitee_le);

/** Notée livrée, et il a dit ne rien avoir reçu : on ne le remercie pas de sa confiance (bêta, Hajer H023). */
export const ditNonRecue = (s: SuitesClient & { statut?: string; livree_le?: string | null }): boolean =>
  // Relivrée depuis : ce qu'il avait dit ne vaut plus.
  s.statut === "livree" && (s.demandes ?? []).some((d) => d.genre === "non_recue" && Date.parse(d.cree_le) >= Date.parse(s.livree_le ?? ""));

/** Pas livrée, et pourquoi (t.compte.etatRefus) : un colis perdu n'est pas « revenu à la boutique » (clients N066, nadia N095). */
export const cleRefus = (c: { colis_perdu?: boolean; payee_en_ligne?: boolean; refus_origine?: string | null }): string =>
  !c.colis_perdu ? c.refus_origine ?? "autre" : c.refus_origine === "client" ? "clientPerdu" : c.payee_en_ligne ? "perduPaye" : "perdu";

type NonLivree = Parameters<typeof cleRefus>[0] & { /** L'équipe a noté « Colis revenu ». */ colis_revenu?: boolean; reglement?: unknown; remboursements?: unknown[] };
/** Pas livrée : ce qui s'est passé, où est le colis, et s'il doit quelque chose. */
export function phraseNonLivree(c: NonLivree): string {
  const cle = cleRefus(c);
  const x = t.compte.colisRefuse;
  const dit = t.compte.etatRefus[cle] ?? t.compte.etatRefus.autre;
  // Perdu : sa phrase dit déjà tout, sauf à qui l'avait refusé.
  if (cle === "perdu" || cle === "perduPaye") return dit;
  const argent = c.payee_en_ligne ? (c.remboursements?.length ? null : cle === "client" || cle === "clientPerdu" ? x.payeeRefusee : x.payee) : c.reglement ? null : x.rienDu;
  return [dit, c.colis_perdu ? null : c.colis_revenu ? x.revenu : x.enChemin, argent].filter(Boolean).join(" ");
}

export type AnnulationDite = {
  par: "client" | "appel" | "delai" | "demande" | "boutique"; motif?: string | null;
  /** Annulée après son départ : le colis est dehors. `cause` : pourquoi, quand on le sait (t.compte.annuleePartie). */
  partie?: boolean; cause?: string | null;
  /** Le colis est de retour à la boutique : il n'arrivera plus chez lui. */
  revenu?: boolean;
};
/** « Refusez-le s'il arrive » : tant qu'on ne le sait ni perdu, ni revenu à la boutique. */
export const peutEncoreArriver = (a: AnnulationDite): boolean => Boolean(a.partie) && a.cause !== "perdue" && !a.revenu;
/** Son motif, si la phrase ne le dit pas déjà (« le colis n'est jamais arrivé », « à votre demande »). */
export const motifDit = (a: AnnulationDite): string | null =>
  !a.motif || a.cause === "jamais_arrivee" || a.cause === "plus_voulue" || (a.cause === "perdue" && a.motif === PERDU) ? null : a.motif;
/** Le motif que la base écrit pour cette raison (public.gestion_annuler_partie). */
const PERDU = "Le colis s'est perdu ou abîmé en route";
/** Annulée : quand et par qui. Refusée au téléphone, la note de l'appel reste à l'équipe. */
export function phraseAnnulee(c: { annulee_le?: string | null; payee_en_ligne?: boolean; reglement?: { regle_millimes?: number } | null; remboursements?: unknown[] }, a: AnnulationDite): string {
  const le = c.annulee_le ? jourDit(c.annulee_le) : null;
  const regle = c.reglement?.regle_millimes;
  if (a.partie) {
    const x = t.compte.annuleePartie;
    const cle = a.cause && a.cause in x.cause ? a.cause : "autre";
    const motif = motifDit(a);
    // Un règlement noté sans son montant : sa ligne le dit, on ne jure pas « rien ».
    const argent = c.remboursements?.length ? null : c.payee_en_ligne ? x.payee : regle ? x.regle(formatePrix(regle)) : c.reglement && regle === undefined ? null : t.compte.colisRefuse.rienDu;
    return [x.cause[cle](le), argent, peutEncoreArriver(a) ? x.siIlArrive : null, motif ? x.motif(motif) : null].filter(Boolean).join(" ");
  }
  const x = t.compte.etatAnnulee;
  if (c.payee_en_ligne) return x.payee(le, a.motif ?? null, a.par === "appel" || a.par === "demande" ? a.par : null);
  if (regle) return x.regle(le, formatePrix(regle), a.motif ?? null, a.par !== "boutique" && a.par !== "delai");
  return a.par === "boutique" ? x.boutique(le, a.motif ?? null) : x[a.par](le);
}

/** « Confirmée par téléphone le 12 janvier. », « Expédiée sans appel, le 12 janvier. » (private.confirmation_dite). */
export const phraseConfirmation = (z: { par: string | null; le: string }, retrait = false): string | null =>
  t.compte.confirmation[z.par ?? (retrait ? "sansRetrait" : "sans")]?.(jourDit(z.le)) ?? null;

/** Et la boutique ne lui a pas encore répondu : ni avis à donner, ni délai pour rendre ce qu'il attend toujours. */
export const attendSonColis = (s: Parameters<typeof ditNonRecue>[0]): boolean =>
  ditNonRecue(s) && (s.demandes ?? []).some((d) => d.genre === "non_recue" && !d.traitee_le);

/** « Facture n° F-2026-0012, au nom de Bâtiplus SARL : la boutique vous la remet. » ; faite ici, elle s'ouvre : « Facture FA-2026-0012. » */
export function phraseFacture(f: FactureDite): string {
  const x = t.suites.facture;
  // Annulée ici, puis faite chez SkanFact : son numéro n'est pas celui d'un document d'ici, la boutique la remet.
  if (f.documents?.length && !f.numero) return x.annulee(f.documents.filter((d) => d.genre === "facture").at(-1)?.numero ?? "");
  if (f.numero && (f.societe === null ? f.documents?.length : f.documents?.some((d) => d.numero === f.numero))) return x.prete(f.numero, f.societe);
  if (f.societe === null) return "";
  return f.remise_le ? x.remise(f.numero, f.societe, jourDit(f.remise_le)) : f.numero ? x.faite(f.numero, f.societe) : x.demandee(f.societe);
}

/** Ses documents qui s'ouvrent : la facture valable d'abord ; annulée, elle reste, après elle, et son lien le dit (alpha, clients N068). */
export function documentsOuvrables(f: FactureDite): DocumentDit[] {
  const liens = (f.documents ?? []).filter((d) => d.jeton);
  const valable = (d: DocumentDit) => d.genre === "facture" && !d.annulee;
  return [...liens.filter(valable), ...liens.filter((d) => !valable(d))];
}

/** « À vous rendre : 20,000 TND, en espèces, par le livreur. » ; remis, « Rendu : … ». */
export function phraseRendu(r: RenduDit, retrait: boolean, fait: boolean): string {
  const x = t.suites.rendu;
  const comment = r.mode === "avoir" ? x.avoir(r.code) : x.comment[r.mode === "especes" && !retrait ? "livreur" : r.mode] ?? "";
  return [deduitDe(r) > 0 ? x.deduit(formatePrix(deduitDe(r))) : "", sortiDe(r) > 0 ? (fait ? x.fait : x.aRendre)(formatePrix(sortiDe(r)), comment) : ""].filter(Boolean).join(" ");
}

/** Avant de demander un échange : ce que coûte l'autre version (bêta, Hajer H024). « Même prix. », « 20,000 TND de moins : … ».
 *  `reste` : sa commande se règle plus tard, et ce qu'il y doit encore ; l'écart suit, rien ne se paie à la remise. */
export function phraseEcartVersion(ecart: number | undefined, quantite: number, reste: number | null = null): string | null {
  if (ecart === undefined) return null;
  const x = t.suites.dire.echange;
  const somme = Math.abs(ecart) * quantite;
  if (somme === 0) return x.memePrix;
  if (reste !== null && ecart > 0) return x.enPlusCommeLa(formatePrix(somme));
  return (ecart > 0 ? x.enPlus : reste !== null && reste >= somme ? x.enMoinsDeduit : x.enMoins)(formatePrix(somme));
}

/** Ce qui a changé, et ce qu'elle porte maintenant (bêta, Hajer H021) : « La boutique a changé l'adresse le 28 décembre.
 *  Avant : … Maintenant : … Total : 67,000 → 64,000 TND. » */
export function phraseChangement(change: Changement): string {
  const x = t.suites.changement;
  const c = change.quoi === "contact" && change.avant && change.apres ? { ...change, ...contactQuiChange(change.avant, change.apres) } : change;
  return [
    ((c.par === "client" ? x.parLui[c.quoi] : undefined) ?? x.quoi[c.quoi])(jourDit(c.le)),
    c.avant ? x.avant(c.avant) : null,
    c.apres ? x.maintenant(c.apres) : null,
    c.total_avant !== undefined && c.total_apres !== undefined && c.total_avant !== c.total_apres ? x.total(formatePrix(c.total_avant), formatePrix(c.total_apres)) : null,
  ].filter(Boolean).join(" ");
}

/** Ce qu'il a dit, et où ça en est. `annulableDes` : relancée sans réponse, quand il pourra l'annuler (« ici » : maintenant) ;
 *  `seul` : lui-même, ou en le demandant, au suivi d'une commande sans compte (qui n'annonce jamais de date). */
export function phraseDemande(d: DemandeDite, annulableDes: string | null = null, seul = true): string {
  const x = t.suites.demande;
  const le = jourDit(d.cree_le);
  if (d.genre === "echange") {
    const quoi = x.echange(d.piece ?? "", d.voulue, le);
    if (d.issue === "acceptee") return `${quoi} ${d.echange ? x.accepte(d.echange) : x.accepteSans}`;
    if (d.issue === "refusee") return `${quoi} ${x.refuse}`;
    return d.traitee_le ? quoi : `${quoi} ${x.attend}`;
  }
  if (d.genre === "relance" && !d.traitee_le && annulableDes) return `${x.relance(le)} ${annulableDes === "ici" ? x.annulableIci(seul) : x.annulableDes(momentDit(annulableDes))}`;
  if (d.genre === "boutique") return x.boutique(le);
  if (d.genre === "a_corriger" || d.genre === "a_annuler") return `${x[d.genre](le)}${d.issue === "acceptee" ? ` ${x.faite}` : d.traitee_le ? "" : ` ${x.verifie}`}`;
  // Un message lu n'attend pas toujours une réponse : on ne lui dit pas que la boutique tarde.
  return `${x[d.genre](le)}${d.traitee_le ? "" : ` ${d.genre === "message" ? x.pasLu : x.attend}`}`;
}
