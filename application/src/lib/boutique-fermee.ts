import { t } from "./i18n";
import { jourAnnonce } from "./livraison";
import { jourTunis } from "./jours";
import { formatePrix } from "./prix";
import { typographie } from "./typographie";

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
const GESTES = /^\/(suivi\/chercher|commande\/(annuler|dire|corriger|oublier|retrouver)|compte\/(code-email|code-sms|prevenir|sav\/photos)|erreur)$/;

/** La page de fin d'une commande passée juste avant. En pause, la boutique travaille : la vraie. Suspendue ou fermée, elle promettrait
 *  pour elle (« la boutique vous appelle ») : app/_fermee dit que la commande est enregistrée, et où la suivre. */
export const PAGE_DE_FIN = "/commande/merci";

/** Cette adresse reste-t-elle au client quand la vitrine est fermée ? Lire, puis les gestes de ses commandes. Jamais acheter. */
export function adresseDuClient(chemin: string, methode: string, pause = false): boolean {
  const propre = chemin.length > 1 ? chemin.replace(/\/+$/, "") : chemin;
  return methode === "GET" || methode === "HEAD" ? PAGES.test(propre) || (pause && propre === PAGE_DE_FIN) : methode === "POST" && GESTES.test(propre);
}

/** Un geste envoyé par le code d'une page (fetch, en JSON), et pas par un formulaire : il attend une réponse qu'il sait lire,
 *  jamais la page qui remplace la vitrine (alpha, console N126 : « Réessayez dans un instant »). */
export const gesteDePage = (methode: string, type: string | null): boolean => methode === "POST" && (type ?? "").toLowerCase().startsWith("application/json");

/** Ce que lit la page restée ouverte. `commande` : elle passait commande, on lui dit que rien n'est parti et que son panier est
 *  gardé. Une boutique que la base ne connaît pas (ou plus de réponse) : la même phrase, sans nom ni numéro.
 *  `skanecom` : suspendue pour fraude, c'est SkanEcom qu'elle joint ; on ne lui promet pas que la boutique rouvrira. */
export function phraseFermee(etat: EtatFermee, nom: string | null, commande: boolean, skanecom: "joignable" | "muet" | null = null): string {
  const x = t.fermee;
  const qui = nom?.trim() || x.laBoutique;
  return typographie(commande ? `${x.plusDeCommande[etat](qui)} ${etat === "fermee" || skanecom ? x.rienCommande : x.panierGarde}${skanecom === "joignable" ? ` ${x.skanecomRepond}` : ""}` : `${x.titre[etat](qui)}. ${x.gesteImpossible}`);
}

/** « Chez Nadia ferme le 15 mars au soir. » : les sept derniers jours, sur la vitrine et avant de commander (alpha, console N128).
 *  `le` : son dernier jour servi (public.boutique_publique), absent quand elle ne ferme pas, ou ne le dit pas. */
export function fermeBientot(nom: string, le: string | null | undefined, maintenant = new Date()): string | null {
  if (!le || le < jourTunis(maintenant)) return null;
  const x = t.fermee.bientot;
  return typographie(x.titre(nom, le === jourTunis(maintenant) ? x.ceSoir : x.auSoir(jourAnnonce(le, maintenant))));
}

/** La même, avant de confirmer sa commande : à qui parler, et jusqu'à quand. */
export function fermetureAvantDeCommander(nom: string, le: string | null | undefined, telephone: string | null, maintenant = new Date()): string | null {
  const dit = fermeBientot(nom, le, maintenant);
  return dit && typographie(`${dit} ${t.fermee.bientot.commander(telephone)}`);
}

/** Où en est une commande quand la vitrine est fermée : « la boutique vous appelle » promettait pour elle. null : la phrase
 *  habituelle reste vraie (livrée, annulée… ; en pause, la boutique travaille). */
export function etatVitrineFermee(
  c: { statut: string; mode_livraison: string; payee_en_ligne?: boolean; reglement?: { regle_millimes?: number } | null; /** Le livreur appelle la personne qui reçoit. */ autre_appele?: boolean },
  etat: EtatFermee | null | undefined,
): string | null {
  if (etat !== "suspendue" && etat !== "fermee") return null;
  const x = t.fermee.commande;
  const cle = c.statut === "a_arbitrer" ? "recue" : c.statut !== "expediee" ? c.statut : c.mode_livraison === "retrait" ? "prete" : c.autre_appele ? "expedieeAutre" : "expediee";
  const phrase = x[cle]?.[etat];
  if (!phrase) return null;
  // Pas partie, et il a déjà versé quelque chose, en ligne ou d'avance : cet argent se rend.
  const regle = c.reglement?.regle_millimes ?? 0;
  const argent = cle !== "recue" && cle !== "confirmee" ? null : c.payee_en_ligne ? t.fermee.dejaPayee : regle > 0 ? t.fermee.dejaRegle(formatePrix(regle)) : null;
  return argent ? `${phrase} ${argent}` : phrase;
}
