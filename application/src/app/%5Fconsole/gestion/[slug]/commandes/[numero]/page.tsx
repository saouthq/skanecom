import { nomsEquipe } from "@/lib/gestion/noms";
import { ModifierCommande, type AjustementsLus, type CodeLu, type LigneModifiable } from "./ModifierCommande";
import { ModifierAdresse } from "./ModifierAdresse";
import { ModifierContact } from "./ModifierContact";
import { CarteEchange, EchangesFaits } from "./Echanges";
import { AnnulerPartie } from "./AnnulerPartie";
import { lectures } from "@/lib/gestion/annuler-partie-lu";
import { Cadeau } from "./Cadeau";
import { AvantDePartir, Vus } from "../AvantDePartir";
import { attendEncore, type AvantDePartir as Attente } from "@/lib/gestion/avant-de-partir";
import { consigneDeDepart } from "@/lib/gestion/cadeau";
import { CaseReponse, DemandesClient, EcrireAuClient, PrevenirClient, type DemandeLue } from "./Suites";
import { CarteFacture, type EtatFacturation } from "./Facture";
import { autruiDe, messageAppelManque, messageEcheance, messageModifiee, messageNonLivree, messagePartie, messageReponse, messageRetard, type EtatSujet, type Prevenir, type ProchainAppel } from "@/lib/gestion/prevenir";
import { EchangeClient, type SouhaitEchange } from "./EchangeClient";
import { GesteEnRoute } from "./GesteEnRoute";
import { RetourClient, type RetoursCommande, type RetourAnnulable } from "./RetourClient";
import { EnvoyerReprendre, RepriseEnCours } from "./Reprise";
import type { Reprise } from "@/lib/gestion/reprise";
import { Confirmation } from "@/components/console/Confirmation";
import type { Metadata } from "next";
import Image from "@/components/ImageFichier";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Prix } from "@/components/Prix";
import { EnTetePage, initiales, styleAvatar } from "@/components/console/Coquille";
import { RetourAppel } from "@/components/console/Raccourcis";
import { Icone } from "@/components/console/Icone";
import { jourAnnonce } from "@/lib/livraison";
import { typographie } from "@/lib/typographie";
import { enNombre } from "@/lib/gestion/mots";
import { FactureSkanFact, type EtatFactureSkanFact } from "@/components/console/FactureSkanFact";
import { PanneauReglement } from "@/components/console/PanneauReglement";
import { PanneauDejaPaye, PliDejaPaye } from "@/components/console/DejaPaye";
import { dateJournal, deNom, jourTunis } from "@/lib/console/libelles";
import { phraseLignePrix, phraseSuitePrix, type LignePrixCasse } from "@/lib/console/prix-casses";
import { PEUT_ACCORDER, type ReglementDeCommande } from "@/lib/gestion/reglements";
import { commentReglee, direReglement, ditPayePar, parMoyen, resteDe, type ReglementConvenu } from "@/lib/reglement";
import { ChoixPayePar } from "@/components/console/ChoixPayePar";
import { ArreteeLe, CorrigerLivreeLe, LivreeLe } from "@/components/console/JourLivraison";
import { nommeLeGeste } from "@/lib/gestion/historique";
import { JOUR_CORRIGE, jourSeul, type JourDeLivraison } from "@/lib/gestion/livree-le";
import { adresseSkanFact } from "@/lib/console/skanfact";
import { clientSession, exigeMembre, type Role } from "@/lib/console/session";
import { CONSIGNER, EXPEDIER, FACTURER, LIVRER, NOMMER_FACTURE, REGLER, ecranFerme } from "@/lib/gestion/roles";
import { lieu, type Magasin } from "@/lib/commande";
import {
  LIBELLES_CANAL,
  LIBELLES_ORIGINE_NON_RETRAIT,
  LIBELLES_ORIGINE_REFUS,
  LIBELLES_RESULTAT,
  messageDernierEssai,
  sansPoint,
  age,
  dePassage,
  enTete,
  libelleMessage,
  libelleStatut,
  lienAppel,
  lienWhatsApp,
  messageConfirmation,
  messagePrete,
  prenomDuClient,
  quand,
  telephoneLisible,
  PEUT_CONFIRMER,
  PEUT_REPONDRE,
} from "@/lib/gestion/libelles";
import { ceQuiManque, type PieceAttendue } from "@/lib/gestion/envois";
import { departDeLaFiche, libelleLieuPossible, ouPrendre, type ChoixLieu, type LieuPossible, type Prise } from "@/lib/gestion/lieux";
import { urlFichier } from "@/lib/photos";
import { formatePrix } from "@/lib/prix";
import { partsEchange } from "@/lib/rendu";
import { canal as canalDe } from "@/lib/gestion/saisie";
import { jourArrivage } from "@/lib/gestion/arrivages";
import { enChemin, type EtatEchange } from "@/lib/gestion/echange";
import { contactChange } from "@/lib/contact-change";
import { PEUT_SAISIR } from "@/lib/gestion/saisie";
import { factureDAbord, factureGarde } from "@/lib/gestion/facture-ou";
import { aDireAuLivreur, direAuLivreur, type PrixEnRoute } from "@/lib/gestion/geste-en-route";
import type { FactureDeCommande } from "@/lib/gestion/factures";
import { phraseEcheance, type Echeance } from "@/lib/gestion/expiration";
import { pastilleConfiance, type Confiance } from "@/lib/gestion/clients";
import { boutiqueSansTva, etatAchats, libelleTaux, tauxMarge, type MargeCommande } from "@/lib/gestion/achats";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { TRANSPORTEURS, type CodeTransporteur } from "@/lib/transporteurs";
import { Liste } from "@/components/console/Liste";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LA FICHE D'UNE COMMANDE — en tête, le geste du moment, selon l'étape :
   · à confirmer : appeler (ou WhatsApp, message prêt), puis noter le
     résultat — confirmée, injoignable, à rappeler, refus du client ;
   · confirmée : préparer (les références, les quantités, le stock restant)
     et expédier ;
   · expédiée : livrée (le livreur a encaissé) ou refusée à la livraison, avec
     son origine (client, livreur, injoignable) — le stock revient seul.
   Puis les articles, le client (ses commandes, ses refus), la livraison,
   la note interne et l'historique complet.

   Une commande à retirer en magasin suit le même cycle, sous d'autres
   mots : préparer puis « prête au retrait » (sans transporteur ni
   bordereau ; un message WhatsApp prévient le client), puis retirée
   (payée au comptoir) ou non retirée — le stock revient seul.

   Chaque formulaire envoie l'étape affichée : si un collègue a déjà agi,
   la base refuse le geste au lieu de le rejouer (la fiche se met à jour).
   Les gestes que le rôle du membre ne permet pas ne sont pas proposés.
   ========================================================================== */

type Fiche = {
  numero: string;
  statut: string;
  origine: string;
  canal: string | null;
  saisie_par: string | null;
  sur_place: boolean;
  cree_le: string;
  mode_paiement: string;
  statut_paiement: string;
  /** Le règlement convenu avec un client professionnel (…_paiement_a_echeance) ; null : à la livraison, ou en ligne. */
  reglement?: ReglementConvenu | null;
  /** Payée au magasin : en espèces (null aussi), par carte, par chèque ou par virement, et sa référence (…_caisse_du_magasin). */
  paye_par?: string | null;
  paye_reference?: string | null;
  mode_livraison: "domicile" | "retrait";
  retrait: Magasin | null;
  /** D'où elle part, et d'où elle pourrait partir tant qu'elle n'est pas partie ; null à un seul lieu (…_lieu_des_commandes). */
  lieu: (ChoixLieu & { /** Celui qui dessert son gouvernorat, tant qu'elle n'est pas partie. */ dessert?: string | null }) | null;
  lieux: LieuPossible[] | null;
  /** Des pièces sont dans un autre lieu, ou en route : elle n'est pas prête (…_envois_entre_magasins) ; null, tout est là. */
  attend: PieceAttendue[] | null;
  contact: { nom: string; telephone: string; email: string | null };
  /** nom, telephone : qui reçoit, si ce n'est pas qui l'a commandée (…_a_qui_on_livre). */
  livraison: { nom?: string | null; telephone?: string | null; ligne1: string | null; ligne2: string | null; ville: string | null; code_postal: string | null; gouvernorat: string | null; zone: string | null };
  sous_total_millimes: number;
  frais_livraison_millimes: number;
  remise_millimes: number;
  /** Le code promo appliqué (module promotions). */
  code_promo: string | null;
  /** La part réglée avec un avoir (…_avoir_au_comptoir) : un paiement, pas une remise. */
  par_avoir_millimes: number;
  /** Cet avoir ne se dépense plus (sa date est passée, ou il est arrêté). Une base d'avant ne le dit pas. */
  avoir_arrete?: boolean;
  total_millimes: number;
  transporteur: string | null;
  numero_suivi: string | null;
  refus_origine: string | null;
  refus_commentaire: string | null;
  motif_annulation: string | null;
  note_client: string | null;
  /** Ce que la boutique dit au livreur de cette commande (…_ecrire_a_la_boutique). */
  consigne_livreur: string | null;
  /** Un cadeau, son mot à joindre, et si la note du client va au livreur (…_cadeau). */
  cadeau?: boolean;
  cadeau_mot?: string | null;
  /** « C'est moi qui paie », coché en commandant, et rien n'est encore reçu (…_c_est_moi_qui_paie). */
  cadeau_je_paie?: boolean;
  note_au_livreur?: boolean;
  note_interne: string | null;
  /** Une précommande attend son arrivage (migration 88) : la date prévue du dernier. */
  en_attente_arrivage: boolean;
  arrivage_prevu: string | null;
  confirmee_le: string | null;
  expediee_le: string | null;
  livree_le: string | null;
  cloturee_le: string | null;
  /** Les bornes de « Livrée le », et si le jour peut encore se corriger (…_livree_le). */
  jour_livraison?: JourDeLivraison | null;
  lignes: {
    produit_nom: string;
    variante_libelle: string | null;
    sku: string | null;
    quantite: number;
    prix_unitaire_millimes: number;
    /** Reçue, et son total serait plus bas au prix d'aujourd'hui (…_au_moment_d_appeler). */
    au_prix_du_jour_millimes?: number | null;
    total_ligne_millimes: number;
    /** Le pack qui a baissé la ligne (module promotions ; « lot » dans la base), et ce qu'il lui a retiré. */
    lot: string | null;
    remise_lot_millimes: number;
    stock_restant: number | null;
    /** Dans quel lieu prendre ses pièces ; null à un seul lieu. */
    prises: Prise[] | null;
    /** En précommande sur un arrivage ; servie quand il est arrivé. */
    precommande: boolean;
    precommande_servie_le: string | null;
    image: string | null;
  }[];
  historique: { le: string; avant: string | null; apres: string; origine_refus: string | null; commentaire: string | null; auteur: string | null }[];
  appels: { le: string; canal: string; resultat: string; note: string | null; auteur: string | null }[];
  client: {
    nom: string | null;
    telephone: string;
    compte: boolean;
    nb_commandes: number;
    nb_refus: number;
    niveau_risque: Confiance;
    depuis: string;
    /** La note de l'équipe sur le client (sa fiche), et pourquoi il est surveillé ou bloqué. */
    note: string | null;
    vigilance: { motif: string | null; le: string; auteur: string | null } | null;
  } | null;
  /** `doublon` : les mêmes articles, moins d'un jour d'écart, aucune des deux partie (migration …_commande_retrouvee) ;
   *  `autre_quantite` : en quantité différente, moins d'une heure d'écart (…_doublon_autre_quantite). */
  autres: { numero: string; statut: string; cree_le: string; total_millimes: number; doublon?: boolean; autre_quantite?: boolean }[];
};

/** Défaire un geste : le nom des étapes, et ce que le retour en arrière remet en place. */
const ETAPE_DEFAITE: Record<string, string> = {
  recue: "À confirmer", a_arbitrer: "À confirmer", confirmee: "Confirmée", expediee: "Expédiée", livree: "Livrée", refusee: "Refusée", annulee: "Annulée",
};
const CONSEQUENCE_DEFAIRE: Record<string, string> = {
  confirmee: "Elle revient dans « À confirmer » ; une facture SkanFact pas encore partie est annulée.",
  expediee: "Elle revient dans « À préparer ».",
  livree: "Elle revient « expédiée » : l'argent redevient à encaisser chez le livreur, et le bon de fidélité qu'elle a fait gagner, s'il y en a un, est retiré.",
  refusee: "Elle revient « expédiée » : les pièces revenues en stock ressortent, et le refus ne compte plus au client.",
  annulee: "Elle revient « expédiée » : les pièces revenues en stock ressortent. Le client a pu recevoir son annulation : prévenez-le.",
};
/** Au retrait et au comptoir, les mêmes étapes ont d'autres mots : ni livreur, ni expédition. */
const ETAPE_DEFAITE_RETRAIT: Record<string, string> = { expediee: "Prête au retrait", livree: "Retirée", refusee: "Non retirée" };
const ETAPE_DEFAITE_COMPTOIR: Record<string, string> = { expediee: "À remettre au comptoir", livree: "Vendue", refusee: "Vente annulée" };
const CONSEQUENCE_DEFAIRE_RETRAIT: Record<string, string> = {
  expediee: "Elle revient dans « À préparer ».",
  livree: "L'argent n'est plus compté comme encaissé, et le bon de fidélité qu'elle a fait gagner, s'il y en a un, est retiré. Pour remettre les pièces en stock, notez-la ensuite « Non retirée ».",
  refusee: "Les pièces revenues en stock ressortent, et l'abandon ne compte plus au client.",
  annulee: "Elle revient « prête au retrait » : ses pièces ressortent du stock. Le client a pu recevoir son annulation : prévenez-le.",
};
const HEURE = new Intl.DateTimeFormat("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

const FAIT: Record<string, string> = {
  defaire: "Geste défait : la commande est revenue à l'étape d'avant.",
  "annuler-retour": "Retour annulé : les pièces et l'argent sont revenus comme avant.",
  "annuler-retour-dit": "Retour annulé : les pièces et l'argent sont revenus comme avant. L'e-mail qui annonçait l'argent au client était déjà parti : dites-lui que c'était une erreur.",
  "annuler-retour-redit": "Retour annulé : les pièces et l'argent sont revenus comme avant. L'e-mail qui annonçait l'argent au client était déjà parti : un autre part le corriger.",
  "paiement-rembourse": "Remboursement noté : la commande est soldée.",
  "geste-livreur": "Prix changé. Appelez le livreur : son bordereau porte encore l'ancien montant.",
  "geste-rendre": "Prix changé. Elle était déjà payée : la différence est à rendre.",
  "geste-fait": "Prix changé : la commande porte le nouveau total.",
  "geste-rien": "Rien à changer : la remise et la livraison sont déjà celles-là.",
  saisie: "Commande enregistrée.",
  comptoir: "Vente enregistrée : remise et payée au comptoir.",
  "appel-confirmee": "Commande confirmée : elle passe à la préparation.",
  "appel-injoignable": "Appel noté : injoignable. La commande attend toujours sa confirmation.",
  "appel-rappeler": "Noté : à rappeler.",
  "appel-refus": "Commande annulée : le client a refusé au téléphone. Le stock est rendu.",
  annuler: "Commande annulée. Le stock est rendu.",
  "annuler-revient": "Commande annulée. Son colis revient : notez « Colis revenu » quand il est là, ses pièces repasseront en vente.",
  "annuler-perdu": "Commande annulée. Son colis est perdu : ses pièces ne sont pas remises en vente.",
  expedier: "Commande expédiée.",
  livrer: "Livraison enregistrée : le paiement est encaissé.",
  "corriger-livraison": "Jour corrigé : le mois de la vente et ce qui en dépend suivent.",
  skanfact: "C'est fait dans SkanFact.",
  "paye-par": "Moyen de paiement corrigé : la caisse du jour suit.",
  "sortie-caisse": "C'est noté : la caisse suit.",
  refuser: "Refus enregistré. Le stock est rendu.",
  "colis-revenu": "Colis revenu : ses pièces sont de nouveau en stock.",
  "colis-perdu": "Colis perdu : il quitte la liste des colis attendus, son stock n'est pas remis.",
  echange: "Échange enregistré : la nouvelle pièce est réservée, il reste à la préparer.",
  "echange-remis": "Échange enregistré : la nouvelle pièce est remise, l'ancienne est notée.",
  reprendre: "C'est noté : imprimez le bordereau, ou envoyez-le au livreur. Le client lit sur sa commande qu'il passe.",
  "annuler-reprise": "Reprise annulée : le livreur ne passe plus.",
  "echange-annule": "Échange annulé : tout est revenu comme avant.",
  "echange-rendu": "Échange annulé : la pièce rendue reste chez vous, comme un retour.",
  "piece-remise": "Pièce revenue : elle est de nouveau en vente.",
  "piece-notee": "C'est noté : la pièce n'est pas remise en vente.",
  "retour-client": "Retour enregistré : les pièces remises en vente sont de nouveau en stock.",
  "retour-deduit": "Retour enregistré : son montant est déduit de ce qu'il devait, rien ne sort de la caisse.",
  "retour-garde": "Retour enregistré : ce qui est revenu n'est pas remis en vente, le stock n'a pas bougé.",
  note: "Note interne enregistrée.",
  consigne: "Consigne enregistrée : le livreur la lit sur le bordereau et dans la tournée.",
  "consigne-retiree": "Consigne retirée.",
  "note-livreur": "C'est noté : la note du client s'imprime sur l'étiquette du colis.",
  "note-gardee": "C'est noté : la note du client ne s'imprime plus sur l'étiquette, et le livreur ne la lit pas.",
  cadeau: "C'est noté : l'étiquette ne dira ni le prix ni ce qu'il y a dans le colis.",
  "cadeau-parti": "C'est noté. Le colis est déjà parti avec son étiquette : appelez le livreur.",
  "cadeau-retire": "C'est noté : ce n'est plus un cadeau, l'étiquette dit de nouveau le prix.",
  vue: "C'est noté : vous l'avez lu.",
  "vue-livreur": "C'est noté : le livreur le lira sur le bordereau et dans la tournée.",
  "consigne-parti": "Consigne enregistrée. Le colis est déjà parti : appelez aussi le livreur.",
  "pieces-arrivees": "C'est noté : toutes les pièces sont là, la commande peut être préparée.",
  prevenu: "C'est noté : le client est prévenu.",
  repondu: "Réponse enregistrée : le client la lit sur sa commande.",
  "repondu-courriel": "Réponse envoyée : le client la reçoit par e-mail, et la lit sur sa commande.",
  "repondu-par-courriel": "Réponse envoyée : le client la reçoit par e-mail.",
  "repondu-a-appeler": "Réponse enregistrée. Il n'a ni compte ni adresse e-mail pour la lire : dites-la-lui au téléphone.",
  ecrit: "Message enregistré : le client le lit sur sa commande.",
  "ecrit-courriel": "Message envoyé : le client le reçoit par e-mail, et le lit sur sa commande.",
  "ecrit-par-courriel": "Message envoyé : le client le reçoit par e-mail.",
  "repondu-telephone": "Réponse envoyée : le client la reçoit sur son téléphone.",
  "ecrit-telephone": "Message envoyé : le client le reçoit sur son téléphone.",
  "demande-corrigee": "Correction appliquée : la commande et son total ont suivi.",
  "demande-annulee": "Commande annulée, à la demande du client : ses articles sont de nouveau en vente.",
  "facture-remise": "Facture remise : le client le lit sur sa commande.",
  "facture-a-remettre": "Facture de nouveau à remettre.",
  lieu: "Lieu changé : les pièces réservées ont suivi.",
  "lieu-ici": "C'est noté : toutes ses pièces se prennent ici.",
  "lieu-partiel": "Lieu changé. Il n'a pas toutes les pièces : les autres se prennent ailleurs, article par article ci-dessous.",
  "lieu-retrait": "Magasin changé. Sa commande le dit au client, sur sa page.",
  modifiee: "Commande modifiée : le stock et le total suivent. Sa commande le dit au client, sur sa page.",
  adresse: "Adresse changée : les frais de livraison suivent. Sa commande le dit au client, sur sa page.",
  "a-livrer": "Elle sera livrée, au lieu du retrait : les frais et le total ont suivi. Sa commande le dit au client, sur sa page.",
  numero: "Numéro ajouté : vous pouvez maintenant le prévenir.",
  contact: "Contact corrigé. Sa commande le dit au client, sur sa page.",
  "contact-parti": "Contact corrigé. Le colis est déjà parti : donnez-le aussi au livreur, son bordereau porte l'ancien.",
  "contact-colis": "Contact corrigé. Le colis est déjà créé chez le transporteur, avec l'ancien : corrigez-le aussi chez lui.",
  "a-la-livraison": "Noté : le client paiera à la livraison.",
  "deja-paye": "C'est noté : la commande est payée, rien ne sera demandé à la remise.",
  "deja-paye-parti": "C'est noté : la commande est payée. Le colis est déjà parti : appelez le livreur, son bordereau demande encore l'argent.",
  "deja-paye-defait": "Paiement défait.",
  "deja-paye-a-la-remise": "Paiement défait : elle se paie de nouveau à la remise.",
  "deja-paye-defait-parti": "Paiement défait. Le colis est déjà parti : appelez le livreur, il doit encaisser à la livraison.",
  "rendre-avance": "C'est noté : l'argent est rendu au client.",
  "rendre-avance-reste": "C'est noté : sa carte a repris ce qu'elle avait payé. Le reste est encore à lui rendre, d'une autre façon.",
  "deja-rendu": "C'était déjà noté : l'argent est rendu.",
  "deja-defait": "Ce paiement était déjà défait : l'écran est à jour.",
  facturation: "C'est noté : la facture sera au nom de la société.",
  reglement: "Règlement enregistré : c'est ce que votre client lira.",
  "facturation-retirer": "C'est noté : la facture sera au nom de la personne qui commande.",
  prise: "C'est noté : vous vous en occupez. Elle paraît dans « À moi ».",
  confiee: "Commande confiée : elle paraît dans sa liste « À moi ».",
  liberee: "Plus personne n'est noté sur cette commande.",
  "retractation-traitee": "Rétractation notée traitée : le client le lit dans son compte.",
  "retractation-repondue": "Rétractation traitée : le client lit votre réponse sur sa commande.",
  "retractation-dite": "Réponse envoyée : le client la lit sur sa commande. Sa demande reste à traiter.",
  "retractation-rouverte": "Rétractation rouverte : elle attend de nouveau d'être traitée.",
  colis: "Colis créé chez le transporteur : son numéro de suivi est noté ci-dessous. Remettez-le au livreur, puis « Marquer expédiée ».",
};

/** Après un geste, la liste du travail qui suit : la prochaine à appeler, le prochain colis à
 *  remettre, la prochaine livraison à noter. Une note ou une facture corrigée : aucune. */
const SUITE: Record<string, [string, string]> = {
  "appel-confirmee": ["a_confirmer", "Commandes à confirmer"],
  "appel-injoignable": ["a_confirmer", "Commandes à confirmer"],
  "appel-rappeler": ["a_confirmer", "Commandes à confirmer"],
  "appel-refus": ["a_confirmer", "Commandes à confirmer"],
  annuler: ["a_confirmer", "Commandes à confirmer"],
  expedier: ["a_preparer", "Colis à préparer"],
  livrer: ["expediees", "Colis en route"],
  refuser: ["expediees", "Les autres colis en route"],
  "colis-revenu": ["expediees", "Les colis en route"],
};
/** Un retrait au magasin : les mots du comptoir (revue de Luna n° 2, G5). */
const SUITE_RETRAIT: Record<string, string> = {
  expedier: "Commandes à préparer",
  livrer: "Commandes à retirer",
  refuser: "Les autres commandes à retirer",
};

const MOTIF_LU = "Le client le lit dans son e-mail d'annulation et dans son compte.";
const REMBOURSER = "Payée en ligne : le remboursement du client se fait depuis votre espace Konnect, l'argent n'est jamais passé par SkanEcom.";

/** L'étiquette d'un cadeau se tait : ce qu'on dit au livreur n'est que sur sa tournée. */
const FAIT_CADEAU: Record<string, string> = {
  consigne: "Consigne enregistrée : le livreur la lit dans la tournée. L'étiquette d'un cadeau n'en dit rien.",
  "vue-livreur": "C'est noté : le livreur le lira dans la tournée. L'étiquette d'un cadeau n'en dit rien.",
};
const FAIT_RETRAIT: Record<string, string> = {
  expedier: "Commande prête au retrait.",
  livrer: "Retrait enregistré : le paiement est encaissé.",
  refuser: "Commande non retirée. Le stock est rendu.",
};

const peut = (role: Role, roles: Role[]) => roles.includes(role);
const CONFIRMER: Role[] = PEUT_CONFIRMER;

/** Ce que l'équipe sait du client — pourquoi il est surveillé ou bloqué, la note de sa fiche : à lire avant d'appeler, de préparer, de livrer. */
function ASavoir({ client, nomDe, maintenant, titre }: { client: NonNullable<Fiche["client"]>; nomDe: (qui: string | null | undefined) => string | null | undefined; maintenant: Date; titre?: string }) {
  const v = client.niveau_risque !== "normal" ? client.vigilance : null;
  // Ses refus à la porte : à dire avant d'appeler, pas seulement dans la colonne d'à côté.
  const refus = client.nb_refus > 0 ? client.nb_refus : 0;
  if (!v && !client.note && !refus) return null;
  const niveau = client.niveau_risque === "bloque" ? "Bloqué pour la vitrine" : "Surveillé";
  return (
    <div className="bo-a-savoir" role="note" aria-label={titre ?? "À savoir sur ce client"}>
      {titre ? <p className="bo-a-savoir-titre">{titre}</p> : null}
      {client.niveau_risque !== "normal" ? (
        <p className={`bo-a-savoir-ligne bo-a-savoir-${client.niveau_risque}`}>
          <Icone nom="alerte" taille={16} />
          <span>
            <strong>{niveau}</strong>{v?.motif ? <> : {v.motif}</> : null}
            {v ? <span className="bo-a-savoir-meta">{v.auteur ? `${nomDe(v.auteur)} · ` : ""}{quand(v.le, maintenant)}</span> : null}
          </span>
        </p>
      ) : null}
      {refus && client.niveau_risque === "normal" ? (
        <p className="bo-a-savoir-ligne bo-a-savoir-surveille">
          <Icone nom="alerte" taille={16} />
          <span>
            <strong>{refus} colis refusé{refus > 1 ? "s" : ""} à la porte</strong> sur {client.nb_commandes} commande{client.nb_commandes > 1 ? "s" : ""} :
            faites-lui confirmer qu&apos;il sera là et qu&apos;il paiera.
          </span>
        </p>
      ) : null}
      {client.note ? (
        <p className="bo-a-savoir-ligne">
          <Icone nom="note" taille={16} />
          <span><strong>Note de l&apos;équipe</strong> : {client.note}</span>
        </p>
      ) : null}
    </div>
  );
}

function etapeDe(statut: string): string {
  if (statut === "recue" || statut === "a_arbitrer") return "a_confirmer";
  if (statut === "confirmee") return "a_preparer";
  if (statut === "expediee") return "expediees";
  return "cloturees";
}

/** Le début du commentaire que la base écrit quand le client corrige sa commande (…_corriger_commande). */
const CORRIGEE_PAR_LE_CLIENT = "Corrigée par le client : ";
/** Demandée au suivi sans compte, appliquée par l'équipe après l'avoir rappelé (clients N062). */
const CORRIGEE_A_SA_DEMANDE = "Corrigée à la demande du client : ";
/** … et celui d'un changement de lieu (…_lieu_des_commandes). */
const LIEU_CHANGE = "Lieu changé : ";
/** … et ceux d'un changement par la boutique : l'adresse, ou qui commande et qui reçoit (…_a_qui_on_livre). */
const CHANGE = /^(Adresse changée|Prix changé|Contact corrigé) : /;
/** … et ceux d'un règlement à échéance, reçu, revenu impayé ou convenu (…_paiement_a_echeance). */
const REGLEMENT = /^(Règlement [^:]+|Chèque revenu impayé|Traite revenue impayée) : /;
/** … le moyen de paiement corrigé après coup (…_caisse_du_magasin). */
const PAYE_AU_MAGASIN = /^Payée (en espèces|par carte|par chèque|par virement)/;
/** … la facture faite ici, ou son avoir (…_facture_simple). */
const FACTURE = /^(Facture|Avoir) (FA|AV)-\d{4}-\d+ fait/;
/** … et ceux des pièces qui voyagent (…_envois_entre_magasins). */
const ENVOI = /^(Envoyé|Reçu à [^:]+|Prise à [^:]+|Réception défaite|Envoi défait) : /;

/** … ceux d'un échange (…_echange_contre) : le début du commentaire, et le titre à l'historique. */
const DEBUTS_ECHANGE: [string, string][] = [
  ["Le livreur va reprendre ", "Pièce à reprendre chez le client"], ["Le livreur ne passe plus ", "Reprise annulée"],
  ["Retour du client : ", "Retour du client"], ["Retour annulé ", "Retour annulé"],
  ["Déduit de ce qu'il devait : ", "Déduit de ce qu'il devait"], ["De nouveau à régler : ", "De nouveau à régler"],
  ["Échange : ", "Pièce échangée"], ["Échange annulé ", "Échange annulé"], ["Échange refusé ", "Échange refusé à la porte"], ["Pièce de l'échange ", "Pièce de l'échange"],
];
const debutEchange = (c: string | null) => DEBUTS_ECHANGE.find(([d]) => c?.startsWith(d)) ?? null;

function libelleEvenement(e: Fiche["historique"][number], retrait: boolean, f: Pick<Fiche, "origine" | "canal" | "sur_place" | "reglement"> & { echange?: boolean; rien?: boolean }): string {
  if (e.commentaire?.startsWith(CORRIGEE_PAR_LE_CLIENT)) return "Nom ou adresse corrigés par le client";
  if (e.commentaire?.startsWith(CORRIGEE_A_SA_DEMANDE)) return "Nom ou adresse corrigés à la demande du client";
  if (e.commentaire?.startsWith(LIEU_CHANGE)) return "Lieu changé";
  const change = CHANGE.exec(e.commentaire ?? "");
  if (change) return change[1];
  if (e.avant === e.apres && debutEchange(e.commentaire)) return debutEchange(e.commentaire)![1];
  const reglement = REGLEMENT.exec(e.commentaire ?? "");
  if (reglement) return reglement[1];
  const facture = e.avant === e.apres ? FACTURE.exec(e.commentaire ?? "") : null;
  if (facture) return facture[1] === "Avoir" ? "Avoir fait" : "Facture faite";
  if (e.avant === e.apres && e.commentaire && JOUR_CORRIGE.test(e.commentaire)) return retrait ? "Jour du retrait corrigé" : "Jour de la livraison corrigé";
  if (e.avant === e.apres && e.commentaire && PAYE_AU_MAGASIN.test(e.commentaire)) return "Moyen de paiement corrigé";
  const envoi = ENVOI.exec(e.commentaire ?? "");
  if (envoi) return envoi[1] === "Envoyé" ? "Pièces envoyées" : envoi[1].startsWith("Reçu") ? `Pièces reçues${envoi[1].slice(4)}` : envoi[1].startsWith("Prise") ? `Tout pris${envoi[1].slice(5)}` : envoi[1];
  // Tout autre geste sans changement d'étape porte son nom, pas celui de l'étape.
  if (e.avant === e.apres && e.commentaire) return nommeLeGeste(e.commentaire).titre;
  if (e.avant === null) {
    if (f.echange) return "Échange enregistré par l'équipe";
    if (f.origine !== "manuelle") return "Commande passée sur la boutique";
    return f.sur_place ? "Vente saisie au comptoir" : `Commande saisie par l'équipe, reçue ${canalDe(f.canal)?.par ?? "hors de la vitrine"}`;
  }
  if (f.sur_place && e.apres === "livree") return f.echange ? "Remise au client" : f.reglement ? "Remise au client, à régler plus tard" : "Remise au client, payée au comptoir";
  switch (e.apres) {
    case "confirmee": return "Confirmée";
    case "expediee": return retrait ? "Prête au retrait" : "Expédiée";
    case "livree": return f.reglement?.avance && f.reglement.regle_millimes ? (retrait ? "Retirée, déjà payée" : "Livrée, déjà payée") : f.reglement ? `${retrait ? "Retirée" : "Livrée"}, à régler ${f.reglement.avance ? "à la boutique" : "plus tard"}` : f.rien ? (retrait ? "Retirée, rien à payer" : "Livrée, rien à encaisser") : retrait ? "Retirée et payée au comptoir" : "Livrée, le livreur a encaissé";
    case "refusee":
      return retrait
        ? `Non retirée — ${(LIBELLES_ORIGINE_NON_RETRAIT[e.origine_refus ?? ""] ?? "").toLowerCase()}`
        : `Refusée à la livraison — ${(LIBELLES_ORIGINE_REFUS[e.origine_refus ?? ""] ?? "").toLowerCase()}`;
    case "annulee": return "Annulée";
    default: return libelleStatut(e.apres);
  }
}

type EtapeProgression = { cle: string; libelle: string; etat: "fait" | "courant" | "a_venir" | "echec"; quand: string | null };

/** La frise d'une commande : reçue, confirmée, expédiée, livrée (en
 *  retrait : prête, retirée) — ou arrêtée en route (annulée, refusée). */
function progressionDe(f: Fiche): EtapeProgression[] {
  const retrait = f.mode_livraison === "retrait";
  const ordre = ["recue", "confirmee", "expediee", "livree"];
  const rang = f.statut === "a_arbitrer" ? 0 : ordre.indexOf(f.statut);
  const etapes: EtapeProgression[] = [
    { cle: "recue", libelle: "Reçue", etat: "fait", quand: f.cree_le },
    { cle: "confirmee", libelle: "Confirmée", etat: "a_venir", quand: f.confirmee_le },
    { cle: "expediee", libelle: retrait ? "Prête" : "Expédiée", etat: "a_venir", quand: f.expediee_le },
    { cle: "livree", libelle: retrait ? "Retirée" : "Livrée", etat: "a_venir", quand: f.livree_le },
  ];
  if (f.statut === "annulee" || f.statut === "refusee") {
    const faites = etapes.filter((e) => e.quand).length;
    const fin = { cle: f.statut, libelle: f.statut === "annulee" ? "Annulée" : retrait ? "Non retirée" : "Refusée", etat: "echec" as const, quand: f.cloturee_le };
    return [...etapes.slice(0, Math.max(1, faites)).map((e) => ({ ...e, etat: "fait" as const })), fin];
  }
  return etapes.map((e, i) => ({ ...e, etat: i < rang || f.statut === "livree" ? "fait" : i === rang + 1 ? "courant" : i <= rang ? "fait" : "a_venir" }));
}

export async function generateMetadata({ params }: { params: Promise<{ numero: string }> }): Promise<Metadata> {
  return { title: (await params).numero };
}

export default async function FicheCommande({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; numero: string }>;
  searchParams: Promise<{ fait?: string; erreur?: string; geste?: string; info?: string; montant?: string; reste?: string; skanfact?: string; remplacer?: string; combien?: string }>;
}) {
  const [{ slug, numero }, messages] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const nomDe = await nomsEquipe(boutique.boutique_id);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_commande", { p_boutique_id: boutique.boutique_id, p_numero: numero });
  if (error) throw new Error(`Commande illisible : ${error.message}`);
  // Quelqu'un qui ne travaille qu'à un lieu suit le lien d'une commande d'ailleurs : le dire, elle existe.
  if (!data && boutique.lieu) {
    redirect(`/gestion/${slug}?${new URLSearchParams({ erreur: `La commande ${numero} n'est pas dans « ${boutique.lieu} », où vous travaillez : elle part d'un autre lieu, ou ce numéro n'existe pas.` })}`);
  }
  if (!data) notFound();
  const f = data as Fiche;
  // Un compte e-mail n'a pas prouvé son numéro : seul un compte SMS confirmé est « vérifié ».
  const { data: verifiees } = f.client?.compte
    ? await sb.rpc("gestion_numeros_verifies", { p_boutique_id: boutique.boutique_id, p_commandes: [f.numero] })
    : { data: [] };
  const numeroVerifie = ((verifiees as string[] | null) ?? []).includes(f.numero);
  // Le dernier geste, s'il se défait encore (24 heures, rien d'engagé après ; migration …_defaire_geste).
  const { data: lueDefaire } = await sb.rpc("gestion_geste_defaisable", { p_boutique_id: boutique.boutique_id, p_numero: f.numero });
  const defaire = (lueDefaire ?? null) as { possible: boolean; raison?: string | null; de?: string; vers?: string; jusqu_a?: string; pas_recue?: boolean; role?: boolean } | null;
  // La rétractation demandée par le client depuis son compte (migration …_retractation_suivie).
  const { data: lueRetractation } = await sb.from("commandes")
    .select("retractation_demandee_le, retractation_message, retractation_lignes, retractation_traitee_le, retractation_reponse, retractation_reponses, facture_remise_le")
    .eq("boutique_id", boutique.boutique_id).eq("numero", f.numero).maybeSingle();
  const retractation = lueRetractation as { retractation_demandee_le: string | null; retractation_message: string | null; retractation_lignes: { ligne_id: string; quantite: number }[] | null; retractation_traitee_le: string | null; retractation_reponse: string | null; retractation_reponses: { le: string; texte: string }[]; facture_remise_le: string | null } | null;
  // La marge de la commande (réglage achats.suivi ; la direction, et la comptabilité si la boutique les lui ouvre).
  const achats = await etatAchats(sb, boutique.boutique_id);
  const [{ data: lueMarge }, horsTva] = achats.lisible
    ? await Promise.all([
      sb.rpc("gestion_marge_commande", { p_boutique_id: boutique.boutique_id, p_numero: f.numero }),
      boutiqueSansTva(sb, boutique.boutique_id),
    ])
    : [{ data: null }, false];
  // Annulée ou refusée, elle n'a rien rapporté : pas de marge à montrer (bêta, Slim S017).
  const marge = f.statut === "annulee" || f.statut === "refusee" ? null : lueMarge as MargeCommande | null;
  // Qui s'en occupe (la répartition dans l'équipe, migration 125500).
  const { data: lusPrise } = await sb.rpc("gestion_prise_en_charge", { p_boutique_id: boutique.boutique_id, p_numero: f.numero });
  const prise = lusPrise as { pris_par: string | null; pris_le: string | null; moi: string; peut_confier: boolean; equipe: { user_id: string; email: string; role: string }[] } | null;
  const prisPar = prise?.pris_par ? prise.equipe.find((m) => m.user_id === prise.pris_par) : null;
  const ouverte = !["livree", "refusee", "annulee"].includes(f.statut);
  // Les SMS / messages WhatsApp partis au client (réglage commande.messages_client).
  const { data: lusMessages } = await sb.rpc("gestion_messages_commande", { p_boutique_id: boutique.boutique_id, p_numero: f.numero });
  const messagesClient = ((lusMessages ?? []) as { evenement: string; canal: string; etat: string; le: string; erreur: string | null }[]);
  // Ce que SkanFact sait de la commande (module skanfact) : sa facture, ses paiements, ses avoirs.
  const { data: sf } = await sb.rpc("gestion_skanfact_commande", { p_boutique_id: boutique.boutique_id, p_numero: f.numero });
  // Le transporteur habituel de la boutique (Réglages → Livraison) : l'expédition
  // part de lui, au lieu d'un champ vide à retaper à chaque colis (recette du 05/10).
  const { data: transporteurRegle } = f.statut === "confirmee" && !f.transporteur
    ? await sb.from("reglages").select("valeur").eq("boutique_id", boutique.boutique_id).eq("cle", "livraison.transporteur").maybeSingle()
    : { data: null };
  // Avant de partir : un message que personne n'a lu, l'appel qu'il a demandé (…_avant_de_partir ; clients N072).
  const avantDePartir = f.statut === "confirmee" && EXPEDIER.includes(boutique.role) 
    ? ((await sb.rpc("gestion_avant_de_partir", { p_boutique_id: boutique.boutique_id, p_numeros: [f.numero] })).data ?? []) as Attente[] : [];
  const quandMeme = avantDePartir.some(attendEncore);
  const transporteurParDefaut = typeof transporteurRegle?.valeur === "string" ? transporteurRegle.valeur : "";
  // Le transporteur connecté (migration 125700) : « Créer le colis » chez lui.
  const { data: tb } = f.statut === "confirmee" ? await sb.rpc("gestion_transporteur_branche", { p_boutique_id: boutique.boutique_id }) : { data: null };
  const transporteurBranche = (tb as string | null) ?? null;
  // Les transporteurs déjà utilisés par la boutique : on choisit au lieu de retaper (et de mal orthographier).
  const { data: tu } = f.statut === "confirmee"
    ? await sb.from("commandes").select("transporteur").eq("boutique_id", boutique.boutique_id).not("transporteur", "is", null)
        .order("expediee_at", { ascending: false }).limit(300)
    : { data: null };
  const transporteursConnus = [...new Set([transporteurParDefaut, ...((tu ?? []) as { transporteur: string | null }[]).map((t) => (t.transporteur ?? "").trim())].filter(Boolean))].slice(0, 12);
  const etatSkanFact = sf as EtatFactureSkanFact | null;
  // La facture simple, dans toutes les formules : faite, à faire, ou ce qui l'empêche (…_facture_simple).
  const { data: lueFacture } = await sb.rpc("gestion_facture_commande", { p_boutique_id: boutique.boutique_id, p_numero: f.numero });
  const factureSimple = lueFacture as FactureDeCommande | null;
  // Chèque, virement, échéance : pour les clients professionnels, quand la boutique l'a allumé (ou l'avait).
  const { data: rg } = await sb.rpc("gestion_reglement_commande", { p_boutique_id: boutique.boutique_id, p_numero: f.numero });
  const reglement = rg as ReglementDeCommande | null;
  // Après un appel : la prochaine commande à appeler, sans repasser par la liste (20 appels le matin).
  const { data: file } = messages.fait && SUITE[messages.fait]?.[0] === "a_confirmer"
    ? await sb.rpc("gestion_prochain_appel", { p_boutique_id: boutique.boutique_id, p_sauf: f.numero })
    : { data: null };
  const suivante = file as ProchainAppel | null;
  const { data: rc } = f.statut === "expediee" && f.mode_livraison !== "retrait"
    ? await sb.from("reglages").select("valeur").eq("boutique_id", boutique.boutique_id).eq("cle", "stock.retour_au_colis_revenu").maybeSingle()
    : { data: null };
  const retourAuColis = rc?.valeur === true;
  // Son colis est déclaré chez un transporteur branché (gestion_noter_colis) : l'annuler ici ne l'annule pas là-bas.
  const { data: cr } = f.statut === "expediee" && CONFIRMER.includes(boutique.role)
    ? await sb.from("commandes").select("colis_reference").eq("boutique_id", boutique.boutique_id).eq("numero", f.numero).maybeSingle()
    : { data: null };
  const colisCree = cr?.colis_reference ? f.transporteur ?? "le transporteur" : null;
  // Refusée (réglage stock.retour_au_colis_revenu) ou annulée en route, le colis encore dehors : le stock attend.
  const partieAnnulee = f.statut === "annulee" && Boolean(f.expediee_le);
  const { data: rs } = f.statut === "refusee" || partieAnnulee
    ? await sb.from("commandes").select("stock_reintegre, colis_perdu_le").eq("boutique_id", boutique.boutique_id).eq("numero", f.numero).maybeSingle()
    : { data: null };
  // Perdu ou détruit par le livreur : il ne reviendra pas, son stock n'est pas remis.
  const colisPerdu = (rs as { colis_perdu_le?: string | null } | null)?.colis_perdu_le ?? null;
  const colisEnRetour = (f.statut === "refusee" || partieAnnulee) && rs?.stock_reintegre === false && !colisPerdu;
  // Passée à un prix corrigé depuis (un import de prix annulé, un zéro oublié) : le savoir avant l'envoi (…_commandes_au_prix_casse.sql).
  const { data: lusPrix } = ["a_arbitrer", "recue", "confirmee", "expediee"].includes(f.statut)
    ? await sb.rpc("gestion_commande_prix", { p_boutique_id: boutique.boutique_id, p_numero: f.numero })
    : { data: null };
  const prixCasses = (lusPrix ?? []) as LignePrixCasse[];
  // Livrée : les pièces que le client rapporte (…_motifs_retour_client.sql).
  const { data: lr } = f.statut === "livree"
    ? await sb.rpc("gestion_retours_commande", { p_boutique_id: boutique.boutique_id, p_numero: f.numero })
    : { data: null };
  const retoursClient = lr as RetoursCommande | null;
  // Le livreur doit passer reprendre une pièce (…_reprise), et rien porter.
  const { data: lueReprise } = f.statut === "livree"
    ? await sb.rpc("gestion_reprises", { p_boutique_id: boutique.boutique_id, p_numero: f.numero })
    : { data: null };
  const reprise = ((lueReprise ?? []) as Reprise[])[0] ?? null;
  // Les échanges (…_echange_contre) : ceux faits sur cette commande, ou celui qu'elle est.
  const { data: lueEchange } = await sb.rpc("gestion_echange", { p_boutique_id: boutique.boutique_id, p_numero: f.numero });
  const echange = lueEchange as EtatEchange | null;
  const estEchange = echange?.lui ?? null;
  // Le dernier retour, s'il s'annule encore (migration …_annuler_retour).
  const { data: la } = retoursClient?.retours.length
    ? await sb.rpc("gestion_retour_annulable", { p_boutique_id: boutique.boutique_id, p_numero: f.numero })
    : { data: null };
  const retourAnnulable = la as RetourAnnulable | null;
  // La facture au nom d'une société (migration …_facturation_commande) : demandée au tunnel, ou notée ici.
  const { data: fa } = await sb.rpc("gestion_facturation", { p_boutique_id: boutique.boutique_id, p_numero: f.numero });
  const fact = fa as EtatFacturation | null;
  // Ce que le client a dit de sa commande (pas reçue, en retard, un échange), et de quoi on doit
  // encore le prévenir (…_demandes_client, …_client_prevenu).
  const [{ data: ld }, { data: lp }] = await Promise.all([
    sb.rpc("gestion_demandes_commande", { p_boutique_id: boutique.boutique_id, p_numero: f.numero }),
    sb.rpc("gestion_prevenir", { p_boutique_id: boutique.boutique_id, p_numero: f.numero }),
  ]);
  const demandes = (ld ?? []) as DemandeLue[];
  const prevenir = lp as Prevenir | null;
  // Colis parti : une remise s'accorde encore, si le livreur le sait ; livrée, c'est un autre geste (…_un_geste_en_route).
  const { data: lueRemise } = peut(boutique.role, REGLER) && !f.sur_place && ["expediee", "livree"].includes(f.statut)
    ? await sb.rpc("gestion_prix_en_route", { p_boutique_id: boutique.boutique_id, p_numero: f.numero })
    : { data: null };
  const prixEnRoute = lueRemise as PrixEnRoute | null;
  // Son bordereau est imprimé : un prix changé, un paiement noté ou défait depuis le départ, il ne le sait que si on l'appelle.
  const payeeAvance = Boolean(f.reglement?.avance);
  const pourLeLivreur = f.statut === "expediee" && f.mode_livraison === "domicile" && (f.mode_paiement === "cod" || payeeAvance)
    ? aDireAuLivreur({ total: f.total_millimes, payeeAvance, changements: prevenir?.changements, partieLe: f.expediee_le, recus: reglement?.reglements ?? [] }) : null;
  const direLivreur = pourLeLivreur ? direAuLivreur(pourLeLivreur, payeeAvance) : null;

  const role = boutique.role;
  const maintenant = new Date();
  const action = `/gestion/${slug}/commandes/${f.numero}/action`;
  const aConfirmer = f.statut === "recue" || f.statut === "a_arbitrer";
  // Annulée d'office si personne ne la confirme (réglage commande.expiration_heures) : quand, dit par la base
  // avec la règle même de la tâche de l'heure (…_echeance_commande).
  const { data: lueEcheance } = aConfirmer
    ? await sb.rpc("gestion_echeance_commande", { p_boutique_id: boutique.boutique_id, p_numero: f.numero })
    : { data: null };
  const echeance = phraseEcheance(lueEcheance as Echeance | null, maintenant);
  // Une précommande qui attend son arrivage (annulée ou refusée, elle n'attend plus rien).
  const attendArrivage = f.en_attente_arrivage && ["a_arbitrer", "recue", "confirmee"].includes(f.statut);
  const aRecevoir = f.lignes.reduce((n, l) => n + (l.precommande && !l.precommande_servie_le ? l.quantite : 0), 0);
  const articles = f.lignes.reduce((n, l) => n + l.quantite, 0);
  // Les articles se changent tant que la commande n'est pas partie (à l'appel de confirmation).
  const { data: dm } = CONFIRMER.includes(boutique.role) && ["a_arbitrer", "recue", "confirmee"].includes(f.statut)
    ? await sb.rpc("gestion_commande_modifiable", { p_boutique_id: boutique.boutique_id, p_numero: f.numero })
    : { data: null };
  // L'adresse aussi, payée à la livraison ; à retirer au magasin, elle peut finalement être livrée (bêta, Slim S033).
  // Chez le client : on écrit au livreur jusqu'à la porte (alpha, Nadia N078). Parti, son bordereau est déjà imprimé : l'écran dit de l'appeler.
  const auLivreur = f.mode_livraison === "domicile" && !f.sur_place && ["a_arbitrer", "recue", "confirmee", "expediee"].includes(f.statut);
  const colisParti = f.statut === "expediee";
  // Le bordereau n'imprime qu'une chose, la consigne, sinon la note du client (alpha, Mourad N075) : la première consigne part donc d'elle.
  const consigneDepart = consigneDeDepart({ consigne: f.consigne_livreur, note_client: f.note_client, note_au_livreur: f.note_au_livreur });
  const adresseModifiable = CONFIRMER.includes(boutique.role) && ["a_arbitrer", "recue", "confirmee"].includes(f.statut)
    && !f.sur_place && (f.mode_livraison === "domicile" || !estEchange) && (f.mode_paiement === "cod" || (f.mode_paiement === "echeance" && (f.reglement?.avance || !f.reglement?.regle_millimes)));
  const { data: gv } = adresseModifiable ? await sb.from("gouvernorats").select("code, nom_fr").eq("actif", true).order("position") : { data: null };
  const gouvernoratsListe = ((gv ?? []) as { code: string; nom_fr: string }[]).map((g) => ({ code: g.code, nom: g.nom_fr }));
  const codeGouvernorat = gouvernoratsListe.find((g) => g.nom === f.livraison.gouvernorat || g.code === f.livraison.gouvernorat)?.code ?? "";
  const modifiable = (dm as { ok: boolean; lignes?: LigneModifiable[] } | null)?.ok ? (dm as { lignes: LigneModifiable[] }).lignes : null;
  // Un chiffre faux, un cadeau pour quelqu'un d'autre : même en route, tant que le client ne l'a pas (Slim S018).
  // Le numéro qui manque (vendue au comptoir, puis échangée) : qui a le client devant lui l'ajoute (Mourad N104).
  const contactModifiable = (CONFIRMER.includes(boutique.role) || (!f.contact.telephone && PEUT_SAISIR.includes(boutique.role))) && ["a_arbitrer", "recue", "confirmee", "expediee"].includes(f.statut) && !f.sur_place;
  const autreRecoit = !f.sur_place && !!(f.livraison.nom || f.livraison.telephone);
  const prenom = prenomDuClient(f.contact);
  // (un échange s'annule de sa carte : la pièce rendue et l'argent suivent)
  const annulable = !estEchange && (aConfirmer || f.statut === "confirmee");
  // Des pièces devaient venir d'un autre lieu, et le sien les a maintenant toutes (alpha, Mourad N064).
  const ailleurs = f.lignes.flatMap((l) => l.prises ?? []).reduce((n, p) => n + (p.ici ? 0 : p.quantite), 0);
  const monLieu = f.lieux?.find((l) => l.id === f.lieu?.id);
  const toutEstIci = ailleurs > 0 && Boolean(monLieu && monLieu.articles > 0 && monLieu.complets >= monLieu.articles);
  // Pourquoi ce lieu-là, ou lequel serait mieux (alpha, Mourad N094). Un retrait garde le magasin où le client vient.
  const depart = f.lieu && f.lieux && f.mode_livraison === "domicile" && !f.sur_place && !toutEstIci ? departDeLaFiche(f.lieu, f.lieux) : null;
  const echangeEgal = estEchange !== null && f.total_millimes === 0;
  // Tout a été rendu avant d'être facturé : il n'y a plus rien à envoyer à SkanFact.
  const toutRendu = Boolean(factureSimple?.tout_rendu);
  // Tout pris sur un avoir (ou un code) : « 0,000 TND à la livraison » ne disait rien (alpha, mourad N074).
  const rienAEncaisser = f.total_millimes === 0;
  const pourquoiRienAEncaisser = echangeEgal ? (estEchange.offert_millimes > 0 ? "L'écart est offert" : "L'ancienne pièce couvre la nouvelle") : f.par_avoir_millimes > 0 ? "Réglée avec un avoir" : "Tout est offert";
  const retrait = f.mode_livraison === "retrait";
  // Un échange : ce que l'ancienne pièce couvre, l'écart offert, la livraison retenue sur l'écart.
  const parts = partsEchange(f, estEchange?.credit_millimes);
  // Payée en ligne (Konnect) : rien à encaisser, et un remboursement se fait chez Konnect.
  const enLigne = f.mode_paiement === "konnect" && !f.sur_place;
  // Chèque ou virement, plus tard : le livreur n'encaisse rien, tout se suit dans Encaissements.
  const plusTard = f.mode_paiement === "echeance" && f.reglement ? f.reglement : null;
  // Ce qu'il doit encore : les pièces rapportées, l'écart d'un échange, déjà déduits.
  const resteDu = plusTard ? resteDe(plusTard, f.total_millimes) : 0;
  const regleEnPartie = plusTard && resteDu <= 0 && (plusTard.regle_millimes ?? 0) > 0 && plusTard.regle_millimes! < f.total_millimes;
  const ditDu = plusTard ? (regleEnPartie ? `dont ${formatePrix(plusTard.regle_millimes!)} réglés, le reste déduit` : resteDu <= 0 ? (plusTard.avance ? `déjà payés ${commentReglee(plusTard)}${plusTard.a_rendre_millimes ? `, et ${formatePrix(plusTard.a_rendre_millimes)} à lui rendre` : ""}` : plusTard.regle_millimes ? "réglés" : "déduits, rien à régler") : resteDu < f.total_millimes ? `dont ${formatePrix(resteDu)} encore à régler ${direReglement(plusTard)}` : `à régler ${direReglement(plusTard)}`) : "";
  const payeeEnLigne = enLigne && f.statut_paiement === "paye";
  const statut = libelleStatut(f.statut, f.mode_livraison);
  const saisie = f.origine === "manuelle" ? canalDe(f.canal) ?? canalDe("autre") : undefined;
  const fait = messages.fait === "appel-confirmee" && attendArrivage
    ? "Commande confirmée : elle attend son arrivage, puis passe à la préparation."
    : messages.fait === "livrer" && echangeEgal ? "C'est noté : le client a sa nouvelle pièce."
    : messages.fait === "livrer" && rienAEncaisser ? (retrait ? "Retrait enregistré, rien à encaisser." : "Livraison enregistrée, rien à encaisser.")
    : messages.fait === "livrer" && payeeEnLigne ? (retrait ? "Retrait enregistré (payée en ligne)." : "Livraison enregistrée (payée en ligne).")
    : messages.fait === "regle" ? `Règlement noté : ${formatePrix(Number(messages.montant) || 0)}.${Number(messages.reste) > 0 ? ` Il reste ${formatePrix(Number(messages.reste))}.` : " Tout est réglé."}`
    : messages.fait === "regle_annule" ? `Règlement annulé : ${formatePrix(Number(messages.montant) || 0)} redeviennent dus.${messages.skanfact ? " Il était déjà parti dans SkanFact : corrigez-le aussi là-bas." : ""}`
    : messages.fait === "livrer" && plusTard?.avance && resteDu <= 0 ? `${retrait ? "Retrait enregistré" : "Livraison enregistrée"} (déjà payée).`
    : messages.fait === "livrer" && plusTard ? `${retrait ? "Retrait enregistré" : "Livraison enregistrée"}. Son règlement se suit ci-dessous et dans Encaissements.`
    : messages.fait === "comptoir" && plusTard ? "Vente enregistrée : le client est reparti avec ses articles. Son règlement se suit ci-dessous et dans Encaissements."
    : messages.fait === "refuser" && colisEnRetour ? "Refus enregistré. Le colis revient : son stock sera rendu quand vous cliquerez « Colis revenu »."
    : messages.fait?.startsWith("deja-paye-") && messages.skanfact ? `${FAIT[messages.fait]} Il était déjà parti dans SkanFact : corrigez-le aussi là-bas.`
    : messages.fait ? ((retrait ? FAIT_RETRAIT[messages.fait] : f.cadeau ? FAIT_CADEAU[messages.fait] : undefined) ?? FAIT[messages.fait]) : undefined;

  const etapeDefaite = (x: string) => (f.sur_place ? ETAPE_DEFAITE_COMPTOIR[x] : retrait ? ETAPE_DEFAITE_RETRAIT[x] : undefined) ?? ETAPE_DEFAITE[x] ?? x;

  // Le client l'a corrigée lui-même (réglage commande.correction_client) : à côté de l'adresse, ce qui a changé.
  const correction = [...f.historique].reverse().find((e) => e.commentaire?.startsWith(CORRIGEE_PAR_LE_CLIENT)) ?? null;
  const noteCorrection = correction ? (
    <p className="bo-adresse-corrigee">
      <b>Corrigée par le client</b> {quand(correction.le, maintenant)}
      <span className="discret">{correction.commentaire!.slice(CORRIGEE_PAR_LE_CLIENT.length)}</span>
    </p>
  ) : null;

  // Notée après coup, son heure n'est pas connue : le jour seul.
  const livreeQuand = f.livree_le ? (f.sur_place ? null : jourSeul(f.livree_le, f.expediee_le, maintenant)) ?? quand(f.livree_le, maintenant) : "";
  const journal = [
    ...f.historique.map((e) => {
      const texte = libelleEvenement(e, retrait, { ...f, echange: estEchange !== null, rien: f.total_millimes === 0 || payeeEnLigne });
      // Son titre vient de la phrase elle-même : la suite fait le détail (un contact corrigé a sa mise en forme à lui).
      const geste = e.avant === e.apres && e.commentaire && !CHANGE.test(e.commentaire) ? nommeLeGeste(e.commentaire) : null;
      return {
      le: e.le,
      texte,
      detail: geste?.titre === texte ? geste.detail : e.commentaire?.startsWith(CORRIGEE_PAR_LE_CLIENT) ? e.commentaire.slice(CORRIGEE_PAR_LE_CLIENT.length)
        : e.commentaire?.startsWith(CORRIGEE_A_SA_DEMANDE) ? e.commentaire.slice(CORRIGEE_A_SA_DEMANDE.length)
        : e.commentaire?.startsWith(LIEU_CHANGE) ? e.commentaire.slice(LIEU_CHANGE.length) : e.commentaire?.replace(REGLEMENT, "").replace(ENVOI, "").replace(/^Contact corrigé : (.*)$/, (_, x: string) => contactChange(x)).replace(CHANGE, "").replace(JOUR_CORRIGE, "").replace(/^(Retour du client|Déduit de ce qu'il devait|De nouveau à régler) : /, "")
          // « Annulée » est déjà le titre de la ligne.
          .replace(e.apres === "annulee" ? /^Annulée / : /^$/, "") ?? null,
      // Sans auteur : la commande passée par l'acheteur, ou un geste du système.
      auteur: e.commentaire?.startsWith(CORRIGEE_PAR_LE_CLIENT) ? "le client" : nomDe(e.auteur) ?? (e.avant === null ? (f.origine === "vitrine" ? "boutique en ligne" : "saisie") : "système"),
      cle: `e-${e.le}`,
      };
    }),
    ...f.appels.map((a) => ({
      le: a.le,
      texte: `${LIBELLES_CANAL[a.canal] ?? a.canal} · ${LIBELLES_RESULTAT[a.resultat] ?? a.resultat}`,
      detail: a.note,
      auteur: nomDe(a.auteur) ?? "équipe",
      cle: `a-${a.le}`,
    })),
  ].sort((x, y) => x.le.localeCompare(y.le));

  const whatsapp = lienWhatsApp(
    f.contact.telephone,
    messageConfirmation({
      prenom, boutique: boutique.nom, numero: f.numero, totalMillimes: f.total_millimes, articles, ville: f.livraison.ville,
      retraitA: retrait ? (f.retrait?.ville ?? boutique.nom) : null,
      payee: payeeEnLigne, plusTard: plusTard ? { reste_millimes: resteDu, comment: direReglement(plusTard) } : null, jePaie: f.cadeau_je_paie,
    }),
  );
  // Trois appels de suite sans réponse, et rien de sa part depuis : un dernier message, puis libérer les articles (nadia N091).
  const manques = f.appels.length - 1 - f.appels.findLastIndex((a) => a.resultat !== "injoignable");
  const dernierManque = f.appels[f.appels.length - 1]?.le ?? "";
  const sansReponse = manques >= 3 && !demandes.some((d) => d.cree_le > dernierManque) ? manques : 0;
  const progression = progressionDe(f);
  const jumelle = f.autres.find((o) => o.doublon);
  // Des pièces dans un autre magasin, ou en route : lesquelles, et « Tout est arrivé » (même si l'autre n'a rien noté).
  const attend = f.attend?.length ? f.attend : null;
  const piecesAttendues = attend ? (
    <div className="bo-attend" role="status">
      <p><Icone nom="camion" taille={16} /> <span><b>Tout n&apos;est pas encore là : {ceQuiManque(attend)}.</b> {retrait ? `Prévenez ${prenom} quand tout est là, pas avant.` : "Le colis se ferme quand tout est là."}</span></p>
      <ul role="list">
        {attend.map((a) => (
          <li key={`${a.variante_id}-${a.lieu}-${a.en_route}`}>
            <b className="tabular-nums">{a.quantite} ×</b> {a.nom}{a.libelle ? ` · ${a.libelle}` : ""}{" "}
            <span className="discret">{a.en_route ? `en route depuis ${a.lieu}${a.envoye_le ? `, ${quand(a.envoye_le, maintenant)}` : ""}` : `à ${a.lieu}, pas encore envoyée${a.quantite > 1 ? "s" : ""}`}</span>
          </li>
        ))}
      </ul>
      {peut(role, EXPEDIER) ? (
        <form action={action} method="post" className="bo-boutons">
          <input type="hidden" name="action" value="pieces-arrivees" />
          <button type="submit" className="btn btn-second btn-petit"><Icone nom="coche" taille={14} /> Tout est arrivé{f.lieu ? ` à ${f.lieu.nom}` : ""}</button>
          <Link href={`/gestion/${slug}/stock/envois`} className="btn btn-fantome btn-petit"><Icone nom="echange" taille={14} /> Entre magasins</Link>
        </form>
      ) : null}
    </div>
  ) : null;
  // Prévenir ce client : le message prêt, selon ce qu'il y a à lui dire.
  // Ce qu'il rend, choisi dans son compte (…_retractation_par_article).
  const rendDemande = (retractation?.retractation_lignes ?? []).flatMap((x) => {
    const l = retoursClient?.lignes.find((y) => y.ligne_id === x.ligne_id);
    return l ? [`${x.quantite} × ${l.nom}${l.libelle ? ` · ${l.libelle}` : ""}`] : [];
  });
  const demandeesARendre = rendDemande.length && !retractation?.retractation_traitee_le ? Object.fromEntries((retractation?.retractation_lignes ?? []).map((x) => [x.ligne_id, x.quantite])) : null;
  const peutReprendre = !reprise && peut(role, PEUT_SAISIR) && Boolean(f.livraison.ligne1) && Boolean(retoursClient?.possible && retoursClient.lignes.some((l) => l.quantite > l.retournees));
  const reponseDite = [...demandes].filter((d) => d.reponse).sort((a, b) => (b.traitee_le ?? "").localeCompare(a.traitee_le ?? ""))[0]?.reponse ?? retractation?.retractation_reponse ?? "";
  const autrui = autruiDe(f.contact, f.livraison, retrait);
  const dejaRegle = plusTard?.regle_millimes ?? 0;
  // Dit avant d'annuler ou de noter un refus : l'argent déjà reçu, et par où il repart.
  const seraRendu = payeeEnLigne ? REMBOURSER : !dejaRegle ? null
    : plusTard?.avance ? `Il a déjà payé ${formatePrix(dejaRegle)} : ce sera à lui rendre, la fiche vous le demandera.` : `Vous avez déjà reçu ${formatePrix(dejaRegle)} : ce sera à lui rendre, Encaissements vous le rappelle.`;
  const texteSujet = (s: EtatSujet["sujet"]): string => s === "prete" && f.retrait
    ? messagePrete({ prenom, boutique: boutique.nom, numero: f.numero, totalMillimes: f.total_millimes, payee: payeeEnLigne, plusTard: plusTard ? { reste_millimes: resteDu, comptant: plusTard.delai === 0, par: plusTard.avance ? "" : parMoyen(plusTard.moyen) } : null, magasin: f.retrait })
    : s === "reponse" ? messageReponse({ prenom, boutique: boutique.nom, numero: f.numero, reponse: reponseDite })
    : s === "partie" ? messagePartie({ prenom, boutique: boutique.nom, numero: f.numero, transporteur: f.transporteur, suivi: f.numero_suivi, jour: prevenir?.arrivee ? jourAnnonce(prevenir.arrivee, maintenant) : null,
        aPayerMillimes: f.mode_paiement === "cod" ? f.total_millimes : 0, aRendre: Boolean(estEchange?.rendues.some((x) => x.attendue)), autrui })
    : s === "appel" ? messageAppelManque({ prenom, boutique: boutique.nom, numero: f.numero })
    : s === "retard" && prevenir?.arrivee ? messageRetard({ prenom, boutique: boutique.nom, numero: f.numero, jour: jourAnnonce(prevenir.arrivee, maintenant) })
    : s === "echeance" && prevenir?.echeance ? messageEcheance({ prenom, boutique: boutique.nom, numero: f.numero, resteMillimes: resteDu, echeance: prevenir.echeance, aujourdhui: jourTunis() })
    : s === "refusee" ? messageNonLivree({ prenom, boutique: boutique.nom, numero: f.numero, perdu: Boolean(colisPerdu), payee: payeeEnLigne || dejaRegle > 0, avoirMillimes: f.par_avoir_millimes, avoirArrete: f.avoir_arrete, autrui })
    : messageModifiee({ prenom, boutique: boutique.nom, numero: f.numero, totalMillimes: f.total_millimes, changement: prevenir?.changements.filter((x) => x.par !== "client").at(-1) ?? null });
  const aPrevenir = (sujets: EtatSujet["sujet"][]) => prevenir?.sujets.filter((s) => sujets.includes(s.sujet)).map((s) => (
    <PrevenirClient key={s.sujet} p={prevenir} s={s} action={action} prenom={prenom} telephone={f.contact.telephone} texte={texteSujet(s.sujet)}
      nomDe={nomDe} maintenant={maintenant} peutAgir={peut(role, LIVRER) || (s.sujet === "echeance" && peut(role, REGLER))} peutAjouter={contactModifiable} />
  )) ?? null;
  // Répondre au client, ou appliquer ce qu'il a demandé au suivi : pas les mêmes personnes (Suites.tsx).
  const repond = (genre: string) => peut(role, genre === "a_annuler" || genre === "a_corriger" ? CONFIRMER : PEUT_REPONDRE);
  // Baissés depuis qu'il a commandé : il vaut mieux le savoir avant de l'appeler.
  const moinsCheres = f.lignes.filter((l) => typeof l.au_prix_du_jour_millimes === "number");
  const ajustable = Boolean(modifiable?.length && (dm as { ajustements?: AjustementsLus | null } | null)?.ajustements);
  // L'échange que le client a demandé : la pièce et la version voulue, déjà choisies au formulaire.
  const demandeEchange = demandes.find((d) => d.genre === "echange" && d.ligne_id && (!d.traitee_le || (d.issue === "acceptee" && !d.echange)));
  // Venu d'une demande de SAV (« Envoyer une pièce neuve ») : la même pièce, pour un défaut. Ce geste-là passe avant la demande du client.
  const neuve = messages.remplacer ? echange?.pieces.find((x) => x.ligne_id === messages.remplacer) : undefined;
  const souhait: SouhaitEchange = neuve
    ? { ligne_id: neuve.ligne_id, variante_id: neuve.variante_id, quantite: Math.max(1, Math.trunc(Number(messages.combien)) || 1), defaut: true }
    : demandeEchange ? { ligne_id: demandeEchange.ligne_id!, variante_id: demandeEchange.variante_id, quantite: demandeEchange.quantite ?? 1 } : null;
  const echangeable = Boolean(echange?.peut_echanger && retoursClient?.lignes.some((l) => l.quantite > l.retournees));

  const avance = reglement ? { r: reglement, statut: f.statut, retrait, prenom, jour: jourTunis(), action, cle: crypto.randomUUID() } : null;
  // Partie, elle s'annule encore, et ce n'est pas un refus (alpha, Nadia N108).
  const annulerPartie = f.statut === "expediee" && !f.sur_place && peut(role, CONFIRMER) ? (
    <AnnulerPartie action={action} statut={f.statut} retrait={retrait} prenom={prenom} lues={lectures({ payee: payeeEnLigne, regle_millimes: dejaRegle, retrait, avoir_millimes: f.par_avoir_millimes, avoir_arrete: f.avoir_arrete, code: f.code_promo, autre_recoit: Boolean(autrui?.recoit) })}
      aRendre={seraRendu ? seraRendu : f.par_avoir_millimes > 0 ? `Les ${formatePrix(f.par_avoir_millimes)} de son avoir reviennent sur son avoir${f.avoir_arrete ? ", mais il n'est plus valable" : ""}.` : null}
      facture={factureSimple?.en_cours ?? null} transporteur={colisCree} jours={f.jour_livraison} aujourdhui={jourTunis()} />
  ) : null;

  return (
    <div className={aConfirmer && peut(role, CONFIRMER) ? "bo-avec-barre" : undefined}>
      <EnTetePage
        avant={<Link href={`/gestion/${slug}?etape=${etapeDe(f.statut)}`}><Icone nom="retour" taille={14} /> Commandes</Link>}
        titre={
          <span className="bo-fiche-tete">
            <span>{f.numero}</span>
            <span className={`bo-statut bo-statut-${f.statut}`}>{statut}</span>
            {estEchange ? <span className="ui-etat ui-etat-bleu"><Icone nom="echange" taille={12} /> Échange</span> : null}
            {f.sur_place && estEchange ? <span className="ui-etat ui-etat-violet"><Icone nom="boutique" taille={12} /> Remis sur place</span>
              : f.sur_place ? <span className="ui-etat ui-etat-violet"><Icone nom="boutique" taille={12} /> Vendue au comptoir</span>
              : retrait ? <span className="ui-etat ui-etat-violet"><Icone nom="boutique" taille={12} /> {f.retrait?.nom ? `Retrait · ${f.retrait.nom}` : "Retrait en magasin"}</span> : null}
            {saisie && !f.sur_place && !estEchange ? <span className="ui-etat"><Icone nom={saisie.icone} taille={12} /> {saisie.libelle}</span> : null}
            {/* Payer en ligne (Konnect, migration …_konnect) : payée, rien à encaisser ; sinon, pas encore. */}
            {f.mode_paiement === "konnect" ? (
              f.statut_paiement === "paye"
                ? <span className="ui-etat ui-etat-vert"><Icone nom="coche" taille={12} /> Payée en ligne</span>
                : f.statut_paiement === "rembourse"
                  ? <span className="ui-etat">Paiement en ligne remboursé</span>
                : f.statut_paiement === "echoue"
                  ? <span className="ui-etat ui-etat-rouge">Paiement en ligne non abouti</span>
                  : <span className="ui-etat ui-etat-ambre">Paiement en ligne en attente</span>
            ) : null}
          </span>
        }
        description={
          <>
            {estEchange ? `Échange de ${estEchange.origine}, enregistré${f.saisie_par ? ` par ${nomDe(f.saisie_par)}` : ""}` : f.sur_place ? `Vendue au comptoir${f.saisie_par ? ` par ${nomDe(f.saisie_par)}` : ""}` : saisie ? `Reçue ${saisie.par}, saisie${f.saisie_par ? ` par ${nomDe(f.saisie_par)}` : ""}` : "Passée"} {quand(f.cree_le, maintenant)} · {age(f.cree_le, maintenant)} · {articles} article{articles > 1 ? "s" : ""} ·{" "}
            {rienAEncaisser ? (f.par_avoir_millimes > 0 ? "réglée avec un avoir" : "rien à encaisser") : <><strong className="text-encre">{formatePrix(f.total_millimes)}</strong> {plusTard && f.statut !== "refusee" && f.statut !== "annulee" ? ditDu
              // Un échange remis sur place puis annulé : il avait payé, on le lui a rendu (alpha, Mourad N080).
              : f.sur_place ? (f.statut === "refusee" || f.statut === "annulee" ? "annulés, rien n'est gardé" : "payés au comptoir") : payeeEnLigne ? "payés en ligne"
              // Refusée ou annulée : rien ne sera encaissé (l'en-tête disait encore « à la livraison »).
              : f.statut === "refusee" || f.statut === "annulee" ? (dejaRegle ? "déjà payés, à rendre" : "non encaissés")
              : f.statut === "livree" ? (retrait ? "encaissés au retrait" : "encaissés par le livreur")
              : enLigne ? "à payer en ligne" : retrait ? "au retrait" : "à la livraison"}</>}
          </>
        }
        actions={
          f.statut === "annulee" || f.statut === "refusee" ? null : (
            <>
              {!retrait && f.statut === "expediee" ? (
                <Link href={`/gestion/${slug}/bordereaux?n=${encodeURIComponent(f.numero)}`} className="btn btn-second">
                  <Icone nom="fichier" /> Bordereau
                </Link>
              ) : null}
              {/* Le reçu à remettre au client (au comptoir, dans le colis, au retrait). */}
              <Link href={`/gestion/${slug}/commandes/${f.numero}/recu`} className="btn btn-second">
                <Icone nom="fichier" /> Imprimer le reçu
              </Link>
            </>
          )
        }
      />

      <ol className="bo-progression" aria-label="Avancement de la commande">
        {progression.map((e) => (
          <li key={e.cle} data-etat={e.etat}>
            <span className="bo-progression-point" aria-hidden="true">
              {e.etat === "fait" ? <Icone nom="coche" taille={12} /> : e.etat === "echec" ? <Icone nom="croix" taille={12} /> : null}
            </span>
            <span className="bo-progression-texte">
              <span>{e.libelle}</span>
              {e.quand ? <span className="discret">{(f.sur_place || e.cle === "recue" ? null : jourSeul(e.quand, e.cle === "livree" || e.cle === "refusee" ? f.expediee_le : f.livree_le ?? f.cloturee_le, maintenant)) ?? quand(e.quand, maintenant)}</span>
                /* L'étape surlignée est celle qui vient, pas l'état de la commande (la pastille le dit). */
                : e.etat === "courant" ? <span className="discret">{e.cle === "livree" && f.statut === "expediee" ? (f.mode_livraison === "retrait" ? "attend le client" : "en route") : "à faire"}</span> : null}
            </span>
          </li>
        ))}
      </ol>

      {prise && ouverte && prise.equipe.length > 1 ? (
        <form action={action} method="post" className="bo-prise" data-moi={prise.pris_par === prise.moi ? "" : undefined}>
          <input type="hidden" name="action" value="prendre" />
          {/* Ce que la fiche montre : si un collègue a pris ou libéré la commande entre-temps, le geste est refusé. */}
          <input type="hidden" name="vu" value={prise.pris_par ?? ""} />
          <Icone nom="personne" taille={16} />
          <span className="bo-prise-qui">
            {prise.pris_par === prise.moi ? <b>Vous vous en occupez</b>
              : prisPar ? <>Pris par <b>{nomDe(prisPar.email)}</b></>
              : "Personne ne s'en occupe"}
            {prise.pris_le ? <span className="discret"> · {quand(prise.pris_le, maintenant)}</span> : null}
          </span>
          {prise.peut_confier ? (
            <span className="bo-prise-confier">
              <label htmlFor="prise-qui" className="sr-only">Confier à</label>
              <Liste id="prise-qui" name="qui" defaultValue={prise.pris_par ?? ""}>
                <option value="">Personne</option>
                {prise.equipe.map((m) => <option key={m.user_id} value={m.user_id}>{m.user_id === prise.moi ? `Moi (${nomDe(m.email)})` : nomDe(m.email)}</option>)}
              </Liste>
              <button type="submit" className="btn btn-second btn-petit">Confier</button>
            </span>
          ) : prise.pris_par === prise.moi ? (
            <button type="submit" name="qui" value="" className="btn btn-second btn-petit">Ne plus m&apos;en occuper</button>
          ) : role === "lecture" || role === "comptable" ? null : (
            // Le rôle Lecture seule ne prend rien en charge : le bouton ne lui est plus proposé pour être refusé (revue de Luna, C7).
            <button type="submit" name="qui" value="moi" className="btn btn-second btn-petit">Je m&apos;en occupe</button>
          )}
        </form>
      ) : null}

      <div className="pile">
        {/* La rétractation demandée par le client : en tête, tant qu'elle n'est pas traitée (revue de Luna). */}
        {retractation?.retractation_demandee_le ? (
          <section className="carte bo-retractation" data-traitee={retractation.retractation_traitee_le ? "" : undefined} aria-labelledby="t-retractation">
            <span className="bo-retractation-icone" aria-hidden="true"><Icone nom="rendre" /></span>
            <div className="bo-retractation-texte">
              <h2 id="t-retractation">
                {retractation.retractation_traitee_le ? "Rétractation traitée" : "Le client demande à se rétracter"}
              </h2>
              <p className="discret">
                Demandée {quand(retractation.retractation_demandee_le, maintenant)} depuis son compte
                {retractation.retractation_traitee_le ? ` · traitée ${quand(retractation.retractation_traitee_le, maintenant)}` : ""}.
              </p>
              {retractation.retractation_message ? <p className="bo-retractation-mot">« {retractation.retractation_message} »</p> : null}
              {rendDemande.length ? <p><b>Il rend :</b> {rendDemande.join(", ")}.</p> : null}
              {/* Toutes les réponses, avec leur jour : la seconde effaçait la première (bêta, Slim S031, Hajer H037). */}
              {retractation.retractation_reponses.map((r, i) => <p key={i} className="bo-reponse"><b>Votre réponse, {quand(r.le, maintenant)}</b> {r.texte}</p>)}
              {!retractation.retractation_traitee_le ? (
                <p className="aide">Convenez du retour avec lui ; à l&apos;arrivée des articles, <a href="#retour">enregistrez le retour</a> (le stock et le montant rendu suivent), puis marquez-la traitée.{peutReprendre ? <> Il ne peut pas venir ? <a href="#reprendre">Envoyez le livreur la reprendre</a>.</> : null}{echangeable ? <> Il préfère une autre pièce ? <a href="#echange">Échangez-la</a> : rien à rembourser.</> : null}</p>
              ) : null}
              {!retractation.retractation_traitee_le && CONFIRMER.includes(role) ? (
                <form action={action} method="post" className="bo-formulaire bo-demande-form">
                  <input type="hidden" name="action" value="retractation" />
                  {/* Traitée sans un mot, le client en colère lisait « traitée » (alpha, nadia N072). Et répondre n'est pas
                      clore : l'article n'est pas revenu (bêta, Slim S031). */}
                  <CaseReponse id="reponse-retractation" courriel={prevenir?.adresse ?? false} telephone={prevenir?.reponse_par} facultatif
                    exemple="Je suis désolée que l'article ne vous convienne pas. Rapportez-le quand vous voulez, je vous rembourse aussitôt." />
                  <div className="bo-boutons">
                    <button type="submit" name="traitee" value="repondre" className="btn btn-primaire btn-petit"><Icone nom="message" taille={14} /> Répondre</button>
                    <button type="submit" name="traitee" value="1" className="btn btn-second btn-petit"><Icone nom="coche" taille={14} /> Marquer traitée</button>
                  </div>
                </form>
              ) : null}
            </div>
            {retractation.retractation_traitee_le && CONFIRMER.includes(role) ? (
              <form action={action} method="post">
                <input type="hidden" name="action" value="retractation" />
                <input type="hidden" name="traitee" value="0" />
                <button type="submit" className="btn btn-second btn-petit">Rouvrir</button>
              </form>
            ) : null}
          </section>
        ) : null}
        <DemandesClient demandes={demandes} action={action} peutRepondre={peut(role, PEUT_REPONDRE)} peutAppliquer={peut(role, CONFIRMER)} nomDe={nomDe} maintenant={maintenant}
          transporteur={f.transporteur} suivi={f.numero_suivi} echangeable={echangeable} auLivreur={auLivreur} colisParti={colisParti} cadeau={Boolean(f.cadeau)} telephone={f.contact.telephone} reponsePar={prevenir?.reponse_par} prenom={prenom}
          aAppeler={aConfirmer} annulable={annulable} peutAnnuler={peut(role, CONFIRMER)} annuleSeul={aConfirmer && !(f.mode_paiement !== "cod" && f.statut_paiement === "paye") && !plusTard?.regle_millimes} />
        {fait ? (
          <p className="message message-succes bo-message" role="status">
            <span>
              {fait}{" "}
              {messages.fait === "comptoir"
                ? <>
                    {/* Au comptoir, le client attend son papier : le reçu d'abord, le focus dessus. */}
                    <Link href={`/gestion/${slug}/commandes/${f.numero}/recu`} autoFocus>Imprimer le reçu</Link>
                    {" · "}
                    <Link href={`/gestion/${slug}/commandes/nouvelle`}>Saisir une autre commande</Link>
                  </>
                : messages.fait === "saisie"
                ? <Link href={`/gestion/${slug}/commandes/nouvelle`}>Saisir une autre commande</Link>
                : messages.fait && suivante && !suivante.pas_avant && SUITE[messages.fait]?.[0] === "a_confirmer"
                  ? <Link href={`/gestion/${slug}/commandes/${encodeURIComponent(suivante.numero)}`} autoFocus>
                      Appeler la suivante : {suivante.contact_nom} ({suivante.numero})
                    </Link>
                : messages.fait && SUITE[messages.fait]
                  ? <Link href={`/gestion/${slug}?etape=${SUITE[messages.fait][0]}`}>{(f.mode_livraison === "retrait" ? SUITE_RETRAIT[messages.fait] : null) ?? SUITE[messages.fait][1]}</Link>
                  : null}
            </span>
          </p>
        ) : null}
        {messages.erreur && !["retour", "reprendre", "prix"].includes(messages.geste ?? "") ? <p className="message message-erreur bo-message" role="alert">{messages.erreur}</p> : null}
        {messages.info ? <p className="message bo-message" role="status">{messages.info}</p> : null}
        {/* Elle a changé, ou on lui a répondu : le client le sait-il ? (prête : au comptoir, plus bas) */}
        {aPrevenir(["modifiee", "reponse"])}
        {/* Un geste fait par erreur (« Livrée » sur la mauvaise commande) : il se défait, juste sous le message du geste. */}
        {defaire?.de && (defaire.possible || (defaire.raison && !/^(Plus de 24 heures|Un retour du client)/.test(defaire.raison))) ? (
          <section className="carte bo-defaire" aria-labelledby="t-defaire" data-possible={defaire.possible ? "" : undefined}>
            <span className="bo-defaire-icone" aria-hidden="true"><Icone nom="defaire" /></span>
            <div className="bo-defaire-texte">
              <h2 id="t-defaire">{defaire.possible || defaire.role ? (defaire.pas_recue ? "Notée « Livrée » trop tôt ?" : `« ${etapeDefaite(defaire.de)} » par erreur ?`) : `« ${etapeDefaite(defaire.de)} » ne se défait plus`}</h2>
              <p className="aide">
                {defaire.possible
                  ? defaire.pas_recue
                    ? <>Le client dit ne pas l&apos;avoir reçue. Revenez à « {etapeDefaite(defaire.vers ?? "")} » : l&apos;argent n&apos;est plus compté, et ses délais partiront du vrai jour de livraison.</>
                    : <>Vous pouvez revenir à « {etapeDefaite(defaire.vers ?? "")} » jusqu&apos;à {defaire.jusqu_a ? HEURE.format(new Date(defaire.jusqu_a)) : "demain"}.</>
                  : defaire.raison}
              </p>
            </div>
            {defaire.possible ? (
              <Confirmation
                id="defaire-geste"
                declencheur={<><Icone nom="defaire" taille={14} /> Défaire</>}
                classeDeclencheur="btn btn-second btn-petit"
                titre={`Défaire « ${etapeDefaite(defaire.de)} » ?`}
                texte={<>{(retrait ? CONSEQUENCE_DEFAIRE_RETRAIT[defaire.de] : undefined) ?? CONSEQUENCE_DEFAIRE[defaire.de] ?? ""} Le client n&apos;est pas prévenu de nouveau. L&apos;historique garde le geste et son annulation.</>}
                action={action}
                champs={{ action: "defaire", statut: defaire.de }}
                bouton={`Oui, revenir à « ${etapeDefaite(defaire.vers ?? "")} »`}
              />
            ) : null}
          </section>
        ) : null}
        {attendArrivage ? (
          <p className="message ar-attente bo-message">
            <span>
              Il manque {aRecevoir} pièce{aRecevoir > 1 ? "s" : ""} : {f.arrivage_prevu ? `l'arrivage est prévu le ${jourArrivage(f.arrivage_prevu)}` : "aucun arrivage n'est encore annoncé"}.
              {" "}Ce qui est en stock est mis de côté ; elle part quand tout est là.{" "}
              {peut(role, EXPEDIER) ? <Link href={`/gestion/${slug}/produits/arrivages`}>Arrivages</Link> : null}
            </span>
          </p>
        ) : null}
        {prixCasses.length ? (
          <div className="message message-attention bo-message bo-prix-casse" role="note">
            <div>
              <p><b>{prenom} a commandé à un prix corrigé depuis.</b></p>
              <ul role="list">{prixCasses.map((l, i) => <li key={i}>{phraseLignePrix(l)}</li>)}</ul>
              <p>
                {prixCasses[0].fichier ? `Le fichier « ${prixCasses[0].fichier} » avait changé ce prix ; il a été annulé` : "Le prix a été corrigé"} le {dateJournal(prixCasses[0].corrige_le)}.
                {" "}{phraseSuitePrix(prixCasses, { prenom, expediee: f.statut === "expediee", retrait: f.mode_livraison === "retrait" })}
              </p>
            </div>
          </div>
        ) : null}
        {jumelle ? (
          <p className="message message-attention bo-message">
            <span>
              Commandée deux fois ? <Link href={`/gestion/${slug}/commandes/${jumelle.numero}`}>{jumelle.numero}</Link> a les mêmes articles{jumelle.autre_quantite ? ", en autre quantité" : ""}, passée {quand(jumelle.cree_le, maintenant)}.
              {" "}Demandez à {prenom} {jumelle.autre_quantite ? <>laquelle garder</> : <>s&apos;il en faut une ou deux</>}, puis annulez celle en trop.
            </span>
          </p>
        ) : null}
        {echeance ? (
          <p className="message message-attention bo-message bo-echeance">
            <span>
              {echeance}{" "}
              {role === "proprietaire" || role === "admin" ? <Link href={`/gestion/${slug}/reglages/commandes#expiration_heures`}>Régler le délai</Link> : null}
            </span>
          </p>
        ) : null}

        {enLigne && !payeeEnLigne && ["a_arbitrer", "recue", "confirmee"].includes(f.statut) ? (
          <div className="message message-attention bo-message bo-paiement-attente">
            <span>
              {f.statut_paiement === "echoue" ? "Le paiement en ligne n'a pas abouti." : "Le paiement en ligne n'est pas encore reçu."}{" "}
              Au téléphone, le client peut choisir de payer à la livraison.
            </span>
            {peut(role, CONFIRMER) ? (
              <form action={action} method="post">
                <input type="hidden" name="action" value="a-la-livraison" />
                <button type="submit" className="btn btn-second btn-petit">Il paiera à la livraison</button>
              </form>
            ) : null}
          </div>
        ) : null}

        <div className="grille-2 bo-fiche">
          <div className="pile bo-fiche-principal">
            {estEchange ? <CarteEchange e={estEchange} slug={slug} peutRanger={peut(role, LIVRER)} peutAnnuler={peut(role, PEUT_SAISIR)} /> : null}
            {/* ---------------- Le geste du moment ---------------- */}
            {aConfirmer ? (
              <section className="carte bo-action" aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom="telephone" /></span>
                  <div>
                    <p className="bo-action-sur">Étape en cours</p>
                    <h2 id="action-titre">Confirmer la commande</h2>
                  </div>
                </div>
                {peut(role, CONFIRMER) ? (
                  <>
                    <p className="bo-action-aide">
                      {retrait
                        ? <>Appelez {prenom} pour confirmer la commande et le moment du retrait au magasin, puis notez le résultat.</>
                        : <>Appelez {prenom} pour confirmer l&apos;adresse et la disponibilité, puis notez le résultat.</>}
                    </p>
                    {f.client ? <ASavoir nomDe={nomDe} client={f.client} maintenant={maintenant} titre="À savoir avant d'appeler" /> : null}
                    {!retrait && !f.sur_place ? (
                      /* L'adresse à relire au client pendant l'appel : sous les yeux, pas quatre écrans plus bas. */
                      <div className="bo-adresse-appel">
                        <Icone nom="lieu" taille={16} />
                        <p>
                          <span className="discret">À relire au client</span>
                          {autreRecoit ? <span>Pour {f.livraison.nom ?? f.contact.nom}{f.livraison.telephone ? <>, <bdi className="bo-sans-coupure">{telephoneLisible(f.livraison.telephone)}</bdi></> : null}</span> : null}
                          <span>{[f.livraison.ligne1, f.livraison.ligne2].filter(Boolean).join(", ")}</span>
                          <span>{f.livraison.code_postal ? `${f.livraison.code_postal} ` : ""}{lieu(f.livraison.ville, f.livraison.gouvernorat)}</span>
                        </p>
                        {adresseModifiable ? <a href="#livraison-titre" className="lien">Modifier</a> : null}
                      </div>
                    ) : null}
                    {noteCorrection}
                    {f.note_client ? (
                      /* Ce qu'il a écrit en commandant (« appelez avant 18 h ») se lit avant d'appeler, pas cinq blocs plus bas. */
                      <p className="bo-note-client bo-note-appel"><strong>Note du client</strong> {f.note_client}</p>
                    ) : null}
                    {moinsCheres.length ? (
                      /* Il le verra sur le site : l'équipe le sait avant lui (alpha, clients N078). Le prix de la commande ne change pas tout seul. */
                      <div className="bo-note-client bo-note-appel" id="prix-du-jour">
                        <strong>Moins cher aujourd&apos;hui</strong>
                        {moinsCheres.map((l) => (
                          <p key={`${l.sku}|${l.produit_nom}`}>{typographie(`${l.quantite > 1 ? `${enNombre(l.quantite)} × ` : ""}${l.produit_nom}${l.variante_libelle ? ` · ${l.variante_libelle}` : ""} : ${formatePrix(l.au_prix_du_jour_millimes!)} sur le site, ${formatePrix(l.total_ligne_millimes)} dans cette commande.`)}</p>
                        ))}
                        <p className="discret">La commande garde son prix.{ajustable ? <> Pour lui faire celui d&apos;aujourd&apos;hui : <a className="lien" href="#articles-titre">Modifier les articles ou le prix</a>.</> : null}</p>
                      </div>
                    ) : null}
                    <div className="bo-contact">
                      <a className="btn btn-primaire btn-grand" href={lienAppel(f.contact.telephone)}>
                        <Icone nom="telephone" /> Appeler le {telephoneLisible(f.contact.telephone)}
                      </a>
                      <a className="btn btn-second btn-grand bo-whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer">
                        <Icone nom="message" /> WhatsApp
                      </a>
                    </div>
                    <form action={action} method="post" className="bo-resultats" id="resultat-appel">
                      <RetourAppel cible="resultat-appel" />
                      <p className="bo-retour-appel" aria-hidden="true"><Icone nom="telephone" taille={14} /> Comment s&apos;est passé l&apos;appel ?</p>
                      <input type="hidden" name="action" value="appel" />
                      <div className="bo-resultats-rang">
                        <fieldset className="segments">
                          <legend>Contacté par</legend>
                          <label><input type="radio" name="canal" value="appel" defaultChecked /> Appel</label>
                          <label><input type="radio" name="canal" value="whatsapp" /> WhatsApp</label>
                        </fieldset>
                        <div className="champ flex-1">
                          <label htmlFor="note-appel" className="sr-only">Note (facultatif)</label>
                          <input id="note-appel" name="note" maxLength={500} data-brouillon="" placeholder="Note (facultatif) : préfère être livré après 17 h" />
                        </div>
                        {/* Ce qu'il demande au téléphone (« livrer le matin ») ne partait pas avec le colis (bêta, Slim S010). */}
                        {auLivreur ? (
                          <label className="bo-echange-case">
                            <input type="hidden" name="consigne_avant" value={f.consigne_livreur ?? ""} />
                            <input type="hidden" name="consigne_depart" value={consigneDepart} />
                            <input type="checkbox" name="dire_livreur" value="oui" /> À dire au livreur
                          </label>
                        ) : null}
                      </div>
                      <p className="ui-etiquette">Résultat de l&apos;appel</p>
                      <div className="bo-boutons">
                        <button type="submit" name="resultat" value="confirmee" className="btn btn-succes">
                          <Icone nom="coche" /> Confirmée
                        </button>
                        <button type="submit" name="resultat" value="injoignable" className="btn btn-second">Injoignable</button>
                        <button type="submit" name="resultat" value="rappeler" className="btn btn-second">À rappeler</button>
                        {/* Le refus annule la commande : un pli d'abord (revue de Luna, V1) —
                            visé « Confirmée », touché le dernier bouton, la commande était perdue. */}
                        <details className="bo-refus">
                          <summary className="btn btn-danger bo-danger">Refus du client</summary>
                          <div className="bo-refus-corps">
                            <p>La commande sera <b>annulée</b> et ses pièces remises en vente. Le client devra repasser commande s&apos;il change d&apos;avis.</p>
                            <button type="submit" name="resultat" value="refus" className="btn btn-danger">Oui, le client refuse : annuler</button>
                          </div>
                        </details>
                      </div>
                    </form>
                    {f.appels.length > 0 ? (
                      <p className="bo-action-note">
                        <Icone nom="journal" taille={14} />
                        Déjà {f.appels.length} tentative{f.appels.length > 1 ? "s" : ""} : dernière{" "}
                        {(LIBELLES_RESULTAT[f.appels[f.appels.length - 1].resultat] ?? "").toLowerCase()},{" "}
                        {quand(f.appels[f.appels.length - 1].le, maintenant)}.
                      </p>
                    ) : null}
                    {/* Il n'a pas décroché : un mot écrit, maintenant (alpha, clients N063). Après trois essais, le dernier message prend la place. */}
                    {sansReponse ? null : aPrevenir(["appel"])}
                    {sansReponse ? (
                      <div className="bo-sans-reponse" role="group" aria-labelledby="sans-reponse">
                        <p id="sans-reponse"><b>{sansReponse} appels de suite sans réponse.</b> Écrivez-lui une dernière fois ; sans nouvelles sous deux jours, libérez ses articles.</p>
                        <div className="bo-boutons">
                          <a className="btn btn-second btn-petit bo-whatsapp" target="_blank" rel="noopener noreferrer"
                            href={lienWhatsApp(f.contact.telephone, messageDernierEssai({ prenom, boutique: boutique.nom, numero: f.numero, appels: sansReponse, limite: new Date(maintenant.getTime() + 2 * 86_400_000) }))}>
                            <Icone nom="message" taille={14} /> Lui écrire une dernière fois
                          </a>
                          <Confirmation id="liberer" declencheur="Libérer ses articles" titre={`Annuler ${f.numero} ?`} action={action}
                            texte="Ses articles retournent en vente. S'il a donné une adresse e-mail, il en est prévenu." bouton="Annuler la commande"
                            champs={{ action: "annuler", statut: f.statut, motif: `Injoignable après ${sansReponse} appels` }} />
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="bo-action-aide">La confirmation revient au propriétaire, à l&apos;administrateur ou à la personne chargée des appels.</p>
                )}
              </section>
            ) : f.statut === "confirmee" && retrait ? (
              <section className="carte bo-action" aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom="colis" /></span>
                  <div>
                    <p className="bo-action-sur">Étape en cours</p>
                    <h2 id="action-titre">Préparer la commande</h2>
                  </div>
                </div>
                <p className="bo-action-aide">
                  Confirmée {f.confirmee_le ? quand(f.confirmee_le, maintenant) : ""}. Préparez les articles ci-dessous : {prenom} vient les
                  retirer au magasin{f.retrait ? ` (${f.retrait.nom ?? f.retrait.ville})` : ""}. Pas de transporteur, pas de bordereau.
                </p>
                {piecesAttendues}
                <AvantDePartir dits={avantDePartir} maintenant={maintenant} versDemande={demandes.length > 0} repond={repond} />
                {peut(role, EXPEDIER) ? (
                  <form action={action} method="post" className="bo-boutons">
                    <input type="hidden" name="action" value="expedier" />
                    <Vus dits={avantDePartir} />
                    <input type="hidden" name="statut" value={f.statut} />
                    <button type="submit" className="btn btn-primaire" disabled={attend !== null}><Icone nom="boutique" /> {quandMeme ? "Prête au retrait quand même" : "Prête au retrait"}</button>
                  </form>
                ) : (
                  <p className="bo-action-aide">La préparation revient au propriétaire, à l&apos;administrateur ou à la préparation.</p>
                )}
              </section>
            ) : f.statut === "expediee" && retrait ? (
              <section className="carte bo-action" aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom="boutique" /></span>
                  <div>
                    <p className="bo-action-sur">Étape en cours</p>
                    <h2 id="action-titre">Au comptoir</h2>
                  </div>
                </div>
                <p className="bo-action-aide">
                  Prête {f.expediee_le ? quand(f.expediee_le, maintenant) : ""}. {rienAEncaisser ? `${pourquoiRienAEncaisser} : rien à régler.` : payeeEnLigne ? "Déjà payée en ligne : rien à encaisser." : plusTard ? (resteDu > 0 ? plusTard.avance ? `Il reste ${formatePrix(resteDu)} à payer : notez-les dans « Déjà payée », ci-dessous, avant de la remettre.` : `Rien à encaisser : ${formatePrix(resteDu)} à régler ${direReglement(plusTard)}.` : plusTard.avance ? "Déjà payée : rien à encaisser." : "Rien à encaisser : tout est déjà réglé.") : <>{enTete(prenom)} règle {formatePrix(f.total_millimes)} en la retirant.</>}
                </p>
                {aPrevenir(["prete"])}
                {peut(role, LIVRER) ? (
                  <>
                    <form action={action} method="post" className="bo-retirer">
                      <input type="hidden" name="action" value="livrer" />
                      <input type="hidden" name="statut" value={f.statut} />
                      {rienAEncaisser || payeeEnLigne || plusTard ? null : <ChoixPayePar legende={`${enTete(prenom)} paie`} />}
                      <LivreeLe jours={f.jour_livraison} max={jourTunis()} retrait delai={plusTard?.delai} />
                      <div className="bo-boutons">
                        <button type="submit" className="btn btn-succes">
                          <Icone nom="coche" /> {rienAEncaisser || payeeEnLigne || plusTard ? "Retirée" : "Retirée et payée au comptoir"}
                        </button>
                      </div>
                    </form>
                    <details className="bo-pli">
                      <summary><Icone nom="refus" /> Non retirée <Icone nom="bas" className="bo-pli-chevron" /></summary>
                      <form action={action} method="post" className="bo-formulaire">
                        <input type="hidden" name="action" value="refuser" />
                        <input type="hidden" name="statut" value={f.statut} />
                        <fieldset className="choix bo-origines">
                          <legend>Pourquoi ?</legend>
                          {Object.entries(LIBELLES_ORIGINE_NON_RETRAIT).map(([cle, libelle]) => (
                            <label key={cle} className="choix-carte">
                              <input type="radio" name="origine" value={cle} required /> <span><b>{libelle}</b></span>
                            </label>
                          ))}
                        </fieldset>
                        <ArreteeLe quoi="abandonnee" retrait jours={f.jour_livraison} max={jourTunis()} />
                        <div className="champ">
                          <label htmlFor="commentaire">
                            Commentaire <span className="facultatif">(facultatif)</span>
                          </label>
                          <input id="commentaire" name="commentaire" maxLength={500} placeholder="Appelé trois fois, jamais venu" />
                        </div>
                        <p className="aide">Le stock revient automatiquement. Une commande abandonnée compte sur la fiche du client.</p>
                        {seraRendu ? <p className="aide">{seraRendu}</p> : null}
                        <div className="bo-boutons">
                          <button type="submit" className="btn btn-danger bo-danger">Enregistrer : non retirée</button>
                        </div>
                      </form>
                    </details>
                    {annulerPartie}
                  </>
                ) : (
                  <p className="bo-action-aide">Votre rôle ne permet pas d&apos;enregistrer le retrait.</p>
                )}
              </section>
            ) : f.statut === "confirmee" && attendArrivage ? (
              <section className="carte bo-action" aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom="calendrier" /></span>
                  <div>
                    <p className="bo-action-sur">Étape en cours</p>
                    <h2 id="action-titre">En attente de l&apos;arrivage</h2>
                  </div>
                </div>
                <p className="bo-action-aide">
                  Confirmée {f.confirmee_le ? quand(f.confirmee_le, maintenant) : ""}. {f.arrivage_prevu
                    ? `Les pièces qui manquent arrivent vers le ${jourArrivage(f.arrivage_prevu)}`
                    : "Annoncez l'arrivage des pièces qui manquent : son client en lira la date"} :
                  à la réception, elle est servie dans l&apos;ordre et passe « À préparer ».
                </p>
                {peut(role, EXPEDIER) ? (
                  <div className="bo-boutons">
                    <Link href={`/gestion/${slug}/produits/arrivages`} className="btn btn-second"><Icone nom="calendrier" /> Voir les arrivages</Link>
                  </div>
                ) : null}
              </section>
            ) : f.statut === "confirmee" ? (
              <section className="carte bo-action" aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom="colis" /></span>
                  <div>
                    <p className="bo-action-sur">Étape en cours</p>
                    <h2 id="action-titre">Préparer et expédier</h2>
                  </div>
                </div>
                <p className="bo-action-aide">
                  Confirmée {f.confirmee_le ? quand(f.confirmee_le, maintenant) : ""}. Préparez les articles ci-dessous, puis remettez le colis au livreur.
                </p>
                {piecesAttendues}
                <AvantDePartir dits={avantDePartir} maintenant={maintenant} versDemande={demandes.length > 0} repond={repond} />
                {peut(role, EXPEDIER) && transporteurBranche && TRANSPORTEURS[transporteurBranche as CodeTransporteur]?.relie && !f.numero_suivi ? (
                  /* Un transporteur connecté (Réglages → Livraison) : le colis se crée chez lui, le suivi revient tout seul. */
                  <form action={`/gestion/${slug}/commandes/${encodeURIComponent(f.numero)}/colis`} method="post" className="bo-colis">
                    <button type="submit" className="btn btn-second">
                      <Icone nom="colis" /> Créer le colis chez {TRANSPORTEURS[transporteurBranche as CodeTransporteur]?.nom ?? transporteurBranche}
                    </button>
                  </form>
                ) : null}
                {peut(role, EXPEDIER) ? (
                  <form action={action} method="post" className="bo-formulaire">
                    <input type="hidden" name="action" value="expedier" />
                    <Vus dits={avantDePartir} />
                    <input type="hidden" name="statut" value={f.statut} />
                    {attend ? <input type="hidden" name="sans_attendre" value="1" /> : null}
                    <div className="deux-colonnes">
                      <div className="champ">
                        <label htmlFor="transporteur">Transporteur</label>
                        <input id="transporteur" name="transporteur" maxLength={80} defaultValue={f.transporteur ?? transporteurParDefaut} placeholder="Nom du livreur ou de la société"
                               list={transporteursConnus.length ? "transporteurs-connus" : undefined} autoComplete="off" />
                        {transporteursConnus.length ? (
                          <datalist id="transporteurs-connus">{transporteursConnus.map((t) => <option key={t} value={t} />)}</datalist>
                        ) : null}
                      </div>
                      <div className="champ">
                        <label htmlFor="suivi">
                          Numéro de suivi <span className="facultatif">(facultatif)</span>
                        </label>
                        <input id="suivi" name="suivi" maxLength={80} defaultValue={f.numero_suivi ?? ""} />
                      </div>
                    </div>
                    <div className="bo-boutons">
                      {/* Deux magasins peuvent faire deux colis : on peut l'expédier sans attendre, en le disant. */}
                      <button type="submit" className={attend ? "btn btn-second" : "btn btn-primaire"}><Icone nom="camion" /> {attend ? "Expédier en deux colis, sans attendre" : quandMeme ? "Marquer expédiée quand même" : "Marquer expédiée"}</button>
                      <Link href={`/gestion/${slug}/bordereaux?n=${encodeURIComponent(f.numero)}`} className="btn btn-second">
                        <Icone nom="fichier" /> Imprimer le bordereau
                      </Link>
                    </div>
                  </form>
                ) : (
                  <p className="bo-action-aide">L&apos;expédition revient au propriétaire, à l&apos;administrateur ou à la préparation.</p>
                )}
              </section>
            ) : f.statut === "expediee" ? (
              <section className="carte bo-action" aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom="camion" /></span>
                  <div>
                    <p className="bo-action-sur">Étape en cours</p>
                    <h2 id="action-titre">Livraison</h2>
                  </div>
                </div>
                <p className="bo-action-aide">
                  Expédiée {f.expediee_le ? quand(f.expediee_le, maintenant) : ""}
                  {f.transporteur ? ` avec ${f.transporteur}` : ""}
                  {f.numero_suivi ? ` · suivi ${f.numero_suivi}` : ""}. {rienAEncaisser ? `${pourquoiRienAEncaisser} : le livreur n'encaisse rien.` : plusTard ? (plusTard.avance ? "Déjà payée : le livreur n'encaisse rien." : "Le livreur n'encaisse rien : elle se règle plus tard.") : payeeEnLigne ? "Déjà payée : le livreur n'encaisse rien." : `Le livreur encaisse ${formatePrix(f.total_millimes)}.`}
                </p>
                {direLivreur ? (
                  <p className="bo-geste-dire" role="note"><Icone nom="telephone" taille={16} /> <span><b>{direLivreur.ordre}</b> {direLivreur.pourquoi}</span></p>
                ) : null}
                {aPrevenir(["partie", "retard"])}
                {peut(role, LIVRER) ? (
                  <>
                    <form action={action} method="post" className="bo-retirer">
                      <input type="hidden" name="action" value="livrer" />
                      <input type="hidden" name="statut" value={f.statut} />
                      <LivreeLe jours={f.jour_livraison} max={jourTunis()} delai={plusTard?.delai} />
                      <div className="bo-boutons">
                        <button type="submit" className="btn btn-succes">
                          <Icone nom="coche" /> {payeeEnLigne || rienAEncaisser || plusTard ? "Livrée" : "Livrée, le livreur a encaissé"}
                        </button>
                      </div>
                    </form>
                    <details className="bo-pli">
                      <summary><Icone nom="refus" /> Refusée à la livraison <Icone nom="bas" className="bo-pli-chevron" /></summary>
                      <form action={action} method="post" className="bo-formulaire">
                        <input type="hidden" name="action" value="refuser" />
                        <input type="hidden" name="statut" value={f.statut} />
                        <fieldset className="choix bo-origines">
                          <legend>D&apos;où vient le refus ?</legend>
                          {Object.entries(LIBELLES_ORIGINE_REFUS).map(([cle, libelle]) => (
                            <label key={cle} className="choix-carte">
                              <input type="radio" name="origine" value={cle} required /> <span><b>{libelle}</b></span>
                            </label>
                          ))}
                        </fieldset>
                        <ArreteeLe quoi="refusee" jours={f.jour_livraison} max={jourTunis()} />
                        <div className="champ">
                          <label htmlFor="commentaire">
                            Commentaire <span className="facultatif">(facultatif)</span>
                          </label>
                          <input id="commentaire" name="commentaire" maxLength={500} placeholder="Absent deux fois, colis revenu" />
                        </div>
                        <p className="aide">{retourAuColis ? "Le stock reviendra quand le colis sera de retour (« Colis revenu »)." : "Le stock revient automatiquement."} Un refus du client ou un client injoignable compte sur sa fiche.</p>
                        {seraRendu ? <p className="aide">{seraRendu}</p> : null}
                        <div className="bo-boutons">
                          <button type="submit" className="btn btn-danger bo-danger">Enregistrer le refus</button>
                        </div>
                      </form>
                    </details>
                    {annulerPartie}
                  </>
                ) : (
                  <p className="bo-action-aide">Votre rôle ne permet pas d&apos;enregistrer la livraison.</p>
                )}
              </section>
            ) : (
              <section className={`carte bo-action bo-cloture bo-cloture-${f.statut}`} aria-labelledby="action-titre">
                <div className="bo-action-tete">
                  <span className="bo-action-icone"><Icone nom={f.statut === "livree" ? "succes" : f.statut === "refusee" ? "refus" : "croix"} /></span>
                  <div>
                    <p className="bo-action-sur">{colisEnRetour ? "Colis en retour" : "Commande clôturée"}</p>
                    <h2 id="action-titre">{statut}</h2>
                  </div>
                </div>
                <p className="bo-action-aide">
                  {f.statut === "livree"
                    ? rienAEncaisser ? `${estEchange?.sur_place ? "Remise" : retrait ? "Retirée" : "Livrée"} ${livreeQuand}. ${pourquoiRienAEncaisser} : rien à encaisser.`
                    : `${retrait ? "Retirée" : "Livrée"} ${livreeQuand} : ${formatePrix(f.total_millimes)} ${plusTard ? ditDu : payeeEnLigne ? "payés en ligne" : retrait ? `payés au comptoir, ${ditPayePar(f.paye_par, f.paye_reference)}` : "encaissés par le livreur"}.`
                    : f.statut === "refusee"
                      ? `${(retrait ? LIBELLES_ORIGINE_NON_RETRAIT : LIBELLES_ORIGINE_REFUS)[f.refus_origine ?? ""] ?? statut}${f.refus_commentaire ? ` : ${sansPoint(f.refus_commentaire)}` : ""}.${colisEnRetour || colisPerdu ? "" : " Le stock est revenu."}`
                      : `Motif : ${f.motif_annulation ? sansPoint(f.motif_annulation) : "non précisé"}.${colisEnRetour || colisPerdu ? "" : " Le stock est revenu."}`}
                </p>
                {aPrevenir(["echeance"])}
                {f.statut === "livree" && f.jour_livraison && peut(role, REGLER) ? <CorrigerLivreeLe key={f.livree_le} action={action} statut={f.statut} jour={f.jour_livraison} aujourdhui={jourTunis()} retrait={retrait}
                  echeance={plusTard && plusTard.delai !== null && resteDu > 0 ? plusTard.echeance_le : null} /> : null}
                {/* Une carte notée en espèces, ou l'inverse : la caisse du soir ne tomberait pas juste (alpha, Mourad N071). */}
                {f.statut === "livree" && retrait && !rienAEncaisser && !plusTard && !payeeEnLigne && role !== "lecture" ? (
                  <details className="bo-pli bo-pli-paye">
                    <summary><Icone nom="billet" /> Changer le moyen de paiement <Icone nom="bas" className="bo-pli-chevron" /></summary>
                    <form action={action} method="post" className="bo-formulaire" key={`${f.paye_par}|${f.paye_reference}`}>
                      <input type="hidden" name="action" value="paye-par" />
                      <ChoixPayePar legende="Payée" initial={f.paye_par} reference={f.paye_reference} />
                      <div className="bo-boutons"><button type="submit" className="btn btn-primaire">Enregistrer</button></div>
                      {etatSkanFact?.envois.length ? <p className="aide">Déjà partie dans SkanFact ? Corrigez aussi son paiement là-bas.</p> : null}
                      {factureSimple?.en_cours ? <p className="aide">{factureGarde(factureSimple.en_cours, "l'ancien moyen de paiement", peut(role, REGLER))}</p> : null}
                    </form>
                  </details>
                ) : null}
                {/* Payée en ligne, puis annulée ou refusée (le paiement a pu arriver après) : à rembourser, puis le noter. */}
                {payeeEnLigne && f.statut !== "livree" ? (
                  <div className="message message-attention bo-a-rembourser" role="note" id="a-rembourser">
                    <p><b>{formatePrix(f.total_millimes)} payés en ligne : à rembourser au client.</b> {REMBOURSER}</p>
                    {peut(role, REGLER) ? (
                      <Confirmation
                        id="paiement-rembourse"
                        declencheur="Remboursement fait"
                        classeDeclencheur="btn btn-second btn-petit"
                        titre="Le client est remboursé ?"
                        texte={`Les ${formatePrix(f.total_millimes)} lui ont été rendus depuis votre espace Konnect. Noté au journal de la commande.`}
                        action={action}
                        champs={{ action: "paiement-rembourse" }}
                        bouton="Oui, remboursé"
                      />
                    ) : null}
                  </div>
                ) : enLigne && f.statut_paiement === "rembourse" ? (
                  <p className="bo-action-aide"><Icone nom="coche" taille={14} /> Paiement en ligne remboursé au client.</p>
                ) : null}
                {aPrevenir(["refusee"])}
                {colisEnRetour ? (
                  <div className="bo-retour">
                    <p className="bo-action-aide"><b>Le colis revient.</b> {articles > 1
                      ? <>Ses {articles} pièces ne sont pas encore en stock : le site ne les revend pas tant qu&apos;elles ne sont pas sur l&apos;étagère.</>
                      : <>Sa pièce n&apos;est pas encore en stock : le site ne la revend pas tant qu&apos;elle n&apos;est pas sur l&apos;étagère.</>}</p>
                    {peut(role, LIVRER) ? (
                      <form action={action} method="post">
                        <input type="hidden" name="action" value="colis-revenu" />
                        <button type="submit" className="btn btn-primaire bo-retour-bouton"><Icone nom="colis" /> Colis revenu : remettre en stock</button>
                      </form>
                    ) : null}
                    {peut(role, ["proprietaire", "admin"]) ? (
                      <Confirmation
                        id="colis-perdu"
                        declencheur="Il ne reviendra pas (perdu, détruit)"
                        classeDeclencheur="btn btn-second btn-petit bo-colis-perdu"
                        titre="Le colis ne reviendra pas ?"
                        texte="Il quitte la liste des colis attendus. Ses pièces ne sont pas remises en stock : elles sont perdues."
                        action={action}
                        champs={{ action: "colis-perdu" }}
                        bouton="Colis perdu"
                      />
                    ) : null}
                  </div>
                ) : null}
                {colisPerdu ? <p className="bo-action-aide">Colis perdu, constaté {quand(colisPerdu, maintenant)} : ses pièces n&apos;ont pas été remises en stock.</p> : null}
                {echange?.echanges.length ? (
                  <EchangesFaits echanges={echange.echanges} slug={slug} ici={f.numero} peutRanger={peut(role, LIVRER)} peutAnnuler={peut(role, PEUT_SAISIR)} />
                ) : null}
                {echangeable && echange && retoursClient ? (
                  <EchangeClient key={retoursClient.lignes.map((l) => l.retournees).join()} slug={slug} numero={f.numero} etat={echange} prenom={prenom} sansNumero={!f.contact.telephone} souhait={souhait}
                    lignes={retoursClient.lignes.filter((l) => l.quantite > l.retournees).map((l) => ({ ligne_id: l.ligne_id, nom: l.nom, libelle: l.libelle, reste: l.quantite - l.retournees, en_catalogue: l.en_catalogue }))} />
                ) : null}
                {reprise ? (
                  <RepriseEnCours r={{ ...reprise, auteur: nomDe(reprise.auteur) }} slug={slug} action={action} prenom={prenom} telephone={f.contact.telephone} boutique={boutique.nom} autrui={autrui}
                    quand={quand(reprise.cree_le, maintenant)} peutAnnuler={peut(role, PEUT_SAISIR)} />
                ) : null}
                {retoursClient ? (
                  <RetourClient action={action} a={{ prenom, telephone: f.contact.telephone, boutique: boutique.nom }} numero={f.numero} retours={{ ...retoursClient, retours: retoursClient.retours.map((x) => ({ ...x, auteur: nomDe(x.auteur) })), remboursements: retoursClient.remboursements.map((x) => ({ ...x, auteur: nomDe(x.auteur) })) }} peutRetourner={peut(role, LIVRER)} annulable={retourAnnulable}
                    demandees={demandeesARendre} reprise={reprise} aPorter={enChemin(echange?.echanges)}
                    erreur={messages.geste === "retour" ? messages.erreur ?? null : null} />
                ) : null}
                {peutReprendre && retoursClient ? (
                  <EnvoyerReprendre action={action} retours={retoursClient} demandees={demandeesARendre} prenom={prenom}
                    erreur={messages.geste === "reprendre" ? messages.erreur ?? null : null} />
                ) : null}
              </section>
            )}

            {/* Elle se payait à la remise, et il a déjà payé (…_il_a_deja_paye). Livrée avec un reste dû, elle se suit comme les autres règlements. */}
            {reglement ? <PliDejaPaye {...avance!} ouvert={Boolean(f.cadeau_je_paie)} facture={factureSimple?.en_cours ? factureGarde(factureSimple.en_cours, `« à payer ${retrait ? "au retrait" : "à la livraison"} »`, peut(role, REGLER)) : null} /> : null}
            {reglement?.avance && !(f.statut === "livree" && (reglement.reste_millimes ?? 0) > 0) ? (
              <PanneauDejaPaye {...avance!} direction={peut(role, REGLER)} peutNoter={peut(role, FACTURER)} nomDe={nomDe} />
            ) : reglement ? (
              <PanneauReglement r={reglement} numero={f.numero} statut={f.statut} jour={jourTunis()} action={action} cle={crypto.randomUUID()} nomDe={nomDe}
                caisse={`/gestion/${slug}/encaissements/action?depuis=${encodeURIComponent(f.numero)}`} commandes={`/gestion/${slug}/commandes`}
                accorde={peut(role, PEUT_ACCORDER)} saisit={peut(role, REGLER)} factureIci={factureSimple?.en_cours} />
            ) : null}

            {etatSkanFact && (etatSkanFact.envois.length
              || (!echangeEgal && !toutRendu && !factureSimple?.en_cours && etatSkanFact.actif && etatSkanFact.connecte && ["confirmee", "expediee", "livree"].includes(f.statut))) ? (
              <FactureSkanFact e={etatSkanFact} statut={f.statut} numero={f.numero} action={`/gestion/${slug}/skanfact/action`}
                fiche={`/gestion/${slug}/commandes/${f.numero}`}
                peutAgir={peut(role, FACTURER)} peutNoter={peut(role, REGLER)} url={adresseSkanFact()} maintenant={maintenant} />
            ) : null}

            {annulable && peut(role, CONFIRMER) ? (
              <details className="bo-pli bo-annuler carte">
                <summary><Icone nom="croix" /> Annuler la commande <Icone nom="bas" className="bo-pli-chevron" /></summary>
                <form action={action} method="post" className="bo-formulaire">
                  <input type="hidden" name="action" value="annuler" />
                  <input type="hidden" name="statut" value={f.statut} />
                  <div className="champ">
                    <label htmlFor="motif">Motif de l&apos;annulation</label>
                    <input id="motif" name="motif" required minLength={3} maxLength={500} placeholder="Doublon, rupture, demande du client…" aria-describedby="motif-aide" />
                    <p className="aide" id="motif-aide">{MOTIF_LU}</p>
                  </div>
                  {seraRendu ? <p className="aide">{seraRendu}</p> : null}
                  <div className="bo-boutons">
                    <button type="submit" className="btn btn-danger bo-danger">Annuler la commande</button>
                  </div>
                </form>
              </details>
            ) : null}

            {/* ---------------- Les articles ---------------- */}
            <section className="carte" aria-labelledby="articles-titre">
              <div className="carte-tete">
                <div>
                  <h2 id="articles-titre" className="carte-titre-icone"><Icone nom="colis" /> Articles</h2>
                </div>
                {modifiable?.length ? <ModifierCommande key={`${modifiable.map((l) => l.ligne_id).join(",")} ${f.frais_livraison_millimes} ${f.remise_millimes}`} slug={slug} numero={f.numero} lignes={modifiable}
                  ajustements={(dm as { ajustements?: AjustementsLus | null }).ajustements} code={(dm as { code?: CodeLu | null }).code}
                  factureIci={factureSimple?.en_cours} peutAnnulerFacture={peut(role, REGLER)} /> : null}
              </div>
              {f.lieu ? (
                <div className="bo-lieu">
                  <p><Icone nom="lieu" taille={15} /> {f.sur_place ? "Vendue à" : f.statut === "annulee" || f.statut === "refusee" ? "Attachée à" : retrait ? "Se prépare à" : ["expediee", "livree"].includes(f.statut) ? "Partie de" : "Part de"} <b>{f.lieu.nom}</b></p>
                  {f.lieux && f.lieux.length > 1 && peut(role, LIVRER) ? (
                    <form action={action} method="post">
                      <input type="hidden" name="action" value="lieu" />
                      <input type="hidden" name="statut" value={f.statut} />
                      <label htmlFor="lieu-commande" className="sr-only">{f.retrait?.id ? "Magasin de retrait" : "Lieu d'où part la commande"}</label>
                      <Liste id="lieu-commande" name="lieu" defaultValue={f.lieu.id}>
                        {f.lieux.map((l) => <option key={l.id} value={l.id}>{libelleLieuPossible(l)}</option>)}
                      </Liste>
                      <button type="submit" className="btn btn-second btn-petit">{f.retrait?.id ? "Changer de magasin" : "Changer le lieu"}</button>
                    </form>
                  ) : null}
                  {depart ? (
                    <form action={action} method="post" className="bo-lieu-ici">
                      <p>{depart.phrase}</p>
                      {depart.proposer && peut(role, LIVRER) ? (
                        <>
                          <input type="hidden" name="action" value="lieu" />
                          <input type="hidden" name="statut" value={f.statut} />
                          <input type="hidden" name="lieu" value={depart.proposer.id} />
                          <button type="submit" className="btn btn-second btn-petit">Faire partir {deNom(depart.proposer.nom)}</button>
                        </>
                      ) : null}
                    </form>
                  ) : null}
                  {toutEstIci && peut(role, LIVRER) ? (
                    <form action={action} method="post" className="bo-lieu-ici">
                      <input type="hidden" name="action" value="lieu" />
                      <input type="hidden" name="statut" value={f.statut} />
                      <input type="hidden" name="lieu" value={f.lieu.id} />
                      <p>{ailleurs > 1 ? `${ailleurs} pièces devaient venir d'ailleurs : elles sont maintenant ici aussi.` : "Une pièce devait venir d'ailleurs : elle est maintenant ici aussi."}</p>
                      <button type="submit" className="btn btn-second btn-petit">Tout prendre ici</button>
                    </form>
                  ) : null}
                </div>
              ) : null}
              <ul className="bo-articles" role="list">
                {f.lignes.map((l, i) => (
                  <li key={`${l.sku}-${i}`} className="bo-article">
                    <span className="bo-vignette">
                      {l.image ? <Image src={urlFichier(l.image)} alt="" fill sizes="56px" /> : <Icone nom="colis" taille={18} />}
                      <span className="bo-vignette-qte">{l.quantite}</span>
                    </span>
                    <span className="bo-article-corps">
                      <span className="bo-article-nom">{l.produit_nom}</span>
                      {l.variante_libelle ? <span className="text-petit discret">{l.variante_libelle}</span> : null}
                      <span className="text-petit discret">
                        {l.sku ? `Réf. ${l.sku}` : "Sans référence"}
                        {l.stock_restant !== null && !(l.precommande && !l.precommande_servie_le) ? ` · reste ${l.stock_restant} en stock` : ""}
                      </span>
                      {ouPrendre(l.prises) ? (
                        <span className="text-petit bo-article-prises" data-partage={l.prises!.length > 1 || !l.prises![0].ici ? "" : undefined}>
                          <Icone nom="lieu" taille={12} /> {["expediee", "livree"].includes(f.statut) ? "Pris" : "À prendre"} : {ouPrendre(l.prises)}
                        </span>
                      ) : null}
                      {l.precommande ? (
                        <span className="text-petit bo-article-pre" data-servie={l.precommande_servie_le ? "" : undefined}>
                          <Icone nom="calendrier" taille={12} />{" "}
                          {l.precommande_servie_le ? `Arrivée ${quand(l.precommande_servie_le, maintenant)}, mise de côté` : "À recevoir : pas encore en stock"}
                        </span>
                      ) : null}
                      {l.lot ? (
                        <span className="text-petit bo-article-lot">
                          <Icone nom="etiquette" taille={12} /> Pack « {l.lot} » · −{formatePrix(l.remise_lot_millimes)}
                        </span>
                      ) : null}
                    </span>
                    <span className="bo-article-qte">× {l.quantite}</span>
                    <span className="bo-article-prix">
                      <Prix millimes={l.total_ligne_millimes} />
                    </span>
                  </li>
                ))}
              </ul>
              <dl className="bo-totaux liste-def">
                <div>
                  <dt>Sous-total</dt>
                  <dd><Prix millimes={f.sous_total_millimes} /></dd>
                </div>
                <div>
                  <dt>{f.sur_place ? "Remis sur place" : retrait ? (f.retrait?.nom ? `Retrait · ${f.retrait.nom}` : "Retrait en magasin") : `Livraison${f.livraison.zone ? ` (${f.livraison.zone})` : ""}`}</dt>
                  <dd>{f.sur_place ? "Sans livraison" : retrait ? "Gratuit" : parts.livraison === 0 ? "Offerte" : <Prix millimes={parts.livraison} />}</dd>
                </div>
                {f.remise_millimes > 0 ? (
                  <div className="bo-remise">
                    <dt>{estEchange ? "Couvert par l'ancienne pièce" : f.code_promo ? <>{f.par_avoir_millimes > 0 ? "Réglé avec un avoir" : "Code promo"} <span className="pm-ticket pm-ticket-petit">{f.code_promo}</span></> : "Remise"}</dt>
                    <dd>−<Prix millimes={parts.ancienne} /></dd>
                  </div>
                ) : null}
                {parts.offert > 0 ? <div className="bo-remise"><dt>Écart offert</dt><dd>−<Prix millimes={parts.offert} /></dd></div> : null}
                <div className="bo-total">
                  <dt>
                    {rienAEncaisser ? "À encaisser" : plusTard && f.statut !== "refusee" && f.statut !== "annulee" ? (resteDu >= f.total_millimes ? `À régler ${plusTard.avance ? "à la boutique" : "plus tard"}` : resteDu > 0 ? `Total, dont ${formatePrix(resteDu)} ${plusTard.avance ? "encore à payer" : "à régler plus tard"}` : regleEnPartie ? `Total, dont ${formatePrix(plusTard.regle_millimes!)} réglés, le reste déduit` : plusTard.avance ? "Déjà payé" : plusTard.regle_millimes ? "Réglé" : "Total, déduit depuis")
                      : f.sur_place ? (f.statut === "refusee" || f.statut === "annulee" ? "Annulé, rien n'est gardé" : `Payé au comptoir, ${ditPayePar(f.paye_par)}`)
                      : payeeEnLigne ? "Payé en ligne"
                      : enLigne && !["refusee", "annulee"].includes(f.statut) ? "À payer en ligne"
                      : f.statut === "livree" ? (retrait ? `Payé au retrait, ${ditPayePar(f.paye_par)}` : "Encaissé par le livreur")
                      : f.statut === "refusee" || f.statut === "annulee" ? (dejaRegle ? "Déjà payé, à rendre" : "Non encaissé")
                      : retrait ? "À encaisser au retrait" : "À encaisser à la livraison"}
                  </dt>
                  <dd><Prix millimes={f.total_millimes} fort /></dd>
                </div>
                {marge && marge.lignes > 0 && marge.lignes_sans_cout < marge.lignes ? (
                  <div className="bo-marge">
                    <dt>
                      {marge.lignes_sans_tva === 0 ? "Marge hors taxe sur les articles" : "Marge sur les articles"}
                      {marge.lignes_sans_cout ? <span className="discret"> ({marge.lignes_sans_cout} sans prix d&apos;achat)</span> : null}
                      {marge.lignes_sans_tva && !horsTva ? (
                        <span className="bo-marge-tva discret">
                          marge sur prix TTC{marge.lignes_sans_tva + marge.lignes_sans_cout < marge.lignes ? ` pour ${marge.lignes_sans_tva} article${marge.lignes_sans_tva > 1 ? "s" : ""}` : ""}{ecranFerme(boutique, `/gestion/${slug}/reglages`) ? null : <> : <Link href={lienReglages(slug, "tva")}>indiquez votre TVA</Link></>}
                        </span>
                      ) : null}
                    </dt>
                    <dd>
                      <Prix millimes={marge.marge} />
                      <span className="discret"> · {libelleTaux(tauxMarge(marge.base, marge.cout))}</span>
                    </dd>
                  </div>
                ) : marge && marge.lignes > 0 ? (
                  <div className="bo-marge">
                    <dt>Marge</dt>
                    <dd className="discret">prix d&apos;achat inconnus</dd>
                  </div>
                ) : null}
              </dl>
              {prixEnRoute && f.statut === "expediee" ? (
                prixEnRoute.raison === null ? (
                  <GesteEnRoute action={action} p={prixEnRoute} total={f.total_millimes} prenom={prenom} retrait={retrait} echeance={f.mode_paiement === "echeance"} avance={Boolean(f.reglement?.avance)}
                    erreur={messages.geste === "prix" ? messages.erreur ?? null : null} />
                ) : prixEnRoute.raison === "facturee" ? (
                  <p className="aide bo-geste-route">{factureSimple?.en_cours ? factureDAbord(factureSimple.en_cours, peut(role, REGLER)) : "Déjà facturée dans SkanFact : son prix ne change plus ici."}</p>
                ) : null
              ) : prixEnRoute && f.statut === "livree" && !estEchange && retoursClient?.possible ? (
                <p className="aide bo-geste-route">Livrée : son prix ne change plus. Pour un geste, {prixEnRoute.promotions && !ecranFerme(boutique, `/gestion/${slug}/promotions`)
                  ? <>faites à {prenom} <Link className="lien" href={`/gestion/${slug}/promotions`}>un code promo</Link> qui sert une seule fois.</>
                  : <>accordez une remise à {prenom} sur sa prochaine commande.</>}</p>
              ) : null}
            </section>

            {/* ---------------- L'historique ---------------- */}
            <section className="carte" aria-labelledby="historique-titre">
              <div className="carte-tete">
                <div>
                  <h2 id="historique-titre" className="carte-titre-icone"><Icone nom="journal" /> Historique</h2>
                </div>
              </div>
              <ol className="bo-journal">
                {journal.map((j) => (
                  <li key={j.cle}>
                    <span className="bo-journal-point" aria-hidden="true" />
                    <span className="bo-journal-texte">
                      {j.texte}
                      {j.detail ? <span className="bo-journal-detail"> — {j.detail}</span> : null}
                    </span>
                    <span className="bo-journal-meta">
                      <span className="bo-journal-auteur">{j.auteur}</span> · <span className="bo-journal-quand">{quand(j.le, maintenant)}</span>
                    </span>
                  </li>
                ))}
              </ol>
              {messagesClient.length ? (
                <ul className="bo-messages-client" role="list" aria-label="Messages au client">
                  {messagesClient.map((m) => (
                    <li key={`${m.evenement}-${m.le}`} data-etat={m.etat}>
                      <Icone nom={m.canal === "whatsapp" ? "telephone" : "courriel"} taille={14} />
                      {m.canal === "whatsapp" ? "WhatsApp" : "SMS"} « {libelleMessage(m.evenement, retrait)} »
                      {" "}<span className="discret">
                        {m.etat === "fait" ? `envoyé ${quand(m.le, maintenant)}` : m.etat === "a_envoyer" ? "en cours d'envoi" : m.etat === "sans_numero" ? "pas de numéro valable" : `non parti${m.erreur ? ` (${m.erreur})` : ""}`}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          </div>

          <aside className="pile bo-fiche-cote">
            {/* ---------------- Le client ---------------- */}
            <section className="carte" aria-labelledby="client-titre">
              <h2 id="client-titre" className="sr-only">Client</h2>
              <div className="bo-client">
                <span className="avatar avatar-l" style={styleAvatar(f.contact.nom)} aria-hidden="true">{initiales(f.contact.nom)}</span>
                <span className="bo-client-texte">
                  <span className="bo-client-nom">{f.contact.nom}</span>
                  {f.contact.telephone ? <a className="lien" href={lienAppel(f.contact.telephone)}>{telephoneLisible(f.contact.telephone)}</a>
                    : <span className="text-petit discret">De passage au comptoir, {dePassage(f.contact) ? "sans nom ni numéro" : "sans numéro"}</span>}
                </span>
              </div>
              {contactModifiable ? (
                <ModifierContact slug={slug} numero={f.numero} domicile={f.mode_livraison === "domicile"} compte={Boolean(f.client?.compte)}
                  factureIci={factureSimple?.en_cours} peutAnnulerFacture={peut(role, REGLER)}
                  key={`${f.contact.nom}|${f.contact.telephone}|${f.livraison.nom}|${f.livraison.telephone}`}
                  actuel={{ nom: f.contact.nom, telephone: telephoneLisible(f.contact.telephone), recoit_nom: f.livraison.nom ?? "", recoit_telephone: f.livraison.telephone ? telephoneLisible(f.livraison.telephone) : "" }} />
              ) : null}
              {f.client ? (
                <>
                  <p className="ui-etats mt-3">
                    {f.client.compte
                      ? numeroVerifie
                        ? <span className="ui-etat ui-etat-vert"><Icone nom="bouclier" taille={12} /> Numéro vérifié par SMS</span>
                        : <span className="ui-etat ui-etat-ambre">Compte client · numéro à confirmer à l&apos;appel</span>
                      : <span className="ui-etat">Commande en invité</span>}
                    {f.client.nb_commandes <= 1 ? <span className="ui-etat ui-etat-bleu">Nouveau client</span> : <span className="ui-etat">{f.client.nb_commandes} commandes</span>}
                    {f.client.nb_refus > 0 ? <span className="ui-etat ui-etat-rouge">{f.client.nb_refus} refus à la livraison</span> : null}
                    {(() => { const p = pastilleConfiance(f.client.niveau_risque); return p ? <span className={p.classe}>{p.texte}</span> : null; })()}
                  </p>
                  {/* À confirmer, l'étape d'appel le dit déjà ; ensuite, c'est ici que le préparateur le lit. */}
                  {aConfirmer && peut(role, CONFIRMER) ? null : <ASavoir nomDe={nomDe} client={f.client} maintenant={maintenant} />}
                  <p className="text-petit discret mt-3 bo-client-depuis">
                    Client depuis le {dateFr({ day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Tunis" }).format(new Date(f.client.depuis))}
                    {ecranFerme(boutique, `/gestion/${slug}/clients`) ? null : (
                      <Link href={`/gestion/${slug}/clients/${f.client.telephone.replace(/\D/g, "")}`} className="lien">Voir sa fiche <Icone nom="droite" taille={12} /></Link>
                    )}
                  </p>
                </>
              ) : null}
              {peut(role, PEUT_REPONDRE) && prevenir && (prevenir.adresse || prevenir.reponse_par || f.client?.compte) ? (
                <EcrireAuClient action={action} prenom={prenom} telephone={prevenir.reponse_par} courriel={prevenir.adresse} compte={Boolean(f.client?.compte)} />
              ) : null}
              {f.autres.length > 0 ? (
                <>
                  <h3 className="bo-sous-titre">Ses autres commandes</h3>
                  <ul className="bo-autres" role="list">
                    {f.autres.map((o) => (
                      <li key={o.numero}>
                        <Link href={`/gestion/${slug}/commandes/${o.numero}`} className="lien">{o.numero}</Link>
                        <span className={`bo-statut bo-statut-${o.statut}`}>{libelleStatut(o.statut)}</span>
                        <Prix millimes={o.total_millimes} />
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </section>

            {/* ---------------- La livraison ---------------- */}
            <section className="carte" aria-labelledby="livraison-titre">
              {f.sur_place ? (
                <>
                  <h2 id="livraison-titre" className="carte-titre-icone"><Icone nom="boutique" /> {estEchange ? "Remis sur place" : "Vendue au comptoir"}</h2>
                  <p className="bo-adresse">{estEchange ? "La nouvelle pièce a été remise en main propre au magasin." : "Articles remis en main propre au magasin, payés sur place."}</p>
                </>
              ) : retrait ? (
                <>
                  <h2 id="livraison-titre" className="carte-titre-icone"><Icone nom="boutique" /> Retrait en magasin</h2>
                  <p className="bo-adresse">
                    {f.contact.nom} vient la retirer
                    {f.retrait ? (
                      <>
                        {" "}au magasin :
                        <br />
                        {f.retrait.nom ? <><b>{f.retrait.nom}</b><br /></> : null}
                        {f.retrait.adresse}, {f.retrait.ville}
                        {f.retrait.horaires ? (
                          <>
                            <br />
                            <span className="discret">{f.retrait.horaires}</span>
                          </>
                        ) : null}
                      </>
                    ) : " au magasin."}
                  </p>
                  {adresseModifiable && gv ? (
                    <ModifierAdresse slug={slug} numero={f.numero} retrait actuelle={{ ligne1: "", ligne2: "", ville: "", gouvernorat: "", code_postal: "" }} gouvernorats={gouvernoratsListe}
                      factureIci={factureSimple?.en_cours} peutAnnulerFacture={peut(role, REGLER)} />
                  ) : null}
                </>
              ) : (
                <>
                  <h2 id="livraison-titre" className="carte-titre-icone"><Icone nom="lieu" /> Livraison</h2>
                  <address className="bo-adresse">
                    {autreRecoit ? <><b>{f.livraison.nom ?? f.contact.nom}</b> <span className="discret">reçoit le colis</span></> : f.contact.nom}
                    <br />
                    {autreRecoit ? <><a className="lien" href={lienAppel(f.livraison.telephone ?? f.contact.telephone)}>{telephoneLisible(f.livraison.telephone ?? f.contact.telephone)}</a><br /></> : null}
                    {f.livraison.ligne1}
                    {f.livraison.ligne2 ? (
                      <>
                        <br />
                        {f.livraison.ligne2}
                      </>
                    ) : null}
                    <br />
                    {f.livraison.code_postal ? `${f.livraison.code_postal} ` : ""}
                    {lieu(f.livraison.ville, f.livraison.gouvernorat)}
                  </address>
                  {adresseModifiable && gv ? (
                    <ModifierAdresse slug={slug} numero={f.numero}
                      factureIci={factureSimple?.en_cours} peutAnnulerFacture={peut(role, REGLER)}
                      key={`${f.livraison.ligne1}|${f.livraison.ligne2}|${f.livraison.ville}|${codeGouvernorat}|${f.livraison.code_postal}`}
                      actuelle={{ ligne1: f.livraison.ligne1 ?? "", ligne2: f.livraison.ligne2 ?? "", ville: f.livraison.ville ?? "",
                                  gouvernorat: codeGouvernorat, code_postal: f.livraison.code_postal ?? "" }}
                      gouvernorats={gouvernoratsListe} />
                  ) : null}
                </>
              )}
              {f.note_client && !(aConfirmer && peut(role, CONFIRMER)) ? (
                <p className="bo-note-client">
                  <strong>Note du client</strong> {f.note_client}
                </p>
              ) : null}
              {/* Elle est souvent écrite à la boutique : avant de la coller sur le colis, on la relit (alpha, Nadia N106). */}
              {f.note_client && auLivreur && !colisParti && !f.consigne_livreur && !f.cadeau ? (
                <form action={action} method="post" className="bo-note-ou">
                  <input type="hidden" name="action" value="note-livreur" />
                  <span>{f.note_au_livreur === false ? "Sa note reste entre vous : ni sur l'étiquette, ni dans la tournée." : "Sa note s'imprime sur l'étiquette du colis."}</span>
                  {peut(role, CONSIGNER) ? (
                    <button type="submit" name="au_livreur" value={f.note_au_livreur === false ? "oui" : "non"} className="btn-lien">{f.note_au_livreur === false ? "L'imprimer" : "Ne pas l'imprimer"}</button>
                  ) : null}
                </form>
              ) : null}
              {f.consigne_livreur ? (
                <p className="bo-note-client bo-consigne"><strong>Pour le livreur</strong> {f.consigne_livreur}</p>
              ) : null}
              {auLivreur && peut(role, CONSIGNER) ? (
                <details className="bo-pli mt-2">
                  <summary>{f.consigne_livreur ? <><Icone nom="crayon" /> Changer ce que lit le livreur</> : <><Icone nom="plus" /> Dire quelque chose au livreur</>} <Icone nom="bas" className="bo-pli-chevron" /></summary>
                  <form action={action} method="post" className="bo-formulaire">
                    <input type="hidden" name="action" value="consigne" />
                    {colisParti ? <input type="hidden" name="parti" value="1" /> : null}
                    <input type="hidden" name="consigne_avant" value={f.consigne_livreur ?? ""} />
                    <div className="champ">
                      <label htmlFor="consigne">Pour le livreur</label>
                      <textarea id="consigne" name="consigne" rows={2} maxLength={300} defaultValue={consigneDepart}
                        placeholder="Ex. Appeler avant de monter, la sonnette ne marche pas." aria-describedby="consigne-aide" />
                      <p id="consigne-aide" className="aide">
                        {colisParti ? "Le colis est déjà parti : appelez aussi le livreur." : f.cadeau ? "Dans le message de la tournée seulement : l'étiquette d'un cadeau n'en dit rien." : "Imprimé sur le bordereau, et dans le message de la tournée."}
                        {f.note_client && f.note_au_livreur !== false ? " Le livreur lit ceci à la place de la note du client." : ""} Le client ne le voit pas.
                      </p>
                    </div>
                    <div className="bo-boutons"><button type="submit" className="btn btn-second btn-petit">Enregistrer</button></div>
                  </form>
                </details>
              ) : null}
              {!f.sur_place && !["annulee", "refusee"].includes(f.statut) ? (
                <Cadeau action={action} cadeau={Boolean(f.cadeau)} mot={f.cadeau_mot ?? null} recu={`/gestion/${slug}/commandes/${f.numero}/recu`}
                  jePaie={f.cadeau_je_paie ? prenom : null} aEncaisser={f.mode_paiement === "cod" && f.total_millimes > 0} parLivreur={!retrait} parti={colisParti && !retrait} peutChanger={peut(role, CONSIGNER) && f.statut !== "livree"} />
              ) : null}
            </section>

            {/* ---------------- La facture ---------------- */}
            {factureSimple ? (
              <CarteFacture s={factureSimple} fact={fact} slug={slug} numero={f.numero} statut={f.statut} total={f.total_millimes + f.par_avoir_millimes} action={action} maintenant={maintenant}
                remise={retractation?.facture_remise_le ?? null} coupe={Boolean(etatSkanFact?.actif && !etatSkanFact.connecte)}
                droits={{ faire: peut(role, FACTURER), nommer: peut(role, NOMMER_FACTURE), annuler: peut(role, REGLER), regler: peut(role, ["proprietaire", "admin"]) }} />
            ) : null}

            {/* ---------------- La note interne ---------------- */}
            <section className="carte" aria-labelledby="note-titre">
              <h2 id="note-titre" className="carte-titre-icone"><Icone nom="note" /> Note interne</h2>
              {role !== "lecture" && role !== "comptable" ? (
                <form action={action} method="post" className="bo-formulaire mt-3">
                  <input type="hidden" name="action" value="note" />
                  <input type="hidden" name="note_avant" value={f.note_interne ?? ""} />
                  <div className="champ">
                    <label htmlFor="note-interne" className="sr-only">Note interne</label>
                    <textarea id="note-interne" name="note" maxLength={2000} rows={3} defaultValue={f.note_interne ?? ""}
                      placeholder="Visible par l'équipe seulement" />
                  </div>
                  <div className="bo-boutons">
                    <button type="submit" className="btn btn-second btn-petit">Enregistrer la note</button>
                  </div>
                </form>
              ) : (
                <p className="text-petit discret mt-2">{f.note_interne ?? "Aucune note."}</p>
              )}
            </section>
          </aside>
        </div>
      </div>

      {aConfirmer && peut(role, CONFIRMER) ? (
        <div className="bo-barre-mobile" role="group" aria-label={`Joindre ${prenom}`}>
          <a className="btn btn-primaire btn-grand" href={lienAppel(f.contact.telephone)}>
            <Icone nom="telephone" /> Appeler {prenom}
          </a>
          <a className="btn btn-second btn-grand bo-whatsapp" href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp à ${prenom}`}>
            <Icone nom="message" />
          </a>
        </div>
      ) : null}
    </div>
  );
}
