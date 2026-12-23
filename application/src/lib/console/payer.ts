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

/** SkanFact l'ajoute à chaque facture émise, d'après la loi : le prix convenu ne le compte pas. */
export const TIMBRE_DIT = "Le timbre fiscal de l'État (1,000 TND par facture) s'ajoute à ce montant.";
