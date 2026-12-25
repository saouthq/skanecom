import { colisAnnules } from "./annuler-partie";
import { colisRefuses } from "./tableau";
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
  ventes_millimes: number; livraison_millimes: number; livre_millimes: number;
  tva_millimes: number;
  /** null : le suivi des achats est coupé, ou ce rôle ne lit pas les prix d'achat. */
  achats_millimes: number | null;
  ventes_couvertes_millimes: number | null;
  livreurs: { colis: number; a_verser: number; sans_frais: number; garde_millimes: number; manque_millimes: number; perdu_millimes: number };
  refusees: number;
  /** Parmi eux, perdus par le livreur : ce qu'ils valaient n'est écrit nulle part. */
  colis_perdus?: number;
  /** Annulées alors que le colis était parti, et celles dont le colis s'est perdu. */
  annulees_parties?: number; annulees_perdues?: number;
  reste_millimes: number;
};

export type LigneBilan = { cle: string; nom: string; detail: string | null; millimes: number };

const s = (n: number) => (n > 1 ? "s" : "");

/** Les lignes du mois, dans l'ordre où l'argent passe ; leur somme fait ce qu'il reste. */
export function lignesDuMois(b: BilanMois): LigneBilan[] {
  const l = b.livreurs;
  return [
    { cle: "ventes", nom: "Articles vendus", detail: `${b.commandes} commande${s(b.commandes)} livrée${s(b.commandes)}, remises et retours déduits`, millimes: b.ventes_millimes },
    ...(b.livraison_millimes ? [{ cle: "livraison", nom: "Livraisons payées par les clients", detail: null, millimes: b.livraison_millimes }] : []),
    ...(b.tva_millimes ? [{ cle: "tva", nom: "TVA comprise dans ces prix", detail: "elle n'est pas à vous : elle se déclare", millimes: -b.tva_millimes }] : []),
    ...(b.achats_millimes === null ? [] : [{ cle: "achats", nom: "Prix d'achat des articles vendus", detail: null, millimes: -b.achats_millimes }]),
    ...(l.garde_millimes || (l.colis && !l.sans_frais) ? [{
      cle: "livreurs", nom: "Ce que gardent les livreurs",
      detail: `${l.colis - l.sans_frais} colis${l.a_verser > l.sans_frais ? `, dont ${l.a_verser - l.sans_frais} pas encore reversé${s(l.a_verser - l.sans_frais)}, compté${s(l.a_verser - l.sans_frais)} au même prix` : ""}`,
      millimes: -l.garde_millimes,
    }] : []),
    ...(l.perdu_millimes ? [{ cle: "perdu", nom: "Manque, plus attendu", detail: "un versement incomplet que vous avez cessé d'attendre", millimes: -l.perdu_millimes }] : []),
  ];
}

/** Ce que le chiffre ne compte pas : dit, pour qu'on ne le croie pas complet. `ouvrables` : la direction peut ouvrir les
 *  prix d'achat à ce rôle (la comptabilité ; pas la lecture seule). */
export function reservesDuMois(b: BilanMois, montant: (m: number) => string, achats: { actif: boolean; lisible: boolean; ouvrables?: boolean }): string[] {
  const l = b.livreurs;
  const couvert = b.ventes_couvertes_millimes;
  const perdus = (b.colis_perdus ?? 0) + (b.annulees_perdues ?? 0);
  return [
    ...(l.manque_millimes ? [`Un livreur doit encore ${montant(l.manque_millimes)} sur ces colis : c'est compté comme s'il allait les rendre.`] : []),
    ...(l.sans_frais ? [`${l.sans_frais} colis dont on ne sait pas ce que le livreur garde : dites-le en enregistrant son versement, l'écran s'en souvient.`] : []),
    ...(b.refusees || b.annulees_parties ? [`Ce mois-là, ${[b.refusees ? colisRefuses(b.refusees, b.colis_perdus) : null, b.annulees_parties ? colisAnnules(b.annulees_parties, b.annulees_perdues) : null].filter(Boolean).join(" et ")} : si le livreur vous fait payer le retour, ce n'est pas déduit${perdus ? `, ni ce que valai${perdus > 1 ? "ent les colis perdus" : "t le colis perdu"}` : ""}.`] : []),
    ...(couvert !== null && b.ventes_millimes > 0 && couvert < b.ventes_millimes ? [`${montant(b.ventes_millimes - couvert)} de ventes sans prix d'achat connu : rien n'en est déduit.`] : []),
    ...(b.achats_millimes === null ? [achats.actif && !achats.lisible ? `Les prix d'achat sont réservés à la direction${achats.ouvrables ? ", qui peut vous les ouvrir dans Réglages" : ""} : ils ne sont pas déduits.` : "Les prix d'achat ne sont pas suivis : ils ne sont pas déduits."] : []),
    "Le loyer, les salaires, la publicité et l'emballage n'y sont pas.",
  ];
}

export const titreDuMois = (nom: string): string => `Le mois ${duMois(nom)}`;
