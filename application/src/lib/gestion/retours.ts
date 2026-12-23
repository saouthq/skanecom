/* Pourquoi une pièce livrée revient (public.commande_retours.raison) : les mêmes mots pour un retour, un échange et la
   demande du client. */
export const RAISONS_RETOUR: [string, string][] = [
  ["taille", "La taille ou le modèle ne va pas"],
  ["defaut", "Un défaut, une pièce abîmée"],
  ["erreur", "Ce n'est pas le bon article"],
  ["avis", "Le client a changé d'avis"],
  ["autre", "Autre"],
];
