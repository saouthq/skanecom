import { etatVitrineFermee, type EtatFermee } from "./boutique-fermee";
import { contactQuiChange } from "./contact-change";
import { t } from "./i18n";
import { formatePrix } from "./prix";
import { deduitDe, sortiDe } from "./rendu";
import { dateFr } from "@/lib/dates";
import { jourTunis } from "@/lib/jours";
import { jourLong, type EcheanceChangee } from "@/lib/reglement";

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
export type Changement = { le: string; quoi: "adresse" | "contact" | "articles" | "magasin" | "livraison" | "prix"; /** « client » : corrigé par lui (…_a_qui_on_livre). */ par?: string | null; /** Sur une demande faite au suivi, sans se connecter (…_la_voie_relue). */ au_suivi?: boolean; avant?: string; apres?: string; total_avant?: number; total_apres?: number };
/** `correction` : ce que le client a corrigé lui-même ; la boutique le lit, lui seulement si elle y a répondu.
 *  `a_corriger`, `a_annuler` : demandé au suivi, sans compte ; la boutique l'applique après avoir rappelé (…_suivi_sans_compte).
 *  `boutique` : elle a écrit la première, dans `reponse` (…_ecrire_la_premiere). */
export type GenreDemande = "relance" | "non_recue" | "retard" | "echange" | "message" | "correction" | "a_corriger" | "a_annuler" | "plus_voulue" | "boutique";
export type DemandeDite = {
  genre: GenreDemande; message: string | null; cree_le: string; traitee_le: string | null; issue: "acceptee" | "refusee" | "retiree" | null; reponse: string | null;
  /** « suivi » : écrit au suivi, sans se connecter, donc peut-être pas par lui (…_la_voie_se_dit_partout). */
  voie?: "compte" | "suivi" | null;
  /** Il peut encore la retirer. */
  retirable?: boolean;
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
  /** Livrée, à régler plus tard : la date n'est plus celle qu'il a lue (private.echeance_changee). */
  echeance_changee?: EcheanceChangee | null;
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

/** Les mêmes faits pour tous les textes (private.dit_a_l_acheteur) : ce qui lui a été rendu, son avoir revenu, qui reçoit le
 *  colis. Absent (une base d'avant) : on ne sait pas, et l'on n'en dit rien. */
export type FaitsDits = {
  /** Payée en ligne, puis remboursée par la boutique : `payee_en_ligne` est alors faux. */
  remboursee?: boolean;
  /** Son acompte ou son virement, déjà rendu : il a quitté `regle_millimes`. */
  avance_rendue_millimes?: number;
  /** Ce qui est revenu sur l'avoir qu'elle avait dépensé ; `avoir_arrete` : il ne se dépense plus (sa date est passée). */
  avoir_revenu_millimes?: number;
  avoir_arrete?: boolean;
  /** Le livreur l'a perdu, revenue sans être livrée ou annulée en route : il n'arrivera plus. */
  colis_perdu?: boolean;
  /** Quelqu'un d'autre reçoit le colis ; et c'est lui que le livreur appelle. */
  autre_recoit?: boolean;
  autre_appele?: boolean;
  /** Un cadeau qu'il paie lui-même, avant l'envoi : pas encore payé, pas encore parti (…_je_paie_dans_les_courriels). */
  je_paie?: boolean;
  /** Elle se paie à la remise, et ne l'est pas encore. */
  a_la_remise?: boolean;
};

/** « C'est moi qui paie », et ce n'est pas encore fait : combien, quand et comment. Les mêmes mots sur sa page de fin, au suivi,
 *  dans son compte et ses e-mails. Une fois confirmée, on ne lui dit plus d'attendre l'appel de la boutique : il a eu lieu. */
export const phraseJePaie = (c: { statut?: string; total_millimes: number }): string =>
  (c.statut === "confirmee" ? t.cadeau.suiteJePaieConfirmee : t.cadeau.suiteJePaie)(formatePrix(c.total_millimes));
/** La même, là où rien d'autre ne dit ce que le livreur fera : un rappel complet. null : rien à lui rappeler. */
export const rappelJePaie = (c: { statut?: string; total_millimes: number } & FaitsDits): string | null =>
  !c.je_paie ? null : c.statut === "confirmee" ? `${phraseJePaie(c)} ${t.cadeau.sansSonPaiement(Boolean(c.autre_recoit))}` : phraseJePaie(c);

/** Qui la règle à la remise, à côté de son montant (suivi, compte) : ses e-mails et ses SMS le disaient déjà. */
export const quiRegle = (c: { mode_livraison: string } & FaitsDits): string | null =>
  !c.a_la_remise ? null : c.mode_livraison === "retrait" ? t.compte.regleAuRetrait : c.autre_recoit ? t.compte.regleQuiRecoit : t.compte.regleAuLivreur;

type SonArgent = Pick<FaitsDits, "remboursee" | "avance_rendue_millimes"> & {
  payee_en_ligne?: boolean; /** Un règlement noté sans son montant : on ne sait pas. */ reglement?: { regle_millimes?: number } | null; remboursements?: unknown[];
};
/** Ce qui se promet dépend de l'histoire (annulée, à renvoyer, perdue) et de qui parle (« la boutique », « nous »). */
export type VoixArgent = { payee: string; regle: (montant: string) => string; reste: (tout: string, rendu: string) => string };

/** A-t-il versé quelque chose, rendu depuis ou non ? Alors on ne lui dit jamais « rien à payer » tout court. */
export const aVerse = (c: SonArgent): boolean =>
  Boolean(c.payee_en_ligne || c.remboursee || c.reglement?.regle_millimes || c.avance_rendue_millimes);

/** Ce que devient l'argent qu'il avait versé, une fois la commande annulée ou revenue. Un seul endroit : payée en ligne,
 *  acompte, virement, déjà rendu ou non, chaque texte suit le même ordre. `rien` : ce qu'on dit à qui n'a rien versé. */
export function phraseArgent(c: SonArgent, voix: VoixArgent, rien: string | null = null): string | null {
  // Ses remboursements sont listés sous la commande, un par un.
  if (c.remboursements?.length) return null;
  const x = t.compte.argent;
  if (c.payee_en_ligne) return voix.payee;
  if (c.remboursee) return x.rembourse;
  const regle = c.reglement?.regle_millimes ?? 0;
  const rendu = c.avance_rendue_millimes ?? 0;
  if (regle > 0 && rendu > 0) return voix.reste(formatePrix(regle + rendu), formatePrix(rendu));
  if (regle > 0) return voix.regle(formatePrix(regle));
  if (rendu > 0) return x.rendu(formatePrix(rendu));
  // Un règlement noté sans son montant : sa ligne le dit, on ne jure pas « rien ».
  return c.reglement && c.reglement.regle_millimes === undefined ? null : rien;
}

/** « Les 107,000 TND de votre avoir AVOIR-7K2 sont revenus dessus… ». Le code, dans son compte et son e-mail ; jamais au suivi. */
export function phraseAvoir(c: Pick<FaitsDits, "avoir_revenu_millimes" | "avoir_arrete"> & { code_promo?: string | null }): string | null {
  const montant = c.avoir_revenu_millimes ?? 0;
  const x = t.compte.argent;
  return montant > 0 ? (c.avoir_arrete ? x.avoirArrete : x.avoirRevenu)(formatePrix(montant), c.code_promo ?? null) : null;
}

/** Pas livrée, et pourquoi (t.compte.etatRefus) : un colis perdu n'est pas « revenu à la boutique » (clients N066, nadia N095). */
export const cleRefus = (c: { colis_perdu?: boolean; refus_origine?: string | null }): string =>
  !c.colis_perdu ? c.refus_origine ?? "autre" : c.refus_origine === "client" ? "clientPerdu" : "perdu";

type NonLivree = SonArgent & FaitsDits & Parameters<typeof cleRefus>[0] & { mode_livraison?: string | null; code_promo?: string | null; /** L'équipe a noté « Colis revenu ». */ colis_revenu?: boolean };
/** Pas livrée, ou pas retirée : ce qui s'est passé, où est le colis, et ce que devient son argent. */
export function phraseNonLivree(c: NonLivree): string {
  const cle = cleRefus(c);
  const x = t.compte.colisRefuse;
  const avoir = phraseAvoir(c);
  // Pas venu la chercher : il n'a jamais rien dû, on ne parle que de ce qu'il a versé.
  if (c.mode_livraison === "retrait") return [t.compte.etatRetrait.refusee, phraseArgent(c, x.retrait), avoir].filter(Boolean).join(" ");
  // Perdu : la même phrase dit le colis et l'argent.
  if (cle === "perdu") {
    const argent = phraseArgent(c, x.perdu);
    return [argent ? x.perduSeul : t.compte.etatRefus.perdu, argent, avoir].filter(Boolean).join(" ");
  }
  const autre = (c.autre_appele && cle === "injoignable") || (c.autre_recoit && (cle === "client" || cle === "clientPerdu")) ? t.compte.etatRefusAutre[cle] : undefined;
  return [
    autre ?? t.compte.etatRefus[cle] ?? t.compte.etatRefus.autre,
    c.colis_perdu ? null : c.colis_revenu ? x.revenu : x.enChemin,
    phraseArgent(c, cle === "client" || cle === "clientPerdu" ? x.refusee : x.renvoi, x.rienDu),
    avoir,
  ].filter(Boolean).join(" ");
}

export type AnnulationDite = {
  par: "client" | "appel" | "delai" | "demande" | "boutique"; motif?: string | null;
  /** Annulée après son départ : le colis est dehors. `cause` : pourquoi, quand on le sait (t.compte.annuleePartie). */
  partie?: boolean; cause?: string | null;
  /** Le colis est de retour à la boutique : il n'arrivera plus chez lui. */
  revenu?: boolean;
  /** Sur une demande faite au suivi, sans se connecter : pas « à votre demande ». */
  au_suivi?: boolean;
};
/** « Refusez-le s'il arrive » : tant qu'on ne le sait ni perdu (d'emblée, ou plus tard), ni revenu à la boutique.
 *  … et à qui le dire : ce n'est pas toujours l'acheteur qui ouvre la porte. `court` : dans un SMS. */
export function phraseSIlArrive(c: Pick<FaitsDits, "autre_recoit" | "colis_perdu">, a: AnnulationDite | null | undefined, court = false): string | null {
  if (!a?.partie || a.cause === "perdue" || a.revenu || c.colis_perdu) return null;
  const x = t.compte.annuleePartie;
  return !c.autre_recoit ? x.siIlArrive : court ? x.siIlArriveAutreCourt : x.siIlArriveAutre;
}
/** Son motif, si la phrase ne le dit pas déjà (« le colis n'est jamais arrivé », « à votre demande », « échange annulé »). */
export const motifDit = (a: AnnulationDite): string | null =>
  !a.motif || a.motif === ECHANGE_ANNULE || a.cause === "jamais_arrivee" || a.cause === "plus_voulue" || (a.cause === "perdue" && a.motif === PERDU) ? null : a.motif;
/** Le motif que la base écrit pour cette raison (public.gestion_annuler_partie). */
const PERDU = "Le colis s'est perdu ou abîmé en route";
/** … et celui qu'elle écrit pour un échange annulé, l'équipe n'en donnant pas (public.gestion_annuler_echange). */
const ECHANGE_ANNULE = "Échange annulé";
type Annulee = SonArgent & FaitsDits & { annulee_le?: string | null; code_promo?: string | null };
/** Annulée : quand et par qui, ce que devient son argent, et pourquoi. Refusée au téléphone, la note de l'appel reste à l'équipe. */
export function phraseAnnulee(c: Annulee, a: AnnulationDite): string {
  const le = c.annulee_le ? jourDit(c.annulee_le) : null;
  const p = t.compte.annuleePartie;
  const motif = motifDit(a);
  const fin = [phraseAvoir(c), phraseSIlArrive(c, a), motif ? p.motif(motif) : null];
  const cause = a.cause === "plus_voulue" && a.au_suivi ? "plus_voulue_suivi" : a.cause && a.cause in p.cause ? a.cause : "autre";
  const par = a.par === "demande" && a.au_suivi ? "suivi" : a.par;
  const x = t.compte.etatAnnulee;
  const debut = a.partie ? [p.cause[cause](le), phraseArgent(c, p, t.compte.colisRefuse.rienDu)]
    : aVerse(c) ? [x.sansLivraison(le, par), phraseArgent(c, { ...p, payee: x.payee })]
    : [x[par](le)];
  return [...debut, ...fin].filter(Boolean).join(" ");
}

/** Le mot de la pastille : « Livrée », « Prête au retrait »… Revenue sans être livrée, qui était absent n'a rien « refusé ». */
export const statutDit = (c: { statut: string; mode_livraison?: string | null; refus_origine?: string | null }): string => {
  const retrait = c.mode_livraison === "retrait";
  return (retrait ? t.commande.statutRetrait[c.statut] : undefined)
    ?? (!retrait && c.statut === "refusee" && c.refus_origine !== "client" ? t.compte.nonLivree : undefined)
    ?? t.commande.statut[c.statut] ?? c.statut;
};

/** Ce qu'il faut savoir d'une commande pour la raconter : ce que rendent le compte et le suivi. */
export type CommandeEnEtat = NonLivree & Annulee & SuitesClient & { statut: string; mode_livraison: string; livree_le?: string | null; annulation?: AnnulationDite | null };
/** Où en est la commande, en une phrase : la même dans « Mes commandes », au suivi sans compte et sur la page de fin. */
export const phraseEtat = (c: CommandeEnEtat, fermee: EtatFermee | null = null): string =>
  (ditNonRecue(c) ? (c.demandes ?? []).some((d) => d.genre === "non_recue" && !vientDuSuivi(d)) ? t.compte.etatNonRecue : t.compte.etatNonRecueSuivi : undefined)
    ?? etatVitrineFermee(c, fermee)
    ?? (boutiqueTarde(c) ? t.compte.etatTarde[c.statut] : undefined)
    ?? (c.statut === "refusee" ? phraseNonLivree(c) : undefined)
    ?? (c.statut === "annulee" && c.annulation ? phraseAnnulee(c, c.annulation) : undefined)
    ?? (c.mode_livraison === "retrait" ? t.compte.etatRetrait[c.statut] : undefined)
    ?? (c.statut === "expediee" && c.autre_appele ? t.compte.etatExpedieeAutre : undefined)
    ?? t.compte.etat[c.statut] ?? "";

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
    ((c.par !== "client" ? undefined : (c.au_suivi ? x.auSuivi : x.parLui)[c.quoi]) ?? x.quoi[c.quoi])(jourDit(c.le)),
    c.avant ? x.avant(c.avant) : null,
    c.apres ? x.maintenant(c.apres) : null,
    c.total_avant !== undefined && c.total_apres !== undefined && c.total_avant !== c.total_apres ? x.total(formatePrix(c.total_avant), formatePrix(c.total_apres)) : null,
  ].filter(Boolean).join(" ");
}

/** « L'échéance a changé le 1er mars : à régler avant le 18 février 2027, au lieu du 10 mars 2027. » et pourquoi. */
export function phraseEcheance(e: EcheanceChangee, aujourdhui = jourTunis()): string {
  const x = t.suites.echeance;
  return [x.change(jourDit(e.le), jourLong(e.avant), jourLong(e.apres)),
    e.raison === "livraison" ? x.livraison(jourLong(e.livree_le)) : x.reglement,
    e.apres < aujourdhui ? x.passee : null].filter(Boolean).join(" ");
}

/** Ce qu'il a dit, et où ça en est. `annulableDes` : relancée sans réponse, quand il pourra l'annuler (« ici » : maintenant) ;
 *  `seul` : lui-même, ou en le demandant, au suivi d'une commande sans compte (qui n'annonce jamais de date). */
export function phraseDemande(d: DemandeDite, annulableDes: string | null = null, seul = true): string {
  const le = jourDit(d.cree_le);
  if (d.issue === "retiree") return `${ceQuiEstDit(d, le)} ${t.suites.demande.retiree}`;
  return `${ouElleEnEst(d, le, annulableDes, seul)}${vientDuSuivi(d) && !finitParLui(d) ? ` ${t.suites.demande.auSuivi.pasVous}` : ""}`;
}

/** Écrite au suivi, sans se connecter : par lui, ou par qui a son numéro de commande et son téléphone (clients N079). */
export const vientDuSuivi = (d: Pick<DemandeDite, "voie">): boolean => d.voie === "suivi";
/** Retirée, puis redemandée : ce que disait le retrait (« ne corrigez rien ») ne vaut plus. */
export const redemandee = (d: Pick<DemandeDite, "genre" | "cree_le">, toutes: Pick<DemandeDite, "genre" | "cree_le">[]): boolean =>
  toutes.some((autre) => autre.genre === d.genre && autre.cree_le > d.cree_le);
/** Une suite écrite d'une autre voie le dit dans le message même (private.mots_a_la_suite). */
const MELE = /\n\((Au suivi, sans se connecter|Depuis le compte)\) /;
/** Le dernier mot est de lui, depuis son compte : il a déjà dit que ce n'était pas lui. Qu'on réécrive au suivi, et il peut le redire. */
const finitParLui = (d: Pick<DemandeDite, "message">): boolean => (d.message ?? "").split(MELE).at(-2) === "Depuis le compte";
/** Écrite des deux voies : ce qui vient de son compte suit la marque « (Depuis le compte) », ou précède « (Au suivi…) ». Nul : d'une seule voie. */
export function partieDuCompte(d: Pick<DemandeDite, "message">): "avant" | "apres" | null {
  const m = MELE.exec(d.message ?? "");
  return m ? (m[1] === "Depuis le compte" ? "apres" : "avant") : null;
}
/** Dans son compte, sous ce qui a été demandé au suivi : « Ce n'est pas moi ». Il y a déjà répondu, ou elle est close : non. */
export const peutDirePasMoi = (d: DemandeDite, s: Pick<SuitesClient, "peut_dire">): boolean =>
  vientDuSuivi(d) && !d.retirable && d.issue !== "retiree" && !finitParLui(d) && (s.peut_dire ?? []).includes("message");

/** « Le 1er mars, vous avez écrit à la boutique. » ; au suivi, « un message a été laissé au suivi, sans se connecter ». */
function ceQuiEstDit(d: DemandeDite, le: string): string {
  const x = t.suites.demande;
  if (d.genre === "boutique" || d.genre === "correction") return x[d.genre](le);
  const y = vientDuSuivi(d) ? x.auSuivi : x;
  if (d.genre === "echange") return y.echange(d.piece ?? "", d.voulue, le);
  return vientDuSuivi(d) && MELE.test(d.message ?? "") ? x.auSuivi.mele(le) : y[d.genre](le);
}

function ouElleEnEst(d: DemandeDite, le: string, annulableDes: string | null, seul: boolean): string {
  const x = t.suites.demande;
  const attente = vientDuSuivi(d) ? x.auSuivi : x;
  const dit = ceQuiEstDit(d, le);
  if (d.genre === "echange") {
    if (d.issue === "acceptee") return `${dit} ${d.echange ? x.accepte(d.echange) : x.accepteSans}`;
    if (d.issue === "refusee") return `${dit} ${x.refuse}`;
    return d.traitee_le ? dit : `${dit} ${attente.attend}`;
  }
  if (d.genre === "relance" && !d.traitee_le && annulableDes) return `${dit} ${annulableDes === "ici" ? x.annulableIci(seul) : x.annulableDes(momentDit(annulableDes))}`;
  if (d.genre === "boutique") return dit;
  if (d.genre === "a_corriger" || d.genre === "a_annuler") return `${dit}${d.issue === "acceptee" ? ` ${x.faite}` : d.traitee_le ? "" : ` ${x.verifie}`}`;
  // Un message lu n'attend pas toujours une réponse : on ne lui dit pas que la boutique tarde.
  return `${dit}${d.traitee_le ? "" : ` ${d.genre === "message" ? attente.pasLu : attente.attend}`}`;
}
