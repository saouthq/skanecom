import { jourPrevu } from "./catalogue";
import { prenomDe, type CommandeSuivie } from "./commande";
import { t } from "./i18n";
import { retardDe } from "./livraison";
import { formatePrix } from "./prix";
import { direReglement, ouEnEstSaCommande, resteDe, resteEtDate } from "./reglement";
import { jourDit, phraseEtat, phraseJePaie, statutDit } from "./suites";

/* ============================================================================
   CE QUE DIT LA PAGE DE FIN DE COMMANDE — son étiquette, son titre, le
   paiement, la suite. Elle s'ouvre encore trente jours après l'achat (le
   cookie de /commande/passer) : une commande partie, livrée ou annulée s'y
   raconte comme au suivi (lib/suites.ts, phraseEtat), jamais « la boutique
   prépare votre colis », ni « réessayer le paiement » d'une commande finie.
   ========================================================================== */

export type Etape = { titre: string; texte: string; fait: boolean };

/** Le paiement en ligne de la commande (public.vitrine_paiement, migration …_konnect). */
export type EtatPaiement = {
  mode_paiement: string; statut_paiement: string; total_millimes: number; cod_actif: boolean; konnect_pret: boolean;
  paiement: { reference: string; adresse: string | null; statut: string } | null;
};

/** Le bloc du paiement ; `gestes` : ce qu'il peut encore faire. `payer` : la page Konnect qui l'attend ; `autrement` : payer à la remise. */
export type BlocPaiement = { texte: string; ok: boolean; gestes: { payer: string | null; autrement: string | null } | null };

export type PageDeFin = {
  etiquette: string;
  /** Une coche devant « Annulée » dirait le contraire. */
  coche: boolean;
  titre: string;
  chapo: string;
  /** Livrée, revenue ou annulée : plus de suite à attendre, on dit où elle en est. */
  finie: boolean;
  etat: string | null;
  /** Où la relire, une fois finie : son compte, ou le suivi par numéro. */
  relire: string;
  paiement: BlocPaiement | null;
  suite: Etape[];
};

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function pageDeFin(c: CommandeSuivie, p: EtatPaiement | null, x: {
  /** La boutique appelle pour confirmer, et le numéro qu'elle appelle, tel qu'il se montre. */
  rappel: boolean; telephone: string;
  /** « 2 à 4 jours ouvrés » ; « Prête sous 24 h » ; ce que la boutique dit de l'ouverture du colis. */
  delai?: string; pret: string; colis: string | null;
  /** Le compte est obligatoire dans cette boutique. */
  auCompte: boolean;
  /** `?paiement=` au retour : « indisponible », « livraison ». */
  retour?: string;
}): PageDeFin {
  const total = formatePrix(c.total_millimes);
  const retrait = c.mode_livraison === "retrait";
  const aConfirmer = c.statut === "recue" || c.statut === "a_arbitrer";
  // Pas encore partie : c'est là qu'un paiement se refait, ou se change.
  const enCours = aConfirmer || c.statut === "confirmee";
  const finie = ["livree", "refusee", "annulee"].includes(c.statut);
  // Ce n'est pas l'acheteur qui ouvre la porte.
  const autre = Boolean(c.livraison.nom) && !retrait;
  const enLigne = p?.mode_paiement === "konnect";
  const payee = enLigne && p.statut_paiement === "paye";
  const remboursee = enLigne && p.statut_paiement === "rembourse";
  const enAttente = enLigne && !payee && !remboursee && p.paiement?.statut === "en_attente";
  // Le paiement, relu chez Konnect à l'instant, passe devant ce que la base en savait. Une base d'avant n'envoie pas `etat`.
  const etat = c.etat ? phraseEtat(p ? { ...c.etat, payee_en_ligne: payee } : c.etat) : null;
  // « En route » quand le compte et le suivi disaient « il est en retard » (alpha, clients N082) : la même phrase qu'eux.
  const jourPasse = retardDe(c.prevue);
  const enRetard = jourPasse ? t.compte.enRetard[c.statut]?.(jourPasse) ?? null : null;

  const paiementRate = enAttente ? t.commande.paiementAttente : enCours ? t.commande.paiementEchoue : t.commande.paiementNonAbouti;
  const ailleurs = autre ? { indisponible: t.recoit.paiementIndisponible, note: t.recoit.paieNote }
    : retrait ? { indisponible: t.commande.paiementIndisponibleRetrait, note: t.commande.paiementAuRetraitNote }
    : { indisponible: t.commande.paiementIndisponible, note: t.commande.paiementALaLivraisonNote };
  const paiement: BlocPaiement | null = finie ? null
    : payee ? { texte: (retrait ? t.commande.paiementRecuRetrait : t.commande.paiementRecu)(total), ok: true, gestes: null }
    : remboursee ? { texte: t.compte.argent.rembourse, ok: true, gestes: null }
    : enLigne ? { texte: !enAttente && enCours && x.retour === "indisponible" ? t.commande.paiementIndisponibleSeul : paiementRate, ok: false,
        gestes: enCours ? { payer: enAttente ? p.paiement?.adresse ?? null : null, autrement: !p.cod_actif ? null : retrait ? t.commande.payerAuRetrait : t.commande.payerALaLivraison } : null }
    // Convenu avec la boutique : « La suite » dit comment il règle, rien ne se paie à la remise.
    : !enCours || c.reglement ? null
    : x.retour === "indisponible" ? { texte: ailleurs.indisponible, ok: false, gestes: null }
    : x.retour === "livraison" ? { texte: ailleurs.note(total), ok: true, gestes: null }
    : null;

  return {
    etiquette: aConfirmer ? t.commande.merciEtiquette : c.statut === "confirmee" ? t.commande.merciEtiquetteConfirmee : statutDit({ ...c, refus_origine: c.etat?.refus_origine }),
    coche: c.statut !== "refusee" && c.statut !== "annulee",
    titre: c.statut === "annulee" ? t.commande.finAnnulee : c.statut === "refusee" ? (retrait ? t.commande.finNonRetiree : t.commande.finNonLivree) : t.commande.merciTitre(prenomDe(c.contact.nom)),
    chapo: finie ? t.commande.finNumero(c.numero, jourDit(c.cree_le)) : t.commande.merciNumero(c.numero),
    finie,
    etat: [etat ?? (remboursee ? t.compte.argent.rembourse : null), c.statut === "livree" ? resteEtDate(c.reglement, c.total_millimes, formatePrix) : null].filter(Boolean).join(" ") || null,
    relire: c.etat?.compte ?? x.auCompte ? "/compte#commandes" : "/suivi",
    paiement,
    suite: finie ? [] : etapes(),
  };

  function etapes(): Etape[] {
    // Convenu avec un client professionnel, payée ou rendue : ni le livreur ni le comptoir n'encaisse.
    const rienALaRemise = payee || Boolean(c.reglement);
    // Un cadeau qu'il veut payer lui-même : rien n'est encore payé, et la porte ne paiera pas (…_c_est_moi_qui_paie).
    const luiPaie = Boolean(c.cadeau_je_paie) && enCours && !enLigne && !rienALaRemise;
    const aLaRemise: Etape | null = luiPaie ? { titre: t.commande.suiteRemise, texte: t.cadeau.suiteJePaieRemise, fait: false } : rienALaRemise
      ? { titre: retrait ? t.commande.suiteRemiseRetrait : t.commande.suiteRemise, texte: retrait ? t.commande.suitePayeeTexteRetrait : autre ? t.recoit.suitePayee : t.commande.suitePayeeTexte, fait: false }
      : retrait ? { titre: t.commande.suiteRetrait, texte: c.total_millimes === 0 ? t.commande.suiteRetraitRien : t.commande.suiteRetraitTexte(total), fait: false }
      : enLigne ? null
      : { titre: t.commande.suiteLivraison, fait: false,
          texte: c.total_millimes === 0 ? (autre ? t.recoit.suiteRien : t.commande.suiteLivraisonRien) : autre ? t.recoit.suitePaie(total) : t.commande.suiteLivraisonTexte(total, x.colis) };
    // Partie, ou prête au magasin : c'est fait, et la phrase est celle du suivi.
    const preparation: Etape = !enCours
      ? { titre: statutDit(c), texte: [enRetard, etat ?? (retrait ? t.compte.etatRetrait : t.compte.etat)[c.statut] ?? ""].filter(Boolean).join(" "), fait: true }
      : retrait
        ? { titre: t.commande.suitePreparation, texte: (c.attend_pieces ? t.commande.suitePreparationTexteArrivage : aConfirmer ? t.commande.suitePreparationTexte : t.commande.suitePreparationTexteConfirmee)(x.pret), fait: false }
        // Confirmée d'office (réglage) : elle n'attend plus de confirmation.
        : enRetard ? { titre: t.commande.suiteExpedition, texte: enRetard, fait: false }
        : { titre: t.commande.suiteExpedition, texte: (c.attend_pieces ? t.commande.suiteExpeditionTexteArrivage : aConfirmer ? t.commande.suiteExpeditionTexte : t.commande.suiteExpeditionTexteConfirmee)(x.delai), fait: false };
    const r = c.reglement;
    return [
      { titre: t.commande.suiteRecue, texte: retrait ? t.commande.suiteRecueTexteRetrait : t.commande.suiteRecueTexte, fait: true },
      payee ? { titre: t.commande.suitePayee, texte: t.commande.suitePayeeFaite(total), fait: true } : null,
      x.rappel && aConfirmer ? { titre: t.commande.suiteAppel, texte: (retrait ? t.commande.suiteAppelTexteRetrait : t.commande.suiteAppelTexte)(x.telephone), fait: false } : null,
      // Une précommande : elle attend son arrivage avant de partir (migration 88).
      c.attend_pieces && enCours ? { titre: t.precommande.suiteTitre, texte: t.precommande.merci(c.arrivage_prevu ? jourPrevu(c.arrivage_prevu) : null, enLigne), fait: false } : null,
      // Pas encore payée en ligne : le paiement attend, ou a échoué.
      enLigne && !payee && !remboursee ? { titre: t.commande.suitePaiement, texte: paiementRate, fait: false } : null,
      luiPaie ? { titre: t.cadeau.suiteJePaieTitre, texte: phraseJePaie(c), fait: false } : null,
      preparation,
      aLaRemise,
      // Un acompte noté depuis : ce qui reste, comme dans son compte.
      !r ? null : (r.regle_millimes ?? 0) > 0 || resteDe(r, c.total_millimes) < c.total_millimes
        ? { titre: t.commande.suiteReglement, texte: `${majuscule(ouEnEstSaCommande(r, c.total_millimes, formatePrix))}.`, fait: resteDe(r, c.total_millimes) <= 0 }
        : { titre: t.commande.suiteReglement, texte: t.commande.suiteReglementTexte(total, direReglement(r)), fait: false },
    ].filter((e): e is Etape => e !== null);
  }
}
