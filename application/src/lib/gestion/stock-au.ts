import type { ChoixLieu } from "@/lib/gestion/lieux";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LE STOCK À UNE DATE (…_stock_au.sql) — ce que rend gestion_stock_au : les
   pièces du commerçant au soir d'un jour passé, rayon par rayon, au prix
   d'achat moyen hors taxe de ce jour-là. La base remonte le journal ; ici, les
   jours qu'on demande et leurs mots.
   ========================================================================== */

export type StockAu = {
  /** `achats_reserves` : la boutique suit ses achats, sans les montrer à ce rôle (equipe.comptable_achats). */
  le: string; achats: boolean; achats_reserves?: boolean; lieux: ChoixLieu[] | null; lieu: { id: string; nom: string } | null;
  /** Le premier jour du journal du stock (null : pas encore de stock). */
  depuis: string | null;
  versions: number; pieces: number; a_vendre: number; promises: number; en_livraison: number;
  /** En millimes ; null quand le suivi des achats est coupé. */
  valeur_achat: number | null; valeur_vente: number;
  /** Versions sans prix d'achat ; versions dont il n'était pas encore noté (le premier noté ensuite, …_stock_au_premier_prix_connu). */
  sans_prix: number | null; prix_actuel: number | null;
  rayons: { nom: string; versions: number; pieces: number; valeur_achat: number | null; valeur_vente: number; sans_prix: number | null }[];
};

const JOUR = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const jourDe = (d: string) => new Date(`${d}T00:00:00Z`);
/** « 1er janvier 2027 », « 31 décembre 2026 ». */
export const nomDuJour = (d: string) => JOUR.format(jourDe(d)).replace(/^1 /, "1er ");

/** Le jour demandé s'il existe et n'est pas dans l'avenir ; sinon la fin du mois dernier. `aujourdhui` : AAAA-MM-JJ, à Tunis. */
export function jourDeStock(demande: string | undefined, aujourdhui: string): { le: string; choix: { le: string; libelle: string }[] } {
  const [an, mois] = aujourdhui.split("-").map(Number);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const finDuMois = iso(new Date(Date.UTC(an, mois - 1, 0)));
  const finDAnnee = `${an - 1}-12-31`;
  const valable = !!demande && /^20\d{2}-\d{2}-\d{2}$/.test(demande) && !Number.isNaN(jourDe(demande).getTime()) && iso(jourDe(demande)) === demande && demande <= aujourdhui;
  return {
    le: valable ? demande : finDuMois,
    choix: [...new Set([finDuMois, finDAnnee, aujourdhui])].map((le) => ({ le, libelle: le === aujourdhui ? "Aujourd'hui" : nomDuJour(le) })),
  };
}
