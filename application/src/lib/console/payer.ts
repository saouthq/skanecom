import { formateMontant } from "@/lib/prix";
import { phraseOffre, ttcAbonnement, type Offre } from "./formules";
import { jourEntier } from "./depart";

/* ============================================================================
   PAYER SA FACTURE SKANECOM (migration …_payer_skanecom) — le compte que la
   console règle (Revenus → Factures) : montré au commerçant avec ses factures
   à payer, et dans l'e-mail qui part à chaque facture émise (payer-serveur.ts).
   ========================================================================== */

export type Paiement = { titulaire: string; banque: string | null; rib: string };

/** « 10 006 0351835984788 31 » : banque, agence, compte, clé, comme sur le relevé. */
export const ribLisible = (rib: string) => rib.replace(/^(\d{2})(\d{3})(\d{13})(\d{2})$/, "$1 $2 $3 $4");

/** Le compte, ligne à ligne, dans l'e-mail ; le motif : le numéro de la facture, pour la reconnaître sur le relevé. */
export const lignesPaiement = (p: Paiement, numero?: string | null) => [
  `Titulaire : ${p.titulaire}`,
  ...(p.banque ? [`Banque : ${p.banque}`] : []),
  `RIB : ${ribLisible(p.rib)}`,
  ...(numero ? [`Motif du virement : ${numero}`] : []),
];

/** Le timbre fiscal de l'État : SkanFact l'ajoute à chaque facture émise, d'après la loi. Un prix convenu, même « tout
 *  compris », ne le compte pas : la somme à virer se dit donc avec lui, partout où un commerçant la lit (alpha,
 *  console N090, nadia N096 : « 49 tout compris », et une facture de 50). */
export const TIMBRE = 1000;

/** Ce qu'une facture demande de virer, à partir de son total TTC ; rien à facturer : rien à virer. */
export const aVirer = (ttc: number): number => (ttc > 0 ? ttc + TIMBRE : 0);

type Prix = Pick<Offre, "prix" | "ttc"> & Partial<Pick<Offre, "periode">>;
const ttcDe = (o: Prix | null | undefined) => (o?.prix ? o.ttc ?? ttcAbonnement(o.prix) : null);
const auMois = (o: Prix) => !o.periode || o.periode === "mois";

/** Sur l'écran Abonnement et à côté de la case des conditions. Facturé au trimestre ou à l'année, la facture n'est pas
 *  le prix du mois : on dit le timbre sans refaire la somme. null : rien à payer. */
export function timbreDit(o: Prix | null | undefined): string | null {
  const ttc = ttcDe(o);
  if (!o || ttc === null) return null;
  return auMois(o) ? `Avec le timbre fiscal de l'État (${formateMontant(TIMBRE)} TND), chaque facture demande ${formateMontant(aVirer(ttc))} TND.`
    : `Le timbre fiscal de l'État (${formateMontant(TIMBRE)} TND) s'ajoute à chaque facture.`;
}

/** « 59,310 TND à payer, TVA et timbre fiscal compris » : le total d'un mois, à côté d'un prix hors taxe. */
export const toutCompris = (ht: number, ttc: number | null = null): string | null =>
  (ht > 0 ? `${formateMontant(aVirer(ttc ?? ttcAbonnement(ht)))}\u00a0TND à payer, TVA et timbre fiscal compris` : null);

/** L'invitation : la formule et son prix, puis ce qu'il faudra virer. (l'accord accepté, lui, garde sa phrase d'alors) */
export function phraseAVirer(o: (Prix & Pick<Offre, "formule" | "ttc_fixe">) | null | undefined): string | null {
  const phrase = phraseOffre(o);
  const ttc = ttcDe(o);
  if (!phrase || !o || ttc === null) return phrase;
  return auMois(o) ? `${phrase}, soit ${formateMontant(aVirer(ttc))} TND à virer avec le timbre fiscal` : `${phrase}, plus ${formateMontant(TIMBRE)} TND de timbre fiscal par facture`;
}

/** Quand part la prochaine facture, pour le commerçant. Une date passée ne se tait pas : « aucune facture programmée »
 *  mentait à celui dont la première était convenue pour le mois d'avant (alpha, console N112). `jour` : aujourd'hui, à Tunis. */
export function prochaineFactureDite(o: Pick<Offre, "prochaine_le" | "convenue" | "premiere_passee"> | null | undefined, jour: string): string {
  if (o?.premiere_passee) return `Votre première facture était prévue le ${jourEntier(o.premiere_passee)} : elle n'est pas encore partie. Vous n'avez rien à payer d'ici là ; SkanEcom vous écrit dès qu'elle part.`;
  if (!o?.prochaine_le) return "Aucune facture programmée pour l'instant : SkanEcom vous dira la date avant.";
  if (o.prochaine_le.slice(0, 10) < jour) return `Votre facture du ${jourEntier(o.prochaine_le)} n'est pas encore partie : SkanEcom vous écrit dès qu'elle l'est.`;
  // Convenue pour aujourd'hui : elle part dans la journée, et on ne demande pas (alpha, console N112).
  if (o.convenue && o.prochaine_le.slice(0, 10) === jour) return "Votre première facture est prévue pour aujourd'hui : SkanEcom vous écrit dès qu'elle part.";
  return `${o.convenue ? "Première" : "Prochaine"} facture le ${jourEntier(o.prochaine_le)}.`;
}
