import { dateFr } from "@/lib/dates";
/* ============================================================================
   COMMENT UN CLIENT PROFESSIONNEL RÈGLE (réglage paiement.echeance, migration
   …_paiement_a_echeance) : un moyen (espèces, chèque, virement, traite) et une
   échéance (comptant, 30 ou 60 jours après la livraison, une date). Les mêmes
   mots au backoffice, sur le devis et dans la vitrine.

   « Espèces, comptant » est le paiement à la livraison : ni échéance, ni suivi.
   ========================================================================== */

export type Moyen = "especes" | "cheque" | "virement" | "traite";
export type Reglement = { moyen: Moyen; delai?: number | null; date?: string | null };
/** De l'argent reçu : la carte aussi, qu'on ne convient pas d'avance. */
export type MoyenRecu = Moyen | "carte";
/** Ce qu'une commande à échéance dit d'elle (private.reglement_convenu). */
export type ReglementConvenu = { moyen: MoyenRecu; delai: number | null; echeance_le: string | null; regle_millimes?: number;
  /** Ce qu'il doit encore : ce qui lui a été déduit ou rendu en moins (private.doit_encore). */
  reste_millimes?: number;
  /** « Il a déjà payé » (…_il_a_deja_paye) : elle se payait à la remise, et il est passé avant. Quand, comment (un seul
   *  moyen), sa référence ; et ce que la boutique lui doit, si la commande est annulée ou vaut moins. */
  avance?: boolean; a_rendre_millimes?: number; regle_le?: string; regle_par?: MoyenRecu | null; reference?: string | null };

/** Une échéance qui n'est plus celle que le client connaissait (private.echeance_changee) : le jour de la livraison
 *  corrigé, ou le règlement convenu changé après coup. */
export type EcheanceChangee = { avant: string; apres: string; raison: "livraison" | "reglement"; le: string; livree_le: string };

export const MOYENS: { cle: Moyen; libelle: string; par: string }[] = [
  { cle: "especes", libelle: "Espèces", par: "en espèces" },
  { cle: "cheque", libelle: "Chèque", par: "par chèque" },
  { cle: "virement", libelle: "Virement", par: "par virement" },
  // Payer plus tard, signé tout de suite : depuis février 2025, un chèque daté d'avance est interdit (…_caisse_du_magasin).
  { cle: "traite", libelle: "Traite", par: "par traite" },
];
/** Payé au magasin, au comptoir ou en retirant : comment (commandes.paye_par ; rien de dit, en espèces). */
export const PAYE_PAR: { cle: string; libelle: string; par: string }[] = [
  { cle: "especes", libelle: "En espèces", par: "en espèces" },
  { cle: "carte", libelle: "Par carte", par: "par carte" },
  { cle: "cheque", libelle: "Par chèque", par: "par chèque" },
  { cle: "virement", libelle: "Par virement", par: "par virement" },
];
/** « par carte (ticket 0412) » · « en espèces ». */
export const ditPayePar = (par: string | null | undefined, reference?: string | null) =>
  `${PAYE_PAR.find((x) => x.cle === (par ?? "especes"))?.par ?? "en espèces"}${reference ? ` (${reference})` : ""}`;
export const libelleMoyen = (m: string | null | undefined) => (m === "carte" ? "Carte" : MOYENS.find((x) => x.cle === m)?.libelle ?? "—");
export const parMoyen = (m: string | null | undefined) => (m === "carte" ? "par carte" : MOYENS.find((x) => x.cle === m)?.par ?? "");

/** Le choix d'une échéance dans un écran ; « date » : on la donne. */
export const ECHEANCES: { cle: string; libelle: string }[] = [
  { cle: "0", libelle: "Comptant, à la livraison" },
  { cle: "30", libelle: "30 jours après la livraison" },
  { cle: "60", libelle: "60 jours après la livraison" },
  { cle: "date", libelle: "À une date…" },
];

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** « 2027-01-22 » → « 22 janvier 2027 », sans fuseau. */
export const jourLong = (iso: string) => JOUR.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));

/** Le paiement à la livraison, dit exprès. */
export const aLaLivraison = (r: Reglement | null | undefined) => Boolean(r && r.moyen === "especes" && !r.date && !r.delai);

/** Comment une commande réglée l'a été : « par chèque » ; payée d'avance, son jour aussi : « par virement, le 1er mars 2027 ». */
export const commentReglee = (r: ReglementConvenu, reference = false): string =>
  !r.avance ? parMoyen(r.moyen)
    : `${[parMoyen(r.regle_par), r.regle_le ? `le ${jourLong(r.regle_le)}` : ""].filter(Boolean).join(", ")}${reference && r.reference ? ` (${r.reference})` : ""}`;

/** « par chèque, à 30 jours » · « par virement, le 22 janvier 2027 » · « en espèces, à la livraison ». */
export function direReglement(r: Reglement | ReglementConvenu): string {
  // Payée d'avance, puis devenue plus chère : le livreur ne demande rien, le reste se paie à la boutique.
  if ("avance" in r && r.avance) return "à la boutique";
  const date = "echeance_le" in r ? (r.delai === null ? r.echeance_le : null) : (r as Reglement).date;
  if (date) return `${parMoyen(r.moyen)}, le ${jourLong(date)}`;
  if (!r.delai) return r.moyen === "especes" ? "en espèces, à la livraison" : `${parMoyen(r.moyen)}, comptant à la livraison`;
  return `${parMoyen(r.moyen)}, ${r.delai} jours après la livraison`;
}

/** La même chose, dite à son client avec un seul mot pour la date : « avant le ». La page de fin et l'e-mail disaient « le
 *  31 décembre » quand le suivi, le compte et le rappel disaient « avant le 31 décembre ». */
export const direAuClient = (r: ReglementConvenu): string =>
  r.echeance_le && !r.avance ? `${parMoyen(r.moyen)}, avant le ${jourLong(r.echeance_le)}` : direReglement(r);

/** Où en est le règlement d'une commande, dit à son client : ce qu'il doit, comment et pour quand ; « réglée » quand tout est là. */
export function ouEnEstLeReglement(r: ReglementConvenu, totalMillimes: number, prix: (millimes: number) => string): { regle: boolean; texte: string } {
  const recu = r.regle_millimes ?? 0;
  if (recu > 0 && recu >= totalMillimes) return { regle: true, texte: `réglée ${commentReglee(r)}` };
  return { regle: false, texte: `${recu > 0 ? `reste ${prix(totalMillimes - recu)} ` : ""}à régler ${direAuClient(r)}` };
}

/** Ce qu'il doit encore sur sa commande. */
export const resteDe = (r: ReglementConvenu, totalMillimes: number): number => r.reste_millimes ?? Math.max(totalMillimes - (r.regle_millimes ?? 0), 0);

/** La même chose, sur sa commande : une pièce rapportée ou un écart déjà déduits. Il lisait « reste 87 à régler » pour 30. */
export function ouEnEstSaCommande(r: ReglementConvenu, totalMillimes: number, prix: (millimes: number) => string): string {
  const recu = r.regle_millimes ?? 0;
  const reste = resteDe(r, totalMillimes);
  if (reste <= 0) return recu <= 0 ? "rien à régler"
    : recu >= totalMillimes ? `réglée ${commentReglee(r)}` : `${prix(recu)} réglés ${commentReglee(r)}, le reste déduit`;
  const { texte } = ouEnEstLeReglement({ ...r, regle_millimes: 0 }, reste, prix);
  return reste < totalMillimes ? `reste ${prix(reste)} ${texte}` : texte;
}

/** Livrée, et pas encore réglée : « 236,000 TND à régler par chèque, avant le 24 janvier 2027. » La date n'existe qu'une fois la
 *  commande livrée : son e-mail et sa page de fin la lui disent ce jour-là, comme son compte. null : plus rien, ou pas de date. */
export function resteEtDate(r: ReglementConvenu | null | undefined, totalMillimes: number, prix: (millimes: number) => string): string | null {
  const reste = r?.echeance_le ? resteDe(r, totalMillimes) : 0;
  return reste > 0 ? `${prix(reste)} à régler ${parMoyen(r!.moyen)}, avant le ${jourLong(r!.echeance_le!)}.` : null;
}

/** Les champs reglement_moyen, reglement_delai et reglement_date d'un formulaire ; null : l'écran n'en parle pas. */
export function lisReglement(f: { get(cle: string): unknown }): Reglement | null {
  const t = (cle: string) => String(f.get(cle) ?? "").trim();
  const moyen = t("reglement_moyen");
  if (!moyen) return null;
  const delai = t("reglement_delai");
  // « À une date » sans date : la base le refuse avec ses mots (une date vide n'est pas « comptant »).
  return delai === "date" ? { moyen: moyen as Moyen, date: t("reglement_date") || "aucune" } : { moyen: moyen as Moyen, delai: Number(delai) || 0 };
}

/** Ce qu'une liste déroulante montre d'un règlement : le moyen, le délai (ou « date ») et la date. */
export function choixDe(r: Reglement | null | undefined): { moyen: Moyen; delai: string; date: string } {
  return { moyen: r?.moyen ?? "especes", delai: r?.date ? "date" : String(r?.delai ?? 0), date: r?.date ?? "" };
}
