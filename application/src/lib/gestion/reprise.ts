import type { ColisTournee } from "./tournee";
import { piecesEnClair, type PieceEchange } from "./echange";

/* ============================================================================
   LA REPRISE CHEZ LE CLIENT (…_reprise.sql ; bêta, Slim S031, Hajer H032) — le
   livreur va chercher une pièce sans en porter une autre, et rend l'argent si
   la boutique le lui a confié. Rien ne bouge en stock ni dans les chiffres :
   c'est le retour, enregistré à l'arrivée de la pièce, qui le fait.
   ========================================================================== */

/** Une reprise à faire, telle que la base la lit (public.gestion_reprises). */
export type Reprise = {
  numero: string; cree_le: string; raison: string; a_rendre_millimes: number; consigne: string | null; auteur: string | null;
  pieces: (PieceEchange & { ligne_id: string; sku: string | null })[];
  nom: string; telephone: string; commande_par: { nom: string; telephone: string } | null;
  ligne1: string; ligne2: string | null; ville: string; gouvernorat: string | null; code_postal: string | null;
};

/** La reprise dans la tournée du livreur : une visite, aucun colis. */
export const repriseEnTournee = (r: Reprise): ColisTournee => ({
  numero: r.numero, nom: r.nom, telephone: r.telephone, ligne1: r.ligne1, ligne2: r.ligne2, code_postal: r.code_postal, ville: r.ville, gouvernorat: r.gouvernorat,
  note_client: null, consigne: r.consigne, commande_par: r.commande_par, statut_paiement: "en_attente", total: 0,
  reprise: true, a_reprendre: piecesEnClair(r.pieces), a_rendre: r.a_rendre_millimes,
});

const MESSAGES: Record<string, string> = {
  role: "Envoyer reprendre une pièce revient à qui saisit les commandes : la direction, les appels ou le magasin.",
  lignes: "Indiquez au moins une pièce à reprendre.",
  raison: "Dites pourquoi la pièce revient.",
  consigne: "Le mot pour le livreur compte 200 caractères au plus.",
  change: "La commande a changé entre-temps : rechargez la fiche avant de recommencer.",
};
/** Un refus de la base, dit pour l'équipe ; sans phrase à nous, celle de la base (elle nomme la pièce ou la somme). */
export const messageReprise = (indice: string | undefined, message: string): string =>
  (indice && MESSAGES[indice]) || message || "La reprise n'a pas pu être enregistrée. Réessayez dans un instant.";
