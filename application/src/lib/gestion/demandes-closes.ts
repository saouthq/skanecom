import { partieDuCompte, redemandee } from "@/lib/suites";

/* ============================================================================
   UNE DEMANDE CLOSE, SUR LA FICHE — son titre et sa fin disent la même chose.
   Une demande se clôt aussi toute seule : le colis arrivé, le retard dit n'a
   plus d'objet (private.demandes_servies). Le titre disait « classé », et la
   ligne juste en dessous « répondu par Hichem », qui n'avait rien écrit.
   ========================================================================== */

export type GenreDemande = "relance" | "non_recue" | "retard" | "echange" | "message" | "correction" | "a_corriger" | "a_annuler" | "plus_voulue" | "boutique";
export type DemandeClose = {
  id: string; genre: GenreDemande; message: string | null; traitee_le: string | null; cree_le: string;
  issue: "acceptee" | "refusee" | "retiree" | null; reponse: string | null; voie: "compte" | "suivi" | null;
};

/** Demandé au suivi sans compte : un geste l'applique, une fois le client rappelé (public.gestion_appliquer_demande). */
export const aAppliquer = (g: GenreDemande) => g === "a_corriger" || g === "a_annuler";
/** Un message, une correction : les lire suffit, y répondre est facultatif (public.gestion_demande_vue). */
export const aLire = (g: GenreDemande) => g === "message" || g === "correction" || aAppliquer(g);

const DITE: Record<GenreDemande, string> = {
  relance: "Relance du client", non_recue: "Colis dit non reçu", retard: "Colis dit en retard", plus_voulue: "« Je n'en veux plus »", echange: "Échange demandé",
  message: "Message du client", correction: "Correction faite par le client", a_corriger: "Correction demandée au suivi", a_annuler: "Annulation demandée au suivi", boutique: "Vous lui avez écrit",
};
const DITE_AU_SUIVI: Partial<Record<GenreDemande, string>> = {
  relance: "Relance faite au suivi, sans se connecter", non_recue: "Colis dit non reçu au suivi, sans se connecter", retard: "Colis dit en retard au suivi, sans se connecter",
  plus_voulue: "« Je n'en veux plus », dit au suivi, sans se connecter", echange: "Échange demandé au suivi, sans se connecter", message: "Message laissé au suivi, sans se connecter",
};
const RETIREE: Partial<Record<GenreDemande, string>> = {
  plus_voulue: "Il n'en voulait plus : il a changé d'avis, il la garde", a_annuler: "Annulation demandée, puis retirée : il garde sa commande", a_corriger: "Correction demandée, puis retirée : ne corrigez rien", echange: "Échange demandé, puis retiré : il garde sa pièce",
};
/** Redemandée ensuite : « ne corrigez rien » contredirait la correction qui attend juste au-dessus. */
const REDEMANDEE: Partial<Record<GenreDemande, string>> = {
  plus_voulue: "« Je n'en veux plus » : dit, retiré, puis redit", a_annuler: "Annulation demandée, puis retirée, puis redemandée", a_corriger: "Correction demandée, puis retirée, puis redemandée", echange: "Échange demandé, puis retiré, puis redemandé",
};

const FEMININ: ReadonlySet<GenreDemande> = new Set<GenreDemande>(["relance", "correction", "a_corriger", "a_annuler"]);

/** Comment elle s'est close, en un mot : « répondu » seulement si quelqu'un a écrit. */
export const finDe = (d: DemandeClose): string => (d.issue === "retiree" ? "retiré"
  : d.reponse ? "répondu"
  : aAppliquer(d.genre) ? (d.issue === "acceptee" ? (d.genre === "a_corriger" ? "appliqué" : "fait") : "classé")
  : d.genre === "echange" && d.issue ? (d.issue === "acceptee" ? "accepté" : "refusé")
  : d.genre === "relance" ? "réglé" : aLire(d.genre) ? "vu" : "classé");

/** « Colis dit en retard : classé », « Message du client : vous avez répondu ». */
export const titreFait = (d: DemandeClose, toutes: DemandeClose[]): string => {
  if (d.issue === "retiree") return (redemandee(d, toutes) ? REDEMANDEE : RETIREE)[d.genre] ?? "Demande retirée";
  if (d.genre === "boutique") return DITE.boutique;
  const fin = finDe(d);
  return `${(d.voie === "suivi" ? DITE_AU_SUIVI[d.genre] : undefined) ?? DITE[d.genre]} : ${fin === "répondu" ? "vous avez répondu" : `${fin}${FEMININ.has(d.genre) ? "e" : ""}`}`;
};

/** « Écrit au suivi, rien ne prouve que c'était lui » : en entier une seule fois par fiche, sur la première demande qui
 *  attend encore (à défaut, la première). Les autres le disent dans leur titre. */
export function celleQuiLExplique(toutes: DemandeClose[]): string | null {
  const concernees = toutes.filter((d) => d.voie === "suivi" && d.issue !== "retiree" && !(aAppliquer(d.genre) && !d.traitee_le) && !partieDuCompte(d));
  return (concernees.find((d) => !d.traitee_le) ?? concernees[0])?.id ?? null;
}
