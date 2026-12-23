import type { ChoixLieu } from "@/lib/gestion/lieux";

/* ============================================================================
   ENTRE MAGASINS (…_envois_entre_magasins.sql) — une commande de Gabès dont des
   pièces sont à Sfax : Sfax les envoie, Gabès les reçoit, et la commande n'est
   « prête » qu'à ce moment-là. Les formes que rendent gestion_envois et
   gestion_envois_etat, et leurs phrases. À un seul lieu, rien de tout cela.
   ========================================================================== */

/** Un article, tel qu'on le cherche sur l'étagère. */
export type ArticleAPrendre = { variante_id: string; nom: string; libelle: string | null; sku: string | null; photo: string | null };

/** Ce qui va d'un lieu à un autre ; `ici` : la personne agit pour ce bout du trajet. */
type Trajet<L> = { de: ChoixLieu; vers: ChoixLieu; ici: boolean; pieces: number; lignes: (ArticleAPrendre & { numero: string; quantite: number; retrait: boolean; visible: boolean } & L)[] };
export type TrajetAEnvoyer = Trajet<{ confirmee_le: string | null }>;
export type TrajetEnRoute = Trajet<{ envoi_id: string; envoye_le: string; envoye_par: string | null; /** Commande close entre-temps : à ranger en rayon. */ en_rayon: boolean }>;
export type PieceRecue = ArticleAPrendre & { envoi_id: string; numero: string; quantite: number; recu_le: string; recu_par: string | null; de: string; vers: string; defaisable: boolean; visible: boolean };

export type Envois = { actif: boolean; lieux: ChoixLieu[] | null; a_envoyer: TrajetAEnvoyer[]; en_route: TrajetEnRoute[]; recus: PieceRecue[] };

/** Le compte du jour : ce que j'ai à envoyer (et vers où), ce que j'ai à recevoir, ce que j'attends encore. */
export type EtatEnvois = { a_envoyer: number; vers: string[] | null; a_recevoir: number; attendues: number };

/** Ce qu'une commande attend d'un autre lieu (la fiche). */
export type PieceAttendue = ArticleAPrendre & { quantite: number; lieu: string; en_route: boolean; envoye_le: string | null };

const pieces = (n: number) => `${n} pièce${n > 1 ? "s" : ""}`;
/** « Magasin Gabès », « Magasin Gabès et Dépôt », « A, B et C ». */
const enumere = (noms: string[]) => (noms.length < 2 ? (noms[0] ?? "") : `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`);

/** Le rappel des listes et d'« Aujourd'hui » : une phrase par chose à faire ; vide, rien à dire. */
export function rappelEnvois(e: EtatEnvois | null): { cle: "envoyer" | "recevoir"; nombre: number; texte: string }[] {
  if (!e) return [];
  return [
    ...(e.a_envoyer ? [{ cle: "envoyer" as const, nombre: e.a_envoyer, texte: `${pieces(e.a_envoyer)} à envoyer à ${enumere(e.vers ?? []) || "un autre magasin"}` }] : []),
    ...(e.a_recevoir ? [{ cle: "recevoir" as const, nombre: e.a_recevoir, texte: `${pieces(e.a_recevoir)} en route : à recevoir à l'arrivée` }] : []),
  ];
}

/** « 2 pièces à Magasin Sfax, 1 en route » : ce qui manque à une commande pour être prête. */
export function ceQuiManque(l: PieceAttendue[]): string {
  const parLieu = new Map<string, number>();
  let route = 0;
  for (const p of l) if (p.en_route) route += p.quantite; else parLieu.set(p.lieu, (parLieu.get(p.lieu) ?? 0) + p.quantite);
  return [...[...parLieu].map(([lieu, n]) => `${pieces(n)} à ${lieu}`), ...(route ? [parLieu.size ? `${route} en route` : `${pieces(route)} en route`] : [])].join(", ");
}

/** La case cochée de l'écran (« KHE-2026-00006|<variante> ») → ce que la base attend ; null si elle est illisible. */
export function pieceCochee(valeur: string): { numero: string; variante_id: string } | null {
  const [numero = "", variante_id = "", reste] = valeur.split("|");
  return reste === undefined && /^[A-Z0-9-]{3,40}$/.test(numero) && /^[0-9a-f-]{36}$/.test(variante_id) ? { numero, variante_id } : null;
}

export const bilanEnvoi = (r: { pieces: number; deja: number; vers: string[] }): string =>
  r.pieces
    ? `${pieces(r.pieces)} en route vers ${enumere(r.vers)}.${r.deja ? " Le reste était déjà envoyé, ou la commande a changé." : ""}`
    : "Rien de plus à envoyer : ces pièces sont déjà en route, ou leur commande a changé.";

export const bilanReception = (r: { pieces: number; completes: string[] }): string =>
  r.pieces
    ? `${pieces(r.pieces)} reçue${r.pieces > 1 ? "s" : ""}.${r.completes.length ? ` ${r.completes.length > 1 ? "Complètes" : "Complète"}, à préparer : ${r.completes.join(", ")}.` : ""}`
    : "Déjà reçues : rien de plus à noter.";
