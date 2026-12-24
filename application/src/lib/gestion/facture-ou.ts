import { typographie } from "@/lib/typographie";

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

/** `peutFaire` : ce membre fait les factures (en lecture seule, non) ; `peutRelier` : il reconnecte SkanFact. */
export function ouFaireLaFacture({ slug, numero, sf, simple, peutFaire = true, peutRelier = true }: {
  slug: string; numero: string; sf: EtatFacture; simple: EtatFactureSimple; peutFaire?: boolean; peutRelier?: boolean;
}): OuFacture {
  const commande = `/gestion/${slug}/commandes/${numero}`;
  const voir = { texte: "Voir la commande", href: commande };
  if (simple?.en_cours) return { phrase: `La facture ${simple.en_cours} est faite.`, lien: { texte: "L'ouvrir", href: `${commande}/facture/${simple.en_cours}` } };
  const faite = sf?.envois.find((e) => e.genre === "facture" && e.reponse?.facture?.numero)?.reponse?.facture?.numero;
  if (faite) return { phrase: `La facture ${faite} est dans SkanFact.`, lien: voir };
  switch (simple?.empechee) {
    case "skanfact_faite": return { phrase: "Sa facture est dans SkanFact.", lien: voir };
    case "skanfact":
      // Sa clé a expiré, ou SkanFact l'a retirée : sur la commande, il n'y a rien à toucher (facture simple relue, 24/12).
      if (sf && !sf.connecte) {
        return peutRelier
          ? { phrase: "Vos factures se font dans SkanFact, qui est coupé : reconnectez-le.", lien: { texte: "Ouvrir SkanFact", href: `/gestion/${slug}/skanfact` } }
          : { phrase: "Vos factures se font dans SkanFact, qui est coupé : la direction le reconnecte.", lien: null };
      }
      return { phrase: "La facture se fait depuis la commande, avec SkanFact.", lien: voir };
    case "statut": return { phrase: "Elle se fait depuis la commande, une fois confirmée.", lien: voir };
    case "echange": return { phrase: "Rien n'a été payé en plus sur cet échange : il ne se facture pas. Tout se lit sur la première commande.", lien: voir };
    case "rembourse": case "rien": return { phrase: "Il n'y a rien à facturer : le client n'a rien payé, ou tout lui a été rendu.", lien: null };
    default:
      if (!peutFaire) return { phrase: "Pas encore faite : la direction ou l'équipe qui vend la fait depuis la commande.", lien: voir };
      return { phrase: "Elle se fait depuis la commande.", lien: { texte: "Faire la facture", href: `${commande}#facture` } };
  }
}

/* Ce qu'on change après la facture faite ici : elle est figée. L'écran conseillait d'annuler la commande et de la
   ressaisir, alors qu'un avoir sur la facture suffit ; et pour le paiement, il ne disait rien (facture simple relue,
   24/12). `peutAnnuler` : la direction et la comptabilité, seules à faire cet avoir. */

/** Les articles, l'adresse, le nom : ils ne changent qu'une fois la facture annulée. */
export const factureDAbord = (facture: string, peutAnnuler: boolean) => typographie(peutAnnuler
  ? `Déjà facturée : pour corriger, annulez d'abord la ${facture} dans la carte Facture.`
  : `Déjà facturée : pour corriger, demandez à la direction ou à la comptabilité d'annuler d'abord la ${facture}.`);

/** Le paiement change, la facture non : `quoi` dit ce qu'elle garde (« l'ancien moyen de paiement »). */
export const factureGarde = (facture: string, quoi: string, peutAnnuler: boolean) => typographie(
  `La facture ${facture} garde ${quoi} : si le client en a besoin, ${peutAnnuler ? "annulez-la et refaites-la" : "la direction ou la comptabilité l'annule, puis vous la refaites"}.`);
