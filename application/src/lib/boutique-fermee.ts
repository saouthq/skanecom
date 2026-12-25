import { t } from "./i18n";

/* ============================================================================
   LA VITRINE FERMÉE, ET CE QU'UN CLIENT Y GARDE (alpha, clients N070, console
   N106) — suspendue, fermée ou en pause, elle ne vend plus rien, mais qui y a
   commandé garde son suivi, son compte, son SAV, sa facture et les conditions
   qu'il a acceptées. La façade (src/proxy.ts) ne laisse passer que ces
   adresses, et leur segment porte « ~ferme » : une page gardée du temps où la
   boutique était ouverte n'est jamais resservie.
   ========================================================================== */

export type EtatFermee = "suspendue" | "fermee" | "pause";
/** `fraude` : suspendue pour fraude, on n'envoie personne vers son numéro. */
export type Fermee = { etat: EtatFermee; fraude: boolean };

/** Ce qui suit le « ~ » du segment interne, à la place d'un jeton d'aperçu. */
export const SEGMENT_FERMEE = "ferme";

const PAGES = /^\/(suivi|compte|compte\/recu|facture\/[^/]+|conditions-de-vente|garantie-et-sav|mentions-legales|confidentialite)$/;
const GESTES = /^\/(suivi\/chercher|commande\/(annuler|dire|corriger|oublier)|compte\/(code-email|code-sms|prevenir|sav\/photos)|erreur)$/;

/** Cette adresse reste-t-elle au client quand la vitrine est fermée ? Lire, puis les gestes de ses commandes. Jamais acheter. */
export function adresseDuClient(chemin: string, methode: string): boolean {
  const propre = chemin.length > 1 ? chemin.replace(/\/+$/, "") : chemin;
  return methode === "GET" || methode === "HEAD" ? PAGES.test(propre) : methode === "POST" && GESTES.test(propre);
}

/** Où en est une commande quand la vitrine est fermée : « la boutique vous appelle » promettait pour elle. null : la phrase
 *  habituelle reste vraie (livrée, annulée… ; en pause, la boutique travaille). */
export function etatVitrineFermee(c: { statut: string; mode_livraison: string; payee_en_ligne?: boolean }, etat: EtatFermee | null | undefined): string | null {
  if (etat !== "suspendue" && etat !== "fermee") return null;
  const x = t.fermee.commande;
  const cle = c.statut === "a_arbitrer" ? "recue" : c.statut === "expediee" && c.mode_livraison === "retrait" ? "prete" : c.statut;
  const phrase = x[cle]?.[etat];
  if (!phrase) return null;
  return c.payee_en_ligne && (cle === "recue" || cle === "confirmee") ? `${phrase} ${t.fermee.dejaPayee}` : phrase;
}
