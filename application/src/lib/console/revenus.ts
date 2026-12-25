import { attendOuverture } from "@/lib/maintenance";
import { nomMois } from "./consommation";
import type { DitePayee } from "./relance";
import { jourLisible } from "./skanfact";

/* ============================================================================
   LES REVENUS DE SKANECOM — ce que rend public.console_revenus, et les
   totaux que la page en tire. Une boutique « ouverte pour l'équipe
   seulement » est active en base, mais ses visiteurs voient « Ouverture
   prochaine » (alpha, 23/12 : 447 TND annoncés au lieu de 248).

   Trois nombres, jamais mêlés (alpha, console N107 : « 6 boutiques payantes
   sur 6 », une seule avait un contrat, aucune n'avait payé) :
   · vendu : un contrat d'abonnement qui court, au prix de la boutique ;
   · facturé ce mois : les factures que SkanFact a datées de ce mois ;
   · encaissé ce mois : les règlements datés de ce mois.
   ========================================================================== */

/** Quand un client en retard passe dans « À surveiller » : dit à côté du compte des retards (alpha, console N095 :
 *  « 1 client en retard » ici, et rien là-bas, sans un mot pour dire pourquoi). */
export const retardDit = (jours: number): string =>
  `dans « À surveiller » ${jours ? `après ${jours} jour${jours > 1 ? "s" : ""} de retard` : "dès le premier jour de retard"}`;

export type FormuleRevenus = { code: string; nom: string; prix: number | null; actives: number; en_preparation: number; suspendues: number };
export type BoutiqueRevenus = {
  slug: string; nom: string; statut: string; formule: string | null; formule_nom: string | null;
  /** Son prix : le sien s'il en a un (prix_propre), sinon celui de sa formule. */
  prix: number | null; prix_propre?: boolean; personnalisee?: boolean;
  /** Ouverte pour son équipe seulement (posé par bilanRevenus). */
  pour_equipe?: boolean;
  /** Elle ferme ce soir-là (…_fermer_a_une_date). */
  ferme_le?: string | null;
  /** La première facture convenue avec elle, tant qu'elle n'a pas de contrat. */
  premiere_le?: string | null;
  /** Pourquoi elle ne compte pas dans le vendu ; null : elle compte (posé par bilanRevenus). */
  pas_vendue?: string | null;
  /** L'échu et les jours de retard sont ceux d'aujourd'hui, comptés par la base (private.situation_du_jour). */
  skanfact: { raison_sociale: string; contrat: boolean; suspendu?: boolean; lue_le: string | null; reste: string | null; echu: string | null; retard: number | null } | null;
};
export type DonneesRevenus = {
  formules: FormuleRevenus[];
  boutiques: BoutiqueRevenus[];
  skanfact: { reliees: number; lues: number; reste: string; echu: string; en_retard: number; lue_le: string | null };
  /** Après combien de jours un retard se signale (…_seuil_de_retard). */
  seuil_retard?: number;
  /** Le mois en cours, d'après le livre des factures (…_vendu_facture_encaisse_relance), en millimes, tout compris. */
  mois?: MoisRevenus;
  /** Ce que doivent encore les boutiques fermées (…_pilotage_relu), en millimes : « Reste à encaisser » ne les compte pas, le mois oui. */
  fermees?: number;
  /** Les factures que SkanFact réclame encore et qu'on ne réclame plus (…_revenus_mois_par_mois) : l'avoir à faire, le relevé à lire. */
  a_part?: { mis_de_cote: (FactureAPart & { mot?: string; le?: string })[]; dites_payees: (FactureAPart & DitePayee)[] };
};
export type FactureAPart = { slug: string; nom: string; numero: string; reste: string; devise: string | null };
export type MoisRevenus = { mois: string; facture: number; factures: number; encaisse: number; reglements: number; annulees: number };

/** Un mois du livre (public.console_revenus_mois), en millimes, tout compris ; `du` : ce qui restait à encaisser le dernier soir (ce soir
 *  pour le mois en cours) ; `inconnues` : des factures dont un règlement n'a pas été vu, qui ne sont pas dans le `du` d'un mois passé. */
export type MoisDuLivre = MoisRevenus & { du: number; dues: number; inconnues: number };
export type LivreDesMois = {
  depuis: string; mois: MoisDuLivre[];
  detail: null | {
    mois: string;
    pieces: { slug: string; nom: string; numero: string | null; le: string; net: number; reste: number; annulee: boolean; sortie: boolean }[];
    reglements: { slug: string; nom: string; le: string; montant: number; facture: string | null }[];
    dues: { slug: string; nom: string; numero: string | null; le: string; net: number; du: number | null }[];
  };
};

/** D'où viennent ces nombres, et ce qu'ils ne savent pas : SkanFact ne montre que les factures à payer et le dernier règlement. */
export function limitesDuLivre(l: LivreDesMois): string {
  // Ce soir, le reste dû est celui de SkanFact, toujours su : le doute ne porte que sur un mois passé.
  const inconnues = Math.max(0, ...l.mois.map((m) => m.inconnues));
  return `En TND, TVA et timbre compris. D'après ce que SkanFact a montré à la console depuis ${nomMois(l.depuis)} ; avant, c'est dans SkanFact.${inconnues
    ? ` ${inconnues > 1 ? `${inconnues} factures ont été réglées` : "Une facture a été réglée"} sans que la console voie tout ${inconnues > 1 ? "leur" : "son"} règlement : ${inconnues > 1 ? "elles ne comptent" : "elle ne compte"} pas dans le reste dû des mois passés.` : ""}`;
}

/** Ce qu'une facture du mois est devenue, en un mot et sa couleur. */
export function devenue(p: { net: number; reste: number; annulee: boolean; sortie: boolean }): { dit: string; couleur: "vert" | "ambre" | "bleu" } {
  if (p.annulee) return { dit: p.sortie ? "À ne pas payer" : "À ne pas payer : avoir à faire", couleur: "bleu" };
  if (p.sortie || p.reste === 0) return { dit: "Soldée", couleur: "vert" };
  return { dit: p.reste < p.net ? "Payée en partie" : "À payer", couleur: "ambre" };
}

/** Les boutiques (slug) qui n'attendent que leur ouverture au public. */
export function slugsPourEquipe(boutiques: { slug: string; message: string | null }[] | null | undefined): Set<string> {
  return new Set((boutiques ?? []).filter((b) => attendOuverture(b.message)).map((b) => b.slug));
}

/** Pourquoi une boutique ne compte pas dans le vendu, en quelques mots ; null : son contrat court, à un prix, et rien ne l'arrête. */
export function pourquoiPasVendue(b: BoutiqueRevenus, aujourdhui: string): string | null {
  if (b.ferme_le) return `Ferme le ${jourLisible(b.ferme_le)}`;
  if (b.statut === "suspendue") return "Suspendue";
  if (!b.formule && b.prix === null) return "Sans formule";
  if (b.prix === null) return "Prix à fixer";
  if (b.prix === 0) return "Offerte";
  if (!b.skanfact?.contrat) return b.premiere_le && b.premiere_le >= aujourdhui ? `Pas encore de contrat : première facture convenue le ${jourLisible(b.premiere_le)}` : "Sans contrat";
  return b.skanfact.suspendu ? "Contrat suspendu" : null;
}

/** Sous le total vendu. (« 1 boutique sur 6, dont un contrat d'abonnement court » se lisait : un contrat de courte durée.) */
export function phraseVendu(vendues: number, clientes: number): string {
  const qui = vendues ? `${vendues.toLocaleString("fr-FR")} boutique${vendues > 1 ? "s" : ""} sur ${clientes.toLocaleString("fr-FR")} ${vendues > 1 ? "ont" : "a"} un contrat en cours` : "Aucune boutique n'a de contrat en cours";
  return `${qui}. Une boutique suspendue, ou qui part, ne compte pas.`;
}

export function bilanRevenus(r: DonneesRevenus, pourEquipe: Set<string>, aujourdhui: string) {
  const boutiques = r.boutiques.map((b): BoutiqueRevenus => ({ ...b, ...(b.statut === "active" && pourEquipe.has(b.slug) ? { pour_equipe: true } : {}), pas_vendue: pourquoiPasVendue(b, aujourdhui) }));
  const somme = (l: BoutiqueRevenus[]) => l.reduce((n, b) => n + (b.prix ?? 0), 0);
  const ouvertes = boutiques.filter((b) => b.statut === "active" && !b.pour_equipe);
  const aOuvrir = boutiques.filter((b) => b.statut === "en_preparation" || b.pour_equipe);
  const suspendues = boutiques.filter((b) => b.statut === "suspendue");
  const vendues = boutiques.filter((b) => !b.pas_vendue);
  // Un prix convenu, mais aucun contrat : ce que rapporteraient ces boutiques, si elles signaient.
  const aSigner = boutiques.filter((b) => b.pas_vendue && b.prix && b.statut !== "suspendue" && !b.ferme_le && !b.skanfact?.contrat);
  const formules = r.formules.map((f) => {
    const de = (l: BoutiqueRevenus[]) => l.filter((b) => b.formule === f.code);
    return { ...f, actives: de(ouvertes).length, en_preparation: de(aOuvrir).length, suspendues: de(suspendues).length, vendues: de(vendues).length, revenu: somme(de(vendues)) };
  });
  const total = (cle: "actives" | "en_preparation" | "suspendues" | "vendues") => formules.reduce((n, f) => n + f[cle], 0);
  return {
    boutiques, formules, clientes: boutiques.length, vendues: vendues.length,
    mensuel: somme(vendues), aSigner: aSigner.length, aSignerMensuel: somme(aSigner),
    // Une boutique à son propre prix compte, même quand aucune formule n'a encore le sien.
    aucunPrix: !vendues.length && !aSigner.length && r.formules.every((f) => f.prix === null),
    totaux: { actives: total("actives"), en_preparation: total("en_preparation"), suspendues: total("suspendues"), vendues: total("vendues") },
  };
}
