import { dateFr } from "@/lib/dates";
import { formateMontant } from "@/lib/prix";
import { deNom } from "./libelles";
import { enumere, jourEntier } from "./depart";
import { ribLisible, type Paiement } from "./payer";
import { joursDepuis } from "./skanfact";

/* ============================================================================
   RELANCER UN CLIENT EN RETARD (migration …_vendu_facture_encaisse_relance ;
   alpha, console N108 : 63 jours de retard, aucun bouton, aucune trace) — ce
   qui est échu, le message prêt à relire, et la relance notée. Rien ne part
   sans un geste.
   ========================================================================== */

export type Canal = "email" | "whatsapp" | "appel";
export type RelanceLue = { le: string; canal: Canal; par: string | null };
/** La facture d'un abonnement, telle que la fiche la lit : SkanFact, et ce que la console en a dit. */
export type FactureSuivie = {
  numero: string | null; datePiece: string; echeance: string | null; devise: string | null; netAPayer: string; reste: string;
  consigne?: Consigne | null; pdf?: string | null; echeance_dite?: string | null;
};
export type Consigne = { genre: "ne_pas_payer" | "repoussee"; mot?: string | null };

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });
const PAR: Record<Canal, string> = { email: "par e-mail", whatsapp: "par WhatsApp", appel: "au téléphone" };

/** « Relancée le 3 mars par WhatsApp (Skander) » ; aujourd'hui et hier en toutes lettres. */
export function relanceDite(r: RelanceLue, maintenant: number): string {
  const jours = joursDepuis(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date(r.le)), maintenant);
  const quand = jours === 0 ? "aujourd'hui" : jours === 1 ? "hier" : `le ${JOUR.format(new Date(r.le)).replace(/^1 /, "1er ")}`;
  return `Relancée ${quand} ${PAR[r.canal]}${r.par ? ` (${r.par})` : ""}`;
}

const enMillimes = (texte: string) => Math.round(Number(texte) * 1000);

export type AEchu = { factures: { numero: string; reste: number; echeance: string; jours: number }[]; total: number };

/** Ce qui est échu, en dinars : jamais ce qu'on a dit de ne pas payer, ni une échéance repoussée. null : rien à relancer. */
export function echues(factures: FactureSuivie[], maintenant: number): AEchu | null {
  const l = factures.flatMap((f) => {
    const jours = f.echeance ? joursDepuis(f.echeance, maintenant) : 0;
    if (!f.numero || !f.echeance || jours <= 0 || f.consigne?.genre === "ne_pas_payer" || (f.devise ?? "TND") !== "TND") return [];
    return [{ numero: f.numero, reste: enMillimes(f.reste), echeance: f.echeance, jours }];
  }).filter((f) => f.reste > 0).sort((a, b) => b.jours - a.jours);
  return l.length ? { factures: l, total: l.reduce((n, f) => n + f.reste, 0) } : null;
}

/** Le message, à relire avant qu'il parte : ce qui est dû, depuis quand, où payer. Poli : c'est peut-être un oubli. */
export function messageRelance({ nom, contact, echu, paiement }: { nom: string; contact: string | null; echu: AEchu; paiement: Paiement | null }): { sujet: string; texte: string } {
  const une = echu.factures.length === 1;
  const f = echu.factures[0];
  const lignes = une
    ? `La facture ${f.numero} ${deNom(nom)}, ${formateMontant(f.reste)} TND, était à payer pour le ${jourEntier(f.echeance)}.`
    : `${echu.factures.length} factures ${deNom(nom)} attendent leur paiement :\n${echu.factures.map((x) => `- ${x.numero} : ${formateMontant(x.reste)} TND, à payer pour le ${jourEntier(x.echeance)}`).join("\n")}\nEn tout : ${formateMontant(echu.total)} TND.`;
  const ou = paiement
    ? `Par virement : ${paiement.titulaire}${paiement.banque ? `, ${paiement.banque}` : ""}, RIB ${ribLisible(paiement.rib)}. Écrivez ${une ? `« ${f.numero} »` : `« ${enumere(echu.factures.map((x) => x.numero))} »`} dans le motif.`
    : "Répondez à ce message : nous vous dirons comment régler.";
  return {
    sujet: une ? `Votre facture SkanEcom ${f.numero} : ${formateMontant(f.reste)} TND` : `Vos factures SkanEcom : ${formateMontant(echu.total)} TND`,
    texte: `Bonjour${contact ? ` ${contact}` : ""},\n\n${lignes}\n\n${ou}\n\nSi c'est déjà payé, dites-le-nous : nous vérifions. Un souci avec cette facture\u00a0? Répondez ici, on regarde ensemble.\n\nSkanEcom`,
  };
}

/** Ce que le commerçant lit sur sa facture. */
export function consigneDite(c: Consigne | null | undefined, echeance: string | null): string | null {
  if (!c) return null;
  const mot = c.mot ? ` « ${c.mot} »` : "";
  return c.genre === "ne_pas_payer" ? `Ne la payez pas : SkanEcom s'en occupe.${mot}` : `SkanEcom a repoussé son échéance${echeance ? ` au ${jourEntier(echeance)}` : ""}.${mot}`;
}
