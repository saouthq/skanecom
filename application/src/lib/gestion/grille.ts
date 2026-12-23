import { millimes } from "@/lib/console/import";
import { TAUX_TVA } from "@/lib/tva";
import { grammesDe } from "./catalogue";

/* ============================================================================
   LA SAISIE EN SÉRIE (…_saisie_en_serie.sql) — les prix, le poids et la TVA
   d'une liste d'articles, saisis à la file et envoyés d'un coup. Chaque case
   garde à côté la valeur lue à l'écran : seules celles qui ont changé partent,
   et la base refuse d'écraser ce qu'un collègue a changé entre-temps.
   ========================================================================== */

export type LigneGrille = {
  id: string; produit_id: string; produit: string; publie: boolean; declinaison: string | null; sku: string;
  prix: number; barre: number | null; pro: number | null; achat: number | null; poids: number | null; tva: number | null; actif: boolean;
};
export type Manque = "pro" | "achat" | "poids" | "tva";
export type Grille = {
  total: number; manques: Record<"tous" | Manque, number | null>; achats: boolean; pros: boolean; tva_defaut: number | null; lignes: LigneGrille[];
};

export const PAR_PAGE_GRILLE = 50;

/** Les listes de ce qui manque, avec leur nom d'onglet. */
export const MANQUES: { cle: "" | Manque; libelle: string; vide: string }[] = [
  { cle: "", libelle: "Tous", vide: "Aucun article ne correspond : changez le rayon, la marque ou la recherche." },
  { cle: "pro", libelle: "Sans prix pro", vide: "Chaque article de cette liste a son prix pro." },
  { cle: "achat", libelle: "Sans prix d'achat", vide: "Chaque article de cette liste a son prix d'achat." },
  { cle: "poids", libelle: "Sans poids", vide: "Chaque article de cette liste a son poids." },
  { cle: "tva", libelle: "Sans TVA", vide: "Chaque article de cette liste a son taux de TVA." },
];

/** 189000 → « 189,000 », comme on le tape. */
export const montantChamp = (m: number | null) => (m === null ? "" : `${Math.floor(m / 1000)},${String(m % 1000).padStart(3, "0")}`);
/** Un poids en grammes, en kilos dans sa case : 2600 → « 2,6 », 80 → « 0,08 ». */
export const kilosChamp = (g: number | null) => (g === null ? "" : String(g / 1000).replace(".", ","));

type Change = { id: string; avant: Record<string, number | null>; [champ: string]: unknown };

/** Le formulaire → les seules cases changées. `fautes` : ce qui ne se lit pas, avec la référence. */
export function changementsGrille(champs: Iterable<[string, string]>): { lignes: Change[]; fautes: string[] } {
  const valeurs = new Map(champs);
  const lignes: Change[] = [];
  const fautes: string[] = [];
  for (const [nom, avant] of valeurs) {
    const id = /^a\.([0-9a-f-]{36})$/i.exec(nom)?.[1];
    if (!id) continue;
    // (« référence|prix|pro|achat|poids|tva », tels qu'à l'écran : vide, la case n'a rien)
    const [prix, pro, achat, poids, tva, ...sku] = avant.split("|");
    const change: Change = { id, avant: {} };
    const compare = (champ: string, ecrit: string, lu: number | null, quoi: string) => {
      if (Number.isNaN(lu)) return void fautes.push(`« ${sku.join("|")} » : ${quoi} illisible (« ${ecrit.trim()} »)`);
      const d = { prix, pro, achat, poids, tva }[champ];
      const etait = d === "" || d === undefined ? null : Number(d);
      if (lu !== etait) { change[champ] = lu; change.avant[champ] = etait; }
    };
    for (const [champ, quoi] of [["prix", "prix de vente"], ["pro", "prix pro"], ["achat", "prix d'achat"]] as const) {
      const v = valeurs.get(`${champ}.${id}`);
      if (v !== undefined) compare(champ, v, millimes(v), quoi);
    }
    const p = valeurs.get(`poids.${id}`);
    if (p !== undefined) compare("poids", p, grammesDe(p, "kg"), "poids");
    const t = valeurs.get(`tva.${id}`);
    if (t !== undefined) compare("tva", t, t === "" ? null : (TAUX_TVA as readonly number[]).includes(Number(t)) ? Number(t) : Number.NaN, "TVA");
    if (Object.keys(change.avant).length) lignes.push(change);
  }
  return { lignes, fautes };
}

/** « 12 articles enregistrés. » ou, si rien n'a changé, ce qu'on peut faire. */
export function phraseGrille(r: { changes: number; barres_tombes: number }): string {
  const s = r.changes > 1 ? "s" : "";
  return `${r.changes} article${s} enregistré${s}.${r.barres_tombes ? ` ${r.barres_tombes} prix barré${r.barres_tombes > 1 ? "s" : ""} retiré${r.barres_tombes > 1 ? "s" : ""} : le nouveau prix ${r.barres_tombes > 1 ? "les" : "le"} rejoint.` : ""}`;
}

/** Une colonne copiée d'Excel, collée dans une case : une valeur par ligne, plusieurs colonnes séparées par des tabulations. */
export function collage(texte: string): string[][] | null {
  const lignes = texte.replace(/(\r\n|\r|\n)$/, "").split(/\r\n|\r|\n/);
  return lignes.length > 1 || texte.includes("\t") ? lignes.map((l) => l.split("\t").map((c) => c.trim())) : null;
}
