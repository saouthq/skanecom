import { colisAnnules } from "./annuler-partie";
import { colisRefuses, ditLivrees } from "./tableau";
import { duMois } from "./tva-mois";

/* ============================================================================
   LE MOIS EN ARGENT (…_le_mois_en_argent.sql) — « combien j'ai gagné en
   janvier ? » (bêta, Slim S035) : vendu, livraisons, TVA, achats, ce que
   gardent les livreurs, et ce qu'il reste. La base calcule tout, en millimes ;
   ici, les lignes et les phrases qui disent ce qui n'y est pas.
   ========================================================================== */

export type BilanMois = {
  mois: string; en_cours: boolean;
  /** Le mois de la première livraison ; null, rien n'a encore été livré. */
  premier: string | null;
  commandes: number;
  /** Une pièce contre une autre, livrées dans le mois : à part. */
  echanges?: number;
  ventes_millimes: number; livraison_millimes: number; livre_millimes: number;
  tva_millimes: number;
  /** null : le suivi des achats est coupé, ou ce rôle ne lit pas les prix d'achat. */
  achats_millimes: number | null;
  ventes_couvertes_millimes: number | null;
  livreurs: {
    /** Les versements notés dans le mois, et les colis qu'ils couvrent. */
    versements: number; colis: number;
    /** Parmi eux, ceux où leurs frais n'étaient pas notés : tout ce qu'ils ont retenu compte comme des frais. */
    sans_frais: number;
    garde_millimes: number; manque_millimes: number; perdu_millimes: number;
    /** Livrés ce mois-là, pas encore reversés : leurs frais compteront avec leur versement (`sans_tarif` : inconnus). */
    a_verser: number; sans_tarif: number; a_venir_millimes: number;
    /** Livrés sans rien à encaisser, dans aucun versement. */
    sans_encaisser: number;
  };
  refusees: number;
  /** Parmi eux, ceux dont un versement compte déjà la course. */
  refusees_comptees?: number;
  /** Parmi eux, perdus par le livreur : ce qu'ils valaient n'est écrit nulle part. */
  colis_perdus?: number;
  /** Annulées alors que le colis était parti, et celles dont le colis s'est perdu. */
  annulees_parties?: number; annulees_perdues?: number;
  /** Parmi elles, celles dont un versement compte déjà la course. */
  annulees_comptees?: number;
  reste_millimes: number;
};

export type LigneBilan = { cle: string; nom: string; detail: string | null; millimes: number };

const s = (n: number) => (n > 1 ? "s" : "");

/** Les lignes du mois, dans l'ordre où l'argent passe ; leur somme fait ce qu'il reste. */
export function lignesDuMois(b: BilanMois): LigneBilan[] {
  const l = b.livreurs;
  return [
    { cle: "ventes", nom: "Articles vendus", detail: `${ditLivrees(b.commandes, b.echanges)}, remises et retours déduits`, millimes: b.ventes_millimes },
    ...(b.livraison_millimes ? [{ cle: "livraison", nom: "Livraisons payées par les clients", detail: null, millimes: b.livraison_millimes }] : []),
    ...(b.tva_millimes ? [{ cle: "tva", nom: "TVA comprise dans ces prix", detail: "elle n'est pas à vous : elle se déclare", millimes: -b.tva_millimes }] : []),
    ...(b.achats_millimes === null ? [] : [{ cle: "achats", nom: "Prix d'achat des articles vendus", detail: null, millimes: -b.achats_millimes }]),
    // Au jour où ils versent, pas à celui de la livraison : un mois fini ne bouge pas (alpha, Nadia N105).
    ...(l.garde_millimes || l.versements ? [{
      cle: "livreurs", nom: "Ce que les livreurs ont gardé",
      detail: `${l.versements} versement${s(l.versements)} noté${s(l.versements)} dans le mois, ${l.colis} colis porté${s(l.colis)}`,
      millimes: -l.garde_millimes,
    }] : []),
    ...(l.perdu_millimes ? [{ cle: "perdu", nom: "Manque, plus attendu", detail: "sur des versements incomplets que vous avez cessé d'attendre ce mois-là", millimes: -l.perdu_millimes }] : []),
  ];
}

/** Ce que le chiffre ne compte pas : dit, pour qu'on ne le croie pas complet. `ouvrables` : la direction peut ouvrir les
 *  prix d'achat à ce rôle (la comptabilité ; pas la lecture seule). */
export function reservesDuMois(b: BilanMois, montant: (m: number) => string, achats: { actif: boolean; lisible: boolean; ouvrables?: boolean }): string[] {
  const l = b.livreurs;
  const couvert = b.ventes_couvertes_millimes;
  // Déjà dans un versement : leur course est comptée.
  const refusees = b.refusees - (b.refusees_comptees ?? 0), annulees = (b.annulees_parties ?? 0) - (b.annulees_comptees ?? 0);
  const perdus = (b.colis_perdus ?? 0) + (b.annulees_perdues ?? 0);
  return [
    ...(l.versements || l.a_verser ? ["Les frais des livreurs comptent le jour où ils vous versent l'argent, pas le jour de la livraison : un mois fini ne bouge pas quand vous notez un versement."] : []),
    ...(l.a_verser ? [`${l.a_verser} colis livré${s(l.a_verser)} ce mois-là, pas encore reversé${s(l.a_verser)} : ${l.a_verser > 1 ? "leurs frais" : "ses frais"}${l.a_venir_millimes ? ` (environ ${montant(l.a_venir_millimes)}${l.sans_tarif ? `, sans compter ${l.sans_tarif} colis dont le tarif n'est pas connu` : ""})` : ""} compteront le mois de ${l.a_verser > 1 ? "leur" : "son"} versement.`] : []),
    ...(l.manque_millimes ? [`Un livreur doit encore ${montant(l.manque_millimes)} sur les versements de ce mois : c'est compté comme s'il allait les rendre.`] : []),
    ...(l.sans_frais ? [`${l.sans_frais > 1 ? `${l.sans_frais} versements où les frais du livreur n'étaient pas notés` : "Un versement où les frais du livreur n'étaient pas notés"} : tout ce qu'il a retenu compte ici comme ses frais.`] : []),
    ...(l.sans_encaisser ? [`${l.sans_encaisser} colis livré${s(l.sans_encaisser)} sans rien à encaisser (déjà payé${s(l.sans_encaisser)}, à régler plus tard, échange) : si le livreur vous compte ${l.sans_encaisser > 1 ? "leurs courses, cochez-les" : "sa course, cochez-le"} dans son versement, sinon ce n'est pas déduit.`] : []),
    ...(refusees > 0 || annulees > 0 ? [`Ce mois-là, ${[refusees > 0 ? colisRefuses(refusees, b.colis_perdus) : null, annulees > 0 ? colisAnnules(annulees, b.annulees_perdues) : null].filter(Boolean).join(" et ")} : si le livreur vous fait payer le retour, cochez ${refusees + annulees > 1 ? "ces colis" : "ce colis"} dans son versement ou notez-le en « Autres frais », sinon ce n'est pas déduit${perdus ? `, ni ce que valai${perdus > 1 ? "ent les colis perdus" : "t le colis perdu"}` : ""}.`] : []),
    ...(couvert !== null && b.ventes_millimes > 0 && couvert < b.ventes_millimes ? [`${montant(b.ventes_millimes - couvert)} de ventes sans prix d'achat connu : rien n'en est déduit.`] : []),
    ...(b.achats_millimes === null ? [achats.actif && !achats.lisible ? `Les prix d'achat sont réservés à la direction${achats.ouvrables ? ", qui peut vous les ouvrir dans Réglages" : ""} : ils ne sont pas déduits.` : "Les prix d'achat ne sont pas suivis : ils ne sont pas déduits."] : []),
    "Le loyer, les salaires, la publicité et l'emballage n'y sont pas.",
  ];
}

export const titreDuMois = (nom: string): string => `Le mois ${duMois(nom)}`;
