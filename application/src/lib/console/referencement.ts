import { adresseReferencable } from "@/lib/seo";
import { enNombre } from "@/lib/gestion/mots";
import { hotePlateforme } from "./domaines-cloudflare";
import { verdictAppareil, type MesureVitesse, type VerdictVitesse } from "@/lib/vitesse";
import type { Periode } from "@/lib/search-console-chiffres";

/* ============================================================================
   LE RÉFÉRENCEMENT DE TOUTES LES BOUTIQUES (console → Référencement ;
   public.console_referencement, migration …_search_console) — de quoi
   PROUVER à chaque commerçant ce que Google voit de sa boutique : son
   domaine, s'il est référençable (jamais une démonstration : lib/seo.ts),
   la validation Google et Bing, le flux, Search Console et les 28 jours de
   son dernier relevé, ses fiches complètes, sa vitesse sur téléphone.
   ========================================================================== */

/** Ce qui empêche une fiche d'être complète (private.referencement_complete), du plus grave au moins grave. */
export type ManqueFiche = "photo" | "prix" | "description" | "marque" | "doublon";
const MANQUES: [ManqueFiche, string][] = [
  ["photo", "sans photo"], ["prix", "sans prix"], ["description", "sans description, ou trop courte"], ["marque", "sans marque"], ["doublon", "au nom d'une autre"],
];
/** « 14 sans marque », « 8 sans description, ou trop courte » : quoi demander au commerçant (alpha, console N115). */
export function manquesDits(f: BoutiqueReferencement["fiches"]): string[] {
  return MANQUES.flatMap(([cle, dit]) => (f.manques?.[cle] ? [`${enNombre(f.manques[cle])} ${dit}`] : []));
}

export type BoutiqueReferencement = {
  id: string; slug: string; nom: string; statut: "en_preparation" | "active" | "suspendue" | "fermee"; demonstration: boolean;
  hote: string | null; type_domaine: "sous_domaine" | "personnalise" | null;
  /** Relevée par la tâche de fond (ouverte, pas une démonstration, une adresse hors workers.dev). */
  eligible: boolean;
  google: boolean; bing: boolean; flux: boolean; propriete_forcee: string | null; rapport_mensuel: boolean;
  search_console: {
    etat: "reliee" | "introuvable" | "erreur"; propriete: string | null; detail: string | null;
    essai_le: string | null; releve_le: string | null; au: string | null; periode: Periode | null;
  } | null;
  fiches: { total: number; pretes: number; manques?: Partial<Record<ManqueFiche, number>> };
  vitesse: { lcp: MesureVitesse; inp: MesureVitesse; cls: MesureVitesse };
};

/** Le domaine principal : un vrai domaine (celui du commerçant), une adresse de la plateforme, ou aucun. */
export function domaineDe(b: Pick<BoutiqueReferencement, "hote" | "type_domaine">): { hote: string | null; vrai: boolean; libelle: string } {
  if (!b.hote) return { hote: null, vrai: false, libelle: "Aucun domaine" };
  if (/\.workers\.dev$/.test(b.hote)) return { hote: b.hote, vrai: false, libelle: "Adresse de l'aperçu" };
  const vrai = b.type_domaine === "personnalise" && !hotePlateforme(b.hote);
  return { hote: b.hote, vrai, libelle: vrai ? "Son domaine" : "Adresse de la plateforme" };
}

/** Google peut-il la référencer, et sinon pourquoi (la règle de la vitrine, lib/seo.ts : indexable). */
export function referencable(b: Pick<BoutiqueReferencement, "statut" | "demonstration" | "hote">): { oui: boolean; raison: string | null } {
  if (b.demonstration) return { oui: false, raison: "Démonstration : jamais référencée" };
  if (b.statut !== "active") return { oui: false, raison: b.statut === "en_preparation" ? "Pas encore ouverte" : b.statut === "suspendue" ? "Suspendue" : "Fermée" };
  if (!b.hote) return { oui: false, raison: "Sans domaine" };
  if (!adresseReferencable(b.hote)) return { oui: false, raison: /\.workers\.dev$/.test(b.hote) ? "Adresse de l'aperçu" : "Environnement d'essai" };
  return { oui: true, raison: null };
}

/** Ce que la console dit de la liaison à Search Console. */
export function liaisonSearchConsole(b: Pick<BoutiqueReferencement, "search_console">): { mot: string; ton: "vert" | "ambre" | "rouge" | "neutre" } {
  const sc = b.search_console;
  if (!sc) return { mot: "Jamais essayée", ton: "neutre" };
  if (sc.etat === "reliee") return { mot: "Reliée", ton: "vert" };
  if (sc.etat === "erreur") return { mot: "En erreur", ton: "rouge" };
  return { mot: sc.releve_le ? "Plus lisible" : "Pas ouverte à SkanEcom", ton: "ambre" };
}

/** La vitesse sur téléphone, en un mot : le pire des trois (28 jours), `null` sans assez de pages vues. */
export function vitesseTelephone(b: Pick<BoutiqueReferencement, "vitesse">): VerdictVitesse | null {
  return verdictAppareil(b.vitesse).verdict;
}

/** Les clientes d'abord (ouvertes avant le reste), puis les démonstrations ; par nom. */
export function rangees(boutiques: BoutiqueReferencement[]): BoutiqueReferencement[] {
  const rang = (b: BoutiqueReferencement) => (b.demonstration ? 2 : b.statut === "active" ? 0 : 1);
  return [...boutiques].sort((a, b) => rang(a) - rang(b) || a.nom.localeCompare(b.nom, "fr"));
}

/** Le haut de la page : combien sont référençables, validées, reliées ; ce que Google leur a compté (28 jours). */
export function bilanReferencement(boutiques: BoutiqueReferencement[]) {
  const ouvertes = boutiques.filter((b) => referencable(b).oui);
  const reliees = ouvertes.filter((b) => b.search_console?.etat === "reliee");
  return {
    referencables: ouvertes.length,
    google: ouvertes.filter((b) => b.google).length,
    reliees: reliees.length,
    apparitions: reliees.reduce((n, b) => n + (b.search_console?.periode?.apparitions ?? 0), 0),
    clics: reliees.reduce((n, b) => n + (b.search_console?.periode?.clics ?? 0), 0),
  };
}
