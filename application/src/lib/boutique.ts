import { cache } from "react";
import { supabase } from "./supabase";
import { etiqueterBoutique } from "./cache-boutique";
import { definitionDe, estFini, sectionsDuJour, texte, themeDeLaBoutique, type Theme } from "./theme";
import { horairesDuJour } from "./horaires";
import { jourTunis, lisFermetures, type JoursFermes } from "./jours";
import { delaisConnus, lisDelai, phraseDelai, type Delai, type DelaisConnus, type ZoneLivree } from "./delais";
import { formatePrix } from "./prix";
import { enPhrase, typographie } from "./typographie";
import { reseauxDe, type Reseau } from "./reseaux";
import { t } from "./i18n";
import { SEGMENT_FERMEE, type Fermee } from "./boutique-fermee";
import type { Categorie } from "./catalogue";
import type { Magasin } from "./commande";
import type { Pixels } from "./pixels";

/* ============================================================================
   LE CADRE DE LA BOUTIQUE — ce que TOUTE page doit savoir, en UN appel
   (public.boutique_publique) : identité, réglages publics, modules actifs,
   thème, rayons actifs, zones de livraison.

   Tout ce que le site raconte du service (frais, délai, paiement, rappel
   téléphonique) sort d'ici, donc de la BASE — jamais d'une phrase écrite dans
   un composant. Le commerçant change un réglage, son site change.

   `cache()` : une seule lecture par requête, même si dix composants
   demandent le cadre.
   ========================================================================== */

export type Zone = ZoneLivree & { frais_millimes: number };

export type TranchePoids = { jusqu_a_grammes: number | null; supplement_millimes: number };

/** Une page de la boutique (À propos, questions fréquentes…), publiée. */
export type PageDeBoutique = { slug: string; titre_fr: string; titre_ar: string | null; genre: "texte" | "questions"; dans_pied: boolean };

export type Cadre = {
  boutique: {
    id: string;
    slug: string;
    nom: string;
    langue_defaut: "fr" | "ar";
    langues_actives: ("fr" | "ar")[];
    devise: string;
    hote_principal: string | null;
    nb_produits: number;
  };
  reglages: Record<string, unknown>;
  modules: string[];
  theme: Theme;
  categories: Categorie[];
  /** Les rayons de premier niveau garnis (tous si le catalogue est vide), pour la navigation. */
  racines: Categorie[];
  zones: Zone[];
  /** Le supplément selon le poids du colis, par tranche (jusqu'à N grammes ;
   *  null = au-delà) — `null` si la boutique ne l'applique pas. */
  tranchesPoids: TranchePoids[] | null;
  /** Le montant nu, pour les phrases qui l'écrivent elles-mêmes. `null` en
   *  mode « par zone » : il n'y a alors pas UN frais à annoncer. */
  fraisMillimes: number | null;
  /** Livraison offerte à partir de ce montant d'achat ; `null` = jamais. */
  seuilGratuiteMillimes: number | null;
  livraison: {
    frais: string | null;
    /** Le délai en une ligne : pour toute la Tunisie, ou pour la seule zone connue ; sinon rien (lib/delais.ts). */
    delai: string | null;
    /** Le titre au-dessus des frais : le délai, ou « Livraison partout en Tunisie » quand il dépend trop de la région. */
    titre: string | null;
    /** Le délai qui vaut pour tout le pays : la date annoncée sur la fiche, les données lues par Google. */
    delaiJours: Delai | null;
    /** Tout ce qu'on sait, zone par zone. */
    delais: DelaisConnus;
    /** Réglage `livraison.delai_ailleurs` : hors de toute zone, ou dans une zone sans délai. */
    delaiAilleurs: Delai | null;
    /** Les jours où l'on ne livre pas : fériés fixes (réglage `livraison.jours_feries`), fêtes et fermetures (`livraison.jours_fermes`). */
    fermes: JoursFermes;
    cod: boolean;
    rappel: boolean;
    /** Réglage `livraison.ouvrir_colis` : ouvrir le colis devant le livreur avant de payer ; `null` : la boutique n'a rien dit,
     *  ou ne se fait pas payer à la livraison (lib/colis.ts). */
    ouvrirColis: "oui" | "non" | null;
  };
  /** Un gouvernorat au moins n'est dans aucune zone : il paie le tarif fixe. */
  horsZone: boolean;
  /** Les échanges et retours que la boutique accepte (réglage `legal.echanges` ; pas encore écrit : le texte de
   *  son apparence). `null` : rien n'est promis, nulle part. */
  echanges: string | null;
  konnectActif: boolean;
  /** Réglage `commande.facture_societe` : l'acheteur peut demander une facture au nom de sa société. */
  factureSociete: boolean;
  /** Réglage `commande.cadeau` : la case « C'est un cadeau » à la commande, et le mot à joindre (…_cadeau). */
  cadeau: boolean;
  /** Réglage `catalogue.recherche_phrase` : la recherche comprend rayon, déclinaisons et prix dans une phrase. */
  recherchePhrase: boolean;
  prixBarres: boolean;
  whatsapp: string | null;
  /** Le téléphone et l'e-mail de la boutique (réglages contact.telephone, legal.email). */
  telephone: string | null;
  email: string | null;
  /** Réglage `vitrine.site_vitrine` (migration 73) : un site vitrine, sans
   *  panier ni commande en ligne ; la fiche propose d'écrire ou d'appeler. */
  siteVitrine: boolean;
  /** Réglage `vitrine.prix_masques`, en site vitrine seulement : ni prix ni
   *  stock sur les cartes et les fiches (« sur demande »). */
  prixMasques: boolean;
  /** Réglage `vitrine.formulaire_contact` : le formulaire de la page Contact
   *  et de la section « Contact », et ses objets (`vitrine.contact_sujets`) ;
   *  `null` sans formulaire. */
  formulaire: { sujets: string[] } | null;
  /** Le magasin où retirer ses commandes, si la boutique le propose (module
   *  retrait_magasin, adresse et ville renseignées) ; `null` sinon. */
  retrait: Magasin | null;
  /** Ses lieux de stock ouverts au retrait (…_magasins_retrait), dans l'ordre de la boutique : quand il y en a,
   *  `retrait` est le premier d'entre eux et les réglages retrait.* ne servent plus. Vide sinon. */
  magasins: Magasin[];
  /** « Revendeur officiel DeWalt » : ce que la boutique affiche d'elle ; `null` sinon. */
  revendeurOfficiel: string | null;
  /** Le service après-vente (module sav) : la garantie annoncée, en mois
   *  (0 : aucune durée) ; `null` sans le module. */
  sav: { garantieMois: number } | null;
  /** Les comptes professionnels (module comptes_pro) : demande depuis le
   *  compte, prix pro lus par le navigateur du pro connecté. */
  comptesPro: boolean;
  /** La demande de devis (module devis) : depuis le panier, suivie dans le compte. */
  devis: boolean;
  /** Réglage `commande.achat_express` : « Commander maintenant » sur la fiche,
   *  droit au tunnel avec cet article seul, sans toucher au panier. */
  achatExpress: boolean;
  /** Réglage `commande.annulation_client` : le client annule lui-même une commande pas encore confirmée. */
  annulationClient: boolean;
  /** Réglage `commande.correction_client` : le client corrige le nom et l'adresse d'une commande pas encore confirmée. */
  correctionClient: boolean;
  /** Réglage `commande.echange_client_jours` : combien de jours l'échange se demande en ligne ; 0, il se demande de vive voix. */
  echangeClientJours: number;
  /** Réglage `compte.mot_de_passe` : le client peut aussi se connecter avec un mot de passe. */
  motDePasse: boolean;
  /** Réglage `catalogue.prevenir_retour` : « Prévenez-moi de son retour ». */
  prevenirRetour: boolean;
  /** Réglage `commande.relance_paniers`, avec un compte obligatoire : le panier d'un client
   *  connecté est gardé, relançable une fois. */
  relancePaniers: boolean;
  /** Réglage `catalogue.favoris` : le cœur des cartes et des fiches, « Mes favoris ». */
  favoris: boolean;
  /** Réglage `catalogue.ajout_carte` : le « + » sur la photo des cartes éditoriales. */
  ajoutCarte: boolean;
  /** Réglage `catalogue.marque_carte` : la marque au-dessus du nom, sur les
   *  cartes éditoriales (une boutique de plusieurs marques). */
  marqueCarte: boolean;
  /** Réglage `catalogue.filtres_rapides` : l'axe principal (pointure, taille) en pastilles au-dessus des listes. */
  filtresRapides: boolean;
  /** Réglage `catalogue.guide_pointures` : le guide des pointures sur la fiche d'un soulier. */
  guidePointures: boolean;
  /** Réglage `catalogue.achetes_ensemble` : les pièces que les commandes réunissent,
   *  sur la fiche et dans le tiroir du panier. */
  achetesEnsemble: boolean;
  /** Réglage `vitrine.statistiques` : la mesure d'audience, sans cookie. */
  statistiques: boolean;
  /** Réglage `vitrine.installable` : la vitrine s'installe sur l'écran d'accueil du téléphone. */
  installable: boolean;
  /** Réglage `vitrine.partage` : « Partager » sur la fiche. */
  partage: boolean;
  /** Réglages `pub.pixel_meta`, `pub.pixel_tiktok` : les pixels publicitaires
   *  (lib/pixels.ts), chargés avec l'accord du visiteur ; `null` sans aucun. */
  pixels: Pixels | null;
  /** Réglage `vitrine.lettre` : l'inscription à la lettre au pied de page, et
   *  son accroche (`vitrine.lettre_accroche`) ; `null` sans lettre. */
  lettre: { accroche: string | null } | null;
  /** Réglage `livraison.transporteur` : le nom de la société qui livre. */
  transporteur: string | null;
  /** Les avis clients vérifiés (module avis) : sur la fiche, et à donner
   *  depuis « Mes commandes ». */
  avis: boolean;
  /** Réglage `avis.photos` (module avis) : des photos jointes aux avis. */
  avisPhotos: boolean;
  /** Les codes promo (module promotions) : le champ « Vous avez un code ? »
   *  du tunnel. */
  promotions: boolean;
  /** Les pages publiées de la boutique, dans son ordre (migration 43). */
  pages: PageDeBoutique[];
  /** Le nombre de ses conseils en ligne (migration …_conseils) : le pied de page mène à /conseils
   *  dès le premier. */
  conseils: number;
  /** Réglage `vitrine.conseils_menu` : « Conseils » au menu (en-tête, menu du téléphone) — s'il y en
   *  a au moins un. Éteint par défaut. */
  conseilsMenu: boolean;
  /** Ses comptes Instagram, Facebook, TikTok (réglages contact.*). */
  reseaux: Reseau[];
  /** Les horaires du service client (page Contact) ; pendant une période (ramadan, été), les siens (lib/horaires.ts). */
  horaires: string | null;
  /** Réglage `vitrine.whatsapp_flottant` : le bouton WhatsApp sur toutes les pages. */
  whatsappFlottant: boolean;
  /** Réglage `vitrine.signature_pied` : le nom (ou le logo) en très grand au
   *  bas du pied de page éditorial. Éteint par défaut. */
  signaturePied: boolean;
  /** Réglage `vitrine.annonce` : une phrase en tête du site, avant les faits de service. */
  annonce: string | null;
  /** La page montre le BROUILLON de l'apparence (aperçu de l'écran
   *  « Apparence ») : ni mesure d'audience ni pixels, un bandeau le dit. */
  apercu?: boolean;
  /** Une boutique de démonstration (console) : montrée aux prospects, jamais référencée (migration …_referencement). */
  demonstration: boolean;
  /** Suspendue, fermée ou en pause : rien ne s'achète, ses clients gardent leurs commandes (lib/boutique-fermee.ts). */
  fermee: Fermee | null;
  /** Encore ouverte, et elle dit à ses clients qu'elle ferme : son dernier jour servi, dans la semaine (…_la_vitrine_dit_qu_elle_ferme). */
  fermeLe: string | null;
};

/** Ce que rendent public.boutique_publique (la vitrine, boutique ouverte) et
 *  public.gestion_cadre (le backoffice, même en préparation). */
export type CadreBrut = {
  boutique: Cadre["boutique"];
  configuration: { reglages: Record<string, unknown>; modules: string[] } | null;
  theme: Record<string, unknown> | null;
  categories: Categorie[];
  zones: Zone[];
  /** Un gouvernorat n'est dans aucune zone active : il paie le tarif fixe (migration …_frais_par_zone_fiche). */
  hors_zone?: boolean;
  tranches_poids: TranchePoids[] | null;
  pages?: PageDeBoutique[];
  /** Ses conseils en ligne (migration …_conseils). */
  conseils?: number;
  demonstration?: boolean;
  ferme_le?: string | null;
  /** Suspendue, fermée ou en pause (public.boutique_fermee_cadre) ; absent quand elle est ouverte. */
  fermee?: Fermee | null;
  /** Les lieux de stock ouverts au retrait ; absent sans eux (…_magasins_retrait). */
  magasins?: Magasin[];
};

/** Les pixels, de la forme que la base exige (migration 63) — relue ici : ils
 *  s'écrivent dans la page. Aucun : `null`. */
function pixelsDe(meta: string, tiktok: string): Pixels | null {
  const m = /^[0-9]{10,20}$/.test(meta) ? meta : null;
  const k = /^[A-Z0-9]{16,24}$/.test(tiktok) ? tiktok : null;
  return m || k ? { meta: m, tiktok: k } : null;
}

function reglage<T>(reglages: Record<string, unknown>, cle: string, defaut: T): T {
  const valeur = reglages[cle];
  return valeur === undefined || valeur === null ? defaut : (valeur as T);
}

/** Au tarif par zone, ce que la livraison peut coûter : du moins cher au plus
 *  cher des zones actives — et le tarif fixe, si un gouvernorat n'est dans
 *  aucune. Tout à zéro : { min: 0, max: 0 }, la livraison offerte partout.
 *  Un montant illisible, ou le tarif fixe absent quand il compte : `null`. */
function fourchette(zones: Zone[], horsZone: boolean, fixe: number): { min: number; max: number } | null {
  const frais = zones.map((z) => z.frais_millimes);
  if (horsZone || frais.length === 0) frais.push(fixe);
  const max = Math.max(...frais);
  return Number.isFinite(max) ? { min: Math.min(...frais), max } : null;
}

/** La boutique publique, lue en base. Le client coupe une requête au bout de
 *  deux secondes (lib/supabase.ts) : une base lente un instant (un pic de
 *  charge) coupait la lecture, et la page ou la route tombait en erreur 500
 *  (« AbortError », vu en CI). Une lecture coupée par ce délai a une seconde
 *  chance, une seule ; une vraie erreur de la base, aucune. */
async function lisBoutique(slug: string, fermee: boolean) {
  const lire = () => supabase.rpc(fermee ? "boutique_fermee_cadre" : "boutique_publique", { p_slug: slug });
  const lu = await lire();
  return lu.error && /abort/i.test(lu.error.message) ? lire() : lu;
}

/** Le cadre d'une boutique. `segment` est le premier segment de l'adresse
 *  interne : le slug, ou `<slug>~<jeton>.<version>` quand la façade sert
 *  l'aperçu d'un brouillon de la vitrine (src/proxy.ts) — le thème prend alors
 *  le brouillon (structure, couleurs, polices, style, et l'accueil s'il en
 *  porte un), les réglages de l'en-tête et du pied de page ceux qu'il a
 *  changés, si le jeton est bon. `<slug>~ferme` : la vitrine est fermée, il ne
 *  reste que les pages de ses clients (lib/boutique-fermee.ts). */
export const chargeCadre = cache(async (segment: string): Promise<Cadre | null> => {
  const [slug, apercu] = segment.split("~", 2);
  const jeton = apercu?.split(".")[0] ?? null;
  const [{ data, error }, , brouillon] = await Promise.all([
    lisBoutique(slug, apercu === SEGMENT_FERMEE),
    // Ses pages portent l'étiquette de la boutique : « Publier » les renouvelle toutes.
    etiqueterBoutique(slug).catch(() => false),
    jeton && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jeton)
      ? supabase.rpc("apercu_apparence", { p_slug: slug, p_jeton: jeton }).then((r) => (r.error ? null : (r.data as Record<string, unknown> | null)))
      : Promise.resolve(null),
  ]);
  if (error) throw new Error(`Boutique illisible : ${error.message}`);
  if (!data) return null;
  const brut = data as CadreBrut;
  if (!brouillon || !brut.theme) return { ...cadreDe(brut), apercu: false };
  const { code, couleurs, polices, style } = brouillon;
  const accueil = "sections" in brouillon ? { sections: brouillon.sections } : {};
  // Les réglages de l'en-tête et du pied de page changés dans le brouillon.
  const changes = brouillon.reglages && typeof brouillon.reglages === "object" ? (brouillon.reglages as Record<string, unknown>) : {};
  const configuration = brut.configuration ? { ...brut.configuration, reglages: { ...brut.configuration.reglages, ...changes } } : brut.configuration;
  // Les pages, et le nombre de conseils, tels que le brouillon les montre (le pied de page, le menu).
  const pages = Array.isArray(brouillon.pages) ? { pages: brouillon.pages as CadreBrut["pages"] } : {};
  const conseils = typeof brouillon.conseils === "number" ? { conseils: brouillon.conseils } : {};
  return { ...cadreDe({ ...brut, ...pages, ...conseils, configuration, theme: { ...brut.theme, code, couleurs, polices, style, ...accueil } }, true), apercu: true };
});

/** Le cadre, composé de ce que la base a rendu : les blocs datés de l'accueil et l'annonce, ceux d'aujourd'hui. */
export function cadreDe(brut: CadreBrut, apercu = false, jour = jourTunis()): Cadre {
  const reglages = brut.configuration?.reglages ?? {};
  const theme = themeDeLaBoutique(brut.theme);
  const modeFrais = reglage<string>(reglages, "livraison.mode_frais", "fixe");
  const fraisMillimes = Number(reglage(reglages, "livraison.frais_fixes_millimes", 0));
  const seuil = Number(reglage(reglages, "livraison.seuil_gratuite_millimes", 0));
  const seuilTexte = seuil > 0 ? formatePrix(seuil) : undefined;
  // Les délais annoncés : ceux des zones et de « partout ailleurs », jamais un « 48 à 72 h » écrit à la main.
  const delaiAilleurs = lisDelai(reglages["livraison.delai_ailleurs"]);
  const delais = delaisConnus(brut.zones, brut.hors_zone === true, delaiAilleurs);
  const phrase = phraseDelai(delais);
  // Ce que la livraison coûte : le tarif fixe, ou la fourchette des zones. Un
  // tarif fixe ABSENT n'est pas un tarif à 0 : public.configuration_publique ne
  // rend rien pour une boutique pas encore ouverte (le backoffice, en
  // préparation) — on n'y annonce pas la livraison offerte.
  const fixe = Number(reglage<unknown>(reglages, "livraison.frais_fixes_millimes", NaN));
  const tarif = modeFrais === "zone"
    ? fourchette(brut.zones, brut.hors_zone === true, fixe)
    : Number.isFinite(fixe) ? { min: fixe, max: fixe } : null;
  const whatsapp = String(reglage(reglages, "contact.whatsapp", "")).replace(/\D/g, "");
  const texteDe = (cle: string) => String(reglage(reglages, cle, "")).trim();
  const modules = brut.configuration?.modules ?? [];
  const magasins = brut.magasins ?? [];
  const auPoids = Boolean(brut.tranches_poids?.some((x) => x.supplement_millimes > 0));
  // Rien à payer nulle part, pas même au poids : un seuil de gratuité n'y change rien,
  // on ne l'annonce pas (« Plus que … pour la livraison offerte » serait faux).
  const touteOfferte = tarif !== null && tarif.max <= 0;
  const seuilUtile = seuil > 0 && !(touteOfferte && !auPoids);

  // La navigation (en-têtes, menu, pied, puces du catalogue) ne mène pas à un
  // rayon vide — un rayon tout juste créé au backoffice y entre avec sa
  // première pièce. Tous les rayons tant que le catalogue est vide.
  const premiers = brut.categories.filter((c) => c.parent_id === null);
  const garnis = premiers.filter((r) => descendance(brut.categories, r.slug).some((c) => (c.nb_produits ?? 0) > 0));

  return {
    boutique: brut.boutique,
    reglages,
    modules,
    theme: { ...theme, sections: sectionsDuJour(theme.sections, jour, definitionDe(theme.structure).sections, apercu) },
    categories: brut.categories,
    racines: garnis.length > 0 || brut.boutique.nb_produits > 0 ? garnis : premiers,
    zones: brut.zones,
    tranchesPoids: auPoids ? brut.tranches_poids : null,
    fraisMillimes: modeFrais === "fixe" ? fraisMillimes : null,
    seuilGratuiteMillimes: seuilUtile ? seuil : null,
    livraison: {
      frais: touteOfferte
        // Offerte partout : le supplément au poids (et son seuil) se dit dans la même phrase.
        ? t.livraison.offertePartout(auPoids, auPoids ? seuilTexte : undefined)
        : (!tarif
          ? t.livraison.fraisParZone(seuilTexte)
          : tarif.min === tarif.max
            ? t.livraison.fraisFixes(formatePrix(tarif.max), seuilTexte)
            : t.livraison.fraisSelonRegion(tarif.min > 0 ? formatePrix(tarif.min) : null, formatePrix(tarif.max), seuilTexte))
          + (auPoids ? ` ${t.livraison.supplementPoids}` : ""),
      delai: phrase,
      titre: phrase ?? (delais.parZone.length ? t.pied.partout : null),
      delaiJours: delais.partout,
      delais,
      delaiAilleurs,
      fermes: { feries: reglage<boolean>(reglages, "livraison.jours_feries", true) !== false, fermetures: lisFermetures(reglages["livraison.jours_fermes"]) },
      cod: reglage(reglages, "paiement.cod_actif", true),
      rappel: reglage(reglages, "commande.mode_confirmation", "telephonique") === "telephonique",
      ouvrirColis: reglage(reglages, "paiement.cod_actif", true) ? (["oui", "non"] as const).find((x) => x === reglages["livraison.ouvrir_colis"]) ?? null : null,
    },
    horsZone: brut.hors_zone === true,
    // `null` en base : la boutique n'a rien écrit ; son apparence, si. Une chaîne vide est une réponse.
    echanges: enPhrase(typeof reglages["legal.echanges"] === "string"
      ? typographie(texteDe("legal.echanges"))
      : texte(theme.textes, "politique_retour")) || null,
    konnectActif: reglage(reglages, "paiement.konnect_actif", false),
    factureSociete: reglage(reglages, "commande.facture_societe", false),
    cadeau: reglage(reglages, "commande.cadeau", false),
    recherchePhrase: reglage<boolean>(reglages, "catalogue.recherche_phrase", false) === true,
    prixBarres: reglage(reglages, "catalogue.afficher_prix_barres", false),
    whatsapp: whatsapp.length >= 8 ? whatsapp : null,
    telephone: texteDe("contact.telephone") || null,
    email: texteDe("legal.email") || null,
    siteVitrine: reglage<boolean>(reglages, "vitrine.site_vitrine", false) === true,
    prixMasques: reglage<boolean>(reglages, "vitrine.site_vitrine", false) === true && reglage<boolean>(reglages, "vitrine.prix_masques", false) === true,
    formulaire: reglage<boolean>(reglages, "vitrine.formulaire_contact", false) === true
      ? { sujets: texteDe("vitrine.contact_sujets").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6) }
      : null,
    magasins,
    retrait: magasins[0] ?? (modules.includes("retrait_magasin") && texteDe("retrait.adresse") && texteDe("retrait.ville")
      ? {
          adresse: texteDe("retrait.adresse"),
          ville: texteDe("retrait.ville"),
          horaires: horairesDuJour(reglages, texteDe("retrait.horaires") || null, jour),
          delai_heures: Number(reglage(reglages, "retrait.delai_heures", 24)) || 24,
        }
      : null),
    revendeurOfficiel: texteDe("catalogue.revendeur_officiel") || null,
    sav: modules.includes("sav") ? { garantieMois: Number(reglage(reglages, "sav.garantie_mois", 0)) || 0 } : null,
    comptesPro: modules.includes("comptes_pro"),
    devis: modules.includes("devis"),
    achatExpress: reglage<boolean>(reglages, "commande.achat_express", false) === true,
    annulationClient: reglage<boolean>(reglages, "commande.annulation_client", false) === true,
    correctionClient: reglage<boolean>(reglages, "commande.correction_client", true) !== false,
    echangeClientJours: Number(reglage(reglages, "commande.echange_client_jours", 0)) || 0,
    motDePasse: reglage<boolean>(reglages, "compte.mot_de_passe", false) === true,
    prevenirRetour: reglage<boolean>(reglages, "catalogue.prevenir_retour", false) === true,
    relancePaniers: reglage<boolean>(reglages, "commande.relance_paniers", false) === true
      && reglage<boolean>(reglages, "compte.obligatoire", true) !== false,
    favoris: reglage<boolean>(reglages, "catalogue.favoris", false) === true,
    ajoutCarte: reglage<boolean>(reglages, "catalogue.ajout_carte", false) === true,
    marqueCarte: reglage<boolean>(reglages, "catalogue.marque_carte", false) === true,
    filtresRapides: reglage<boolean>(reglages, "catalogue.filtres_rapides", false) === true,
    guidePointures: reglage<boolean>(reglages, "catalogue.guide_pointures", false) === true,
    achetesEnsemble: reglage<boolean>(reglages, "catalogue.achetes_ensemble", false) === true,
    statistiques: reglage<boolean>(reglages, "vitrine.statistiques", false) === true,
    installable: reglage<boolean>(reglages, "vitrine.installable", false) === true,
    partage: reglage<boolean>(reglages, "vitrine.partage", false) === true,
    pixels: pixelsDe(texteDe("pub.pixel_meta"), texteDe("pub.pixel_tiktok")),
    lettre: reglage<boolean>(reglages, "vitrine.lettre", false) === true ? { accroche: texteDe("vitrine.lettre_accroche") || null } : null,
    transporteur: texteDe("livraison.transporteur") || null,
    avis: modules.includes("avis"),
    avisPhotos: modules.includes("avis") && reglage<boolean>(reglages, "avis.photos", false) === true,
    promotions: modules.includes("promotions"),
    pages: brut.pages ?? [],
    conseils: Number(brut.conseils ?? 0) || 0,
    conseilsMenu: reglage<boolean>(reglages, "vitrine.conseils_menu", false) === true && Number(brut.conseils ?? 0) > 0,
    demonstration: brut.demonstration === true,
    fermee: brut.fermee ?? null,
    fermeLe: brut.ferme_le ?? null,
    reseaux: reseauxDe(reglages),
    horaires: horairesDuJour(reglages, texteDe("contact.horaires") || null, jour),
    whatsappFlottant: reglage<boolean>(reglages, "vitrine.whatsapp_flottant", false) === true && whatsapp.length >= 8,
    signaturePied: reglage<boolean>(reglages, "vitrine.signature_pied", false) === true,
    // Passé son dernier jour, l'annonce s'efface d'elle-même.
    annonce: estFini({ jusquau: texteDe("vitrine.annonce_jusquau") || undefined }, jour) ? null : texteDe("vitrine.annonce") || null,
  };
}

/** Le cadre, ou une erreur explicite : le layout a déjà renvoyé 404 pour une
 *  boutique inconnue, les pages peuvent donc compter dessus. */
export async function cadre(slug: string): Promise<Cadre> {
  const c = await chargeCadre(slug);
  if (!c) throw new Error(`Boutique ${slug} introuvable ou inactive`);
  return c;
}

/** Les sous-rayons (tous niveaux) d'un rayon, lui compris. */
/** Les rayons de premier niveau qui ont au moins une pièce publiée
 *  (sous-rayons compris) : l'accueil ne montre pas une vignette vide. */
/** Les moyens de paiement de la boutique, pour les phrases qui en dépendent (FicheAchat). */
export function paiementsDe(cadre: Pick<Cadre, "konnectActif" | "livraison">): "livraison" | "les-deux" | "en-ligne" {
  return !cadre.konnectActif ? "livraison" : cadre.livraison.cod ? "les-deux" : "en-ligne";
}

/** La marque d'une pièce à afficher en tête de sa fiche : aucune quand elle
 *  porte le nom de la boutique (« MAYMAR » au-dessus de chaque valise Maymar
 *  ne dit rien de plus). Les données structurées la gardent. */
export function marqueAffichee(marque: string | null, cadre: Pick<Cadre, "boutique">): string | null {
  const m = marque?.trim();
  return m && m.toLocaleLowerCase("fr") !== cadre.boutique.nom.trim().toLocaleLowerCase("fr") ? m : null;
}

export function racinesGarnies(cadre: Pick<Cadre, "racines" | "categories">): Categorie[] {
  return cadre.racines.filter((r) => descendance(cadre.categories, r.slug).some((c) => (c.nb_produits ?? 0) > 0));
}

export function descendance(categories: Categorie[], slug: string): Categorie[] {
  const racine = categories.find((c) => c.slug === slug);
  if (!racine) return [];
  const sortie = [racine];
  for (let i = 0; i < sortie.length; i++) {
    for (const c of categories) if (c.parent_id === sortie[i].id) sortie.push(c);
  }
  return sortie;
}
