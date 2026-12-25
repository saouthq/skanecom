import { adresseGestion } from "@/lib/console/portes";
import { cadre as chargeCadre } from "@/lib/boutique";
import { SEGMENT_FERMEE } from "@/lib/boutique-fermee";
import { clientService } from "@/lib/console/service";
import { contactQuiChange } from "@/lib/contact-change";
import { t } from "@/lib/i18n";
import { formatePrix } from "@/lib/prix";
import { numeroLisible } from "@/lib/legal";
import { lienFacture } from "@/lib/factures";
import { lienItineraire } from "@/lib/contact";
import { magasinEnLigne, pretDans } from "@/lib/magasins";
import { commentReglee, direAuClient, jourLong, ouEnEstLeReglement, parMoyen, resteDe, resteEtDate, type ReglementConvenu } from "@/lib/reglement";
import { partsEchange, sortiDe } from "@/lib/rendu";
import type { Magasin } from "@/lib/commande";
import { jourAnnonce, livraisonPrevue, type LivraisonPrevue } from "@/lib/livraison";
import { aVerse, motifDit, phraseArgent, phraseAvoir, phraseFacture, phraseNonLivree, phraseRendu, phraseSIlArrive, rappelJePaie, type AnnulationDite, type FactureDite, type FaitsDits, type RenduDit } from "@/lib/suites";
import { envoyer } from "./envoi";
import { marqueDeBoutique } from "./messages";
import { rendre, type Contenu, type Courriel, type Marque } from "./modele";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LES E-MAILS DE COMMANDE (migration …_courriels_commandes) — au client à
   chaque étape de sa commande, à l'équipe à chaque commande de la vitrine,
   si la boutique l'a réglé (coupé par défaut). La base met chaque e-mail
   dans une file ; on la vide ici : après la commande, après un geste du
   backoffice, à l'ouverture du backoffice. Chaque e-mail est écrit au
   moment de partir, la commande telle qu'elle est, aux couleurs de la
   boutique ; un envoi manqué est retenté.
   ========================================================================== */

export type EvenementCommande = "recue" | "confirmee" | "expediee" | "livree" | "annulee" | "modifiee" | "reponse" | "avoir" | "rendu" | "sav" | "appel_manque" | "equipe" | "equipe_annulee" | "equipe_corrigee" | "equipe_demande" | "retard" | "refusee" | "retour_annule" | "echeance_bientot" | "echeance_passee" | "demande_suivi";

/** Ce qu'un e-mail raconte en plus de la commande : un changement, une réponse, une demande (courriels_commandes.detail). */
export type DetailCourriel = {
  quoi?: string; avant?: string | null; apres?: string | null; total_avant?: number; total_apres?: number;
  genre?: string; message?: string | null; reponse?: string; piece?: string | null; voulue?: string | null;
  code?: string; montant_millimes?: number; fin?: string | null;
  /** « client » : corrigé par lui ; `voie` : de son compte, après l'achat (passee), ou du suivi par numéro, sans se connecter. */
  par?: string; voie?: string;
  /** De l'argent rendu (…_rendu_et_sav_dits) : ce qui est sorti est dans montant_millimes. */
  mode?: string; deduit_millimes?: number; le?: string;
  /** En retard : le dernier jour annoncé, « 2027-01-22 ». */
  arrivee?: string;
  /** Le rappel d'une échéance (…_rappel_echeance) : la date rappelée, « 2027-03-10 ». */
  echeance?: string;
  /** Une demande de SAV : son numéro, son étape (et `avant`, celle qu'elle quitte), l'issue, le mot de la boutique au client. */
  sav?: string; statut?: string; issue?: string | null; mot?: string | null;
};

/** Ce que la file rend pour un e-mail (courriels_commandes_file). */
export type CourrielDu = {
  id: number;
  evenement: EvenementCommande;
  a: string[];
  boutique: { id: string; slug: string; nom: string; /** Où la rappeler (contact.telephone). */ telephone?: string | null };
  commande: {
    numero: string; statut: string; origine: string; mode_paiement: string; payee_en_ligne?: boolean; reglement?: ReglementConvenu | null; mode_livraison: string | null;
    contact_nom: string; contact_telephone: string;
    /** nom, telephone : qui reçoit, si ce n'est pas qui a commandé (…_a_qui_on_livre). */
    livraison: { nom?: string | null; telephone?: string | null; ligne1: string | null; ligne2: string | null; ville: string | null; gouvernorat: string | null; code_postal: string | null };
    sous_total_millimes: number; frais_livraison_millimes: number; remise_millimes: number; total_millimes: number;
    code_promo: string | null; transporteur: string | null; numero_suivi: string | null; annulation?: AnnulationDite | null; /** Revenue sans avoir été livrée, ou perdue. */ refus_origine?: string | null; colis_perdu?: boolean; cree_le: string;
    /** Le délai de sa zone, une fois confirmée (…_livraison_prevue). */
    prevue?: LivraisonPrevue | null;
    /** Le magasin choisi, parmi les lieux ouverts au retrait (…_magasins_retrait) ; null à l'adresse des réglages. */
    magasin?: Magasin | null;
    /** Ce que le client a écrit en commandant : l'équipe le lit avant d'appeler (N073). */
    note_client?: string | null;
    /** Un échange : la commande d'où vient la pièce, et celles que le client rend au livreur. */
    echange_de?: string | null;
    a_rendre?: { nom: string; libelle: string | null; quantite: number }[] | null;
    /** Remplacée sans être reprise (…_echange_sans_reprise). */
    gardee?: boolean;
    /** … et ce qu'on lui rend, la nouvelle pièce coûtant moins (…_argent_a_rendre). */
    rendu?: RenduDit | null;
    /** Ce que l'ancienne pièce couvre (lib/rendu.ts, partsEchange). */
    echange_credit_millimes?: number | null;
    /** Sa facture : demandée au nom d'une société, faite, remise. */
    facture?: FactureDite | null;
    /** Il a un compte dans cette boutique, où lire sa commande (private.commande_a_compte). */
    compte?: boolean;
  } & FaitsDits;
  detail?: DetailCourriel[] | null;
  lignes: { nom: string; detail: string | null; quantite: number; total_millimes: number; lot: string | null; precommande: boolean }[];
};

const tc = () => t.courriels.commande;
const JOUR_AN = dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" });

/** L'adresse d'un hôte (« maymar.tn », « maymar.localhost » en local). */
export function adresseHote(hote: string | null | undefined): string | null {
  const h = (hote ?? "").trim().toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(h)) return null;
  return h === "localhost" || h.endsWith(".localhost") ? `http://${h}:${process.env.PORT || "4200"}` : `https://${h}`;
}

/** Le récapitulatif : les lignes, puis sous-total, livraison, remise, total. */
function recapitulatif(e: CourrielDu): Contenu["recapitulatif"] {
  const c = e.commande;
  const retrait = c.mode_livraison === "retrait";
  const { livraison, ancienne, offert } = partsEchange(c, c.echange_credit_millimes);
  const totaux: NonNullable<Contenu["recapitulatif"]>["totaux"] = [
    { libelle: tc().sousTotal, montant: formatePrix(c.sous_total_millimes) },
    { libelle: retrait ? tc().retrait : tc().livraison, montant: livraison > 0 ? formatePrix(livraison) : retrait ? tc().retraitGratuit : tc().livraisonOfferte },
  ];
  // Échangée contre moins cher : ce qu'il avait vraiment payé, et ce qui lui revient (H025).
  // (il règle plus tard : la part déduite de ce qu'il devait n'a pas été payée, et ne lui est pas rendue)
  const rendu = c.echange_de && c.total_millimes === 0 && c.rendu ? sortiDe(c.rendu) : 0;
  if (rendu) {
    totaux.push({ libelle: sortiDe(c.rendu!) < c.rendu!.montant_millimes ? tc().echange.dejaPaye : tc().echange.payeRendue, montant: `− ${formatePrix(ancienne + rendu)}` });
    totaux.push({ libelle: e.evenement === "livree" ? tc().echange.rendu : tc().echange.aVousRendre, montant: formatePrix(rendu), fort: true });
  } else {
    if (ancienne > 0) totaux.push({ libelle: c.echange_de ? tc().echange.dejaPaye : tc().remise(c.code_promo), montant: `− ${formatePrix(ancienne)}` });
    if (offert > 0) totaux.push({ libelle: tc().echange.offert, montant: `− ${formatePrix(offert)}` });
    totaux.push({ libelle: tc().total, montant: formatePrix(c.total_millimes), fort: true });
  }
  return {
    lignes: e.lignes.map((l) => ({
      nom: l.nom,
      detail: [l.detail, l.lot, l.precommande ? tc().precommande : null].filter(Boolean).join(" · ") || null,
      quantite: l.quantite,
      montant: formatePrix(l.total_millimes),
    })),
    totaux,
  };
}

/** Une commande réglée plus tard : ce qui en reste dû, jamais ce qu'il a déjà réglé (relecture de la facture simple). */
function paiementPlusTard(c: CourrielDu["commande"], r: ReglementConvenu): string {
  const reste = resteDe(r, c.total_millimes);
  const dit = reste <= 0 ? ((r.regle_millimes ?? 0) >= c.total_millimes && c.total_millimes > 0 ? tc().paiementRegle(commentReglee(r)) : tc().paiementRienDu)
    : (reste < c.total_millimes ? tc().paiementEcheanceReste : tc().paiementEcheance)(formatePrix(reste), direAuClient(r));
  return `${dit} ${tc().paiementRienIci(c.mode_livraison === "retrait")}`;
}

/** Les encarts : où elle va (ou le retrait), comment on la paie, le colis. */
function encarts(e: CourrielDu, site: string | null = null): NonNullable<Contenu["encarts"]> {
  const c = e.commande;
  const retrait = c.mode_livraison === "retrait";
  const total = formatePrix(c.total_millimes);
  const sortie: NonNullable<Contenu["encarts"]> = [];
  if (!retrait) {
    const l = c.livraison;
    sortie.push({
      titre: tc().encartLivraison,
      // « Tunis, Tunis » : la ville et le gouvernorat, une fois s'ils se confondent.
      lignes: [l.nom ?? c.contact_nom, [l.ligne1, l.ligne2].filter(Boolean).join(", "),
        [[l.code_postal, l.ville].filter(Boolean).join(" "), l.gouvernorat && l.gouvernorat.toLowerCase() !== (l.ville ?? "").trim().toLowerCase() ? l.gouvernorat : null].filter(Boolean).join(", "),
        numeroLisible(l.telephone ?? c.contact_telephone)]
        .filter((x): x is string => Boolean(x && x.trim())),
    });
  } else {
    // Où, et jusqu'à quelle heure, d'abord : c'est l'e-mail qu'on rouvre en route (bêta, Hajer H030).
    const m = c.magasin;
    if (m) {
      sortie.push(e.evenement === "livree" ? { titre: tc().encartRetiree, lignes: [m.nom, `${m.adresse}, ${m.ville}`].filter((x): x is string => Boolean(x)) } : {
        titre: tc().encartMagasin,
        // Pas encore prête : le délai aussi, sur ce que le magasin a vraiment.
        lignes: [m.nom, `${m.adresse}, ${m.ville}`, m.horaires, m.telephone ? numeroLisible(m.telephone) : null,
          c.statut === "recue" || c.statut === "a_arbitrer" || c.statut === "confirmee" ? pretDans(m.a_faire_venir, m.delai_heures) : null]
          .filter((x): x is string => Boolean(x)),
        lien: { libelle: tc().itineraire, url: lienItineraire(`${m.adresse}, ${m.ville}`) },
      });
    }
    sortie.push({ titre: tc().encartRetrait, lignes: [c.contact_nom, numeroLisible(c.contact_telephone)] });
  }
  if (c.echange_de && c.a_rendre?.length && ["confirmee", "expediee"].includes(e.evenement)) {
    sortie.push({ titre: tc().echange.aRendre(retrait), lignes: c.a_rendre.map((p) => `${p.quantite} × ${p.nom}${p.libelle ? ` · ${p.libelle}` : ""}`) });
  }
  if (c.echange_de && c.gardee && ["confirmee", "expediee"].includes(e.evenement)) sortie.push({ titre: tc().echange.gardee, lignes: [tc().echange.gardeeTexte(retrait)] });
  if (c.echange_de && c.total_millimes === 0) {
    if (c.rendu && e.evenement !== "annulee") sortie.push({ titre: tc().encartPaiement, lignes: [phraseRendu(c.rendu, retrait, e.evenement === "livree")] });
    else if (e.evenement !== "annulee" && e.evenement !== "livree") sortie.push({ titre: tc().encartPaiement, lignes: [tc().echange.rien] });
  } else if (c.total_millimes === 0 && ["recue", "confirmee", "expediee"].includes(e.evenement)) {
    sortie.push({ titre: tc().encartPaiement, lignes: [tc().paiementRien] });
  } else if (e.evenement !== "annulee" && e.evenement !== "livree" && e.evenement !== "equipe_annulee") {
    // Il paie son cadeau lui-même : les mots de sa page de fin ; à l'équipe, ce qu'il a coché (clients N074).
    sortie.push({ titre: tc().encartPaiement, lignes: [c.reglement ? paiementPlusTard(c, c.reglement)
      : c.je_paie ? (e.evenement.startsWith("equipe") ? tc().equipe.jePaie(total) : rappelJePaie(c)!) : c.mode_paiement === "cod" ? (retrait ? tc().paiementCodRetrait : c.livraison?.nom ? tc().paiementCodAutrui : tc().paiementCod)(total) : tc().paiementEnLigne] });
  }
  // Livrée à qui règle plus tard : la date, enfin connue (« 30 jours après la livraison » jusque-là).
  const aRegler = e.evenement === "livree" ? resteEtDate(c.reglement, c.total_millimes, formatePrix) : null;
  if (aRegler) sortie.push({ titre: tc().encartPaiement, lignes: [aRegler] });
  if (e.evenement === "expediee" && !retrait && (c.transporteur || c.numero_suivi)) {
    sortie.push({ titre: tc().encartColis, lignes: [tc().colis(c.transporteur, c.numero_suivi)] });
  }
  if (c.note_client && ["recue", "confirmee"].includes(e.evenement)) sortie.push({ titre: tc().encartVotreNote, lignes: c.note_client.split(/\n+/).filter((x) => x.trim()) });
  if (c.facture && ["recue", "confirmee", "expediee", "livree"].includes(e.evenement)) {
    // Faite dans la boutique : elle s'ouvre par son lien.
    const jeton = c.facture.documents?.find((d) => d.numero === c.facture!.numero)?.jeton;
    const url = lienFacture(site, jeton ?? null);
    sortie.push({ titre: tc().encartFacture, lignes: [phraseFacture(c.facture)], ...(url ? { lien: { libelle: t.suites.facture.ouvrir("facture", null), url } } : {}) });
  }
  return sortie;
}

/** Annulée, une vente ou un échange : ce que devient son argent et son avoir, le colis à refuser s'il arrive, et pourquoi.
 *  Le même ordre que dans son compte (lib/suites.ts, phraseAnnulee). */
function suiteAnnulee(c: CourrielDu["commande"]): string[] {
  const a = c.annulation;
  // Une vente dit seulement « annulée » : « jamais arrivé » ou « perdu » s'y lit dans le motif. L'échange, lui, l'a déjà dit.
  const motif = !a?.motif ? null : c.echange_de ? motifDit(a) : a.cause === "plus_voulue" ? null : a.motif;
  return [phraseArgent(c, tc().annulee.argent), phraseAvoir(c), phraseSIlArrive(c, a), motif ? tc().annulee.motif(motif) : null].filter((x): x is string => Boolean(x));
}

/** L'e-mail d'une étape, au client ; ou celui de l'équipe. */
export function courrielCommande(m: Marque, e: CourrielDu, liens: { site: string | null; console: string | null; avis?: boolean }): Courriel {
  const c = e.commande;
  const n = c.numero;
  const marque = m.nom;
  const retrait = c.mode_livraison === "retrait";
  const total = formatePrix(c.total_millimes);

  const detail = e.detail ?? [];
  if (e.evenement === "equipe_demande") {
    const qui = c.livraison.ville ? `${c.contact_nom} (${c.livraison.ville})` : c.contact_nom;
    const x = tc().equipeDemande;
    const quoi = x.quoi[detail.at(-1)?.genre ?? ""] ?? x.titre;
    const aAppliquer = ["a_corriger", "a_annuler"].includes(detail.at(-1)?.genre ?? "");
    // Une seule des demandes que porte cet e-mail écrite au suivi : tout se vérifie avant de répondre.
    const sansSeConnecter = !aAppliquer && detail.some((d) => d.voie === "suivi");
    const aVerifier = aAppliquer || sansSeConnecter;
    return rendre(m, {
      sujet: x.sujet(n, quoi), apercu: aAppliquer ? x.apercuAVerifier : sansSeConnecter ? x.apercuSansSeConnecter : x.apercu(qui), titre: aVerifier ? x.titreAVerifier : x.titre,
      paragraphes: [(aAppliquer ? x.aVerifier : sansSeConnecter ? x.sansSeConnecter : x.texte)(qui, quoi)],
      encarts: detail.map((d) => ({ titre: d.voie === "suivi" && d.genre === "message" ? x.encartSansSeConnecter : tc().demandes[d.genre ?? ""] ?? x.encart, lignes: [d.piece ? x.contre(d.piece, d.voulue) : null, d.message ?? null].filter((l): l is string => Boolean(l)) }))
        .filter((d) => d.lignes.length),
      bouton: liens.console ? { libelle: aVerifier ? x.boutonAVerifier : x.bouton, url: `${liens.console}/gestion/${e.boutique.slug}/commandes/${encodeURIComponent(n)}` } : undefined,
      notes: [], raison: x.raison,
    });
  }
  if (e.evenement === "equipe" || e.evenement === "equipe_annulee" || e.evenement === "equipe_corrigee") {
    // « Hela Mansour (Sousse) a annulé… » : la ville entre parenthèses, la phrase se lit.
    const qui = c.livraison.ville ? `${c.contact_nom} (${c.livraison.ville})` : c.contact_nom;
    const x = e.evenement === "equipe" ? tc().equipe : e.evenement === "equipe_corrigee" ? tc().equipeCorrigee : tc().equipeAnnulee;
    return rendre(m, {
      sujet: x.sujet(n, total),
      apercu: x.apercu(qui),
      titre: x.titre,
      paragraphes: [x.texte(qui)],
      recapitulatif: recapitulatif(e),
      // Sa note d'abord : « avant jeudi », « appelez avant 18 h ».
      encarts: [...(c.note_client && e.evenement !== "equipe_annulee" ? [{ titre: tc().encartNote, lignes: [c.note_client] }] : []), ...encarts(e)],
      bouton: liens.console ? { libelle: x.bouton, url: `${liens.console}/gestion/${e.boutique.slug}/commandes/${encodeURIComponent(n)}` } : undefined,
      notes: [],
      raison: x.raison,
    });
  }

  // Il a un compte : « Mes commandes » ; sinon (commande saisie par l'équipe, ou passée sans compte), le suivi par numéro.
  // (une base d'avant ne le dit pas : à la vitrine, le compte est obligatoire par défaut)
  const avecCompte = c.compte ?? c.origine !== "manuelle";
  const bouton = liens.site
    ? { libelle: avecCompte ? tc().boutonCompte : tc().boutonSuivi, url: `${liens.site}${avecCompte ? "/compte" : "/suivi"}` }
    : undefined;
  const commun = {
    recapitulatif: recapitulatif(e),
    encarts: encarts(e, liens.site),
    bouton,
    notes: avecCompte ? [] : [tc().suiviNote(n)],
    raison: tc().raison(marque),
    propulse: t.courriels.propulse,
  };
  // Annulée, plus rien à recevoir ni à suivre : ni adresse, ni magasin où venir pour rien, ni bouton.
  const fini = { encarts: undefined, bouton: undefined, notes: [] };
  if (e.evenement === "appel_manque") {
    // Le numéro appelé : s'il s'est trompé en commandant, il le voit ici, et nulle part ailleurs.
    const x = tc().appelManque;
    const ou = e.boutique.telephone ? numeroLisible(e.boutique.telephone) : null;
    return rendre(m, {
      sujet: x.sujet(n, marque), apercu: x.apercu(ou), titre: x.titre, paragraphes: [x.texte(n, marque, Boolean(c.echange_de)), x.rappeler(ou)], ...commun, recapitulatif: undefined,
      encarts: [{ titre: x.encart, lignes: [numeroLisible(c.contact_telephone), x.autreNumero] }],
    });
  }
  if (e.evenement === "modifiee") {
    const x = tc().modifiee;
    // Plusieurs changements avant l'envoi : le total du premier « avant » au dernier « après ».
    const avant = detail.find((d) => d.total_avant !== undefined)?.total_avant;
    const apres = [...detail].reverse().find((d) => d.total_apres !== undefined)?.total_apres;
    // Corrigée par lui, et rien d'autre : une confirmation, pas « la boutique a modifié votre commande ».
    const lui = detail.length > 0 && detail.every((d) => d.par === "client");
    // Une remise accordée colis en route (…_un_geste_en_route) : « avant qu'elle parte » viendrait trop tard.
    const partie = c.statut === "expediee" || c.statut === "livree";
    const texte = !lui ? x.texte(n, marque, partie) : detail.some((d) => d.voie === "suivi") ? x.parLui.suivi(n) : x.parLui.texte(n);
    const dit = lui ? x.parLui : x;
    return rendre(m, {
      sujet: dit.sujet(n, marque), apercu: dit.apercu, titre: dit.titre, paragraphes: [texte], ...commun,
      encarts: [{ titre: x.encart, lignes: [...detail.filter((d) => d.avant !== d.apres).map((d) => (d.quoi === "contact" && d.avant && d.apres ? { ...d, ...contactQuiChange(d.avant, d.apres) } : d))
        .map((d) => x.change(x.quoi[d.quoi ?? ""] ?? x.titre, d.avant, d.apres)),
        ...(avant !== undefined && apres !== undefined && avant !== apres ? [x.total(formatePrix(avant), formatePrix(apres))] : [])] }, ...encarts(e, liens.site)],
    });
  }
  if (e.evenement === "reponse") {
    const x = tc().reponse;
    // Que des messages écrits la première : elle ne « répond » à rien.
    const dit = detail.length && detail.every((d) => d.genre === "boutique") ? x.ecrit : x;
    return rendre(m, {
      sujet: dit.sujet(n, marque), apercu: x.apercu(detail.at(-1)?.reponse ?? ""), titre: dit.titre, paragraphes: [x.texte(n), ...(detail.some((d) => d.voie === "suivi") ? [x.pasVous] : [])], ...commun, recapitulatif: undefined,
      encarts: detail.flatMap((d) => [...(d.message ? [{ titre: d.voie === "suivi" ? x.onNousDisait : x.vousDisiez, lignes: [d.message] }] : []), { titre: (d.genre === "boutique" ? x.ecrit : x).nous(marque), lignes: (d.reponse ?? "").split("\n").filter(Boolean) }]),
    });
  }
  if (e.evenement === "demande_suivi") {
    // Ce qu'on a demandé en son nom, jamais les mots.
    const x = tc().demandeSuivi;
    const ou = e.boutique.telephone ? numeroLisible(e.boutique.telephone) : null;
    return rendre(m, { sujet: x.sujet(n, marque), apercu: x.apercu, titre: x.titre,
      paragraphes: [...new Set(detail.map((d) => x.texte(n, x.quoi[d.genre ?? ""] ?? x.autre)))].concat(x.vous, x.pasVous(ou, avecCompte)), ...commun, recapitulatif: undefined, encarts: undefined });
  }
  if (e.evenement === "retard") {
    const x = tc().retard;
    const jour = jourAnnonce(detail.at(-1)?.arrivee ?? c.cree_le.slice(0, 10));
    return rendre(m, { sujet: x.sujet(n, marque), apercu: x.apercu(jour), titre: x.titre, paragraphes: [x.texte(n, jour), x.suite, x.dejaRecu], ...commun, recapitulatif: undefined,
      encarts: c.transporteur || c.numero_suivi ? [{ titre: tc().encartColis, lignes: [tc().colis(c.transporteur, c.numero_suivi)] }] : undefined });
  }
  // Il règle plus tard : sa date approche, ou elle est passée (réglage paiement.rappel_echeance_jours ; clients N080).
  if (e.evenement === "echeance_bientot" || e.evenement === "echeance_passee") {
    const x = tc().echeance;
    const dit = e.evenement === "echeance_bientot" ? x.bientot : x.passee;
    const jour = jourLong(c.reglement?.echeance_le ?? detail.at(-1)?.echeance ?? c.cree_le);
    const ou = e.boutique.telephone ? numeroLisible(e.boutique.telephone) : null;
    return rendre(m, { sujet: dit.sujet(n, jour, marque), apercu: dit.titre, titre: dit.titre,
      paragraphes: [dit.texte(n, jour, formatePrix(c.reglement ? resteDe(c.reglement, c.total_millimes) : c.total_millimes), parMoyen(c.reglement?.moyen)), ...(c.facture?.numero ? [x.facture(c.facture.numero)] : []), x.delai(ou), x.deja],
      ...commun, recapitulatif: undefined, encarts: undefined });
  }
  if (e.evenement === "refusee") {
    const x = tc().nonLivree;
    const ou = e.boutique.telephone ? numeroLisible(e.boutique.telephone) : null;
    return rendre(m, { sujet: x.sujet(n, marque), apercu: x.apercu, titre: x.titre, paragraphes: [phraseNonLivree(c), x.suite(ou)], ...commun, encarts: undefined });
  }
  if (e.evenement === "retour_annule") {
    const x = tc().retourAnnule;
    const d = detail.at(-1) ?? {};
    const [sorti, deduit] = [d.montant_millimes ?? 0, d.deduit_millimes ?? 0];
    // Une part déduite, l'autre rendue : l'e-mail d'avant disait les deux, celui-ci reprend les deux.
    const quoi = [deduit > 0 || sorti === 0 ? x.quoi.deduit(formatePrix(deduit)) : null,
      sorti > 0 ? (d.code ? x.quoi.avoir(formatePrix(sorti), d.code) : x.quoi.argent(formatePrix(sorti))) : null].filter(Boolean).join(", et ");
    // Ce qui n'est plus déduit se doit de nouveau, comment et pour quand : les mots de son compte.
    const reste = c.reglement ? resteDe(c.reglement, c.total_millimes) : 0;
    const quand = c.reglement && reste > 0 ? ouEnEstLeReglement({ ...c.reglement, regle_millimes: 0 }, reste, formatePrix).texte : null;
    return rendre(m, { sujet: x.sujet(n, marque), apercu: x.apercu, titre: x.titre,
      paragraphes: [x.texte(n, quoi), deduit > 0 ? `${x.denouveau(formatePrix(deduit), quand)} ${x.suite}` : `${x.rien} ${x.suite}`], ...commun, recapitulatif: undefined, encarts: undefined });
  }
  // Une demande de SAV résolue du même geste : l'e-mail de l'argent rendu la dit aussi.
  const mots = (d: DetailCourriel[]) => d.filter((x) => x.mot).map((x) => ({ titre: tc().sav.mot(marque), lignes: x.mot!.split("\n").filter(Boolean) }));
  const closes = detail.filter((d) => d.sav && d.statut === "resolue").map((d) => tc().sav.close(d.sav!));
  if (e.evenement === "rendu") {
    const x = tc().rendu;
    const somme = formatePrix(detail.reduce((s, d) => s + (d.montant_millimes ?? 0), 0));
    return rendre(m, {
      sujet: x.sujet(somme, marque), apercu: x.apercu(n), titre: x.titre,
      paragraphes: [...detail.map((d) => x.texte(formatePrix(d.montant_millimes ?? 0), d.mode ?? "", JOUR_AN.format(new Date(d.le ?? c.cree_le)), n, marque)),
        ...detail.filter((d) => d.deduit_millimes).map((d) => x.deduit(formatePrix(d.deduit_millimes!))), ...closes, x.pasRecu(detail.some((d) => d.mode === "virement"))],
      ...commun, recapitulatif: undefined, encarts: mots(detail),
    });
  }
  if (e.evenement === "sav") {
    const x = tc().sav;
    // Deux gestes avant l'envoi : l'étape la plus récente de chaque demande, et tous les mots.
    const dernieres = detail.filter((d, i) => !detail.some((f, j) => j > i && f.sav === d.sav));
    const d = dernieres.at(-1) ?? {};
    // Son dernier vrai pas : un mot écrit juste après la prise en charge ne la dit pas « rouverte ».
    const etapeDe = (f: DetailCourriel) => {
      const pas = detail.filter((g) => g.sav === f.sav && g.statut !== g.avant).at(-1);
      return pas?.statut === "en_cours" && pas.avant !== "nouvelle" ? "rouverte" : pas?.statut ?? "mot";
    };
    const etape = etapeDe(d);
    return rendre(m, {
      sujet: x.sujet(d.sav ?? "", x.etapes[etape].court, marque), apercu: d.piece ?? "", titre: x.etapes[etape].titre,
      // Chacune avec son étape : l'une refusée et l'autre prise en charge ne se confondent pas.
      paragraphes: dernieres.flatMap((f) => [x.demande(f.sav ?? "", f.piece ?? "", n), x.etapes[etapeDe(f)].texte(f.issue ? t.sav.issue[f.issue] ?? "" : "")]).filter(Boolean),
      ...commun, recapitulatif: undefined, encarts: mots(detail),
      // Sans compte, sa demande ne se lit nulle part en ligne : le bouton reste celui de sa commande.
      ...(liens.site && avecCompte ? { bouton: { libelle: x.bouton, url: `${liens.site}/compte#mes-sav` } } : {}),
    });
  }
  if (e.evenement === "avoir") {
    const x = tc().avoir;
    const avoirs = detail.filter((d) => d.code);
    const somme = formatePrix(avoirs.reduce((s, d) => s + (d.montant_millimes ?? 0), 0));
    return rendre(m, {
      sujet: x.sujet(somme, marque), apercu: x.apercu(avoirs.map((d) => d.code).join(", ")), titre: x.titre(avoirs.length),
      paragraphes: [x.texte(n, somme, marque), ...closes, x.usage], ...commun, recapitulatif: undefined,
      encarts: [...avoirs.map((d) => ({ titre: x.encart(formatePrix(d.montant_millimes ?? 0)), lignes: [x.code(d.code!), ...(d.fin ? [x.fin(JOUR_AN.format(new Date(d.fin)))] : [])] })), ...mots(detail)],
      notes: [x.garder, ...commun.notes],
    });
  }
  if (c.echange_de) {
    const x = tc().echange;
    switch (e.evenement) {
      case "expediee":
        return rendre(m, { sujet: x.expediee.sujet(n, marque, retrait), apercu: x.expediee.apercu(retrait, c.autre_appele), titre: x.expediee.titre(retrait),
          paragraphes: [x.expediee.texte(c.echange_de, retrait, c.magasin ? magasinEnLigne(c.magasin) : undefined, c.autre_appele)], ...commun });
      case "livree":
        return rendre(m, { sujet: x.livree.sujet(n, marque), apercu: c.autre_recoit ? x.livree.apercuAutre : x.livree.apercu, titre: x.livree.titre,
          paragraphes: [(c.autre_recoit ? x.livree.texteAutre : x.livree.texte)(c.echange_de)], ...commun, recapitulatif: undefined });
      case "annulee": {
        const a = c.annulation;
        const partie = a?.partie ? x.annulee.partie[a.cause ?? "autre"] ?? x.annulee.partie.autre : null;
        return rendre(m, { sujet: x.annulee.sujet(n, marque), apercu: partie ? x.annulee.apercuPartie : x.annulee.apercu, titre: x.annulee.titre,
          paragraphes: [(partie ?? x.annulee.texte)(c.echange_de), ...suiteAnnulee(c)], ...commun, ...fini });
      }
      default:
        return rendre(m, { sujet: x.confirmee.sujet(n, marque), apercu: x.confirmee.apercu, titre: x.confirmee.titre, paragraphes: [x.confirmee.texte(c.echange_de, retrait)], ...commun });
    }
  }
  const fenetre = livraisonPrevue(c.prevue);
  const prevue = fenetre ? [tc().prevue(fenetre)] : [];
  switch (e.evenement) {
    case "recue":
      return rendre(m, { sujet: tc().recue.sujet(n, marque), apercu: tc().recue.apercu, titre: tc().recue.titre, paragraphes: [tc().recue.texte(n)], ...commun });
    case "confirmee":
      return rendre(m, { sujet: tc().confirmee.sujet(n, marque), apercu: tc().confirmee.apercu, titre: tc().confirmee.titre, paragraphes: [tc().confirmee.texte(n, retrait), ...prevue], ...commun });
    case "expediee":
      return rendre(m, {
        sujet: tc().expediee.sujet(n, marque, retrait), apercu: tc().expediee.apercu(retrait, c.autre_appele), titre: tc().expediee.titre(retrait),
        paragraphes: [tc().expediee.texte(n, retrait, c.magasin ? magasinEnLigne(c.magasin) : undefined, c.autre_appele), ...prevue], ...commun,
      });
    case "livree":
      // L'invitation à donner son avis (réglage avis.invitation) : à qui a un compte, là où il le donne.
      return rendre(m, {
        sujet: tc().livree.sujet(n, marque), apercu: c.autre_recoit ? tc().livree.apercuAutre : tc().livree.apercu, titre: tc().livree.titre,
        paragraphes: [(c.autre_recoit ? tc().livree.texteAutre : tc().livree.texte)(n), ...(liens.avis && avecCompte && liens.site ? [tc().livree.avis] : [])],
        ...commun, recapitulatif: undefined,
        ...(liens.avis && avecCompte && liens.site ? { bouton: { libelle: tc().livree.boutonAvis, url: `${liens.site}/compte` } } : {}),
      });
    case "annulee": {
      const x = tc().annulee;
      const par = c.annulation?.par;
      const auSuivi = par === "demande" && c.annulation?.au_suivi;
      const debut = auSuivi ? (aVerse(c) ? x.payeeSuivi : x.suivi)(n) : aVerse(c) ? x.payee(n, par === "appel" || par === "demande" ? par : null)
        : par === "client" ? x.parVous(n) : par === "demande" ? x.demande(n) : par === "appel" ? x.auTelephone(n) : par === "delai" ? x.delai(n) : x.texte(n);
      return rendre(m, { sujet: x.sujet(n, marque), apercu: x.apercu, titre: x.titre, paragraphes: [debut, ...suiteAnnulee(c)], ...commun, ...fini });
    }
  }
}

/** Vide la file (d'une boutique, ou de toutes) : rend le nombre d'e-mails partis.
 *  Ne lève jamais : un envoi manqué reste dans la file, retenté plus tard. */
export async function envoyerCourrielsCommandes(boutiqueId?: string | null): Promise<number> {
  return (await tourCourriels(boutiqueId)).partis;
}

/** Un tour de la file (dix e-mails dus au plus) : ce qui est parti, ce qui a été essayé, la dernière raison
 *  d'un refus, et l'erreur de la base si la file ne se lit pas (les tâches de fond, lib/console/taches.ts). */
export async function tourCourriels(boutiqueId?: string | null): Promise<{ partis: number; essayes: number; raison: string | null; erreur: string | null }> {
  const service = clientService();
  const { data, error } = await service.rpc("courriels_commandes_file", { p_boutique_id: boutiqueId ?? null, p_limite: 10 });
  if (error || !Array.isArray(data)) return { partis: 0, essayes: 0, raison: null, erreur: error ? `La file ne se lit pas : ${error.message}` : null };
  let derniere: string | null = null;
  const console = adresseGestion();
  const marques = new Map<string, { marque: Marque; site: string | null; avis: boolean }>();
  let partis = 0;
  // Une seconde demande arrivée pendant l'envoi de la première : la file la rend au tour d'après, qui suit aussitôt.
  let encore = false;
  for (const e of data as CourrielDu[]) {
    try {
      let m = marques.get(e.boutique.slug);
      if (!m) {
        // Suspendue ou fermée, l'équipe finit ses commandes : l'e-mail part comme le SMS (la base retient ceux qui ne doivent pas, …136286).
        const c = await chargeCadre(e.boutique.slug).catch(() => chargeCadre(`${e.boutique.slug}~${SEGMENT_FERMEE}`));
        const site = adresseHote(c.boutique.hote_principal);
        // Le message de livraison invite-t-il à donner son avis ? (module avis et réglage)
        const { data: avis } = await service.rpc("avis_invitation", { p_boutique_id: e.boutique.id });
        m = { marque: marqueDeBoutique(c, site), site, avis: avis === true && !c.fermee };
        marques.set(e.boutique.slug, m);
      }
      const courriel = courrielCommande(m.marque, e, { site: m.site, console, avis: m.avis });
      let ok = true;
      let raison: string | null = null;
      const servis: string[] = [];
      for (const a of e.a) {
        const r = await envoyer({ a, nom: e.boutique.nom, sujet: courriel.sujet, html: courriel.html, texte: courriel.texte, boutique: e.boutique.id, nature: "commande" });
        if (r.ok) servis.push(a); else { ok = false; raison = r.raison; }
      }
      // Refusé pour une adresse seulement : le nouvel essai n'écrit plus aux autres.
      const { data: suite } = await service.rpc("courriels_commandes_noter", { p_id: e.id, p_ok: ok, p_erreur: raison, ...(!ok && servis.length ? { p_partis: servis } : {}) });
      encore ||= ok && suite === true;
      if (ok) partis += 1; else derniere = raison;
    } catch (err) {
      derniere = String(err).slice(0, 300);
      await service.rpc("courriels_commandes_noter", { p_id: e.id, p_ok: false, p_erreur: derniere });
    }
  }
  if (!encore) return { partis, essayes: data.length, raison: derniere, erreur: null };
  const suite = await tourCourriels(boutiqueId);
  return { partis: partis + suite.partis, essayes: data.length + suite.essayes, raison: suite.raison ?? derniere, erreur: suite.erreur };
}
