import { enNombre } from "@/lib/gestion/mots";
import { dateFr } from "@/lib/dates";
import { formateMontant } from "@/lib/prix";
import type { Colis } from "./attente";

/* ============================================================================
   LE DÉPART D'UNE BOUTIQUE, EN MOTS — ce qui est en cours avant de fermer, ce
   que l'effacement emporte, ce qu'il garde, et où en est la date promise
   (migration …_depart_d_une_boutique). L'écran, l'e-mail et l'accueil de la
   console disent ainsi la même chose.
   ========================================================================== */

export type EnCours = { a_confirmer: number; a_preparer: number; en_route: number; total: number; plus_ancienne: string | null; sav: number; devis: number } & Colis;

/** La fermeture notée d'avance (…_fermer_a_une_date) : `le`, son dernier jour servi. */
export type FermeturePrevue = { le: string; message: string | null; prevenir: boolean; /** Ses clients le lisent sur la vitrine, les sept derniers jours. */ annoncer?: boolean; par: string | null; notee_le: string };

export type Contenu = { commandes: number; clients: number; produits: number; photos: number; equipe: number; tickets: number; comptes: number; ventes: number; domaines: string[] };

export type Bilan = Partial<Contenu> & { sans_export?: boolean };

export type Depart = {
  statut: string;
  delai: number;
  attente: number;
  en_cours: EnCours;
  courriels: string[];
  /** Elle ferme à cette date ; null : rien de prévu. */
  prevue?: FermeturePrevue | null;
  /** Le ticket « Arrêter mon abonnement » du commerçant, encore ouvert. */
  demande?: { numero: number; le: string } | null;
  depart: {
    fermee_le: string; fermee_par: string | null; message: string | null;
    effacer_avant: string; jours: number; effacable_le: string; effacable: boolean;
    export_le: string | null; export_par: "boutique" | "skanecom" | null; photos_le: string | null;
    rappels: Record<string, string>;
    efface_le: string | null; efface_par: string | null; bilan: Bilan | null; fichiers: number; fichiers_le: string | null;
  } | null;
  contenu: Contenu | null;
  pieces: number;
};

/** Ce que rend public.console_departs, pour l'accueil. */
export type DepartLu = {
  id: string; slug: string; nom: string; demonstration: boolean; fermee_le: string; effacer_avant: string; jours: number;
  effacable: boolean; export_le: string | null; efface_le: string | null; fichiers_restent: boolean;
};

const s = (n: number) => (n > 1 ? "s" : "");

/** « 2 commandes à confirmer », « 1 commande à préparer », « 3 colis en route »… ; vide : rien n'attend. */
export function enCoursDit(e: EnCours): string[] {
  return [
    e.a_confirmer ? `${enNombre(e.a_confirmer)} commande${s(e.a_confirmer)} à confirmer` : null,
    e.a_preparer ? `${enNombre(e.a_preparer)} commande${s(e.a_preparer)} à préparer` : null,
    e.en_route ? `${enNombre(e.en_route)} colis en route${e.en_route_millimes ? ` (${formateMontant(e.en_route_millimes)} TND à encaisser)` : ""}` : null,
    e.sav ? `${enNombre(e.sav)} demande${s(e.sav)} de service après-vente` : null,
    e.devis ? `${enNombre(e.devis)} devis en attente` : null,
  ].filter((x) => x !== null);
}

/** « a, b et c ». */
export const enumere = (x: string[]): string => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} et ${x[x.length - 1]}`);

/** Un jour sans heure, en entier : « 23 mars 2027 », « 1er janvier 2027 ». */
export function jourEntier(jour: string): string {
  return dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${jour.slice(0, 10)}T00:00:00Z`)).replace(/^1 /, "1er ");
}

/** « le 28 février 2027 au soir ». */
export const auSoir = (jour: string): string => `le ${jourEntier(jour)} au soir`;

/** Le sujet du ticket « Arrêter mon abonnement », que la console reconnaît (private.arret_demande porte le même texte). */
export const SUJET_ARRET = "Arrêter mon abonnement";

/** Le ticket que le bouton « Arrêter mon abonnement » ouvre : ce qu'il faut savoir est demandé d'avance (alpha, console N116). */
export const demandeArret = (slug: string, nom: string): string => `/gestion/${slug}/assistance/nouveau?${new URLSearchParams({
  categorie: "abonnement", sujet: SUJET_ARRET,
  texte: `Bonjour, je voudrais arrêter mon abonnement pour ${nom}.\n\nMon dernier jour : \nCe qui m'a fait décider (si vous voulez bien nous le dire) : `,
  depuis: `/gestion/${slug}/abonnement`,
})}`;

/** Après avoir noté la date : ce qui va se passer, et ce qui reste en route. */
export function prevueDite(le: string, enCours: string[], annoncer = false): string {
  return `C'est noté : elle ferme ${auSoir(le)}. Son équipe le lit en tête de son backoffice${annoncer ? ", et ses clients sur la vitrine, les sept derniers jours" : ""} ; d'ici là, elle vend comme d'habitude, et vous pouvez annuler.${enCours.length ? ` En ce moment : ${enumere(enCours)}.` : ""}`;
}

/** « dans 12 jours », « demain », « aujourd'hui », « dépassé de 3 jours ». */
export function echeance(jours: number): string {
  if (jours === 0) return "aujourd'hui";
  if (jours === 1) return "demain";
  return jours > 0 ? `dans ${enNombre(jours)} jours` : `dépassé de ${enNombre(-jours)} jour${s(-jours)}`;
}

/** Ce que l'effacement emporte, compté. */
export function partent(c: Contenu): string[] {
  return [
    `${enNombre(c.clients)} client${s(c.clients)} : noms, téléphones, adresses, notes`,
    `${enNombre(c.commandes)} commande${s(c.commandes)}, avec leurs articles, leurs messages et leur suivi`,
    `${enNombre(c.produits)} produit${s(c.produits)}, le stock, les achats, les promotions`,
    `${enNombre(c.photos)} photo${s(c.photos)}, et tous les fichiers rangés sous son nom`,
    "les avis, les devis, le service après-vente, les pages, les réglages, la marque",
    c.tickets ? `${enNombre(c.tickets)} demande${s(c.tickets)} d'assistance et leurs pièces jointes` : null,
    `les accès de son équipe (${enNombre(c.equipe)})${c.comptes ? `, et ${enNombre(c.comptes)} compte${s(c.comptes)} qui n'${c.comptes > 1 ? "ont" : "a"} plus d'autre boutique` : ""}`,
    "ses clés : SkanFact, Konnect, livreur, domaine d'envoi",
  ].filter((x) => x !== null);
}

/** Ce qu'il laisse, et pourquoi. */
export function restent(ventes: number, demonstration: boolean): { titre: string; pourquoi: string }[] {
  return [
    demonstration ? null : { titre: `${enNombre(ventes)} vente${s(ventes)}`, pourquoi: "numéro, dates, montants, TVA, numéro de facture. Sans nom, téléphone ni adresse d'acheteur (sauf la raison sociale d'une société facturée). Dix ans, comme les pièces comptables" },
    { titre: "Le journal", pourquoi: "qui a fait quoi, et quand. Le détail des gestes sur les clients et les commandes en est retiré ; l'adresse des membres de l'équipe y reste" },
    { titre: "Le contrat", pourquoi: "les conditions acceptées, le client et les factures SkanFact, les forfaits d'envoi vendus" },
    { titre: "Le nom et l'adresse de la boutique", pourquoi: "pour que l'adresse ne soit jamais redonnée à quelqu'un d'autre" },
  ].filter((x) => x !== null);
}

/** Le nombre de jours que des conditions promettent avant d'effacer (« efface les données dans les 90 jours ») ; null si elles ne le disent pas ainsi. */
export function delaiPromis(texte: string | null): number | null {
  const m = /effac[^.]{0,60}?\bdans (?:les|un délai de) (\d{1,3}) jours/i.exec(texte ?? "");
  return m ? Number(m[1]) : null;
}
