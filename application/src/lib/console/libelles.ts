import { dateFr } from "@/lib/dates";
export const LIBELLES_STATUT: Record<string, string> = {
  en_preparation: "En préparation",
  active: "Ouverte",
  suspendue: "Suspendue",
  fermee: "Fermée",
};

/** Active en base, mais ses visiteurs voient « Ouverture prochaine » : ouverte pour son équipe seulement. */
export const POUR_EQUIPE = "Ouverte pour l'équipe";
/** Fermée, et ses données effacées (…_depart_d_une_boutique) : elle ne rouvrira plus. */
export const DONNEES_EFFACEES = "Données effacées";

/** Pourquoi une boutique est suspendue (console_suspendre) : ce que lit son équipe. */
export const MOTIFS_SUSPENSION: Record<string, string> = {
  impaye: "Abonnement impayé",
  demande: "À la demande de la boutique",
  commandes: "Commandes laissées sans réponse",
  contenu: "Contenu à corriger",
  securite: "Sécurité ou fraude",
  autre: "Autre raison",
};

/** Le motif tel que le commerçant le lit : « Autre raison » ne lui apprend rien, il se tait (alpha, console N118). */
export const motifPourLui = (motif: string | null | undefined): string | null => (motif && motif !== "autre" ? MOTIFS_SUSPENSION[motif] ?? motif : null);

/** Les noms des modules (plateforme.modules), pour le journal et les messages. */
export const LIBELLES_MODULES: Record<string, string> = {
  paiement_en_ligne: "Paiement en ligne",
  retrait_magasin: "Retrait en magasin",
  conseil_whatsapp: "Demander conseil (WhatsApp)",
  sav: "Service après-vente",
  comptes_pro: "Comptes professionnels",
  devis: "Demande de devis",
  avis: "Avis clients",
  promotions: "Promotions",
  skanfact: "Facturation SkanFact",
  studio_photo: "Studio photo",
  redaction: "Rédaction",
};

export const LIBELLES_THEME: Record<string, string> = {
  editorial: "Éditorial",
  technique: "Technique",
  bento: "Bento",
  immersif: "Immersif",
  commerce: "Commerce",
  monoproduit: "Monoproduit",
  studio: "Studio",
};

/** L'adresse publique d'un domaine. En local, les boutiques sont servies sur
 *  le même port que la console (maymar.localhost:4200) : `hoteRequete` est
 *  l'en-tête Host reçu par la console. */
export function adresseVitrine(hote: string, hoteRequete: string | null): string {
  const port = hoteRequete?.match(/:\d+$/)?.[0] ?? "";
  const local = hote.endsWith(".localhost") || hote === "localhost";
  return `${local ? "http" : "https"}://${hote}${local ? port : ""}`;
}

export { deNom } from "@/lib/de-nom";

/** Le jour de Tunis (« 2026-10-05 »), décalé de quelques jours au besoin. */
export function jourTunis(decalage = 0): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date(Date.now() + decalage * 86_400_000));
}

/** Un jour sans heure (« 2026-10-12 ») dit court : « 12 oct. ». */
export function jourCourt(jour: string): string {
  return dateFr({ day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${jour.slice(0, 10)}T00:00:00Z`));
}

/** Une date de journal, à l'heure de Tunis. */
export function dateJournal(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Tunis" }).format(new Date(iso));
}

/** Le nom d'une boutique dans une liste à choisir : deux « Dar Zitouna » ne se confondent plus (alpha, console N118).
 *  Une démonstration le dit ; deux boutiques encore du même nom portent aussi leur adresse courte. */
export function nomsEnListe<B extends { nom: string; slug: string; demonstration?: boolean }>(liste: B[]): (b: B) => string {
  const cle = (b: B) => `${b.nom.trim().toLowerCase()}|${b.demonstration ? "d" : ""}`;
  const vus = new Map<string, number>();
  for (const b of liste) vus.set(cle(b), (vus.get(cle(b)) ?? 0) + 1);
  return (b) => `${b.nom}${b.demonstration ? " (démonstration)" : ""}${vus.get(cle(b))! > 1 ? ` · ${b.slug}` : ""}`;
}
