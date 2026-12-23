import { AXES_SANS_ALLURE } from "@/lib/photos";

/* ============================================================================
   LES MOTS DE TOUS LES JOURS — ce qui change d'une pièce à l'autre d'un même
   article. « Déclinaison », « axe », « combinaison » : une commerçante de
   l'alpha (23/12) n'en connaissait aucun. On dit ce qui change par son nom :
   « 3 tailles », « Diamètres » ; et « version » quand plusieurs choses
   changent à la fois (S noire, S rouge) ou quand on ne le sait pas.
   ========================================================================== */

/** « Taille » → « tailles », « Métal » → « métaux », « Coloris » → « coloris ». */
export function pluriel(label: string): string {
  const l = label.trim().toLowerCase();
  if (/[sxz]$/.test(l)) return l;
  return /al$/.test(l) ? l.replace(/al$/, "aux") : `${l}s`;
}

const NOMBRE = new Intl.NumberFormat("fr-FR");
/** « 3 010 », pas « 3010 » : un compte se lit par milliers. */
export const enNombre = (n: number): string => NOMBRE.format(n);

/** « 3 tailles », « 1 taille », « 6 versions » : le compte, par le nom de ce qui change. */
export function compteVersions(labels: string[], n: number): string {
  const seul = labels.length === 1 ? labels[0].trim().toLowerCase() : "version";
  return `${enNombre(n)} ${n > 1 ? pluriel(seul) : seul}`;
}

/** Le titre d'une partie : « Tailles et couleurs », « Diamètres », « Versions ». */
export function titreVersions(labels: string[]): string {
  // « Tailles et couleurs » se dit dans cet ordre, quel que soit celui de la fiche.
  const noms = [...new Set(labels.map((l) => l.trim()).filter(Boolean))]
    .sort((a, b) => Number(AXES_SANS_ALLURE.test(b.toLowerCase())) - Number(AXES_SANS_ALLURE.test(a.toLowerCase())))
    .map(pluriel);
  if (!noms.length) return "Versions";
  const texte = noms.length === 1 ? noms[0] : `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

export type CaseStock = { cle: string; libelle: string };
export type GroupeStock = { titre: string | null; cases: CaseStock[] };

/** Les cases du stock, rangées comme on compte : les tailles côte à côte, une rangée par couleur.
 *  `valeurs` d'une pièce : ses valeurs dans l'ordre des axes. */
export function groupesDeStock(labels: string[], pieces: { cle: string; valeurs: string[] }[]): GroupeStock[] {
  if (!labels.length) return [{ titre: null, cases: pieces.map((p) => ({ cle: p.cle, libelle: "Pièces" })) }];
  const trouve = labels.findIndex((l) => AXES_SANS_ALLURE.test(l.toLowerCase()));
  const colonne = trouve >= 0 ? trouve : labels.length - 1;
  const groupes = new Map<string, CaseStock[]>();
  for (const p of pieces) {
    const titre = p.valeurs.filter((_, i) => i !== colonne).join(" · ");
    if (!groupes.has(titre)) groupes.set(titre, []);
    groupes.get(titre)!.push({ cle: p.cle, libelle: p.valeurs[colonne] ?? "" });
  }
  return [...groupes.entries()].map(([titre, cases]) => ({ titre: titre || null, cases }));
}
