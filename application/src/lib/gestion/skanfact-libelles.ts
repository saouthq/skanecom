/* Les mots de la facturation SkanFact du commerçant, pour ses écrans (la
   page SkanFact, la fiche d'une commande). */

export const GENRES_SKANFACT: Record<"facture" | "paiement" | "retour", string> = {
  facture: "Facture",
  paiement: "Paiement à la livraison",
  retour: "Retour (avoir)",
};

/** Le nom d'un envoi : un chèque ou un virement reçu à échéance n'est pas « à la livraison », un avoir dont le client se sert non plus. */
export const nomEnvoi = (genre: "facture" | "paiement" | "retour", cle: string) =>
  genre !== "paiement" ? GENRES_SKANFACT[genre] : cle.startsWith("reglement-") ? "Règlement reçu" : cle === "avoir" ? "Réglé avec un avoir" : GENRES_SKANFACT.paiement;

/** Ce que SkanFact a enregistré d'un avoir qui règle une commande ; `reste` : ce qu'il ne sait pas reporter seul. */
export type AvoirRegle = { code: string; montant: string; reste?: { montant: string; raison: "servi" | "avant"; commande?: string; note_le?: string } };

export const GESTES_SKANFACT: Record<string, string> = {
  "ventes.boutique.facturer": "facturer les commandes de la boutique",
  "ventes.pieces.voir": "voir les pièces de vente",
};

/** Le lien vers l'écran de SkanFact d'une pièce (un chemin relatif que SkanFact a rendu), ou rien. */
export function ecranSkanFact(url: string | null, chemin: string | null | undefined): string | null {
  return url && chemin && /^\/(?!\/)/.test(chemin) ? `${url}${chemin}` : null;
}
