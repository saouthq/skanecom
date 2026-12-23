/* ============================================================================
   « IL ME FAUT UNE FACTURE » — le reçu finit par « ne vaut pas facture », et
   rien ne disait où elle se fait : le commerçant l'apprenait en cherchant
   « facture » dans la recherche, puis dans l'abonnement (bêta, Slim S026).
   Ici, une phrase et un chemin, selon où en est la boutique. Pas de prix :
   il se dit avec SkanEcom.
   ========================================================================== */

/** Ce que gestion_skanfact_commande dit de la commande. */
export type EtatFacture = {
  actif: boolean;
  connecte: boolean;
  envois: { genre: string; etat: string; reponse?: { facture?: { numero?: string } } | null }[];
} | null;

export type OuFacture = { phrase: string; lien: { texte: string; href: string } | null };

/**
 * `ferme` : la formule qui ouvre les factures quand celle de la boutique ne les ouvre pas (gestion_formule) ;
 * null : aucune formule ne les ouvre ; undefined : elles sont ouvertes.
 * `direction` : le propriétaire ou un administrateur — les autres lisent la même phrase, sans le chemin.
 */
export function ouFaireLaFacture({ slug, numero, sf, ferme, direction }: {
  slug: string; numero: string; sf: EtatFacture; ferme: { nom: string } | null | undefined; direction: boolean;
}): OuFacture {
  const base = `/gestion/${slug}`;
  const faite = sf?.envois.find((e) => e.genre === "facture" && e.reponse?.facture?.numero)?.reponse?.facture?.numero;
  if (faite) return { phrase: `La facture ${faite} est dans SkanFact.`, lien: { texte: "Voir la commande", href: `${base}/commandes/${numero}` } };
  if (sf?.actif && sf.connecte) return { phrase: "La facture se fait depuis la commande, avec SkanFact.", lien: { texte: "Voir la commande", href: `${base}/commandes/${numero}` } };
  if (sf?.actif) {
    return { phrase: "Vos factures se font avec SkanFact, qu'il reste à relier à la boutique : chaque commande y devient une facture.",
      lien: direction ? { texte: "Relier SkanFact", href: `${base}/skanfact` } : null };
  }
  // Rien n'est relié : le client attend quand même sa facture aujourd'hui.
  const main = "Pour celle-ci, faites-la comme d'habitude : le reçu porte tout ce qu'il faut recopier.";
  if (ferme === undefined) {
    return { phrase: `Vos commandes peuvent devenir des factures toutes seules, avec SkanFact. ${main}`,
      lien: direction ? { texte: "Le demander à SkanEcom", href: demande(base) } : null };
  }
  if (ferme) {
    return { phrase: `Les factures automatiques, avec SkanFact, viennent avec la formule ${ferme.nom}. ${main}`,
      lien: direction ? { texte: "Voir la formule", href: `${base}/abonnement#droit-module.skanfact` } : null };
  }
  return { phrase: `Les factures automatiques, avec SkanFact, s'ouvrent sur demande. ${main}`,
    lien: direction ? { texte: "Le demander à SkanEcom", href: demande(base) } : null };
}

const demande = (base: string) =>
  `${base}/assistance/nouveau?${new URLSearchParams({ sujet: "Faire mes factures avec SkanFact", categorie: "abonnement", texte: "Bonjour, je voudrais que mes commandes deviennent des factures dans SkanFact. Comment fait-on ?" })}`;
