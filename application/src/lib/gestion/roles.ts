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
   (réglage equipe.preparation_restreinte). Un écran ajouté demain doit être
   rangé ici, ouvert ou fermé (tests/unitaires/gestion-18-roles le réclame) ;
   d'ici là, la base le leur refuse. Les autres rôles gardent leurs écrans :
   chacun a sa propre garde.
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

/** Qui peut ne travailler qu'à un lieu (la direction, la comptabilité et la lecture suivent toute la boutique). */
export const DEXECUTION: string[] = ["confirmateur", "preparateur", "vendeur"];

/** Les lieux où ce membre bouge le stock : le sien, s'il ne travaille qu'à un ; sinon tous. */
export function lieuxDuMembre<L extends { id: string }>(m: Pick<Membre, "lieu_id">, lieux: L[]): L[] {
  return m.lieu_id ? lieux.filter((l) => l.id === m.lieu_id) : lieux;
}

/** Le lieu envoyé avec un rôle, comme la base l'attend : null, on n'y touche pas ; vide, tous les lieux. */
export function lieuEnvoye(f: FormData): string | null {
  return f.has("lieu") ? String(f.get("lieu")).trim() : null;
}

/** Les deux rôles venus avec les magasins (alpha, N022). */
export const ROLES_MAGASINS: Role[] = ["vendeur", "comptable"];

/** Les rôles que l'écran Équipe propose. Une boutique d'un seul lieu, dont personne ne porte ces deux rôles,
 *  garde sa liste d'avant (SkanEcom peut toujours les donner, depuis la console). */
export function rolesProposes(plusieursLieux: boolean, portes: string[]) {
  return ROLES_EQUIPE.filter((r) => plusieursLieux || !(ROLES_MAGASINS as string[]).includes(r.code) || portes.includes(r.code));
}

// La coquille, l'assistance, son compte : à toute l'équipe.
const COMMUNS = ["", "aujourdhui", "commandes", "assistance", "compte", "annonces", "entree", "palette", "veille", "voir"];
const ECRANS = {
  comptable: [...COMMUNS, "encaissements", "tableau", "skanfact", "export"],
  vendeur: [...COMMUNS, "bordereaux", "produits", "stock"],
  preparation: [...COMMUNS, "bordereaux", "produits", "stock", "sav"],
};
// Ceux qui se ferment, sous le nom qu'en donne AvisReserve ; une adresse qui n'existe pas reste « introuvable ».
const FERMES = ["abonnement", "apparence", "avis", "bordereaux", "clients", "conditions", "demandes", "devis", "encaissements", "equipe", "export",
  "google", "lettre", "marges", "paniers", "produits", "promotions", "reassort", "reglages", "sav", "skanfact", "stock", "tableau", "visites"];
// Les anciennes adresses de l'éditeur de la vitrine.
const ANCIENS: Record<string, string> = { accueil: "apparence", pages: "apparence" };

// Sous « Catalogue », le magasin a la liste, les fiches, la réception et les arrivages ; créer, importer,
// ranger les rayons ou changer les prix n'est pas son affaire.
const CATALOGUE_DU_MAGASIN = /^($|code$|reception$|arrivages$|[0-9a-f]{8}-[0-9a-f-]{27}$)/i;

export type Porteur = Pick<Membre, "role" | "restreint">;

/** L'écran d'une adresse du backoffice, s'il est fermé à ce membre (le nom qu'en donne AvisReserve) ; sinon null. */
export function ecranFerme(m: Porteur, chemin: string): string | null {
  const liste = m.role === "comptable" ? ECRANS.comptable : m.role === "vendeur" ? ECRANS.vendeur
    : m.role === "preparateur" && m.restreint ? ECRANS.preparation : null;
  if (!liste) return null;
  const [ecran = "", sous = ""] = chemin.split(/[?#]/)[0].replace(/^\/gestion\/[^/]+\/?/, "").split("/");
  const nom = ANCIENS[ecran] ?? ecran;
  if (!liste.includes(nom)) return FERMES.includes(nom) ? nom : null;
  return m.role === "vendeur" && ecran === "produits" && !CATALOGUE_DU_MAGASIN.test(sous) ? "organisation" : null;
}
