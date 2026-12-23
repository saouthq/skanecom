import { tableurCsv } from "@/lib/gestion/export";
import { modeleCsv, type AttributImport, type LigneImport } from "./import";
import type { Colonne, ContexteImport } from "./import-colonnes";

/* ============================================================================
   L'IMPORT, CÔTÉ ÉCRAN — ce que la base rend d'un import (…_import_commercant.sql,
   private.import_lire), les choix du formulaire, les phrases. Partagé par le
   backoffice et la console (components/console/import/).
   ========================================================================== */

/** Une ligne refusée ou à regarder ; à regarder, `nombre` : combien de lignes ont ce même motif. */
export type LigneDite = { ligne: number; reference: string; produit: string | null; motifs: string[]; nombre?: number };

/** Ce que l'import va faire (rapport), puis ce qu'il a fait (bilan). */
export type RapportImport = {
  lignes: number; bonnes: number; refusees: number; a_regarder: number;
  produits: number; produits_nouveaux: number; variantes_nouvelles: number; variantes_modifiees: number;
  pieces: number; valeur: number; codes_barres: number;
  avec_achat: number; avec_pro: number; avec_tva: number; avec_poids: number; avec_stock: number; avec_publie: number;
  fiches_techniques: number; caracteristiques: AttributImport[]; rayons_nouveaux: string[];
  refus: LigneDite[]; alertes: LigneDite[];
};
export type BilanImport = Omit<RapportImport, "refus" | "alertes"> & {
  changees: number; inchangees: number; stocks_ajustes: number; rayons_crees: string[]; etat: "brouillon" | "vitrine"; lieux: { nom: string; pieces: number }[]; deja?: boolean;
};

export type ImportLu = {
  id: string; fichier: string; statut: "colonnes" | "pret" | "applique" | "annule"; origine: "console" | "boutique";
  created_at: string; applique_le: string | null; annule_le: string | null;
  acteur: string | null; applique_par: string | null; annule_par: string | null;
  entete: number; colonnes: Colonne[]; axes: { cle: string; label: string }[]; options: Record<string, unknown>; bilan: BilanImport | null;
  /** Ses cellules sont encore là (effacées après quatre-vingt-dix jours). */
  lisible: boolean; nb_lignes: number; tete: string[][];
  rapport: RapportImport; apercu: LigneImport[];
  boutique: { id: string; slug: string; nom: string };
  contexte: Omit<ContexteImport, "lieux"> & {
    lieux: { id: string; nom: string; recoit: boolean }[]; tva_defaut: number | null; achats: boolean; pros: boolean; articles: number;
  };
};

/** Un import dans la liste des derniers. */
export type ImportListe = {
  id: string; fichier: string; statut: ImportLu["statut"]; origine: ImportLu["origine"]; created_at: string; applique_le: string | null; annule_le: string | null;
  acteur: string | null; bonnes: number | null; refusees: number | null; annulable: boolean;
};

/** Ce qu'annuler ferait (ou a fait). */
export type AnnulationImport = {
  articles_retires: number; declinaisons_retirees: number; remis: number; stocks_rendus: number; rayons_retires: number;
  gardes_total: number; gardes: { article: string; reference: string | null; motif: string }[]; simule?: boolean;
};

/* Les signalements, par sorte : mille noms répétés tiennent sur une ligne, la vente à perte reste en vue. */
const SORTES: [RegExp, string][] = [
  [/^Vendu /, "Vendus sous leur prix d'achat"],
  [/fois le prix d'achat/, "Prix de vente très au-dessus du prix d'achat"],
  [/^Stock négatif/, "Stock négatif, compté zéro"],
  [/^(Stock|Alerte de stock) illisible/, "Stock illisible"],
  [/code-barres/i, "Code-barres laissé de côté"],
  [/^Au catalogue, /, "Un autre nom au catalogue"],
  [/^Même nom/, "Même nom qu'une autre référence"],
  [/prix (barré|pro|d'achat)/i, "Prix barré, prix pro ou prix d'achat laissé de côté"],
  [/^TVA /, "Taux de TVA inconnu"],
  [/^Poids /, "Poids illisible"],
  [/^Rayon/, "Rayon à relire"],
];

export function groupesAlertes(alertes: LigneDite[]): { titre: string; nombre: number; lignes: LigneDite[] }[] {
  const groupes = new Map<string, { nombre: number; lignes: LigneDite[]; comptees: Set<string> }>();
  for (const a of alertes) {
    const motif = a.motifs[0] ?? "";
    const titre = SORTES.find(([r]) => r.test(motif))?.[1] ?? "Autres signalements";
    const g = groupes.get(titre) ?? { nombre: 0, lignes: [], comptees: new Set<string>() };
    // La base compte chaque sorte de motif ; deux sortes sous le même titre s'additionnent.
    const sorte = motif.replace(/«[^»]*»|\d[\d.,]*/g, "…");
    if (!g.comptees.has(sorte)) { g.comptees.add(sorte); g.nombre += a.nombre ?? 1; }
    g.lignes.push(a);
    groupes.set(titre, g);
  }
  return [...groupes].map(([titre, g]) => ({ titre, nombre: g.nombre, lignes: g.lignes }));
}

export type OptionsImport = { etat: "brouillon" | "vitrine"; lieu: string | null; rayons: "creer" | "ignorer"; fiches: "garder" | "remplacer"; suivre_achats?: boolean };

/** Les choix de l'étape « Vérifier ». Une case décochée n'envoie rien : `rayons_vus` dit qu'elle était à l'écran. */
export function optionsDuFormulaire(champ: (nom: string) => string): OptionsImport {
  return {
    etat: champ("etat") === "vitrine" ? "vitrine" : "brouillon",
    lieu: /^[0-9a-f-]{36}$/i.test(champ("lieu")) ? champ("lieu") : null,
    rayons: champ("rayons_vus") === "1" && champ("rayons") !== "1" ? "ignorer" : "creer",
    fiches: champ("fiches") === "1" ? "remplacer" : "garder",
    ...(champ("suivre_achats") === "1" ? { suivre_achats: true } : {}),
  };
}

const s = (n: number, un: string, plusieurs = `${un}s`) => `${n.toLocaleString("fr-FR")} ${n > 1 ? plusieurs : un}`;

/** « 52 articles nouveaux, 3 mis à jour. 5 lignes refusées. » */
export function phraseBilan(b: BilanImport): string {
  const faits = [
    b.produits_nouveaux ? `${s(b.produits_nouveaux, "nouvel article", "nouveaux articles")}${b.etat === "vitrine" ? " en vitrine" : " en brouillon"}` : null,
    b.changees ? `${s(b.changees, "référence")} mise${b.changees > 1 ? "s" : ""} à jour` : null,
    b.inchangees ? `${s(b.inchangees, "référence")} déjà à jour` : null,
  ].filter(Boolean);
  const reste = b.refusees ? ` ${s(b.refusees, "ligne refusée", "lignes refusées")} : corrigez-les et redéposez-les.` : "";
  return `${b.deja ? "Ce fichier était déjà importé, rien n'est passé deux fois : " : "C'est importé : "}${faits.join(", ") || "rien à changer"}.${reste}`;
}

/** « 52 articles retirés, 3 références remises comme avant ; 2 gardés. » */
export function phraseAnnulation(a: AnnulationImport): string {
  const faits = [
    a.articles_retires ? s(a.articles_retires, "article retiré", "articles retirés") : null,
    a.declinaisons_retirees ? s(a.declinaisons_retirees, "déclinaison retirée", "déclinaisons retirées") : null,
    a.remis ? s(a.remis, "référence remise comme avant", "références remises comme avant") : null,
    a.stocks_rendus ? s(a.stocks_rendus, "stock repris", "stocks repris") : null,
    a.rayons_retires ? s(a.rayons_retires, "rayon retiré", "rayons retirés") : null,
  ].filter(Boolean);
  return `Import annulé : ${faits.join(", ") || "rien à défaire"}.${a.gardes_total ? ` ${s(a.gardes_total, "article a bougé depuis et reste tel quel", "articles ont bougé depuis et restent tels quels")}.` : ""}`;
}

/** Les lignes refusées, comme dans le fichier d'origine, avec leur motif au bout : à corriger puis à redéposer. */
export function refuseesCsv(r: { entetes: string[] | null; lignes: { cellules: (string | null)[] | null; motifs: string[] }[] }): string {
  const largeur = Math.max(r.entetes?.length ?? 0, ...r.lignes.map((l) => l.cellules?.length ?? 0));
  const remplie = (l: (string | null)[] | null) => Array.from({ length: largeur }, (_, i) => l?.[i] ?? "");
  const entetes = r.entetes?.length ? remplie(r.entetes) : Array.from({ length: largeur }, (_, i) => `Colonne ${i + 1}`);
  return tableurCsv([...entetes, "Motif du refus"], r.lignes.map((l) => [...remplie(l.cellules), l.motifs.join(" ; ")]));
}

/** Le nom du fichier des refusées : « export-caisse-a-corriger.csv ». */
export function nomRefusees(fichier: string): string {
  const base = fichier.replace(/\.[a-z0-9]{1,5}$/i, "").normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || "catalogue"}-a-corriger.csv`;
}

/** L'erreur de la base, en une phrase qui dit quoi faire. */
export function messageImport(erreur: { code?: string; message?: string; hint?: string | null }): string {
  if (erreur.hint === "role") return "Seuls le propriétaire et les administrateurs importent un fichier.";
  if (erreur.code === "57014") return "Ce fichier demande trop de temps d'un coup, rien n'a changé. Découpez-le en deux et recommencez.";
  // (une phrase écrite pour être lue : la base la lève elle-même)
  if (["23514", "P0002", "P0001", "42501"].includes(erreur.code ?? "") && erreur.message && !/violates|constraint|permission denied/i.test(erreur.message)) return `${erreur.message.replace(/\.$/, "")}.`;
  return "L'import n'a pas abouti et rien n'a changé. Recommencez ; si cela continue, ouvrez une demande dans « Assistance ».";
}

/** Les cibles choisies, dans l'ordre des colonnes, pour revenir à l'écran après un choix refusé sans rien perdre. */
export const choixEnClair = (cibles: string[]) => cibles.join("~");
export const choixDeClair = (texte: string | undefined) => (texte ? texte.slice(0, 6000).split("~") : []);

/** Le modèle à télécharger, en UTF-8 annoncé (BOM) : Excel ouvre alors ses accents intacts. */
export function reponseModele(): Response {
  return new Response(`\uFEFF${modeleCsv()}`, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="modele-catalogue-skanecom.csv"', "cache-control": "no-store" },
  });
}
