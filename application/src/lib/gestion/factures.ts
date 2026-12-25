import { deNom } from "@/lib/de-nom";
import { formatePrix } from "@/lib/prix";
import { netAPayer, timbreEnPlus, type DocumentFacture, type FactureLue } from "@/lib/factures";
import { enNombre } from "@/lib/gestion/mots";
import { duMois, nomDuMois } from "@/lib/gestion/tva-mois";
import { direReglement, jourLong, resteDe, type ReglementConvenu } from "@/lib/reglement";
import { typographie } from "@/lib/typographie";

/* ============================================================================
   LES FACTURES AU BACKOFFICE (migration …_facture_simple) — ce que la base rend
   à la carte d'une commande (gestion_facture_commande), à la page d'un document
   (gestion_facture) et au registre (gestion_factures) ; le message WhatsApp qui
   porte son lien au client.
   ========================================================================== */

/** Ce qui empêche de la faire ici. `skanfact_en_route` : elle partait vers SkanFact quand la boutique l'a débranché ;
 *  quelqu'un regarde si elle y est, puis elle se fait ici. */
export type FactureEmpechee = "skanfact_faite" | "skanfact" | "skanfact_en_route" | "statut" | "echange" | "rien" | "rembourse" | "vendeur" | "tva";
export type RaisonAvoir = "annulee" | "refusee" | "rendu";

export type FactureDeCommande = {
  en_cours: string | null;
  empechee: FactureEmpechee | null;
  /** Tout l'argent de la commande est rendu : il n'y a plus rien à facturer, ici ou chez SkanFact. */
  tout_rendu: boolean;
  /** L'identité qui manque, par clé de réglage. */
  manque: string[];
  sans_tva: boolean;
  /** La boutique a répondu à « Facturez-vous la TVA ? » (private.tva_dite). */
  tva_dite: boolean;
  /** Des articles de la boutique portent un taux : une commande sans aucun taux est peut-être un oubli. */
  tva_ailleurs: boolean;
  timbre_millimes: number;
  client: { societe: boolean; nom: string | null; matricule_fiscal: string | null; adresse: string | null; telephone: string | null };
  /** Connu comme société (compte pro, fiche, dernière facture), et la commande ne le dit pas ; matricule null : il manque ou n'est pas complet. */
  societe_connue: { raison_sociale: string; matricule_fiscal: string | null; adresse: { ligne1: string; ville: string; code_postal: string | null } | null } | null;
  /** Au nom d'une société, sans adresse de facturation : son siège (compte pro ouvert), ou « on ne le connaît pas ». */
  siege?: string | null;
  siege_inconnu?: boolean;
  documents: FactureLue[];
  /** Annulée ou refusée depuis : toute la facture, sans remboursement à désigner. `mode` : comment l'argent est rendu. */
  a_faire: { remboursement_id: string | null; montant_millimes: number; /** La part déduite de ce qu'il devait. */ deduit_millimes?: number | null; le: string; raison: RaisonAvoir; mode: string | null }[];
};

const MANQUE: Record<string, string> = { "legal.raison_sociale": "votre raison sociale", "legal.adresse": "votre adresse", "legal.matricule_fiscal": "votre matricule fiscal" };

/** Ce qui manque à la boutique pour facturer, et le mot du lien qui y mène : un seul manque se dit au singulier (alpha, Nadia N102). */
export function ceQuiManque(manque: string[]): { phrase: string; lien: string } {
  const mots = manque.map((m) => MANQUE[m] ?? m);
  const liste = mots.length < 2 ? mots.join("") : `${mots.slice(0, -1).join(", ")} et ${mots[mots.length - 1]}`;
  const le = mots.length > 1 ? "les" : manque[0] === "legal.matricule_fiscal" ? "le" : "la";
  return { phrase: `Il manque ${liste} : la loi demande de ${le} lire sur la facture.`, lien: mots.length > 1 ? "Les écrire" : "L'écrire" };
}

export type DocumentGere = DocumentFacture & Pick<FactureLue, "envoyee_le" | "envoyee_a"> & { email: string | null; telephone: string | null; vitrine_ouverte: boolean; hote: string | null;
  /** Où en est son règlement aujourd'hui (à échéance) ; la feuille garde ce qui était vrai le jour de la facture. */
  reglement?: ReglementConvenu | null };

export type LigneRegistre = FactureLue & { commande: string; matricule_fiscal: string | null };

/** Une marche entre le total des factures du mois et la TVA du mois (…_factures_et_tva_du_mois). `mois` : celui où le
 *  document compte, ou celui où il a été fait. */
export type EcartTva = {
  genre: "autre_mois" | "pas_livrees" | "annulees" | "faites_ailleurs" | "sans_facture" | "skanfact" | "avoirs_a_faire" | "echanges_en_cours" | "autres" | "sans_taux";
  mois: string | null; ttc: number; tva: number; commandes: number;
  documents: { numero: string | null; commande: string }[];
};
/** La TVA du mois, et ce qui y mène depuis les factures : leur total et les lignes font la TVA, au millime. */
export type Rapprochement = { ttc: number; tva: number; lignes: EcartTva[] };

export type RegistreFactures = {
  nombre: number; factures: number; avoirs: number; ht_millimes: number; total_millimes: number; timbre_millimes: number;
  /** Dont ceux des factures d'avant …136200, demandés au client en plus du total. */
  timbre_en_plus_millimes?: number;
  documents: LigneRegistre[];
  /** Pour un mois entier seulement ; null aussi quand la boutique ne compte pas de TVA. */
  rapprochement: Rapprochement | null;
  /** « 2026-12 », la plus récente d'abord. */
  mois: string[];
  a_faire: { commande: string; facture: string; client: string; montant_millimes: number; le: string; raison: RaisonAvoir }[];
};

/** La facture part sans TVA : ce qu'on en dit avant de la faire (alpha, console N100). `attention` : à regarder d'abord,
 *  une facture faite ne se corrige plus. « Votre boutique n'en facture pas » ne se dit que si c'est vrai de tous ses articles. */
export function sansTvaDit(s: Pick<FactureDeCommande, "sans_tva" | "tva_dite" | "tva_ailleurs">): { attention: boolean; phrase: string; geste: string } | null {
  if (!s.sans_tva) return null;
  if (!s.tva_dite) return { attention: true, phrase: "Facturez-vous la TVA ? Répondez avant de faire cette facture : pour l'instant, elle part sans TVA.", geste: "Répondre" };
  if (s.tva_ailleurs) return { attention: true, phrase: "Cette facture part sans TVA : ses articles n'ont pas de taux, alors que d'autres articles de votre boutique en ont un.", geste: "Vérifier" };
  return { attention: false, phrase: "Sans TVA : votre boutique n'en facture pas.", geste: "Changer" };
}

/** Les timbres du mois, et à qui ils sont écrits. Une facture d'avant le demandait au client en plus du total : elle le demande
 *  toujours, mais rien ne dit qu'il l'a payé, le livreur encaisse le total de la commande (alpha, dernier tour). */
export function ditTimbres(f: Pick<RegistreFactures, "timbre_millimes" | "timbre_en_plus_millimes">): string | null {
  const enPlus = f.timbre_en_plus_millimes ?? 0, aCharge = f.timbre_millimes - enPlus;
  if (!f.timbre_millimes) return null;
  if (!enPlus) return `Timbres fiscaux, à votre charge : ${formatePrix(aCharge)}.`;
  if (!aCharge) return `Timbres demandés en plus à vos clients : ${formatePrix(enPlus)}.`;
  return `Timbres fiscaux : ${formatePrix(aCharge)} à votre charge, ${formatePrix(enPlus)} demandés en plus à vos clients.`;
}
/** Le timbre d'une ligne du journal, à côté d'un total qui ne le compte pas. */
export const ditTimbre = (d: Pick<FactureLue, "timbre_millimes" | "regles">): string | null =>
  !d.timbre_millimes ? null : timbreEnPlus(d) ? `+ ${formatePrix(d.timbre_millimes)} de timbre` : `timbre ${formatePrix(d.timbre_millimes)}`;

/** Le timbre compris dans le total d'une ancienne facture : la carte de la commande montrait 339,000 à côté de « À encaisser
 *  338,000 », sans dire d'où venait le dinar (alpha, Nadia N112). */
export const timbreCompris = (d: Pick<FactureLue, "genre" | "total_millimes" | "timbre_millimes" | "regles">): string | null =>
  d.genre === "avoir" || !timbreEnPlus(d) ? null : `dont ${formatePrix(timbreEnPlus(d))} de timbre`;

/** Le message WhatsApp : ce que c'est, combien, et le lien. */
export function messageFacture(d: DocumentFacture & Pick<DocumentGere, "reglement">, boutique: string, lien: string): string {
  const quoi = d.genre === "avoir" ? "votre avoir" : "votre facture";
  // À échéance : pour quand, ou que c'est réglé. Un total tout seul a l'air réclamé (alpha, Mourad N089).
  const r = d.genre === "avoir" || d.annulee_par ? null : d.reglement;
  const reste = r ? resteDe(r, d.total_millimes) : 0;
  const du = !r ? "" : reste <= 0 ? `, déjà ${r.avance ? "payée" : "réglée"}`
    : `, ${reste < d.total_millimes ? `reste ${formatePrix(reste)} ` : ""}à régler ${r.echeance_le ? `pour le ${jourLong(r.echeance_le)}` : direReglement(r)}`;
  return `Bonjour, voici ${quoi} ${d.numero} ${deNom(boutique)}, pour la commande ${d.commande} (${formatePrix(netAPayer(d))}${du}) :\n${lien}\nVous pouvez l'imprimer ou l'enregistrer en PDF.`;
}

/** Sous l'adresse d'une facture au nom d'une société : d'où vient celle qui est écrite. Son siège n'est pas connu : on le
 *  dit, avant l'émission ; à un retrait au magasin, il n'y a pas d'adresse de livraison à proposer. */
export function aideDuSiege(adresse: string | null, connu: boolean): string {
  return typographie(connu ? "Son siège, noté dans son compte professionnel."
    : adresse ? "C'est l'adresse de livraison. Si le siège de la société est ailleurs, écrivez-le ici."
    : "Le siège de cette société n'est pas noté : écrivez-le ici.");
}

/** Une marche du rapprochement, en mots : ce que c'est, et ce qui aide à la vérifier. `mois` : celui de l'écran. */
export function ditEcartTva(e: EcartTva, mois: string): { quoi: string; detail: string | null } {
  const celui = e.mois ? duMois(nomDuMois(e.mois)) : "";
  const commandes = `${enNombre(e.commandes)} commande${e.commandes > 1 ? "s" : ""}`;
  switch (e.genre) {
    case "autre_mois": return e.mois! < mois
      ? { quoi: `Déjà dans la TVA ${celui}`, detail: "Livré ou rendu ce mois-là, facturé ce mois-ci : ne le déclarez pas deux fois." }
      : { quoi: `Dans la TVA ${celui}`, detail: "Facturé ce mois-ci, livré ou rendu après." };
    case "pas_livrees": return { quoi: "Pas encore livré", detail: "Facturé avant la livraison : compté ici le mois où c'est livré. Demandez à votre comptable quand le déclarer." };
    case "annulees": return { quoi: "Commandes annulées ou refusées", detail: "Jamais dans la TVA : leur facture se retire par un avoir." };
    case "faites_ailleurs": return { quoi: `Livré ou rendu ce mois-ci, facturé en ${nomDuMois(e.mois!)}`, detail: null };
    case "sans_facture": return { quoi: "Vendu sans facture", detail: `${commandes}, ce qui a été rendu est déduit.` };
    case "skanfact": return { quoi: "Facturé avec SkanFact", detail: `${commandes}.` };
    case "avoirs_a_faire": return { quoi: "Rendu au client, sans avoir encore", detail: `${commandes} : les avoirs sont à faire.` };
    case "echanges_en_cours": return { quoi: "Rendu pour un échange en cours", detail: `${commandes} : l'avoir se fera quand la nouvelle pièce sera remise.` };
    case "sans_taux": return { quoi: "Articles sans taux de TVA", detail: `${commandes}, hors de la TVA du mois.` };
    case "autres": return { quoi: "Autre écart", detail: "Un taux corrigé depuis la facture, un échange, ou une facture refaite après un retour." };
  }
}
