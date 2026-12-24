/* ============================================================================
   « IL ME FAUT UNE FACTURE » — le reçu finit par « ne vaut pas facture », et
   rien ne disait où elle se fait (bêta, Slim S026). Dans toutes les formules,
   elle se fait depuis la commande (…_facture_simple) ; avec SkanFact, dans la
   plus haute, elle se fait toute seule. Une phrase et un chemin, pour le reçu.
   ========================================================================== */

/** Ce que gestion_skanfact_commande dit de la commande. */
export type EtatFacture = {
  actif: boolean;
  connecte: boolean;
  envois: { genre: string; etat: string; reponse?: { facture?: { numero?: string } } | null }[];
} | null;

/** Ce que gestion_facture_commande en dit : la facture faite ici, ou ce qui l'empêche. */
export type EtatFactureSimple = { en_cours: string | null; empechee: string | null } | null;

export type OuFacture = { phrase: string; lien: { texte: string; href: string } | null };

export function ouFaireLaFacture({ slug, numero, sf, simple }: { slug: string; numero: string; sf: EtatFacture; simple: EtatFactureSimple }): OuFacture {
  const commande = `/gestion/${slug}/commandes/${numero}`;
  const voir = { texte: "Voir la commande", href: commande };
  if (simple?.en_cours) return { phrase: `La facture ${simple.en_cours} est faite.`, lien: { texte: "L'ouvrir", href: `${commande}/facture/${simple.en_cours}` } };
  const faite = sf?.envois.find((e) => e.genre === "facture" && e.reponse?.facture?.numero)?.reponse?.facture?.numero;
  if (faite) return { phrase: `La facture ${faite} est dans SkanFact.`, lien: voir };
  switch (simple?.empechee) {
    case "skanfact_faite": return { phrase: "Sa facture est dans SkanFact.", lien: voir };
    case "skanfact": return { phrase: "La facture se fait depuis la commande, avec SkanFact.", lien: voir };
    case "statut": return { phrase: "Elle se fait depuis la commande, une fois confirmée.", lien: voir };
    case "echange": return { phrase: "Un échange au même prix n'en a pas : celle de la première commande reste bonne.", lien: voir };
    case "rembourse": case "rien": return { phrase: "Il n'y a rien à facturer : le client n'a rien payé, ou tout lui a été rendu.", lien: null };
    default: return { phrase: "Elle se fait depuis la commande.", lien: { texte: "Faire la facture", href: `${commande}#facture` } };
  }
}
