import { nomsEquipe } from "@/lib/gestion/noms";
import { tourLettres } from "@/lib/courriels/lettre";
import { parRequete } from "@/lib/par-requete";
import type { Metadata } from "next";
import { accesEquipe, clientSession, exigeMembre, porte } from "@/lib/console/session";
import { ApplicationBackoffice } from "@/components/console/ApplicationBackoffice";
import { Coquille, type LienCoquille } from "@/components/console/Coquille";
import { CompteurCommandes } from "@/components/console/Veille";
import { LIBELLES_ROLE, PEUT_CONFIRMER } from "@/lib/gestion/libelles";
import { AvisReserve } from "@/components/console/AvisReserve";
import { MODES_SUPPORT, type ModeSupport } from "@/lib/console/support";
import { BandeauSupport } from "@/components/console/AccesSupport";
import { enFond, envoyerFile } from "@/lib/gestion/skanfact";
import { DIRECTION } from "@/lib/gestion/tableau";
import { COMPTES, ecranFerme } from "@/lib/gestion/roles";
import { PEUT_MODIFIER, PEUT_STOCKER } from "@/lib/gestion/catalogue";
import { PEUT_ECRIRE } from "@/lib/gestion/pages";
import { PEUT_DECIDER_PRO } from "@/lib/gestion/pro";
import { PEUT_CHIFFRER } from "@/lib/gestion/devis";
import { PEUT_MODERER } from "@/lib/gestion/avis";
import { PEUT_PREVENIR } from "@/lib/gestion/reassort";
import { PEUT_RELANCER } from "@/lib/gestion/paniers";
import { PEUT_TRAITER_SAV } from "@/lib/gestion/sav";
import type { ElementPalette } from "@/lib/gestion/palette";
import { OuvrirPalette, Palette } from "@/components/console/Palette";
import { Brouillons } from "@/components/console/Brouillons";
import { Suspense } from "react";
import { BandeauAnnonces } from "@/components/console/BandeauAnnonces";
import { BandeauPreparation } from "@/components/console/BandeauPreparation";
import { BandeauDemonstration } from "@/components/console/BandeauDemonstration";
import { mesVitrines } from "@/lib/gestion/vitrines";
import { BandeauSuspension, type EtatArret } from "@/components/console/BandeauSuspension";
import { BandeauConditions } from "@/components/console/BandeauConditions";
import { BandeauMaintenance } from "@/components/console/BandeauMaintenance";
import { attendOuverture } from "@/lib/maintenance";
import { GardeModifications } from "@/components/console/GardeModifications";
import type { AnnonceBoutique } from "@/lib/console/annonces";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { tourCourrielsEquipe } from "@/lib/courriels/equipe";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";

/* ============================================================================
   LE BACKOFFICE D'UNE BOUTIQUE — pour son équipe (PRD §6.2), sur téléphone
   autant que sur ordinateur : le père de Skander confirme ses commandes
   entre deux clients, au comptoir.

   Ce layout vérifie le membre pour poser la coquille ; chaque page et chaque
   gestionnaire le revérifient (une navigation côté client peut ne rendre
   que la page), et la base, elle, revérifie le rôle à chaque geste.
   Pendant un accès support (C7), un bandeau le rappelle en tête de page.
   ========================================================================== */
/** L'onglet du navigateur porte le nom de la boutique (« Commandes · Maison Selma ») :
 *  c'est son backoffice, pas la console de SkanEcom. */
/** L'état des modules pour la navigation, lu une fois par requête. */
const coquilleDe = parRequete("gestion.coquille", async (boutiqueId: string, suspendue: boolean) => {
  const sb = await clientSession();
  const { data } = await sb.rpc("gestion_coquille", { p_boutique_id: boutiqueId, p_suspendue: suspendue });
  return (data ?? null) as Record<string, unknown> | null;
});

/** Ce qui attendait une panne repart, en fond — une fois par requête. */
const relancerFiles = parRequete("gestion.files", async (boutiqueId: string, skanfact: boolean, lettre: boolean, demandes: boolean) => {
  if (skanfact) enFond(envoyerFile(boutiqueId));
  // Une lettre en cours d'envoi : un lot de plus part.
  if (lettre) enFond(tourLettres(boutiqueId));
  // Les demandes de compte pro et de devis, à l'équipe : seulement où ces modules existent.
  if (demandes) enFond(tourCourrielsEquipe(boutiqueId));
  enFond(envoyerCourrielsCommandes(boutiqueId));
  enFond(envoyerMessagesCommandes(boutiqueId));
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const a = await accesEquipe();
  const nom = a.etat === "ok" ? a.boutiques.find((b) => b.slug === slug)?.nom : undefined;
  return nom ? { title: { template: `%s · ${nom}`, default: nom } } : {};
}

export default async function BackofficeBoutique({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { user, boutique, boutiques } = await exigeMembre(slug);
  // L'état des modules de la boutique, pour la navigation — en même temps,
  // pas l'un après l'autre : chaque page du backoffice les attend.
  // En une lecture (public.gestion_coquille), partagée par l'essai du layout
  // et son rendu : un Worker gratuit ne permet que 50 appels par requête.
  const c = await coquilleDe(boutique.boutique_id, boutique.statut === "suspendue" || boutique.statut === "fermee");
  const [sav, pro, dv, av, pm, ra, pn, vi, lt, sf, an, su, dc, cg, mt, tk, ac] = (["gestion_sav_etat", "gestion_pro_etat", "gestion_devis_etat",
    "gestion_avis_etat", "gestion_promotions_etat", "gestion_alertes_etat", "gestion_paniers_etat", "gestion_visites_etat",
    "gestion_lettre_etat", "gestion_skanfact_etat", "gestion_annonces", "gestion_suspension", "gestion_demandes_etat",
    "gestion_conditions_etat", "maintenance_etat", "gestion_tickets_etat", "gestion_acces_etat"] as const).map((k) => c?.[k] ?? null);
  // Clients et Devis : fermés au rôle Préparation si la boutique l'a réglé ainsi (la base refuse aussi).
  const fichierClients = (ac as { fichier_clients?: boolean } | null)?.fichier_clients !== false;
  // L'assistance SkanEcom (les tickets) : une réponse pas encore lue se signale au menu.
  const etatTickets = tk as { a_lire: number; en_cours: number } | null;
  // Les conditions de service de SkanEcom en vigueur, pas encore acceptées : le bandeau le dit.
  // (pendant un accès support, rien : SkanEcom n'accepte jamais à la place du commerçant)
  const conditions = (cg ?? null) as { version: number | null; a_accepter: boolean; peut_accepter?: boolean; proprietaire?: string | null } | null;
  const conditionsAAccepter = Boolean(conditions?.a_accepter && conditions.version && !boutique.support_jusqu_a);
  // La vitrine en maintenance (toute la plateforme, ou cette boutique) : le dire à l'équipe.
  const etatPause = (mt ?? null) as { plateforme: { message: string | null; depuis: string } | null; boutiques: Record<string, { message: string | null; depuis: string }> } | null;
  const pause = etatPause?.boutiques?.[slug] ? { plateforme: false, ...etatPause.boutiques[slug] } : etatPause?.plateforme ? { plateforme: true, ...etatPause.plateforme } : null;
  // Pas encore ouverte au public (en préparation, ou ouverte à l'équipe seulement) : une ligne le dit, à ceux que
  // l'ouverture concerne. Un préparateur ou un confirmateur n'y peut rien : rien pour lui.
  const pasOuverte = boutique.statut === "en_preparation" || (boutique.statut === "active" && pause !== null && !pause.plateforme && attendOuverture(pause.message));
  const enPreparation = pasOuverte && PEUT_ECRIRE.includes(boutique.role) && !boutique.support_jusqu_a;
  const suspension = (su ?? null) as EtatArret | null;
  const annonces = (Array.isArray(an) ? an : []) as AnnonceBoutique[];
  // La facturation SkanFact, si la boutique a le module (ou y reste connectée) : ce que SkanFact a
  // refusé, une connexion coupée ou bientôt expirée. Ce qui attendait une panne repart, en fond.
  const etatSkanFact = sf as { actif: boolean; connecte: boolean; coupee: boolean; expire_bientot: boolean; a_regler: boolean;
                               dus: number; refuses: number } | null;
  // Les e-mails de commande restés dans leur file (une panne passée) repartent, en fond.
  // (une fois par requête : l'essai du layout ne les relance pas une seconde fois)
  await relancerFiles(boutique.boutique_id, Boolean(etatSkanFact?.dus), Boolean((lt as { envoi_en_cours?: boolean } | null)?.envoi_en_cours),
    Boolean((pro as { actif?: boolean } | null)?.actif || (dv as { actif?: boolean } | null)?.actif));
  const alerteSkanFact = etatSkanFact?.coupee ? "connexion coupée" : etatSkanFact?.a_regler ? "taux de TVA à choisir"
    : etatSkanFact?.expire_bientot ? "connexion à renouveler" : null;
  const lienSkanFact = COMPTES.includes(boutique.role) && (etatSkanFact?.actif || etatSkanFact?.connecte)
    ? [{
        href: `/gestion/${slug}/skanfact`, libelle: "SkanFact", icone: "billet" as const,
        extra: etatSkanFact.refuses
          ? <span className="app-nav-compte" aria-label={`${etatSkanFact.refuses} envoi${etatSkanFact.refuses > 1 ? "s" : ""} refusé${etatSkanFact.refuses > 1 ? "s" : ""} par SkanFact`}>{etatSkanFact.refuses}</span>
          : alerteSkanFact
            ? <span className="app-nav-compte" aria-label={alerteSkanFact}>!</span>
            : undefined,
      }]
    : [];
  // Le service après-vente, si la boutique a le module : ses demandes à rappeler.
  const etatSav = sav as { actif: boolean; nouvelles: number } | null;
  // Les comptes professionnels, si la boutique a le module : les demandes en attente.
  const etatPro = pro as { actif: boolean; demandes: number } | null;
  // Un badge appelle un geste : seulement pour le rôle qui peut le faire (la préparation ne valide pas un compte pro).
  const badgePro = etatPro?.actif && etatPro.demandes && PEUT_DECIDER_PRO.includes(boutique.role)
    ? <span className="app-nav-compte" aria-label={`${etatPro.demandes} demande${etatPro.demandes > 1 ? "s" : ""} de compte pro`}>{etatPro.demandes}</span>
    : undefined;
  // Les devis, si la boutique a le module : ceux à chiffrer.
  const etatDevis = dv as { actif: boolean; a_chiffrer: number } | null;
  const badgeDevis = etatDevis?.a_chiffrer && PEUT_CHIFFRER.includes(boutique.role)
    ? <span className="app-nav-compte" aria-label={`${etatDevis.a_chiffrer} à chiffrer`}>{etatDevis.a_chiffrer}</span>
    : undefined;
  const lienDevis = fichierClients && (etatDevis?.actif || etatDevis?.a_chiffrer)
    ? [{ href: `/gestion/${slug}/devis`, libelle: "Devis", icone: "fichier" as const, extra: badgeDevis }]
    : [];
  // Les avis clients, si la boutique a le module : ceux à relire.
  const etatAvis = av as { actif: boolean; a_moderer: number } | null;
  const badgeAvis = etatAvis?.a_moderer && PEUT_MODERER.includes(boutique.role)
    ? <span className="app-nav-compte" aria-label={`${etatAvis.a_moderer} avis à relire`}>{etatAvis.a_moderer}</span>
    : undefined;
  const lienAvis = etatAvis?.actif || etatAvis?.a_moderer
    ? [{ href: `/gestion/${slug}/avis`, libelle: "Avis", icone: "etoile" as const, extra: badgeAvis }]
    : [];
  // Les promotions (codes, prix barrés, lots), si la boutique a le module ou en a
  // eu : la direction. Une opération en cours se signale.
  const etatPromo = pm as { actif: boolean; codes: number; soldes: number; soldes_en_cours: number; lots: number } | null;
  const lienPromo = DIRECTION.includes(boutique.role) && (etatPromo?.actif || etatPromo?.codes || etatPromo?.soldes || etatPromo?.lots)
    ? [{
        href: `/gestion/${slug}/promotions`, libelle: "Promotions", icone: "etiquette" as const,
        extra: etatPromo?.soldes_en_cours
          ? <span className="app-nav-compte app-nav-compte-doux" aria-label={`${etatPromo.soldes_en_cours} opération${etatPromo.soldes_en_cours > 1 ? "s" : ""} de prix barrés en cours`}>{etatPromo.soldes_en_cours}</span>
          : undefined,
      }]
    : [];
  // Le réassort, si la boutique prévient du retour des pièces (ou a des
  // demandes en cours) : ceux dont la pièce est revenue, à prévenir.
  const etatReassort = ra as { actif: boolean; a_prevenir: number; ouvertes: number } | null;
  const lienReassort = etatReassort?.actif || etatReassort?.ouvertes
    ? [{
        href: `/gestion/${slug}/reassort`, libelle: "Réassort", icone: "cloche" as const,
        extra: etatReassort.a_prevenir && PEUT_PREVENIR.includes(boutique.role)
          ? <span className="app-nav-compte" aria-label={`${etatReassort.a_prevenir} personne${etatReassort.a_prevenir > 1 ? "s" : ""} à prévenir`}>{etatReassort.a_prevenir}</span>
          : undefined,
      }]
    : [];
  // Les paniers abandonnés, si la boutique les relance : ceux à relancer.
  const etatPaniers = pn as { actif: boolean; a_relancer: number } | null;
  const lienPaniers = etatPaniers?.actif
    ? [{
        href: `/gestion/${slug}/paniers`, libelle: "Paniers", icone: "panier" as const,
        extra: etatPaniers.a_relancer && PEUT_RELANCER.includes(boutique.role)
          ? <span className="app-nav-compte" aria-label={`${etatPaniers.a_relancer} panier${etatPaniers.a_relancer > 1 ? "s" : ""} à relancer`}>{etatPaniers.a_relancer}</span>
          : undefined,
      }]
    : [];
  const badgeSav = etatSav?.nouvelles && PEUT_TRAITER_SAV.includes(boutique.role)
    ? <span className="app-nav-compte" aria-label={`${etatSav.nouvelles} à rappeler`}>{etatSav.nouvelles}</span>
    : undefined;
  // Les demandes du formulaire de contact de la vitrine, s'il est ouvert (ou
  // en a reçu) : celles à rappeler. Sur un site vitrine, c'est le premier
  // travail de l'équipe — l'entrée passe devant les commandes, et prend leur
  // place dans la barre du téléphone.
  const etatDemandes = dc as { actif: boolean; site_vitrine: boolean; nouvelles: number; total: number } | null;
  const lienDemandes = etatDemandes?.actif || etatDemandes?.total
    ? [{
        href: `/gestion/${slug}/demandes`, libelle: "Demandes", icone: "message" as const,
        extra: etatDemandes.nouvelles
          ? <span className="app-nav-compte" aria-label={`${etatDemandes.nouvelles} nouvelle${etatDemandes.nouvelles > 1 ? "s" : ""} demande${etatDemandes.nouvelles > 1 ? "s" : ""}`}>{etatDemandes.nouvelles}</span>
          : undefined,
      }]
    : [];
  const vitrineSeule = Boolean(etatDemandes?.site_vitrine && lienDemandes.length);
  // Un site vitrine qui n'a jamais pris de commande : rien de ce qui compte des ventes (Commandes,
  // Tableau de bord, Encaissements) n'a à paraître au menu. Une première commande saisie les ramène.
  let sansVente = false;
  if (vitrineSeule) {
    const { count } = await (await clientSession()).from("commandes").select("id", { count: "exact", head: true }).eq("boutique_id", boutique.boutique_id);
    sansVente = (count ?? 0) === 0;
  }
  const lienCommandes = {
    href: `/gestion/${slug}`, libelle: "Commandes", icone: "commandes" as const, exact: true, aussi: [`/gestion/${slug}/commandes/`],
    extra: <CompteurCommandes slug={slug} muet={!PEUT_CONFIRMER.includes(boutique.role)} />,
  };

  // Le menu, les onglets du téléphone et la palette ne montrent que ce que le rôle ouvre (lib/gestion/roles.ts).
  const ouvre = (l: { href?: string }) => ecranFerme(boutique, l.href ?? "") === null;
  const lienEncaissements = { href: `/gestion/${slug}/encaissements`, libelle: "Encaissements", icone: "billet" as const };
  const lienTableau = { href: `/gestion/${slug}/tableau`, libelle: "Tableau de bord", icone: "graphique" as const };

  const liens: LienCoquille[] = ([
    { href: `/gestion/${slug}/aujourdhui`, libelle: "Aujourd'hui", icone: "horloge" },
    ...(vitrineSeule ? lienDemandes : []),
    ...(sansVente ? [] : [lienCommandes]),
    ...(COMPTES.includes(boutique.role)
      ? [
          ...(sansVente ? [] : [lienTableau]),
          // Les visites de la vitrine, si la boutique les mesure (ou les a mesurées).
          ...((vi as { actif: boolean; compte: boolean } | null)?.actif || (vi as { compte: boolean } | null)?.compte
            ? [{ href: `/gestion/${slug}/visites`, libelle: "Visites", icone: "oeil" as const }]
            : []),
          // La lettre, si la boutique en a une (ou en a eu des inscrits).
          ...((lt as { actif: boolean; inscrits: number } | null)?.actif || (lt as { inscrits: number } | null)?.inscrits
            ? [{ href: `/gestion/${slug}/lettre`, libelle: "Lettre", icone: "courriel" as const }]
            : []),
          ...(sansVente ? [] : [lienEncaissements]),
          ...lienSkanFact,
        ]
      : []),
    ...lienDevis,
    ...(vitrineSeule ? [] : lienDemandes),
    { href: `/gestion/${slug}/produits`, libelle: "Catalogue", icone: "colis" },
    ...(vitrineSeule ? [] : [{ href: `/gestion/${slug}/stock`, libelle: "Stock", icone: "jauge" as const }]),
    ...lienReassort,
    ...(fichierClients ? [{ href: `/gestion/${slug}/clients`, libelle: "Clients", icone: "personne" as const, extra: badgePro }] : []),
    ...lienPaniers,
    ...lienAvis,
    ...lienPromo,
    ...(etatSav?.actif
      ? [{ href: `/gestion/${slug}/sav`, libelle: "SAV", icone: "outil" as const, extra: badgeSav }]
      : []),
    // L'éditeur de la vitrine (le style, l'accueil, l'en-tête et le pied, les pages de la boutique) : la direction.
    ...(DIRECTION.includes(boutique.role)
      ? [{ href: `/gestion/${slug}/apparence`, libelle: "Éditeur de la vitrine", icone: "marque" as const }]
      : []),
  ] satisfies LienCoquille[]).filter(ouvre);
  // En bas du menu, toujours à l'écran : sur un écran d'ordinateur courant (1366 × 768), le menu s'arrêtait à
  // « Promotions », et ces trois-là se cachaient dessous sans que rien ne le dise (alpha, 23/12).
  const liensBas: LienCoquille[] = ([
    ...(boutique.role === "proprietaire" || boutique.role === "admin"
      ? [{ href: `/gestion/${slug}/equipe`, libelle: "Équipe", icone: "equipe" as const }]
      : []),
    // L'abonnement s'ouvre depuis les réglages (sa tuile) : « Réglages » reste allumé.
    { href: `/gestion/${slug}/reglages`, libelle: "Réglages", icone: "reglages", aussi: [`/gestion/${slug}/abonnement`] },
    // L'assistance SkanEcom : toute l'équipe peut y écrire.
    {
      href: `/gestion/${slug}/assistance`, libelle: "Assistance", icone: "support",
      extra: etatTickets?.a_lire
        ? <span className="app-nav-compte" aria-label={`${etatTickets.a_lire} réponse${etatTickets.a_lire > 1 ? "s" : ""} de SkanEcom à lire`}>{etatTickets.a_lire}</span>
        : undefined,
    },
  ] satisfies LienCoquille[]).filter(ouvre);
  // La palette (⌘K) : les pages, puis ce que la recherche trouve.
  const pages: ElementPalette[] = ([
    ...[...liens, ...liensBas].map((l) => ({ groupe: "Aller à", icone: l.icone, href: l.href, titre: l.libelle })),
    ...(PEUT_STOCKER.includes(boutique.role)
      ? [
          { groupe: "Aller à", icone: "colis" as const, href: `/gestion/${slug}/produits/reception`, titre: "Réception d'un arrivage" },
          { groupe: "Aller à", icone: "calendrier" as const, href: `/gestion/${slug}/produits/arrivages`, titre: "Arrivages annoncés" },
        ]
      : []),
    ...(PEUT_MODIFIER.includes(boutique.role)
      ? [{ groupe: "Aller à", icone: "colis" as const, href: `/gestion/${slug}/produits/nouveau`, titre: "Nouveau produit" }]
      : []),
    { groupe: "Aller à", icone: "boutique" as const, href: `/gestion/${slug}/produits/rayons`, titre: "Rayons et sous-rayons" },
    ...(boutique.support_jusqu_a ? [] : [{ groupe: "Aller à", icone: "support" as const, href: `/gestion/${slug}/assistance/nouveau`, titre: "Nouveau ticket (écrire à SkanEcom)" }]),
    ...(DIRECTION.includes(boutique.role)
      ? [{ groupe: "Aller à", icone: "cle" as const, href: `/gestion/${slug}/abonnement`, titre: "Abonnement SkanEcom" }]
      : []),
    ...(etatPro?.actif
      ? [{ groupe: "Aller à", icone: "etoile" as const, href: `/gestion/${slug}/clients/pros`, titre: "Comptes professionnels" }]
      : []),
    ...(PEUT_ECRIRE.includes(boutique.role)
      ? [
          { groupe: "Aller à", icone: "note" as const, href: `/gestion/${slug}/apparence?panneau=pages`, titre: "Les pages de la boutique" },
          { groupe: "Aller à", icone: "note" as const, href: `/gestion/${slug}/apparence?panneau=pages&page=nouvelle`, titre: "Nouvelle page de la boutique" },
        ]
      : []),
  ] satisfies ElementPalette[]).filter(ouvre);

  // L'application du backoffice (écran d'accueil du téléphone) : depuis son adresse, pas depuis la console.
  const application = (await porte()) !== "console";
  return (
    <>
    {application ? <ApplicationBackoffice slug={slug} /> : null}
    <Coquille
      accueil={vitrineSeule ? `/gestion/${slug}/demandes` : `/gestion/${slug}`}
      titre={boutique.nom}
      sousTitre="Backoffice"
      logo={boutique.nom.trim().charAt(0).toUpperCase()}
      changer={boutiques.length > 1 ? { href: "/gestion", libelle: "Changer de boutique" } : undefined}
      groupes={[{ titre: "Boutique", liens }]}
      groupesBas={[{ liens: liensBas }]}
      // La barre du téléphone, construite selon les modules et le rôle (revue de
      // Luna n° 2) : Stock y est dès que la boutique vend ; SAV et Clients quand la boutique et
      // le rôle les ouvrent ; Réglages prend la cinquième place s'il en reste une
      // (sinon il est dans le menu, comme tout le reste).
      onglets={[
        ...(vitrineSeule ? lienDemandes : [boutique.role === "vendeur" ? { ...lienCommandes, sauf: `/gestion/${slug}/commandes/nouvelle` } : lienCommandes]),
        ...(boutique.role === "comptable" ? [lienEncaissements, lienTableau] : []),
        ...(boutique.role === "vendeur" ? [{ href: `/gestion/${slug}/commandes/nouvelle`, libelle: "Vendre", icone: "plus" as const }] : []),
        { href: `/gestion/${slug}/produits`, libelle: "Catalogue", icone: "colis" as const },
        ...(vitrineSeule ? [] : [{ href: `/gestion/${slug}/stock`, libelle: "Stock", icone: "jauge" as const, aussi: [`/gestion/${slug}/reassort`] }]),
        ...(etatSav?.actif ? [{ href: `/gestion/${slug}/sav`, libelle: "SAV", icone: "outil" as const, extra: badgeSav }] : []),
        ...(fichierClients ? [{ href: `/gestion/${slug}/clients`, libelle: "Clients", icone: "personne" as const, extra: badgePro }] : []),
        { href: `/gestion/${slug}/reglages`, libelle: "Réglages", icone: "reglages" as const, aussi: [`/gestion/${slug}/abonnement`] },
      ].filter(ouvre).slice(0, 5)}
      email={user.email ?? ""}
      nom={(c?.mon_profil as { nom?: string | null } | null)?.nom ?? null}
      compte={boutique.support_jusqu_a ? undefined : `/gestion/${slug}/compte`}
      role={boutique.support_jusqu_a
        ? `Support · ${MODES_SUPPORT[boutique.role as ModeSupport]?.court ?? boutique.role}`
        : [LIBELLES_ROLE[boutique.role] ?? boutique.role, boutique.lieu].filter(Boolean).join(" · ")}
      signalMenu={etatTickets?.a_lire ? "une réponse de SkanEcom à lire dans Assistance" : null}
      recherche={<OuvrirPalette />}
      rechercheCompacte={<OuvrirPalette compact />}
      palette={<><Palette source={`/gestion/${slug}/palette`} pages={pages} scanner /><Suspense fallback={null}><Brouillons /></Suspense></>}
      bandeau={boutique.support_jusqu_a || annonces.length || suspension || enPreparation || conditionsAAccepter || pause || boutique.demonstration ? (
        <>
          {pause ? <BandeauMaintenance plateforme={pause.plateforme} message={pause.message} depuis={pause.depuis} /> : null}
          {suspension ? <BandeauSuspension s={suspension} slug={slug} /> : null}
          {conditionsAAccepter ? (
            <BandeauConditions slug={slug} version={conditions!.version!} peutAccepter={Boolean(conditions!.peut_accepter)} proprietaire={conditions!.proprietaire ? (await nomsEquipe(boutique.boutique_id))(conditions!.proprietaire) : null} />
          ) : null}
          {boutique.demonstration && !pasOuverte ? <BandeauDemonstration vitrine={(await mesVitrines()).get(boutique.boutique_id)} fermer={boutique.support_jusqu_a ? slug : null} /> : null}
          {enPreparation ? (
            <BandeauPreparation nom={boutique.nom} visible={boutique.statut === "active"} premiersPas={`/gestion/${slug}/aujourdhui`} />
          ) : null}
          {/* Une démonstration montrée à un prospect : son bandeau suffit, avec de quoi refermer (alpha, console N086). */}
          {boutique.support_jusqu_a && !(boutique.demonstration && !pasOuverte) ? (
            <BandeauSupport slug={slug} mode={boutique.role as ModeSupport} jusqua={boutique.support_jusqu_a} motif={boutique.support_motif} />
          ) : null}
          <BandeauAnnonces slug={slug} annonces={annonces} />
        </>
      ) : undefined}
    >
      <GardeModifications />
      <Suspense fallback={null}><AvisReserve role={LIBELLES_ROLE[boutique.role] ?? ""} /></Suspense>
      {children}
    </Coquille>
    </>
  );
}
