import { ROLES_EQUIPE } from "@/lib/console/equipe";
import type { Membre, Role } from "@/lib/console/session";

/* ============================================================================
   CE QUE CHAQUE RÔLE OUVRE dans le backoffice d'une boutique.

   La base fait autorité : elle refuse, fonction par fonction (migrations
   …_droits_des_roles et …_preparation_restreinte_etendue). Ici, le menu ne
   montre que ce qui s'ouvre, et une adresse tapée à la main ramène à
   « Aujourd'hui » avec un mot, plutôt qu'à une erreur.

   Trois rôles ont une liste d'écrans, tout le reste leur est fermé : la
   comptabilité, le magasin, et la préparation quand la boutique l'a limitée
   (réglage equipe.preparation_restreinte). Un écran ajouté demain leur est
   donc fermé tant qu'il n'est pas écrit ici, comme dans la base. Les autres
   rôles gardent leurs écrans : chacun a sa propre garde.
   ========================================================================== */

/** Qui suit l'argent (tableau de bord, encaissements, SkanFact) : la direction et la comptabilité. */
export const COMPTES: Role[] = ["proprietaire", "admin", "lecture", "comptable"];
/** Qui note un paiement rendu, un versement reçu (la lecture seule regarde). */
export const REGLER: Role[] = ["proprietaire", "admin", "comptable"];
/** Qui remet un colis au livreur ; qui le dit livré, remis, refusé ou revenu. */
export const EXPEDIER: Role[] = ["proprietaire", "admin", "preparateur", "vendeur"];
export const LIVRER: Role[] = ["proprietaire", "admin", "confirmateur", "preparateur", "vendeur"];
/** Qui envoie une vente à SkanFact ; qui écrit au nom de quelle société la facturer. */
export const FACTURER: Role[] = [...LIVRER, "comptable"];
export const NOMMER_FACTURE: Role[] = ["proprietaire", "admin", "confirmateur", "vendeur", "comptable"];

/** Les deux rôles venus avec les magasins (alpha, N022). */
export const ROLES_MAGASINS: Role[] = ["vendeur", "comptable"];

/** Les rôles que l'écran Équipe propose. Une boutique d'un seul lieu, dont personne ne porte ces deux rôles,
 *  garde sa liste d'avant (SkanEcom peut toujours les donner, depuis la console). */
export function rolesProposes(plusieursLieux: boolean, portes: string[]) {
  return ROLES_EQUIPE.filter((r) => plusieursLieux || !(ROLES_MAGASINS as string[]).includes(r.code) || portes.includes(r.code));
}

// La coquille, l'assistance, son compte : à toute l'équipe.
const COMMUNS = ["", "aujourdhui", "commandes", "assistance", "compte", "annonces", "entree", "palette", "veille"];
const ECRANS = {
  comptable: [...COMMUNS, "encaissements", "tableau", "skanfact", "export"],
  vendeur: [...COMMUNS, "bordereaux", "produits", "stock"],
  preparation: [...COMMUNS, "bordereaux", "produits", "stock", "sav"],
};
// Sous « Catalogue », l'organisation des rayons, des prix et des fiches n'est pas l'affaire du magasin.
const CATALOGUE_FERME = ["caracteristiques", "fournisseurs", "lot", "nouveau", "prix", "rayons", "referencement"];

export type Porteur = Pick<Membre, "role" | "restreint">;

/** L'écran d'une adresse du backoffice, s'il est fermé à ce membre (le nom qu'en donne AvisReserve) ; sinon null. */
export function ecranFerme(m: Porteur, chemin: string): string | null {
  const liste = m.role === "comptable" ? ECRANS.comptable : m.role === "vendeur" ? ECRANS.vendeur
    : m.role === "preparateur" && m.restreint ? ECRANS.preparation : null;
  if (!liste) return null;
  const [ecran = "", sous = ""] = chemin.split(/[?#]/)[0].replace(/^\/gestion\/[^/]+\/?/, "").split("/");
  if (!liste.includes(ecran)) return ecran;
  return m.role === "vendeur" && ecran === "produits" && CATALOGUE_FERME.includes(sous) ? "organisation" : null;
}
