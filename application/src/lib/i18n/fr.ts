/* ============================================================================
   LIBELLÉS — français. SOURCE UNIQUE de tout texte d'interface, COMMUN À
   TOUTES LES BOUTIQUES : aucun nom de boutique, de ville ou de produit ici.
   Ce qui est propre à une boutique (son nom, son accroche, sa ville, sa
   politique de retour) vient de la base — réglages et thème — et arrive ici
   en paramètre.

   Ton de voix (charte §4) : vouvoiement, phrases courtes, aucun point
   d'exclamation, aucun superlatif, aucune promotion. On dit le prix, le délai
   et le stock tout de suite.

   ⚠️ Rien ici ne doit contenir un CHIFFRE DE SERVICE en dur (frais, délai,
   stock, nombre de références) : ces valeurs viennent de la base — des
   réglages, des zones de livraison ou du catalogue. Les fonctions ci-dessous
   les reçoivent en paramètre.
   ========================================================================== */

import type { Verification } from "@/lib/connexion";
import { deNom } from "@/lib/de-nom";
import { enNombre } from "@/lib/gestion/mots";
import { chezBoutique } from "@/lib/typographie";

/** Un compte se lit par milliers, comme au backoffice : « 3 057 références », jamais « 3057 » (alpha, Mourad N059). */
const NOMBRE = new Intl.NumberFormat("fr-FR");
const nb = (n: number) => NOMBRE.format(n);
/** Une part de son argent lui est déjà revenue, l'autre non (lib/suites.ts, phraseArgent). */
const resteARendre = (suite: string) => (tout: string, rendu: string) => `Sur les ${tout} que vous aviez réglés, ${rendu} vous ont été rendus : ${suite}`;

export const fr = {
  marque: {
    accueilAria: (nom: string) => `${nom} — accueil`,
  },

  commun: {
    sauterAuContenu: "Aller au contenu",
    accueil: "Accueil",
    filAriane: "Fil d'Ariane",
    navigationPrincipale: "Principale",
    rechercher: "Rechercher",
    monCompte: "Mon compte",
    panier: "Panier",
    panierVide: "Panier, vide",
    voirLeCatalogue: "Voir le catalogue",
    toutLeCatalogue: "Tout le catalogue",
    voirLeRayon: "Voir tout le rayon",
    chargement: "Chargement",
    bientot: "Bientôt disponible",
    /** Décision Luna du 11/08 : une maison qui attend ses photos le dit avec
     *  de la tenue, plutôt que d'exhiber un pictogramme. */
    photoAVenir: "Photo à venir",
    menu: "Menu",
    ouvrirMenu: "Ouvrir le menu",
    fermerMenu: "Fermer le menu",
    besoinAide: "Besoin d'aide ?",
    tousLesRayons: "Tous les rayons",
    toutVoir: "Tout voir",
    decouvrir: "Découvrir",
  },

  /** Le bandeau d'annonce, au-dessus de l'en-tête : des FAITS de réglage. */
  annonce: {
    cod: "Paiement à la livraison, partout en Tunisie",
    livraisonOfferte: (seuil: string) => `Livraison offerte dès ${seuil} d'achat`,
    retrait: "Retrait en magasin",
    conseil: "Conseil sur WhatsApp",
    garantie: (mois: number) => `Garantie ${mois} mois`,
    /** Le bandeau qui défile au téléphone (components/BandeauDefilant.tsx). */
    region: "Annonces de la boutique",
    precedente: "Annonce précédente",
    suivante: "Annonce suivante",
  },

  accueil: {
    /** Chapô par défaut, quand la boutique n'a pas écrit le sien. */
    chapoHero: "Ce qui est en ligne est en boutique, et vous payez au livreur.",
    parcourirParRayon: "Parcourir par rayon",
    faitPaiementLivraison: "Paiement à la livraison",
    faitToutePartout: "Toute la Tunisie",
    faitRappel: "On vous rappelle avant d'expédier",
    /** La promesse en UNE ligne. Le détail vit dans la section « comment ça se
     *  passe » — l'annoncer trois fois sur la même page ne la rend pas plus
     *  vraie (juge visuel, 11/08). */
    promesse: "Paiement à la livraison, partout en Tunisie.",
    /** Les frais étaient enfouis dans l'étape 03 : ils remontent près des prix
     *  (juge visuel, 11/08). Le montant vient du réglage, jamais du code. */
    promesseAvecFrais: (frais: string, seuil?: string) =>
      `Paiement à la livraison, partout en Tunisie — livraison ${frais}${seuil ? `, offerte dès ${seuil}` : ""}.`,
    registreEtiquette: "Le registre",
    registreTitre: "Le catalogue, rayon par rayon.",

    selectionEtiquette: "En boutique",
    selectionTitre: "Ce qui est en boutique aujourd'hui.",
    selectionMisEnAvant: "Mis en avant par la maison.",
    selectionVideTitre: "Le catalogue arrive.",
    selectionVide:
      "Aucune pièce n'est encore publiée. Les premières références sont en cours de préparation.",

    marcheEtiquette: "Le paiement à la livraison",
    marcheTitre: "Vous ne payez rien avant d'avoir le colis en main.",
    marche: [
      {
        titre: "Vous commandez",
        texte: "Adresse et téléphone, rien d'autre. Aucune carte bancaire n'est demandée.",
      },
      {
        titre: "On vous rappelle",
        texte: "Un appel pour confirmer l'adresse et la disponibilité, avant l'expédition.",
      },
      {
        titre: "Vous payez au livreur",
        texte: "En espèces, à la remise. Si l'article ne vous convient pas, vous le refusez sur place.",
      },
    ],
    marcheAutomatique: {
      titre: "On prépare",
      texte: "La commande part en préparation dès qu'elle est enregistrée.",
    },
    konnectEteint: "Le paiement par carte arrivera plus tard. Aujourd'hui, tout se règle à la livraison.",

    /* Gabarit éditorial */
    collectionsTitre: "Les collections",
    selectionTitreEditorial: "La sélection",
    recitLien: "Découvrir",
    /* Gabarit technique */
    rayonsTitreTechnique: "Nos rayons",
    selectionTitreTechnique: "Les références du moment",
    heroCta: "Voir le catalogue",
    engagementsTitre: "Commander, simplement",
    /* La bibliothèque de sections (migration 59) */
    avisEtiquette: "Avis vérifiés",
    avisTitre: "Ce qu'en disent nos clients",
    questionsTitre: "Vos questions",
    toutesLesQuestions: (n: number) => `Les ${n} questions`,
    partenairesTitre: "Nos partenaires",
    marquesTitre: "Les marques",
    selectionNouveautes: "Les nouveautés",
    /* Structure Bento */
    bentoUne: "À la une",
    bentoCodTexte: "partout en Tunisie",
    bentoAvisTotal: (n: number) => (n > 1 ? `${n} avis vérifiés` : "1 avis vérifié"),
    bentoRayonsTitre: "Les rayons",
    // La structure immersive (et toutes les autres : lookbook, pièce de la saison)
    pieceEtiquette: "La pièce de la saison",
    voirLaFiche: "Voir la fiche complète",
    lookbookTitre: "Le lookbook",
    lookbookAide: "Touchez un point de la photo : la pièce portée s'ouvre.",
    lookbookPoint: (nom: string) => `Voir la pièce : ${nom}`,
    lookbookVoir: "Voir la pièce",
    lookbookFermer: "Fermer",
    lookbookPieces: "Les pièces du look",
    // Les bannières qui défilent (migration 75, components/Bannieres.tsx)
    bannieresAria: "À la une",
    bannierePrecedente: "Bannière précédente",
    banniereSuivante: "Bannière suivante",
    banniereN: (i: number, n: number) => `Bannière ${i} sur ${n}`,
    bannieresChoix: "Choisir une bannière",
    bannieresPause: "Arrêter le défilement",
    bannieresLecture: "Reprendre le défilement",
    banniereDecouvrir: "Découvrir",
    railPrecedent: "Précédent",
    railSuivant: "Suivant",
  },

  catalogue: {
    titre: "Tout le catalogue",
    etiquette: "Toutes les pièces en boutique",
    chapo: "Ce qui est en ligne est en boutique : quand il en reste peu, on vous le dit au chiffre près.",
    filtres: "Filtres",
    affiner: "Affiner",
    filtrer: "Filtrer",
    fermer: "Fermer",
    toutEffacer: "Tout effacer",
    retirerLesFiltres: "Retirer les filtres",
    appliquer: "Voir les résultats",
    /** La pastille de couleur d'une carte : on entendait « Noir », « Gris », « Noir », sans savoir de quoi (N030). */
    voirEnCouleur: (couleur: string, nom: string) => `${couleur} — ${nom}`,
    voirResultats: (n: number) => (n > 1 ? `Voir les ${nb(n)} résultats` : n === 1 ? "Voir le résultat" : "Aucun résultat"),
    rayon: "Rayon",
    /** Libellé d'un axe de variante quand la fiche n'en donne pas. */
    axes: { couleur: "Couleur", taille: "Taille", version: "Version", conditionnement: "Conditionnement" } as Record<string, string>,
    prixEntre: (min: number | null, max: number | null) =>
      min !== null && max !== null ? `${min} à ${max} TND` : min !== null ? `≥ ${min} TND` : `≤ ${max} TND`,
    precedente: "Page précédente",
    suivante: "Page suivante",
    pageSur: (page: number, pages: number) => `Page ${page} sur ${pages}`,
    disponibilite: "Disponibilité",
    enStockSeulement: "En stock seulement",
    prixTnd: "Prix (TND)",
    aPartirDe: "dès",
    /** La remise sur la photo d'une carte ; « jusqu'à » quand le prix affiché n'est pas celui qu'elle baisse. */
    remise: (pourcent: number, partout: boolean) => (partout ? `−${pourcent} %` : `Jusqu'à −${pourcent} %`),
    prixMin: "Prix minimum en dinars",
    prixMax: "Prix maximum en dinars",
    trier: "Trier",
    tris: {
      nouveautes: "Nouveautés d'abord",
      prixCroissant: "Prix croissant",
      prixDecroissant: "Prix décroissant",
      nom: "Nom (A → Z)",
    },
    /** Au téléphone, le menu de tri est étroit. */
    /** Les tranches d'une caractéristique chiffrée (la puissance, le poids). */
    trancheMoins: (a: string) => `Jusqu'à ${a}`,
    trancheEntre: (de: string, a: string) => `${de} à ${a}`,
    tranchePlus: (de: string) => `${de} et plus`,
    /** Chaque libellé court reprend un mot du long, qui reste le nom lu à voix haute (axe :
     *  label-content-name-mismatch — « A → Z » seul était refusé). */
    trisCourts: {
      nouveautes: "Nouveautés",
      prixCroissant: "Prix ↑",
      prixDecroissant: "Prix ↓",
      nom: "Nom",
    },
    /** Le titre caché de la grille des produits : la page passe de son titre (h1) aux noms des
     *  cartes (h3) par un niveau h2, comme sur l'accueil (axe : heading-order). */
    grilleTitre: "Les produits",
    aucuneValeur: "Aucune sélection — tout est affiché",
    videTitre: "Aucune pièce ne correspond.",
    videTexte: "Vos filtres ne laissent passer aucun modèle. Retirez-en un pour élargir la recherche.",
    /** n = nombre affiché, total = nombre publié */
    compte: (n: number, total: number) =>
      n === total
        ? `${nb(n)} ${n > 1 ? "modèles" : "modèle"}`
        : `${nb(n)} ${n > 1 ? "modèles" : "modèle"} sur ${nb(total)}`,
    filtresActifs: (n: number) => (n > 1 ? `${n} filtres actifs` : `${n} filtre actif`),
    tousAffiches: (n: number) =>
      n > 1 ? `Les ${nb(n)} modèles correspondant à vos filtres sont affichés.` : "Un seul modèle correspond à vos filtres.",
    retirerEtVoirTout: (n: number) => `Retirer les filtres et voir les ${nb(n)}`,
    retirerLeFiltre: (valeur: string) => `Retirer le filtre ${valeur}`,
    /** Compte de modèles d'un rayon, sur la page d'accueil */
    modeles: (n: number) => (n > 1 ? `${nb(n)} modèles` : `${n} modèle`),
    /** Même compte, dit comme un catalogue technique. */
    references: (n: number) => (n > 1 ? `${nb(n)} références` : `${n} référence`),
    resultats: (n: number) => (n > 1 ? `${nb(n)} résultats` : `${n} résultat`),
    colorisN: (n: number) => `${n} coloris`,
  },

  produit: {
    /** Le dernier jour d'un prix barré. */
    jusquAu: (jour: string) => `Jusqu'au ${jour}`,
    /** « Ajouter » sans taille choisie (revue de Luna, R4) : rien n'entre au panier avant. */
    choisirAxe: (axe: string) => `Choisissez d'abord votre ${axe}.`,
    choisirLaTaille: "Choisir ma taille",
    offresTitre: "Prix par quantité",
    offrePieces: (n: number) => (n > 1 ? `${n} pièces` : "1 pièce"),
    offreUnite: (prix: string) => `${prix} l'unité`,
    offreUneSeule: "Le prix à l'unité",
    offreMeilleure: "Le meilleur prix",
    /** L'essentiel de la fiche technique, sous le titre (gabarit technique). */
    essentiel: "L'essentiel",
    toutesCaracteristiques: "Toutes les caractéristiques",
    marque: "Marque",
    reference: "Référence",
    caracteristiques: "Caractéristiques",
    description: "Description",
    ajouterAuPanier: "Ajouter au panier",
    commanderMaintenant: "Commander maintenant",
    commanderMaintenantAide: "Payé à la livraison · votre panier reste tel quel",
    quantite: "Quantité",
    retirerUnArticle: "Retirer un article",
    ajouterUnArticle: "Ajouter un article",
    galerieAria: "Photos du produit",
    stockReel:
      "Quand il en reste peu, le nombre affiché est le stock réel. Prix toutes taxes comprises, livraison en sus.",
    indisponibleTitre: "Cette version n'est pas disponible",
    indisponibleTexte: "Choisissez une autre combinaison pour commander.",
    couleurSansPhoto: "La photo ne montre pas forcément la couleur choisie.",
    epuiseTitre: "Épuisé pour le moment",
    epuiseTexte: "Il revient bientôt : appelez-nous ou écrivez-nous pour savoir quand.",
    minimum: (n: number) => `Se commande par ${n} pièces au moins`,
    ajouterLot: (n: number) => `Ajouter ${n} pièces au panier`,
    sousMinimumTitre: "Pas assez de pièces en stock pour une commande",
    sousMinimumTexte: (reste: number, minimum: number) =>
      `Il en reste ${reste}, pour un minimum de ${minimum} par commande : pas assez pour l'instant.`,
    ruptureExpliquee: (valeurs: string) =>
      `${valeurs} : plus en stock pour le moment.`,
    poids: "Poids",
    poidsSelonTaille: (min: string, max: string) => `${min} à ${max}`,
    declinaisons: "Au choix",
    aussiEnBoutique: "Aussi en boutique",
    aussiEnBoutiqueTitre: "D'autres pièces, en stock aujourd'hui.",
    livraisonEtDelais: "Comment se passe l'expédition",
    /** Le délai et les frais sont dits UNE fois, dans le bloc de réassurance.
     *  Ce pli ne les répète pas : il dit ce qui n'est écrit nulle part
     *  ailleurs (juge visuel, 11/08 — la même information vivait à trois
     *  endroits sans qu'on sache laquelle fait foi). */
    /** Confirmée d'office (réglage) : pas d'appel, la préparation suit la commande. */
    expeditionTexte: (origine?: string) =>
      `La commande est préparée dès sa réception, puis part${origine ? ` de ${origine}` : ""}. Le livreur vous appelle avant de se présenter.`,
    expeditionAvecRappel: (origine?: string) =>
      `On vous appelle d'abord pour confirmer l'adresse et la disponibilité, puis la commande part${origine ? ` de ${origine}` : ""}. Le livreur vous appelle avant de se présenter.`,
    retourEtRefus: "Retour et refus",
    /** La politique d'échange après acceptation est celle de la boutique
     *  (réglage legal.echanges, ou le texte de son apparence). */
    retourEtRefusTexte: "Vous pouvez refuser le colis au moment de la remise, sans motif et sans frais.",
    /** Le même délai qu'aux conditions de vente : la fiche ne parlait que de l'échange, on s'y croyait sans remboursement (N008). */
    retractationTexte: (jours: number) =>
      `Une fois le colis reçu, vous avez encore ${jours} jours ouvrables pour changer d'avis et être remboursé, article complet, dans son état et son emballage d'origine.`,
    payezALaLivraison: "Vous payez à la livraison",
    payezALaLivraisonTexte: "En espèces, à la main du livreur. Aucune carte n'est demandée.",
    payezALaLivraisonTexteCourt: "En espèces, à la main du livreur.",
    payezEnLigne: "Ou en ligne, par carte",
    payezEnLigneSeul: "Vous payez en ligne",
    payezEnLigneTexte: "Carte bancaire ou e-dinar, sur la page sécurisée de Konnect.",
    refusPossible: "Refus possible à la remise",
    refusPossibleTexte: "Si l'article ne convient pas, refusez-le au livreur. Rien n'est dû.",
    confirmationTelephonique: "On vous rappelle avant d'expédier",
    confirmationTelephoniqueTexte:
      "Un appel confirme l'adresse et la disponibilité avant la préparation du colis.",
    vousAimerez: "Vous aimerez aussi",
    memeRayon: "Dans le même rayon",
    ttc: "TTC",
    refCourte: "Réf.",
    voir: "Voir le produit",
    ajouter: "Ajouter",
    choisir: "Choisir",
    /** Le « + » sur la photo d'une carte (réglage catalogue.ajout_carte). */
    ajoutCarte: (nom: string) => `Ajouter au panier — ${nom}`,
    ajoutCarteLot: (n: number, nom: string) => `Ajouter ${n} pièces au panier — ${nom}`,
    ajoutCarteChoisir: (axe: string, nom: string) => `Choisir ${axe} et ajouter au panier — ${nom}`,
    ajoutCarteAjoute: (nom: string) => `Ajouté au panier — ${nom}`,
    ajoutCarteFermer: "Fermer le choix",
    ajoutCarteEpuise: "épuisé",
    ajoutCarteParLot: (n: number) => `par ${n}`,
    photoN: (i: number, n: number) => `Photo ${i} sur ${n}`,
    agrandir: (i: number, n: number) => `Agrandir la photo ${i} sur ${n}`,
    fermerPhotos: "Fermer les photos",
    photoPrecedente: "Photo précédente",
    photoSuivante: "Photo suivante",
    retraitMagasin: "Retrait en magasin",
    /** `rappel` : la boutique confirme par téléphone (réglage) ; d'office, la commande est prête sans attendre d'appel. */
    retraitMagasinTexte: (ville: string, pret: string, rappel = true) => `Gratuit, au magasin de ${ville}. ${pret}${rappel ? " après confirmation" : ""}.`,
    /** Des lieux ouverts au retrait (…_magasins_retrait) : le délai dépend de ce que chaque magasin a du panier. */
    retraitMagasinsTexte: (villes: string, combien: number) =>
      `Gratuit, ${combien > 1 && !villes.includes(" ou à ") ? `dans l'un de nos ${combien} magasins, à ${villes}` : `à ${villes}`}. Le délai se lit à la commande, selon ce que le magasin a en stock.`,
    conseil: "Besoin d'un conseil ?",
    conseilTexte: "Posez votre question sur WhatsApp, on vous répond.",
    conseilLien: "Écrire sur WhatsApp",
    conseilMessage: (piece: string) => `Bonjour, j'ai une question sur « ${piece} ».`,
    livraisonTitre: "Livraison",
  },

  stock: {
    enStock: "En stock",
    rupture: "Rupture",
    /** n <= seuil d'alerte de la variante */
    faible: (n: number) => (n > 1 ? `Plus que ${n}` : "Dernière pièce"),
    /** De la taille ou de la couleur choisie : « Plus que 2 en L », « Dernière pièce en rose poudré ». */
    faibleSur: (n: number, valeur: string) =>
      `${n > 1 ? `Plus que ${n}` : "Dernière pièce"} en ${valeur.replace(/(?<!\p{L})\p{Lu}(?=\p{Ll})/gu, (x) => x.toLowerCase())}`,
    epuise: "Épuisé pour le moment",
    /** Récapitulatif d'une carte : quantité totale toutes déclinaisons */
    disponibles: (n: number) => (n > 1 ? `${nb(n)} pièces disponibles` : "1 pièce disponible"),
  },

  livraison: {
    titre: "Livraison",
    /** frais formaté (déjà en TND) */
    fraisFixes: (frais: string, seuil?: string) =>
      `Toute la Tunisie — frais fixes de ${frais}${seuil ? `, offerts dès ${seuil} d'achat` : ""}.`,
    /** Au tarif par zone, la fourchette réelle (min null : offerte dans une zone). */
    fraisSelonRegion: (min: string | null, max: string, seuil?: string) =>
      `Toute la Tunisie — ${min ? `frais de ${min} à ${max} selon votre région` : `offerte dans certaines régions, jusqu'à ${max} ailleurs`}${seuil ? `, ${min ? "offerts" : "et partout"} dès ${seuil} d'achat` : ""}.`,
    /** Frais fixes à zéro, ou toutes les zones à zéro : rien à payer, nulle part —
     *  sauf le supplément au poids s'il est réglé (offert, lui, dès le seuil). */
    offertePartout: (poids: boolean, seuil?: string) =>
      poids
        ? `Toute la Tunisie — livraison offerte ; seuls les colis lourds paient un supplément selon leur poids${seuil ? `, offert dès ${seuil} d'achat` : ""}.`
        : "Toute la Tunisie — livraison offerte.",
    fraisParZone: (seuil?: string) =>
      `Les frais dépendent de votre région, calculés au moment de la commande${seuil ? ` ; livraison offerte dès ${seuil} d'achat` : ""}.`,
    delai: (min: number, max: number) =>
      min === max
        ? `Livré en ${min} ${min > 1 ? "jours ouvrés" : "jour ouvré"}`
        : `Livré en ${min} à ${max} jours ouvrés`,
    /** Un délai qui ne vaut pas pour tout le pays : pour qui il vaut (lib/delais.ts). */
    delaiPour: (ou: string, min: number, max: number) =>
      `${ou} : livré en ${min === max ? `${min} ${min > 1 ? "jours ouvrés" : "jour ouvré"}` : `${min} à ${max} jours ouvrés`}`,
    ailleurs: "Partout ailleurs",
    toutLePays: "Toute la Tunisie",
    ailleursDemandez: "Pour une autre région, demandez-nous.",
    delaiSelonRegion: "selon la région",
    /** La fenêtre de livraison de la fiche produit (lib/livraison.ts). */
    estimee: (fenetre: string) => `Commandé aujourd'hui, livré ${fenetre}`,
    estimeeAide: "Selon votre région : la date exacte vous est donnée à l'appel de confirmation.",
    supplementPoids: "Un supplément s'ajoute pour les colis lourds, selon leur poids.",
  },

  recherche: {
    titre: "Recherche",
    champAria: "Rechercher un produit",
    placeholder: "Un produit, une marque, une référence…",
    lancer: "Rechercher",
    triPertinence: "Pertinence",
    invite: "Tapez ce que vous cherchez : un type de produit, une marque, une référence.",
    /** Une seule lettre : la recherche en attend deux. */
    tropCourt: "Deux lettres au moins : tapez la suite du mot.",
    resultats: (n: number, q: string) =>
      n > 1
        ? `${nb(n)} pièces trouvées pour « ${q} »`
        : n === 1
          ? `Une pièce trouvée pour « ${q} »`
          : `Aucune pièce trouvée pour « ${q} »`,
    /** Aucune pièce, mais des conseils de la boutique y répondent. */
    resultatsConseils: (n: number, q: string) =>
      `Aucune pièce trouvée pour « ${q} », mais ${n > 1 ? `${n} de nos conseils y répondent` : "un de nos conseils y répond"}`,
    /** Rien pour tous les mots : ce qui est montré, avec moins de mots. */
    resultatsElargis: (n: number, q: string, e: string) =>
      `Rien pour « ${q} » : ${n > 1 ? `${nb(n)} pièces` : "une pièce"} pour « ${e} »`,
    /** Une faute que rien ne rattrape autrement : les noms les plus proches. */
    resultatsProches: (n: number, q: string) =>
      `Rien pour « ${q} ». ${n > 1 ? `Les ${nb(n)} pièces au nom le plus proche` : "La pièce au nom le plus proche"} :`,
    /** « soldes » tapé quand rien n'est en promotion (clients N061). */
    pasDePromotion: "Aucune promotion en ce moment.",
    pasDePromotionTexte: "Le catalogue, au prix du jour, est rangé par rayon.",
    videTexte:
      "Essayez un mot plus court, ou parcourez un rayon.",
    rayonsAria: "Les rayons de la boutique",
    demanderWhatsapp: "La demander sur WhatsApp",
    demandeWhatsapp: (boutique: string, q: string) => `Bonjour ${boutique}, je cherche « ${q} » : l'avez-vous ?`,
    /** La recherche en phrase (réglage catalogue.recherche_phrase). */
    compris: "Compris :",
    reste: (mots: string) => `et « ${mots} » dans le texte`,
    ignores: (mots: string) => `Rien ne correspond à « ${mots} » : voici le reste de ce que vous cherchez.`,
    /** Un prix demandé, et des mots que rien ne porte à ce prix. */
    ignoresPrix: (mots: string) => `Rien pour « ${mots} » à ce prix : voici ce que la boutique a dans ces prix.`,
    rienACePrix: "Rien à ce prix en ce moment. Parcourez un rayon, ou rangez le catalogue par prix.",
    duMoinsCher: "Voir le catalogue, du moins cher au plus cher",
    /** « cadeau », « ramadan » : ce que la boutique a pour cette occasion, ou ses petits prix. */
    occasionRayon: (n: number, q: string, rayon: string) => `Pour « ${q} », voyez le rayon « ${rayon} » : ${n > 1 ? `${nb(n)} pièces` : "une pièce"}`,
    occasionPromo: (n: number, q: string) => `Rien ne porte le nom « ${q} ». ${n > 1 ? `Les ${nb(n)} pièces` : "La pièce"} en promotion en ce moment :`,
    occasionPetitsPrix: (q: string) => `Rien ne porte le nom « ${q} ». Nos petits prix, du moins cher au plus cher :`,
    motPourMot: (q: string) => `Chercher « ${q} » mot pour mot`,
    /** Les suggestions pendant la frappe (components/ChampRecherche.tsx). */
    suggestionsAria: "Suggestions",
    voirTout: (n: number, q: string) => (n > 1 ? `Voir les ${nb(n)} résultats pour « ${q} »` : `Voir le résultat pour « ${q} »`),
    rienPour: (q: string) => `Rien pour « ${q} » : essayez un mot plus court.`,
    annonceSuggestions: (n: number) => (n > 1 ? `${n} suggestions` : n === 1 ? "Une suggestion" : "Aucune suggestion"),
  },

  panne: {
    etiquette: "Un contretemps",
    titre: "Cette page n'a pas pu s'afficher.",
    texte: "Une erreur l'a interrompue ; elle est signalée. Réessayez dans un instant, ou repartez de l'accueil : votre panier vous attend.",
    reessayer: "Réessayer",
    enCours: "Nouvel essai…",
    persiste: "Le problème continue ?",
    ecrire: "Écrivez à la boutique",
    reference: (code: string) => `référence ${code}`,
  },

  /** Ouvrir le colis avant de payer : la réponse de la boutique (réglage livraison.ouvrir_colis, lib/colis.ts). */
  colis: {
    question: "Puis-je ouvrir le colis avant de payer ?",
    ouvrir: "Ouvrir le colis",
    ouvrirTitre: "Ouvrez le colis avant de payer",
    ouvrirTexte: "Devant le livreur. Si l'article ne convient pas, refusez-le : rien n'est dû.",
    ouvrirPhrase: "Vous pouvez ouvrir le colis devant le livreur avant de payer.",
    ouvrirClause: "Il peut ouvrir le colis devant le livreur avant de payer.",
    ouvrirReponse: "Oui. Ouvrez-le devant le livreur, vérifiez l'article, puis payez. S'il ne convient pas, refusez-le : rien n'est dû.",
    fermeTexte: "Vous pouvez refuser le colis sans l'ouvrir : rien n'est dû. Il s'ouvre une fois payé.",
    fermePhrase: "Le colis s'ouvre une fois payé.",
    fermeReponse: (jours: number) =>
      `Non, le colis s'ouvre une fois payé. Vous pouvez le refuser à la remise sans l'ouvrir : rien n'est dû. Une fois reçu, vous avez encore ${jours} jours ouvrables pour changer d'avis et être remboursé.`,
  },

  introuvable: {
    etiquette: "Page introuvable",
    titre: "Cette page n'existe pas.",
    texte:
      "Le lien est peut-être ancien, ou la pièce n'est plus au catalogue. Le catalogue complet et la recherche sont là.",
    chercherMots: (mots: string) => `Chercher « ${mots} »`,
  },

  avis: {
    titre: "Avis clients",
    surCinq: (note: string) => `${note} sur 5`,
    total: (n: number) => `${n} avis`,
    /** Pour un lecteur d'écran, la note d'une carte en une phrase. */
    noteDite: (note: string, n: number) => `Noté ${note} sur 5, ${n} avis`,
    totalVerifies: (n: number) => `${n} avis vérifié${n > 1 ? "s" : ""}`,
    repartition: "Répartition des notes",
    etoilesCourt: (n: number) => `${n} étoile${n > 1 ? "s" : ""}`,
    explication: "Seul un client qui a reçu l'article peut le noter : un avis par client, qu'il peut changer. La boutique peut répondre ; elle ne modifie jamais un avis.",
    achatVerifie: "Achat vérifié",
    reponseBoutique: "Réponse de la boutique",
    vosArticles: "Vos articles : votre avis aide le prochain acheteur",
    noter: "Donner mon avis",
    changer: "Changer mon avis",
    changerDe: (nom: string) => `Changer mon avis sur ${nom}`,
    changePublie: "Votre avis est changé : il paraît sur la fiche d'ici quelques minutes, à la place du premier.",
    changeRelu: "Votre avis est changé : il paraîtra après relecture par la boutique, à la place du premier.",
    signature: (nom: string) => `Il paraîtra signé « ${nom} », sur la fiche de l'article et parfois à l'accueil de la boutique.`,
    statut: { en_attente: "En relecture", publie: "Publié", ecarte: "Non publié" } as Record<string, string>,
    merciPublie: "Merci pour votre avis : il paraît sur la fiche d'ici quelques minutes.",
    merciRelu: "Merci pour votre avis : il paraîtra après relecture par la boutique.",
    noteRequise: "Choisissez une note, de 1 à 5 étoiles.",
    erreur: "L'avis n'a pas pu être envoyé. Réessayez dans un instant.",
    formulaireTitre: (nom: string) => `Votre avis sur ${nom}`,
    votreNote: "Votre note",
    etoiles: (n: number) => `${n} étoile${n > 1 ? "s" : ""}`,
    qualificatif: ["Décevant", "Moyen", "Correct", "Très bien", "Excellent"],
    choisirNote: "Touchez une étoile",
    texte: "Votre avis",
    texteExemple: "La qualité, la taille, la livraison : ce qui aidera le prochain acheteur.",
    envoi: "Envoi…",
    publier: "Publier mon avis",
    publierChange: "Mettre à jour mon avis",
    annuler: "Annuler",
    // Les photos des avis (réglage avis.photos).
    photosClients: (n: number) => `Les photos des clients (${n})`,
    photoDe: (auteur: string) => (auteur ? `Photo envoyée par ${auteur}` : "Photo d'un client"),
    agrandirPhoto: (auteur: string, i: number, n: number) => `Agrandir la photo ${i} sur ${n}${auteur ? `, envoyée par ${auteur}` : ""}`,
    visionneuse: "Les photos des clients",
    photosTitre: "Vos photos",
    photosAide: (n: number) => `facultatif, ${n} au plus : l'article reçu, porté ou utilisé`,
    ajouterPhoto: "Ajouter une photo",
    photoChoisie: (i: number) => `Photo ${i}, choisie`,
    retirerPhoto: (i: number) => `Retirer la photo ${i}`,
    merciPhotos: (n: number) => `Avec ${n} photo${n > 1 ? "s" : ""}.`,
    photoRatee: (raison: string) => `Une photo n'a pas suivi : ${raison}`,
    photosErreur: "l'envoi a échoué.",
    // La liste de la fiche : ses filtres, sa suite (migration 62).
    photosClientsCourt: (n: number) => `${n} photo${n > 1 ? "s" : ""} de clients`,
    filtres: "Filtrer les avis",
    filtreTous: "Tous",
    filtrePhotos: "Avec photos",
    filtreNote: (n: number) => `${n} étoile${n > 1 ? "s" : ""}`,
    filtrerNote: (n: number, c: number) => `Afficher ${c > 1 ? `les ${c} avis` : "l'avis"} à ${n} étoile${n > 1 ? "s" : ""}`,
    resultat: (filtre: string, n: number) =>
      filtre === "tous" ? `${n} avis` : filtre === "photos" ? `${n} avis avec photos` : `${n} avis à ${filtre} étoile${Number(filtre) > 1 ? "s" : ""}`,
    lus: (n: number, total: number) => `${nb(n)} sur ${nb(total)}`,
    voirPlus: (k: number) => `Voir ${k} avis de plus`,
    ajoutes: (k: number) => `${k} avis de plus.`,
    chargement: "Chargement des avis…",
    erreurListe: "Les avis n'ont pas pu être chargés.",
    reessayer: "Réessayer",
  },

  /** Les pixels publicitaires et leur consentement (migration 63). */
  pixels: {
    titre: "Vos visites et nos publicités",
    plateformes: (meta: boolean, tiktok: boolean) =>
      meta && tiktok ? "Facebook, Instagram et TikTok" : meta ? "Facebook et Instagram" : "TikTok",
    texte: (nom: string, plateformes: string) =>
      `${nom} aimerait mesurer ses publicités sur ${plateformes}. Avec votre accord seulement, elles reçoivent vos visites et vos commandes ici, et déposent leurs cookies.`,
    enSavoirPlus: "En savoir plus",
    refuser: "Refuser",
    accepter: "Accepter",
    actuelAccepte: "Aujourd'hui : accepté.",
    actuelRefuse: "Aujourd'hui : refusé.",
    lienPied: "Cookies publicitaires",
  },

  /** « Partager » sur la fiche (réglage vitrine.partage). */
  partage: {
    bouton: "Partager",
    boutonAria: (nom: string) => `Partager : ${nom}`,
    whatsapp: "WhatsApp",
    facebook: "Facebook",
    copier: "Copier le lien",
    copie: "Lien copié",
    message: (nom: string, boutique: string) => `${nom}, ${chezBoutique(boutique)} :`,
  },

  /** La lettre d'information, au pied de page (réglage vitrine.lettre). */
  lettre: {
    titre: "La lettre",
    accroche: "Les nouveautés et les arrivages, dans votre boîte.",
    champ: "Votre adresse e-mail",
    /** Le nom du champ pour un lecteur d'écran (distinct de celui de la connexion). */
    champNom: "Votre e-mail, pour recevoir la lettre",
    bouton: "S'inscrire",
    envoi: "Envoi…",
    /** La phrase cochée : la base la garde telle quelle, preuve de l'accord. */
    consentement: (boutique: string) =>
      `J'accepte de recevoir la lettre ${deNom(boutique)} par e-mail. Je peux me désinscrire à tout moment, d'un clic.`,
    donnees: "Vos données",
    illisible: "Cette adresse e-mail est illisible : vérifiez-la.",
    cochez: "Cochez la case pour accepter de recevoir la lettre.",
    attente: (email: string) => `Presque fini : ouvrez l'e-mail envoyé à ${email} et confirmez. Rien ne vous sera envoyé avant.`,
    erreur: "L'inscription n'a pas pu partir. Réessayez dans un instant.",
    indisponible: "L'inscription est momentanément indisponible. Réessayez plus tard.",
    robot: "La vérification anti-robots n'a pas abouti : rechargez la page et réessayez.",
    page: {
      confirmerTitre: "Confirmez votre inscription",
      confirmerTexte: (boutique: string) => `Un geste encore : confirmez, et la lettre ${deNom(boutique)} vous arrivera.`,
      confirmer: "Confirmer mon inscription",
      desinscrireTitre: "Vous désinscrire",
      desinscrireTexte: (boutique: string) => `Vous ne recevrez plus la lettre ${deNom(boutique)}, et votre adresse sera effacée.`,
      desinscrire: "Me désinscrire",
      inscritTitre: "C'est confirmé",
      inscritTexte: (boutique: string) => `Bienvenue : la prochaine lettre ${deNom(boutique)} sera pour vous. Chaque lettre porte le lien pour vous désinscrire.`,
      dejaTitre: "Vous êtes déjà inscrit",
      dejaTexte: "Rien à faire : votre inscription est confirmée.",
      desinscritTitre: "Vous êtes désinscrit",
      desinscritTexte: "Votre adresse est effacée : vous ne recevrez plus rien.",
      expireTitre: "Ce lien a expiré",
      expireTexte: "Il valait sept jours. Inscrivez-vous de nouveau, au pied de n'importe quelle page.",
      inconnuTitre: "Ce lien ne sert plus",
      inconnuTexte: "Vous êtes peut-être déjà désinscrit, ou un lien plus récent l'a remplacé.",
      retour: "Retour à la boutique",
      sortie: "Je ne veux plus la recevoir",
    },
  },

  /** « Souvent achetés ensemble » (réglage catalogue.achetes_ensemble). */
  ensemble: {
    titre: "Souvent achetés ensemble",
    chapo: "D'après les commandes de la boutique : ce que les clients prennent avec cette pièce.",
    panierTitre: "Souvent achetés avec votre panier",
    ajouter: "Ajouter",
    ajouterNom: (nom: string, n: number) => (n > 1 ? `Ajouter ${nom} au panier, par ${n}` : `Ajouter ${nom} au panier`),
    ajoute: "Ajouté",
    ajouteAnnonce: (nom: string) => `${nom} : ajouté au panier.`,
    choisir: (nom: string) => `Choisir la taille ou la couleur de ${nom}`,
  },

  /** Les packs (module promotions ; « lots » dans la base) : un prix pour un ensemble de produits. */
  lots: {
    titre: "En pack",
    chapo: "Ces pièces ensemble, à un prix : le panier l'applique dès qu'il les réunit.",
    auLieuDe: "au lieu de",
    economie: (montant: string) => `Vous économisez ${montant}.`,
    ajouter: "Ajouter le pack au panier",
    ajoute: "Le pack est dans votre panier",
    ajouteAnnonce: (nom: string) => `${nom} : le pack est dans votre panier.`,
    /** La confirmation d'ajout, sous le prix du pack. */
    contenu: (n: number) => `Le pack · ${n} articles`,
    choisir: (nom: string) => `Taille ou couleur — ${nom}`,
    choisirOption: "Choisir…",
    /** Une pièce sans stock : le pack ne la prend pas, même si sa fiche la propose en
     *  précommande (« épuisée » contredisait la fiche, revue de Luna). */
    epuisee: "pas en stock pour le pack",
    epuise: "Une pièce du pack n'est plus en stock.",
    ligne: (nom: string, fois: number) => (fois > 1 ? `Pack « ${nom} » × ${fois}` : `Pack « ${nom} »`),
    /** Le tiroir : un pack entamé, ce qui manque pour l'avoir. */
    completer: (nom: string) => `Complétez le pack « ${nom} »`,
    completerTexte: (prix: string, economie: string) => `${prix} les pièces ensemble : vous économisez ${economie}.`,
    voir: (nom: string) => `Voir ${nom}`,
  },

  vus: {
    titre: "Vus récemment",
    effacer: "Effacer",
    effacerAria: "Effacer les produits vus récemment",
  },

  /** Le nombre tapé qu'on ne peut pas commander tel quel (lib/quantite.ts). */
  quantite: {
    entier: (n: number) => `En pièces entières : ${n}.`,
    minimum: (n: number) => (n > 1 ? `Se commande par ${n} au moins.` : "Une pièce au moins."),
    maximum: (n: number) => (n >= 999 ? `Au plus ${n} pièces par article.` : `Il n'en reste que\u00a0${n}.`),
    /** Au panier : zéro ne retire pas l'article, un bouton est là pour cela. */
    zeroAuPanier: "Une pièce au moins. Pour l'enlever, touchez « Retirer ».",
  },

  panier: {
    palierApplique: (n: number, prix: string) => `${n} pour ${prix}`,
    titre: "Votre panier",
    ouvrir: (n: number) => (n > 0 ? `Panier, ${n} ${n > 1 ? "articles" : "article"}` : "Panier, vide"),
    vide: "Votre panier est vide.",
    videTexte: "Les pièces que vous ajoutez se retrouvent ici.",
    retirer: (libelle: string) => `Retirer ${libelle}`,
    retirerCourt: "Retirer",
    quantiteDe: (libelle: string) => `Quantité : ${libelle}`,
    retiree: (libelle: string) => `Retiré du panier : ${libelle}.`,
    annuler: "Annuler",
    annulerRetrait: (libelle: string) => `Annuler : remettre ${libelle} au panier`,
    parMinimum: (n: number) => `Par ${n} au moins`,
    total: "Total des articles",
    horsLivraison: "Livraison en sus, réglée à la remise.",
    /** Le seuil de la livraison offerte atteint : le pied le dit comme la jauge. */
    livraisonComprise: "Livraison offerte.",
    continuer: "Continuer mes achats",
    /** L'adresse /panier : le tiroir s'y ouvre ; derrière, le panier en lecture. */
    pageChapo: "Vos pièces, prêtes à commander. Le total, livraison comprise, s'affiche à la commande.",
    modifier: "Modifier les quantités",
    voirCatalogue: "Voir le catalogue",
    quantiteCourte: (n: number) => `Quantité : ${n}`,
    fermer: "Fermer le panier",
    ajoute: "Ajouté au panier",
    /** La confirmation légère qui suit un ajout (au lieu du tiroir). */
    voir: (n: number) => `Voir le panier (${n})`,
    fermerConfirmation: "Fermer la confirmation",
    /** Le total d'abord, puis son détail : « 318,000 TND · 2 × 159,000 TND »
     *  (« × 2 » seul se lisait « deux fois 318 »). */
    quantiteFois: (n: number, unite: string) => `${n} × ${unite}`,
    titreCompte: (n: number) => `Panier (${n})`,
    resteAvantGratuite: (montant: string) => `Plus que ${montant} pour la livraison offerte.`,
    gratuiteAtteinte: "La livraison vous est offerte.",
    /** Plus que ce qui reste (components/ManquesPanier.tsx). */
    pasAutant: "Il n'en reste pas autant : baissez la quantité.",
    /** Le prix a changé depuis qu'on l'a vu dans ce panier : les deux prix, et rien sur la cause. */
    prixChange: (avant: string, maintenant: string) => `Cet article était à ${avant}, il est à ${maintenant}.`,
    /** « Commander à nouveau » quand le stock ne suit pas. */
    moinsQuAvant: (avant: number, reste: number) => `Vous en aviez pris ${nb(avant)}, il en reste ${nb(reste)}.`,
    ramenerDe: (libelle: string, n: number) => `Ramener à ${n} : ${libelle}`,
    aAjuster: (n: number) => (n > 1 ? "Des articles dépassent ce qui reste : ajustez-les ci-dessus." : "Un article dépasse ce qui reste : ajustez-le ci-dessus."),
    commander: "Commander",
  },

  /** Le tunnel de commande (paiement à la livraison) et sa page de fin. Les
   *  frais, délais, zones et montants arrivent en paramètre : ils viennent
   *  de la base (devis_commande, commande_suivie). */
  connexion: {
    robot: "La vérification anti-robots n'a pas abouti : rechargez la page et réessayez.",
    /** Trop de codes par e-mail demandés depuis une même connexion dans l'heure (compte.max_codes_par_visiteur). */
    tropDeCodes: "Trop de codes demandés depuis cette connexion : réessayez dans une heure, ou appelez la boutique.",
    canaux: "Recevoir le code par",
    parSms: "SMS",
    parEmail: "E-mail",
    email: "Adresse e-mail",
    emailExemple: "vous@exemple.tn",
    vouliezVous: "Vouliez-vous dire",
    emailInvalide: "Adresse e-mail illisible, par exemple leila@exemple.tn.",
    aideEmail: "Un code vous est envoyé à cette adresse. Elle vous sert ensuite de compte dans cette boutique, sans mot de passe.",
    codeEnvoyeEmail: (email: string) => `Code envoyé à ${email}. Il n'arrive pas ? Regardez dans les courriers indésirables.`,
    codeEmail: "Code reçu par e-mail",
    modifierEmail: "Modifier l'e-mail",
    codeIncorrectEmail: "Code incorrect ou expiré. Vérifiez l'e-mail, ou demandez un nouveau code.",
    /** Dit après le code faux, dès qu'il ne reste plus que trois essais. */
    essaisRestants: (n: number) => (n === 1 ? "Dernier essai avec ce code." : `Encore ${n} essais avec ce code.`),
    codeEpuise: "Trop de codes faux. Demandez un nouveau code : celui-ci ne peut plus être essayé ici.",
    tropDEssais: "Trop d'essais depuis cette connexion. Attendez cinq minutes, puis réessayez.",
    verificationEchec: "Le code n'a pas pu être vérifié. Regardez votre connexion internet, puis réessayez.",
    emailEchec: "L'e-mail n'a pas pu partir. Réessayez dans un instant.",
    connecteEmail: (email: string) => `E-mail confirmé : ${email}`,
    changerEmail: "Changer d'e-mail",
    aConfirmer: (v: Verification) =>
      v === "sms"
        ? "Confirmez votre numéro avec le code reçu par SMS."
        : v === "email"
          ? "Confirmez votre adresse e-mail avec le code reçu."
          : "Confirmez votre numéro ou votre adresse e-mail avec le code reçu.",
    telephoneAideEmail: "Le livreur vous appelle sur ce numéro. La boutique le confirme d'un appel avant l'envoi.",
    telephoneDemande: "Votre numéro de téléphone",
    telephoneDemandeAide: "La boutique vous rappelle sur ce numéro. Il ne sert qu'à cela.",
    reconnexion: (v: Verification) =>
      v === "sms" ? "Votre session a expiré. Confirmez de nouveau votre numéro." : "Votre session a expiré. Reconnectez-vous avec un nouveau code.",
  },

  commande: {
    /** Le carnet d'adresses du compte, au-dessus des champs de livraison. */
    carnet: "Livrer à une adresse enregistrée",
    palier: (n: number) => `Prix par ${n}`,
    lot: (nom: string) => `Pack « ${nom} »`,
    titre: "Commande",
    rassurance: "Vous ne payez rien en ligne : vous réglez au livreur, à la remise du colis.",
    rassuranceRetrait: "Vous ne payez rien en ligne : vous réglez au livreur, ou au comptoir du magasin.",
    rassuranceKonnect: "Payez en ligne par carte ou e-dinar, ou au livreur, à la remise du colis.",
    rassuranceKonnectRetrait: "Payez en ligne par carte ou e-dinar, au livreur, ou au comptoir du magasin.",
    rassuranceKonnectSeul: "Vous payez en ligne, par carte ou e-dinar, sur la page sécurisée de Konnect.",
    retourPanier: "Modifier le panier",
    panierVide: "Votre panier est vide.",
    panierVideTexte: "Ajoutez des articles avant de commander.",
    dejaPasseeAvant: "Votre commande",
    dejaPasseeApres: "est enregistrée.",
    dejaPasseeTexte: "Votre panier est devenu cette commande : il n'y a rien à renvoyer.",
    dejaPasseeRevoir: "Revoir ma commande",
    // La réponse perdue, la commande retrouvée au retour (components/CommandeRetrouvee.tsx).
    retrouveeAvant: "Votre commande",
    retrouveeApres: "est bien enregistrée : il n'y a rien à renvoyer.",
    expressChapo: "Cet article seul, payé à la livraison : votre panier n'est pas touché.",
    expressChapoEnLigne: "Cet article seul : votre panier n'est pas touché.",
    expressIndisponible: "Cet article ne peut pas être commandé pour l'instant.",
    expressRetour: "Revenir au catalogue",
    fermee: "La commande en ligne n'est pas ouverte dans cette boutique pour le moment.",

    etapeCoordonnees: "Vos coordonnées",
    etapeLivraison: "Livraison",
    etapePaiement: "Paiement",
    facultatif: "facultatif",

    telephone: "Téléphone",
    indicatif: "+216",
    telephoneAide: "Le livreur vous appelle sur ce numéro.",
    /** À retirer au magasin : personne ne livre (bêta, Hajer H029). */
    telephoneAideBoutique: "La boutique vous appelle sur ce numéro.",
    /** Connecté, dans une boutique qui ne demande pas de compte. */
    reconnu: "Votre compte est reconnu : vos coordonnées sont déjà remplies.",
    autreNumero: (compte: string) => `Ce n'est pas le numéro de votre compte, le ${compte.replaceAll(" ", "\u00a0")}. Si c'est voulu, continuez.`,
    reprendreNumero: "Mettre celui de mon compte",
    telephoneAideCompte: "Un code vous est envoyé par SMS pour confirmer ce numéro. Il vous sert ensuite de compte dans cette boutique.",
    recevoirCode: "Recevoir le code",
    envoiCode: "Envoi du code",
    codeEnvoye: (telephone: string) => `Code envoyé au ${telephone}.`,
    code: "Code reçu par SMS",
    valider: "Valider",
    verification: "Vérification",
    renvoyer: "Renvoyer le code",
    renvoyerDans: (secondes: number) => `Nouveau code possible dans ${secondes} s`,
    modifierNumero: "Modifier le numéro",
    connecte: (telephone: string) => `Numéro confirmé : ${telephone}`,
    changerNumero: "Changer de numéro",
    codeIncorrect: "Code incorrect ou expiré. Vérifiez le SMS, ou demandez un nouveau code.",
    codeAttendu: (chiffres: number) => `Saisissez les ${chiffres} chiffres du code.`,
    telephoneInvalide: "Numéro tunisien à 8 chiffres attendu, par exemple 20 123 456.",
    telephoneFixe: "Un numéro fixe ne reçoit pas de SMS : donnez votre numéro de portable.",
    smsTropTot: "Un code vient de partir. Patientez un peu avant d'en demander un autre.",
    smsEchec: "Le SMS n'a pas pu partir. Réessayez dans un instant.",

    nom: "Nom et prénom",
    nomInvalide: "Indiquez le nom de la personne qui reçoit le colis.",
    adresse: "Adresse",
    adresseAide: "Rue et numéro, immeuble, étage.",
    adresseInvalide: "Indiquez l'adresse de livraison.",
    complement: "Complément d'adresse",
    ville: "Ville ou délégation",
    villeInvalide: "Indiquez la ville ou la délégation.",
    gouvernorat: "Gouvernorat",
    choisirGouvernorat: "Choisir le gouvernorat",
    gouvernoratInvalide: "Choisissez le gouvernorat : il décide des frais de livraison.",
    gouvernoratInvalideUnique: "Choisissez le gouvernorat : le livreur en a besoin.",
    codePostal: "Code postal",
    codePostalInvalide: "Le code postal compte 4 chiffres.",
    /** Le gouvernorat de l'adresse ; le nom de la zone (« Reste de la Tunisie ») est celui que la boutique lui donne pour elle. */
    livraisonVers: (gouvernorat: string) => `Livraison vers ${gouvernorat}`,
    modeLivraison: "Mode de livraison",
    modeDomicile: "Livraison à domicile",
    modeDomicileTexte: "Partout en Tunisie. Les frais dépendent du gouvernorat.",
    /** Un seul tarif de livraison : parler de gouvernorat faisait craindre un autre prix (alpha, N057). */
    modeDomicileUnique: "Partout en Tunisie, au même tarif.",
    modeDomicileDevis: (frais: string | null) =>
      frais ? `Partout en Tunisie, pour ${frais} : les frais convenus au devis.` : "Partout en Tunisie. Livraison offerte, comme convenu au devis.",
    modeRetrait: "Retrait en magasin",
    /** Le lieu d'abord, plus gros que « Gratuit », qui l'attirait (bêta, Hajer H036). */
    modeRetraitA: (ville: string) => `Retrait au magasin ${deNom(ville)}`,
    modeRetraitTexte: (pret: string) => `Vous venez la chercher. ${pret}.`,
    modeRetraitChoix: (villes: string) => `Vous venez la chercher, à ${villes}.`,
    choisirMagasin: "Choisissez le magasin où vous viendrez.",
    /** Ce que ce magasin a du panier, et quand : « 1 article à faire venir : prête sous 2 jours ». */
    pretIci: (aFaireVenir: number, pret: string) =>
      `${aFaireVenir ? `${aFaireVenir} article${aFaireVenir > 1 ? "s" : ""} à faire venir` : "Tout est sur place"} : ${pret.charAt(0).toLowerCase()}${pret.slice(1)}`,
    retraitChez: (magasin: string) => `Retrait · ${magasin}`,
    gratuit: "Gratuit",
    pretSous: (heures: number) =>
      heures >= 48 && heures % 24 === 0 ? `Prête sous ${heures / 24} jours` : `Prête sous ${heures} heure${heures > 1 ? "s" : ""}`,
    retraitOu: "Où retirer votre commande",
    retraitSuite: "La boutique vous appelle pour confirmer, puis prépare la commande : elle vous attend au comptoir, à votre nom.",
    nomRetraitInvalide: "Indiquez le nom de la personne qui vient retirer la commande.",
    retraitIndisponible: "Le retrait en magasin n'est plus proposé. Choisissez la livraison à domicile.",
    delai: (min: number, max: number) =>
      min === max ? `${min} ${min > 1 ? "jours ouvrés" : "jour ouvré"}` : `${min} à ${max} jours ouvrés`,

    cod: "Paiement à la livraison",
    codTexte: "En espèces, à la remise du colis. Aucune carte n'est demandée.",
    codRetrait: "Paiement au retrait",
    codTexteRetrait: "En espèces, au comptoir, quand vous retirez la commande. Aucune carte n'est demandée.",
    konnect: "Payer en ligne",
    konnectTexte: "Carte bancaire, e-dinar ou portefeuille, sur la page sécurisée de Konnect. Vous y allez après avoir validé.",
    konnectVers: "Vers la page de paiement…",
    confirmerEtPayer: "Confirmer et payer en ligne",
    // La page de fin : le paiement en ligne (migration …_konnect).
    paiementRecu: (montant: string) => `Votre paiement de ${montant} est reçu. Rien à régler à la livraison.`,
    paiementRecuRetrait: (montant: string) => `Votre paiement de ${montant} est reçu. Rien à régler au comptoir.`,
    paiementAttente: "Konnect n'a pas encore confirmé votre paiement. S'il est fait, cette page le dira dans un instant.",
    paiementEchoue: "Le paiement n'a pas abouti : aucun montant n'a été prélevé. Vous pouvez réessayer.",
    paiementIndisponible: "Le paiement en ligne n'a pas répondu : votre commande est bien passée, à payer à la livraison.",
    paiementIndisponibleRetrait: "Le paiement en ligne n'a pas répondu : votre commande est bien passée, à payer au magasin en la retirant.",
    /** Partie sans que le paiement en ligne soit arrivé : rien à réessayer d'ici. */
    paiementNonAbouti: "Le paiement en ligne n'a pas abouti. La boutique vous dit comment régler votre commande.",
    paiementIndisponibleSeul: "Le paiement en ligne n'a pas répondu : votre commande est gardée, réessayez dans un instant.",
    payerMaintenant: "Payer maintenant",
    reessayerPaiement: "Réessayer le paiement",
    payerALaLivraison: "Payer à la livraison à la place",
    payerAuRetrait: "Payer au retrait à la place",
    suitePaiement: "Le paiement en ligne",
    suitePayee: "Payée en ligne",
    suitePayeeFaite: (montant: string) => `${montant} réglés en ligne, par Konnect.`,
    paiementALaLivraisonNote: (montant: string) => `C'est noté : vous réglerez ${montant} au livreur, à la remise du colis.`,
    paiementAuRetraitNote: (montant: string) => `C'est noté : vous réglerez ${montant} au comptoir, en retirant votre commande.`,
    suiteRemise: "Livraison",
    suiteRemiseRetrait: "Retrait au magasin",
    suitePayeeTexte: "Rien à régler au livreur : il vous remet simplement le colis.",
    suitePayeeTexteRetrait: "Rien à régler au comptoir : donnez votre nom en la retirant.",
    appelConfirmation: "Avant l'expédition, la boutique vous appelle pour confirmer la commande.",
    appelConfirmationRetrait: "Avant de préparer la commande, la boutique vous appelle pour la confirmer.",
    note: "Une précision pour la livraison",
    noteAide: "Horaires, point de repère, code de l'immeuble.",
    noteRetrait: "Une précision pour la boutique",
    noteRetraitAide: "Qui vient la retirer, et quand.",
    // Page merci et compte : ce qu'il a écrit lui revient (alpha, clients N078). Jamais au suivi par numéro.
    votrePrecision: "Votre précision",
    votrePrecisionLue: "La boutique la lit avec votre commande.",
    donnees: "Vos coordonnées servent uniquement à préparer et livrer vos commandes.",
    // La phrase de la case reste sans lien (au doigt, toucher la phrase coche la case) ; les
    // deux textes se lisent juste dessous.
    conditionsAccepte: "J'ai lu et j'accepte les conditions de vente et la politique de confidentialité.",
    conditionsLire: "Les lire :",
    conditionsLien: "conditions de vente",
    confidentialiteLien: "confidentialité",
    conditionsManquantes: "Cochez cette case pour confirmer la commande.",
    conditionsRequises: "Dernière étape : acceptez les conditions de vente, en bas du formulaire.",
    retractation: (jours: number) => `Vous pouvez vous rétracter dans les ${jours} jours ouvrables qui suivent la réception.`,

    recapitulatif: "Récapitulatif",
    afficherRecap: "Afficher le récapitulatif",
    masquerRecap: "Masquer le récapitulatif",
    sousTotal: "Sous-total",
    livraison: "Livraison",
    livraisonOfferte: "Offerte",
    selonGouvernorat: "Selon le gouvernorat",
    supplementPoids: (poids: string) => `dont supplément poids (${poids})`,
    total: "Total",
    ttc: "TTC",
    quantite: (n: number) => `Quantité : ${n}`,
    indisponible: "N'est plus disponible.",
    reste: (n: number) => `Il n'en reste que\u00a0${n}.`,
    sousMinimum: (n: number) => `Se commande par ${n} au moins.`,
    ajuster: (n: number) => `Passer à ${n}`,
    ramener: (n: number) => `Ramener à ${n}`,
    retirer: "Retirer",
    calcul: "Calcul du total",

    confirmer: "Confirmer la commande",
    envoi: "Envoi de la commande",
    /** Une saisie qui étonne (lib/saisie-douteuse.ts) : demandée une seconde fois, jamais refusée. */
    nomDoute: "C'est bien votre nom ?",
    nomDouteAide: "Le livreur vous demandera à ce nom.",
    adresseDoute: "Le livreur trouvera-t-il avec cette adresse ?",
    adresseDouteAide: "Une rue, un immeuble ou un repère l'aide.",
    /** « Kairouan » avec le gouvernorat de Tunis (clients N055). */
    villeAilleurs: (ville: string, choisi: string) => `« ${ville} » n'est pas dans le gouvernorat ${choisi.startsWith("Le ") ? `du ${choisi.slice(3)}` : deNom(choisi)}.`,
    villeChoisir: (bon: string) => `Choisir ${bon}`,
    /** Envoyée quand même : la question se pose une fois (clients N082). */
    villeAilleursAide: "Les frais et le livreur en dépendent.",
    villeGarder: (choisi: string) => `Garder ${choisi}`,
    douteCorriger: "Corriger",
    douteGarder: "Oui, c'est bien ça",
    aCorriger: "Quelques informations manquent : elles sont signalées ci-dessous.",
    horsLigne: "La connexion a été coupée. Réessayez : votre commande ne sera pas passée deux fois.",
    totalChange: "Un prix ou un frais a changé. Vérifiez le nouveau total, puis confirmez.",
    relancePaniers: "Si vous ne finissez pas votre commande, la boutique pourra vous écrire une fois pour vous la rappeler.",
    stockChange: "Un article n'est plus disponible dans la quantité demandée. Ajustez le récapitulatif.",
    /** Le refus nomme l'article, et se corrige sur place (« Ramener à 8 »). */
    manqueReste: (article: string, n: number) => `${article} : il n'en reste que\u00a0${n}.`,
    manqueRien: (article: string) => `${article} : plus disponible.`,
    manquePasAutant: (article: string) => `${article} : il n'en reste pas autant, baissez la quantité.`,
    toutIndisponible: (n: number) => (n > 1 ? "Ces articles ne sont plus disponibles" : "Cet article n'est plus disponible"),
    toutIndisponibleTexte: (n: number) =>
      n > 1
        ? "Épuisés ou retirés de la boutique depuis que vous les avez ajoutés : il n'y a rien à commander pour l'instant. Leur fiche dit s'ils reviennent."
        : "Épuisé ou retiré de la boutique depuis que vous l'avez ajouté : il n'y a rien à commander pour l'instant. Sa fiche dit s'il revient.",
    retirerTout: (n: number) => (n > 1 ? "Les retirer du panier" : "Le retirer du panier"),
    minimumNonAtteint: "Un article se commande par lot : sa quantité est sous le minimum. Ajustez le récapitulatif.",
    enAttente: "Ce numéro a déjà des commandes en attente de confirmation. La boutique vous appelle ; vous pourrez commander de nouveau ensuite.",
    bloque: "Ce numéro ne peut pas commander en ligne. Contactez la boutique.",
    /** L'anti-robots (Turnstile, quand la plateforme a ses clés) n'a pas reconnu l'acheteur. */
    robot: "La vérification anti-robots n'a pas abouti : rechargez la page et réessayez, ou appelez la boutique.",
    erreur: "La commande n'a pas pu être passée. Réessayez dans un instant.",

    merciMeta: "Votre commande",
    merciEtiquette: "Commande reçue",
    merciEtiquetteConfirmee: "Commande confirmée",
    merciTitre: (prenom: string) => `Merci, ${prenom}.`,
    merciNumero: (numero: string) => `Votre commande ${numero} est enregistrée.`,
    laSuite: "La suite",
    /** Rouverte une fois la commande finie : ni « merci », ni « la suite » (lib/page-de-fin.ts). */
    finAnnulee: "Votre commande est annulée",
    finNonLivree: "Votre commande n'a pas été livrée",
    finNonRetiree: "Votre commande n'a pas été retirée",
    finNumero: (numero: string, jour: string) => `Commande ${numero}, passée le ${jour}.`,
    ouElleEnEst: "Où elle en est",
    relire: "Voir ma commande",
    suiteRecue: "Reçue",
    suiteRecueTexte: "La boutique a votre commande et votre adresse.",
    suiteRecueTexteRetrait: "La boutique a votre commande.",
    suiteAppel: "Appel de confirmation",
    suiteAppelTexte: (telephone: string) => `La boutique vous appelle au ${telephone} avant de préparer le colis.`,
    suiteAppelTexteRetrait: (telephone: string) => `La boutique vous appelle au ${telephone} avant de préparer la commande.`,
    suiteExpedition: "Expédition",
    suiteExpeditionTexte: (delai?: string) =>
      delai ? `Le colis part après confirmation : comptez ${delai}.` : "Le colis part après confirmation.",
    /** Déjà confirmée (d'office) : rien n'attend d'appel. */
    suiteExpeditionTexteConfirmee: (delai?: string) =>
      delai ? `La boutique prépare votre colis : comptez ${delai}.` : "La boutique prépare votre colis.",
    /** Une précommande : le colis attend l'arrivage, le délai court ensuite. */
    suiteExpeditionTexteArrivage: (delai?: string) =>
      delai ? `Le colis part à l'arrivage : comptez ensuite ${delai}.` : "Le colis part à l'arrivage.",
    // Un client professionnel règle la boutique par chèque ou virement, à une échéance : rien au livreur ni au comptoir.
    reglementConvenu: "Règlement convenu avec la boutique",
    reglementConvenuTexte: (comment: string, retrait: boolean) => `Vous réglez ${comment}. Rien à payer ${retrait ? "au comptoir" : "au livreur"}.`,
    suiteReglement: "Règlement",
    suiteReglementTexte: (montant: string, comment: string) => `Vous réglez ${montant} à la boutique, ${comment}.`,
    suiteLivraison: "Livraison et paiement",
    suiteLivraisonTexte: (montant: string, colis?: string | null) => `Vous réglez ${montant} en espèces au livreur. ${colis ? `${colis} ` : ""}Vous pouvez refuser le colis à la remise.`,
    livreeA: "Livraison à",
    coordonneesMasquees: "Par discrétion, votre adresse et votre téléphone ne s'affichent plus ici un jour après la commande. Vous les retrouvez dans votre compte.",
    aRetirerA: "À retirer au magasin",
    suitePreparation: "Préparation",
    suitePreparationTexte: (pret: string) => `La boutique prépare la commande après confirmation. ${pret}.`,
    suitePreparationTexteConfirmee: (pret: string) => `La boutique prépare votre commande. ${pret}.`,
    suitePreparationTexteArrivage: (pret: string) => `La boutique prépare la commande dès l'arrivage. ${pret}.`,
    suiteRetrait: "Retrait et paiement",
    suiteRetraitTexte: (montant: string) => `Au comptoir, à votre nom : vous réglez ${montant} en espèces en la retirant.`,
    /** Un avoir (ou un code) a tout pris : pas « 0,000 TND en espèces » (alpha, clients N059). */
    rienAPayer: "Rien à payer : votre code couvre toute la commande.",
    suiteRetraitRien: "Au comptoir, à votre nom : rien à payer, tout est réglé.",
    suiteLivraisonRien: "Rien à payer au livreur, tout est réglé. Vous pouvez refuser le colis à la remise.",
    articles: "Articles",
    continuer: "Continuer mes achats",
    ajouterArticle: "Ajouter un article",
    /** Commandée sans compte : comment la suivre ensuite. */
    suivreInvite: (telephone: string) => `Pour la suivre, ouvrez « Mes commandes » et connectez-vous avec le ${telephone} : un code vous arrive par SMS.`,
    aucune: "Aucune commande récente sur ce navigateur.",
    aucuneTexte: "Si vous venez de commander, la boutique vous appelle pour la confirmer.",
    statut: {
      a_arbitrer: "À vérifier par la boutique",
      recue: "Reçue, en attente d'appel",
      confirmee: "Confirmée",
      expediee: "Expédiée",
      livree: "Livrée",
      refusee: "Refusée à la livraison",
      annulee: "Annulée",
    } as Record<string, string>,
    /** Les étapes qui changent de nom pour une commande à retirer. */
    statutRetrait: {
      expediee: "Prête au retrait",
      livree: "Retirée",
      refusee: "Non retirée",
    } as Record<string, string>,
  },

  /** Les codes promo (module promotions), au tunnel et sur la page de fin. */
  facture: {
    demander: "Je veux une facture au nom d'une société",
    demanderAide: "La raison sociale et le matricule fiscal paraîtront sur la facture.",
    raison: "Raison sociale",
    raisonInvalide: "La raison sociale de la société, telle qu'elle doit paraître sur la facture.",
    matricule: "Matricule fiscal",
    matriculeAide: "Par exemple 1234567A/M/000.",
    /** La société du compte pro, reprise (N032). */
    reprise: "Reprise de votre compte professionnel. Vous pouvez la changer pour cette commande.",
    matriculeInvalide: "Le matricule fiscal : sept chiffres et une lettre, puis le reste (1234567A/M/000).",
    identique: "Adresse de facturation : la même que celle de la livraison",
    adresse: "Adresse de facturation",
    auNomDe: "Facture au nom de",
    matriculeCourt: (m: string) => `MF ${m}`,
  },

  promo: {
    ouvrir: { promo: "Vous avez un code promo ?", avoir: "Vous avez un avoir ?", deux: "Vous avez un code promo ou un avoir ?" },
    libelle: { promo: "Code promo", avoir: "Le code de votre avoir", deux: "Code promo ou avoir" },
    appliquer: "Appliquer",
    verification: "Vérification du code",
    retirer: "Retirer le code",
    retirerCourt: "Retirer",
    ligne: (code: string) => `Code ${code}`,
    ligneAvoir: "Payé avec votre avoir",
    offre: (type: string | null, valeur: number | null, montant: (m: number) => string) =>
      type === "pourcentage" ? `−${valeur} %` : type === "montant" ? `−${montant(valeur ?? 0)}` : "Livraison offerte",
    economie: (montant: string) => `Vous économisez ${montant}.`,
    /** Un montant fixe : il se lit déjà sur la pastille. */
    deduit: "Déduits de vos articles.",
    /** Un avoir : la commande en prend ce qu'il faut, le reste demeure. */
    avoirReste: (reste: string) => `Pris sur votre avoir : il vous restera ${reste} pour une prochaine commande.`,
    avoirUtilise: "Pris sur votre avoir : il sera utilisé en entier.",
    livraisonOfferte: "La livraison vous est offerte.",
    livraisonAttente: "La livraison vous sera offerte : il reste à choisir votre gouvernorat.",
    livraisonReprise: "Avec la remise, la commande passe sous le seuil de la livraison offerte : les frais de livraison s'ajoutent.",
    raisons: {
      inconnu: "Ce code n'existe pas dans cette boutique : vérifiez qu'il est bien écrit.",
      coupe: "Ce code n'est plus valable.",
      pas_encore: (jour: string) => `Ce code sera valable à partir du ${jour}.`,
      expire: "Ce code a expiré.",
      devis: "Un code promo ne s'applique pas à un devis : son prix est déjà négocié.",
      epuise: "Ce code a déjà servi autant de fois que prévu.",
      /** Un avoir ne « sert » pas un nombre de fois : il se dépense (alpha, clients N082). */
      avoirEpuise: (montant: string | null) => (montant ? `Votre avoir de ${montant} est entièrement utilisé.` : "Cet avoir est entièrement utilisé."),
      deja: "Vous avez déjà utilisé ce code : il vaut une fois par client.",
      minimum: (minimum: string, manque: string) => `Ce code vaut dès ${minimum} d'achat : il vous manque ${manque}.`,
      retrait: "Le retrait en magasin est déjà gratuit : ce code n'a rien à offrir ici.",
      offerte: "La livraison vous est déjà offerte : gardez ce code pour une autre fois.",
    },
    /** Refusé à la commande (sa limite atteinte entre-temps, déjà servi pour ce numéro). */
    refuseCommande: (raison: string) => `${raison.replace(/[.\s]*$/, "")}. Le total est recalculé sans lui : vérifiez-le, puis confirmez.`,
  },

  pro: {
    badge: "Pro",
    invitationTitre: "Vous êtes un professionnel ?",
    invitationTexte: "Plombier, électricien, artisan : demandez un compte pro. Une fois validé par la boutique, vos prix professionnels s'affichent sur les fiches, au panier et à la commande.",
    demander: "Demander un compte pro",
    connexionPro: "Connectez-vous, puis demandez votre compte pro : une fois validé par la boutique, vos prix professionnels s'affichent partout.",
    formulaireTitre: "Votre entreprise",
    modifierTitre: "Compléter ma demande",
    raisonSociale: "Raison sociale",
    raisonExemple: "Ex. Plomberie Ben Salem",
    raisonRequise: "Indiquez le nom de votre entreprise.",
    matricule: "Matricule fiscal",
    metier: "Métier",
    metierExemple: "Ex. Plombier",
    siege: "Adresse du siège",
    siegeExemple: "Ex. 12 rue de la République",
    siegeAide: "Elle paraîtra sur vos factures, à la place de l'adresse de livraison.",
    siegeVille: "Ville du siège",
    siegeCode: "Code postal",
    siegeIncomplet: "L'adresse du siège : la rue et la ville, ou rien du tout.",
    siegeCodeInvalide: "Le code postal du siège : quatre chiffres.",
    message: "Un mot pour la boutique",
    messageExemple: "Ex. Je travaille sur des chantiers à Sfax, surtout du sanitaire.",
    envoyer: "Envoyer la demande",
    envoi: "Envoi…",
    annuler: "Annuler",
    erreur: "La demande n'a pas pu être envoyée. Réessayez dans un instant.",
    envoyee: "Demande envoyée : la boutique l'examine et vous répond ici.",
    demandeTitre: "Demande de compte pro envoyée",
    demandeTexte: (le: string) => `Envoyée le ${le} : la boutique l'examine et vous répond ici.`,
    /** Sans réponse au bout de 48 heures : il relance d'un geste, et c'est écrit (alpha, clients N033). */
    relanceTexte: (le: string, relance: string) => `Envoyée le ${le}, relancée le ${relance} : la boutique l'examine et vous répond ici.`,
    relancer: "Relancer la boutique",
    relancee: "C'est fait : la boutique est prévenue de nouveau. Sa réponse s'affichera ici.",
    relanceErreur: "La boutique n'a pas pu être prévenue. Réessayez dans un instant.",
    modifier: "Compléter",
    valideTitre: "Compte professionnel",
    valideTexte: (raison: string) => `${raison} : vos prix pro s'affichent sur les fiches, au panier et à la commande.`,
    refuseTitre: "Compte pro non ouvert",
    refuseTexte: (motif: string | null) => `La boutique n'a pas ouvert de compte pro${motif ? ` : ${motif}` : "."}`,
    retireTexte: (motif: string | null) => `Votre compte pro a été fermé${motif ? ` : ${motif}` : "."}`,
    redemander: "Refaire une demande",
    prixPro: "Votre prix pro",
    prixPublic: "Prix public",
    economie: (montant: string) => `Vous économisez ${montant}`,
    tarifApplique: "Tarif professionnel appliqué",
    /** Au prix public, le panier passait le seuil ; au tarif pro, il ne le passe plus (N034). */
    seuilPro: (seuil: string, manque: string) =>
      `La livraison est offerte dès ${seuil}, comptés à vos prix pro : il vous manque ${manque}. D'ici là, elle s'ajoute au total.`,
  },

  devis: {
    demander: "Demander un devis",
    demanderAide: "Chantier, grosse quantité : la boutique vous fait un prix.",
    titre: "Demande de devis",
    meta: "Demande de devis",
    chapo: "Envoyez votre panier à la boutique : elle chiffre chaque article, les frais de livraison, et vous répond dans « Mes commandes ».",
    panierVide: "Votre panier est vide.",
    panierVideTexte: "Ajoutez les articles de votre chantier, puis revenez demander votre devis.",
    articles: (n: number) => `${n} article${n > 1 ? "s" : ""}`,
    prixIndicatif: "Prix catalogue, à titre indicatif",
    prixIndicatifPro: "Vos prix pro, à titre indicatif",
    connexionTitre: (v: Verification) => (v === "sms" ? "Votre numéro, pour recevoir la réponse" : "Connectez-vous, pour recevoir la réponse"),
    connexionTexte: (v: Verification) =>
      v === "sms"
        ? "Un code vous est envoyé par SMS : le devis arrive dans « Mes commandes », à ce numéro."
        : v === "email"
          ? "Un code vous est envoyé par e-mail : le devis arrive dans « Mes commandes »."
          : "Un code vous est envoyé par SMS ou par e-mail, au choix : le devis arrive dans « Mes commandes ».",
    message: "Votre chantier, vos délais",
    messageAide: "Facultatif : la ville du chantier, la date souhaitée, une précision sur un article.",
    messageExemple: "Ex. Rénovation de deux salles de bains à Sfax, livraison la semaine prochaine.",
    envoyer: "Envoyer la demande de devis",
    envoi: "Envoi…",
    envoyee: (numero: string) => `Demande ${numero} envoyée`,
    envoyeeTexte: "La boutique chiffre votre devis et vous répond dans « Mes commandes » (souvent par un appel ou un message WhatsApp).",
    voirMesDevis: "Voir mes devis",
    erreur: "La demande n'a pas pu être envoyée. Réessayez dans un instant.",
    mesDevis: "Mes devis",
    statut: {
      demande: "En cours de chiffrage",
      envoye: "Prêt",
      accepte: "Accepté",
      refuse: "Refusé",
      retire: "Demande retirée",
      annule: "Annulé par la boutique",
      expire: "Expiré",
    } as Record<string, string>,
    demandeLe: (date: string) => `Demandé le ${date}`,
    faitLe: (date: string) => `Fait par la boutique le ${date}`,
    expire: (quand: string) => `expire ${quand}`,
    valableJusquau: (date: string) => `Valable jusqu'au ${date}`,
    expireLe: (date: string) => `N'est plus valable depuis le ${date}`,
    livraisonOfferte: "Livraison offerte",
    livraisonSelon: "Livraison selon le gouvernorat",
    livraison: "Livraison",
    total: "Total du devis",
    totalTtc: "Total du devis TTC",
    totalHt: "Total HT",
    tva: (taux: string) => `TVA ${taux}`,
    noteBoutique: "Le mot de la boutique",
    accepter: "Accepter et commander",
    refuser: "Refuser",
    retirer: "Retirer ma demande",
    motifRefus: "Pourquoi ? (facultatif)",
    confirmerRefus: "Confirmer",
    annuler: "Annuler",
    commande: (numero: string) => `Commande ${numero}`,
    tunnelTitre: (numero: string) => `Accepter le devis ${numero}`,
    tunnelChapo: "Les prix et les frais sont ceux du devis.",
    tarif: (numero: string) => `Prix du devis ${numero}`,
    indisponible: "Ce devis ne peut plus être accepté ici.",
    connexionAccepterTitre: "Votre devis vous attend",
    connexionAccepterTexte: (v: Verification) =>
      v === "sms"
        ? "Il est rattaché au numéro qui l'a demandé : un code par SMS, et il s'ouvre ici, prêt à accepter."
        : "Il est rattaché au compte qui l'a demandé : connectez-vous de la même façon, et il s'ouvre ici, prêt à accepter.",
  },
  /** Le menu du téléphone (EnteteClient.tsx). */
  menu: {
    rayons: "Rayons",
    rechercher: "Rechercher une pièce",
    pieces: (n: number) => (n > 1 ? `${n} pièces` : "1 pièce"),
    suivre: "Suivre une commande",
    contact: "Nous appeler",
  },
  compte: {
    payeeEnLigne: "payée en ligne",
    /** Payée à la remise : qui règle, et quand (les mots du SMS et de l'e-mail). */
    regleAuLivreur: "à régler au livreur", regleQuiRecoit: "à régler par la personne qui reçoit", regleAuRetrait: "à régler au retrait",
    payeePuisRemboursee: "payée en ligne, remboursée",
    recommander: "Commander à nouveau",
    recommanderEnCours: "Préparation du panier…",
    /** Une partie seulement est revenue au panier : ce qui manque est nommé. */
    recommanderPartiel: (ajoutes: number, absents: string[]) =>
      `${ajoutes > 0 ? `${ajoutes > 1 ? `${ajoutes} articles remis` : "1 article remis"} au panier. ` : ""}${absents.length > 1 ? "Ne sont plus disponibles" : "N'est plus disponible"} : ${absents.join(", ")}.`,
    recommanderVoirPanier: "Voir le panier",
    recommanderErreur: "Le panier n'a pas pu être préparé : réessayez dans un instant.",
    titre: "Mon compte",
    lien: "Mon compte",
    meta: "Mon compte",
    /** La fidélité (réglage fidelite.actif, migration 125600) : les bons, ce qui manque pour le suivant. */
    fidelite: {
      titre: "Ma fidélité",
      prochain: (reste: string, remise: number) => `Encore ${reste} d'achats livrés pour votre prochain bon de ${remise} %.`,
      cumul: (cumul: string) => `${cumul} d'achats livrés.`,
      bons: "Vos bons",
      bon: (remise: number) => `${remise} % de réduction`,
      jusquau: (date: string) => `valable jusqu'au ${date}`,
      utilise: "utilisé",
      expire: "expiré",
      aide: "Tapez le code au moment de commander, dans « Code promo ».",
      copier: "Copier",
      copie: "Copié",
    },
    /** Ses avoirs encore à dépenser (public.mes_avoirs). */
    avoirs: {
      titre: (n: number) => (n > 1 ? "Mes avoirs" : "Mon avoir"),
      reste: (montant: string) => `${montant} à dépenser`,
      detail: (commande: string, jour: string | null) => `Retour de la commande ${commande}${jour ? `, valable jusqu'au ${jour}` : ""}`,
      aide: "Tapez ce code au moment de commander, ou donnez-le au magasin et au téléphone.",
      copier: "Copier",
      copie: "Copié",
    },
    /** L'espace client : ses onglets, son profil, son carnet d'adresses (migration …_espace_client). */
    espace: {
      bonjour: (prenom: string | null) => (prenom ? `Bonjour ${prenom}` : "Bonjour"),
      onglets: "Mon compte",
      commandes: "Mes commandes",
      informations: "Mes informations",
      adresses: "Mes adresses",
      favoris: "Mes favoris",
      /** Le nombre de commandes se lit juste dessous : deux comptes différents se contredisaient (bêta, Hajer H015). */
      depuis: (date: string) => `Votre compte, depuis le ${date}`,
      infosTitre: "Mes informations",
      infosTexte: "La boutique s'en sert pour vous appeler et vous livrer. Elles ne sont jamais montrées à personne d'autre.",
      nom: "Nom et prénom",
      identifiantSms: "Numéro de connexion",
      identifiantEmail: "E-mail de connexion",
      identifiantAide: "C'est votre identifiant : il ne se change pas ici.",
      telephone: "Téléphone",
      telephoneAide: "La boutique vous appelle pour confirmer chaque commande.",
      emailContact: "E-mail de contact",
      emailAide: "Facultatif : pour recevoir le suivi de vos commandes.",
      enregistrer: "Enregistrer",
      enregistrement: "Enregistrement…",
      enregistre: "C'est enregistré.",
      adressesTitre: "Mes adresses",
      adressesTexte: "Celle par défaut est proposée à chaque commande. Dix adresses au plus.",
      aucuneAdresse: "Aucune adresse pour l'instant : celle de votre prochaine commande s'ajoutera ici, ou ajoutez-la maintenant.",
      ajouter: "Ajouter une adresse",
      derniereAdresse: "L'adresse de votre dernière commande",
      garderAdresse: "La garder dans mon carnet",
      modifier: "Modifier",
      supprimer: "Retirer",
      supprimerConfirmer: "Retirer cette adresse ?",
      parDefaut: "Par défaut",
      choisirDefaut: "En faire l'adresse par défaut",
      nouvelleTitre: "Nouvelle adresse",
      modifierTitre: "Modifier l'adresse",
      destinataire: "Nom du destinataire",
      ligne1: "Adresse",
      ligne1Aide: "Rue et numéro, immeuble, étage.",
      ligne2: "Complément d'adresse",
      ville: "Ville ou délégation",
      gouvernorat: "Gouvernorat",
      choisir: "Choisir…",
      codePostal: "Code postal",
      facultatif: "(facultatif)",
      telephoneLivreur: "Téléphone pour le livreur",
      annuler: "Annuler",
      erreur: "Ce n'a pas pu être enregistré. Réessayez dans un instant.",
      /** Le tableau de bord : le menu à gauche (au téléphone, en tête), la rubrique à droite. */
      tableau: "Tableau de bord",
      securite: "Connexion et sécurité",
      donnees: "Mes données",
      favorisLien: "Mes favoris",
      menu: "Les rubriques de mon compte",
      enCours: "En cours",
      enCoursAucune: "rien en route",
      attendu: "En ce moment",
      devisPret: (numero: string) => `Votre devis ${numero} est prêt : la boutique attend votre réponse`,
      savEnCours: (article: string) => `Service après-vente : ${article}`,
      toutesCommandes: "Commandes",
      adressesCourt: "Adresses",
      derniere: "Votre dernière commande",
      voirToutes: "Toutes mes commandes",
      adresseLivraison: "Adresse de livraison",
      aucuneAdresseCourt: "Aucune adresse enregistrée : la prochaine commande l'ajoutera.",
      gerer: "Gérer",
      coordonnees: "Mes coordonnées",
      nonRenseigne: "Non renseigné",
      completer: "Compléter",
      modifierInfos: "Modifier",
      commandesTexte: "Toutes vos commandes dans cette boutique, la plus récente d'abord.",
      voirCatalogue: "Voir le catalogue",
      securiteTexte: "Comment vous entrez dans votre compte, et sur quels appareils il reste ouvert.",
      connexionTitre: "Votre connexion",
      parCode: (sms: boolean, identifiant: string) =>
        `Par un code à ${sms ? "six" : "huit"} chiffres, envoyé ${sms ? "par SMS au" : "à"} ${identifiant}.`,
      erreurTexte: "La connexion a peut-être sauté. Rien n'est perdu : réessayez.",
      erreurProfil: "Vos informations n'ont pas pu être chargées.",
      reessai: "Nouvel essai…",
      parMdp: "Ou avec votre mot de passe, sans attendre de code.",
      codeSeul: "Pas de mot de passe à retenir, ni à se faire voler : chaque connexion se confirme par un nouveau code.",
      mdpTitre: "Mot de passe",
      resumeCode: "Connexion par un code à usage unique : rien à retenir.",
      resumeMdp: "Connexion par code, ou par mot de passe si vous en avez créé un.",
      mdpAucun: "Vous n'avez pas encore de mot de passe. Créez-en un pour entrer sans attendre de code ; le code restera possible.",
      mdpActif: (date: string | null) => `Mot de passe en place${date ? ` depuis le ${date}` : ""}. Oublié ? Connectez-vous par code, puis changez-le ici.`,
      mdpNouveau: "Nouveau mot de passe",
      mdpConfirmer: "Le même, une seconde fois",
      mdpAide: "8 caractères au moins. Une courte phrase se retient mieux qu'un mot compliqué.",
      mdpCreer: "Créer mon mot de passe",
      mdpChanger: "Changer mon mot de passe",
      mdpAfficher: "Afficher",
      mdpMasquer: "Masquer",
      mdpTropCourt: "8 caractères au moins.",
      mdpDifferents: "Les deux saisies ne sont pas les mêmes.",
      mdpFaible: "Ce mot de passe est trop courant : choisissez-en un autre.",
      mdpFait: "C'est fait : votre mot de passe est enregistré.",
      mdpErreur: "Le mot de passe n'a pas pu être enregistré. Réessayez dans un instant.",
      /** Supabase Auth veut une connexion récente (moins d'un jour) avant un nouveau mot de passe. */
      mdpReconnexion: "Par sécurité, reconnectez-vous d'abord avec un code : votre connexion date de plus d'un jour.",
      appareilsTitre: "Appareils connectés",
      appareilsTexte: "Un téléphone perdu, un ordinateur partagé ? Fermez votre compte partout d'un geste : il faudra se reconnecter sur chaque appareil.",
      deconnecterPartout: "Me déconnecter de tous les appareils",
      donneesTexte: (boutique: string) =>
        `Ce que ${boutique} garde sur vous : vos informations, vos adresses, vos commandes. La loi organique n° 2004-63 sur la protection des données personnelles vous donne le droit de les consulter, de les faire corriger et de les faire effacer.`,
      telechargerTitre: "Télécharger mes données",
      telechargerTexte: "Un fichier avec vos informations, vos adresses et vos commandes, au format JSON (un format ouvert, lisible partout).",
      telecharger: "Télécharger mes données",
      corrigerTitre: "Corriger mes données",
      corrigerTexte: "Vos coordonnées et vos adresses se corrigent dans leurs rubriques, à tout moment.",
      /** La connexion avec un mot de passe (réglage compte.mot_de_passe). */
      avecMotDePasse: "Se connecter avec un mot de passe",
      avecCode: "Recevoir un code à la place",
      identifiantMdp: (v: Verification) => (v === "sms" ? "Numéro de téléphone" : v === "email" ? "Adresse e-mail" : "E-mail ou numéro de téléphone"),
      motDePasse: "Mot de passe",
      seConnecter: "Se connecter",
      connexionEnCours: "Connexion…",
      identifiantIllisible: "Saisissez votre adresse e-mail ou votre numéro à 8 chiffres.",
      mdpIncorrect: "Identifiant ou mot de passe incorrect. Pas encore de mot de passe ? Recevez un code, puis créez-en un dans « Connexion et sécurité ».",
      mdpOublie: "Mot de passe oublié ? Recevez un code.",
    },
    chapo: (v: Verification) =>
      v === "sms"
        ? "Vos commandes passées avec votre numéro et où elles en sont, vos informations, vos adresses de livraison."
        : "Vos commandes et où elles en sont, vos informations, vos adresses de livraison.",
    connexionTitre: "Connexion ou création de compte",
    /** À côté de la connexion : ce que le compte apporte, et qu'il se crée tout seul. */
    avantages: {
      titre: (boutique: string) => `Votre compte ${boutique}`,
      suivi: ["Suivez vos commandes", "Où en est chaque colis, du coup de fil de confirmation à la livraison."],
      adresses: ["Commandez plus vite", "Vos adresses enregistrées, proposées à chaque commande."],
      favoris: ["Gardez vos coups de cœur", "Vos favoris vous suivent d'un appareil à l'autre."],
      code: (v: Verification): [string, string] => ["Rien à retenir",
        v === "sms" ? "Un code reçu par SMS suffit pour entrer." : v === "email" ? "Un code reçu par e-mail suffit pour entrer." : "Un code reçu par SMS ou par e-mail suffit pour entrer."],
      nouveau: "Pas encore de compte ? Il se crée tout seul à la première connexion : aucune fiche à remplir.",
    },
    connexionTexte: (v: Verification) =>
      v === "sms"
        ? "Saisissez le numéro avec lequel vous avez commandé : un code vous est envoyé par SMS."
        : v === "email"
          ? "Saisissez l'adresse e-mail avec laquelle vous avez commandé : un code vous y est envoyé."
          : "Connectez-vous comme à votre commande, par SMS ou par e-mail : un code vous est envoyé.",
    connecte: (telephone: string) => `Connecté avec le ${telephone}`,
    connecteEmail: (email: string) => `Connecté avec ${email}`,
    deconnexion: "Se déconnecter",
    annuler: {
      ouvrir: "Annuler ma commande",
      texte: "Elle n'est pas encore confirmée : vous pouvez l'annuler vous-même. La boutique la verra annulée, et rien ne vous sera livré.",
      confirmer: "Oui, l'annuler",
      garder: "La garder",
      enCours: "Annulation…",
      // Au suivi, sans compte : une demande que la boutique vérifie en rappelant (clients N062).
      demander: {
        ouvrir: "Demander l'annulation",
        texte: "La boutique vous appelle au numéro de la commande, puis l'annule.",
        confirmer: "Oui, le demander",
        enCours: "Envoi…",
      },
      refus: {
        connexion: "Cette commande est celle d'un compte : connectez-vous pour l'annuler.",
        confirmee: "La boutique vient de la confirmer : pour l'annuler maintenant, écrivez-lui ou appelez-la.",
        reglage: "Pour l'annuler, écrivez à la boutique ou appelez-la.",
        payee: "Elle est déjà payée : écrivez à la boutique pour l'annuler et être remboursé.",
        anonyme: "Votre session a expiré : reconnectez-vous pour l'annuler.",
        introuvable: "Cette commande n'est pas trouvée.",
        essais: "Trop d'essais : réessayez dans une heure, ou appelez la boutique.",
        change_avis: "L'annulation a déjà été demandée puis retirée plusieurs fois aujourd'hui : appelez la boutique.",
        erreur: "L'annulation n'a pas abouti. Réessayez dans un instant.",
      } as Record<string, string>,
    },
    /** Le même numéro, mais une commande passée depuis un compte ouvert par e-mail : dit, sans rien en montrer. */
    ailleursTitre: "Une commande passée avec votre numéro est dans un autre compte,",
    ailleursTexte: "ouvert avec une adresse e-mail. Connectez-vous avec cette adresse pour la voir, ou suivez-la avec son numéro.",
    ailleursEmail: "Me connecter par e-mail",
    ailleursSuivi: "La suivre avec son numéro",
    /** L'inverse : entré par e-mail, ses commandes sont à un numéro. Les deux derniers chiffres seulement (H027). */
    ailleursNumeroTitre: "Vos commandes ne sont pas effacées :",
    ailleursNumeroTexte: (fin: string) => `elles sont au numéro de téléphone qui finit par ${fin}. Connectez-vous avec ce numéro pour les retrouver.`,
    ailleursNumero: "Me connecter avec ce numéro",
    ailleursNumeroSuivi: "Suivre une commande sans compte",
    supprimer: {
      ouvrir: "Supprimer mon compte",
      texte: (boutique: string) =>
        `${boutique} oublie votre compte : vos adresses enregistrées, vos favoris, votre panier, votre inscription à la lettre et vos alertes « Prévenez-moi » sont effacés. Vos commandes passées restent à la boutique, pour sa comptabilité : un compte recréé au même numéro les retrouvera.`,
      question: "C'est définitif : vous confirmez ?",
      confirmer: "Oui, supprimer mon compte",
      annuler: "Garder mon compte",
      enCours: "Suppression…",
      refus: {
        commande: "Une commande est encore en cours : la boutique en a besoin pour la mener jusqu'à vous. Vous pourrez supprimer votre compte une fois livrée, ou annulée.",
        sav: "Une demande de service après-vente est encore ouverte : vous pourrez supprimer votre compte une fois qu'elle sera réglée.",
        devis: "Un devis attend encore votre réponse ou celle de la boutique : vous pourrez supprimer votre compte une fois qu'il sera accepté, refusé ou annulé.",
        anonyme: "Votre session a expiré : reconnectez-vous pour supprimer votre compte.",
        erreur: "La suppression n'a pas abouti. Réessayez dans un instant.",
      } as Record<string, string>,
      fait: "Votre compte est supprimé.",
      faitTexte: (boutique: string) => `${boutique} ne garde que l'historique de vos commandes passées. À bientôt, peut-être.`,
    },
    chargement: "Chargement de vos commandes",
    erreur: "Vos commandes n'ont pas pu être chargées.",
    aucune: "Aucune commande pour le moment.",
    aucuneTexte: "Les commandes passées avec ce numéro s'afficheront ici.",
    aucuneTexteEmail: "Les commandes passées depuis ce compte s'afficheront ici.",
    passeeLe: (date: string) => `Passée le ${date}`,
    /** Sous une commande pas encore partie : la changer ou l'annuler, c'est la boutique qu'on prévient. */
    changerCommande: "Quelque chose à changer, ou l'annuler ?",
    /** Le nom et l'adresse se corrigent au-dessus : reste le reste. */
    changerArticles: "Changer un article, ou l'annuler ?",
    changerArticlesSeuls: "Changer un article ?",
    /** Aucun moyen de joindre la boutique n'est donné : l'issue qui reste. */
    auMomentDeLAppel: "Dites-le à la boutique quand elle vous appelle pour confirmer.",
    refuserALaRemise: "Vous pouvez refuser le colis quand le livreur vous le présente : vous ne payez alors rien.",
    neVenezPas: "Ne passez pas la retirer : vous n'aurez rien à payer.",
    laContacter: "Écrire à la boutique",
    ou: "ou",
    ouAppeler: "l'appeler",
    ecrireBoutique: "Écrire à la boutique",
    appelerBoutique: "Appeler la boutique",
    messageCommande: (numero: string) => `Bonjour, à propos de ma commande ${numero} : `,
    /** La date de la base, la même que celle qu'elle accepte (clients N067). */
    retractation: (recue: string, jusquau: string) =>
      `Vous avez changé d'avis ? Reçue le ${recue} : vous pouvez vous rétracter jusqu'au ${jusquau}, sans avoir à vous justifier.`,
    messageRetractation: (numero: string) => `Bonjour, je souhaite me rétracter pour ma commande ${numero} : `,
    ecrireRetractation: "Écrire à la boutique",
    appelerRetractation: "Appeler la boutique",
    voirRetractation: "Comment faire",
    /** La rétractation suivie (migration …_retractation_suivie) : déposée depuis le compte. */
    demanderRetractation: "Demander ma rétractation",
    retractationTexte: "La boutique reçoit votre demande et vous recontacte pour reprendre les articles.",
    /** Deux articles, un seul à rendre : il choisit (bêta, Hajer H031). */
    retractationQuoi: "Que rendez-vous ?",
    retractationCombien: (article: string) => `Combien : ${article}`,
    retractationSur: (n: number) => `sur ${n}`,
    retractationRien: "Cochez ce que vous rendez.",
    /** Ce que disent les conditions de vente : le délai, les frais de retour. */
    retractationPrix: (somme: string | null, offert: boolean, pieces = 0) =>
      `${somme ? `Vous ${pieces === 1 ? "l'avez payé" : "les avez payés"} ${somme}. ` : ""}La boutique vous rembourse dans les dix jours ouvrables qui suivent le retour ; les frais de retour sont ${offert ? "pour elle" : "à votre charge"}.`,
    retractationRendez: (articles: string) => `Vous rendez : ${articles}.`,
    /** Une autre taille ? Ce n'est pas une rétractation (nadia N085). */
    retractationEchange: "Une autre taille ou une autre couleur ? Demandez plutôt un échange : le bouton est au-dessus.",
    retractationMessage: "Une autre taille ou une autre couleur ? Écrivez plutôt à la boutique : le bouton est au-dessus.",
    retractationMot: "Un mot pour la boutique (facultatif)",
    retractationConfirmer: "Envoyer ma demande",
    retractationEnCours: "Envoi…",
    retractationFermer: "Ne rien rendre",
    retractationEnvoyee: (le: string) => `Demande de rétractation envoyée le ${le} : la boutique vous recontacte pour reprendre les articles.`,
    retractationTraitee: (le: string, traitee: string) => `Rétractation demandée le ${le}, traitée par la boutique le ${traitee}.`,
    retractationRefus: {
      articles: "Un de ces articles est déjà revenu à la boutique : rechargez la page, puis choisissez à nouveau.",
      pas_livree: "Cette commande n'est pas encore livrée : la rétractation se demande après la réception.",
      delai: "Le délai de rétractation est passé : écrivez à la boutique.",
      anonyme: "Votre session a expiré : reconnectez-vous pour envoyer la demande.",
      introuvable: "Cette commande n'est pas trouvée sur votre compte.",
      erreur: "Le message n'est pas parti. Réessayez dans un instant.",
    } as Record<string, string>,
    /** Un colis revenu sans que le client l'ait refusé (absent, livreur), une commande pas retirée : la reprendre. */
    laVeutToujours: "Vous la voulez toujours ?",
    questionColis: "Une question sur ce colis ?",
    questionRetrait: "Une question avant de venir ?",
    laBoutique: "la boutique",
    messageRenvoi: (numero: string) => `Bonjour, ma commande ${numero} n'a pas pu m'être livrée : pouvez-vous me la renvoyer ?`,
    messagePerdu: (numero: string) => `Bonjour, le colis de ma commande ${numero} s'est perdu : que me proposez-vous ?`,
    messageRetrait: (numero: string) => `Bonjour, je n'ai pas pu retirer ma commande ${numero} : puis-je encore venir la chercher ?`,
    articles: (n: number) => `${n} article${n > 1 ? "s" : ""}`,
    livraisonA: (lieu: string) => `Livraison à ${lieu}`,
    retraitA: (lieu: string) => `À retirer : ${lieu}`,
    retireeA: (lieu: string) => `Retirée au magasin : ${lieu}`,
    suivi: (transporteur: string | null, numero: string | null) =>
      [transporteur ? `Avec ${transporteur}` : null, numero ? `suivi ${numero}` : null].filter(Boolean).join(" · "),
    etat: {
      a_arbitrer: "La boutique la vérifie, puis vous appelle.",
      recue: "La boutique vous appelle pour la confirmer.",
      confirmee: "Confirmée : elle est en préparation.",
      expediee: "En route : le livreur vous appelle avant de passer.",
      livree: "Livrée. Merci de votre confiance.",
      annulee: "",
    } as Record<string, string>,
    /** Il a laissé le numéro de qui reçoit : c'est lui que le livreur appelle (recoit.aide le promet au moment de commander). */
    etatExpedieeAutre: "En route : le livreur appelle la personne qui reçoit avant de passer.",
    /** Ce qu'il a écrit par la page Contact, et la réponse (bêta, Hajer H034). */
    messages: {
      titre: "Vos messages",
      du: (numero: string, le: string) => `${numero} · écrit le ${le}`,
      repondu: "Réponse reçue", attend: "Pas encore de réponse", traite: "Traité",
    },
    /** Annulée : quand, par qui, et ce que ça change (bêta, Hajer H026). */
    /** Annulée après son départ (alpha, clients N066, nadia N108) : une phrase par cause ; jamais « refusée », ni « revenue ». */
    annuleePartie: {
      cause: {
        jamais_arrivee: (le: string | null) => `Annulée${le ? ` le ${le}` : ""} : le colis n'est jamais arrivé.`,
        perdue: (le: string | null) => `Annulée${le ? ` le ${le}` : ""} : le colis s'est perdu ou abîmé en route.`,
        plus_voulue: (le: string | null) => `Annulée${le ? ` le ${le}` : ""}, comme vous l'avez demandé.`,
        plus_voulue_suivi: (le: string | null) => `La boutique l'a annulée${le ? ` le ${le}` : ""}, sur une demande faite au suivi, sans se connecter. Si ce n'est pas vous, dites-le-lui.`,
        autre: (le: string | null) => `La boutique l'a annulée${le ? ` le ${le}` : ""}, après son départ.`,
      } as Record<string, (le: string | null) => string>,
      payee: "Elle est déjà payée : la boutique vous rembourse.",
      regle: (montant: string) => `Vous aviez déjà réglé ${montant} : la boutique vous rend cet argent.`,
      reste: resteARendre("la boutique vous rend le reste."),
      siIlArrive: "Si le colis arrive quand même, refusez-le.",
      siIlArriveAutre: "Si le colis arrive quand même, la personne qui reçoit doit le refuser : prévenez-la.",
      /** Dans un SMS : la même chose, en deux fois moins de place. */
      siIlArriveAutreCourt: "Si le colis arrive quand même, faites-le refuser.",
      motif: (motif: string) => `Motif : ${motif.replace(/[.\s]+$/, "")}.`,
    },
    etatAnnulee: {
      client: (le: string | null) => `Annulée par vous${le ? ` le ${le}` : ""} : rien ne vous sera livré ni demandé.`,
      appel: (le: string | null) => `Annulée${le ? ` le ${le}` : ""}, comme convenu au téléphone : rien ne vous sera livré ni demandé.`,
      demande: (le: string | null) => `Annulée${le ? ` le ${le}` : ""}, à votre demande : rien ne vous sera livré ni demandé.`,
      /** Demandée au suivi, sans se connecter : par lui, ou par qui a son numéro et son téléphone (clients N079). */
      suivi: (le: string | null) => `Annulée par la boutique${le ? ` le ${le}` : ""}, sur une demande faite au suivi, sans se connecter : rien ne vous sera livré ni demandé. Si ce n'est pas vous, dites-le-lui.`,
      delai: (le: string | null) => `Annulée${le ? ` le ${le}` : ""} : la boutique ne l'a pas confirmée à temps. Vous n'avez rien à payer.`,
      boutique: (le: string | null) => `Annulée par la boutique${le ? ` le ${le}` : ""} : elle ne vous sera pas livrée, et vous n'avez rien à payer.`,
      /** Il avait versé quelque chose : on ne dit pas « rien à payer » à qui a déjà payé. Ce que devient cet argent suit. */
      sansLivraison: (le: string | null, par: string) =>
        `Annulée${par === "client" ? " par vous" : par === "appel" || par === "demande" ? "" : " par la boutique"}${le ? ` le ${le}` : ""}${par === "appel" ? ", comme convenu au téléphone" : par === "demande" ? ", à votre demande" : par === "suivi" ? ", sur une demande faite au suivi, sans se connecter" : ""} : elle ne vous sera pas livrée.${par === "suivi" ? " Si ce n'est pas vous, dites-le-lui." : ""}`,
      payee: "Vous l'aviez payée en ligne : la boutique vous rembourse.",
    },
    /** Ce qu'il avait versé et qui lui est déjà revenu : dit pareil dans son compte, au suivi, par e-mail et par SMS. */
    argent: {
      rembourse: "Votre paiement en ligne vous a été remboursé.",
      rendu: (montant: string) => `Les ${montant} que vous aviez réglés vous ont été rendus.`,
      avoirRevenu: (montant: string, code: string | null) => `Les ${montant} de votre avoir${code ? ` ${code}` : ""} sont revenus dessus : vous pouvez les dépenser à nouveau.`,
      avoirArrete: (montant: string, code: string | null) => `Les ${montant} de votre avoir${code ? ` ${code}` : ""} sont revenus dessus, mais il n'est plus valable : demandez à la boutique.`,
    },
    /** La date que la fiche annonçait, redite tant que le colis est attendu (bêta, Hajer H011). */
    prevue: (fenetre: string) => `Livraison prévue ${fenetre}`,
    /** La date annoncée est passée : elle reste, et le retard se dit (alpha, clients N071). */
    enRetard: {
      expediee: (jour: string) => `Ce colis devait arriver le ${jour} : il est en retard.`,
      confirmee: (jour: string) => `Cette commande devait arriver le ${jour} : elle est en retard, et pas encore partie.`,
    } as Record<string, (jour: string) => string>,
    /** Ce qui s'est passé après « La boutique vous appelle », sans reproche (alpha, clients N072). */
    confirmation: {
      appel: (jour: string) => `Confirmée par téléphone le ${jour}.`,
      whatsapp: (jour: string) => `Confirmée sur WhatsApp le ${jour}.`,
      sms: (jour: string) => `Confirmée par SMS le ${jour}.`,
      sans: (jour: string) => `Expédiée sans appel, le ${jour}.`,
      /** Elle l'attend au magasin : rien n'a été expédié. */
      sansRetrait: (jour: string) => `Préparée sans appel, le ${jour}.`,
    } as Record<string, (jour: string) => string>,
    /** Notée livrée par la boutique, et le client dit que non. */
    etatNonRecue: "La boutique l'a notée livrée ; vous lui avez dit ne pas l'avoir reçue.",
    /** Dit au suivi, sans se connecter : par lui, ou par qui a son numéro et son téléphone (clients N079). */
    etatNonRecueSuivi: "La boutique l'a notée livrée ; au suivi, ce colis a été dit non reçu.",
    /** Des jours sans nouvelles : la page ne répète plus « la boutique vous appelle » (…_relance_boutique). */
    etatTarde: {
      a_arbitrer: "La boutique tarde à la confirmer.",
      recue: "La boutique tarde à la confirmer.",
      confirmee: "Confirmée depuis plusieurs jours, elle n'est pas encore prête.",
    } as Record<string, string>,
    /** Revenue sans être livrée, selon d'où vient le refus (l'équipe le note) : le client n'est accusé de rien
     *  qu'il n'a pas fait. La pastille dit « Non livrée », sauf s'il l'a refusée. */
    nonLivree: "Non livrée",
    etatRefus: {
      client: "Vous l'avez refusée à la remise.",
      injoignable: "Le livreur n'a pas pu vous joindre.",
      livreur: "Le livreur n'a pas pu vous la livrer.",
      autre: "Elle n'a pas été livrée.",
      /** Il ne reviendra pas (clients N066, nadia N095). */
      perdu: "Le livreur a perdu votre colis : vous n'avez rien à payer. La boutique vous propose la suite.",
      clientPerdu: "Vous l'avez refusée à la remise.",
    } as Record<string, string>,
    /** Quelqu'un d'autre recevait le colis : ce n'est pas l'acheteur qu'on a cherché, ni lui qui a refusé. */
    etatRefusAutre: {
      client: "Elle a été refusée à la remise.",
      clientPerdu: "Elle a été refusée à la remise.",
      injoignable: "Le livreur n'a pas pu joindre la personne qui reçoit.",
    } as Record<string, string>,
    /** Et le colis ? « Revenu » seulement si l'équipe l'a noté (« Colis revenu ») : sinon, il est en chemin. */
    colisRefuse: {
      revenu: "Le colis est revenu à la boutique.",
      enChemin: "Le colis retourne à la boutique.",
      rienDu: "Vous ne devez rien.",
      perduSeul: "Le livreur a perdu votre colis.",
      /** Ce que devient l'argent déjà versé (lib/suites.ts, phraseArgent), selon ce qui est arrivé au colis. */
      renvoi: {
        payee: "Elle est déjà payée : la boutique vous la renvoie, ou vous rembourse.",
        regle: (montant: string) => `Vous aviez déjà réglé ${montant} : la boutique vous la renvoie, ou vous rend cet argent.`,
        reste: resteARendre("la boutique vous rend le reste."),
      },
      refusee: {
        payee: "Elle est déjà payée : demandez à la boutique quand elle vous rembourse.",
        regle: (montant: string) => `Vous aviez déjà réglé ${montant} : demandez à la boutique quand elle vous rend cet argent.`,
        reste: resteARendre("demandez à la boutique quand elle vous rend le reste."),
      },
      perdu: {
        payee: "Il est déjà payé : la boutique vous le remplace, ou vous rembourse.",
        regle: (montant: string) => `Vous aviez déjà réglé ${montant} : la boutique vous le remplace, ou vous rend cet argent.`,
        reste: resteARendre("la boutique vous rend le reste."),
      },
      /** Jamais retirée au magasin. */
      retrait: {
        payee: "Elle est déjà payée : la boutique vous la remet de côté, ou vous rembourse.",
        regle: (montant: string) => `Vous aviez déjà réglé ${montant} : la boutique vous la remet de côté, ou vous rend cet argent.`,
        reste: resteARendre("la boutique vous rend le reste."),
      },
    },
    etatRetrait: {
      confirmee: "Confirmée : la boutique la prépare.",
      expediee: "Prête : elle vous attend au magasin.",
      livree: "Retirée. Merci de votre confiance.",
      refusee: "Elle n'est plus réservée au magasin.",
    } as Record<string, string>,
    commander: "Voir le catalogue",
    suivre: "Suivre mes commandes",
    /** Le détail d'une commande, replié sous sa carte (DetailCommande.tsx), et son reçu à imprimer (bêta, Hajer H013). */
    detail: {
      ouvrir: "Voir le détail",
      sousTotal: "Articles",
      remise: "Remise",
      code: (code: string) => `Code ${code}`,
      avoir: (code: string | null) => `Réglé avec un avoir${code ? ` (${code})` : ""}`,
      ancienne: "Couvert par l'ancienne pièce",
      offert: "Écart offert",
      lot: (nom: string) => `pack ${nom}`,
      recu: "Le reçu, à imprimer",
      facture: "Demander une facture",
      factureAmorce: "Bonjour, il me faut une facture pour cette commande.\nAu nom de :\nMatricule fiscal :",
      rendu: (somme: string, le: string, comment: string) => `Remboursé le ${le} : ${somme}${comment}.`,
      deduit: (somme: string, le: string) => `Le ${le}, ${somme} déduits de ce que vous deviez.`,
      comment: { especes: ", en espèces", carte: ", sur votre carte", virement: ", par virement" } as Record<string, string>,
      enAvoir: (code: string | null) => `, en avoir${code ? ` (code ${code}, à taper en commandant)` : ""}`,
    },
    recu: {
      titre: "Reçu",
      meta: "Reçu de votre commande",
      chapo: "Dans la boîte d'impression, « Enregistrer en PDF » en fait un fichier.",
      imprimer: "Imprimer",
      retour: "Mes commandes",
      client: "Client",
      article: "Article", quantite: "Qté", prix: "Prix", total: "Total",
      le: (date: string) => `Le ${date}`,
      paye: { livraison: (le: string) => `Payé au livreur le ${le}.`, retrait: (le: string) => `Payé au magasin le ${le}.`, comptoir: (le: string) => `Payé au magasin le ${le}.`, enLigne: "Payé en ligne.", /** Remboursée, puis livrée quand même : le livreur n'a rien encaissé. */ rembourse: "Payé en ligne, puis remboursé.", rien: "Rien à payer." },
      pasFacture: "Ce reçu ne vaut pas facture.",
      introuvable: "Ce reçu n'est pas dans votre compte.",
      introuvableTexte: "Connectez-vous avec le numéro ou l'e-mail de la commande. Le reçu existe une fois la commande livrée ou payée.",
      chargement: "Chargement du reçu",
    },
    /** La frise de suivi d'une commande en cours ou livrée. */
    friseAria: "Où en est la commande",
    frise: ["Reçue", "Confirmée", "Expédiée", "Livrée"],
    friseRetrait: ["Reçue", "Confirmée", "Prête", "Retirée"],
  },

  sav: {
    lienPied: "Garantie et SAV",
    titre: "Garantie et service après-vente",
    meta: "Garantie et service après-vente",
    chapo: "Un article livré qui ne fonctionne pas comme il devrait : dites-le à la boutique, elle vous rappelle.",
    garantieDuree: (mois: number) =>
      `Les articles vendus par la boutique sont garantis ${mois} mois à compter de la livraison, en plus de la garantie légale.`,
    garantieLegale: "Les articles bénéficient de la garantie légale et, le cas échéant, de la garantie du fabricant.",
    commentTitre: "Faire une demande",
    etapes: [
      "Ouvrez « Mes commandes », connecté comme lors de votre commande (numéro ou adresse e-mail) : un code vous est envoyé.",
      "Sur la commande livrée, choisissez l'article, dites ce qui ne va pas et ce que vous souhaitez, avec une photo et le numéro de série si vous les avez.",
      "La boutique vous rappelle pour convenir de la suite : dépôt, réparation, échange ou remboursement.",
    ],
    preparerTitre: "À garder sous la main",
    preparer: [
      "le numéro de la commande (il figure sur « Mes commandes ») ;",
      "le numéro de série, s'il y en a un : sur l'étiquette de l'article (sous une machine, dans une valise) ;",
      "une photo du problème : elle se joint à la demande.",
    ],
    faireDemande: "Faire une demande",
    ailleurs: "Vous pouvez aussi joindre la boutique :",
    // Mes commandes
    signaler: "Un problème avec un article ?",
    formulaireTitre: "Signaler un problème",
    quelArticle: "Quel article ?",
    articleRequis: "Choisissez l'article concerné.",
    combien: "Combien sont touchés ?",
    surRecues: (n: number, recues: number) => `${n} sur ${recues}`,
    photosTitre: "Des photos du problème",
    photosAide: (n: number) => `facultatif, ${n} au plus : le défaut de près, l'étiquette`,
    photosJointes: (n: number) => (n > 1 ? `Vos ${n} photos sont jointes.` : "Votre photo est jointe."),
    serie: "Numéro de série",
    serieAide: "S'il y en a un, sur l'étiquette de l'article.",
    probleme: "Ce qui ne va pas",
    problemeAide: "Depuis quand, dans quelles circonstances. 10 caractères au moins.",
    problemeInvalide: "Décrivez le problème en quelques mots (10 caractères au moins).",
    /** Ce que le client attend, s'il le sait (alpha, clients N078) : un souhait, rien n'est décidé. */
    souhaitTitre: "Ce que vous souhaitez",
    souhaits: { "": "Je ne sais pas encore", reparation: "Une réparation", echange: "Un échange", remboursement: "Un remboursement" } as Record<string, string>,
    souhaitAide: "La boutique en tient compte et convient de la suite avec vous.",
    souhaitDit: (souhait: string) => `vous souhaitez ${souhait.charAt(0).toLowerCase()}${souhait.slice(1)}`,
    envoyer: "Envoyer la demande",
    envoi: "Envoi…",
    annuler: "Annuler",
    envoyee: (numero: string) => `Demande ${numero} envoyée : la boutique vous rappelle pour convenir de la suite.`,
    erreur: "La demande n'a pas pu partir. Réessayez dans un instant.",
    mesDemandes: "Mes demandes de service après-vente",
    surCommande: (commande: string) => `Commande ${commande}`,
    depuis: (jour: string) => `le ${jour}`,
    /** Ce que la boutique lui a écrit avec une étape. */
    mot: (boutique: string) => `Le mot ${deNom(boutique)}`,
    statut: {
      nouvelle: "Reçue : la boutique vous rappelle",
      en_cours: "En cours de traitement",
      resolue: "Résolue",
      refusee: "Non prise en charge",
    } as Record<string, string>,
    issue: {
      reparation: "réparé", echange: "échangé", remboursement: "remboursé", conseil: "conseil donné", autre: "",
      hors_garantie: "hors garantie", mauvaise_utilisation: "usage non couvert", non_constate: "défaut non constaté",
    } as Record<string, string>,
    enCoursSurArticle: (numero: string) => `demande ${numero} en cours`,
    enCoursSuite: "La boutique vous recontacte.",
    garantieTexte: "Un souci ? Signalez-le depuis « Mes commandes » : la boutique vous rappelle.",
  },

  pied: {
    /** Le même délai qu'à la fiche et aux conditions de vente (N008). */
    retractation: (jours: number) => `${jours} jours ouvrables après la réception pour changer d'avis et être remboursé.`,
    catalogue: "Catalogue",
    commander: "Commander",
    laMaison: "La maison",
    paiementLivraison: "Paiement à la livraison",
    livraisonDelais: "Livraison et délais",
    retoursRefus: "Retours et refus",
    quiNousSommes: "Qui nous sommes",
    conditions: "Conditions de vente",
    mentions: "Mentions légales",
    legal: "Informations légales",
    droits: (annee: number, nom: string, origine?: string) => `© ${annee} ${nom}${origine ? ` — ${origine}` : ""}`,
    devise: "Prix en dinars tunisiens (TND), toutes taxes comprises.",
    services: "Services",
    contact: "Contact",
    laBoutique: "La boutique",
    reseaux: "Nos réseaux",
    suivreCommande: "Suivre ma commande",
    /** Les comptes professionnels (module) : le lien mène à la demande, dans le compte. */
    professionnels: "Vous êtes un professionnel ?",
    reseauAria: (reseau: string, compte: string) => (compte === reseau ? `${reseau} (nouvel onglet)` : `${reseau} — ${compte} (nouvel onglet)`),
    paiement: "Paiement",
    livraison: "Livraison",
    especes: "Espèces à la livraison",
    carte: "Carte bancaire",
    edinar: "e-Dinar",
    enLigne: "Paiement en ligne avec Konnect",
    livrePar: (transporteur: string) => `Livré par ${transporteur}`,
    partout: "Livraison partout en Tunisie",
    retraitA: (ville: string) => `Retrait au magasin, à ${ville}`,
    nousJoindre: "Nous joindre",
    toutesLesRealisations: "Toutes les réalisations",
  },

  contact: {
    titre: "Contact",
    etiquette: "Nous écrire, nous appeler",
    chapo: (nom: string) => `Une question sur une pièce, une commande ou une livraison ? ${nom} vous répond.`,
    telephone: "Téléphone",
    appeler: "Appeler",
    whatsapp: "WhatsApp",
    ecrireWhatsapp: "Écrire sur WhatsApp",
    reponseWhatsapp: "Par message, avec une photo si besoin.",
    messageWhatsapp: (nom: string) => `Bonjour ${nom}, j'ai une question : `,
    email: "E-mail",
    ecrire: "Écrire un e-mail",
    horaires: "Horaires",
    /** Quand un magasin a d'autres horaires : ceux-ci sont ceux du téléphone. */
    serviceClient: (horaires: string) =>
      `Service client : ${horaires.replace(/^(Du|De|Des|Le|Les|Tous|Toute|Ouvert|Lundi|Mardi|Mercredi|Jeudi|Vendredi|Samedi|Dimanche)(?![\p{L}])/u, (mot) => mot.toLowerCase())}`,
    adresse: "Adresse",
    magasin: "Le magasin",
    magasins: "Nos magasins",
    itineraire: "Voir l'itinéraire",
    reseaux: "Sur les réseaux",
    suivi: "Où en est ma commande ?",
    suiviTexte: "Son numéro et votre téléphone suffisent : aucun compte n'est demandé.",
  },

  /** Le lien d'une relance de panier (app/_b/[boutique]/panier/[id]). */
  reprise: {
    etiquette: "Votre panier",
    titre: "Votre panier vous attend",
    chapo: (boutique: string) => `Les pièces que vous aviez choisies ${chezBoutique(boutique)}, à leur prix d'aujourd'hui.`,
    reprendre: "Reprendre ma commande",
    plusDisponible: "Plus disponible",
    epuiseTitre: "Ces pièces ne sont plus disponibles",
    epuiseChapo: "Depuis votre visite, elles sont parties. D'autres vous attendent au catalogue.",
    prixDuJour: "Les prix et la livraison sont relus au moment de commander.",
    perdu: "Ce panier n'est plus gardé",
    perduTexte: "Il a peut-être été commandé, ou il date de plus de 60 jours. La boutique vous attend.",
    catalogue: "Voir le catalogue",
  },

  /** Les favoris (lib/favoris.ts, app/_b/[boutique]/favoris). */
  favoris: {
    titre: "Mes favoris",
    chapo: "Les pièces que vous avez aimées, à leur prix et leur stock d'aujourd'hui.",
    lien: "Favoris",
    lienAria: (n: number) => (n ? `Mes favoris, ${n} pièce${n > 1 ? "s" : ""}` : "Mes favoris"),
    ajouter: (nom: string) => `Ajouter aux favoris : ${nom}`,
    retirer: (nom: string) => `Retirer des favoris : ${nom}`,
    videTitre: "Aucun favori pour l'instant",
    videTexte: "Touchez le cœur d'une pièce : elle vous attendra ici, et dans votre compte si vous êtes connecté.",
    catalogue: "Voir le catalogue",
  },

  /** La comparaison, côte à côte (structure Commerce : components/Comparaison.tsx, /comparer). */
  comparaison: {
    case: "Comparer",
    ajouter: (nom: string) => `Comparer : ${nom}`,
    retirer: (nom: string) => `Retirer de la comparaison : ${nom}`,
    barre: "Pièces à comparer",
    comparer: (n: number) => `Comparer (${n})`,
    encoreUne: "Cochez une autre pièce pour comparer.",
    effacer: "Tout retirer",
    ajoutee: (n: number, max: number) => (n >= max ? `${n} pièces à comparer : c'est le maximum, la prochaine remplacera la plus ancienne.` : `${n} pièce${n > 1 ? "s" : ""} à comparer.`),
    retiree: (n: number) => (n ? `Retirée : ${n} pièce${n > 1 ? "s" : ""} à comparer.` : "Plus rien à comparer."),
    titre: "Comparer",
    chapo: "Les pièces choisies, côte à côte : leur prix, leur stock et leurs caractéristiques d'aujourd'hui.",
    videTitre: "Rien à comparer pour l'instant",
    videTexte: "Cochez « Comparer » sur deux pièces ou plus, dans le catalogue : elles se mettent ici côte à côte.",
    differences: "Seulement les différences",
    prix: "Prix",
    stock: "Disponibilité",
    note: "Avis",
    marque: "Marque",
    reference: "Référence",
    declinaisons: "Au choix",
    sansNote: "Pas encore d'avis",
    retirerPiece: "Retirer",
    tableau: "Tableau de comparaison",
  },

  /** La structure Commerce : le grand menu, la barre d'onglets du téléphone. */
  commerce: {
    tousLesRayons: "Tous les rayons",
    grandMenu: "Les rayons de la boutique",
    toutLeRayon: (nom: string) => `Tout le rayon ${nom}`,
    rechercheTitre: "Que cherchez-vous ?",
    rayonsFrequents: "Les rayons",
    onglets: "Navigation rapide",
    accueil: "Accueil",
    rayons: "Rayons",
    rechercher: "Chercher",
    panier: "Panier",
    panierAria: (n: number) => (n ? `Panier, ${n} article${n > 1 ? "s" : ""}` : "Panier, vide"),
    compte: "Compte",
    favoris: "Favoris",
  },

  /** La structure Monoproduit : la page de vente et sa commande sur la page. */
  vente: {
    commander: "Commander",
    commanderTotal: (total: string) => `Commander · ${total}`,
    commanderAide: "Payé à la livraison, rien à régler en ligne",
    ouPanier: "Ou l'ajouter au panier",
    ajoute: "Ajouté au panier",
    commandeTitre: "Votre commande",
    commandeChapo: "Remplissez ce formulaire : vous payez à la livraison.",
    commandeChapoRappel: "Remplissez ce formulaire : nous vous appelons pour confirmer, vous payez à la livraison.",
    offreChoisie: (offre: string) => `Votre offre : ${offre}.`,
    barre: "Commander ce produit",
    indisponible: "Ce produit n'est plus disponible pour l'instant.",
    autresProduits: "Voir nos autres produits",
    rappel: (prix: string, cod: boolean) => (cod ? `Dès ${prix}, payé à la livraison.` : `Dès ${prix}.`),
  },

  /** Le site vitrine (réglage vitrine.site_vitrine) : sans commande en ligne. */
  siteVitrine: {
    interesse: "Cette pièce vous intéresse ?",
    interesseTexte: "Elle ne se commande pas en ligne : écrivez-nous ou appelez, nous vous disons sa disponibilité et comment la recevoir.",
    whatsapp: "Écrire sur WhatsApp",
    appeler: (numero: string) => `Appeler le ${numero}`,
    email: "Écrire un e-mail",
    contact: "Nous contacter",
    message: (boutique: string, piece: string, reference: string | null) =>
      `Bonjour ${boutique}, cette pièce m'intéresse : ${piece}${reference ? ` (réf. ${reference})` : ""}. `,
    sujet: (piece: string) => `Renseignement : ${piece}`,
    commandeTitre: "Ce site ne prend pas de commande en ligne",
    commandeTexte: (boutique: string) => `Pour commander, écrivez à ${boutique} ou appelez : la boutique vous répond et vous dit comment recevoir votre commande.`,
    voirLeCatalogue: "Voir le catalogue",
  },

  /** Une fiche sans photo : en demander une à la boutique (components/ContactProduit.tsx). */
  photoAbsente: {
    texte: "Pas encore de photo ici : la boutique peut vous en envoyer une.",
    whatsapp: "Demander une photo",
    message: (boutique: string, piece: string, reference: string | null) =>
      `Bonjour ${boutique}, pouvez-vous m'envoyer une photo de cette pièce : ${piece}${reference ? ` (réf. ${reference})` : ""} ? Merci.`,
  },

  /** « Prévenez-moi de son retour » (components/AlerteRetour.tsx). */
  /** Les précommandes sur arrivage (réglage catalogue.precommandes) : une
   *  déclinaison épuisée qu'un arrivage annoncé apporte se commande déjà. */
  precommande: {
    etat: "En précommande",
    titre: (jour: string) => `En précommande · arrivée prévue vers le ${jour}`,
    /** Ce que dit la fiche, selon les moyens de paiement de la boutique : une
     *  précommande payée en ligne se paie en commandant, pas à la livraison. */
    texte: (paiement: "livraison" | "les-deux" | "en-ligne") =>
      "Elle n'est pas encore en stock : commandez-la maintenant, nous l'expédions dès son arrivée. " +
      (paiement === "livraison" ? "Vous ne payez qu'à la livraison."
        : paiement === "les-deux" ? "Vous pouvez la payer à la livraison."
        : "Vous la payez en ligne en commandant."),
    reste: (n: number) => (n > 1 ? `Encore ${n} à précommander sur cet arrivage.` : "Plus qu'une à précommander sur cet arrivage."),
    bouton: "Précommander",
    valeurs: (valeurs: string, jour: string) => `${valeurs} : en précommande, arrivée prévue vers le ${jour}.`,
    ligne: (jour: string) => `Précommande · arrivée vers le ${jour}`,
    /** Les pièces d'un devis que la boutique doit encore recevoir (…_devis_pieces_a_venir) ; null : rien d'annoncé. */
    aRecevoir: (n: number, jour: string | null) => `${n} à recevoir${jour ? `, vers le ${jour}` : ""}`,
    ligneCourte: "À recevoir",
    suiteTitre: "L'arrivage",
    /** `convenu` : il règle plus tard, par chèque ou virement ; l'étape du paiement le dit déjà. */
    tunnel: (jour: string | null, enLigne: boolean, convenu = false) =>
      (jour ? `Une partie de votre commande est à recevoir : elle part dès l'arrivage, prévu vers le ${jour}. `
        : "Une partie de votre commande est à recevoir : elle part dès que tout est là. ") +
      (enLigne ? "Vous la payez maintenant, en ligne." : convenu ? "Rien n'est à payer avant." : "Vous payez à la livraison, rien avant."),
    merci: (jour: string | null, enLigne: boolean) =>
      (jour ? `Une partie est à recevoir : nous l'expédions dès l'arrivage, prévu vers le ${jour}.`
        : "Une partie est à recevoir : nous l'expédions dès que tout est là, et la boutique vous tient au courant.") +
      (enLigne ? "" : " Rien n'est à payer avant."),
    suivi: (jour: string | null) => (jour ? `Elle attend son arrivage, prévu vers le ${jour} : elle part dès qu'il est là.` : "Elle attend des pièces à recevoir : elle part dès que tout est là."),
  },
  alerte: {
    ouvrir: "Prévenez-moi de son retour",
    titre: "Nous vous écrivons dès son retour.",
    telephone: "Votre téléphone",
    email: "Votre adresse e-mail",
    parEmail: "Par e-mail plutôt",
    parTelephone: "Par téléphone plutôt",
    discret: "Il ne sert qu'à ce message, puis il est effacé.",
    envoyer: "Me prévenir",
    envoi: "Un instant…",
    notee: (contact: string, telephone: boolean) => `C'est noté : nous vous prévenons ${telephone ? "au" : "à"} ${contact} dès son retour.`,
    deja: (contact: string) => `C'est déjà noté pour ${contact} : nous vous prévenons dès son retour.`,
    erreur: "La demande n'a pas pu être notée. Réessayez dans un instant.",
    saisieTelephone: "Il manque des chiffres : un numéro tunisien en a huit, par exemple 20 123 456.",
    saisieEmail: "Cette adresse e-mail est incomplète : vous@exemple.tn, par exemple.",
    indisponibleTexte: "Choisissez une autre combinaison, ou laissez-nous un moyen de vous prévenir de son retour.",
    epuiseTexte: "Il revient bientôt.",
    ruptureExpliquee: (valeurs: string) =>
      `${valeurs} : en rupture. Choisissez-la pour qu'on vous prévienne de son retour.`,
  },
  /** La feuille d'un devis, à l'écran et sur le papier (components/FeuilleDevis.tsx). */
  feuilleDevis: {
    titre: "Devis",
    titreNumero: (numero: string) => `Devis ${numero}`,
    le: (jour: string) => `Le ${jour}`,
    valable: (jour: string) => `Valable jusqu'au ${jour}`,
    pour: "Pour",
    matricule: (x: string) => `Matricule fiscal : ${x}`,
    article: "Article",
    quantite: "Qté",
    unitaireHt: "Prix unit. HT",
    tva: "TVA",
    unitaire: "Prix unit. TTC",
    total: "Total TTC",
    articles: "Articles",
    transport: "Transport",
    transportOffert: "Offert",
    transportSelon: "Selon le gouvernorat",
    totalTtc: "Total TTC",
    totalSansTransport: "Total TTC, hors transport",
    reglement: (comment: string) => `Règlement ${comment}.`,
    enDinars: "Montants en dinars tunisiens (TND).",
    enDinarsTtc: "Montants en dinars tunisiens (TND), toutes taxes comprises.",
    bonPourAccord: "Bon pour accord",
    signature: "Date, signature et cachet",
  },
  /** La feuille d'une facture ou d'un avoir (components/FeuilleFacture.tsx). */
  feuilleFacture: {
    facture: "Facture",
    avoir: "Avoir",
    titreNumero: (genre: "facture" | "avoir", numero: string) => `${genre === "avoir" ? "Avoir" : "Facture"} ${numero}`,
    le: (jour: string) => `Le ${jour}`,
    commande: (numero: string, jour: string) => `Commande ${numero} du ${jour}`,
    livree: (jour: string) => `Livrée le ${jour}`,
    retiree: (jour: string) => `Retirée le ${jour}`,
    vendue: (numero: string, jour: string) => `Vente ${numero} du ${jour}`,
    surFacture: (numero: string, jour: string) => `Sur la facture ${numero} du ${jour}`,
    annulee: (numero: string) => `Annulée par l'avoir ${numero}`,
    pour: "Client",
    matricule: (x: string) => `Matricule fiscal : ${x}`,
    rne: (x: string) => `RNE : ${x}`,
    article: "Désignation",
    quantite: "Qté",
    unitaireTtc: "Prix unit. TTC",
    unitaire: "Prix unitaire",
    tva: "TVA",
    totalLigneHt: "Total HT",
    totalLigneTtc: "Total TTC",
    totalLigne: "Total",
    dontRemise: (montant: string) => `remise ${montant}`,
    dontRendue: (montant: string) => `pièce rendue déduite ${montant}`,
    totalHt: "Total HT",
    tvaDe: (taux: string, base: string) => `TVA ${taux} sur ${base}`,
    totalTtc: "Total TTC",
    total: "Total",
    totalAvoir: "Total de l'avoir",
    // La boutique le prend sur elle : le client paie le total de sa commande, partout le même (alpha, Nadia N094).
    timbre: "Timbre fiscal, à notre charge",
    net: "Net à payer",
    // Une facture d'avant cette règle l'ajoutait : elle se relit telle qu'elle a été donnée (alpha, Nadia N112).
    timbreEnPlus: "Timbre fiscal",
    avecTimbre: "Total avec le timbre",
    arretee: (genre: "facture" | "avoir", lettres: string) => (genre === "avoir" ? `Arrêté le présent avoir à la somme de : ${lettres}.` : `Arrêtée la présente facture à la somme de : ${lettres}.`),
    motif: (motif: string) => `Motif : ${motif}.`,
    code: (code: string) => `Remise du code ${code}.`,
    echange: (numero: string) => `Échange de la commande ${numero} : la pièce rendue est déduite.`,
    enDinars: "Montants en dinars tunisiens (TND).",
    cachet: "Cachet et signature",
    paiement: {
      avoir: (montant: string, code: string | null) => `${montant} réglés avec un avoir${code ? ` (${code})` : ""}.`,
      rienNeReste: "Rien ne reste à régler.",
      regle: (par: string) => `Réglée ${par}.`,
      // Une pièce rapportée ou un écart d'échange avant la facture : déjà déduits de ce qu'il devait.
      regleEtDeduit: (montant: string, par: string) => `${montant} réglés ${par}, le reste déduit.`,
      resteUneFoisDeduit: (reste: string, quand: string, deduit: string) => `Reste ${reste} ${quand}, ${deduit} déjà déduits.`,
      enLigne: "Payée en ligne.",
      enLigneAttendu: "À payer en ligne.",
      auMagasin: (par: string) => `Payée au magasin, ${par}.`,
      auRetrait: (par: string) => `Payée au retrait, ${par}.`,
      auRetraitAttendu: "À payer au retrait.",
      aLaLivraison: "Payée à la livraison.",
      aLaLivraisonAttendu: "À payer à la livraison, en espèces.",
    },
    rendu: {
      especes: (jour: string) => `Rendu en espèces le ${jour}.`,
      carte: (jour: string) => `Rendu sur la carte le ${jour}.`,
      virement: (jour: string) => `Rendu par virement le ${jour}.`,
      avoir: (code: string | null, jour: string) => `Remis en avoir${code ? ` (${code})` : ""} le ${jour}.`,
      deduit: (jour: string) => `Déduit de ce qui restait à régler, le ${jour}.`,
      /** Une part déduite, le reste rendu : « 27,000 TND déduits de ce qui restait à régler, 80,000 TND rendus en espèces le … ». */
      partie: (somme: string) => `${somme} déduits de ce qui restait à régler.`,
      reste: { especes: (somme: string, jour: string) => `${somme} rendus en espèces le ${jour}.`, carte: (somme: string, jour: string) => `${somme} rendus sur la carte le ${jour}.`, virement: (somme: string, jour: string) => `${somme} rendus par virement le ${jour}.` } as Record<string, (somme: string, jour: string) => string>,
      resteEnAvoir: (somme: string, code: string | null, jour: string) => `${somme} remis en avoir${code ? ` (${code})` : ""} le ${jour}.`,
    },
  },
  /** Le lien d'une facture (/facture/<jeton>) : la lire et l'imprimer, sans compte. */
  lienFacture: {
    meta: "Votre facture",
    titre: (genre: "facture" | "avoir", boutique: string) => `Votre ${genre === "avoir" ? "avoir" : "facture"} ${deNom(boutique)}`,
    chapo: "Pour la garder, imprimez-la ou enregistrez-la en PDF depuis la fenêtre d'impression.",
    chapoAvoir: "Il corrige une facture : gardez-les ensemble.",
    annulee: (numero: string) => `Cette facture est annulée par l'avoir ${numero}.`,
    aujourdhui: (dit: string) => `Où en est son règlement aujourd'hui : ${dit}. La feuille garde ce qui était vrai le jour de la facture.`,
    /** Ce qui a changé depuis la feuille (reglementDepuis). */
    depuis: {
      payee: "payée",
      aRegler: (retrait: boolean) => `à régler ${retrait ? "au retrait" : "à la livraison"}`,
      close: (quoi: "annulee" | "pasLivree" | "pasRetiree", aRendre: string | null) =>
        `la commande ${{ annulee: "est annulée", pasLivree: "n'a pas été livrée", pasRetiree: "n'a pas été retirée" }[quoi]}, ${aRendre ? `${aRendre} à rendre` : "rien n'est à régler"}`,
      sansTimbre: (dit: string, timbre: string) => `${dit}, sans le timbre de ${timbre} (il est à la charge de la boutique)`,
    },
    voirAvoir: (numero: string) => `Lire l'avoir ${numero}`,
    voirFacture: (numero: string) => `Lire la facture ${numero}`,
    imprimer: "Imprimer",
    whatsapp: "Écrire à la boutique",
    messageWhatsapp: (genre: "facture" | "avoir", numero: string) => `Bonjour, à propos de ${genre === "avoir" ? "l'avoir" : "la facture"} ${numero} : `,
    appeler: "Appeler",
    question: "Une question ?",
  },
  /** Le lien d'un devis (/devis/<jeton>) : le lire, l'accepter ou le refuser sans compte (components/RepondreDevis.tsx). */
  lienDevis: {
    meta: "Votre devis",
    titre: (boutique: string) => `Votre devis ${deNom(boutique)}`,
    chapo: (jour: string) => `Ces prix sont valables jusqu'au ${jour}. Vous pouvez répondre ici, sans créer de compte.`,
    fin: (quand: string) => `Il expire ${quand}.`,
    /** Une partie du stock est à recevoir : la boutique s'est engagée, la commande attend. */
    aVenir: (jour: string | null) => `Une partie des articles est à recevoir${jour ? `, vers le ${jour}` : ""} : vous pouvez accepter dès maintenant, votre commande part quand tout est là.`,
    imprimer: "Imprimer",
    accepter: "Accepter ce devis",
    refuser: "Refuser",
    accepterTitre: "Où vous livrer ?",
    accepterTexte: "Au prix du devis. La boutique vous appelle avant l'envoi si elle a une question.",
    nom: "Votre nom",
    frais: "Livraison",
    fraisChoisir: "Choisissez le gouvernorat",
    offerte: "Offerte",
    total: "Total",
    valider: "Accepter et commander",
    envoi: "Envoi…",
    changeAvis: "Revenir au devis",
    refuserTitre: "Refuser ce devis ?",
    refuserAide: "La boutique lira votre raison : elle peut vous en refaire un.",
    motif: "Pourquoi",
    motifExemple: "Ex. J'ai trouvé moins cher ailleurs, ou une quantité a changé.",
    confirmerRefus: "Refuser le devis",
    regleComment: (comment: string) => `Vous réglez ${comment}.`,
    erreur: "Votre réponse n'est pas partie. Vérifiez votre connexion, puis réessayez.",
    accepteTitre: "Vous avez accepté ce devis",
    accepteTexte: (numero: string) => `C'est la commande ${numero}. Pour savoir où elle en est, il vous faut ce numéro et votre téléphone.`,
    suivre: "Suivre ma commande",
    refuseTitre: "Vous avez refusé ce devis",
    refuseTexte: "Vous changez d'avis, ou une quantité a changé ? La boutique peut vous en refaire un.",
    expireTitre: "Ce devis n'est plus valable",
    expireTexte: (jour: string) => `Ses prix valaient jusqu'au ${jour}. Demandez à la boutique de vous le renvoyer.`,
    annuleTitre: "La boutique a annulé ce devis",
    whatsapp: "Écrire à la boutique",
    messageWhatsapp: (numero: string) => `Bonjour, à propos du devis ${numero} : `,
    appeler: "Appeler",
    question: "Une question ?",
  },
  /** Un devis envoyé par la boutique (lib/courriels/devis.ts). */
  courrielDevis: {
    sujet: (numero: string, boutique: string) => `Votre devis ${numero} — ${boutique}`,
    apercu: (total: string, jour: string) => `${total}, valable jusqu'au ${jour}.`,
    titre: "Votre devis est prêt",
    texte: (qui: string | null) => `${qui ? `Bonjour ${qui}, voici` : "Voici"} les prix de votre liste. Vous pouvez lire le devis en entier, l'accepter ou le refuser, sans créer de compte.`,
    unite: (prix: string) => `${prix} l'unité`,
    note: "Le mot de la boutique",
    transport: "Livraison",
    transportOffert: "Offerte",
    transportSelon: "Selon le gouvernorat",
    total: "Total TTC",
    totalSansTransport: "Total TTC, hors livraison",
    bouton: "Lire le devis et répondre",
    valable: (jour: string) => `Ces prix valent jusqu'au ${jour} ; le lien s'éteint avec eux. Il est à vous : qui l'a peut répondre au devis.`,
    raison: (boutique: string) => `Vous recevez cet e-mail parce que ${boutique} vous a fait un devis.`,
  },
  /** Une facture envoyée par la boutique (lib/courriels/factures.ts). */
  courrielFacture: {
    sujet: (genre: "facture" | "avoir", numero: string, boutique: string) => `Votre ${genre} ${numero} — ${boutique}`,
    apercu: (total: string, commande: string) => `${total}, commande ${commande}.`,
    titre: (genre: "facture" | "avoir") => `Votre ${genre}`,
    texte: (genre: "facture" | "avoir", qui: string | null, numero: string, commande: string) =>
      `${qui ? `Bonjour ${qui}, voici` : "Voici"} ${genre === "avoir" ? "l'avoir" : "la facture"} ${numero} de votre commande ${commande}. Le bouton l'ouvre en entier : vous pouvez l'imprimer ou l'enregistrer en PDF.`,
    livraison: "Livraison",
    total: "Total TTC",
    totalSansTva: "Total",
    net: "Net à payer",
    timbre: "Timbre fiscal, à notre charge",
    // Les factures d'avant cette règle (feuilleFacture.timbreEnPlus).
    totalTimbre: "Total avec le timbre",
    timbreEnPlus: "Timbre fiscal",
    bouton: (genre: "facture" | "avoir") => (genre === "avoir" ? "Ouvrir l'avoir" : "Ouvrir la facture"),
    lien: "Gardez ce lien pour vous : qui l'a peut lire ce document.",
    raison: (boutique: string) => `Vous recevez cet e-mail parce que ${boutique} vous a fait une facture.`,
  },
  /** La réponse à une demande de compte professionnel (lib/courriels/compte-pro.ts). */
  courrielPro: {
    valide: {
      sujet: (boutique: string) => `Votre compte professionnel est ouvert — ${boutique}`,
      apercu: (raison: string) => `${raison} : vos prix pro s'affichent dès maintenant.`,
      titre: "Votre compte professionnel est ouvert",
      texte: (raison: string) => `La demande de ${raison} est acceptée. Connectez-vous comme d'habitude : vos prix professionnels s'affichent sur les fiches, au panier et à la commande.`,
      bouton: "Voir le catalogue à mes prix",
    },
    refuse: {
      sujet: (boutique: string) => `Votre demande de compte professionnel — ${boutique}`,
      apercu: (raison: string) => `La réponse à la demande de ${raison}.`,
      titre: "Votre demande n'a pas été acceptée",
      texte: (raison: string) => `La boutique n'a pas ouvert de compte professionnel pour ${raison}. Vous pouvez commander au prix public, et compléter votre demande si elle a changé.`,
      bouton: "Revoir ma demande",
    },
    motif: (motif: string) => `La boutique précise : ${motif}`,
    /** La boutique l'a ouvert d'elle-même : il n'a rien demandé, on lui dit ce que c'est et comment s'en servir. */
    ouvert: {
      sujet: (boutique: string) => `${boutique} vous ouvre un compte professionnel`,
      apercu: (raison: string) => `${raison} : vos prix professionnels vous attendent.`,
      titre: "Vos prix professionnels vous attendent",
      texte: (raison: string) => `La boutique a ouvert un compte professionnel à ${raison}. Connectez-vous avec cette adresse e-mail ou avec votre numéro : vos prix s'affichent sur les fiches, au panier et à la commande.`,
      bouton: "Me connecter",
      raison: (boutique: string) => `Vous recevez cet e-mail parce que ${boutique} vous a ouvert un compte professionnel.`,
    },
    smsOuvert: (boutique: string) => `${boutique} vous ouvre un compte professionnel. Connectez-vous avec ce numéro : vos prix pro s'affichent.`,
    raison: (boutique: string) => `Vous recevez cet e-mail parce que vous avez demandé un compte professionnel à ${boutique}.`,
    smsValide: (boutique: string) => `${boutique} : votre compte professionnel est ouvert. Connectez-vous : vos prix pro s'affichent.`,
    smsRefuse: (boutique: string) => `${boutique} : votre demande de compte professionnel n'est pas acceptée. La raison est dans votre compte.`,
  },

  /** Garder une trace de sa commande, sur la page de fin (components/GarderCommande.tsx). */
  garder: {
    titre: "Gardez une trace",
    numero: "Notez ce numéro :",
    copier: "Copier",
    copie: "Copié",
    aide: "Avec votre téléphone, il retrouve la commande à tout moment :",
    parEmail: (email: string | null) => (email ? `La confirmation part à ${email}.` : "La confirmation part à votre adresse e-mail."),
    /** Plus tard, elle est partie : la page se relit confirmée, ou en route. */
    parEmailEnsuite: (email: string | null) => `Les nouvelles de cette commande vont à ${email ?? "votre adresse e-mail"}.`,
    parSms: "Un SMS vous arrive à chaque étape.",
    parWhatsapp: "Un message WhatsApp vous arrive à chaque étape.",
    email: "Recevoir la confirmation par e-mail",
    /** Ni e-mail donné, ni SMS chez cette boutique : le dire (bêta, Hajer H035 : « Zohra ne saura jamais que c'est prêt »). */
    sansEmail: (retrait: boolean) => (retrait
      ? "Sans e-mail, aucun message ne vous dira que votre commande est prête : revenez la suivre avec son numéro."
      : "Sans e-mail, aucun message ne vous dira où en est votre colis : revenez le suivre avec ce numéro."),
    aucunMessage: "Cette boutique n'envoie pas de message : revenez suivre votre commande avec son numéro.",
    envoyer: "L'envoyer",
    envoi: "Envoi…",
    deja: "Une adresse est déjà notée : elle se change dans « Mes informations ».",
    erreur: "L'adresse n'a pas pu être notée. Réessayez dans un instant.",
    whatsapp: "L'envoyer à la boutique sur WhatsApp",
    messageWhatsapp: (numero: string, total: string) => `Bonjour, je viens de passer la commande ${numero} (${total}) sur votre boutique.`,
  },

  /** Corriger sa commande tant que la boutique ne l'a pas confirmée (components/CorrigerCommande.tsx). */
  corriger: {
    ouvrir: "Corriger le nom, le téléphone ou l'adresse",
    ouvrirNom: "Corriger le nom ou le téléphone",
    // Au suivi par numéro, on est entré avec le téléphone : il ne s'y change pas.
    // Sans compte, c'est une demande : la boutique rappelle le numéro de la commande, puis l'applique (clients N062).
    ouvrirSuivi: "Faire corriger le nom ou l'adresse",
    ouvrirNomSuivi: "Faire corriger le nom",
    /** À retirer au magasin, choisi par erreur : une adresse, et elle part (bêta, Hajer H036, Slim S033). */
    livrer: "La faire livrer plutôt",
    texteLivrer: "Écrivez l'adresse : les frais de livraison se lisent avant que rien ne change.",
    voirFrais: "Voir les frais",
    fraisLivrer: (frais: string) => `Livraison à cette adresse : ${frais}, au lieu du retrait au magasin.`,
    fraisLivrerOfferts: "Livraison offerte à cette adresse, au lieu du retrait au magasin.",
    accepterLivrer: "D'accord, la faire livrer",
    revenirRetrait: "Garder le retrait",
    livree: "C'est noté : elle vous sera livrée. La boutique le voit.",
    carnet: "Corriger aussi cette adresse dans mon carnet",
    uneFaute: "Une faute ?",
    texte: "La boutique ne l'a pas encore confirmée : ce que vous corrigez ici part avec la commande.",
    texteSuivi: "Écrivez le nom, l'adresse, ou les deux. La boutique vous appelle au numéro de la commande, puis la corrige. L'adresse que la commande porte ne s'affiche pas ici : ce numéro et ce téléphone ne suffisent pas à la lire.",
    texteLivrerSuivi: "Écrivez l'adresse : vous lirez les frais de livraison avant d'envoyer, puis la boutique vous appelle au numéro de la commande.",
    demander: "Demander la correction",
    accepterDemande: "D'accord, le demander",
    demandee: "C'est demandé : la boutique vous appelle au numéro de la commande avant de la changer.",
    enregistrer: "Enregistrer",
    envoi: "Enregistrement…",
    fermer: "Fermer",
    faite: "C'est corrigé : la boutique le voit.",
    nouveauxFrais: (apres: string, avant: string) => `Livraison à cette adresse : ${apres} (avant : ${avant}).`,
    nouveauTotal: (total: string) => `Vous paierez ${total}.`,
    /** Au suivi, ou depuis le carnet d'adresses : on ne sait pas qui paie à la porte, on ne le dit pas (clients N082). */
    totalPasse: (total: string) => `Le total passe à ${total}.`,
    accepter: "D'accord, corriger",
    revenir: "Garder l'ancienne",
    proposition: (numero: string) => `Votre commande ${numero} garde l'ancienne adresse : l'envoyer à celle-ci ?`,
    propositionNom: (numero: string) => `Votre commande ${numero} garde l'ancien nom : le corriger aussi ?`,
    appliquer: "Oui, corriger la commande",
    laisser: "Non, la laisser",
    appliquee: (numero: string) => `La commande ${numero} est corrigée aussi.`,
    refus: {
      reglage: "La boutique préfère l'entendre de vous : dites-le-lui quand elle vous appelle, ou écrivez-lui.",
      confirmee: "La boutique vient de la confirmer : dites-lui la bonne adresse au plus vite, le colis se prépare.",
      facturee: "Sa facture est déjà faite : voyez avec la boutique.",
      payee: "Elle est déjà payée, et la livraison à cette adresse n'a pas le même prix : voyez avec la boutique.",
      devis: "Elle vient d'un devis, au prix convenu : voyez avec la boutique pour une autre région.",
      echange: "C'est un échange : voyez avec la boutique pour vous le faire livrer.",
      hors_zone: "La boutique ne livre pas ce gouvernorat.",
      introuvable: "Cette commande n'est pas retrouvée. Rechargez la page.",
      anonyme: "Votre session a expiré : reconnectez-vous pour la corriger.",
      essais: "Trop d'essais : réessayez dans une heure, ou appelez la boutique.",
      change_avis: "Une correction a déjà été demandée puis retirée plusieurs fois aujourd'hui : appelez la boutique.",
      nom: "Il manque le nom : deux lettres au moins.",
      telephone: "Le téléphone compte huit chiffres : 20 123 456.",
      telephone_suivi: "Le téléphone se corrige dans « Mes commandes », ou auprès de la boutique.",
      telephone_refuse: "La boutique ne peut pas prendre ce numéro : voyez avec elle.",
      connexion: "Cette commande est celle d'un compte : connectez-vous pour la corriger.",
      recoit_suivi: "Qui reçoit le colis se change dans « Mes commandes », ou auprès de la boutique.",
      recoit_nom: "Il manque le nom de la personne qui reçoit le colis.",
      recoit_telephone: "Le téléphone de la personne qui reçoit compte huit chiffres : 20 123 456.",
      ligne1: "Il manque l'adresse : la rue et le numéro, l'immeuble ou un repère.",
      ville: "Il manque la ville ou la délégation.",
      gouvernorat: "Choisissez le gouvernorat.",
      code_postal: "Le code postal compte quatre chiffres.",
      erreur: "Ce n'est pas passé. Réessayez dans un instant.",
    } as Record<string, string>,
  },

  /** Un cadeau, un colis pour sa mère : qui reçoit, et le numéro que le livreur appelle (tunnel, correction). */
  recoit: {
    autre: "Quelqu'un d'autre reçoit le colis",
    aide: "Le livreur appelle ce numéro ; sans lui, il appelle le vôtre. Pour la commande, la boutique s'adresse toujours à vous.",
    nom: "Qui reçoit le colis",
    telephone: "Son téléphone",
    pour: (nom: string) => `Pour ${nom}`,
    nomManque: "Écrivez le nom de la personne qui reçoit.",
    telephoneManque: "Huit chiffres, par exemple 20 123 456.",
    /** Payer à la remise, c'est faire payer qui ouvre la porte : toujours dit (alpha, clients N074). */
    paie: (montant: string | null) => (montant ? `La personne qui reçoit paiera ${montant} au livreur.` : "La personne qui reçoit paiera le livreur."),
    paieEnLigne: "Pour qu'elle n'ait rien à payer, réglez en ligne, à l'étape 3.",
    rienAPayer: "Vous payez en ligne : elle n'aura rien à régler au livreur.",
    /** Finalement payé à la livraison, et par qui reçoit. */
    paieNote: (montant: string) => `C'est noté : la personne qui reçoit le colis réglera ${montant} au livreur.`,
    /** Le paiement en ligne n'a pas répondu, et ce n'est pas l'acheteur qui ouvre la porte. */
    paiementIndisponible: "Le paiement en ligne n'a pas répondu : votre commande est bien passée, et la personne qui reçoit le colis la réglera au livreur.",
    /** La page de fin : ce n'est pas « vous réglez ». */
    suitePaie: (montant: string) => `La personne qui reçoit le colis règle ${montant} en espèces au livreur. Elle peut refuser le colis à la remise.`,
    suiteRien: "Rien à payer au livreur, tout est réglé. La personne qui reçoit le colis peut le refuser à la remise.",
    suitePayee: "Rien à régler au livreur : il remet simplement le colis à la personne qui le reçoit.",
  },

  /** Commander pour offrir (réglage commande.cadeau, …_cadeau) : ni prix sur le colis, ni prix dedans. */
  cadeau: {
    case: "C'est un cadeau",
    aide: "Le prix n'est écrit ni sur le colis, ni dedans.",
    aideRetrait: "La boutique vous remet un papier sans prix, à joindre au cadeau.",
    mot: "Votre mot à joindre",
    motAide: "La boutique l'imprime et le joint à votre cadeau. Pensez à signer.",
    motExemple: "Joyeux anniversaire Rim. Karim",
    /** Payer soi-même, avant l'envoi (…_c_est_moi_qui_paie) : comment, dit avant de commander et après. */
    jePaie: "C'est moi qui paie",
    jePaieAide: "Sinon, le livreur fait payer la personne qui reçoit le colis.",
    jePaieComment: (montant: string | null) => `Vous payez ${montant ?? "votre commande"} avant l'envoi : passez à la boutique, ou attendez son appel pour convenir du moyen. Une fois payée, le livreur ne demande rien.`,
    jePaieCourt: "Vous payez avant l'envoi : à la boutique, ou comme convenu quand elle vous appelle.",
    ellePaieRien: "Vous payez avant l'envoi : une fois votre paiement reçu, le livreur ne lui demande rien.",
    suiteJePaieTitre: "Votre paiement",
    suiteJePaie: (montant: string) => `Vous payez ${montant} avant l'envoi : passez à la boutique, ou attendez son appel pour convenir du moyen.`,
    /** Confirmée, par un appel ou d'office : plus d'appel à attendre. Et ce qui arrive si le colis part sans ce paiement. */
    suiteJePaieConfirmee: (montant: string) => `Vous payez ${montant} avant l'envoi : à la boutique, ou comme convenu avec elle. Rien de convenu ? Appelez-la.`,
    sansSonPaiement: (autre: boolean) => (autre ? "Sans votre paiement, le livreur le demande à la personne qui reçoit." : "Sinon, vous réglez au livreur."),
    suiteJePaieRemise: "Une fois votre paiement reçu, le livreur remet le colis sans rien demander.",
    merci: "C'est un cadeau : le prix n'est écrit ni sur le colis, ni dedans.",
    merciMot: (mot: string) => `Votre mot : « ${mot} »`,
  },

  suivi: {
    titre: "Suivre ma commande",
    etiquette: "Sans compte",
    // « Dans le message de confirmation » : la plupart des boutiques n'en envoient pas (N013).
    chapo: "Il faut deux choses : le numéro de la commande, affiché à la fin de l'achat, et le téléphone qui l'a passée.",
    numero: "Numéro de commande",
    numeroAide: (exemple: string) => `Par exemple ${exemple}`,
    telephone: "Téléphone",
    chercher: "Voir où elle en est",
    recherche: "Recherche…",
    introuvable: "Aucune commande ne correspond à ce numéro et à ce téléphone. Vérifiez l'un et l'autre, ou appelez la boutique.",
    erreur: "Le suivi ne répond pas pour l'instant. Réessayez dans un moment.",
    compte: "Vous avez un compte ? Toutes vos commandes sont dans « Mes commandes ».",
    autre: "Suivre une autre commande",
    /** La commande d'un compte ne se change pas avec un numéro et un téléphone, que d'autres connaissent (clients N062). */
    connexion: (corriger: boolean, annuler: boolean) =>
      `Pour ${corriger && annuler ? "la corriger ou l'annuler" : corriger ? "la corriger" : "l'annuler"}, connectez-vous : un code vous est envoyé. Ce numéro et ce téléphone suffisent à la suivre, pas à la changer.`,
    meConnecter: "Me connecter avec un code",
  },

  /** La vitrine fermée, ce que ses clients gardent (lib/boutique-fermee.ts ; alpha, clients N070, console N106). */
  fermee: {
    titre: {
      suspendue: (nom: string) => `${nom} est fermée en ce moment`,
      fermee: (nom: string) => `${nom} a fermé`,
      pause: (nom: string) => `${nom} fait une pause`,
    },
    achat: {
      suspendue: "Elle ne prend pas de nouvelle commande.",
      fermee: "Elle ne prend plus de commande.",
      pause: "Son catalogue revient bientôt.",
    },
    /** À une page restée ouverte, qui passait commande quand la boutique a fermé (alpha, console N126). */
    laBoutique: "La boutique",
    plusDeCommande: {
      suspendue: (nom: string) => `${nom} ne prend plus de commandes pour l'instant.`,
      fermee: (nom: string) => `${nom} a fermé et ne prend plus de commandes.`,
      pause: (nom: string) => `${nom} fait une pause et ne prend pas de commandes pour l'instant.`,
    },
    panierGarde: "Rien n'a été commandé. Votre panier est gardé : vous le retrouverez ici quand elle rouvrira.",
    rienCommande: "Rien n'a été commandé, et rien ne vous sera demandé.",
    /** Suspendue pour fraude : les liens qui suivent mènent à SkanEcom, pas à la boutique. */
    skanecomRepond: "Une question ? SkanEcom, qui héberge cette boutique, vous répond :",
    /** Elle réessaie après une réponse perdue, et l'on ne peut pas encore savoir si le premier envoi est passé. */
    peutEtrePassee: "La boutique ne prend pas de commandes en ce moment. Votre premier envoi est peut-être arrivé, et nous ne pouvons pas encore le vérifier. Revenez ici un peu plus tard : s'il est passé, cette page vous le dira.",
    /** La page de fin d'une commande passée juste avant la fermeture. */
    passee: (numero: string) => `Votre commande ${numero} est bien enregistrée`,
    passeeTexte: {
      suspendue: (nom: string) => `Il n'y a rien à renvoyer. ${nom} est fermée en ce moment : vous suivez votre commande ici, et vous lui écrivez.`,
      fermee: (nom: string) => `Il n'y a rien à renvoyer. ${nom} a fermé depuis : vous suivez votre commande ici, et vous pouvez encore l'annuler tant qu'elle n'est pas partie.`,
    },
    gesteImpossible: "Votre demande n'est pas partie.",
    reste: "Vos commandes déjà passées restent ici : vous les suivez, vous lui écrivez, et vous annulez ce qui peut encore l'être.",
    /** Les sept derniers jours d'une boutique qui ferme à une date (alpha, console N128). */
    bientot: {
      titre: (nom: string, quand: string) => `${nom} ferme ${quand}.`,
      ceSoir: "ce soir",
      auSoir: (jour: string) => `le ${jour} au soir`,
      vitrine: "Vous pouvez commander jusque-là, et vos commandes restent suivies ici après.",
      siteVitrine: "Une question, une demande ? C'est le moment.",
      commander: (numero: string | null) => `Votre commande restera suivie ici après. Pour un échange ou une question, joignez-la avant${numero ? ` : ${numero}` : ""}.`,
    },
    /** Suspendue pour fraude : un fait, une prudence, et à qui parler. */
    fraude: "SkanEcom, qui héberge cette boutique, l'a fermée le temps d'une vérification. N'envoyez pas d'argent d'avance pour une commande qui n'est pas arrivée.",
    joindre: (nom: string) => `Joindre ${nom}`,
    joindreSkanecom: "Joindre SkanEcom",
    appeler: (numero: string) => `Appeler le ${numero}`,
    whatsapp: "WhatsApp",
    sansContact: "Elle n'a laissé ni numéro ni e-mail : écrivez-lui sous votre commande, elle reçoit votre message.",
    sansContactFraude: "Écrivez votre message sous votre commande : il est gardé.",
    suivre: "Suivre ma commande",
    compte: "Mon compte",
    navigation: "Vos commandes",
    connexion: "Retrouver mes commandes",
    /** Fermée pour de bon : un code ne part qu'à qui y a déjà commandé. */
    code: "Un code part si vous avez déjà commandé ici avec ce numéro ou cet e-mail.",
    /** À la place de « la boutique vous appelle », qui promettait pour elle. */
    commande: {
      recue: {
        suspendue: "Pas encore confirmée. La boutique est fermée en ce moment : elle peut vous appeler plus tard que prévu.",
        fermee: "Pas encore confirmée, et la boutique a fermé : sans nouvelle de sa part, ne l'attendez plus.",
      },
      confirmee: {
        suspendue: "Confirmée, mais la boutique est fermée en ce moment : demandez-lui si elle part toujours.",
        fermee: "Confirmée, mais la boutique a fermé depuis : demandez-lui si elle part toujours.",
      },
      expediee: {
        suspendue: "En route : le colis est parti, la fermeture de la boutique ne l'arrête pas. Le livreur vous appelle avant de passer.",
        fermee: "En route : le colis est parti, la fermeture de la boutique ne l'arrête pas. Le livreur vous appelle avant de passer.",
      },
      /** Quelqu'un d'autre reçoit le colis, et le livreur a son numéro. */
      expedieeAutre: {
        suspendue: "En route : le colis est parti, la fermeture de la boutique ne l'arrête pas. Le livreur appelle la personne qui reçoit avant de passer.",
        fermee: "En route : le colis est parti, la fermeture de la boutique ne l'arrête pas. Le livreur appelle la personne qui reçoit avant de passer.",
      },
      /** « Demandez-lui » : son numéro ne se lit pas toujours (elle n'en a pas donné, ou elle est suspendue pour fraude). */
      prete: {
        suspendue: "Prête au magasin. La boutique est fermée en ce moment : demandez-lui avant de venir.",
        fermee: "Prête au magasin, mais la boutique a fermé : demandez-lui avant de venir.",
      },
    } as Record<string, Partial<Record<string, string>>>,
    dejaPayee: "Elle est déjà payée : si elle ne part pas, la boutique doit vous rembourser.",
    dejaRegle: (montant: string) => `Vous avez déjà réglé ${montant} : si elle ne part pas, la boutique doit vous rendre cet argent.`,
  },

  pages: {
    miseAJour: (date: string) => `Mise à jour le ${date}`,
    questionsAide: "Vous ne trouvez pas votre réponse ?",
    ecrireNous: "Écrivez-nous",
  },

  /** Les conseils de la boutique (migration …_conseils) : la liste, un conseil, ceux qu'une fiche ou un rayon cite. */
  conseils: {
    titre: "Conseils",
    surtitre: "Conseil",
    chapo: (boutique: string) => `Choisir, utiliser, entretenir : les conseils de la boutique ${boutique}.`,
    lire: "Lire le conseil",
    minutes: (n: number) => `${n} min de lecture`,
    par: (auteur: string) => `Par ${auteur}`,
    publieLe: (date: string) => `Publié le ${date}`,
    misAJour: (date: string) => `Mis à jour le ${date}`,
    sommaire: "Dans ce conseil",
    produits: "Les produits de ce conseil",
    produitsChapo: "Leur prix et leur disponibilité, à jour.",
    rayons: "Les rayons de ce conseil",
    autres: "D'autres conseils",
    tous: "Tous les conseils",
    lies: "Nos conseils",
    liesProduit: "Pour bien choisir",
    liesRayon: "Pour bien choisir dans ce rayon",
    liesRecherche: "Nos conseils sur ce sujet",
    une: "À lire d'abord",
  },

  /* L'aperçu d'un brouillon d'apparence, ouvert hors du backoffice. */
  /** Le guide des pointures de la fiche d'un soulier (components/GuidePointures.tsx). */
  pointures: {
    titre: "Guide des pointures",
    mesurer: "Posez le pied sur une feuille, le talon contre un mur, et mesurez du mur au bout de l'orteil le plus long. Mesurez les deux pieds, en fin de journée, et gardez le plus grand.",
    pointure: "Pointure",
    pied: "Longueur du pied",
    indicatif: "Un repère : chaque marque chausse un peu différemment. Entre deux pointures, prenez la plus grande.",
  },

  /** Le ruban des boutiques de démonstration (components/RubanDemonstration.tsx). */
  demonstration: {
    titre: "Boutique de démonstration",
    fictif: "Rien n'est livré ni payé.",
    appel: "Vous voulez la même ?",
    piedAppel: "Demander ma boutique",
    feuilleTitre: "Votre boutique, comme celle-ci",
    feuilleTexte: "Ce site est une démonstration SkanEcom : une vraie boutique en ligne, son catalogue, ses commandes payées à la livraison, son backoffice. Laissez-nous votre numéro, nous vous rappelons pour parler de la vôtre.",
    commerce: "Votre commerce",
    contact: "Votre nom (facultatif)",
    telephone: "Votre téléphone",
    envoyer: "Être rappelé",
    mention: "Votre numéro sert à vous rappeler, rien d'autre.",
    manqueCommerce: "Le nom de votre commerce, pour savoir qui rappeler.",
    manqueTelephone: "Un numéro à huit chiffres, pour vous rappeler.",
    merciTitre: "C'est noté",
    merciTexte: "Nous vous rappelons très vite pour parler de votre boutique.",
    continuer: "Continuer la visite",
    fermer: "Fermer",
  },

  apercu: {
    bandeau: "Aperçu du brouillon : les visiteurs voient encore la version publiée.",
    quitter: "Quitter l'aperçu",
  },

  seo: {
    gabaritTitre: (nom: string) => `%s | ${nom}`,
    // La boutique sans description réglée : ce qu'elle promet vraiment, comme un rayon
    // (cod : le paiement à la livraison ; null : un site vitrine, sans commande en ligne).
    descriptionSite: (nom: string, cod: boolean | null) =>
      cod === null
        ? `${nom} : le catalogue en ligne. Pour commander, contactez la boutique.`
        : `${nom} : stock réel, prix en dinars, ${cod === false ? "livraison" : "paiement à la livraison"} partout en Tunisie.`,
    catalogueDescription: (nom: string, cod: boolean | null) =>
      cod === null
        ? `Le catalogue ${nom}. Pour commander, contactez la boutique.`
        : `Le catalogue ${nom} : stock réel, prix en dinars, ${cod ? "paiement à la livraison" : "livraison"} partout en Tunisie.`,
    // Un rayon sans description (ou d'un mot) : son nom, la boutique, et ce qu'elle promet vraiment.
    rayonDescription: (rayon: string, boutique: string, court: string, cod: boolean | null) =>
      `${rayon} ${chezBoutique(boutique)}${court ? ` : ${court.replace(/[.\s]+$/, "")}` : ""}.${cod === null ? "" : cod ? " Prix en dinars, paiement à la livraison partout en Tunisie." : " Prix en dinars, livraison partout en Tunisie."}`,
    // Une liste filtrée devenue page (« Perceuses STANLEY ») : ce qu'elle réunit, chez qui.
    filtreDescription: (titre: string, boutique: string, n: number, cod: boolean) =>
      `${titre} ${chezBoutique(boutique)} : ${n} produits, stock réel. Prix en dinars, ${cod ? "paiement à la livraison" : "livraison"} partout en Tunisie.`,
    // La liste des conseils : la boutique et les titres de ses conseils, rien d'autre.
    conseilsDescription: (boutique: string, titres: string[]) =>
      `${boutique} — ${titres.length > 1 ? `${titres.length} conseils` : "un conseil"} : ${titres.map((x) => `« ${x} »`).join(", ")}.`,
    produitDescription: (nom: string, prix: string, cod: boolean | null) =>
      `${nom} — ${prix}.${cod === null ? " Pour le commander, contactez la boutique." : cod ? " Paiement à la livraison partout en Tunisie." : " Livraison partout en Tunisie."}`,
    // Les pages 2 et suivantes d'une liste : leur rang, au titre comme à la description (le point final cède la place).
    pageN: (texte: string, page: number) => `${texte.replace(/[\s.]+$/, "")} — page ${page}`,
    rechercheTitre: "Recherche",
    // llms.txt : la boutique résumée pour les assistants (app/_b/[boutique]/llms.txt).
    llms: {
      pays: "Boutique en ligne tunisienne ; prix en dinars tunisiens (TND), toutes taxes comprises.",
      cod: "Paiement à la livraison, en espèces.",
      retrait: (ville: string) => `Retrait possible au magasin, à ${ville}.`,
      catalogue: "Catalogue",
      nbProduits: (n: number) => `${n} produit${n > 1 ? "s" : ""}`,
      informations: "Informations",
      contact: "Contact",
      plan: "Plan du site (toutes les pages)",
      conseils: "Conseils",
      flux: "Liste des produits, prix et stock (flux XML)",
    },
  },

  /* Les e-mails : ceux que reçoivent l'acheteur (au nom de la boutique) et
     l'équipe (au nom de la plateforme). Sujets courts, un seul geste par
     e-mail, jamais de publicité. */
  courriels: {
    plateforme: "SkanEcom",
    code: {
      sujet: (marque: string) => `Votre code de connexion — ${marque}`,
      apercu: (code: string) => `${code} : votre code pour vous connecter.`,
      titre: "Votre code de connexion",
      texte: (marque: string) => `Voici le code pour vous connecter à ${marque} et suivre vos commandes.`,
      consigne: "Tapez ce code sur la page où vous l'avez demandé.",
      legende: "À usage unique · ne le communiquez à personne",
    },
    /** Un compte qui existe déjà, ajouté à une équipe : pas de lien, son mot de passe à lui. */
    acces: {
      sujet: (marque: string) => `Votre accès à ${marque}`,
      apercu: "Entrez avec votre adresse et votre mot de passe.",
      titre: (marque: string) => `Votre accès à ${marque}`,
      texte: "Un accès à l'équipe vient de vous être ouvert. Entrez avec votre adresse e-mail et votre mot de passe. Pas encore de mot de passe, ou oublié ? « Mot de passe oublié », sur la page de connexion, vous en fait choisir un par e-mail.",
      bouton: "Ouvrir la page de connexion",
      ignorer: "Cet accès ne vous dit rien ? Ignorez ce message : sans votre mot de passe, personne n'entre à votre place.",
    },
    invitation: {
      sujet: (marque: string) => `Votre accès à ${marque}`,
      apercu: "Choisissez votre mot de passe pour entrer.",
      titre: (marque: string) => `Votre accès à ${marque}`,
      texte: (marque: string) => `${marque} vous ouvre son backoffice : les commandes, les produits, les clients, selon votre rôle. Choisissez votre mot de passe, et vous y êtes.`,
      /** Le propriétaire d'une boutique neuve : ce qui l'attend, et combien de temps ça prend. */
      sujetPrete: (boutique: string) => `Votre boutique ${boutique} est prête à monter`,
      titrePrete: (boutique: string) => `${boutique} vous attend`,
      textePrete: (boutique: string) => `La boutique ${boutique} est créée chez SkanEcom. Choisissez votre mot de passe : vous y entrez aussitôt, depuis votre téléphone ou un ordinateur.`,
      suite: "Un premier article, une photo, un prix, et vous voyez déjà votre vitrine. Personne d'autre que vous et votre équipe ne la voit avant l'ouverture : vous pouvez tout essayer.",
      /** Ce que coûte la boutique, dit avant le mot de passe (alpha, 23/12 : découvert après, dans les Réglages). */
      offre: (offre: string) => `Votre abonnement : ${offre.charAt(0).toLowerCase()}${offre.slice(1)}. Vous le retrouvez à tout moment dans Réglages, Abonnement.`,
      bouton: "Choisir mon mot de passe",
    },
    /** L'accusé d'une demande laissée sur le site de SkanEcom (app/_site/demander). */
    demandeRecue: {
      sujet: "Votre demande de boutique est bien arrivée",
      apercu: "Nous vous rappelons au numéro que vous avez laissé.",
      titre: "Merci, c'est noté.",
      texte: "Nous avons bien reçu votre demande. Nous vous rappelons au numéro que vous avez laissé, pour parler de votre boutique et vous montrer la démonstration de votre métier.",
      suite: "D'ici là, réunissez ce que vous avez déjà : quelques photos de vos articles, vos prix, et la façon dont vous livrez aujourd'hui. Rien n'est obligatoire.",
      ignorer: "Vous n'avez rien demandé ? Quelqu'un a sans doute tapé votre adresse par erreur : ignorez ce message, vous n'en recevrez pas d'autre.",
      raison: "Vous recevez cet e-mail parce que cette adresse a été laissée sur le site de SkanEcom.",
    },
    motDePasse: {
      sujet: (marque: string) => `Nouveau mot de passe — ${marque}`,
      apercu: "Le lien pour choisir un nouveau mot de passe.",
      titre: "Choisir un nouveau mot de passe",
      texte: "Vous avez demandé à changer de mot de passe. Le lien ci-dessous vous y mène.",
      bouton: "Choisir un nouveau mot de passe",
    },
    changementEmail: {
      sujet: (marque: string) => `Confirmez votre nouvelle adresse — ${marque}`,
      apercu: (code: string) => `${code} : le code pour confirmer votre nouvelle adresse.`,
      titre: "Confirmez votre nouvelle adresse",
      texte: "Tapez ce code sur la page où vous avez changé d'adresse e-mail.",
      legende: "À usage unique · ne le communiquez à personne",
    },
    lettre: {
      sujet: (marque: string) => `Confirmez votre inscription à la lettre — ${marque}`,
      apercu: "Un clic pour confirmer : rien ne vous sera envoyé avant.",
      titre: "Confirmez votre inscription",
      texte: (marque: string) => `Vous avez demandé à recevoir la lettre ${deNom(marque)}. Confirmez d'un clic, et elle vous arrivera.`,
      bouton: "Confirmer mon inscription",
      validite: "Ce lien vaut sept jours. Sans confirmation, votre adresse est effacée.",
      desinscrire: "Vous changerez d'avis ? Ce même lien vous désinscrit, à tout moment.",
      ignorer: "Vous n'avez rien demandé ? Ignorez ce message : sans votre clic, vous ne recevrez rien.",
      dejaSujet: (marque: string) => `Vous êtes déjà inscrit à la lettre — ${marque}`,
      dejaApercu: "Rien à faire : votre inscription est confirmée.",
      dejaTitre: "Vous êtes déjà inscrit",
      dejaTexte: (marque: string) => `Votre adresse reçoit déjà la lettre ${deNom(marque)} : il n'y a rien à faire. Chaque lettre porte le lien pour vous désinscrire.`,
      raison: (marque: string) => `Vous recevez cet e-mail parce que votre adresse a été inscrite à la lettre ${deNom(marque)}.`,
    },
    commande: {
      recue: {
        sujet: (numero: string, marque: string) => `Commande ${numero} reçue — ${marque}`,
        apercu: "Merci. Nous vous appelons pour la confirmer, puis nous la préparons.",
        titre: "Merci, votre commande est reçue",
        texte: (numero: string) => `Votre commande ${numero} est bien arrivée. Nous vous appelons très vite pour la confirmer, puis nous la préparons.`,
      },
      confirmee: {
        sujet: (numero: string, marque: string) => `Commande ${numero} confirmée — ${marque}`,
        apercu: "Nous la préparons.",
        titre: "Votre commande est confirmée",
        texte: (numero: string, retrait: boolean) => retrait
          ? `Votre commande ${numero} est confirmée : nous la préparons, et vous dirons quand venir la retirer.`
          : `Votre commande ${numero} est confirmée : nous la préparons. Un e-mail vous dira quand elle part.`,
      },
      expediee: {
        sujet: (numero: string, marque: string, retrait: boolean) => retrait ? `Commande ${numero} prête au retrait — ${marque}` : `Votre commande ${numero} est en route — ${marque}`,
        /** `autre` : il a laissé le numéro de qui reçoit, c'est lui que le livreur appelle. */
        apercu: (retrait: boolean, autre = false) => retrait ? "Elle vous attend au magasin." : autre ? "Le livreur appellera la personne qui reçoit avant de passer." : "Le livreur vous appellera avant de passer.",
        titre: (retrait: boolean) => retrait ? "Votre commande vous attend" : "Votre commande est en route",
        texte: (numero: string, retrait: boolean, magasin?: string, autre = false) => retrait
          ? `Votre commande ${numero} est prête : elle vous attend ${magasin ? `à : ${magasin}` : "au magasin"}.`
          : `Votre commande ${numero} a été remise au livreur. Il ${autre ? "appellera la personne qui reçoit" : "vous appellera"} avant de passer.`,
      },
      livree: {
        sujet: (numero: string, marque: string) => `Commande ${numero} : merci — ${marque}`,
        apercu: "Elle vous a été remise. Merci de votre confiance.",
        titre: "Merci pour votre commande",
        texte: (numero: string) => `Votre commande ${numero} vous a été remise. Une question, un souci ? Contactez-nous : nous sommes là.`,
        /** Quelqu'un d'autre l'a reçue. */
        apercuAutre: "Elle a été remise. Merci de votre confiance.",
        texteAutre: (numero: string) => `Votre commande ${numero} a été remise à la personne que vous aviez indiquée. Une question, un souci ? Contactez-nous : nous sommes là.`,
        // L'invitation à donner son avis (réglage avis.invitation).
        avis: "Ce que vous en pensez aide le prochain acheteur à choisir : deux minutes suffisent, depuis votre compte.",
        boutonAvis: "Donner mon avis",
      },
      annulee: {
        sujet: (numero: string, marque: string) => `Commande ${numero} annulée — ${marque}`,
        apercu: "Elle ne vous sera pas livrée.",
        titre: "Votre commande est annulée",
        texte: (numero: string) => `Votre commande ${numero} est annulée : elle ne vous sera pas livrée, et vous n'avez rien à payer.`,
        motif: (motif: string) => `Motif : ${motif}`,
        /** Annulée par lui-même : une confirmation, pas une nouvelle (bêta, Hajer H026). */
        parVous: (numero: string) => `Vous avez annulé votre commande ${numero} : rien ne vous sera livré ni demandé.`,
        auTelephone: (numero: string) => `Comme convenu au téléphone, votre commande ${numero} est annulée : rien ne vous sera livré ni demandé.`,
        delai: (numero: string) => `Nous n'avons pas confirmé votre commande ${numero} à temps : elle est annulée, et vous n'avez rien à payer.`,
        /** Payée en ligne : jamais « rien à payer » à qui a déjà payé. */
        payee: (numero: string, par: "appel" | "demande" | null) => `${par === "appel" ? "Comme convenu au téléphone, votre" : par ? "À votre demande, votre" : "Votre"} commande ${numero} est annulée : elle ne vous sera pas livrée.`,
        /** Sur une demande du suivi, sans se connecter : ce n'est peut-être pas la sienne. */
        suivi: (numero: string) => `La commande ${numero} est annulée, sur une demande faite au suivi, sans se connecter : rien ne vous sera livré ni demandé. Si ce n'est pas vous, dites-le-nous tout de suite.`,
        payeeSuivi: (numero: string) => `La commande ${numero} est annulée, sur une demande faite au suivi, sans se connecter : elle ne vous sera pas livrée. Si ce n'est pas vous, dites-le-nous tout de suite.`,
        /** En route, et il n'en voulait plus : sa demande, pas notre décision (…_annuler_apres_le_depart). */
        demande: (numero: string) => `À votre demande, votre commande ${numero} est annulée : rien ne vous sera livré ni demandé.`,
        /** Ce que devient l'argent qu'il avait versé (lib/suites.ts, phraseArgent). */
        argent: {
          payee: "Vous l'aviez payée en ligne : nous vous remboursons.",
          regle: (montant: string) => `Vous aviez déjà réglé ${montant} : nous vous rendons cet argent.`,
          reste: resteARendre("nous vous rendons le reste."),
        },
      },
      equipe: {
        sujet: (numero: string, total: string) => `Nouvelle commande ${numero} — ${total}`,
        apercu: (qui: string) => `${qui} vient de commander sur la vitrine.`,
        titre: "Une nouvelle commande",
        texte: (qui: string) => `${qui} vient de commander sur la vitrine. Elle attend dans le backoffice.`,
        bouton: "L'ouvrir dans le backoffice",
        raison: "Vous recevez cet e-mail parce que votre boutique prévient son équipe à chaque commande (réglage « Prévenir l'équipe par e-mail »).",
        /** Un cadeau, « C'est moi qui paie » coché (…_c_est_moi_qui_paie). */
        jePaie: (total: string) => `C'est un cadeau que le client veut payer lui-même : ${total} avant l'envoi, à la boutique ou comme vous en conviendrez au téléphone. Sinon le livreur les demandera à la porte.`,
      },
      equipeAnnulee: {
        sujet: (numero: string) => `Commande ${numero} annulée par le client`,
        apercu: (qui: string) => `${qui} a annulé sa commande avant votre appel.`,
        titre: "Une commande annulée par le client",
        texte: (qui: string) => `${qui} a annulé sa commande depuis son compte, avant que vous la confirmiez. Ne la préparez pas : le stock est revenu.`,
        bouton: "L'ouvrir dans le backoffice",
        raison: "Vous recevez cet e-mail parce que votre boutique prévient son équipe à chaque commande (réglage « Prévenir l'équipe par e-mail »).",
      },
      /** La boutique a changé la commande : quoi, avant, après (…_client_prevenu). */
      modifiee: {
        sujet: (numero: string, marque: string) => `Votre commande ${numero} a changé — ${marque}`,
        apercu: "Voici ce que la boutique a changé.",
        titre: "Votre commande a changé",
        texte: (numero: string, marque: string, partie: boolean) => `${marque} a modifié votre commande ${numero}. Voici ce qui a changé, puis la commande telle qu'elle est maintenant. Ce n'est pas ce que vous aviez demandé ? Dites-le-nous ${partie ? "tout de suite" : "avant qu'elle parte"}.`,
        encart: "Ce qui a changé",
        quoi: { adresse: "Adresse", contact: "Contact", articles: "Articles", magasin: "Magasin", livraison: "Livraison", prix: "Prix" } as Record<string, string>,
        /** Il l'a corrigée lui-même : une confirmation ; et du suivi par numéro, une alerte s'il n'y est pour rien (H007). */
        parLui: {
          sujet: (numero: string, marque: string) => `Votre commande ${numero} est corrigée — ${marque}`,
          apercu: "Voici ce qui a changé.",
          titre: "Votre commande est corrigée",
          texte: (numero: string) => `C'est noté pour votre commande ${numero}. Voici ce qui a changé, puis la commande telle qu'elle est maintenant. Ce n'est pas vous ? Dites-le-nous tout de suite.`,
          suivi: (numero: string) => `Votre commande ${numero} vient d'être corrigée depuis « Suivre ma commande », avec son numéro et votre téléphone. C'est vous ? Il n'y a rien à faire. Ce n'est pas vous ? Dites-le-nous tout de suite : elle n'est pas encore partie.`,
        },
        change: (quoi: string, avant: string | null | undefined, apres: string | null | undefined) => `${quoi} : ${avant ? `${avant} → ` : ""}${apres ?? ""}`,
        total: (avant: string, apres: string) => `Total : ${avant} → ${apres}`,
      },
      /** Un appel resté sans réponse (…_appel_manque_ecrit) : il croyait à un silence. */
      appelManque: {
        sujet: (numero: string, marque: string) => `Nous vous avons appelé pour la commande ${numero} — ${marque}`,
        apercu: (telephone: string | null) => (telephone ? `Rappelez-nous au ${telephone}.` : "Gardez votre téléphone près de vous : nous réessaierons."),
        titre: "Nous n'avons pas pu vous joindre",
        texte: (numero: string, marque: string, echange: boolean) => `${marque} vous a appelé pour confirmer votre ${echange ? "échange" : "commande"} ${numero}, sans vous joindre. Rien n'est perdu : ${echange ? "il" : "elle"} vous attend, et nous réessaierons.`,
        rappeler: (telephone: string | null) => (telephone ? `Pour aller plus vite, rappelez-nous au ${telephone}.` : "Gardez votre téléphone près de vous."),
        encart: "Le numéro que nous avons appelé",
        autreNumero: "Ce n'est pas le bon ? Dites-le-nous.",
      },
      /** La boutique répond à ce que le client a dit de sa commande (…_demandes_client). */
      reponse: {
        sujet: (numero: string, marque: string) => `${marque} vous répond — commande ${numero}`,
        apercu: (reponse: string) => reponse.slice(0, 90),
        titre: "La boutique vous répond",
        texte: (numero: string) => `À propos de votre commande ${numero} :`,
        vousDisiez: "Vous nous disiez",
        /** Écrit au suivi, sans se connecter : par lui, ou par un autre (clients N079). */
        onNousDisait: "Écrit au suivi, sans se connecter",
        pasVous: "Si ce message n'est pas de vous, dites-le-nous tout de suite.",
        nous: (marque: string) => `La réponse ${deNom(marque)}`,
        /** Elle écrit la première (…_ecrire_la_premiere). */
        ecrit: {
          sujet: (numero: string, marque: string) => `${marque} vous écrit — commande ${numero}`,
          titre: "La boutique vous écrit",
          nous: (marque: string) => `Le message ${deNom(marque)}`,
        },
      },
      /** Le lendemain du dernier jour annoncé, le colis toujours en route (réglage commande.prevenir_retard ; alpha, clients N071). */
      retard: {
        sujet: (numero: string, marque: string) => `Commande ${numero} en retard — ${marque}`,
        apercu: (jour: string) => `Elle devait arriver le ${jour}.`,
        titre: "Votre colis est en retard",
        texte: (numero: string, jour: string) => `Votre commande ${numero} devait arriver le ${jour} : elle est en retard, et nous nous en excusons.`,
        suite: "Vous pouvez nous écrire depuis votre commande, nous vous répondons.",
        dejaRecu: "Vous l'avez déjà reçue ? Ne tenez pas compte de cet e-mail.",
      },
      /** Un client professionnel règle plus tard : sa date approche, ou elle est passée (réglage paiement.rappel_echeance_jours). */
      echeance: {
        bientot: {
          sujet: (numero: string, jour: string, marque: string) => `À régler avant le ${jour} : commande ${numero} — ${marque}`,
          titre: "Votre échéance approche",
          texte: (numero: string, jour: string, reste: string, par: string) => `Votre commande ${numero} se règle ${par ? `${par} ` : ""}avant le ${jour}. Il reste ${reste} à régler.`,
        },
        passee: {
          sujet: (numero: string, jour: string, marque: string) => `Échéance du ${jour} passée : commande ${numero} — ${marque}`,
          titre: "Votre échéance est passée",
          texte: (numero: string, jour: string, reste: string, par: string) => `Votre commande ${numero} devait être réglée ${par ? `${par} ` : ""}avant le ${jour}. Il reste ${reste} à régler.`,
        },
        facture: (numero: string) => `C'est la facture ${numero}.`,
        delai: (telephone: string | null) => (telephone ? `Une question, ou besoin d'un délai ? Appelez-nous au ${telephone}.` : "Une question, ou besoin d'un délai ? Écrivez-nous."),
        deja: "Vous venez de la régler ? Ne tenez pas compte de cet e-mail.",
      },
      /** Revenue sans avoir été livrée, ou perdue (réglage commande.prevenir_echec). */
      nonLivree: {
        sujet: (numero: string, marque: string) => `Commande ${numero} non livrée — ${marque}`,
        apercu: "Voici ce qui s'est passé, et la suite.",
        titre: "Votre commande n'a pas été livrée",
        suite: (telephone: string | null) => (telephone ? `Vous la voulez toujours ? Appelez-nous au ${telephone}, ou écrivez-nous depuis votre commande.` : "Vous la voulez toujours ? Écrivez-nous depuis votre commande."),
      },
      /** L'e-mail d'un remboursement était parti, puis le retour a été annulé (réglage commande.prevenir_echec). */
      retourAnnule: {
        sujet: (numero: string, marque: string) => `Une erreur sur votre commande ${numero} — ${marque}`,
        apercu: "Notre dernier e-mail était une erreur.",
        titre: "Notre dernier e-mail était une erreur",
        texte: (numero: string, quoi: string) => `Nous vous avons écrit, pour votre commande ${numero}, ${quoi}. Le retour avait été noté par erreur : il est annulé.`,
        quoi: {
          argent: (montant: string) => `que ${montant} vous étaient rendus`,
          deduit: (montant: string) => `que ${montant} étaient déduits de ce que vous nous devez`,
          avoir: (montant: string, code: string) => `que vous aviez un avoir de ${montant}. Son code, ${code}, ne marche plus`,
        },
        /** Une part avait été déduite de ce qu'il doit (lib/reglement.ts dit comment, et pour quand) : il la doit de nouveau. */
        denouveau: (montant: string, quand: string | null) => `Ces ${montant} sont de nouveau ${quand ?? "à régler, comme convenu"}.`,
        rien: "Vous n'avez rien à faire.",
        suite: "Un doute ? Appelez-nous, ou écrivez-nous depuis votre commande.",
      },
      /** Un avoir rendu sur un retour (…_avoir_au_bout) : son code, ce qu'il vaut, où le dépenser. */
      avoir: {
        sujet: (montant: string, marque: string) => `Votre avoir de ${montant} chez ${marque}`,
        apercu: (code: string) => `Votre code : ${code}.`,
        titre: (n: number) => (n > 1 ? "Vos avoirs" : "Votre avoir"),
        texte: (numero: string, montant: string, marque: string) => `Pour le retour de votre commande ${numero}, ${marque} vous rend ${montant} en avoir.`,
        encart: (montant: string) => `Avoir de ${montant}`,
        code: (code: string) => `Code : ${code}`,
        fin: (jour: string) => `Valable jusqu'au ${jour}.`,
        usage: "Tapez ce code au moment de commander sur le site, ou donnez-le au magasin et au téléphone. Il se dépense en une ou plusieurs fois.",
        garder: "Gardez-le pour vous : qui a le code peut s'en servir.",
      },
      /** De l'argent rendu, noté par la boutique (…_rendu_et_sav_dits) : s'il ne l'a pas eu, il le dit le jour même. */
      rendu: {
        sujet: (montant: string, marque: string) => `${marque} vous a remboursé ${montant}`,
        apercu: (numero: string) => `Pour le retour de votre commande ${numero}.`,
        titre: "Votre remboursement",
        texte: (montant: string, mode: string, jour: string, numero: string, marque: string) => `Pour le retour de votre commande ${numero}, ${marque} a noté ${montant} rendus ${mode === "virement" ? "par virement" : "en espèces"} le ${jour}.`,
        deduit: (montant: string) => `Et ${montant} de moins sur ce que vous deviez encore.`,
        pasRecu: (virement: boolean) => (virement ? "Un virement peut mettre quelques jours à arriver. Passé ce délai, ou si quelque chose n'est pas juste, dites-le-nous." : "Vous ne les avez pas reçus ? Dites-le-nous tout de suite."),
      },
      /** Sa demande de service après-vente avance (…_rendu_et_sav_dits). */
      sav: {
        sujet: (numero: string, etape: string, marque: string) => `Votre demande ${numero} ${etape} — ${marque}`,
        demande: (numero: string, piece: string, commande: string) => `Votre demande ${numero} : ${piece}, commande ${commande}.`,
        etapes: {
          nouvelle: { court: "est reçue", titre: "Votre demande est reçue", texte: () => "Nous vous rappelons pour convenir de la suite." },
          en_cours: { court: "est prise en charge", titre: "Nous nous en occupons", texte: () => "Elle est prise en charge. Vous serez prévenu quand elle avance." },
          rouverte: { court: "est rouverte", titre: "Votre demande est rouverte", texte: () => "Nous la reprenons. Vous serez prévenu quand elle avance." },
          resolue: { court: "est résolue", titre: "Votre demande est résolue", texte: (issue: string) => `Elle est résolue${issue ? ` : ${issue}` : ""}. Le problème revient ? Dites-le-nous.` },
          refusee: { court: "n'est pas prise en charge", titre: "Votre demande n'est pas prise en charge", texte: (issue: string) => `Nous ne pouvons pas la prendre en charge${issue ? ` : ${issue}` : ""}. Une question ? Contactez-nous.` },
          mot: { court: ": des nouvelles", titre: "Des nouvelles de votre demande", texte: () => "" },
        } as Record<string, { court: string; titre: string; texte: (issue: string) => string }>,
        close: (numero: string) => `Votre demande ${numero} est résolue.`,
        mot: (marque: string) => `Le mot ${deNom(marque)}`,
        bouton: "Voir ma demande",
      },
      /** Ce que le client a dit, tel que l'équipe et lui le lisent. */
      demandes: {
        relance: "« La boutique tarde : la relancer »", non_recue: "« Je n'ai pas reçu ce colis »", retard: "« Mon colis tarde »", plus_voulue: "« Je n'en veux plus »", echange: "Un échange", retractation: "Une rétractation", message: "Son message",
        a_corriger: "La correction demandée", a_annuler: "L'annulation demandée",
      } as Record<string, string>,
      equipeDemande: {
        sujet: (numero: string, quoi: string) => `Commande ${numero} : ${quoi}`,
        quoi: { relance: "le client attend votre appel", non_recue: "le client dit ne pas l'avoir reçue", retard: "le client attend son colis", plus_voulue: "le client n'en veut plus", echange: "un échange demandé", retractation: "le client se rétracte", message: "le client vous écrit", a_corriger: "une correction demandée au suivi", a_annuler: "l'annulation demandée au suivi" } as Record<string, string>,
        apercu: (qui: string) => `${qui} attend votre réponse.`,
        titre: "Un client attend votre réponse",
        texte: (qui: string, quoi: string) => `${qui}, à propos de sa commande : ${quoi}. Répondez-lui depuis la commande : il lit votre réponse, et la reçoit s'il a une adresse e-mail.`,
        /** Demandé sans se connecter, avec le numéro de commande et le téléphone (clients N062). */
        aVerifier: (qui: string, quoi: string) => `Commande ${deNom(qui)} : ${quoi}, sans se connecter. Appelez le numéro de la commande avant de l'appliquer : d'autres peuvent connaître ce numéro et ce téléphone.`,
        titreAVerifier: "Une demande à vérifier au téléphone",
        /** Un mot, une relance, « Je n'en veux plus »… écrits au suivi : rien ne prouve que c'est lui (clients N079). */
        sansSeConnecter: (qui: string, quoi: string) => `Commande ${deNom(qui)} : ${quoi}. Écrit au suivi, sans se connecter : d'autres peuvent connaître ce numéro de commande et ce téléphone. Appelez le numéro de la commande avant de vous y fier.`,
        apercuSansSeConnecter: "Écrit sans se connecter : à vérifier au téléphone.",
        encartSansSeConnecter: "Ce qui est écrit",
        apercuAVerifier: "À appliquer depuis la commande, une fois le client rappelé.",
        boutonAVerifier: "Voir la demande",
        encart: "Ce qu'il dit",
        contre: (piece: string, voulue: string | null | undefined) => `${piece}${voulue ? `, contre : ${voulue}` : ""}`,
        bouton: "Lui répondre",
        raison: "Vous recevez cet e-mail parce que votre boutique prévient son équipe à chaque commande (réglage « Prévenir l'équipe par e-mail »).",
      },
      /** Au client, quand on demande quelque chose au suivi, sans se connecter (réglage commande.prevenir_demande).
       *  Jamais les mots écrits : cet e-mail peut être lu par un autre. */
      demandeSuivi: {
        sujet: (numero: string, marque: string) => `Une demande sur votre commande ${numero} — ${marque}`,
        apercu: "Ce n'est pas vous ? Dites-le-nous.",
        titre: "Une demande vient d'être faite sur votre commande",
        texte: (numero: string, quoi: string) => `Sur la page « Suivre ma commande », sans se connecter, quelqu'un qui a le numéro de votre commande ${numero} et votre téléphone ${quoi}.`,
        quoi: {
          message: "nous a laissé un message", relance: "nous a relancés", retard: "nous a dit que le colis tarde", non_recue: "nous a dit que le colis n'est pas arrivé",
          plus_voulue: "nous a dit ne plus vouloir de cette commande", echange: "a demandé un échange", a_corriger: "a demandé de la corriger", a_annuler: "a demandé de l'annuler",
        } as Record<string, string>,
        autre: "nous a écrit",
        vous: "C'est vous ? Vous n'avez rien à faire.",
        pasVous: (telephone: string | null, compte: boolean) => `Ce n'est pas vous ? ${telephone ? `Appelez-nous au ${telephone}, ou ` : ""}${telephone ? (compte ? "connectez-vous pour nous l'écrire" : "écrivez-le-nous depuis le suivi") : compte ? "Connectez-vous pour nous l'écrire" : "Écrivez-le-nous depuis le suivi"} : nous n'en tiendrons pas compte.`,
      },
      /** Un échange : la pièce donnée à la place, dans sa propre commande (…_echange_contre). */
      echange: {
        confirmee: {
          sujet: (numero: string, marque: string) => `Votre échange ${numero} se prépare — ${marque}`, apercu: "La nouvelle pièce vous est réservée.", titre: "Votre échange se prépare",
          texte: (origine: string, retrait: boolean) => `La nouvelle pièce, à la place de celle de votre commande ${origine}, vous est réservée. ${retrait ? "Nous vous dirons quand venir la chercher." : "Un e-mail vous dira quand elle part."}`,
        },
        expediee: {
          sujet: (numero: string, marque: string, retrait: boolean) => retrait ? `Votre échange ${numero} vous attend — ${marque}` : `Votre échange ${numero} est en route — ${marque}`,
          apercu: (retrait: boolean, autre = false) => retrait ? "La nouvelle pièce vous attend au magasin." : autre ? "Le livreur appellera la personne qui reçoit avant de passer." : "Le livreur vous appellera avant de passer.",
          titre: (retrait: boolean) => retrait ? "Votre échange vous attend" : "Votre échange est en route",
          texte: (origine: string, retrait: boolean, magasin?: string, autre = false) => retrait
            ? `La nouvelle pièce, à la place de celle de votre commande ${origine}, vous attend ${magasin ? `à : ${magasin}` : "au magasin"}.`
            : `La nouvelle pièce, à la place de celle de votre commande ${origine}, a été remise au livreur. Il ${autre ? "appellera la personne qui reçoit" : "vous appellera"} avant de passer.`,
        },
        livree: { sujet: (numero: string, marque: string) => `Votre échange ${numero} : merci — ${marque}`, apercu: "La nouvelle pièce vous a été remise.", titre: "Votre échange est fait",
          texte: (origine: string) => `La nouvelle pièce vous a été remise, à la place de celle de votre commande ${origine}. Une question ? Contactez-nous.`,
          /** Quelqu'un d'autre recevait la commande, donc l'échange. */
          apercuAutre: "La nouvelle pièce a été remise.",
          texteAutre: (origine: string) => `La nouvelle pièce a été remise à la personne que vous aviez indiquée, à la place de celle de votre commande ${origine}. Une question ? Contactez-nous.` },
        annulee: { sujet: (numero: string, marque: string) => `Votre échange ${numero} est annulé — ${marque}`, apercu: "La nouvelle pièce ne vous sera pas envoyée.", titre: "Votre échange est annulé",
          texte: (origine: string) => `L'échange sur votre commande ${origine} est annulé : la nouvelle pièce ne vous sera pas envoyée.`,
          /** Annulé en route : l'e-mail d'avant disait déjà la pièce chez le livreur. */
          apercuPartie: "La nouvelle pièce était déjà partie.",
          partie: {
            jamais_arrivee: (origine: string) => `L'échange sur votre commande ${origine} est annulé : la nouvelle pièce n'est jamais arrivée.`,
            perdue: (origine: string) => `L'échange sur votre commande ${origine} est annulé : la nouvelle pièce s'est perdue ou abîmée en route.`,
            plus_voulue: (origine: string) => `L'échange sur votre commande ${origine} est annulé, comme vous l'avez demandé. La nouvelle pièce était déjà partie.`,
            autre: (origine: string) => `L'échange sur votre commande ${origine} est annulé. La nouvelle pièce était déjà partie.`,
          } as Record<string, (origine: string) => string> },
        aRendre: (retrait: boolean) => (retrait ? "À rapporter en venant" : "À rendre au livreur"),
        gardee: "L'ancienne pièce",
        gardeeTexte: (retrait: boolean) => (retrait ? "Gardez-la : rien à rapporter." : "Gardez-la : le livreur ne reprend rien."),
        dejaPaye: "Couvert par l'ancienne pièce",
        offert: "Écart offert",
        rien: "Vous n'avez rien à payer.",
        payeRendue: "Payé avec l'ancienne pièce",
        aVousRendre: "À vous rendre",
        rendu: "Rendu",
      },
      /** « le ven. 22 janv. » finit déjà par un point (alpha, clients N068). */
      prevue: (fenetre: string) => `Livraison prévue ${fenetre.replace(/\.$/, "")}.`,
      encartFacture: "Votre facture",
      encartNote: "La note du client",
      /** Au client : ce qu'il a écrit en commandant, redit tel quel. */
      /** Le même mot qu'au compte et sur la page de fin (t.commande.votrePrecision) : la case avait trois noms (clients N082). */
      encartVotreNote: "Votre précision",
      equipeCorrigee: {
        sujet: (numero: string) => `Commande ${numero} : adresse corrigée par le client`,
        apercu: (qui: string) => `${qui} a corrigé son nom ou son adresse avant votre appel.`,
        titre: "Une adresse corrigée par le client",
        texte: (qui: string) => `${qui} a corrigé le nom ou l'adresse de sa commande avant que vous la confirmiez. La bonne est ci-dessous ; l'historique de la commande garde l'ancienne.`,
        bouton: "L'ouvrir dans le backoffice",
        raison: "Vous recevez cet e-mail parce que votre boutique prévient son équipe à chaque commande (réglage « Prévenir l'équipe par e-mail »).",
      },
      boutonCompte: "Voir ma commande",
      boutonSuivi: "Suivre ma commande",
      suiviNote: (numero: string) => `Pour la suivre, gardez son numéro, ${numero}, et le téléphone de la commande.`,
      sousTotal: "Sous-total",
      livraison: "Livraison",
      livraisonOfferte: "Offerte",
      retrait: "Retrait au magasin",
      retraitGratuit: "Gratuit",
      remise: (code: string | null) => code ? `Remise (${code})` : "Remise",
      total: "Total",
      encartLivraison: "Livraison",
      encartRetrait: "Au nom de",
      encartMagasin: "Où la retirer",
      /** Elle l'a été : ni itinéraire, ni horaires. */
      encartRetiree: "Retirée au magasin",
      itineraire: "Itinéraire",
      encartPaiement: "Paiement",
      encartColis: "Le colis",
      paiementCod: (total: string) => `À la livraison, en espèces : ${total}.`,
      /** Quelqu'un d'autre reçoit le colis : c'est lui qui paie (alpha, clients N074). */
      paiementCodAutrui: (total: string) => `À la livraison, en espèces : ${total}, à régler par la personne qui reçoit le colis.`,
      paiementCodRetrait: (total: string) => `Au magasin, au retrait : ${total}.`,
      paiementEnLigne: "Payée en ligne.",
      paiementRien: "Rien à payer : votre code couvre toute la commande.",
      paiementEcheance: (total: string, comment: string) => `${total}, ${comment}.`,
      paiementEcheanceReste: (reste: string, comment: string) => `Reste ${reste}, ${comment}.`,
      paiementRegle: (comment: string) => `Réglée ${comment}.`,
      paiementRienDu: "Rien ne reste à régler.",
      paiementRienIci: (retrait: boolean) => (retrait ? "Rien à payer en la retirant." : "Rien à payer au livreur."),
      colis: (transporteur: string | null, suivi: string | null) =>
        [transporteur ? `Transporteur : ${transporteur}` : null, suivi ? `Numéro de suivi : ${suivi}` : null].filter(Boolean).join(" · "),
      precommande: "à recevoir",
      raison: (marque: string) => `Vous recevez cet e-mail parce que vous avez commandé sur ${marque}.`,
    },
    lienSecours: "Le bouton ne s'ouvre pas ? Copiez cette adresse dans votre navigateur :",
    lienUnique: "Ce lien ne sert qu'une fois.",
    lienUneHeure: "Ce lien sert une fois, pendant une heure. Passé ce délai, ouvrez-le quand même : la page vous en envoie un nouveau.",
    ignorer: "Vous n'avez rien demandé ? Ignorez ce message : sans lui, personne ne peut entrer à votre place.",
    raisonAcheteur: (marque: string) => `Vous recevez cet e-mail parce que votre adresse a été saisie sur ${marque}.`,
    raisonEquipe: (marque: string) => `Vous recevez cet e-mail parce qu'un accès à ${marque} a été ouvert à votre adresse.`,
    propulse: "Boutique propulsée par SkanEcom",
  },

  secours: {
    titre: "La boutique revient dans quelques minutes.",
    texte: "En attendant, vous pouvez commander par WhatsApp : le message est déjà prêt avec votre panier.",
    whatsapp: "Commander par WhatsApp",
  },

  /** La structure Studio (le site vitrine qui se fait contacter) et les
   *  sections qu'elle apporte à toutes : services, méthode, contact. */
  studio: {
    realisations: "Réalisations",
    realisationsChapo: "Des lieux pensés pour ceux qui les habitent.",
    toutesLesRealisations: "Toutes les réalisations",
    toutes: "Toutes",
    domainesTitre: "Nos domaines",
    /** Le titre des domaines, dans le menu du téléphone. */
    domaines: "Domaines",
    domaine: (n: number) => (n > 1 ? `${n} projets` : "1 projet"),
    /** Le domaine d'un projet, parmi ses faits (« Domaine : Résidentiel »). */
    domaineFait: "Domaine",
    servicesTitre: "Ce que nous faisons",
    etapesTitre: "Notre méthode",
    etape: (n: number) => `Étape ${n}`,
    contactTitre: "Parlons de\nvotre projet.",
    contactChapo: "Racontez-nous votre lieu et vos envies : nous vous rappelons pour en parler.",
    parlonsEn: "Parlons-en",
    parlonsDeVotreProjet: "Parlons de votre projet",
    voirLeProjet: (nom: string) => `Voir le projet : ${nom}`,
    projetSuivant: "Projet suivant",
    ecrireAuSujet: "Écrire à propos de ce projet",
    leProjet: "Le projet",
    enImages: "En images",
    menuOuvrir: "Le menu",
    retourHaut: "Revenir en haut",
    surDemande: "Sur demande",
  },

  /** Le formulaire de contact (réglage vitrine.formulaire_contact). */
  formulaire: {
    robot: "La vérification anti-robots n'a pas abouti : rechargez la page et réessayez, ou écrivez-nous sur WhatsApp.",
    titre: "Écrivez-nous",
    nom: "Votre nom",
    telephone: "Téléphone",
    telephoneAide: "Huit chiffres en Tunisie, ou +33…, +49… depuis l'étranger.",
    email: "E-mail",
    unDesDeux: "Un numéro ou une adresse e-mail : c'est par là que nous vous répondrons.",
    sujet: "Votre demande concerne",
    sujetChoisir: "Choisir…",
    message: "Votre message",
    messageAide: "Une question sur une commande ? Donnez son numéro, la réponse ira plus vite.",
    /** Un métier de projets (l'architecte, le Studio) : ce qui l'aide à rappeler (bêta, Hajer H028). */
    messageAideProjet: "Le lieu, la surface, ce que vous aimeriez : tout aide à préparer l'appel.",
    aPropos: (nom: string) => `À propos de : ${nom}`,
    envoyer: "Envoyer mon message",
    envoyerProjet: "Envoyer ma demande",
    envoi: "Envoi…",
    mention: (boutique: string) => `Vos coordonnées ne servent qu'à ${boutique} pour vous répondre.`,
    confidentialite: "Confidentialité",
    merciTitre: "Merci, votre message est parti.",
    /** Où relire sa question et la réponse (bêta, Hajer H034). */
    merciCompte: "La réponse se lira aussi dans votre compte.",
    merciTexte: (boutique: string, numero: string | null, joindre: string | null = null) =>
      `${boutique} l'a reçue${numero ? ` (n° ${numero})` : ""} et vous répond au plus vite${joindre ? (joindre.includes("@") ? `, à ${joindre}` : `, au ${joindre}`) : ""}.`,
    autre: "Écrire un autre message",
    erreur: "Le message n'est pas parti. Réessayez dans un instant, ou écrivez-nous sur WhatsApp.",
    ouDirectement: "Ou directement",
    /** Les manques vus avant l'envoi (les mêmes mots que la base). */
    manqueNom: "Votre nom, s'il vous plaît",
    manqueContact: "Laissez un numéro ou une adresse e-mail : c'est par là qu'on vous répondra",
    manqueMessage: "Dites-nous en un peu plus (dix caractères au moins)",
  },

  /** L'e-mail que l'équipe reçoit pour chaque demande du formulaire. */
  /** Les e-mails d'une demande de compte pro ou de devis, à l'équipe (src/lib/courriels/equipe.ts). */
  /** Sur le téléphone de l'équipe, l'application fermée (lib/notifications.ts). */
  /** Ce qui suit la commande : la facture, ce que la boutique a changé, ce que le client dit et ce qu'on lui répond (lib/suites.ts). */
  suites: {
    facture: {
      demandee: (societe: string) => `Facture demandée au nom ${deNom(societe)} : la boutique vous la remet.`,
      faite: (numero: string, societe: string) => `Facture n° ${numero}, au nom ${deNom(societe)} : la boutique vous la remet.`,
      remise: (numero: string | null, societe: string, le: string) => `Facture ${numero ? `n° ${numero} ` : ""}au nom ${deNom(societe)}, remise le ${le}.`,
      /** Faite dans la boutique (migration …_facture_simple) : elle s'ouvre par son lien. */
      prete: (numero: string, societe: string | null) => `Facture ${numero}${societe ? `, au nom ${deNom(societe)}` : ""}.`,
      annulee: (numero: string) => `La facture ${numero} est annulée par un avoir.`,
      ouvrir: (genre: "facture" | "avoir", numero: string | null, annulee = false) =>
        `${genre === "avoir" ? "Ouvrir l'avoir" : "Ouvrir la facture"}${numero ? ` ${numero}` : ""}${annulee ? " (annulée)" : ""}`,
      /** Au suivi sans compte : elle porte une adresse et un matricule, son lien ne s'y lit pas. */
      sansLien: "Elle se lit dans votre compte ; sinon, demandez son lien à la boutique.",
    },
    changement: {
      quoi: {
        adresse: (le: string) => `La boutique a changé l'adresse le ${le}.`,
        articles: (le: string) => `La boutique a changé les articles le ${le}.`,
        magasin: (le: string) => `La boutique a changé le magasin de retrait le ${le}.`,
        contact: (le: string) => `La boutique a corrigé le nom ou le téléphone le ${le}.`,
        livraison: (le: string) => `Depuis le ${le}, elle vous sera livrée.`,
        prix: (le: string) => `La boutique a changé le prix le ${le}.`,
      } as Record<"adresse" | "contact" | "articles" | "magasin" | "livraison" | "prix", (le: string) => string>,
      // Par lui (ou par qui a son numéro de commande et son téléphone) : sans dire « vous », qui serait parfois faux.
      parLui: {
        adresse: (le: string) => `L'adresse a été corrigée le ${le}, à votre demande.`,
        contact: (le: string) => `Le nom ou le téléphone a été corrigé le ${le}, à votre demande.`,
        livraison: (le: string) => `Depuis le ${le}, elle vous sera livrée, à votre demande.`,
      } as Record<string, (le: string) => string>,
      /** Demandé au suivi, sans se connecter, puis appliqué par la boutique (clients N079). */
      auSuivi: {
        adresse: (le: string) => `L'adresse a été corrigée le ${le}, sur une demande faite au suivi, sans se connecter.`,
        contact: (le: string) => `Le nom a été corrigé le ${le}, sur une demande faite au suivi, sans se connecter.`,
        livraison: (le: string) => `Depuis le ${le}, elle vous sera livrée, sur une demande faite au suivi, sans se connecter.`,
      } as Record<string, (le: string) => string>,
      avant: (avant: string) => `Avant : ${avant}.`,
      maintenant: (apres: string) => `Maintenant : ${apres}.`,
      total: (avant: string, apres: string) => `Total : ${avant}, maintenant ${apres}.`,
    },
    /** La date où il règle n'est plus celle qu'il a lue : la nouvelle, l'ancienne, et pourquoi (clients N080). */
    echeance: {
      change: (le: string, avant: string, apres: string) => `L'échéance a changé le ${le} : à régler avant le ${apres}, au lieu du ${avant}.`,
      livraison: (jour: string) => `La boutique a corrigé le jour où vous avez reçu la commande : le ${jour}.`,
      reglement: "La boutique a changé le règlement convenu.",
      passee: "Cette date est déjà passée : voyez avec la boutique.",
    },
    moment: (jour: string, heure: string) => `${jour} à ${heure}`,
    /** Elle a essayé de l'appeler pour confirmer : il croyait à un silence. */
    appelManque: (le: string) => `La boutique vous a appelé le ${le}, sans vous joindre. Gardez votre téléphone près de vous.`,
    /** Elle a noté de le rappeler, sans l'avoir encore fait (clients N069) : le jour, jamais le mot de l'équipe. */
    appelPrevu: (jour: string) => `Le ${jour}, la boutique a noté de vous rappeler.`,
    demande: {
      relance: (le: string) => `Le ${le}, vous avez relancé la boutique.`,
      annulableDes: (moment: string) => `Sans réponse de sa part, vous pourrez annuler vous-même à partir du ${moment}.`,
      // Sans compte (`seul` faux), l'annulation est une demande : la boutique rappelle avant (clients N062).
      annulableIci: (seul: boolean) => `La boutique ne vous a pas répondu : vous pouvez ${seul ? "l'annuler vous-même" : "demander l'annulation"}.`,
      non_recue: (le: string) => `Le ${le}, vous avez dit ne pas avoir reçu ce colis.`,
      retard: (le: string) => `Le ${le}, vous avez dit que ce colis tarde.`,
      plus_voulue: (le: string) => `Le ${le}, vous avez dit que vous n'en voulez plus.`,
      echange: (piece: string, voulue: string | null, le: string) => `Le ${le}, vous avez demandé un échange : ${piece}${voulue ? `, contre ${voulue}` : ""}.`,
      message: (le: string) => `Le ${le}, vous avez écrit à la boutique.`,
      correction: (le: string) => `Le ${le}, vous avez corrigé votre commande.`,
      // Demandé au suivi : par lui, ou par qui a son numéro et son téléphone. Sans dire « vous ».
      a_corriger: (le: string) => `Le ${le}, une correction a été demandée.`,
      a_annuler: (le: string) => `Le ${le}, l'annulation a été demandée.`,
      /** Au suivi, sans se connecter : par lui, ou par qui a son numéro de commande et son téléphone. Jamais « vous »
       *  (clients N079 : « annulez tout », écrit par un autre, se lisait « vous avez écrit à la boutique »). */
      auSuivi: {
        relance: (le: string) => `Le ${le}, la boutique a été relancée au suivi, sans se connecter.`,
        non_recue: (le: string) => `Le ${le}, ce colis a été dit non reçu, au suivi, sans se connecter.`,
        retard: (le: string) => `Le ${le}, ce colis a été dit en retard, au suivi, sans se connecter.`,
        plus_voulue: (le: string) => `Le ${le}, « Je n'en veux plus » a été dit au suivi, sans se connecter.`,
        message: (le: string) => `Le ${le}, un message a été laissé au suivi, sans se connecter.`,
        a_corriger: (le: string) => `Le ${le}, une correction a été demandée au suivi, sans se connecter.`,
        a_annuler: (le: string) => `Le ${le}, l'annulation a été demandée au suivi, sans se connecter.`,
        echange: (piece: string, voulue: string | null, le: string) => `Le ${le}, un échange a été demandé au suivi, sans se connecter : ${piece}${voulue ? `, contre ${voulue}` : ""}.`,
        /** Il a répondu depuis son compte, sous des mots écrits au suivi. */
        mele: (le: string) => `Le ${le}, vous avez écrit à la boutique. Une partie de ce message a été écrite au suivi, sans se connecter.`,
        attend: "La boutique n'a pas encore répondu.",
        pasLu: "La boutique ne l'a pas encore lu.",
        pasVous: "Si ce n'est pas vous, dites-le à la boutique.",
      },
      /** « Ce n'est pas moi » : son message s'ouvre, déjà commencé. */
      pasMoi: { bouton: "Ce n'est pas moi", amorce: "Ce n'est pas moi qui ai écrit au suivi. Ne changez rien à ma commande." },
      /** Il change d'avis : ce qu'il avait demandé se retire (clients N082). `pasMoi` : demandé au suivi, il le lit dans son compte. */
      retirer: {
        plus_voulue: { bouton: "Finalement, je la garde", pasMoi: "Ce n'est pas moi : je la garde", confirme: "Garder ma commande" },
        a_annuler: { bouton: "Finalement, je la garde", pasMoi: "Ce n'est pas moi : je la garde", confirme: "Garder ma commande" },
        a_corriger: { bouton: "Finalement, ne rien corriger", pasMoi: "Ce n'est pas moi : ne rien corriger", confirme: "Garder la commande comme elle est" },
        echange: { bouton: "Finalement, je garde ma pièce", pasMoi: "Ce n'est pas moi : je garde ma pièce", confirme: "Garder ma pièce" },
      } as Record<string, { bouton: string; pasMoi: string; confirme: string }>,
      retirerTexte: "La boutique le lit tout de suite. Si elle s'en est déjà occupée, elle vous appelle.",
      retiree: "Cette demande a été retirée.",
      // Elle a écrit la première, sans attendre qu'il le fasse.
      boutique: (le: string) => `Le ${le}, la boutique vous a écrit.`,
      messageDe: (boutique: string) => `Message ${deNom(boutique)}`,
      /** Écrit, au suivi : où lire ses mots, qui ne s'y lisent pas. */
      ecrit: {
        compte: "Connectez-vous pour lire son message.",
        courriel: "Son message est dans vos e-mails.",
        telephone: "Son message est arrivé sur votre téléphone.",
        boutique: "Appelez-la pour l'entendre.",
      },
      verifie: "La boutique vous appelle au numéro de la commande avant de changer quoi que ce soit.",
      faite: "C'est fait.",
      /** Répondue, au suivi : la réponse ne s'y lit pas, où la lire. */
      repondue: {
        compte: "La boutique vous a répondu : connectez-vous pour lire sa réponse.",
        courriel: "La boutique vous a répondu par e-mail.",
        telephone: "La boutique vous a répondu par message, sur votre téléphone.",
        boutique: "La boutique a répondu : appelez-la pour l'entendre.",
      },
      attend: "La boutique ne vous a pas encore répondu.",
      pasLu: "Elle ne l'a pas encore lu.",
      accepte: (numero: string) => `C'est accepté : suivez-le sous le numéro ${numero}.`,
      accepteSans: "C'est accepté.",
      refuse: "La boutique n'a pas pu l'accepter.",
      reponse: (boutique: string) => `Réponse ${deNom(boutique)}`,
    },
    dire: {
      relance: { bouton: "La boutique tarde : la relancer", titre: "Relancer la boutique ?", texte: "Elle voit votre relance tout de suite, et vous appelle ou vous répond ici.", ensuite: "Sans réponse d'ici un jour, vous pourrez annuler vous-même.", mot: "Un mot pour la boutique", exemple: "J'attends votre appel depuis lundi, je réponds après 17 h…", envoyer: "Relancer la boutique" },
      non_recue: { bouton: "Je n'ai pas reçu ce colis", titre: "Vous n'avez pas reçu ce colis ?", texte: "Dites-le à la boutique : elle verra avec le livreur.", mot: "Ce qu'il faut savoir", exemple: "Personne n'est passé, j'habite toujours à Gabès…", envoyer: "Prévenir la boutique" },
      /** La même, notée retirée au magasin : ni colis, ni livreur. */
      non_retiree: { bouton: "Je ne l'ai pas retirée", titre: "Vous n'avez pas retiré cette commande ?", texte: "Dites-le à la boutique : elle vérifie au magasin.", exemple: "Je comptais passer samedi, elle est notée retirée…" },
      retard: { bouton: "Mon colis tarde, ou je l'ai manqué", titre: "Votre colis tarde, ou vous étiez absent ?", texte: "Dites-le à la boutique : elle relancera le livreur, ou lui demandera de repasser.", mot: "Ce qu'il faut savoir", exemple: "Il est passé pendant mon absence ; je suis chez moi mardi après 14 h 30…", envoyer: "Prévenir la boutique" },
      /** Une demande, pas une annulation : le colis est dehors, la boutique le rappelle (alpha, clients N071). */
      plus_voulue: { bouton: "Je n'en veux plus", titre: "Vous n'en voulez plus ?", texte: "Votre demande part à la boutique : c'est elle qui arrête la livraison et qui annule. En attendant, si le colis arrive, vous pouvez le refuser.", mot: "Un mot pour la boutique", exemple: "J'ai trop attendu, je l'ai achetée ailleurs…", envoyer: "Le dire à la boutique" },
      /** Au suivi, la réponse ne se lit pas sous la commande (clients N062) : où elle arrivera. */
      auSuivi: {
        relance: {
          compte: "Elle voit votre relance tout de suite, et vous appelle ou vous répond dans votre compte.",
          courriel: "Elle voit votre relance tout de suite, et vous appelle ou vous répond par e-mail.",
          telephone: "Elle voit votre relance tout de suite, et vous appelle ou vous répond par message.",
          boutique: "Elle voit votre relance tout de suite, et vous appelle au numéro de la commande.",
        },
        message: {
          compte: "Elle le lit avec votre commande, et vous répond dans votre compte s'il le faut.",
          courriel: "Elle le lit avec votre commande, et vous répond par e-mail s'il le faut.",
          telephone: "Elle le lit avec votre commande, et vous répond par message s'il le faut.",
          boutique: "Elle le lit avec votre commande, et vous appelle s'il le faut.",
        },
      } as Record<string, Record<"compte" | "courriel" | "telephone" | "boutique", string>>,
      message: { bouton: "Laisser un message à la boutique", titre: "Votre message à la boutique", texte: "Elle le lit avec votre commande, et vous répond ici s'il le faut.", mot: "Votre message", exemple: "Appelez-moi avant de venir, je descends…", envoyer: "Envoyer" },
      facultatif: "(facultatif)",
      echange: {
        bouton: "Échanger une pièce",
        jusquau: (le: string) => `possible jusqu'au ${le}`,
        titre: "Échanger une pièce",
        texte: "Votre demande part à la boutique : elle vous répond, et réserve la nouvelle pièce si elle peut. Gardez celle-ci jusque-là.",
        quelle: "La pièce à échanger",
        contre: "Contre",
        autre: "Autre chose : je l'écris",
        combien: "Combien de pièces ?",
        combienSur: (n: number) => `${n} au plus`,
        memePrix: "Même prix.",
        enPlus: (somme: string) => `${somme} de plus, à payer à la remise de la nouvelle pièce.`,
        enMoins: (somme: string) => `${somme} de moins : la boutique vous dit comment elle vous les rend.`,
        // Il règle plus tard : l'écart suit sa commande.
        enPlusCommeLa: (somme: string) => `${somme} de plus, à régler comme votre commande.`,
        enMoinsDeduit: (somme: string) => `${somme} de moins, déduits de ce qui vous reste à régler.`,
        aucune: "Aucune autre version n'est en stock : écrivez ce que vous aimeriez.",
        mot: "Un mot pour la boutique",
        exemple: "Trop petit aux épaules…",
        envoyer: "Demander l'échange",
      },
      /** Au suivi, avant d'envoyer : ce que la boutique et le client en sauront. */
      sansCompte: "Vous écrivez sans vous connecter : la boutique le voit, et vérifie avec le numéro de la commande avant d'agir.",
      enCours: "Envoi…",
      annuler: "Fermer",
      refus: {
        fermee: "La boutique a fermé : elle ne se relance plus. Écrivez-lui un message, son équipe le lit encore.",
        etape: "Votre commande a changé entre-temps : rechargez la page.",
        delai: "Le délai est passé : écrivez à la boutique ou appelez-la.",
        tot: "C'est trop tôt pour le dire : laissez encore un peu de temps au livreur.",
        autre: "« Je n'en veux plus » a déjà été dit : écrivez un message.",
        version: "Cette version vient de partir : choisissez-en une autre, ou écrivez ce que vous aimeriez.",
        contre: "Dites contre quoi : une version, ou quelques mots.",
        mot: "Écrivez votre message.",
        long: "La boutique n'a pas encore lu vos messages précédents : appelez-la.",
        piece: "Choisissez la pièce à échanger.",
        essais: "Trop d'essais : réessayez dans une heure, ou appelez la boutique.",
        /** Demandé, retiré, redemandé… (…_la_voie_relue) : la boutique ne sait plus quoi faire du colis. */
        change_avis: "Vous l'avez déjà demandé puis retiré plusieurs fois aujourd'hui : appelez la boutique.",
        anonyme: "Votre connexion a expiré : reconnectez-vous, puis recommencez.",
        erreur: "Votre demande n'est pas partie. Réessayez dans un instant.",
      } as Record<string, string>,
    },
    echangeDe: (numero: string) => `Échange de la commande ${numero}`,
    aRendre: (pieces: string, retrait: boolean) => `${retrait ? "À rapporter en venant" : "À rendre au livreur"} : ${pieces}.`,
    /** Le livreur vient chercher une pièce, sans rien apporter (bêta, Hajer H032). */
    reprise: (pieces: string, somme: string | null, autre = false) => `Un livreur passe reprendre : ${pieces}${autre ? ", chez la personne qui a reçu le colis" : ""}.${somme ? ` Il ${autre ? "lui" : "vous"} remet ${somme} en espèces.` : ""}`,
    gardee: (retrait: boolean) => `Vous gardez l'ancienne pièce : rien à ${retrait ? "rapporter" : "rendre au livreur"}.`,
    rienAPayer: "rien à payer",
    /** Échangée contre moins cher : l'écart lui revient (bêta, Hajer H025 : « Même prix » pour 20 dinars dus). */
    rendu: {
      aRendre: (somme: string, comment: string) => `À vous rendre : ${somme}${comment}.`,
      fait: (somme: string, comment: string) => `Rendu : ${somme}${comment}.`,
      comment: { especes: ", en espèces, au magasin", livreur: ", en espèces, par le livreur", carte: ", sur votre carte", virement: ", par virement" } as Record<string, string>,
      avoir: (code: string | null) => `, en avoir${code ? ` (code ${code})` : ""}`,
      // Il règle plus tard : rien ne lui est rendu, il doit moins.
      deduit: (somme: string) => `${somme} d'écart sont déduits de ce que vous deviez.`,
    },
  },

  notifications: {
    commande: (total: string) => `Nouvelle commande : ${total}`,
    pieces: (n: number) => `${n} article${n > 1 ? "s" : ""}`,
    retrait: "à retirer",
    annulation: (numero: string) => `Commande ${numero} annulée`,
    annulationTexte: "par le client, depuis son compte",
    contact: "Un message sur la vitrine",
    sav: "Une demande de service après-vente",
    /** Ce qu'un client dit de sa commande (…_demandes_client). */
    demande: { relance: "Un client vous relance", non_recue: "Un client n'a pas reçu son colis", retard: "Un client attend son colis", plus_voulue: "Un client ne veut plus de son colis", echange: "Un échange demandé", message: "Un client vous écrit", correction: "Un client a corrigé sa commande", a_corriger: "Une correction demandée au suivi", a_annuler: "Une annulation demandée au suivi" } as Record<string, string>,
    demandeTexte: "Il attend votre réponse",
    demandeALire: "À lire sur sa commande",
    demandeAVerifier: "Appelez le client avant de l'appliquer",
    demandeSansSeConnecter: "Écrit sans se connecter : vérifiez avec lui",
    devis: "Une demande de devis",
    comptePro: "Une demande de compte professionnel",
    /** Le rappel des commandes que personne n'a appelées (…_rappel_au_commercant). */
    attente: (n: number) => (n > 1 ? `${enNombre(n)} commandes attendent votre appel` : "Une commande attend votre appel"),
    attenteTexte: (jours: number) => (jours > 1 ? `depuis plus de ${jours} jours ouvrés` : "depuis plus d'un jour ouvré"),
    essai: "C'est branché",
    essaiTexte: "Vos prochaines commandes sonneront ici.",
  },

  courrielEquipe: {
    pourRepondre: "Pour répondre",
    message: "Son message",
    raison: "Vous recevez cet e-mail parce que la boutique a choisi d'être prévenue par e-mail (Réglages, Commandes, « Prévenir l'équipe »).",
    pro: {
      sujet: (nom: string) => `${nom} demande un compte professionnel`,
      apercu: "Une demande à accepter ou à refuser.",
      titre: "Une demande de compte professionnel",
      texte: (nom: string) => `${nom} demande un compte professionnel sur votre boutique. Tant que vous n'avez pas répondu, elle voit les prix de tout le monde.`,
      societe: "La société",
      matricule: (x: string) => `Matricule fiscal : ${x}`,
      bouton: "Voir la demande",
      /** Il a relancé, ou complété sa demande sans réponse (alpha, clients N033). */
      relance: {
        sujet: (nom: string) => `${nom} attend votre réponse pour son compte professionnel`,
        apercu: (le: string) => `Sa demande date du ${le}.`,
        titre: "Une demande de compte professionnel attend",
        texte: (nom: string, le: string) => `${nom} a demandé un compte professionnel le ${le}, et attend toujours votre réponse. D'ici là, cette société voit les prix de tout le monde.`,
      },
    },
    devis: {
      sujet: (numero: string, nom: string) => `Demande de devis ${numero} ${deNom(nom)}`,
      apercu: (n: number) => (n > 1 ? `${n} articles à chiffrer.` : "Un article à chiffrer."),
      titre: "Une demande de devis",
      texte: (nom: string) => `${nom} vous demande un prix pour cette liste.`,
      demande: "Sa liste",
      ligne: (quantite: number, nom: string) => `${quantite} × ${nom}`,
      reste: (n: number) => `et ${n} autre${n > 1 ? "s" : ""}`,
      bouton: "Répondre à la demande",
    },
    /** Le client refuse un devis (accepté, c'est une commande : elle a son e-mail). */
    reponse: {
      sujet: (numero: string, nom: string) => `${nom} refuse le devis ${numero}`,
      apercu: "Un appel suffit parfois à le rattraper.",
      titre: "Devis refusé",
      texte: (nom: string) => `${nom} n'a pas retenu votre devis.`,
      bouton: "Voir le devis",
    },
    /** Une pièce arrivée cassée, un défaut : le client l'a signalé depuis sa commande (bêta, Slim S011). */
    sav: {
      sujet: (numero: string, nom: string) => `Service après-vente ${numero} : ${nom} signale un problème`,
      apercu: (article: string) => `Sur ${article}.`,
      titre: "Un client signale un problème",
      texte: (nom: string, commande: string) => `${nom} vous écrit au sujet d'un article de sa commande ${commande}. Un appel le jour même rassure plus que tout.`,
      article: "L'article",
      souhait: "Ce que le client souhaite",
      photos: (n: number) => (n > 1 ? `Avec ${n} photos, à voir dans la demande.` : "Avec une photo, à voir dans la demande."),
      bouton: "Voir la demande",
    },
    /** Des commandes que personne n'a appelées : la sonnerie qui manquait (alpha, console N121). */
    attente: {
      sujet: (n: number) => (n > 1 ? `${enNombre(n)} commandes attendent votre appel` : "Une commande attend votre appel"),
      apercu: (somme: string, depuis: string) => `${somme}, depuis le ${depuis}.`,
      titre: (n: number) => (n > 1 ? `${enNombre(n)} commandes attendent votre appel` : "Une commande attend votre appel"),
      texte: (n: number, jours: number) => {
        const duree = jours > 1 ? `depuis plus de ${jours} jours ouvrés` : "depuis plus d'un jour ouvré";
        return n > 1 ? `Personne ne les a touchées ${duree}. Un client qui attend trop longtemps achète ailleurs, ou refuse le colis.`
          : `Personne ne l'a touchée ${duree}. Un client qui attend trop longtemps achète ailleurs, ou refuse le colis.`;
      },
      encart: "Ce qui attend",
      somme: (x: string) => `En tout : ${x}`,
      depuis: (n: number, le: string) => (n > 1 ? `La plus ancienne : ${le}` : `Passée le ${le}`),
      autres: (n: number) => (n > 1 ? `${enNombre(n)} autres, plus récentes, sont aussi à confirmer` : "Une autre, plus récente, est aussi à confirmer"),
      bouton: (n: number) => (n > 1 ? "Voir les commandes à confirmer" : "Voir la commande à confirmer"),
      arret: "Appelez, puis notez la réponse sur la commande, même « Injoignable » : le rappel s'arrête de lui-même. Une fois par jour au plus, jamais le week-end ni un jour où votre boutique est fermée.",
      raison: "Ce rappel se règle, ou s'éteint, dans votre backoffice : Réglages, Commandes, « Rappeler les commandes qui attendent ».",
    },
  },

  courrielDemande: {
    sujet: (numero: string, nom: string) => `Nouvelle demande ${numero} — ${nom}`,
    apercu: (sujet: string | null) => (sujet ? `${sujet} : à rappeler.` : "Une demande à rappeler."),
    titre: "Une nouvelle demande",
    texte: (nom: string) => `${nom} a écrit depuis le formulaire de la vitrine.`,
    encartContact: "Pour répondre",
    encartMessage: "Le message",
    aPropos: (nom: string) => `À propos de : ${nom}`,
    bouton: "Ouvrir les demandes",
    raison: "Vous recevez cet e-mail parce que le formulaire de contact de la boutique est ouvert.",
  },
  /** La boutique répond à une demande de contact (bêta, Slim S028 : sa réponse partait de son téléphone, rien ne la gardait). */
  courrielReponse: {
    sujet: (boutique: string, numero: string) => `${boutique} vous répond (${numero})`,
    titre: (prenom: string) => `Bonjour ${prenom},`,
    encartMessage: "Vous nous disiez",
    signature: (boutique: string) => `L'équipe ${deNom(boutique)}`,
    /** Avec une adresse où la réponse arrive ; sinon par la page Contact. */
    suite: "Une question de plus ? Répondez simplement à cet e-mail.",
    bouton: "Nous écrire de nouveau",
    raison: (boutique: string) => `Vous recevez cet e-mail parce que vous avez écrit à ${boutique} depuis sa boutique en ligne.`,
  },
} as const;
