import { quand } from "./libelles";

/* ============================================================================
   L'ÉCHÉANCE D'UNE COMMANDE JAMAIS CONFIRMÉE — ce que la fiche de la commande
   dit au backoffice quand la boutique annule d'office ses commandes non
   confirmées (réglage commande.expiration_heures). La base calcule l'échéance
   avec la règle même de la tâche de l'heure (public.gestion_echeance_commande,
   migration …_echeance_commande) ; ici, seulement la phrase.
   ========================================================================== */

export type Echeance = { echeance: string; heures: number };

const CLE = new Intl.DateTimeFormat("fr-CA", { timeZone: "Africa/Tunis" });
const HEURE = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

/** « aujourd'hui à 18:00 », « demain à 09:30 », « le 12 déc. à 14:00 » (heure de Tunis). */
export function quandAVenir(iso: string, maintenant = new Date()): string {
  const d = new Date(iso);
  if (CLE.format(d) === CLE.format(new Date(maintenant.getTime() + 86_400_000))) return `demain à ${HEURE.format(d)}`;
  const q = quand(iso, maintenant);
  return q.startsWith("aujourd'hui") ? q : `le ${q}`;
}

/** La phrase de la fiche, ou null quand la commande n'est pas concernée. */
export function phraseEcheance(e: Echeance | null | undefined, maintenant = new Date()): string | null {
  if (!e?.echeance || !(e.heures > 0)) return null;
  const delai = `${e.heures} heure${e.heures > 1 ? "s" : ""}`;
  if (new Date(e.echeance).getTime() <= maintenant.getTime()) {
    return `Non confirmée depuis plus de ${delai} : elle sera annulée d'office dans l'heure, et ses pièces reviendront en stock.`;
  }
  return `Sans confirmation, elle sera annulée d'office ${quandAVenir(e.echeance, maintenant)} (au bout de ${delai}, réglage de la boutique) : ses pièces reviendront en stock et le client sera prévenu.`;
}
