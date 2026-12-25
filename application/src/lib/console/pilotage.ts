import { themeDeLaBoutique } from "@/lib/theme";
import { attendOuverture } from "@/lib/maintenance";
import { ETAPES_MISE_EN_PLACE, type CleEtape } from "./mise-en-place";
import { chuteAnormale, phrasePrixCasses, type ChuteDePrix, type PrixCasses } from "./prix-casses";
import { arretDeLEquipe, colisQuiDorment, relancesDites, resteAFinir, type Attente } from "./attente";
import { auSoir, echeance, jourEntier, type DepartLu } from "./depart";
import { relanceDite, type DitePayee, type RelanceLue } from "./relance";
import { formateMontant } from "@/lib/prix";
import { seReference } from "@/lib/seo";
import { SEUIL_RETARD_JOURS, jourLisible, joursDepuis, type SituationSkanFact } from "./skanfact";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   LE POSTE DE PILOTAGE (accueil de la console) — ce que rend
   public.console_pilotage, et ce qu'on en dit : la couleur de chaque
   boutique, ce qui attend, ce qui est « à surveiller ».
   ========================================================================== */

export type LignePilotage = {
  id: string;
  slug: string;
  nom: string;
  statut: "active" | "en_preparation" | "suspendue" | string;
  /** Active, mais ouverte pour son équipe seulement (accueil-serveur.ts) : pas encore au public. */
  pour_equipe?: boolean;
  /** Fermée, et ses données effacées (accueil-serveur.ts) : il n'en reste que le contrat et le journal. */
  effacee?: boolean;
  /** Montrée aux prospects, pas une cliente (migration 78). */
  demonstration: boolean;
  creee_le: string;
  hote: string | null;
  marque: {
    code: string | null;
    couleurs: Record<string, string>;
    logo_chemin: string | null;
    logo_mode: "masque" | "image" | null;
    logo_ratio: number | null;
    monogramme_chemin: string | null;
    image: string | null;
  };
  mise_en_place: { faites: number; total: number; prochaine: CleEtape | null };
  commandes: Attente & { semaine: number; encaisse_semaine: number };
  /** Les commandes reçues chaque jour, du plus ancien (J-6) à aujourd'hui. */
  jours: number[];
  produits: number;
  publies: number;
  equipe: number;
  support: { jusqua: string; role: "lecture" | "admin" } | null;
  /** Son ticket « Demander l'ouverture », encore à traiter (private.ouverture_demandee) ; absent d'une réponse d'avant. */
  ouverture_demandee?: { numero: number; le: string } | null;
  /** Elle ferme ce soir-là ; et son ticket « Arrêter mon abonnement », encore ouvert (…_fermer_a_une_date). */
  ferme_le?: string | null;
  arret_demande?: { numero: number; le: string } | null;
  /** La première facture convenue avec elle, passée sans que rien ne parte. */
  premiere_passee?: string | null;
  /** La même, dès trois jours avant : rien n'est prêt pour qu'elle parte (private.premiere_facture_due). */
  premiere_due?: string | null;
  /** Des prix tombés de moitié ou plus ces sept jours, et restés là (private.chute_de_prix). */
  chute?: ChuteDePrix | null;
  /** Des commandes pas encore parties, passées à un prix corrigé depuis (…_commandes_au_prix_casse). */
  prix_casses?: PrixCasses | null;
  /** Son client SkanFact et la dernière situation lue (cadrage 06, migration 79) ;
   *  `echeance` : la plus ancienne des factures qui restaient à payer, et sa facture. */
  facturation: {
    client: string;
    raison_sociale: string;
    situation: SituationSkanFact | null;
    lue_le: string | null;
    echeance: string | null;
    numero: string | null;
    /** Après combien de jours de retard on le signale : réglé sur Revenus (alpha, console N095). */
    seuil_retard?: number;
    /** La dernière relance notée, et s'il y a quelqu'un à relancer. */
    relance?: RelanceLue | null;
    joignable?: boolean;
    /** Une facture que le client dit avoir payée, et que SkanFact réclame encore (alpha, console N123). */
    dite_payee?: (DitePayee & { numero: string; reste: string }) | null;
  } | null;
};

/** Les couleurs de la vitrine : l'accent, le fond, l'encre (gabarit compris). */
export function couleursDe(l: LignePilotage): { accent: string; fond: string; encre: string } {
  const t = themeDeLaBoutique({ code: l.marque.code, couleurs: l.marque.couleurs });
  return { accent: t.couleurs.accent, fond: t.couleurs.fond, encre: t.couleurs.encre };
}

/** « depuis 5 h », « depuis 2 j », « depuis 20 min » — le nombre et son unité
 *  liés par une espace insécable : jamais « 5 » en fin de ligne et « h » dessous. */
/** « à l'instant » sous la minute, sinon « il y a 5 min », « il y a 2 h »… */
export function ilYa(iso: string, maintenant: number): string {
  return maintenant - new Date(iso).getTime() < 60_000 ? "à l'instant" : `il y a ${depuis(iso, maintenant)}`;
}

export function depuis(iso: string, maintenant: number): string {
  // Le temps ÉCOULÉ, jamais arrondi au-dessus : l'alerte comptait 26 jours, la tuile d'à côté 27 (alpha, console N103).
  const minutes = Math.max(0, Math.floor((maintenant - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return `${minutes}\u00a0min`;
  const heures = Math.floor(minutes / 60);
  if (heures < 48) return `${heures}\u00a0h`;
  return `${Math.floor(heures / 24)}\u00a0j`;
}

export const titreEtape = (cle: CleEtape | null) => (cle ? ETAPES_MISE_EN_PLACE[cle]?.titre ?? cle : null);

export type Vigilance = {
  cle: string;
  niveau: "urgent" | "attention" | "info";
  /** Le genre du signal (« attente », « formule », « preparation »…) : les
   *  simples informations se regroupent par genre (lib/console/accueil.ts). */
  type: string;
  /** null : la plateforme elle-même (les e-mails refusés). */
  boutique: LignePilotage | null;
  texte: string;
  /** Dans un groupe, ce qu'on dit de la boutique à côté de son nom (« 2/10 »). */
  court?: string;
  href: string;
  /** Ce qu'il y a en jeu (millimes) et depuis quand : à gravité égale, le plus gros puis le plus ancien passe devant. */
  argent?: number;
  depuis?: string | null;
};

/** Le genre d'un signal, lu dans sa clé : « <boutique>:<genre>[:…] », « plateforme:<genre> ». */
const typeDe = (cle: string) => cle.split(":")[1] ?? cle;

/** Ce que rend public.console_rappels : les notes de suivi dont le rappel est venu. */
export type Rappel = { id: number; texte: string; rappel: string; boutique: { id: string; slug: string; nom: string }; auteur: string | null };

const JOUR_RAPPEL = dateFr({ day: "numeric", month: "short", timeZone: "UTC" });

const HEURE = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Tunis" });

/** Ce que rend public.console_sante pour une boutique (migration …_console_sante_tableau). */
export type Sante = {
  id: string;
  livrees_30j: number;
  refusees_30j: number;
  derniere_commande: string | null;
  /** La dernière mise « active » (journal de la console) ; absente pour une boutique ouverte dès sa création. */
  ouverte_le?: string | null;
  /** Son code Google est-il posé, et depuis quand elle est ouverte (la première fois). */
  google?: { valide: boolean; depuis: string };
  sav: { n: number; depuis: string | null };
  devis: { n: number; depuis: string | null };
  avis: { n: number; depuis: string | null };
  certificats_erreur: string[];
  epuises: number;
  publies: number;
  /** Les droits prêtés qui finissent dans la semaine (migration …_droit_prete_et_rendu). */
  prets?: { libelle: string; jusqu_au: string }[];
  formule: string | null;
};

/** Ce que rend public.console_quotas : les boutiques clientes ouvertes qui ont
 *  un quota, et le forfait du fournisseur face aux envois du mois et du jour. */
export type Quotas = {
  boutiques: { id: string; canal: "email" | "sms"; envoyes: number; quota: number }[];
  forfaits: Record<"email" | "sms", { fournisseur: string | null; mois: number | null; jour: number | null } | null>;
  mois: Record<"email" | "sms", number>;
  jour: Record<"email" | "sms", number>;
};

/** Ce que la surveillance horaire a relevé (public.console_surveillance) :
 *  le dernier passage et ses défauts, et le dernier passage de l'heure. */
export type SurveillanceLue = {
  dernier: { debut: string; releves: { boutique_id: string | null; genre: string; cible: string; ok: boolean; lent: boolean; detail: string | null }[] } | null;
  derniere_heure: string | null;
};

/** Les conditions de service (public.console_conditions_etat) : la version en
 *  vigueur, et les boutiques clientes ouvertes qui ne l'ont pas acceptée. */
export type ConditionsLues = { en_vigueur: number | null; brouillon: boolean; manquantes: string[] };

/** Les erreurs de l'application (public.console_erreurs_etat) : par boutique
 *  (null : la console, le serveur), celles encore ouvertes vues ces 24 heures. */
/** Le mode maintenance (public.console_maintenance) : toute la plateforme, et les boutiques en pause. */
export type MaintenanceLue = { plateforme: { message: string | null; depuis: string } | null; boutiques: { id: string; depuis: string; message: string | null }[] };
export type ErreursLues = { boutique_id: string | null; erreurs: number; fois: number; derniere_le: string; surface: string }[];
const SURFACE_ERREUR: Record<string, string> = { vitrine: "de la vitrine", backoffice: "du backoffice", console: "de la console", serveur: "du serveur", application: "de l'application" };

/* Les seuils : un refus sur quatre à la livraison coûte déjà plus que la
   marge (aller, retour, colis immobilisé) ; on en parle à partir de cinq
   colis clos sur trente jours, pour ne pas crier sur deux commandes. */
export const SEUILS = {
  refusAttention: 0.25,
  refusUrgent: 0.4,
  refusMinimum: 5,
  joursSansCommande: 14,
  heuresSav: 48,
  heuresDevis: 24,
  joursAvis: 3,
  partEpuises: 0.5,
  /* « Première sur son propre nom en quelques semaines » : dit parmi les informations à trois semaines, à surveiller à six. */
  joursGoogle: 21,
  joursGoogleAttention: 42,
  partQuota: 0.8,
} as const;

/** Ce qui demande un regard, toutes boutiques confondues, le plus pressant d'abord :
 *  des commandes qui attendent (plus de 2 h : à surveiller ; plus d'un jour : urgent ;
 *  jamais celles d'une boutique de démonstration, que personne n'a à confirmer),
 *  une boutique en préparation et sa prochaine étape, un accès support ouvert,
 *  une boutique suspendue ; et, quand SkanFact est branché, une facture échue
 *  depuis plus de SEUIL_RETARD_JOURS jours (lue dans SkanFact, comptée depuis
 *  son échéance : le retard grandit sans relecture) ou une boutique ouverte
 *  sans client SkanFact. Jamais pour une démonstration. S'y ajoutent les
 *  rappels des notes de suivi venus à échéance, les e-mails refusés de la
 *  semaine et le forfait du fournisseur à 80 % (la plateforme elle-même), une
 *  boutique à 80 % de son quota d'envois ou au-delà. */
export function vigilances(
  lignes: LignePilotage[],
  maintenant: number,
  options: { skanfact?: boolean; sante?: Sante[]; rappels?: Rappel[]; envoisRefuses?: number; quotas?: Quotas | null; surveillance?: SurveillanceLue | null; conditions?: ConditionsLues | null; erreurs?: ErreursLues | null; maintenance?: MaintenanceLue | null; departs?: DepartLu[]; contact?: { telephone: string | null; whatsapp: string | null } | null; paiement?: boolean } = {},
): Vigilance[] {
  const out: Omit<Vigilance, "type">[] = [];
  // Les conditions de service : aucune publiée (avant le premier vrai client), ou pas encore acceptées.
  const cg = options.conditions;
  if (cg && cg.en_vigueur === null && lignes.some((b) => !b.demonstration && b.statut === "active")) {
    out.push({
      cle: "plateforme:conditions", niveau: "info", boutique: null, href: "/conditions",
      texte: `conditions de service pas encore publiées${cg.brouillon ? " (un brouillon attend)" : ""} : rien n'est encore accepté par les commerçants`,
    });
  }
  // Un commerçant enfermé dehors ne peut pas ouvrir de ticket : sans numéro à lui montrer, il ne nous joint pas (alpha, N062).
  if (options.contact && !options.contact.telephone && !options.contact.whatsapp && lignes.some((b) => !b.demonstration && b.statut === "active")) {
    out.push({
      cle: "plateforme:contact", niveau: "attention", boutique: null, href: "/courriels/envoi",
      texte: "aucun numéro pour vous joindre : un commerçant qui n'arrive plus à entrer ne sait pas où vous appeler",
    });
  }
  // Des clients reliés à SkanFact reçoivent des factures : sans RIB à leur montrer, ils ne savent pas où payer (alpha, console N073).
  if (options.paiement === false && lignes.some((b) => !b.demonstration && b.facturation)) {
    out.push({
      cle: "plateforme:paiement", niveau: "attention", boutique: null, href: "/revenus/factures#t-paiement",
      texte: "votre RIB n'est pas réglé : vos clients reçoivent leurs factures sans savoir où les payer",
    });
  }
  const sansAccord = new Set(cg?.manquantes ?? []);
  // Les erreurs de l'application : une boutique (démonstrations comprises : elles se montrent), ou la plateforme.
  const erreursPar = new Map((options.erreurs ?? []).map((x) => [x.boutique_id, x]));
  const dire = (x: ErreursLues[number]) =>
    `${x.fois > 1 ? `${x.fois.toLocaleString("fr-FR")} erreurs` : "une erreur"} ${SURFACE_ERREUR[x.surface] ?? ""} ces 24 heures${x.erreurs > 1 && x.fois > x.erreurs ? ` (${x.erreurs} différentes)` : ""}, ${x.fois > 1 ? "la dernière " : ""}${ilYa(x.derniere_le, maintenant)}`;
  const pauses = new Map((options.maintenance?.boutiques ?? []).map((x) => [x.id, x]));
  if (options.maintenance?.plateforme) {
    out.push({
      cle: "plateforme:maintenance", niveau: "urgent", boutique: null, href: "/etat#t-depannage",
      texte: `toute la plateforme est en maintenance depuis ${depuis(options.maintenance.plateforme.depuis, maintenant)} : chaque vitrine montre la page d'attente`,
    });
  }
  const plateforme = erreursPar.get(null);
  if (plateforme) out.push({ cle: "plateforme:erreurs", niveau: "attention", boutique: null, href: "/etat#t-erreurs", texte: dire(plateforme) });
  if (options.surveillance) out.push(...signesDeSurveillance(options.surveillance, lignes, options.sante ?? [], maintenant));
  if (options.envoisRefuses) {
    const n = options.envoisRefuses;
    out.push({
      cle: "plateforme:envois", niveau: "attention", boutique: null, href: "/journal?vue=envois&echecs=1",
      texte: `${n} e-mail${n > 1 ? "s" : ""} refusé${n > 1 ? "s" : ""} sur 7 jours : codes de connexion ou confirmations qui ne sont pas partis`,
    });
  }
  const parId = new Map(lignes.map((b) => [b.id, b]));
  if (options.quotas) out.push(...signesDeQuotas(options.quotas, parId));
  const jour = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date(maintenant));
  for (const r of options.rappels ?? []) {
    const b = parId.get(r.boutique.id);
    if (!b) continue;
    const extrait = r.texte.length > 90 ? `${r.texte.slice(0, 88).trimEnd()}…` : r.texte;
    out.push({
      cle: `${b.id}:rappel:${r.id}`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}#t-notes`,
      texte: `rappel${r.rappel < jour ? ` du ${JOUR_RAPPEL.format(new Date(`${r.rappel}T00:00:00Z`))}` : " du jour"} — « ${extrait} »`,
    });
  }
  for (const d of options.departs ?? []) out.push(...signesDeDepart(d, parId.get(d.id)));
  const santes = new Map((options.sante ?? []).map((x) => [x.id, x]));
  for (const b of lignes) {
    const sa = santes.get(b.id);
    if (sa && !b.demonstration) out.push(...signesDeSante(b, sa, maintenant));
    const fa = b.facturation;
    if (fa?.echeance && !b.demonstration) {
      const jours = joursDepuis(fa.echeance, maintenant);
      if (jours > (fa.seuil_retard ?? SEUIL_RETARD_JOURS)) {
        out.push({
          cle: `${b.id}:facturation`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}/facturation#relancer`,
          argent: Math.round(Number(fa.situation?.soldes?.find((x) => x.devise === "TND")?.echu ?? 0) * 1000), depuis: fa.echeance,
          texte: `facture${fa.numero ? ` ${fa.numero}` : ""} échue depuis ${jours} jours, non réglée dans SkanFact. ${fa.relance ? relanceDite(fa.relance, maintenant) : "Personne ne l'a encore relancée"}${fa.joignable === false ? " ; sa fiche n'a ni propriétaire, ni téléphone, ni e-mail : trouvez-en un d'abord" : ""}`,
        });
      }
    } else if (options.skanfact && !fa && !b.demonstration && b.statut === "active" && !b.ferme_le) {
      out.push({
        cle: `${b.id}:sans-client`, niveau: "info", boutique: b, href: `/boutiques/${b.slug}/facturation`,
        texte: "ouverte sans client SkanFact : ses factures ne se suivent pas ici",
      });
    }
    // Il dit avoir payé : deux jours laissés au virement, puis le relevé est à lire. Sans cela, plus rien ne la réclamerait jamais.
    const dite = b.demonstration ? null : fa?.dite_payee;
    if (dite && joursDepuis(dite.le, maintenant) > 2) {
      out.push({
        cle: `${b.id}:dite-payee`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}/facturation#relancer`, depuis: dite.le, argent: Math.round(Number(dite.reste) * 1000),
        texte: `dit avoir payé la facture ${dite.numero}, ${formateMontant(Math.round(Number(dite.reste) * 1000))} TND, le ${jourEntier(dite.le)} : vérifiez votre relevé, puis saisissez le règlement dans SkanFact`,
        court: `dit avoir payé ${dite.numero}`,
      });
    }
    // La date convenue arrive, ou elle est passée, et rien n'est prêt : la boutique doute, et l'argent ne rentre pas (alpha, console N112).
    const premiere = b.premiere_passee ?? b.premiere_due;
    if (premiere && !b.demonstration) {
      const dans = -joursDepuis(premiere, maintenant);
      const quand = dans === 0 ? "aujourd'hui" : dans === 1 ? "demain" : `dans ${dans} jours`;
      out.push({
        cle: `${b.id}:premiere-facture`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}/facturation`, depuis: premiere,
        texte: b.premiere_passee ? `sa première facture était convenue pour le ${jourEntier(premiere)}, et rien n'est parti : créez son abonnement, ou convenez d'une autre date`
          : `sa première facture est convenue pour ${quand}, le ${jourEntier(premiere)}, et aucun abonnement n'est créé : rien ne partira seul`,
        court: b.premiere_passee ? "première facture passée" : `première facture ${quand}`,
      });
    }
    // Des prix tombés d'un coup : chaque heure, un client commande à ce prix (alpha, console N111 : onze à −92 %, et rien ici).
    if (chuteAnormale(b.chute) && !b.demonstration) {
      out.push({
        cle: `${b.id}:chute`, niveau: "urgent", boutique: b, href: `/boutiques/${b.slug}/diagnostic`, depuis: b.chute.le,
        texte: `${b.chute.n} prix tombés de moitié ou plus sur ${b.chute.total}${b.chute.import ? `, après l'import « ${b.chute.import.fichier} »` : ""}${b.chute.commandes ? ` ; ${b.chute.commandes} commande${b.chute.commandes > 1 ? "s" : ""} déjà passée${b.chute.commandes > 1 ? "s" : ""} à ce prix` : ""} : une erreur, probablement`,
        court: `${b.chute.n} prix tombés`,
      });
    }
    const c = b.commandes;
    // Un prix cassé par erreur, corrigé depuis : la commande, elle, l'a gardé (alpha, console N110).
    if (b.prix_casses && !b.demonstration) {
      out.push({ cle: `${b.id}:prix-casse`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}/diagnostic`, texte: phrasePrixCasses(b.prix_casses), argent: Math.max(b.prix_casses.manque, 0) + (b.prix_casses.trop ?? 0) });
    }
    const dorment = b.demonstration ? null : colisQuiDorment(c, maintenant);
    if (dorment) out.push({ cle: `${b.id}:colis`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}#client`, texte: dorment, argent: c.colis_en_retard_millimes, depuis: c.colis_depuis });
    if (b.ferme_le && !b.demonstration) {
      const jours = -joursDepuis(b.ferme_le, maintenant);
      out.push({
        cle: `${b.id}:fermeture`, niveau: jours <= 7 ? "attention" : "info", boutique: b, href: `/boutiques/${b.slug}/depart`,
        texte: `ferme ${auSoir(b.ferme_le)}, ${echeance(jours)}${c.en_route_millimes ? `, avec ${formateMontant(c.en_route_millimes)} TND encore en route` : ""}`, court: echeance(jours),
      });
    } else if (b.arret_demande && b.statut !== "fermee") {
      out.push({
        cle: `${b.id}:arret-demande`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}/depart`,
        texte: `demande à arrêter son abonnement depuis ${depuis(b.arret_demande.le, maintenant)}`, court: "veut arrêter", depuis: b.arret_demande.le,
      });
    }
    // Deux jours ouvrés que rien n'avance : ce n'est plus une commande à confirmer, c'est une boutique à appeler.
    const arret = b.demonstration ? null : arretDeLEquipe(c, maintenant);
    const aFinir = b.statut === "fermee" ? resteAFinir(c) : null;
    const enJeu = { argent: c.a_confirmer_millimes, depuis: c.attente_depuis ?? c.preparer_depuis };
    if (b.statut === "fermee") {
      // Fermée, elle n'a pas à « traiter ses commandes » : il lui reste celles-là à finir (alpha, console N102).
      if (aFinir && !b.demonstration) {
        out.push({ cle: `${b.id}:reste`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}#client`, texte: `fermée, avec ${aFinir} : son équipe doit les finir`, ...enJeu });
      }
    } else if (arret) {
      out.push({ cle: `${b.id}:arret`, niveau: "urgent", boutique: b, href: `/boutiques/${b.slug}#client`, texte: `${b.statut === "suspendue" ? "suspendue, et " : ""}ne traite plus ses commandes : ${arret}`, ...enJeu });
    } else if (c.a_confirmer > 0 && c.attente_depuis && !b.demonstration) {
      const heures = (maintenant - new Date(c.attente_depuis).getTime()) / 3_600_000;
      if (heures >= 2) {
        out.push({
          cle: `${b.id}:attente`, niveau: heures >= 24 ? "urgent" : "attention", boutique: b, ...enJeu,
          // Vers l'accès support, motif prérempli : la fiche, elle, propose aussi d'appeler le commerçant.
          href: `/boutiques/${b.slug}/support?${new URLSearchParams({ motif: `Aider à confirmer ${c.a_confirmer} commande${c.a_confirmer > 1 ? "s" : ""} en attente` })}#ouvrir`,
          texte: `${c.a_confirmer} commande${c.a_confirmer > 1 ? "s" : ""} à confirmer, la plus ancienne depuis ${depuis(c.attente_depuis, maintenant)}${c.relances ? `, ${relancesDites(c)}` : ""}`,
        });
      }
    }
    if (b.statut === "en_preparation") {
      const etape = titreEtape(b.mise_en_place.prochaine);
      out.push({
        cle: `${b.id}:preparation`, niveau: "info", boutique: b, href: `/boutiques/${b.slug}#t-mise-en-place`,
        texte: `en préparation, ${b.mise_en_place.faites} étape${b.mise_en_place.faites > 1 ? "s" : ""} sur ${b.mise_en_place.total}${etape ? ` · prochaine : ${etape.toLowerCase()}` : ""}`,
        court: `${b.mise_en_place.faites}/${b.mise_en_place.total}${etape ? ` · ${etape.toLowerCase()}` : ""}`,
      });
    }
    if (b.support) {
      out.push({
        cle: `${b.id}:support`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}/support`,
        texte: `accès support ouvert (${b.support.role === "admin" ? "agir" : "regarder"}) jusqu'à ${HEURE.format(new Date(b.support.jusqua))}`,
      });
    }
    if (b.statut === "suspendue") {
      out.push({ cle: `${b.id}:suspendue`, niveau: "info", boutique: b, href: `/boutiques/${b.slug}`, texte: "suspendue : sa vitrine est fermée" });
    }
    const pauseB = pauses.get(b.id);
    // Elle est prête et l'attend : la seule chose à faire pour elle ce jour-là (alpha, console N098).
    if (b.ouverture_demandee && (b.statut === "en_preparation" || (pauseB && attendOuverture(pauseB.message)))) {
      out.push({
        cle: `${b.id}:ouverture`, niveau: "attention", boutique: b, href: `/assistance/${b.ouverture_demandee.numero}`,
        texte: `demande l'ouverture au public depuis ${depuis(b.ouverture_demandee.le, maintenant)}`, court: "à ouvrir", depuis: b.ouverture_demandee.le,
      });
    }
    if (pauseB && attendOuverture(pauseB.message)) {
      // Ouverte pour son équipe seulement : voulu, pas une panne — un rappel, pas une alerte.
      out.push({
        cle: `${b.id}:maintenance`, niveau: "info", boutique: b, href: `/boutiques/${b.slug}`,
        texte: `ouverte pour son équipe seulement depuis ${depuis(pauseB.depuis, maintenant)} : ses visiteurs voient « Ouverture prochaine »`, court: "pour l'équipe",
      });
    } else if (pauseB) {
      out.push({
        cle: `${b.id}:maintenance`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}#t-depannage`,
        texte: `vitrine en maintenance depuis ${depuis(pauseB.depuis, maintenant)} : ses clients voient la page d'attente`, court: "en maintenance",
      });
    }
    const er = erreursPar.get(b.id);
    if (er) {
      out.push({
        cle: `${b.id}:erreurs`, niveau: "attention", boutique: b, href: `/etat?erreurs=${b.slug}#t-erreurs`,
        texte: dire(er), court: `${er.fois.toLocaleString("fr-FR")} erreur${er.fois > 1 ? "s" : ""} en 24 h`,
      });
    }
    if (sansAccord.has(b.id)) {
      out.push({
        cle: `${b.id}:conditions`, niveau: "attention", boutique: b, href: "/conditions",
        texte: `ouverte sans avoir accepté les conditions de service (version ${cg!.en_vigueur}) : son propriétaire les trouve dans son backoffice`,
        court: `version ${cg!.en_vigueur} à accepter`,
      });
    }
  }
  return out.map((v) => ({ ...v, type: typeDe(v.cle) })).sort(parGravite);
}

const RANG = { urgent: 0, attention: 1, info: 2 } as const;
/** Le plus grave, puis le plus d'argent en jeu, puis le plus ancien (alpha, console N125 : « pas encore validée chez Google » passait
 *  entre 156 TND chez le transporteur et 24 clients qui attendent). */
export function parGravite(a: Vigilance, b: Vigilance): number {
  const age = (v: Vigilance) => (v.depuis ? new Date(v.depuis).getTime() : Number.MAX_SAFE_INTEGER);
  // Une panne de la plateforme touche tout le monde : avant n'importe quelle boutique.
  const partout = (v: Vigilance) => (v.niveau === "urgent" && !v.boutique ? 0 : 1);
  return RANG[a.niveau] - RANG[b.niveau] || partout(a) - partout(b) || (b.argent ?? 0) - (a.argent ?? 0) || age(a) - age(b);
}


/** Une boutique partie : la date promise pour effacer ses données approche, ou elle est passée. La console
 *  insiste ; elle n'efface jamais seule. Une démonstration n'a rien promis à personne. */
function signesDeDepart(d: DepartLu, b: LignePilotage | undefined): Omit<Vigilance, "type">[] {
  if (!b) return [];
  const href = `/boutiques/${d.slug}/depart`;
  if (d.efface_le) {
    return d.fichiers_restent
      ? [{ cle: `${d.id}:fichiers`, niveau: "attention", boutique: b, href, texte: "données effacées, mais ses photos sont encore dans le dépôt de fichiers : terminez l'effacement" }]
      : [];
  }
  if (d.demonstration || d.jours > 30) return [];
  const rendu = d.export_le ? "" : " ; ses données n'ont pas encore été rendues";
  return [{
    cle: `${d.id}:depart`, niveau: d.jours < 0 ? "urgent" : d.jours <= 7 ? "attention" : "info", boutique: b, href,
    texte: d.jours < 0
      ? `partie : ses données devaient être effacées le ${jourEntier(d.effacer_avant)} (${echeance(d.jours)})${rendu}`
      : `partie : ses données sont à effacer au plus tard le ${jourEntier(d.effacer_avant)}, ${echeance(d.jours)}${rendu}`,
    court: echeance(d.jours),
  }];
}

/** La santé d'une boutique cliente : refus, silence, demandes qui attendent,
 *  certificat, vitrine vidée par les ruptures, formule à poser. */
function signesDeSante(b: LignePilotage, sa: Sante, maintenant: number): Omit<Vigilance, "type">[] {
  const out: Omit<Vigilance, "type">[] = [];
  // Une boutique fermée, suspendue ou en préparation ne vend pas : ses signaux d'activité n'en sont pas.
  if (b.statut !== "active" || b.pour_equipe) return out;
  const pousse = (cle: string, niveau: Vigilance["niveau"], texte: string, href = `/boutiques/${b.slug}`, court?: string) =>
    out.push({ cle: `${b.id}:${cle}`, niveau, boutique: b, texte, href, court });
  const clos = sa.livrees_30j + sa.refusees_30j;
  if (clos >= SEUILS.refusMinimum) {
    const taux = sa.refusees_30j / clos;
    if (taux >= SEUILS.refusAttention) {
      pousse("refus", taux >= SEUILS.refusUrgent ? "urgent" : "attention",
        `${Math.round(taux * 100)} % de refus à la livraison sur 30 jours (${sa.refusees_30j} sur ${clos} colis)`, `/tableau?boutique=${b.slug}`);
    }
  }
  // Son dernier jour est fixé : ni ses ventes à relancer, ni Google, ni une formule à lui poser.
  if (!b.ferme_le) {
    const derniere = sa.derniere_commande ? new Date(sa.derniere_commande).getTime() : null;
    // Suspendue puis rouverte, elle ne pouvait pas vendre entre-temps : le silence se compte depuis sa réouverture (alpha, console N118).
    const rouverte = derniere !== null && sa.ouverte_le && new Date(sa.ouverte_le).getTime() > derniere ? new Date(sa.ouverte_le).getTime() : null;
    const jours = derniere === null ? null : Math.floor((maintenant - (rouverte ?? derniere)) / 86_400_000);
    // Depuis l'ouverture, pas la création : une boutique préparée trois semaines n'est pas « silencieuse » le jour où elle ouvre.
    const ouverteDepuis = Math.floor((maintenant - new Date(sa.ouverte_le ?? b.creee_le).getTime()) / 86_400_000);
    if (jours !== null && jours >= SEUILS.joursSansCommande) pousse("silence", "attention", rouverte ? `aucune commande depuis sa réouverture, il y a ${jours} jours` : `aucune commande depuis ${jours} jours`);
    else if (jours === null && ouverteDepuis >= SEUILS.joursSansCommande) pousse("silence", "attention", `ouverte depuis ${ouverteDepuis} jours, aucune commande encore`);
    // Personne ne l'a déclarée à Google : la promesse du site public ne se tiendra pas seule (alpha, console N115).
    const enLigne = sa.google && !sa.google.valide && seReference(b) ? Math.floor((maintenant - new Date(sa.google.depuis).getTime()) / 86_400_000) : 0;
    if (enLigne >= SEUILS.joursGoogle) {
      out.push({ cle: `${b.id}:google`, niveau: enLigne >= SEUILS.joursGoogleAttention ? "attention" : "info", boutique: b, href: "/referencement",
        texte: `ouverte depuis ${Math.floor(enLigne / 7)} semaines, pas encore validée chez Google`, court: `${Math.floor(enLigne / 7)} semaines` });
    }
    if (sa.formule === null) pousse("formule", "info", "ouverte sans formule : tout lui est ouvert", `/boutiques/${b.slug}#t-formule`);
  }
  if (sa.prets?.length && !b.ferme_le) {
    const fin = sa.prets[0].jusqu_au;
    const court = sa.prets.filter((p) => p.jusqu_au === fin).map((p) => p.libelle);
    pousse("pret", "attention", `prêt bientôt fini : ${court.join(", ")}, jusqu'au ${jourLisible(fin)}. À lui dire, à prolonger ou à lui vendre`, `/boutiques/${b.slug}/droits#t-droits`);
  }
  const attend = (x: { n: number; depuis: string | null }, heures: number) =>
    x.n > 0 && x.depuis !== null && (maintenant - new Date(x.depuis).getTime()) / 3_600_000 >= heures;
  if (attend(sa.sav, SEUILS.heuresSav)) {
    pousse("sav", "attention", `${sa.sav.n} demande${sa.sav.n > 1 ? "s" : ""} de SAV sans réponse, la plus ancienne depuis ${depuis(sa.sav.depuis!, maintenant)}`);
  }
  if (attend(sa.devis, SEUILS.heuresDevis)) {
    pousse("devis", "attention", `${sa.devis.n} devis à chiffrer, le plus ancien depuis ${depuis(sa.devis.depuis!, maintenant)}`);
  }
  if (attend(sa.avis, SEUILS.joursAvis * 24)) {
    pousse("avis", "info", `${sa.avis.n} avis à relire avant publication, le plus ancien depuis ${depuis(sa.avis.depuis!, maintenant)}`,
      `/boutiques/${b.slug}`, `${sa.avis.n} avis, depuis ${depuis(sa.avis.depuis!, maintenant)}`);
  }
  for (const hote of sa.certificats_erreur) {
    pousse(`certificat:${hote}`, "urgent", `certificat en erreur sur ${hote} : les visiteurs voient un avertissement`, `/boutiques/${b.slug}#t-domaines`);
  }
  if (sa.publies > 0 && sa.epuises > 0 && sa.epuises / sa.publies >= SEUILS.partEpuises) {
    pousse("epuises", "attention", `${sa.epuises} produit${sa.epuises > 1 ? "s" : ""} épuisé${sa.epuises > 1 ? "s" : ""} sur ${sa.publies} en vitrine`);
  }
  return out;
}

/** La surveillance horaire : une vitrine qui ne s'ouvre pas (urgent), lente,
 *  une file d'e-mails ou de factures coincée, un domaine d'envoi éteint ; et
 *  la surveillance elle-même, si le passage de l'heure ne tourne plus. Une
 *  vitrine en erreur de certificat a déjà son signal (signesDeSante). */
function signesDeSurveillance(sv: SurveillanceLue, lignes: LignePilotage[], santes: Sante[], maintenant: number): Omit<Vigilance, "type">[] {
  const out: Omit<Vigilance, "type">[] = [];
  const parId = new Map(lignes.map((b) => [b.id, b]));
  const certificats = new Set(santes.flatMap((x) => x.certificats_erreur));
  const ici = "/etat#t-surveillance";
  for (const r of sv.dernier?.releves ?? []) {
    if (r.ok && !r.lent) continue;
    const b = r.boutique_id ? parId.get(r.boutique_id) : undefined;
    if (!b) continue;
    const detail = r.detail ? ` — ${r.detail.charAt(0).toLowerCase()}${r.detail.slice(1)}` : "";
    if (r.genre === "page") {
      if (r.ok) out.push({ cle: `${b.id}:lente:${r.cible}`, niveau: "attention", boutique: b, href: ici, texte: `vitrine lente sur ${r.cible}${detail}` });
      else if (!certificats.has(r.cible)) {
        // (« Injoignable : le nom ne répond pas… » : le titre le dit déjà)
        const raison = (r.detail ?? "").replace(/^injoignable\s*:\s*/i, "");
        out.push({
          cle: `${b.id}:panne:${r.cible}`, niveau: "urgent", boutique: b, href: ici,
          texte: `la vitrine ne s'ouvre pas sur ${r.cible}${raison ? ` — ${raison.charAt(0).toLowerCase()}${raison.slice(1)}` : ""}`,
        });
      }
    } else if (r.genre === "courriels") {
      out.push({ cle: `${b.id}:courriels-coinces`, niveau: "attention", boutique: b, href: ici, texte: `e-mails de commande qui ne partent pas${detail}` });
    } else if (r.genre === "skanfact") {
      out.push({ cle: `${b.id}:skanfact-coince`, niveau: "attention", boutique: b, href: ici, texte: `factures qui n'arrivent pas dans SkanFact${detail}` });
    } else if (r.genre === "domaine_envoi") {
      out.push({
        cle: `${b.id}:domaine-envoi`, niveau: "attention", boutique: b, href: `/boutiques/${b.slug}/courriels`,
        texte: `domaine d'envoi ${r.cible} éteint${detail} : ses e-mails repartent de l'adresse de la plateforme`,
      });
    }
  }
  if (sv.derniere_heure && maintenant - new Date(sv.derniere_heure).getTime() > 2 * 3_600_000) {
    out.push({
      cle: "plateforme:surveillance", niveau: "attention", boutique: null, href: ici,
      texte: `la surveillance horaire ne tourne plus : dernier passage il y a ${depuis(sv.derniere_heure, maintenant)}`,
    });
  }
  return out;
}

const nombre = (n: number) => n.toLocaleString("fr-FR");
const CANAL = { email: { quota: "quota d'e-mails", unite: "e-mails" }, sms: { quota: "quota de SMS", unite: "SMS" } } as const;

/** Le forfait du fournisseur (toute la plateforme) et le quota de chaque boutique, à 80 % et au-delà. */
function signesDeQuotas(q: Quotas, parId: Map<string, LignePilotage>): Omit<Vigilance, "type">[] {
  const out: Omit<Vigilance, "type">[] = [];
  for (const canal of ["email", "sms"] as const) {
    const f = q.forfaits[canal];
    const qui = f?.fournisseur ? `${f.fournisseur} : ` : "Forfait du fournisseur : ";
    if (f?.mois && q.mois[canal] >= SEUILS.partQuota * f.mois) {
      const plein = q.mois[canal] >= f.mois;
      out.push({
        cle: `plateforme:forfait-${canal}`, niveau: plein ? "urgent" : "attention", boutique: null, href: "/consommation#t-forfait",
        texte: `${qui}${nombre(q.mois[canal])} ${CANAL[canal].unite} sur ${nombre(f.mois)} ce mois${plein ? " — le fournisseur refuse au-delà" : ` (${Math.round((q.mois[canal] / f.mois) * 100)} %)`}`,
      });
    }
    if (f?.jour && q.jour[canal] >= SEUILS.partQuota * f.jour) {
      out.push({
        cle: `plateforme:forfait-${canal}:jour`, niveau: q.jour[canal] >= f.jour ? "urgent" : "attention", boutique: null, href: "/consommation#t-forfait",
        texte: `${qui}${nombre(q.jour[canal])} ${CANAL[canal].unite} sur ${nombre(f.jour)} aujourd'hui`,
      });
    }
  }
  for (const x of q.boutiques) {
    const b = parId.get(x.id);
    if (!b || x.envoyes < SEUILS.partQuota * x.quota || (x.quota === 0 && x.envoyes === 0)) continue;
    const au_dela = x.envoyes > x.quota;
    out.push({
      cle: `${b.id}:quota-${x.canal}`, niveau: au_dela ? "attention" : "info", boutique: b, href: `/consommation#t-b-${b.slug}`,
      texte: au_dela
        ? `au-delà de son ${CANAL[x.canal].quota} : ${nombre(x.envoyes)} sur ${nombre(x.quota)} ce mois`
        : `${Math.round((x.envoyes / Math.max(1, x.quota)) * 100)} % de son ${CANAL[x.canal].quota} (${nombre(x.envoyes)} sur ${nombre(x.quota)})`,
      court: `${nombre(x.envoyes)}/${nombre(x.quota)}`,
    });
  }
  return out;
}

/** Une période comparée à celle d'avant : « +12 % », « −30 % », « nouveau »
 *  quand rien avant. Au-delà du quintuple, le pourcentage ne se lit plus
 *  (« +9000 % » pour une première commande avant quatre-vingt-dix) : on dit
 *  combien de fois plus. */
export function evolution(maintenant: number, avant: number): { texte: string; sens: "haut" | "bas" | "egal" } {
  if (avant === 0) return maintenant === 0 ? { texte: "—", sens: "egal" } : { texte: "nouveau", sens: "haut" };
  const pct = Math.round(((maintenant - avant) / avant) * 100);
  if (pct === 0) return { texte: "stable", sens: "egal" };
  if (avant > 0 && maintenant >= 5 * avant) return { texte: `${nombre(Math.floor(maintenant / avant))} fois plus`, sens: "haut" };
  return { texte: `${pct > 0 ? "+" : "−"}${Math.abs(pct)} %`, sens: pct > 0 ? "haut" : "bas" };
}
