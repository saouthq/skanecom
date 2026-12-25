import type { Metadata } from "next";
import Link from "next/link";
import { Prix } from "@/components/Prix";
import { EnTetePage, initiales, styleAvatar } from "@/components/console/Coquille";
import { demandeOption } from "@/components/console/OptionFermee";
import { Icone, type NomIcone } from "@/components/console/Icone";
import { clientSession, exigeMembre, type Role } from "@/lib/console/session";
import { lieu } from "@/lib/commande";
import { resteDuStock, type ArticlesEnAlerte } from "@/lib/gestion/stock";
import { depuis, lesPlusVieuxDabord, phraseAttente } from "@/lib/gestion/attente";
import { LIBELLES_RESULTAT, PEUT_REPONDRE, lienAppel, lienWhatsApp, messageConfirmation, telephoneLisible } from "@/lib/gestion/libelles";
import { DIRECTION } from "@/lib/gestion/tableau";
import { lienReglages } from "@/lib/gestion/reglages-ecrans";
import { rappelEnvois, type EtatEnvois } from "@/lib/gestion/envois";
import { COMPTES, FACTURER, LIVRER, ecranFerme } from "@/lib/gestion/roles";
import { PEUT_SAISIR } from "@/lib/gestion/saisie";
import type { ProchainAppel as AAppeler } from "@/lib/gestion/prevenir";
import { lienModule, phraseModule, type ModuleAFinir } from "@/lib/gestion/modules";
import { PEUT_DECIDER_PRO } from "@/lib/gestion/pro";
import { PEUT_CHIFFRER, PEUT_PREPARER } from "@/lib/gestion/devis";
import { PEUT_MODERER } from "@/lib/gestion/avis";
import { jourLisible, PEUT_PROMOUVOIR } from "@/lib/gestion/promotions";
import { PEUT_PREVENIR } from "@/lib/gestion/reassort";
import { PEUT_RELANCER } from "@/lib/gestion/paniers";
import { duMois, enTnd, PEUT_FIXER, type Objectif } from "@/lib/gestion/objectif";
import { PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { jourArrivageCourt, type EcranArrivages } from "@/lib/gestion/arrivages";
import { argentDesLivreurs, type Encaissements, type MaCaisse } from "@/lib/gestion/encaissements";
import { VotreCaisse } from "@/components/console/CaisseDuSoir";
import { formateMontant } from "@/lib/prix";

import { pasEncoreOuverte } from "@/lib/maintenance";
import { mesVitrines } from "@/lib/gestion/vitrines";
import { PartagerBoutique } from "@/components/console/PartagerBoutique";
import { PremiersPas, etapesPremiersPas } from "@/components/console/PremiersPas";
import { dateFr } from "@/lib/dates";
import { contenuDe } from "@/lib/apparence";
import { dernierJourDe } from "@/lib/jours";
import { phraseDepasse, textesDepasses, type TexteDepasse } from "@/lib/gestion/promo-finie";
import { typographie } from "@/lib/typographie";

export const metadata: Metadata = { title: "Aujourd'hui" };

/* ============================================================================
   « AUJOURD'HUI » — le matin, ce qui attend l'équipe : les commandes à
   appeler (et à rappeler), à préparer, en route depuis trop longtemps, les
   retraits prêts ; ce que les modules demandent ; les pièces à réassortir.
   Chaque carte mène à sa liste. Ce qui attend un geste vient d'abord ; ce
   qui est à jour se range en dessous, discret. La journée en chiffres, pour
   la direction (public.gestion_aujourdhui).

   En tête, pour qui confirme les commandes : LE PROCHAIN APPEL — la
   commande qui attend depuis le plus longtemps (la première de la liste « à
   confirmer »), le client, depuis quand, ce qu'il a pris, ce qu'on sait de
   lui, et l'appel ou le message WhatsApp à portée de pouce. Le résultat se
   note sur la fiche, où mène le troisième bouton.
   ========================================================================== */

type Prochaine = {
  numero: string;
  cree_le: string;
  contact_nom: string;
  contact_telephone: string;
  mode_livraison: "domicile" | "retrait";
  ville: string | null;
  gouvernorat: string | null;
  total_millimes: number;
  /** Rien à payer à la remise : payée en ligne, ou réglée plus tard. */
  payee_en_ligne?: boolean;
  a_echeance?: boolean;
  /** Elle se payait à la remise, et il a déjà payé (…_il_a_deja_paye). */
  payee_avance?: boolean;
  /** « C'est moi qui paie » : un cadeau que le client règle avant l'envoi, pas encore payé. */
  je_paie?: boolean;
  /** À échéance : ce qui reste à régler, un acompte déjà ôté. */
  reste_millimes?: number | null;
  articles: number;
  premier_article: string | null;
  appels: number;
  dernier_appel: string | null;
  client: { nb_commandes: number; nb_refus: number; niveau_risque: string; compte: boolean } | null;
};

const CONFIRMER: Role[] = ["proprietaire", "admin", "confirmateur"];
/** Les gestes de la préparation (les bordereaux, le stock) : pas pour la lecture seule ni les appels. */
const PREPARER: Role[] = PEUT_STOCKER;

type Etat = {
  jour: string;
  direction: boolean;
  /** Ouverte au public depuis moins de trois jours : quand. */
  ouverte_le?: string | null;
  /** Le rappel des commandes qui attendent, à proposer : personne n'a encore choisi, et celles-ci attendent depuis la veille
   *  au moins (…_rappel_au_commercant). */
  rappel?: { nombre: number } | null;
  /** Un client peut la joindre depuis la vitrine : téléphone, WhatsApp, e-mail ou formulaire (…_joindre_la_boutique). */
  joignable?: boolean;
  commandes: {
    a_confirmer: number; a_rappeler: number; attente_depuis: string | null;
    a_preparer: number; en_livraison: number; en_retard: number; retraits_prets: number;
    /** Les précommandes qui attendent leur arrivage (migration 88). */
    precommandes?: number;
  };
  journee: { recues: number; annulees?: number; livrees: number; refusees: number; recues_millimes: number | null; livrees_millimes: number | null };
  modules: { sav: number | null; devis: number | null; devis_finissent?: number | null; avis: number | null; comptes_pro: number | null; prix_barres?: number | null };
  /** Depuis quand la plus ancienne attend (…_depuis_quand_il_attend). */
  attentes?: { sav: string | null; devis: string | null; avis: string | null; comptes_pro: string | null };
  stock: {
    ruptures: number;
    bas: number;
    pieces: { produit_id: string; produit: string; declinaison: string | null; sku: string; stock: number; seuil: number }[];
    /** Combien d'articles « Tout le stock » montrera, dans ce qu'il regarde : son magasin, ou toute la boutique. */
    articles?: ArticlesEnAlerte;
  };
};

const CONFIRMER_RETRACTATION: Role[] = ["proprietaire", "admin", "confirmateur"];

type Tache = {
  cle: string; nombre: number; titre: string; detail: string; href: string; icone: NomIcone; action?: { href: string; libelle: string }; action2?: { href: string; libelle: string };
  /** Ce qui suit son cours sans geste de l'équipe (colis en route, précommandes) :
   *  compté, mais sans la couleur « à faire » tant que rien n'est anormal. */
  enCours?: boolean; alerte?: boolean;
  /** Un client attend une réponse, depuis cette date : au-delà de trois jours, la carte remonte (lib/gestion/attente.ts). */
  attend?: string | null;
  /** Le geste est réservé (chiffrer un devis, valider un compte pro…) : la carte ne se montre qu'à qui peut le faire. */
  roles?: Role[];
};

/** Les suites où un client attend qu'on lui réponde. */
const ATTEND_UNE_REPONSE = new Set<string>(["non_recue", "retard", "plus_voulue", "echange", "message", "a_corriger", "a_annuler"]);

/** Ce que rend public.gestion_suites, dans l'ordre où l'équipe s'en occupe. */
type CleSuite = "relance" | "non_recue" | "retard" | "plus_voulue" | "echange" | "message" | "correction" | "a_corriger" | "a_annuler" | "a_prevenir" | "piece_attendue" | "reprise" | "echange_a_regler" | "avance_a_rendre" | "facture";
const SUITES: [CleSuite, { icone: NomIcone; roles: Role[]; titres: [string, string]; detail: string; alerte?: boolean; ancre?: string }][] = [
  ["relance", { icone: "telephone", roles: PEUT_REPONDRE, alerte: true, titres: ["Client qui vous relance", "Clients qui vous relancent"], detail: "Il attend de vos nouvelles depuis des jours : appelez-le, ou répondez-lui. Sans réponse d'ici un jour, il peut annuler." }],
  ["non_recue", { icone: "camion", roles: PEUT_REPONDRE, alerte: true, titres: ["Colis dit non reçu", "Colis dits non reçus"], detail: "La commande est marquée livrée, le client dit que non : voyez avec le livreur, puis répondez-lui." }],
  ["retard", { icone: "camion", roles: PEUT_REPONDRE, titres: ["Client qui attend son colis", "Clients qui attendent leur colis"], detail: "Il trouve que son colis tarde : relancez le livreur, puis répondez-lui." }],
  ["plus_voulue", { icone: "croix", roles: PEUT_REPONDRE, alerte: true, titres: ["Client qui ne veut plus de son colis", "Clients qui ne veulent plus de leur colis"], detail: "Il a trop attendu : arrêtez le colis chez le livreur, ou appelez le client pour le garder." }],
  ["echange", { icone: "echange", roles: PEUT_REPONDRE, titres: ["Échange demandé", "Échanges demandés"], detail: "Enregistrez l'échange, ou répondez-lui." }],
  ["message", { icone: "message", roles: PEUT_REPONDRE, alerte: true, titres: ["Message d'un client", "Messages de clients"], detail: "Lisez-le avant d'appeler le client ou d'envoyer le colis." }],
  ["correction", { icone: "crayon", roles: PEUT_REPONDRE, titres: ["Commande corrigée par le client", "Commandes corrigées par le client"], detail: "Adresse, téléphone ou articles : relisez-la avant de l'appeler." }],
  ["a_annuler", { icone: "croix", roles: CONFIRMER, alerte: true, titres: ["Annulation demandée au suivi", "Annulations demandées au suivi"], detail: "Demandée sans se connecter : appelez le client avant d'annuler." }],
  ["a_corriger", { icone: "crayon", roles: CONFIRMER, alerte: true, titres: ["Correction demandée au suivi", "Corrections demandées au suivi"], detail: "Demandée sans se connecter : appelez le client avant de l'appliquer." }],
  ["a_prevenir", { icone: "cloche", roles: LIVRER, titres: ["Client à prévenir : c'est prêt", "Clients à prévenir : c'est prêt"], detail: "Sa commande l'attend au magasin, et personne ne le lui a dit." }],
  ["piece_attendue", { icone: "echange", roles: LIVRER, titres: ["Pièce échangée à récupérer", "Pièces échangées à récupérer"], detail: "Le client a la nouvelle : l'ancienne doit encore vous revenir." }],
  ["reprise", { icone: "camion", roles: LIVRER, ancre: "#reprise", titres: ["Pièce à reprendre chez un client", "Pièces à reprendre chez des clients"], detail: "Le livreur doit y passer : donnez-lui le bordereau, puis enregistrez le retour quand la pièce arrive." }],
  ["echange_a_regler", { icone: "echange", roles: PEUT_SAISIR, titres: ["Échange arrêté à régler", "Échanges arrêtés à régler"], detail: "La nouvelle pièce n'a pas été remise, l'ancienne est chez vous : rendez-la, ou remboursez." }],
  ["avance_a_rendre", { icone: "billet", roles: FACTURER, alerte: true, ancre: "#deja-paye", titres: ["Client à rembourser", "Clients à rembourser"], detail: "Il avait payé d'avance, et la commande est annulée, refusée ou moins chère : rendez-lui la somme, puis « C'est rendu »." }],
  ["facture", { icone: "fichier", roles: FACTURER, ancre: "#facture-titre", titres: ["Facture à remettre", "Factures à remettre"], detail: "Au nom d'une société, sur une commande livrée : remettez-la, puis « Je l'ai remise »." }],
];

/** Écrit au suivi, sans se connecter : on le sait avant d'ouvrir la commande (Nadia N114). Les demandes à appliquer le disent déjà. */
const sansSeConnecter = (cle: CleSuite, nombre: number, auSuivi: number): string =>
  auSuivi === 0 || cle === "a_annuler" || cle === "a_corriger" ? ""
    : `${nombre === 1 ? "Écrit au suivi, sans se connecter" : auSuivi === nombre ? "Tous écrits au suivi, sans se connecter" : `Dont ${auSuivi} au suivi, sans se connecter`} : vérifiez avec le client avant de vous y fier. `;

const JOUR = dateFr({ weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Tunis" });

/** « aujourd'hui », « hier », « vendredi » : le jour où la boutique a ouvert, il y a trois jours au plus. */
const JOUR_SEMAINE = new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "Africa/Tunis" });
function ouverteDepuis(iso: string, maintenant: Date): string {
  const jour = JOUR_CLE.format(new Date(iso));
  if (jour === JOUR_CLE.format(maintenant)) return "aujourd'hui";
  return jour === JOUR_CLE.format(new Date(maintenant.getTime() - 86_400_000)) ? "hier" : JOUR_SEMAINE.format(new Date(iso));
}

/** « 19 h », « demain à 9 h » : quand rappeler celle qu'on vient d'essayer. */
const HEURE = new Intl.DateTimeFormat("fr-FR", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Tunis" });
const JOUR_CLE = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" });
function versQuand(iso: string, maintenant: Date): string {
  const d = new Date(iso);
  return `${JOUR_CLE.format(d) === JOUR_CLE.format(maintenant) ? "vers" : "demain vers"} ${HEURE.format(d).replace(":", " h ").replace(/ h 00$/, " h")}`;
}

/** La commande à appeler, avec tout ce qu'on en montre (public.gestion_prochain_appel, puis sa ligne). */
async function prochaineAAppeler(sb: Awaited<ReturnType<typeof clientSession>>, boutiqueId: string): Promise<{ data: { commande: Prochaine; appel: AAppeler } | null }> {
  const { data } = await sb.rpc("gestion_prochain_appel", { p_boutique_id: boutiqueId });
  const appel = data as AAppeler | null;
  if (!appel) return { data: null };
  const { data: l } = await sb.rpc("gestion_liste_commandes", { p_boutique_id: boutiqueId, p_etape: "a_confirmer", p_recherche: appel.numero, p_limite: 5, p_decalage: 0 });
  const commande = ((l as { commandes?: Prochaine[] } | null)?.commandes ?? []).find((x) => x.numero === appel.numero);
  return { data: commande ? { commande, appel } : null };
}

/** Ce que la vitrine annonce encore et qui est fini : ses textes en ligne, contre les promotions finies depuis deux mois. */
async function depasses(sb: Awaited<ReturnType<typeof clientSession>>, boutiqueId: string, maintenant: Date): Promise<TexteDepasse[]> {
  const depuisLe = new Date(maintenant.getTime() - 60 * 86_400_000).toISOString();
  const [{ data: theme }, { data: annonces }, { data: soldes }, { data: codes }] = await Promise.all([
    sb.from("themes").select("code, sections").eq("boutique_id", boutiqueId).maybeSingle(),
    sb.from("reglages").select("cle, valeur").eq("boutique_id", boutiqueId).in("cle", ["vitrine.annonce", "vitrine.annonce_jusquau"]),
    sb.from("soldes").select("nom, pourcentage, statut, fin, terminees_le").eq("boutique_id", boutiqueId).or(`statut.eq.en_cours,terminees_le.gte.${depuisLe}`).order("lancees_le", { ascending: false }).limit(30),
    // Le bon d'un seul client (fidélité, geste) ne s'annonce pas sur la vitrine.
    sb.from("codes_promo").select("code, type, valeur, fin, actif").eq("boutique_id", boutiqueId).eq("avoir", false)
      .or("limite_utilisations.is.null,limite_utilisations.gt.1").or(`fin.is.null,fin.gte.${depuisLe}`).order("created_at", { ascending: false }).limit(60),
  ]);
  const dit = new Map((annonces ?? []).map((r) => [r.cle as string, String(r.valeur ?? "")]));
  const contenu = contenuDe(theme ?? {});
  const promos = [
    ...(soldes ?? []).map((s) => ({ nom: s.nom as string, pourcentage: s.pourcentage as number, enCours: s.statut === "en_cours",
      // Terminée à la main avant son dernier jour : c'est ce jour-là qui compte.
      finieLe: s.terminees_le ? [dernierJourDe(s.terminees_le), s.fin ? dernierJourDe(s.fin) : null].filter((x): x is string => x !== null).sort()[0] : "" })),
    ...(codes ?? []).map((c) => ({ nom: c.code as string, code: true, pourcentage: c.type === "pourcentage" ? Number(c.valeur) : null,
      enCours: Boolean(c.actif) && (!c.fin || new Date(c.fin) > maintenant), finieLe: c.fin ? dernierJourDe(c.fin) : "" })),
  ];
  return textesDepasses({
    sections: contenu.sections ?? [], annonce: dit.get("vitrine.annonce") ?? "", annonceJusquau: dit.get("vitrine.annonce_jusquau") ?? "", structure: contenu.code,
    finies: promos.filter((p) => !p.enCours && p.finieLe !== ""), enCours: promos.filter((p) => p.enCours), maintenant,
  });
}

const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
const majuscule = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

export default async function Aujourdhui({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ erreur?: string; ok?: string }> }) {
  const [{ slug }, { erreur, ok }] = await Promise.all([params, searchParams]);
  const { boutique } = await exigeMembre(slug);
  const sb = await clientSession();
  const confirme = CONFIRMER.includes(boutique.role);
  const [{ data, error }, { data: file }, { data: alertes }, { data: paniers }, { data: dob }, { data: arr }, { data: dem }, { data: enc }, { data: lues }, { data: maC }] = await Promise.all([
    sb.rpc("gestion_aujourdhui", { p_boutique_id: boutique.boutique_id }),
    // Qui appeler maintenant : la plus ancienne « à confirmer », sauf celles qu'on vient d'essayer.
    confirme ? prochaineAAppeler(sb, boutique.boutique_id) : Promise.resolve({ data: null }),
    // Les clients dont la pièce est revenue (« Prévenez-moi de son retour »).
    sb.rpc("gestion_alertes_etat", { p_boutique_id: boutique.boutique_id }),
    // Les paniers laissés sans commande (réglage commande.relance_paniers).
    sb.rpc("gestion_paniers_etat", { p_boutique_id: boutique.boutique_id }),
    // L'objectif du mois, pour la direction.
    COMPTES.includes(boutique.role)
      ? sb.rpc("gestion_objectif", { p_boutique_id: boutique.boutique_id })
      : Promise.resolve({ data: null }),
    // Les arrivages annoncés : une pièce épuisée qui arrive ne se recommande pas.
    sb.rpc("gestion_arrivages", { p_boutique_id: boutique.boutique_id }),
    // Les demandes du formulaire de contact de la vitrine (réglage vitrine.formulaire_contact).
    sb.rpc("gestion_demandes_etat", { p_boutique_id: boutique.boutique_id }),
    // L'argent chez les livreurs : la direction le suit chaque jour (Encaissements).
    COMPTES.includes(boutique.role) ? sb.rpc("gestion_encaissements", { p_boutique_id: boutique.boutique_id }) : Promise.resolve({ data: null }),
    // Ce qui suit les commandes parties ou livrées : ce que les clients en disent, qui prévenir, les échanges, les factures.
    sb.rpc("gestion_suites", { p_boutique_id: boutique.boutique_id }),
    // Ce que ceux qui vendent au comptoir doivent trouver dans la caisse ce soir (alpha, Mourad N082).
    boutique.role === "vendeur" || boutique.role === "preparateur" ? sb.rpc("gestion_ma_caisse", { p_boutique_id: boutique.boutique_id }) : Promise.resolve({ data: null }),
  ]);
  // Référence → la date du premier arrivage attendu qui l'apporte (recette du 05/10).
  const arrivePar = new Map<string, string>();
  for (const a of ((arr as EcranArrivages | null)?.arrivages ?? []).filter((x) => x.statut === "attendu")) {
    for (const l of a.lignes) if (!arrivePar.has(l.sku) || a.date_prevue < arrivePar.get(l.sku)!) arrivePar.set(l.sku, a.date_prevue);
  }
  const objectif = dob as Objectif | null;
  const relances = paniers as { actif: boolean; a_relancer: number } | null;
  const reassort = alertes as { actif: boolean; a_prevenir: number; ouvertes: number } | null;
  if (error) throw new Error(`Aujourd'hui illisible : ${error.message}`);
  const e = data as Etat;
  const prochaine = file as { commande: Prochaine; appel: AAppeler } | null;
  const base = `/gestion/${slug}`;
  const maintenant = new Date();
  const c = e.commandes;

  const en = enc as Encaissements | null;
  const livreurs = en ? argentDesLivreurs(en.a_recevoir, formateMontant) : null;
  const demandes = dem as { actif: boolean; site_vitrine: boolean; nouvelles: number; total: number } | null;
  const tacheDemandes: Tache[] = demandes?.actif || demandes?.total
    ? [{ cle: "demandes", nombre: demandes.nouvelles, icone: "message", href: `${base}/demandes`,
        titre: demandes.nouvelles > 1 ? "Demandes de contact" : "Demande de contact",
        detail: demandes.nouvelles ? "Écrites par le formulaire de la vitrine : rappelez, puis « Je m'en occupe »." : "Aucune nouvelle demande." }]
    : [];
  // Un site vitrine ne prend pas de commande : ses demandes passent devant, et
  // les étapes de commande vides ne se montrent pas.
  const vitrineSeule = Boolean(demandes?.site_vitrine);
  // Les colis refusés (réglage stock.retour_au_colis_revenu) ou annulés en route qui reviennent : à remettre en stock en arrivant.
  // Entre magasins : les pièces promises à une commande d'un autre lieu, et celles qui arrivent (…_envois_entre_magasins).
  const { data: ev } = boutique.plusieurs_lieux && PREPARER.includes(boutique.role)
    ? await sb.rpc("gestion_envois_etat", { p_boutique_id: boutique.boutique_id })
    : { data: null };
  const envois = rappelEnvois(ev as EtatEnvois | null);
  const { count: retours } = PREPARER.includes(boutique.role)
    ? await sb.from("commandes").select("id", { count: "exact", head: true })
        .eq("boutique_id", boutique.boutique_id).in("statut", ["refusee", "annulee"]).not("expediee_at", "is", null).eq("stock_reintegre", false)
        .is("colis_perdu_le", null) // déclaré perdu : on ne l'attend plus (alpha, Nadia N095)
    : { count: 0 };
  // Les rétractations demandées depuis les comptes, pas encore traitées (revue de Luna) : la plus ancienne d'abord.
  const { data: retr, count: nbRetractations } = await sb.from("commandes").select("numero", { count: "exact" })
    .eq("boutique_id", boutique.boutique_id).not("retractation_demandee_le", "is", null).is("retractation_traitee_le", null)
    .order("retractation_demandee_le").limit(1);
  const premiereRetractation = ((retr ?? []) as { numero: string }[])[0]?.numero ?? null;
  // Payées en ligne puis annulées ou refusées (le paiement a pu arriver après) : le client attend son argent.
  const { data: arem, count: nbARembourser } = COMPTES.includes(boutique.role)
    ? await sb.from("commandes").select("numero", { count: "exact" })
        .eq("boutique_id", boutique.boutique_id).eq("mode_paiement", "konnect").eq("statut_paiement", "paye")
        .in("statut", ["annulee", "refusee"]).order("created_at").limit(1)
    : { data: null, count: 0 };
  const premiereARembourser = ((arem ?? []) as { numero: string }[])[0]?.numero ?? null;
  // Un module activé par SkanEcom qui attend encore la boutique (adresse du magasin, numéro WhatsApp, compte Konnect…).
  const { data: maf } = DIRECTION.includes(boutique.role)
    ? await sb.rpc("gestion_modules_a_finir", { p_boutique_id: boutique.boutique_id })
    : { data: null };
  const aFinir = (maf ?? []) as ModuleAFinir[];
  // Une option offerte qui finit, ou que SkanEcom vient de fermer : la direction l'apprenait par le journal (nadia N084).
  const { data: opt } = DIRECTION.includes(boutique.role)
    ? await sb.rpc("gestion_options_qui_finissent", { p_boutique_id: boutique.boutique_id })
    : { data: null };
  const options = (opt ?? []) as { libelle: string; jusqu_au: string | null; fermee: boolean }[];
  // Une promotion finie que l'accueil ou l'annonce dit encore : les clients demandent un prix qui n'existe plus (alpha, Nadia N104).
  const perimes = PEUT_PROMOUVOIR.includes(boutique.role) && boutique.statut === "active" ? await depasses(sb, boutique.boutique_id, maintenant) : [];
  // Ce qui suit la commande : la carte mène à la plus ancienne, sur sa fiche.
  const suites = (lues ?? {}) as Partial<Record<CleSuite, { nombre: number; numero: string; depuis?: string | null; /** Combien, écrites au suivi (…_la_voie_se_dit_partout). */ au_suivi?: number }>>;
  const tachesSuites: Tache[] = SUITES.flatMap(([cle, x]) => {
    const s = suites[cle];
    return s ? [{ cle, nombre: s.nombre, icone: x.icone, roles: x.roles, alerte: x.alerte, titre: s.nombre > 1 ? x.titres[1] : x.titres[0],
      // Ce qu'un client a écrit dit sa voie et porte son âge ; une pièce à récupérer ou une facture à remettre, non.
      detail: typographie([`${sansSeConnecter(cle, s.nombre, s.au_suivi ?? 0)}${x.detail}`, s.depuis && ATTEND_UNE_REPONSE.has(cle) ? phraseAttente(s.nombre, s.depuis, "une réponse", maintenant) : ""].filter(Boolean).join(" ")),
      attend: ATTEND_UNE_REPONSE.has(cle) ? s.depuis : null,
      href: `${base}/commandes/${encodeURIComponent(s.numero)}${x.ancre ?? ""}` }] : [];
  });
  const taches: Tache[] = [
    ...(vitrineSeule ? tacheDemandes : []),
    // Un colis payé jamais arrivé : le premier message du matin.
    ...tachesSuites.filter((x) => x.alerte),
    {
      cle: "a_confirmer", nombre: c.a_confirmer, icone: "telephone", href: `${base}?etape=a_confirmer`,
      titre: c.a_confirmer > 1 ? "Commandes à confirmer" : "Commande à confirmer",
      detail: c.a_confirmer
        ? [c.a_rappeler ? `dont ${c.a_rappeler} à rappeler` : null, c.attente_depuis ? `la plus ancienne attend depuis ${depuis(c.attente_depuis, maintenant)}` : null]
            .filter(Boolean).join(" · ")
        : "Tous les appels sont faits.",
    },
    {
      cle: "a_preparer", nombre: c.a_preparer, icone: "colis", href: `${base}?etape=a_preparer`,
      titre: "Colis à préparer",
      detail: c.a_preparer ? "Confirmés : à emballer et à remettre au transporteur." : "Rien en attente de préparation.",
      action: c.a_preparer && PREPARER.includes(boutique.role) ? { href: `${base}/bordereaux?etape=a_preparer`, libelle: "Imprimer les bordereaux" } : undefined,
      // Plusieurs colis : ce qu'il faut sortir des étagères, article par article.
      action2: c.a_preparer > 1 && PREPARER.includes(boutique.role) ? { href: `${base}/bordereaux?etape=a_preparer&vue=liste`, libelle: "Liste de préparation" } : undefined,
    },
    ...envois.map((x) => ({
      cle: `envois-${x.cle}`, nombre: x.nombre, icone: (x.cle === "envoyer" ? "echange" : "colis") as NomIcone, href: `${base}/stock/envois`,
      titre: x.cle === "envoyer" ? (x.nombre > 1 ? "Pièces à envoyer" : "Pièce à envoyer") : (x.nombre > 1 ? "Pièces en route entre magasins" : "Pièce en route entre magasins"),
      detail: x.cle === "envoyer" ? `${x.texte} : des commandes les y attendent.` : "À leur arrivée, notez-les reçues : leurs commandes seront prêtes.",
    })),
    {
      cle: "en_livraison", nombre: c.en_livraison, icone: "camion", href: `${base}?etape=expediees`,
      titre: "En route chez le client", enCours: true, alerte: c.en_retard > 0,
      detail: c.en_retard
        ? `${pluriel(c.en_retard, "colis", "colis")} depuis plus de 5 jours : un appel au transporteur.`
        : c.en_livraison ? "Rien d'anormal sur la route." : "Aucun colis en route.",
    },
    ...(retours
      ? [{ cle: "retours", nombre: retours, icone: "refus" as NomIcone, href: `/gestion/${slug}/stock#retours`, enCours: true,
          titre: retours > 1 ? "Colis qui reviennent" : "Colis qui revient",
          detail: retours > 1
            ? "Leurs pièces ne sont pas en vente : à l'arrivée de chaque colis, « Colis revenu » les remet en stock."
            : "Ses pièces ne sont pas en vente : à son arrivée, « Colis revenu » les remet en stock." }]
      : []),
    ...(c.precommandes
      ? [{ cle: "precommandes", nombre: c.precommandes, icone: "calendrier" as const, href: `${base}?etape=precommandes`,
          titre: c.precommandes > 1 ? "Commandes qui attendent des pièces" : "Commande qui attend des pièces", enCours: true,
          detail: "Précommandées, ou d'un devis accepté avant que tout soit en stock : à la réception, elles sont servies d'abord et passent « À préparer ».",
          action: { href: `${base}/produits/arrivages`, libelle: "Voir les arrivages" } }]
      : []),
    ...(c.retraits_prets
      ? [{ cle: "retraits", nombre: c.retraits_prets, icone: "boutique" as const, href: `${base}?etape=expediees`,
          titre: "Prêtes au comptoir", detail: "Le client vient la retirer : la commande l'attend au magasin." }]
      : []),
    ...tachesSuites.filter((x) => !x.alerte),
    ...(vitrineSeule ? [] : tacheDemandes),
    // Un versement incomplet : l'argent manque encore, le livreur doit le rendre (bêta, Slim S025).
    ...(en?.manque?.nombre
      ? [{ cle: "manque", nombre: en.manque.nombre, icone: "billet" as NomIcone, href: `${base}/encaissements#t-versements`, alerte: true,
          titre: en.manque.nombre > 1 ? "Versements incomplets" : "Versement incomplet",
          detail: `Il manque ${formateMontant(en.manque.millimes)} TND : réclamez-les au livreur, puis notez ce qui arrive.` }]
      : []),
    ...(livreurs
      ? [{ cle: "encaissements", icone: "billet" as NomIcone, href: `${base}/encaissements`, enCours: true, ...livreurs }]
      : []),
    ...(e.modules.sav !== null
      ? [{ cle: "sav", nombre: e.modules.sav, icone: "outil" as const, href: `${base}/sav`,
          titre: (e.modules.sav ?? 0) > 1 ? "Demandes de SAV" : "Demande de SAV", attend: e.attentes?.sav,
          detail: !e.modules.sav ? "Aucune nouvelle demande." : e.attentes?.sav ? phraseAttente(e.modules.sav, e.attentes.sav, "votre appel", maintenant) : "Nouvelles : le client attend un appel." }]
      : []),
    ...(e.modules.devis !== null
      ? [{ cle: "devis", nombre: e.modules.devis, icone: "fichier" as const, href: `${base}/devis`, roles: PEUT_CHIFFRER,
          titre: "Devis à chiffrer", attend: e.attentes?.devis,
          detail: !e.modules.devis ? "Aucune demande de devis en attente." : e.attentes?.devis ? phraseAttente(e.modules.devis, e.attentes.devis, "vos prix", maintenant) : "Des listes de chantier attendent vos prix." }]
      : []),
    ...(e.modules.devis_finissent
      ? [{ cle: "devis_finissent", nombre: e.modules.devis_finissent, icone: "horloge" as const, href: `${base}/devis?filtre=envoyes`, roles: PEUT_PREPARER,
          titre: "Devis qui expirent", detail: "Sans réponse, et plus valables d'ici deux jours : un appel, ou renvoyez-les." }]
      : []),
    ...(e.modules.avis !== null
      ? [{ cle: "avis", nombre: e.modules.avis, icone: "etoile" as const, href: `${base}/avis`, roles: PEUT_MODERER,
          titre: "Avis à relire", detail: e.modules.avis ? `Relisez-les avant qu'ils paraissent sur la vitrine.${e.attentes?.avis ? ` ${e.modules.avis > 1 ? "Le plus ancien attend" : "Il attend"} depuis ${depuis(e.attentes.avis, maintenant)}.` : ""}` : "Aucun avis à relire." }]
      : []),
    ...(reassort && (reassort.actif || reassort.ouvertes)
      ? [{ cle: "reassort", nombre: reassort.a_prevenir, icone: "cloche" as const, href: `${base}/reassort`, roles: PEUT_PREVENIR,
          titre: reassort.a_prevenir > 1 ? "Clients à prévenir" : "Client à prévenir",
          detail: reassort.a_prevenir ? `${reassort.a_prevenir > 1 ? "Leur" : "Sa"} pièce est de retour en stock : le message est prêt.` : "Personne n'attend une pièce revenue." }]
      : []),
    ...(relances?.actif
      ? [{ cle: "paniers", nombre: relances.a_relancer, icone: "panier" as const, href: `${base}/paniers`, roles: PEUT_RELANCER,
          titre: relances.a_relancer > 1 ? "Paniers à relancer" : "Panier à relancer",
          detail: relances.a_relancer ? `Laissé${relances.a_relancer > 1 ? "s" : ""} sans commande depuis plus d'une heure : le message est prêt.` : "Aucun panier laissé en route." }]
      : []),
    // Ouverte, et personne ne peut la joindre : ses mentions légales n'ont rien à dire (bêta, Hajer H001).
    ...(e.joignable === false && boutique.statut === "active"
      ? [{ cle: "contact", nombre: 1, icone: "telephone" as NomIcone, href: lienReglages(slug, "contact"), roles: DIRECTION, alerte: true,
          titre: "Vos clients ne peuvent pas vous joindre", detail: "Ni téléphone, ni WhatsApp, ni e-mail sur votre vitrine : ajoutez au moins un numéro." }]
      : []),
    ...(aFinir.length
      ? [{ cle: "modules", nombre: aFinir.length, icone: "modules" as NomIcone, href: lienModule(slug, aFinir[0].module),
          titre: aFinir.length > 1 ? "Modules à terminer" : `${aFinir[0].libelle} à terminer`,
          detail: aFinir.length > 1
            ? `${aFinir.map(phraseModule).join(" · ")}.`
            : `Activé pour vous, il ne se montre pas encore : il manque ${aFinir[0].manque}.` }]
      : []),
    ...(nbARembourser && premiereARembourser
      ? [{ cle: "a_rembourser", nombre: nbARembourser, icone: "billet" as NomIcone, href: `${base}/commandes/${premiereARembourser}#a-rembourser`, alerte: true,
          titre: nbARembourser > 1 ? "Paiements en ligne à rembourser" : "Paiement en ligne à rembourser",
          detail: "Payée en ligne, puis annulée ou refusée : remboursez le client depuis Konnect, puis « Remboursement fait »." }]
      : []),
    ...(nbRetractations && premiereRetractation
      ? [{ cle: "retractations", nombre: nbRetractations, icone: "rendre" as const, href: `${base}/commandes/${premiereRetractation}#t-retractation`, roles: CONFIRMER_RETRACTATION,
          titre: nbRetractations > 1 ? "Rétractations à traiter" : "Rétractation à traiter",
          detail: "Le client a changé d'avis, dans le délai légal : convenez du retour, puis marquez-la traitée." }]
      : []),
    ...(perimes.length
      ? [{ cle: "depasse", nombre: perimes.length, icone: "etiquette" as const, roles: PEUT_PROMOUVOIR,
          href: perimes[0].cle === null ? `${base}/apparence?panneau=cadre` : `${base}/apparence?panneau=accueil&bloc=${perimes[0].cle}`,
          titre: perimes.some((x) => x.promotion) ? (perimes.length > 1 ? "Promotions finies encore annoncées" : "Promotion finie encore annoncée") : (perimes.length > 1 ? "Dates passées sur la vitrine" : "Date passée sur la vitrine"),
          detail: phraseDepasse(perimes[0], maintenant) }]
      : []),
    // Des prix barrés sans dernier jour, dans une formule qui n'ouvre plus les promotions : personne d'autre ne les rendra.
    ...(e.modules.prix_barres
      ? [{ cle: "prix-barres", nombre: e.modules.prix_barres, icone: "etiquette" as const, href: `${base}/promotions/prix-barres`, roles: PEUT_PROMOUVOIR,
          titre: "Prix barrés à terminer", detail: "Votre formule n'ouvre plus les promotions : leurs prix restent baissés tant que vous ne les terminez pas." }]
      : []),
    ...(e.modules.comptes_pro !== null
      ? [{ cle: "pros", nombre: e.modules.comptes_pro, icone: "personne" as const, href: `${base}/clients/pros`, roles: PEUT_DECIDER_PRO,
          titre: "Comptes pro à valider", attend: e.attentes?.comptes_pro,
          detail: !e.modules.comptes_pro ? "Aucune demande de compte pro." : e.attentes?.comptes_pro ? phraseAttente(e.modules.comptes_pro, e.attentes.comptes_pro, "ses prix", maintenant) : "Des professionnels demandent leurs prix." }]
      : []),
  ];
  const COMMANDES = new Set(["a_confirmer", "a_preparer", "en_livraison"]);
  // Le fil des commandes se montre à toute l'équipe (c'est son travail qui vient) ; un geste réservé, à qui peut le faire.
  // Et rien qui mène à un écran fermé à ce rôle (la comptabilité n'ouvre ni le stock ni les arrivages).
  const mene = (href: string | undefined) => href === undefined || ecranFerme(boutique, href) === null;
  const permises = taches.filter((x) => (!x.roles || x.roles.includes(boutique.role)) && mene(x.href))
    .map((x) => ({ ...x, action: mene(x.action?.href) ? x.action : undefined }));
  const montrees = vitrineSeule ? permises.filter((x) => x.nombre > 0 || !COMMANDES.has(x.cle)) : permises;
  const aFaire = lesPlusVieuxDabord(montrees.filter((x) => x.nombre > 0), maintenant);
  const aJour = montrees.filter((x) => x.nombre === 0);
  // Un site vitrine ne vend ni ne livre : ni stock à réassortir, ni chiffres de commandes.
  // Ce qui attend un geste : pas ce qui suit son cours (les colis en route, les
  // précommandes) — seulement les colis en retard, qui demandent un appel.
  const total = aFaire.reduce((n, x) => n + (x.enCours ? 0 : x.nombre), 0) + c.en_retard;
  // En préparation, ou ouverte à son équipe seulement : les premiers pas en tête (revue de Luna n° 2, P7).
  const visible = boutique.statut === "active";
  const aOuvrir = await pasEncoreOuverte(boutique.statut, slug);
  // Une boutique qui n'a pas encore ouvert entre son stock : rien à réassortir (« 34 sous le seuil », le premier soir).
  const stockAlerte = vitrineSeule || aOuvrir ? 0 : e.stock.ruptures + e.stock.bas;
  // Ouverte au public : le lien à envoyer, à portée de pouce de qui la dirige.
  const adresse = visible && !aOuvrir && DIRECTION.includes(boutique.role) ? (await mesVitrines()).get(boutique.boutique_id) : undefined;
  const premiersPas = aOuvrir && mene(`${base}/reglages`) ? await etapesPremiersPas(sb, boutique.boutique_id, slug, visible) : null;

  return (
    <>
      <EnTetePage
        titre="Aujourd'hui"
        description={
          <>
            <span className="jd-jour">{majuscule(JOUR.format(new Date(`${e.jour}T12:00:00`)))}</span>
            {" · "}
            {total
              ? `${pluriel(total, "chose attend", "choses attendent")} un geste de l'équipe.`
              : "Tout est à jour : rien n'attend."}
          </>
        }
        actions={adresse && !e.ouverte_le ? <div className="jd-partage-tete"><PartagerBoutique nom={boutique.nom} adresse={adresse} /></div> : undefined}
      />

      {erreur ? <p className="message message-erreur" role="alert">{erreur.slice(0, 300)}</p> : null}
      {ok ? <p className="message message-succes" role="status">{ok.slice(0, 300)}</p> : null}
      {/* Des commandes attendent et rien ne le rappelle : la boutique d'avant ce réglage le découvre ici (alpha, console N121). */}
      {e.rappel ? (
        <form action={`${base}/aujourdhui/rappel`} method="post" className="message jd-option" role="note">
          <span>
            <b>{pluriel(e.rappel.nombre, "commande attend", "commandes attendent")} depuis plus d&apos;un jour ouvré.</b>{" "}
            Voulez-vous un rappel par e-mail, une fois par jour, quand des commandes attendent depuis plus de 2 jours ouvrés ?
          </span>
          <span className="jd-option-gestes">
            <button className="btn btn-second btn-petit" name="rappel" value="oui">Oui, me le rappeler</button>
            <button className="btn btn-petit btn-fantome" name="rappel" value="non">Non merci</button>
          </span>
        </form>
      ) : null}
      {options.map((o) => (
        <p key={o.libelle + (o.jusqu_au ?? "")} className="message jd-option" role="note">
          <span>
            {o.fermee ? <><b>{o.libelle}</b> : votre formule SkanEcom n&apos;ouvre plus cette option. Rien n&apos;est effacé.</>
              : <><b>{o.libelle}</b> : offert jusqu&apos;au {jourLisible(o.jusqu_au!, maintenant)}. Ensuite, l&apos;option se ferme ; rien n&apos;est effacé.</>}
            {" "}<Link href={demandeOption(slug, boutique.nom, o.libelle)}>{o.fermee ? "Demander à la rouvrir" : "Demander à la garder"}</Link>
          </span>
        </p>
      ))}
      {premiersPas ? <PremiersPas etapes={premiersPas} /> : null}
      {/* Le jour où elle ouvre se fête : Slim l'avait découvert en allant voir lui-même (bêta, S006). */}
      {e.ouverte_le && adresse ? (
        <section className="carte jd-ouverte" aria-labelledby="jd-ouverte">
          <span className="jd-calme-icone"><Icone nom="boutique" taille={22} /></span>
          <div>
            <h2 id="jd-ouverte">Votre boutique est ouverte !</h2>
            <p>Tout le monde peut la voir et commander, depuis {ouverteDepuis(e.ouverte_le, maintenant)}. Envoyez son adresse à vos clients.</p>
          </div>
          <div className="jd-ouverte-gestes">
            <PartagerBoutique nom={boutique.nom} adresse={adresse} />
            <a className="btn btn-second" href={adresse} target="_blank" rel="noopener"><Icone nom="externe" /> La voir comme un client</a>
          </div>
        </section>
      ) : null}

      {prochaine ? <ProchainAppel commande={prochaine.commande} appel={prochaine.appel} base={base} boutique={boutique.nom} maintenant={maintenant} /> : null}

      {aFaire.length ? (
        <section aria-labelledby="jd-a-faire">
          {/* Rien que des colis en route (ou des précommandes) : ça suit son cours, ce n'est pas « à faire ». */}
          <h2 id="jd-a-faire" className="jd-titre">{aFaire.some((x) => !x.enCours || x.alerte) ? "À faire" : "En cours"}</h2>
          <ul className="jd-grille" role="list">
            {aFaire.map((x, i) => <Carte key={x.cle} tache={x} rang={i} />)}
          </ul>
        </section>
      ) : (
        <div className="carte jd-calme">
          <span className="jd-calme-icone"><Icone nom="succes" taille={22} /></span>
          <div>
            <strong>Tout est à jour</strong>
            <p className="aide">Aucune commande n&apos;attend d&apos;appel ni de préparation. Les nouvelles s&apos;afficheront ici, et dans la pastille « Commandes ».</p>
          </div>
        </div>
      )}

      {maC ? <VotreCaisse m={maC as MaCaisse} /> : null}

      {stockAlerte ? (
        <section className="carte jd-stock" aria-labelledby="jd-stock">
          <div className="jd-stock-tete">
            <h2 id="jd-stock" className="carte-titre-icone"><Icone nom="alerte" /> Stock à réassortir</h2>
            <span className="aide">
              {[e.stock.ruptures ? pluriel(e.stock.ruptures, "version épuisée", "versions épuisées") : null,
                e.stock.bas ? `${e.stock.bas} sous le seuil d'alerte` : null].filter(Boolean).join(" · ")}
            </span>
          </div>
          <ul className="jd-pieces" role="list">
            {e.stock.pieces.map((p) => (
              <li key={p.sku}>
                <Link href={`${base}/produits/${p.produit_id}`} className="jd-piece">
                  <span className="jd-piece-nom">
                    <b>{p.produit}</b>
                    <span className="discret">{[p.declinaison, p.sku].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="ui-etats">
                    {arrivePar.has(p.sku) ? (
                      <span className="ui-etat ui-etat-bleu"><Icone nom="calendrier" taille={12} /> Arrive le {jourArrivageCourt(arrivePar.get(p.sku)!)}</span>
                    ) : null}
                    <span className={p.stock <= 0 ? "ui-etat ui-etat-rouge" : "ui-etat ui-etat-ambre"}>
                      {p.stock <= 0 ? "Épuisée" : `${p.stock} en stock`}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="jd-stock-gestes">
            <Link className="btn btn-primaire btn-petit" href={`${base}/stock#a-commander`}>
              Préparer la commande fournisseur <Icone nom="droite" taille={14} />
            </Link>
            {/* La liste montre les plus urgentes ; « Tout le stock », toutes, dans le même magasin (alpha, Mourad N083). */}
            {resteDuStock(e.stock).map((l) => (
              <Link key={l.filtre} className="btn btn-second btn-petit" href={`${base}/stock/etat?filtre=${l.filtre}`}>
                {l.texte} <Icone nom="droite" taille={14} />
              </Link>
            ))}
            {PREPARER.includes(boutique.role) ? (
              <>
                <Link className="btn btn-second btn-petit" href={`${base}/produits/reception`}>
                  <Icone nom="colis" taille={14} /> Réceptionner une livraison
                </Link>
                <Link className="btn btn-second btn-petit" href={`${base}/produits/arrivages`}>
                  <Icone nom="calendrier" taille={14} /> Annoncer un arrivage
                </Link>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      {e.direction && !vitrineSeule ? (
        <section className="carte jd-journee" aria-labelledby="jd-journee">
          <h2 id="jd-journee" className="carte-titre-icone"><Icone nom="graphique" /> La journée</h2>
          <dl className="jd-chiffres">
            <div>
              <dt>Reçues</dt>
              <dd>{e.journee.recues}</dd>
              {e.journee.recues_millimes !== null ? <dd className="aide"><Prix millimes={e.journee.recues_millimes} />{e.journee.annulees ? `, sans ${e.journee.annulees > 1 ? `les ${e.journee.annulees} annulées` : "l'annulée"}` : ""}</dd> : null}
            </div>
            <div>
              <dt>Livrées</dt>
              <dd>{e.journee.livrees}</dd>
              {e.journee.livrees_millimes !== null ? <dd className="aide"><Prix millimes={e.journee.livrees_millimes} /> encaissés</dd> : null}
            </div>
            <div>
              <dt>Refusées</dt>
              <dd>{e.journee.refusees}</dd>
            </div>
          </dl>
          {objectif ? (
            objectif.objectif ? (
              <Link className="jd-objectif" href={`${base}/tableau#objectif`}>
                <span className="jd-objectif-texte">
                  <b>Objectif {duMois(objectif.mois)} : {Math.round((objectif.livre / objectif.objectif) * 100)} %</b>
                  <span className="aide">
                    {enTnd(objectif.livre)} livrés sur {enTnd(objectif.objectif)}
                    {objectif.par_jour ? ` · ${enTnd(objectif.par_jour)} par jour pour l'atteindre` : " · atteint"}
                  </span>
                </span>
                <span className="jd-objectif-jauge" aria-hidden="true">
                  <span style={{ inlineSize: `${Math.min(100, (objectif.livre / objectif.objectif) * 100)}%` }} />
                </span>
              </Link>
            ) : PEUT_FIXER.includes(boutique.role) ? (
              <Link className="btn-lien aide jd-objectif-fixer" href={`${base}/tableau#objectif`}>Fixer l&apos;objectif {duMois(objectif.mois)} →</Link>
            ) : null
          ) : null}
          <Link className="btn-lien aide" href={`${base}/tableau`}>Le tableau de bord, sur 30 jours →</Link>
        </section>
      ) : null}
      {/* Au téléphone, il ne passe pas devant ce qui reste à faire (creation.css). */}
      {adresse && !e.ouverte_le ? <div className="jd-partage-bas"><PartagerBoutique nom={boutique.nom} adresse={adresse} /></div> : null}

      {aJour.length ? (
        <section aria-labelledby="jd-a-jour">
          <h2 id="jd-a-jour" className="jd-titre jd-titre-discret">À jour</h2>
          <ul className="jd-grille jd-grille-calme" role="list">
            {aJour.map((x, i) => <Carte key={x.cle} tache={x} rang={i} />)}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Carte({ tache, rang }: { tache: Tache; rang: number }) {
  return (
    <li className="jd-carte" data-a-faire={tache.nombre > 0 && (!tache.enCours || tache.alerte) ? "" : undefined}
        data-en-cours={tache.nombre > 0 && tache.enCours && !tache.alerte ? "" : undefined} style={{ "--i": rang } as React.CSSProperties}>
      <Link href={tache.href} className="jd-carte-lien">
        <span className="jd-carte-icone"><Icone nom={tache.icone} taille={18} /></span>
        <span className="jd-carte-nombre">{tache.nombre}</span>
        <span className="jd-carte-titre">{tache.titre}</span>
        <span className="jd-carte-detail">{tache.detail}</span>
        <span className="jd-carte-fleche" aria-hidden="true"><Icone nom="droite" taille={16} /></span>
      </Link>
      {tache.action ? (
        <Link href={tache.action.href} className="jd-carte-action">{tache.action.libelle}</Link>
      ) : null}
      {tache.action2 ? (
        <Link href={tache.action2.href} className="jd-carte-action">{tache.action2.libelle}</Link>
      ) : null}
    </li>
  );
}

/* Le prochain appel : qui, depuis quand, quoi, ce qu'on sait — et le geste. */
function ProchainAppel({ commande: c, appel, base, boutique, maintenant }: { commande: Prochaine; appel: AAppeler; base: string; boutique: string; maintenant: Date }) {
  const prenom = c.contact_nom.trim().split(/\s+/)[0] ?? c.contact_nom;
  const whatsapp = lienWhatsApp(
    c.contact_telephone,
    messageConfirmation({
      prenom, boutique, numero: c.numero, totalMillimes: c.total_millimes, articles: c.articles, ville: c.ville,
      retraitA: c.mode_livraison === "retrait" ? boutique : null,
      payee: c.payee_en_ligne, plusTard: c.a_echeance ? { reste_millimes: c.reste_millimes ?? c.total_millimes, comment: c.payee_avance ? "à la boutique" : "comme convenu" } : null, jePaie: c.je_paie,
    }),
  );
  const faits = [
    c.client && c.client.nb_commandes > 1 ? `${c.client.nb_commandes}\u00a0commandes chez vous` : "Nouveau client",
    c.client && c.client.nb_refus > 0 ? pluriel(c.client.nb_refus, "refus passé", "refus passés") : null,
    c.appels > 0 ? `Appelé ${c.appels}×${c.dernier_appel ? ` · ${(LIBELLES_RESULTAT[c.dernier_appel] ?? c.dernier_appel).toLowerCase()}` : ""}` : null,
  ].filter(Boolean) as string[];
  return (
    <section className="jd-prochain" aria-labelledby="jd-prochain-titre">
      <p className="jd-prochain-sur" id="jd-prochain-titre">
        <span className="jd-prochain-pouls" aria-hidden="true" />
        {/* Personne à appeler maintenant : la première, et quand. Essayée tout à l'heure, ou « Appelez après 17 h » (alpha, Nadia N111). */}
        {appel.pas_avant ? <>{c.appels > 0 ? "À rappeler" : "À appeler"} {versQuand(appel.pas_avant, maintenant)}</> : <>Le prochain appel · attend depuis {depuis(c.cree_le, maintenant)}</>}
      </p>
      <div className="jd-prochain-corps">
        <span className="avatar jd-prochain-avatar" style={styleAvatar(c.contact_nom)} aria-hidden="true">{initiales(c.contact_nom)}</span>
        <div className="jd-prochain-qui">
          <strong>{c.contact_nom}</strong>
          <span>
            {telephoneLisible(c.contact_telephone)} · {c.mode_livraison === "retrait" ? "retrait en magasin" : lieu(c.ville, c.gouvernorat)}
          </span>
          <span className="jd-prochain-quoi">
            <b className="tabular-nums">{c.numero}</b> · {c.premier_article ?? pluriel(c.articles, "article", "articles")}
            {c.articles > 1 && c.premier_article ? ` et ${pluriel(c.articles - 1, "autre", "autres")}` : ""} · <Prix millimes={c.total_millimes} />
          </span>
          {faits.length ? <span className="jd-prochain-faits">{faits.join(" · ")}</span> : null}
          {/* « Appelez avant 18 h » : avant d'appeler, pas après (alpha, nadia N060). */}
          {appel.note_client ? <span className="jd-prochain-note"><Icone nom="note" taille={14} /> « {appel.note_client} »</span> : null}
        </div>
      </div>
      <div className="jd-prochain-gestes">
        <a className="btn btn-succes btn-grand jd-prochain-appel" href={lienAppel(c.contact_telephone)}>
          <Icone nom="telephone" /> Appeler {prenom}
        </a>
        <a className="btn btn-second btn-grand" href={whatsapp} target="_blank" rel="noopener noreferrer">
          <Icone nom="message" /> WhatsApp
        </a>
        <Link className="btn btn-fantome btn-grand" href={`${base}/commandes/${encodeURIComponent(c.numero)}`}>
          Ouvrir la commande <Icone nom="droite" taille={16} />
        </Link>
      </div>
    </section>
  );
}
