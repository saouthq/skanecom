import { t } from "./i18n";
import { formatePrix } from "./prix";
import { commentReglee, ditPayePar, jourLong, ouEnEstLeReglement, ouEnEstSaCommande, resteDe, type ReglementConvenu } from "./reglement";
import { deduitDe, sortiDe } from "./rendu";

/* ============================================================================
   LA FACTURE SIMPLE (migration …_facture_simple) — ce que la base a figé le jour
   où elle a été faite : qui vend, à qui, chaque ligne, la TVA par taux, comment
   elle est payée. Lue par l'équipe (gestion_facture), par le client sur son lien
   (/facture/<jeton>, public.facture_par_lien) et par l'e-mail. Un avoir est le
   même document, à l'envers.

   UNE FACTURE FAITE SE RELIT COMME LE JOUR OÙ ELLE A ÉTÉ FAITE, au mot et au
   millime près (alpha, Nadia N112 : 339,000 devenus 338,000 sous le même
   numéro). Changer une règle, c'est en donner une nouvelle aux factures
   suivantes (contenu.regles, private.regles_de_facture) et garder l'ancien
   rendu à côté : tests/unitaires/factures-figees.test.ts le vérifie.
   ========================================================================== */

export const JETON_FACTURE = /^[0-9a-f]{64}$/;
/** « FA-2026-0012 », « AV-2026-0003 ». */
export const NUMERO_FACTURE = /^(FA|AV)-\d{4}-\d{4,}$/;

/** Les règles du jour où la feuille a été faite. Rien de dit : une facture d'avant …136200, et ses règles à elle. */
export type ReglesFacture = {
  /** « boutique » : le timbre est à sa charge, le client paie le total de sa commande. Absent : il s'y ajoutait. */
  timbre?: "boutique";
  /** « selon_reglement » : réglée, la phrase du bas ne dit plus comment payer. Absent : elle s'imprime telle quelle. */
  mention?: "selon_reglement";
};
export type LigneFacture = {
  genre: "article" | "livraison" | "avoir"; nom: string; detail?: string | null; sku?: string | null;
  quantite?: number; prix_millimes?: number; remise_millimes?: number;
  /** Un échange : la part de la remise qui est, en fait, la pièce rendue (…_avoir_d_un_echange). Absente : la feuille disait « remise ». */
  rendue_millimes?: number;
  taux: number | null; ht: number; ttc: number;
};
export type TauxFacture = { taux: number | null; ttc: number; ht: number };
export type VendeurFacture = {
  nom: string; raison_sociale: string | null; forme_juridique?: string | null; adresse: string | null; matricule_fiscal: string | null;
  rne?: string | null; email?: string | null; telephone?: string | null;
  /** Son logo de ce jour-là ; null : elle n'en avait pas ; absent : une facture d'avant …136200, qui ne le sait pas. */
  logo?: { chemin: string; ratio: number | null; mode: string | null } | null;
};
export type ClientFacture = { societe: boolean; nom: string; matricule_fiscal: string | null; adresse: string | null; telephone: string | null };
export type PaiementFacture = {
  mode: string; paye: boolean; paye_par: string | null; reference: string | null; reglement: ReglementConvenu | null;
  par_avoir_millimes: number; avoir: string | null;
};
export type ContenuFacture = {
  regles?: ReglesFacture;
  vendeur: VendeurFacture;
  client: ClientFacture;
  commande: { numero: string; cree_le: string; livree_le: string | null; sur_place: boolean; mode_livraison: string; code_promo?: string | null; echange_de?: string | null };
  lignes: LigneFacture[];
  /** Par taux, le plus fort d'abord ; un seul, null : la boutique ne facture pas la TVA. */
  taux: TauxFacture[];
  paiement?: PaiementFacture;
  mention?: string | null;
  /** Un avoir : la facture qu'il corrige, et comment l'argent est rendu. */
  facture?: { numero: string; emise_le: string };
  rendu?: { mode: string; le: string; code: string | null; /** La part déduite de ce qu'il devait encore. */ deduit_millimes?: number } | null;
};
export type GenreFacture = "facture" | "avoir";
/** Ce que les listes en lisent (private.facture_dite). */
export type FactureLue = {
  numero: string; genre: GenreFacture; emise_le: string; total_millimes: number; ht_millimes: number; timbre_millimes: number;
  regles?: ReglesFacture | null;
  client: string; motif: string | null; jeton: string; envoyee_le: string | null; envoyee_a: string | null;
  annulee_par: string | null; facture: string | null;
};
export type DocumentFacture = Omit<FactureLue, "envoyee_le" | "envoyee_a"> & {
  contenu: ContenuFacture; commande: string;
  avoirs: { numero: string; emise_le: string; total_millimes: number; jeton: string }[];
  /** Un avoir : le lien de sa facture. */
  jeton_facture: string | null;
  /** Où en est le règlement AUJOURD'HUI (private.reglement_du_jour) : jamais sur la feuille, à côté. `statut`, celui de la
   *  commande, et ce que la boutique doit rendre (…136281) ; `a_regler` : son argent est encore attendu (…136295). */
  aujourdhui?: { reglement: ReglementConvenu | null; payee: boolean; statut?: string; a_rendre_millimes?: number; a_regler?: boolean };
};

const JOUR = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" });
/** Une date et heure de la base → « 24 décembre 2026 », à Tunis. */
export const jourFacture = (iso: string): string => jourLong(JOUR.format(new Date(iso)));

/** La boutique ne facture pas la TVA : ni taux, ni hors taxe. */
export const sansTva = (c: Pick<ContenuFacture, "taux">): boolean => c.taux.every((x) => x.taux === null);

/** Le timbre que la feuille ajoute à ce que paie le client : rien, sauf sur une facture d'avant qu'il soit à la charge de la boutique. */
export function timbreEnPlus(d: Pick<FactureLue, "timbre_millimes" | "regles"> & { contenu?: Pick<ContenuFacture, "regles"> }): number {
  return (d.contenu?.regles ?? d.regles)?.timbre === "boutique" ? 0 : d.timbre_millimes ?? 0;
}
/** Ce que la feuille demande en tout. */
export const netAPayer = (d: Parameters<typeof timbreEnPlus>[0] & Pick<FactureLue, "total_millimes">): number => d.total_millimes + timbreEnPlus(d);

/** Ce qui est ôté du prix d'une ligne : la pièce rendue d'un échange, et ce qui est vraiment une remise. Une facture
 *  d'échange faite avant qu'on les sépare disait « remise » : elle le dit toujours. */
export function oteDeLaLigne(l: Pick<LigneFacture, "remise_millimes" | "rendue_millimes">): { rendue: number; remise: number } {
  const ote = l.remise_millimes ?? 0;
  const rendue = Math.min(l.rendue_millimes ?? 0, ote);
  return { rendue, remise: ote - rendue };
}

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Un règlement convenu, sur la facture : faite après un retour, ce qui en a été déduit n'est plus à régler. Elle disait
 *  « Réglée par virement » pour 107 dinars quand 80 étaient entrés (dernière relecture de la facture simple). */
function phraseConvenu(r: ReglementConvenu, paye: boolean, total: number, timbre: number): string {
  const x = t.feuilleFacture.paiement;
  const recu = r.regle_millimes ?? 0;
  const reste = resteDe(r, total);
  const deduit = Math.max(total - recu - reste, 0);
  const comment = commentReglee(r, true);
  if (paye && deduit <= 0) return x.regle(comment);
  if (reste <= 0) return recu <= 0 ? x.rienNeReste : deduit > 0 ? x.regleEtDeduit(formatePrix(recu), comment) : x.regle(comment);
  const { texte } = ouEnEstLeReglement(deduit > 0 ? { ...r, regle_millimes: 0 } : r, (deduit > 0 ? reste : total) + timbre, formatePrix);
  return deduit > 0 ? x.resteUneFoisDeduit(formatePrix(reste + timbre), texte, formatePrix(deduit)) : `${majuscule(texte)}.`;
}

/** Comment elle est payée, au jour où elle a été faite. Le timbre d'une ancienne s'ajoute à ce qui restait à régler. */
export function phrasePaiement(d: Pick<DocumentFacture, "contenu" | "total_millimes" | "timbre_millimes">): string | null {
  const p = d.contenu.paiement, c = d.contenu.commande, x = t.feuilleFacture.paiement;
  if (!p) return null;
  const reste = d.total_millimes - p.par_avoir_millimes;
  const avoir = p.par_avoir_millimes > 0 ? x.avoir(formatePrix(p.par_avoir_millimes), p.avoir) : null;
  const argent = reste <= 0 ? null
    : p.reglement ? phraseConvenu(p.reglement, p.paye, reste, timbreEnPlus(d))
    : p.mode !== "cod" ? (p.paye ? x.enLigne : x.enLigneAttendu)
    : c.sur_place ? x.auMagasin(ditPayePar(p.paye_par, p.reference))
    : c.mode_livraison === "retrait" ? (p.paye ? x.auRetrait(ditPayePar(p.paye_par, p.reference)) : x.auRetraitAttendu)
    : p.paye ? x.aLaLivraison : x.aLaLivraisonAttendu;
  return [avoir, argent].filter(Boolean).join(" ") || null;
}

/** Plus rien à régler, au jour où elle a été faite : payée, soldée par un avoir, ou vendue au magasin. */
export function dejaReglee(d: Pick<DocumentFacture, "contenu" | "total_millimes">): boolean {
  const p = d.contenu.paiement;
  if (!p) return false;
  const reste = d.total_millimes - p.par_avoir_millimes;
  if (p.reglement) return p.paye || resteDe(p.reglement, reste) <= 0;
  return p.paye || reste <= 0 || (p.mode === "cod" && d.contenu.commande.sur_place);
}

/** Une phrase finit à son point, sauf après une initiale : « M. », « S.A.R.L. » ; et à la ligne. */
const FIN_DE_PHRASE = /(?<=[.!?])(?<!(?:^|[^\p{L}])\p{Lu}\.)\s+(?=\p{Lu})|\s*\n+\s*/u;
/** Dire comment la payer : un RIB, un chèque, un virement, ou « Règlement à… ». */
const POUR_PAYER = /\b(?:RIB|IBAN)\b|virement|ch[èe]que|^(?:r[èe]glement|paiement|payable|à (?:payer|régler))(?!\p{L})/iu;
/** Ce que la loi, ou le contrat, demande d'y lire même payée ; et comment la boutique rend l'argent, qui ne sert qu'une fois payée. */
const A_GARDER = /(?<!\p{L})(?:TVA|taxes?|exon[ée]r|r[ée]gime|article|retenue|p[ée]nalit|retard|escompte|rembours|rendu|garanti)/iu;

/** Ce qui a changé depuis la feuille : payée, un règlement reçu ou repris, une échéance déplacée, un paiement d'avance défait,
 *  la commande annulée ; null quand elle dit encore vrai. La feuille dit « À régler par chèque » pour toujours, et le client qui
 *  la rouvrait n'avait pas d'autre réponse ; à l'inverse, « Réglée par chèque » y reste écrit quand le chèque revient impayé
 *  (alpha, Nadia N112 et N113). Une ancienne ajoute son timbre au total, que la commande ne demande pas : tant qu'il reste à
 *  régler, on dit combien. */
export function reglementDepuis(d: Pick<DocumentFacture, "genre" | "annulee_par" | "contenu" | "total_millimes" | "timbre_millimes" | "aujourdhui">): string | null {
  const p = d.contenu.paiement, a = d.aujourdhui, x = t.lienFacture.depuis;
  if (d.genre === "avoir" || d.annulee_par || !p || !a) return null;
  const { sur_place, mode_livraison } = d.contenu.commande;
  const retrait = mode_livraison === "retrait";
  // Annulée ou refusée, son avoir pas encore fait : on ne lui réclame rien, et l'argent payé d'avance lui revient.
  if (a.statut === "annulee" || a.statut === "refusee") {
    return x.close(a.statut === "annulee" ? "annulee" : retrait ? "pasRetiree" : "pasLivree", a.a_rendre_millimes ? formatePrix(a.a_rendre_millimes) : null);
  }
  const du = d.total_millimes - p.par_avoir_millimes;
  const attendu = x.aRegler(retrait);
  const avant = p.reglement ? ouEnEstSaCommande(p.reglement, du, formatePrix) : p.paye || sur_place ? x.payee : attendu;
  const maintenant = a.reglement ? ouEnEstSaCommande(a.reglement, du, formatePrix) : a.a_regler ? attendu : a.payee ? x.payee : avant;
  const reste = a.reglement ? resteDe(a.reglement, du) : a.a_regler ? du : 0;
  // « reste 47,000 TND à régler… » dit déjà combien.
  if (reste > 0 && timbreEnPlus(d)) return x.sansTimbre(reste < du ? maintenant : `${formatePrix(reste)} ${maintenant}`, formatePrix(d.timbre_millimes));
  // Payée ce jour-là, et encore : rien de neuf.
  return maintenant === avant || du <= 0 || (p.paye && reste <= 0) ? null : maintenant;
}

/** La phrase au bas (réglage facture.mention), telle qu'on l'imprime. La facture de l'école disait « Payée à la livraison »
 *  et, dessous, « Règlement par chèque ou virement » (alpha, clients N078) : déjà réglée, elle ne dit plus comment la payer.
 *  Un régime fiscal ou un merci s'y lit toujours. Un avoir ne la porte que sans TVA, pour l'exonération, et sans le RIB :
 *  le client n'a rien à y payer (alpha, Mourad R2). */
export function mentionDite(d: Pick<DocumentFacture, "genre" | "contenu" | "total_millimes">): string | null {
  // Une ancienne l'imprimait telle quelle, payée ou non, et son avoir aussi.
  if (d.contenu.regles?.mention !== "selon_reglement") return d.contenu.mention || null;
  const mention = d.contenu.mention?.trim(), avoir = d.genre === "avoir";
  if (!mention || (avoir && !sansTva(d.contenu))) return null;
  if (!avoir && !dejaReglee(d)) return mention;
  return mention.split(FIN_DE_PHRASE).filter((x) => !POUR_PAYER.test(x) || A_GARDER.test(x)).join(" ") || null;
}

/** Un avoir : comment l'argent revient au client. `total` : ce que vaut l'avoir, pour dire la part déduite et la part rendue. */
export function phraseRendu(r: ContenuFacture["rendu"], total = 0): string | null {
  const x = t.feuilleFacture.rendu;
  if (!r) return null;
  const le = jourFacture(r.le);
  const somme = { montant_millimes: total, deduit_millimes: r.deduit_millimes, mode: r.mode };
  if (r.mode !== "deduit" && deduitDe(somme) > 0) {
    const sorti = formatePrix(sortiDe(somme));
    const dit = r.mode === "avoir" ? x.resteEnAvoir(sorti, r.code, le) : x.reste[r.mode]?.(sorti, le);
    return [x.partie(formatePrix(deduitDe(somme))), sortiDe(somme) > 0 ? dit : null].filter(Boolean).join(" ");
  }
  switch (r.mode) {
    case "especes": return x.especes(le);
    case "carte": return x.carte(le);
    case "virement": return x.virement(le);
    case "avoir": return x.avoir(r.code, le);
    case "deduit": return x.deduit(le);
    default: return null;
  }
}

/** L'adresse du document pour le client : /facture/<jeton> sur sa vitrine. */
export const lienFacture = (vitrine: string | null, jeton: string | null): string | null =>
  vitrine && jeton ? `${vitrine.replace(/\/$/, "")}/facture/${jeton}` : null;
