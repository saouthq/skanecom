import { tableurCsv } from "@/lib/gestion/export";
import { modeleCsv, type AttributImport, type LigneImport } from "./import";
import { formateMontant } from "@/lib/prix";
import type { Colonne, ContexteImport } from "./import-colonnes";
import type { PrixChanges } from "./prix-casses";

/* ============================================================================
   L'IMPORT, CÔTÉ ÉCRAN — ce que la base rend d'un import (…_import_commercant.sql,
   private.import_lire), les choix du formulaire, les phrases. Partagé par le
   backoffice et la console (components/console/import/).
   ========================================================================== */

/** Une ligne refusée ou à regarder ; à regarder, `nombre` : combien de lignes ont ce même motif. */
export type LigneDite = { ligne: number; reference: string; produit: string | null; motifs: string[]; nombre?: number };

/** Une valeur qui change : avant, après (en millimes, en pièces, en grammes ; les versions, leur clé et leur valeur). */
export type ValeursChangees = Partial<Record<"prix" | "barre" | "pro" | "achat" | "tva" | "stock" | "poids", [number | null, number | null]>>
  & { versions?: [Record<string, string> | null, Record<string, string> | null] };
export type ArticleChange = { ligne?: number; reference: string | null; article: string; valeurs: ValeursChangees };
/** Ce que le fichier change aux articles déjà là (private.import_changements) : les prix qui bougent le plus d'abord. */
export type ChangementsImport = {
  total: number; pareils: number;
  /** Les prix qui doublent, ou tombent de moitié. */
  forts: number;
  par: Partial<Record<keyof ValeursChangees, { montent: number; baissent: number; neufs: number; tombent: number }>>;
  lignes: ArticleChange[];
};

/** Ce que l'import va faire (rapport), puis ce qu'il a fait (bilan). */
export type RapportImport = {
  lignes: number; bonnes: number; refusees: number; a_regarder: number;
  produits: number; produits_nouveaux: number; variantes_nouvelles: number; variantes_modifiees: number;
  pieces: number; valeur: number; codes_barres: number;
  avec_achat: number; avec_pro: number; avec_tva: number; avec_poids: number; avec_stock: number; avec_publie: number;
  fiches_techniques: number; caracteristiques: AttributImport[]; rayons_nouveaux: string[];
  refus: LigneDite[]; alertes: LigneDite[];
  /** Le fichier n'a pas de référence : celles que nous donnons. Les caractéristiques que l'import crée. Ce qui change (134900). */
  references_donnees?: number; caracteristiques_nouvelles?: string[]; changements?: ChangementsImport;
};
export type BilanImport = Omit<RapportImport, "refus" | "alertes" | "changements"> & {
  changees: number; inchangees: number; stocks_ajustes: number; rayons_crees: string[]; etat: "brouillon" | "vitrine"; lieux: { nom: string; pieces: number }[]; deja?: boolean;
  /** Les prix d'articles déjà là qu'il a changés, dont ceux tombés de moitié ou plus. */
  prix?: PrixChanges;
};
/** Une commande passée au prix d'un import (private.import_commandes) ; `manque` : ce qu'elle a payé de moins qu'au prix d'avant. */
export type CommandeAuPrix = { id: string; numero: string; statut: string; le: string; manque: number };

export type ImportLu = {
  id: string; fichier: string; statut: "colonnes" | "pret" | "applique" | "annule"; origine: "console" | "boutique";
  created_at: string; applique_le: string | null; annule_le: string | null;
  acteur: string | null; applique_par: string | null; annule_par: string | null;
  entete: number; colonnes: Colonne[]; axes: { cle: string; label: string }[]; options: Record<string, unknown>; bilan: BilanImport | null;
  /** Ses cellules sont encore là (effacées après quatre-vingt-dix jours). */
  lisible: boolean; nb_lignes: number; tete: string[][];
  rapport: RapportImport; apercu: LigneImport[];
  /** Les commandes passées à ses prix, entre son application et son annulation. */
  commandes?: CommandeAuPrix[] | null;
  boutique: { id: string; slug: string; nom: string };
  contexte: Omit<ContexteImport, "lieux"> & {
    lieux: { id: string; nom: string; recoit: boolean }[]; tva_defaut: number | null; achats: boolean; pros: boolean; articles: number;
  };
};

/** Un import dans la liste des derniers. */
export type ImportListe = {
  id: string; fichier: string; statut: ImportLu["statut"]; origine: ImportLu["origine"]; created_at: string; applique_le: string | null; annule_le: string | null;
  acteur: string | null; bonnes: number | null; refusees: number | null; annulable: boolean;
  prix?: PrixChanges | null; commandes?: number | null;
};

/** Ce qu'annuler ferait (ou a fait). */
export type AnnulationImport = {
  articles_retires: number; declinaisons_retirees: number; remis: number; stocks_rendus: number; rayons_retires: number;
  gardes_total: number; gardes: { article: string; reference: string | null; motif: string }[]; simule?: boolean;
  /** Ce qui reprend sa valeur d'avant (maintenant, puis d'avant) : les soixante premières. */
  remis_lignes?: ArticleChange[];
  commandes?: CommandeAuPrix[];
};

/* Les signalements, par sorte : mille noms répétés tiennent sur une ligne, la vente à perte reste en vue. */
const SORTES: [RegExp, string][] = [
  [/^Vendu /, "Vendus sous leur prix d'achat"],
  [/fois le prix d'achat/, "Prix de vente très au-dessus du prix d'achat"],
  [/^Prix de vente : /, "Prix qui double, ou tombe de moitié"],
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

/** Un changement tel qu'on le lit : « Prix de vente », 412,750, 398,000, −4 %. */
export type ChangementDit = { cle: string; libelle: string; avant: string; apres: string; ecart?: string; fort?: boolean };

const NOMS_VALEURS: Record<keyof ValeursChangees, string> = {
  prix: "Prix de vente", barre: "Prix barré", pro: "Prix pro", achat: "Prix d'achat HT", tva: "TVA", stock: "Stock", poids: "Poids", versions: "Version",
};

/** Les valeurs qui changent, dans l'ordre d'une fiche ; « rien » là où il n'y avait pas de valeur. */
export function changementsDits(valeurs: ValeursChangees): ChangementDit[] {
  const dits: ChangementDit[] = [];
  for (const cle of Object.keys(NOMS_VALEURS) as (keyof ValeursChangees)[]) {
    if (!valeurs[cle]) continue;
    if (cle === "versions") {
      const [a, b] = valeurs.versions!.map((v) => Object.values(v ?? {}).join(", ") || "une seule");
      dits.push({ cle, libelle: NOMS_VALEURS[cle], avant: a, apres: b });
      continue;
    }
    const [avant, apres] = valeurs[cle]!;
    const ecrit = (x: number | null) => x === null ? "rien"
      : cle === "stock" ? x.toLocaleString("fr-FR") : cle === "tva" ? `${x} %` : cle === "poids" ? poidsLisible(x) : formateMontant(x);
    const fort = cle === "prix" && !!avant && !!apres && (apres >= 2 * avant || apres * 2 <= avant);
    const pourcent = avant && apres && cle !== "stock" && cle !== "tva" ? Math.round((apres / avant - 1) * 100) : 0;
    dits.push({
      cle, libelle: NOMS_VALEURS[cle], avant: ecrit(avant), apres: ecrit(apres), ...(fort ? { fort } : {}),
      ...(pourcent ? { ecart: `${pourcent > 0 ? "+" : "−"}${Math.abs(pourcent).toLocaleString("fr-FR")} %` } : {}),
    });
  }
  return dits;
}

/** 2 600 → « 2,6 kg », 180 → « 180 g ». */
export function poidsLisible(grammes: number): string {
  return grammes >= 1000 ? `${(grammes / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 3 })} kg` : `${grammes.toLocaleString("fr-FR")} g`;
}

/** « 412 prix de vente changent : 300 montent, 112 baissent. », une phrase par sorte de valeur. */
export function resumeChangements(c: ChangementsImport): string[] {
  const phrases: string[] = [];
  const noms: [keyof ValeursChangees, string, string][] = [["prix", "prix de vente", "prix de vente"], ["pro", "prix pro", "prix pro"], ["achat", "prix d'achat", "prix d'achat"], ["barre", "prix barré", "prix barrés"], ["stock", "stock", "stocks"]];
  for (const [cle, un, plusieurs] of noms) {
    const p = c.par[cle];
    if (!p) continue;
    // (« neufs » n'avaient pas de valeur, « tombent » n'en ont plus : ni hausse, ni baisse)
    const total = p.montent + p.baissent + p.neufs + p.tombent;
    const details = [
      p.montent ? `${p.montent.toLocaleString("fr-FR")} ${p.montent > 1 ? "montent" : "monte"}` : null,
      p.baissent ? `${p.baissent.toLocaleString("fr-FR")} ${p.baissent > 1 ? "baissent" : "baisse"}` : null,
      p.neufs ? `${p.neufs.toLocaleString("fr-FR")} ${p.neufs > 1 ? "s'ajoutent" : "s'ajoute"}` : null,
      p.tombent ? `${p.tombent.toLocaleString("fr-FR")} ${p.tombent > 1 ? "disparaissent" : "disparaît"}` : null,
    ].filter(Boolean).join(", ");
    phrases.push(`${total.toLocaleString("fr-FR")} ${total > 1 ? plusieurs : un} : ${details}`);
  }
  return phrases;
}

/** Une grande part des prix double, ou tombe de moitié : ce n'est sans doute pas la bonne colonne. */
export function colonneDouteuse(c: ChangementsImport | undefined): boolean {
  const p = c?.par.prix;
  return !!c && !!p && c.forts >= 3 && c.forts * 3 >= p.montent + p.baissent;
}

const s = (n: number, un: string, plusieurs = `${un}s`) => `${n.toLocaleString("fr-FR")} ${n > 1 ? plusieurs : un}`;

/** « 52 articles nouveaux, 3 mis à jour. 5 lignes refusées. » */
export function phraseBilan(b: BilanImport): string {
  const faits = [
    b.produits_nouveaux ? `${s(b.produits_nouveaux, "nouvel article", "nouveaux articles")}${b.etat === "vitrine" ? " en vitrine" : " en brouillon"}` : null,
    b.changees ? `${s(b.changees, "référence")} mise${b.changees > 1 ? "s" : ""} à jour` : null,
    b.inchangees ? `${s(b.inchangees, "référence")} déjà à jour` : null,
  ].filter(Boolean);
  const reste = b.refusees ? ` ${s(b.refusees, "ligne refusée : corrigez-la et redéposez-la", "lignes refusées : corrigez-les et redéposez-les")}.` : "";
  return `${b.deja ? "Ce fichier était déjà importé, rien n'est passé deux fois : " : "C'est importé : "}${faits.join(", ") || "rien à changer"}.${reste}`;
}

/** Le choix « En vitrine tout de suite » : une boutique qui n'a pas ouvert n'a pas encore de clients (alpha, console N103). */
export const enVitrineDit = (ouverte: boolean): string => (ouverte
  ? "Vos clients les voient et les commandent dès maintenant, même sans photo."
  : "Vos clients les verront à l'ouverture de votre boutique, même sans photo.");

/** « 3 commandes passées entre-temps à ces prix. Il manque 412,500 TND en tout. » : annuler remet les prix, pas les commandes
 *  (alpha, console N110 : une lampe de 120,000 vendue 9,600, et personne ne le disait). */
export function phraseCommandesAuPrix(commandes: Pick<CommandeAuPrix, "manque">[] | null | undefined): string | null {
  if (!commandes?.length) return null;
  const manque = commandes.reduce((n, c) => n + c.manque, 0);
  return `${s(commandes.length, "commande passée", "commandes passées")} entre-temps à ${commandes.length > 1 ? "ces prix" : "ce prix"}.`
    + (manque > 0 ? ` Il manque ${formateMontant(manque)} TND${commandes.length > 1 ? " en tout" : ""} par rapport aux prix d'avant.` : manque < 0 ? ` ${formateMontant(-manque)} TND payés en trop par rapport aux prix d'avant.` : "");
}

/** « 52 articles retirés, 3 références remises comme avant ; 2 gardés. » */
export function phraseAnnulation(a: AnnulationImport): string {
  const faits = [
    a.articles_retires ? s(a.articles_retires, "article retiré", "articles retirés") : null,
    a.declinaisons_retirees ? s(a.declinaisons_retirees, "version retirée", "versions retirées") : null,
    a.remis ? s(a.remis, "référence remise comme avant", "références remises comme avant") : null,
    a.stocks_rendus ? s(a.stocks_rendus, "stock repris", "stocks repris") : null,
    a.rayons_retires ? s(a.rayons_retires, "rayon retiré", "rayons retirés") : null,
  ].filter(Boolean);
  return `Import annulé : ${faits.join(", ") || "rien à défaire"}.${a.gardes_total ? ` ${s(a.gardes_total, "article a bougé depuis et reste tel quel", "articles ont bougé depuis et restent tels quels")}.` : ""}${a.commandes?.length ? ` ${phraseCommandesAuPrix(a.commandes)}` : ""}`;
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
