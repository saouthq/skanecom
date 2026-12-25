import type { ChoixLieu } from "@/lib/gestion/lieux";
import { formateMontant } from "@/lib/prix";

/* ============================================================================
   LA CAISSE DU MOIS (…_caisse_du_mois.sql) — ce que rend gestion_caisse_periode :
   chaque magasin, chaque jour où il s'y est passé quelque chose. La base calcule
   tout, en millimes ; ici, les colonnes utiles et les mots.
   ========================================================================== */

type Sommes = { especes: number; reglements: number; rendu: number; dans_la_caisse: number; carte: number; carte_rendue: number; cheque: number; virement: number };
/** Une caisse ; sans id ni nom, la seule de la boutique (ou un argent rendu sans dire d'où). */
export type CaisseDuMois = Sommes & { id: string | null; nom: string | null; ventes: number; retraits: number };
export type JourDuMois = Sommes & { id: string | null; nom: string | null; jour: string };
export type CaissePeriode = { du: string; au: string; lieux: ChoixLieu[] | null; caisses: CaisseDuMois[]; jours: JourDuMois[] };

export type CleMoyen = "dans_la_caisse" | "carte" | "cheque" | "virement";
const MOYENS: { cle: CleMoyen; titre: string }[] = [
  { cle: "dans_la_caisse", titre: "Espèces" }, { cle: "carte", titre: "Carte" }, { cle: "cheque", titre: "Chèque" }, { cle: "virement", titre: "Virement" },
];
/** Le montant d'une colonne : ce qui est entré moins ce qui est ressorti, pour la carte comme pour les espèces. Côte à côte,
 *  les espèces étaient en net et la carte en brut : 289,000 à Gabès, un jour où 281,100 étaient repartis sur la carte
 *  (alpha, Mourad N107). Le tableur garde les deux nombres, chacun dans sa colonne. */
export const montantDe = (j: Pick<Sommes, CleMoyen | "carte_rendue">, cle: CleMoyen): number => (cle === "carte" ? j.carte - j.carte_rendue : j[cle]);
/** Les colonnes d'un magasin : les espèces toujours ; la carte, le chèque, le virement quand il s'en est servi, même
 *  seulement pour rendre. */
export const colonnesDeCaisse = (c: Pick<Sommes, CleMoyen | "carte_rendue">): { cle: CleMoyen; titre: string }[] =>
  MOYENS.filter((m) => m.cle === "dans_la_caisse" || c[m.cle] > 0 || (m.cle === "carte" && c.carte_rendue > 0));

/** Ce qui fait les espèces d'un jour quand ce n'est pas tout simple : « 320,400 reçus et 290,900 rendus en espèces » ; ce qui
 *  est ressorti sur des cartes ; et un jour à 0,000, une commande remise à un professionnel qui règle plus tard, dit
 *  pourquoi. Un jour où l'on n'a fait que vendre : rien à ajouter. */
export function detailDuJour(j: Omit<Sommes, "dans_la_caisse">): string | null {
  if (!(j.especes || j.reglements || j.rendu || j.carte || j.carte_rendue || j.cheque || j.virement)) return "remis sans rien encaisser : déjà payé, ou à régler plus tard";
  const recus = `${formateMontant(j.especes + j.reglements)} reçus`;
  const dits = [
    j.reglements ? `${recus} en espèces, dont ${formateMontant(j.reglements)} payés avant ou après la remise${j.rendu ? ` ; ${formateMontant(j.rendu)} rendus` : ""}`
      : j.rendu ? `${recus} et ${formateMontant(j.rendu)} rendus en espèces` : "",
    !j.carte_rendue ? "" : j.carte ? `${formateMontant(j.carte)} reçus et ${formateMontant(j.carte_rendue)} rendus par carte` : `${formateMontant(j.carte_rendue)} rendus sur des cartes`,
  ].filter(Boolean);
  return dits.length ? dits.join(" ; ") : null;
}

/** « 5 ventes et 2 retraits » ; rien vendu ni retiré (un argent rendu, seulement) : null. */
export function ventesEtRetraits(c: { ventes: number; retraits: number }): string | null {
  const n = (k: number, quoi: string) => (k ? `${k} ${quoi}${k > 1 ? "s" : ""}` : "");
  return [n(c.ventes, "vente"), n(c.retraits, "retrait")].filter(Boolean).join(" et ") || null;
}
