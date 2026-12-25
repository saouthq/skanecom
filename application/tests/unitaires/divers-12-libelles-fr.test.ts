import { describe, expect, test } from "bun:test";
import { fr } from "@/lib/i18n/fr";
import { formatePrix } from "@/lib/prix";
import { cleRefus } from "@/lib/suites";

/* Les libellés français : la source unique de tout texte d'interface. On
   vérifie ce que les fonctions écrivent vraiment à l'écran — les accords
   (0, 1, plusieurs), les variantes (retrait, en ligne, SMS ou e-mail), les
   montants reçus déjà formatés — et la tenue de l'ensemble (pas de trou,
   pas de double espace, des guillemets français espacés). */

const prix = (m: number) => formatePrix(m);

/** Toutes les chaînes fixes du catalogue, avec leur chemin. */
function chaines(v: unknown = fr, chemin = "fr", sortie: [string, string][] = []): [string, string][] {
  if (typeof v === "string") sortie.push([chemin, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => chaines(x, `${chemin}[${i}]`, sortie));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) chaines(x, `${chemin}.${k}`, sortie);
  return sortie;
}

describe("la tenue du catalogue", () => {
  const toutes = chaines();

  test("plus de mille libellés fixes", () => {
    expect(toutes.length).toBeGreaterThan(1000);
  });

  test("aucun libellé vide, sauf les deux voulus (commande annulée sans phrase d'état, issue « autre » du SAV)", () => {
    expect(toutes.filter(([, s]) => s === "").map(([c]) => c)).toEqual(["fr.compte.etat.annulee", "fr.sav.issue.autre"]);
  });

  test("aucun « undefined », « null » ni « NaN » écrit en dur", () => {
    expect(toutes.filter(([, s]) => /\bundefined\b|\bnull\b|\bNaN\b/.test(s))).toEqual([]);
  });

  test("aucune double espace, aucune espace en bord de libellé", () => {
    expect(toutes.filter(([, s]) => / {2}|^\s|\s$/.test(s))).toEqual([]);
  });

  test("les guillemets français sont toujours espacés à l'intérieur (« … »)", () => {
    expect(toutes.filter(([, s]) => /«\S|\S»/.test(s))).toEqual([]);
  });

  test("aucune espace avant une virgule ou un point", () => {
    expect(toutes.filter(([, s]) => /\s[,.]/.test(s))).toEqual([]);
  });

  test("le vouvoiement : aucun tutoiement dans les libellés", () => {
    expect(toutes.filter(([, s]) => /(?<!\p{L})(tu|ton|ta|tes|toi)(?!\p{L})/iu.test(s))).toEqual([]);
  });

  test("la devise est écrite TND, jamais DT", () => {
    expect(toutes.filter(([, s]) => /\bDT\b/.test(s))).toEqual([]);
  });

  test("aucun point d'exclamation (charte §4, en tête de fr.ts) : ni dans les libellés fixes, ni dans le sujet de l'e-mail de fin", () => {
    expect(toutes.filter(([, s]) => s.includes("!")).map(([c]) => c)).toEqual([]);
    expect(fr.courriels.commande.livree.sujet("CMD-1", "Maymar")).toBe("Commande CMD-1 : merci — Maymar");
  });

  test("le merci sans exclamation : avis, commande remise ou retirée, aperçu de l'e-mail « reçue »", () => {
    expect(fr.avis.merciPublie).toBe("Merci pour votre avis : il paraît sur la fiche d'ici quelques minutes.");
    expect(fr.avis.merciRelu).toBe("Merci pour votre avis : il paraîtra après relecture par la boutique.");
    expect(fr.compte.etat.livree).toBe("Livrée. Merci de votre confiance.");
    expect(fr.compte.etatRetrait.livree).toBe("Retirée. Merci de votre confiance.");
    expect(fr.courriels.commande.recue.apercu).toBe("Merci. Nous vous appelons pour la confirmer, puis nous la préparons.");
  });
});

describe("marque, commun, annonce", () => {
  test("le lien d'accueil se lit « <boutique> — accueil »", () => {
    expect(fr.marque.accueilAria("Maymar")).toBe("Maymar — accueil");
  });
  test("le bandeau : livraison offerte dès un seuil déjà formaté, garantie en mois", () => {
    expect(fr.annonce.livraisonOfferte(prix(150000))).toBe("Livraison offerte dès 150,000 TND d'achat");
    expect(fr.annonce.garantie(24)).toBe("Garantie 24 mois");
  });
});

describe("accueil", () => {
  test("la promesse avec les frais, et le seuil de gratuité s'il existe", () => {
    expect(fr.accueil.promesseAvecFrais(prix(7000))).toBe("Paiement à la livraison, partout en Tunisie — livraison 7,000 TND.");
    expect(fr.accueil.promesseAvecFrais(prix(7000), prix(200000))).toBe("Paiement à la livraison, partout en Tunisie — livraison 7,000 TND, offerte dès 200,000 TND.");
  });
  test("les avis vérifiés : « 1 avis vérifié », « 12 avis vérifiés »", () => {
    expect(fr.accueil.bentoAvisTotal(1)).toBe("1 avis vérifié");
    expect(fr.accueil.bentoAvisTotal(12)).toBe("12 avis vérifiés");
  });
  test("les questions, les bannières et le lookbook", () => {
    expect(fr.accueil.toutesLesQuestions(8)).toBe("Les 8 questions");
    expect(fr.accueil.banniereN(2, 5)).toBe("Bannière 2 sur 5");
    expect(fr.accueil.lookbookPoint("Valise Chatelet")).toBe("Voir la pièce : Valise Chatelet");
  });
});

describe("catalogue — les comptes et les filtres", () => {
  test("le bouton du tiroir de filtres : aucun, un, plusieurs résultats", () => {
    expect(fr.catalogue.voirResultats(0)).toBe("Aucun résultat");
    expect(fr.catalogue.voirResultats(1)).toBe("Voir le résultat");
    expect(fr.catalogue.voirResultats(37)).toBe("Voir les 37 résultats");
  });
  test("la fourchette de prix d'un filtre, en dinars : entre, au moins, au plus", () => {
    expect(fr.catalogue.prixEntre(50, 200)).toBe("50 à 200 TND");
    expect(fr.catalogue.prixEntre(0, 200)).toBe("0 à 200 TND");
    expect(fr.catalogue.prixEntre(50, null)).toBe("≥ 50 TND");
    expect(fr.catalogue.prixEntre(null, 200)).toBe("≤ 200 TND");
  });
  test("le compte de modèles : accordé, « sur » le total quand un filtre en retire", () => {
    expect(fr.catalogue.compte(1, 1)).toBe("1 modèle");
    expect(fr.catalogue.compte(24, 24)).toBe("24 modèles");
    expect(fr.catalogue.compte(1, 24)).toBe("1 modèle sur 24");
    expect(fr.catalogue.compte(3, 24)).toBe("3 modèles sur 24");
    expect(fr.catalogue.compte(0, 0)).toBe("0 modèle");
  });
  test("les filtres actifs, les modèles affichés", () => {
    expect(fr.catalogue.filtresActifs(1)).toBe("1 filtre actif");
    expect(fr.catalogue.filtresActifs(3)).toBe("3 filtres actifs");
    expect(fr.catalogue.tousAffiches(1)).toBe("Un seul modèle correspond à vos filtres.");
    expect(fr.catalogue.tousAffiches(6)).toBe("Les 6 modèles correspondant à vos filtres sont affichés.");
    expect(fr.catalogue.retirerEtVoirTout(40)).toBe("Retirer les filtres et voir les 40");
    expect(fr.catalogue.retirerLeFiltre("Noir")).toBe("Retirer le filtre Noir");
  });
  test("modèles, références, résultats : singulier jusqu'à 1, pluriel au-delà", () => {
    expect(fr.catalogue.modeles(0)).toBe("0 modèle");
    expect(fr.catalogue.modeles(1)).toBe("1 modèle");
    expect(fr.catalogue.modeles(2)).toBe("2 modèles");
    expect(fr.catalogue.references(1)).toBe("1 référence");
    expect(fr.catalogue.references(150)).toBe("150 références");
    expect(fr.catalogue.resultats(1)).toBe("1 résultat");
    expect(fr.catalogue.resultats(9)).toBe("9 résultats");
    expect(fr.catalogue.colorisN(4)).toBe("4 coloris");
  });
  test("les tranches d'une caractéristique chiffrée et la pagination", () => {
    expect(fr.catalogue.trancheMoins("500 W")).toBe("Jusqu'à 500 W");
    expect(fr.catalogue.trancheEntre("500 W", "1 000 W")).toBe("500 W à 1 000 W");
    expect(fr.catalogue.tranchePlus("1 000 W")).toBe("1 000 W et plus");
    expect(fr.catalogue.pageSur(2, 7)).toBe("Page 2 sur 7");
  });
  test("un axe de variante a un libellé par défaut", () => {
    expect(fr.catalogue.axes.taille).toBe("Taille");
    expect(fr.catalogue.axes.inconnu).toBeUndefined();
  });
});

describe("produit et stock", () => {
  test("les offres par quantité : « 1 pièce », « 3 pièces », le prix à l'unité", () => {
    expect(fr.produit.offrePieces(1)).toBe("1 pièce");
    expect(fr.produit.offrePieces(3)).toBe("3 pièces");
    expect(fr.produit.offreUnite(prix(59000))).toBe("59,000 TND l'unité");
  });
  test("choisir un axe, le minimum de commande, le lot", () => {
    expect(fr.produit.choisirAxe("taille")).toBe("Choisissez d'abord votre taille.");
    expect(fr.produit.minimum(6)).toBe("Se commande par 6 pièces au moins");
    expect(fr.produit.ajouterLot(6)).toBe("Ajouter 6 pièces au panier");
    expect(fr.produit.sousMinimumTexte(4, 6)).toBe("Il en reste 4, pour un minimum de 6 par commande : pas assez pour l'instant.");
    expect(fr.produit.ruptureExpliquee("Noir, 42")).toBe("Noir, 42 : plus en stock pour le moment.");
    expect(fr.produit.poidsSelonTaille("3,2 kg", "4,1 kg")).toBe("3,2 kg à 4,1 kg");
  });
  test("l'expédition, d'office ou après rappel, avec ou sans ville d'origine", () => {
    expect(fr.produit.expeditionTexte()).toBe("La commande est préparée dès sa réception, puis part. Le livreur vous appelle avant de se présenter.");
    expect(fr.produit.expeditionTexte("Sfax")).toBe("La commande est préparée dès sa réception, puis part de Sfax. Le livreur vous appelle avant de se présenter.");
    expect(fr.produit.expeditionAvecRappel()).toBe("On vous appelle d'abord pour confirmer l'adresse et la disponibilité, puis la commande part. Le livreur vous appelle avant de se présenter.");
    expect(fr.produit.expeditionAvecRappel("Tunis")).toContain("puis la commande part de Tunis.");
  });
  test("le retrait en magasin : « après confirmation » seulement si la boutique rappelle", () => {
    expect(fr.produit.retraitMagasinTexte("Sousse", "Prête sous 2 jours")).toBe("Gratuit, au magasin de Sousse. Prête sous 2 jours après confirmation.");
    expect(fr.produit.retraitMagasinTexte("Sousse", "Prête sous 2 jours", false)).toBe("Gratuit, au magasin de Sousse. Prête sous 2 jours.");
  });
  test("l'ajout depuis la carte et la galerie", () => {
    expect(fr.produit.ajoutCarte("Valise")).toBe("Ajouter au panier — Valise");
    expect(fr.produit.ajoutCarteLot(2, "Valise")).toBe("Ajouter 2 pièces au panier — Valise");
    expect(fr.produit.ajoutCarteChoisir("la taille", "Valise")).toBe("Choisir la taille et ajouter au panier — Valise");
    expect(fr.produit.ajoutCarteAjoute("Valise")).toBe("Ajouté au panier — Valise");
    expect(fr.produit.ajoutCarteParLot(6)).toBe("par 6");
    expect(fr.produit.photoN(1, 4)).toBe("Photo 1 sur 4");
    expect(fr.produit.agrandir(2, 4)).toBe("Agrandir la photo 2 sur 4");
    expect(fr.produit.conseilMessage("Valise Chatelet")).toBe("Bonjour, j'ai une question sur « Valise Chatelet ».");
  });
  test("le stock faible : « Dernière pièce » à 1, « Plus que n » au-delà", () => {
    expect(fr.stock.faible(1)).toBe("Dernière pièce");
    expect(fr.stock.faible(3)).toBe("Plus que 3");
  });
  test("le stock faible d'une valeur : la valeur en minuscules après « en »", () => {
    expect(fr.stock.faibleSur(1, "Noir")).toBe("Dernière pièce en noir");
    expect(fr.stock.faibleSur(2, "Bleu Nuit")).toBe("Plus que 2 en bleu nuit");
    // Une taille garde sa majuscule : « en l » ne se lisait pas.
    expect(fr.stock.faibleSur(2, "L")).toBe("Plus que 2 en L");
    expect(fr.stock.faibleSur(1, "XL")).toBe("Dernière pièce en XL");
  });
  test("les pièces disponibles toutes déclinaisons", () => {
    expect(fr.stock.disponibles(1)).toBe("1 pièce disponible");
    expect(fr.stock.disponibles(48)).toBe("48 pièces disponibles");
  });
});

describe("livraison — les frais arrivent déjà formatés", () => {
  test("frais fixes, offerts dès un seuil", () => {
    expect(fr.livraison.fraisFixes(prix(7000))).toBe("Toute la Tunisie — frais fixes de 7,000 TND.");
    expect(fr.livraison.fraisFixes(prix(7000), prix(200000))).toBe("Toute la Tunisie — frais fixes de 7,000 TND, offerts dès 200,000 TND d'achat.");
  });
  test("frais par région : la fourchette réelle", () => {
    expect(fr.livraison.fraisSelonRegion(prix(7000), prix(12000))).toBe("Toute la Tunisie — frais de 7,000 TND à 12,000 TND selon votre région.");
    expect(fr.livraison.fraisSelonRegion(prix(7000), prix(12000), prix(250000))).toBe("Toute la Tunisie — frais de 7,000 TND à 12,000 TND selon votre région, offerts dès 250,000 TND d'achat.");
  });
  test("frais par région, offerte dans une zone (minimum nul)", () => {
    expect(fr.livraison.fraisSelonRegion(null, prix(12000))).toBe("Toute la Tunisie — offerte dans certaines régions, jusqu'à 12,000 TND ailleurs.");
    expect(fr.livraison.fraisSelonRegion(null, prix(12000), prix(250000))).toBe("Toute la Tunisie — offerte dans certaines régions, jusqu'à 12,000 TND ailleurs, et partout dès 250,000 TND d'achat.");
  });
  test("frais par zone, calculés à la commande", () => {
    expect(fr.livraison.fraisParZone()).toBe("Les frais dépendent de votre région, calculés au moment de la commande.");
    expect(fr.livraison.fraisParZone(prix(300000))).toBe("Les frais dépendent de votre région, calculés au moment de la commande ; livraison offerte dès 300,000 TND d'achat.");
  });
  test("le délai : « 1 jour ouvré », « 2 jours ouvrés », « 2 à 4 jours ouvrés »", () => {
    expect(fr.livraison.delai(1, 1)).toBe("Livré en 1 jour ouvré");
    expect(fr.livraison.delai(2, 2)).toBe("Livré en 2 jours ouvrés");
    expect(fr.livraison.delai(2, 4)).toBe("Livré en 2 à 4 jours ouvrés");
    expect(fr.livraison.estimee("entre le 12 et le 14 août")).toBe("Commandé aujourd'hui, livré entre le 12 et le 14 août");
  });
});

describe("recherche, panne, introuvable", () => {
  test("les résultats d'une recherche : aucune, une, plusieurs pièces", () => {
    expect(fr.recherche.resultats(0, "valise")).toBe("Aucune pièce trouvée pour « valise »");
    expect(fr.recherche.resultats(1, "valise")).toBe("Une pièce trouvée pour « valise »");
    expect(fr.recherche.resultats(5, "valise")).toBe("5 pièces trouvées pour « valise »");
  });
  test("la recherche élargie dit ce qui a été retiré", () => {
    expect(fr.recherche.resultatsElargis(1, "valise rouge xl", "valise")).toBe("Rien pour « valise rouge xl » : une pièce pour « valise »");
    expect(fr.recherche.resultatsElargis(4, "valise rouge xl", "valise")).toBe("Rien pour « valise rouge xl » : 4 pièces pour « valise »");
  });
  test("les suggestions et la demande WhatsApp", () => {
    expect(fr.recherche.annonceSuggestions(0)).toBe("Aucune suggestion");
    expect(fr.recherche.annonceSuggestions(1)).toBe("Une suggestion");
    expect(fr.recherche.annonceSuggestions(6)).toBe("6 suggestions");
    expect(fr.recherche.voirTout(1, "sac")).toBe("Voir le résultat pour « sac »");
    expect(fr.recherche.voirTout(12, "sac")).toBe("Voir les 12 résultats pour « sac »");
    expect(fr.recherche.rienPour("sacoche")).toBe("Rien pour « sacoche » : essayez un mot plus court.");
    expect(fr.recherche.demandeWhatsapp("Maymar", "valise Delsey")).toBe("Bonjour Maymar, je cherche « valise Delsey » : l'avez-vous ?");
    expect(fr.recherche.reste("rouge")).toBe("et « rouge » dans le texte");
    expect(fr.recherche.ignores("xl")).toBe("Rien ne correspond à « xl » : voici le reste de ce que vous cherchez.");
    expect(fr.recherche.motPourMot("valise rouge")).toBe("Chercher « valise rouge » mot pour mot");
  });
  test("panne et page introuvable", () => {
    expect(fr.panne.reference("E-4F2A")).toBe("référence E-4F2A");
    expect(fr.introuvable.chercherMots("valise cabine")).toBe("Chercher « valise cabine »");
  });
});

describe("avis", () => {
  test("note sur cinq, totaux, étoiles", () => {
    expect(fr.avis.surCinq("4,6")).toBe("4,6 sur 5");
    expect(fr.avis.total(3)).toBe("3 avis");
    expect(fr.avis.totalVerifies(1)).toBe("1 avis vérifié");
    expect(fr.avis.totalVerifies(7)).toBe("7 avis vérifiés");
    expect(fr.avis.etoilesCourt(1)).toBe("1 étoile");
    expect(fr.avis.etoiles(5)).toBe("5 étoiles");
    expect(fr.avis.filtreNote(2)).toBe("2 étoiles");
    expect(fr.avis.formulaireTitre("Valise")).toBe("Votre avis sur Valise");
  });
  test("cinq qualificatifs, du plus bas au plus haut", () => {
    expect(fr.avis.qualificatif).toHaveLength(5);
    expect(fr.avis.qualificatif[0]).toBe("Décevant");
  });
  test("les photos des clients : auteur nommé ou non", () => {
    expect(fr.avis.photosClients(4)).toBe("Les photos des clients (4)");
    expect(fr.avis.photoDe("Amel")).toBe("Photo envoyée par Amel");
    expect(fr.avis.photoDe("")).toBe("Photo d'un client");
    expect(fr.avis.agrandirPhoto("Amel", 1, 3)).toBe("Agrandir la photo 1 sur 3, envoyée par Amel");
    expect(fr.avis.agrandirPhoto("", 2, 3)).toBe("Agrandir la photo 2 sur 3");
    expect(fr.avis.photosAide(3)).toBe("facultatif, 3 au plus : l'article reçu, porté ou utilisé");
    expect(fr.avis.photoChoisie(2)).toBe("Photo 2, choisie");
    expect(fr.avis.retirerPhoto(2)).toBe("Retirer la photo 2");
    expect(fr.avis.merciPhotos(1)).toBe("Avec 1 photo.");
    expect(fr.avis.merciPhotos(3)).toBe("Avec 3 photos.");
    expect(fr.avis.photoRatee("trop lourde")).toBe("Une photo n'a pas suivi : trop lourde");
    expect(fr.avis.photosClientsCourt(1)).toBe("1 photo de clients");
    expect(fr.avis.photosClientsCourt(9)).toBe("9 photos de clients");
  });
  test("filtrer les avis par note : « l'avis » seul, « les n avis » sinon", () => {
    expect(fr.avis.filtrerNote(5, 1)).toBe("Afficher l'avis à 5 étoiles");
    expect(fr.avis.filtrerNote(1, 4)).toBe("Afficher les 4 avis à 1 étoile");
  });
  test("le résultat d'un filtre : tous, avec photos, à n étoiles (accordé)", () => {
    expect(fr.avis.resultat("tous", 12)).toBe("12 avis");
    expect(fr.avis.resultat("photos", 3)).toBe("3 avis avec photos");
    expect(fr.avis.resultat("1", 2)).toBe("2 avis à 1 étoile");
    expect(fr.avis.resultat("4", 2)).toBe("2 avis à 4 étoiles");
  });
  test("la pagination des avis", () => {
    expect(fr.avis.lus(10, 34)).toBe("10 sur 34");
    expect(fr.avis.voirPlus(10)).toBe("Voir 10 avis de plus");
    expect(fr.avis.ajoutes(10)).toBe("10 avis de plus.");
    expect(fr.avis.statut.publie).toBe("Publié");
  });
});

describe("pixels, partage, lettre", () => {
  test("les plateformes publicitaires nommées selon ce qui est branché", () => {
    expect(fr.pixels.plateformes(true, true)).toBe("Facebook, Instagram et TikTok");
    expect(fr.pixels.plateformes(true, false)).toBe("Facebook et Instagram");
    expect(fr.pixels.plateformes(false, true)).toBe("TikTok");
  });
  test("la demande de consentement nomme la boutique et les plateformes", () => {
    expect(fr.pixels.texte("Maymar", "TikTok")).toStartWith("Maymar aimerait mesurer ses publicités sur TikTok. Avec votre accord");
  });
  test("le partage d'une fiche", () => {
    expect(fr.partage.boutonAria("Valise")).toBe("Partager : Valise");
    expect(fr.partage.message("Valise", "Maymar")).toBe("Valise, chez Maymar :");
  });
  test("la lettre : la phrase de consentement gardée en preuve nomme la boutique", () => {
    expect(fr.lettre.consentement("Maymar")).toBe("J'accepte de recevoir la lettre de Maymar par e-mail. Je peux me désinscrire à tout moment, d'un clic.");
    expect(fr.lettre.attente("amel@exemple.tn")).toBe("Presque fini : ouvrez l'e-mail envoyé à amel@exemple.tn et confirmez. Rien ne vous sera envoyé avant.");
    expect(fr.lettre.page.confirmerTexte("Maymar")).toContain("la lettre de Maymar vous arrivera");
    expect(fr.lettre.page.desinscrireTexte("Maymar")).toBe("Vous ne recevrez plus la lettre de Maymar, et votre adresse sera effacée.");
    expect(fr.lettre.page.inscritTexte("Maymar")).toStartWith("Bienvenue : la prochaine lettre de Maymar sera pour vous.");
  });
});

describe("souvent achetés ensemble, packs, panier", () => {
  test("ajouter un article d'un ensemble, par lot ou non", () => {
    expect(fr.ensemble.ajouterNom("Trousse", 1)).toBe("Ajouter Trousse au panier");
    expect(fr.ensemble.ajouterNom("Trousse", 3)).toBe("Ajouter Trousse au panier, par 3");
    expect(fr.ensemble.ajouteAnnonce("Trousse")).toBe("Trousse : ajouté au panier.");
    expect(fr.ensemble.choisir("Trousse")).toBe("Choisir la taille ou la couleur de Trousse");
  });
  test("les packs : économie, contenu, ligne de panier multipliée", () => {
    expect(fr.lots.economie(prix(25000))).toBe("Vous économisez 25,000 TND.");
    expect(fr.lots.ajouteAnnonce("Duo voyage")).toBe("Duo voyage : le pack est dans votre panier.");
    expect(fr.lots.contenu(3)).toBe("Le pack · 3 articles");
    expect(fr.lots.choisir("Valise")).toBe("Taille ou couleur — Valise");
    expect(fr.lots.ligne("Duo voyage", 1)).toBe("Pack « Duo voyage »");
    expect(fr.lots.ligne("Duo voyage", 2)).toBe("Pack « Duo voyage » × 2");
    expect(fr.lots.completer("Duo voyage")).toBe("Complétez le pack « Duo voyage »");
    expect(fr.lots.completerTexte(prix(399000), prix(40000))).toBe("399,000 TND les pièces ensemble : vous économisez 40,000 TND.");
    expect(fr.lots.voir("Trousse")).toBe("Voir Trousse");
  });
  test("le bouton du panier : vide, un article, plusieurs", () => {
    expect(fr.panier.ouvrir(0)).toBe("Panier, vide");
    expect(fr.panier.ouvrir(1)).toBe("Panier, 1 article");
    expect(fr.panier.ouvrir(4)).toBe("Panier, 4 articles");
  });
  test("le détail d'une ligne : « 2 × 159,000 TND » (le total d'abord, puis son détail)", () => {
    expect(fr.panier.quantiteFois(2, prix(159000))).toBe("2 × 159,000 TND");
    expect(fr.panier.palierApplique(3, prix(150000))).toBe("3 pour 150,000 TND");
  });
  test("les autres libellés du panier", () => {
    expect(fr.panier.retirer("Valise noire")).toBe("Retirer Valise noire");
    expect(fr.panier.quantiteDe("Valise noire")).toBe("Quantité : Valise noire");
    expect(fr.panier.retiree("Valise noire")).toBe("Retiré du panier : Valise noire.");
    expect(fr.panier.annulerRetrait("Valise noire")).toBe("Annuler : remettre Valise noire au panier");
    expect(fr.panier.parMinimum(6)).toBe("Par 6 au moins");
    expect(fr.panier.quantiteCourte(2)).toBe("Quantité : 2");
    expect(fr.panier.voir(3)).toBe("Voir le panier (3)");
    expect(fr.panier.titreCompte(3)).toBe("Panier (3)");
    expect(fr.panier.resteAvantGratuite(prix(41000))).toBe("Plus que 41,000 TND pour la livraison offerte.");
  });
});

describe("connexion — selon le canal de vérification de la boutique", () => {
  test("ce qu'il reste à confirmer : le numéro, l'e-mail, ou l'un des deux", () => {
    expect(fr.connexion.aConfirmer("sms")).toBe("Confirmez votre numéro avec le code reçu par SMS.");
    expect(fr.connexion.aConfirmer("email")).toBe("Confirmez votre adresse e-mail avec le code reçu.");
    expect(fr.connexion.aConfirmer("les_deux")).toBe("Confirmez votre numéro ou votre adresse e-mail avec le code reçu.");
  });
  test("la session expirée", () => {
    expect(fr.connexion.reconnexion("sms")).toBe("Votre session a expiré. Confirmez de nouveau votre numéro.");
    expect(fr.connexion.reconnexion("email")).toBe("Votre session a expiré. Reconnectez-vous avec un nouveau code.");
    expect(fr.connexion.reconnexion("les_deux")).toBe("Votre session a expiré. Reconnectez-vous avec un nouveau code.");
  });
  test("le code par e-mail", () => {
    expect(fr.connexion.codeEnvoyeEmail("amel@exemple.tn")).toBe("Code envoyé à amel@exemple.tn. Il n'arrive pas ? Regardez dans les courriers indésirables.");
    expect(fr.connexion.connecteEmail("amel@exemple.tn")).toBe("E-mail confirmé : amel@exemple.tn");
  });
});

describe("commande — le tunnel", () => {
  test("le code SMS au numéro tunisien", () => {
    expect(fr.commande.indicatif).toBe("+216");
    expect(fr.commande.codeEnvoye("+216 20 123 456")).toBe("Code envoyé au +216 20 123 456.");
    expect(fr.commande.connecte("+216 20 123 456")).toBe("Numéro confirmé : +216 20 123 456");
    expect(fr.commande.renvoyerDans(30)).toBe("Nouveau code possible dans 30 s");
  });
  test("palier, pack, zone de livraison", () => {
    expect(fr.commande.palier(3)).toBe("Prix par 3");
    expect(fr.commande.lot("Duo voyage")).toBe("Pack « Duo voyage »");
    expect(fr.commande.livraisonVers("Sfax")).toBe("Livraison vers Sfax");
  });
  test("la livraison d'un devis : ses frais convenus, ou offerte", () => {
    expect(fr.commande.modeDomicileDevis(prix(8000))).toBe("Partout en Tunisie, pour 8,000 TND : les frais convenus au devis.");
    expect(fr.commande.modeDomicileDevis(null)).toBe("Partout en Tunisie. Livraison offerte, comme convenu au devis.");
    expect(fr.commande.modeRetraitA("Sousse")).toBe("Retrait au magasin de Sousse");
    expect(fr.commande.modeRetraitA("Aïn Draham")).toBe("Retrait au magasin d'Aïn Draham");
    expect(fr.commande.modeRetraitTexte("Prête sous 4 heures")).toBe("Vous venez la chercher. Prête sous 4 heures.");
  });
  test("prête sous : en heures, ou en jours à partir de 48 heures pleines", () => {
    expect(fr.commande.pretSous(1)).toBe("Prête sous 1 heure");
    expect(fr.commande.pretSous(4)).toBe("Prête sous 4 heures");
    expect(fr.commande.pretSous(24)).toBe("Prête sous 24 heures");
    expect(fr.commande.pretSous(36)).toBe("Prête sous 36 heures");
    expect(fr.commande.pretSous(48)).toBe("Prête sous 2 jours");
    expect(fr.commande.pretSous(72)).toBe("Prête sous 3 jours");
    expect(fr.commande.pretSous(50)).toBe("Prête sous 50 heures");
  });
  test("le délai : un jour ouvré, des jours ouvrés, une fourchette", () => {
    expect(fr.commande.delai(1, 1)).toBe("1 jour ouvré");
    expect(fr.commande.delai(3, 3)).toBe("3 jours ouvrés");
    expect(fr.commande.delai(1, 3)).toBe("1 à 3 jours ouvrés");
  });
  test("le paiement en ligne et ses notes, au livreur ou au comptoir", () => {
    const m = prix(189000);
    expect(fr.commande.paiementRecu(m)).toBe("Votre paiement de 189,000 TND est reçu. Rien à régler à la livraison.");
    expect(fr.commande.paiementRecuRetrait(m)).toBe("Votre paiement de 189,000 TND est reçu. Rien à régler au comptoir.");
    expect(fr.commande.suitePayeeFaite(m)).toBe("189,000 TND réglés en ligne, par Konnect.");
    expect(fr.commande.paiementALaLivraisonNote(m)).toBe("C'est noté : vous réglerez 189,000 TND au livreur, à la remise du colis.");
    expect(fr.commande.paiementAuRetraitNote(m)).toBe("C'est noté : vous réglerez 189,000 TND au comptoir, en retirant votre commande.");
  });
  test("rétractation, supplément de poids, quantités", () => {
    expect(fr.commande.retractation(7)).toBe("Vous pouvez vous rétracter dans les 7 jours ouvrables qui suivent la réception.");
    expect(fr.commande.supplementPoids("12 kg")).toBe("dont supplément poids (12 kg)");
    expect(fr.commande.quantite(2)).toBe("Quantité : 2");
    expect(fr.commande.reste(1)).toBe("Il n'en reste que\u00a01.");
    expect(fr.commande.sousMinimum(6)).toBe("Se commande par 6 au moins.");
    expect(fr.commande.ajuster(6)).toBe("Passer à 6");
  });
  test("tout le panier indisponible : un article ou plusieurs, accordé", () => {
    expect(fr.commande.toutIndisponible(1)).toBe("Cet article n'est plus disponible");
    expect(fr.commande.toutIndisponible(3)).toBe("Ces articles ne sont plus disponibles");
    expect(fr.commande.toutIndisponibleTexte(1)).toStartWith("Épuisé ou retiré de la boutique depuis que vous l'avez ajouté");
    expect(fr.commande.toutIndisponibleTexte(1)).toEndWith("Sa fiche dit s'il revient.");
    expect(fr.commande.toutIndisponibleTexte(2)).toStartWith("Épuisés ou retirés de la boutique depuis que vous les avez ajoutés");
    expect(fr.commande.toutIndisponibleTexte(2)).toEndWith("Leur fiche dit s'ils reviennent.");
    expect(fr.commande.retirerTout(1)).toBe("Le retirer du panier");
    expect(fr.commande.retirerTout(2)).toBe("Les retirer du panier");
  });
  test("la page de fin : merci, numéro, la suite", () => {
    expect(fr.commande.merciTitre("Amel")).toBe("Merci, Amel.");
    expect(fr.commande.merciNumero("CMD-2026-00042")).toBe("Votre commande CMD-2026-00042 est enregistrée.");
    expect(fr.commande.suiteAppelTexte("+216 20 123 456")).toBe("La boutique vous appelle au +216 20 123 456 avant de préparer le colis.");
    expect(fr.commande.suiteAppelTexteRetrait("+216 20 123 456")).toBe("La boutique vous appelle au +216 20 123 456 avant de préparer la commande.");
    expect(fr.commande.suiteLivraisonTexte(prix(189000))).toBe("Vous réglez 189,000 TND en espèces au livreur. Vous pouvez refuser le colis à la remise.");
    expect(fr.commande.suiteRetraitTexte(prix(189000))).toBe("Au comptoir, à votre nom : vous réglez 189,000 TND en espèces en la retirant.");
    expect(fr.commande.suivreInvite("+216 20 123 456")).toContain("connectez-vous avec le +216 20 123 456");
  });
  test("l'expédition annoncée : après confirmation, d'office, ou à l'arrivage, avec ou sans délai", () => {
    expect(fr.commande.suiteExpeditionTexte("2 à 4 jours ouvrés")).toBe("Le colis part après confirmation : comptez 2 à 4 jours ouvrés.");
    expect(fr.commande.suiteExpeditionTexte()).toBe("Le colis part après confirmation.");
    expect(fr.commande.suiteExpeditionTexteConfirmee("2 jours ouvrés")).toBe("La boutique prépare votre colis : comptez 2 jours ouvrés.");
    expect(fr.commande.suiteExpeditionTexteConfirmee()).toBe("La boutique prépare votre colis.");
    expect(fr.commande.suiteExpeditionTexteArrivage("3 jours ouvrés")).toBe("Le colis part à l'arrivage : comptez ensuite 3 jours ouvrés.");
    expect(fr.commande.suiteExpeditionTexteArrivage()).toBe("Le colis part à l'arrivage.");
  });
  test("la préparation d'une commande à retirer", () => {
    expect(fr.commande.suitePreparationTexte("Prête sous 2 jours")).toBe("La boutique prépare la commande après confirmation. Prête sous 2 jours.");
    expect(fr.commande.suitePreparationTexteConfirmee("Prête sous 2 jours")).toBe("La boutique prépare votre commande. Prête sous 2 jours.");
    expect(fr.commande.suitePreparationTexteArrivage("Prête sous 2 jours")).toBe("La boutique prépare la commande dès l'arrivage. Prête sous 2 jours.");
  });
  test("le statut d'une commande : refusée à la livraison, et ses noms pour un retrait", () => {
    expect(fr.commande.statut.refusee).toBe("Refusée à la livraison");
    expect(fr.commande.statutRetrait.expediee).toBe("Prête au retrait");
    expect(fr.commande.statutRetrait.recue).toBeUndefined();
  });
});

describe("facture et codes promo", () => {
  test("le matricule fiscal court", () => {
    expect(fr.facture.matriculeCourt("1234567A/M/000")).toBe("MF 1234567A/M/000");
  });
  test("l'offre d'un code : pourcentage, montant (formaté par l'appelant), livraison offerte", () => {
    expect(fr.promo.offre("pourcentage", 10, prix)).toBe("−10 %");
    expect(fr.promo.offre("montant", 15000, prix)).toBe("−15,000 TND");
    expect(fr.promo.offre("montant", null, prix)).toBe("−0,000 TND");
    expect(fr.promo.offre("livraison", null, prix)).toBe("Livraison offerte");
    expect(fr.promo.offre(null, null, prix)).toBe("Livraison offerte");
  });
  test("les autres libellés d'un code", () => {
    expect(fr.promo.ligne("ETE26")).toBe("Code ETE26");
    expect(fr.promo.economie(prix(18900))).toBe("Vous économisez 18,900 TND.");
    expect(fr.promo.avoirReste(prix(20000))).toBe("Pris sur votre avoir : il vous restera 20,000 TND pour une prochaine commande.");
    expect(fr.promo.raisons.pas_encore("1er septembre")).toBe("Ce code sera valable à partir du 1er septembre.");
    expect(fr.promo.raisons.minimum(prix(100000), prix(11000))).toBe("Ce code vaut dès 100,000 TND d'achat : il vous manque 11,000 TND.");
  });
  test("un code refusé à la commande : la raison sans son point final, puis la suite", () => {
    expect(fr.promo.refuseCommande("Ce code a expiré.")).toBe("Ce code a expiré. Le total est recalculé sans lui : vérifiez-le, puis confirmez.");
    expect(fr.promo.refuseCommande("Ce code n'est plus valable")).toBe("Ce code n'est plus valable. Le total est recalculé sans lui : vérifiez-le, puis confirmez.");
    expect(fr.promo.refuseCommande("Déjà servi.. \n ")).toBe("Déjà servi. Le total est recalculé sans lui : vérifiez-le, puis confirmez.");
  });
});

describe("comptes pro et devis", () => {
  test("la demande de compte pro, validée, refusée ou retirée", () => {
    expect(fr.pro.demandeTexte("12/03/2026")).toBe("Envoyée le 12/03/2026 : la boutique l'examine et vous répond ici.");
    expect(fr.pro.valideTexte("Plomberie Ben Salem")).toBe("Plomberie Ben Salem : vos prix pro s'affichent sur les fiches, au panier et à la commande.");
    expect(fr.pro.refuseTexte(null)).toBe("La boutique n'a pas ouvert de compte pro.");
    expect(fr.pro.refuseTexte("matricule illisible")).toBe("La boutique n'a pas ouvert de compte pro : matricule illisible");
    expect(fr.pro.retireTexte(null)).toBe("Votre compte pro a été fermé.");
    expect(fr.pro.retireTexte("activité cessée")).toBe("Votre compte pro a été fermé : activité cessée");
    expect(fr.pro.economie(prix(12000))).toBe("Vous économisez 12,000 TND");
  });
  test("le devis : articles accordés, connexion selon le canal", () => {
    expect(fr.devis.articles(1)).toBe("1 article");
    expect(fr.devis.articles(12)).toBe("12 articles");
    expect(fr.devis.connexionTitre("sms")).toBe("Votre numéro, pour recevoir la réponse");
    expect(fr.devis.connexionTitre("email")).toBe("Connectez-vous, pour recevoir la réponse");
    expect(fr.devis.connexionTexte("sms")).toContain("par SMS : le devis arrive dans « Mes commandes », à ce numéro.");
    expect(fr.devis.connexionTexte("email")).toBe("Un code vous est envoyé par e-mail : le devis arrive dans « Mes commandes ».");
    expect(fr.devis.connexionTexte("les_deux")).toContain("par SMS ou par e-mail, au choix");
    expect(fr.devis.connexionAccepterTexte("sms")).toStartWith("Il est rattaché au numéro qui l'a demandé");
    expect(fr.devis.connexionAccepterTexte("email")).toStartWith("Il est rattaché au compte qui l'a demandé");
  });
  test("les dates et numéros d'un devis", () => {
    expect(fr.devis.envoyee("D-2026-0012")).toBe("Demande D-2026-0012 envoyée");
    expect(fr.devis.demandeLe("10 août 2026")).toBe("Demandé le 10 août 2026");
    expect(fr.devis.valableJusquau("24 août 2026")).toBe("Valable jusqu'au 24 août 2026");
    expect(fr.devis.expireLe("24 août 2026")).toBe("N'est plus valable depuis le 24 août 2026");
    expect(fr.devis.commande("CMD-2026-00042")).toBe("Commande CMD-2026-00042");
    expect(fr.devis.tunnelTitre("D-2026-0012")).toBe("Accepter le devis D-2026-0012");
    expect(fr.devis.tarif("D-2026-0012")).toBe("Prix du devis D-2026-0012");
    // Le client qui refuse un devis chiffré lit « Refusé » ; celui qui retire sa demande, « Demande retirée » (alpha, Mourad N074).
    expect(fr.devis.statut.refuse).toBe("Refusé");
    expect(fr.devis.statut.retire).toBe("Demande retirée");
  });
});

describe("menu et compte client", () => {
  test("le menu du téléphone compte les pièces", () => {
    expect(fr.menu.pieces(1)).toBe("1 pièce");
    expect(fr.menu.pieces(30)).toBe("30 pièces");
  });
  test("commander à nouveau en partie : ce qui est revenu, ce qui manque", () => {
    expect(fr.compte.recommanderPartiel(1, ["Trousse"])).toBe("1 article remis au panier. N'est plus disponible : Trousse.");
    expect(fr.compte.recommanderPartiel(3, ["Trousse", "Valise L"])).toBe("3 articles remis au panier. Ne sont plus disponibles : Trousse, Valise L.");
    expect(fr.compte.recommanderPartiel(0, ["Trousse"])).toBe("N'est plus disponible : Trousse.");
  });
  test("la fidélité : bon suivant, cumul, bons", () => {
    expect(fr.compte.fidelite.prochain(prix(60000), 10)).toBe("Encore 60,000 TND d'achats livrés pour votre prochain bon de 10 %.");
    expect(fr.compte.fidelite.cumul(prix(440000))).toBe("440,000 TND d'achats livrés.");
    expect(fr.compte.fidelite.bon(10)).toBe("10 % de réduction");
    expect(fr.compte.fidelite.jusquau("31/12/2026")).toBe("valable jusqu'au 31/12/2026");
  });
  test("l'espace client : bonjour, ancienneté, connexion par code", () => {
    expect(fr.compte.espace.bonjour("Amel")).toBe("Bonjour Amel");
    expect(fr.compte.espace.bonjour(null)).toBe("Bonjour");
    expect(fr.compte.espace.depuis("12/03/2026")).toBe("Votre compte, depuis le 12/03/2026");
    expect(fr.compte.espace.parCode(true, "+216 20 123 456")).toBe("Par un code à six chiffres, envoyé par SMS au +216 20 123 456.");
    // Huit chiffres par e-mail (mailer_otp_length, audit de sécurité du 07/12), six par SMS.
    expect(fr.compte.espace.parCode(false, "amel@exemple.tn")).toBe("Par un code à huit chiffres, envoyé à amel@exemple.tn.");
    expect(fr.compte.espace.mdpActif(null)).toStartWith("Mot de passe en place. Oublié ?");
    expect(fr.compte.espace.mdpActif("02/05/2026")).toStartWith("Mot de passe en place depuis le 02/05/2026. Oublié ?");
    expect(fr.compte.espace.donneesTexte("Maymar")).toContain("Ce que Maymar garde sur vous");
    expect(fr.compte.espace.donneesTexte("Maymar")).toContain("loi organique n° 2004-63");
    expect(fr.compte.espace.identifiantMdp("sms")).toBe("Numéro de téléphone");
    expect(fr.compte.espace.identifiantMdp("email")).toBe("Adresse e-mail");
    expect(fr.compte.espace.identifiantMdp("les_deux")).toBe("E-mail ou numéro de téléphone");
  });
  test("le chapô et la connexion du compte, selon le canal", () => {
    expect(fr.compte.chapo("sms")).toStartWith("Vos commandes passées avec votre numéro");
    expect(fr.compte.chapo("email")).toStartWith("Vos commandes et où elles en sont");
    expect(fr.compte.connexionTexte("sms")).toBe("Saisissez le numéro avec lequel vous avez commandé : un code vous est envoyé par SMS.");
    expect(fr.compte.connexionTexte("email")).toBe("Saisissez l'adresse e-mail avec laquelle vous avez commandé : un code vous y est envoyé.");
    expect(fr.compte.connexionTexte("les_deux")).toBe("Connectez-vous comme à votre commande, par SMS ou par e-mail : un code vous est envoyé.");
    expect(fr.compte.connecte("+216 20 123 456")).toBe("Connecté avec le +216 20 123 456");
    expect(fr.compte.connecteEmail("amel@exemple.tn")).toBe("Connecté avec amel@exemple.tn");
  });
  test("ce que le compte apporte, dit selon le canal", () => {
    expect(fr.compte.avantages.titre("Maymar")).toBe("Votre compte Maymar");
    expect(fr.compte.avantages.code("sms")).toEqual(["Rien à retenir", "Un code reçu par SMS suffit pour entrer."]);
    expect(fr.compte.avantages.code("email")).toEqual(["Rien à retenir", "Un code reçu par e-mail suffit pour entrer."]);
    expect(fr.compte.avantages.code("les_deux")).toEqual(["Rien à retenir", "Un code reçu par SMS ou par e-mail suffit pour entrer."]);
    expect(fr.compte.avantages.suivi).toHaveLength(2);
  });
  test("supprimer son compte : la boutique nommée, les commandes gardées", () => {
    expect(fr.compte.supprimer.texte("Maymar")).toStartWith("Maymar oublie votre compte");
    expect(fr.compte.supprimer.faitTexte("Maymar")).toBe("Maymar ne garde que l'historique de vos commandes passées. À bientôt, peut-être.");
  });
  test("la rétractation et les messages préparés pour la boutique", () => {
    expect(fr.compte.passeeLe("10/08/2026")).toBe("Passée le 10/08/2026");
    expect(fr.compte.messageCommande("CMD-2026-00042")).toBe("Bonjour, à propos de ma commande CMD-2026-00042 : ");
    expect(fr.compte.retractation("12 août", "28 août")).toBe("Vous avez changé d'avis ? Reçue le 12 août : vous pouvez vous rétracter jusqu'au 28 août, sans avoir à vous justifier.");
    expect(fr.compte.messageRetractation("CMD-2026-00042")).toBe("Bonjour, je souhaite me rétracter pour ma commande CMD-2026-00042 : ");
    expect(fr.compte.retractationEnvoyee("13/08/2026")).toStartWith("Demande de rétractation envoyée le 13/08/2026 :");
    expect(fr.compte.retractationTraitee("13/08/2026", "15/08/2026")).toBe("Rétractation demandée le 13/08/2026, traitée par la boutique le 15/08/2026.");
    expect(fr.compte.messageRenvoi("CMD-2026-00042")).toBe("Bonjour, ma commande CMD-2026-00042 n'a pas pu m'être livrée : pouvez-vous me la renvoyer ?");
    expect(fr.compte.messageRetrait("CMD-2026-00042")).toBe("Bonjour, je n'ai pas pu retirer ma commande CMD-2026-00042 : puis-je encore venir la chercher ?");
  });
  test("une commande dans la liste : articles, lieu, suivi", () => {
    expect(fr.compte.articles(1)).toBe("1 article");
    expect(fr.compte.articles(2)).toBe("2 articles");
    expect(fr.compte.livraisonA("Sfax")).toBe("Livraison à Sfax");
    expect(fr.compte.retraitA("Magasin de Sousse")).toBe("À retirer : Magasin de Sousse");
    expect(fr.compte.retireeA("Magasin de Sousse")).toBe("Retirée au magasin : Magasin de Sousse");
  });
  test("le suivi : transporteur et numéro séparés d'un point médian, rien d'écrit sans eux", () => {
    expect(fr.compte.suivi("Aramex", "AX123")).toBe("Avec Aramex · suivi AX123");
    expect(fr.compte.suivi("Aramex", null)).toBe("Avec Aramex");
    expect(fr.compte.suivi(null, "AX123")).toBe("suivi AX123");
    expect(fr.compte.suivi(null, null)).toBe("");
  });
  test("la frise de suivi : quatre étapes, à domicile comme au retrait", () => {
    expect(fr.compte.frise).toEqual(["Reçue", "Confirmée", "Expédiée", "Livrée"]);
    expect(fr.compte.friseRetrait).toEqual(["Reçue", "Confirmée", "Prête", "Retirée"]);
  });
  test("un refus à la livraison n'accuse le client que s'il a refusé", () => {
    expect(fr.compte.etatRefus.client).toStartWith("Vous l'avez refusée");
    expect(fr.compte.etatRefus.injoignable).toStartWith("Le livreur n'a pas pu vous joindre");
    expect(fr.compte.etatRefus.livreur).not.toContain("refusé");
    // Perdu : ni « revenu », ni une somme à payer (alpha, clients N066, nadia N095).
    expect([cleRefus({ refus_origine: "livreur" }), cleRefus({}), cleRefus({ refus_origine: "livreur", colis_perdu: true }), cleRefus({ refus_origine: "client", colis_perdu: true })])
      .toEqual(["livreur", "autre", "perdu", "clientPerdu"]);
    for (const k of ["perdu", "clientPerdu"]) expect(fr.compte.etatRefus[k]).not.toContain("revenu");
    expect(fr.compte.etatRefus.perdu).toBe("Le livreur a perdu votre colis : vous n'avez rien à payer. La boutique vous propose la suite.");
  });
});

describe("SAV, pied de page, contact", () => {
  test("la garantie de la boutique, en mois", () => {
    expect(fr.sav.garantieDuree(12)).toBe("Les articles vendus par la boutique sont garantis 12 mois à compter de la livraison, en plus de la garantie légale.");
  });
  test("les demandes de SAV", () => {
    expect(fr.sav.envoyee("S-0007")).toBe("Demande S-0007 envoyée : la boutique vous rappelle pour convenir de la suite.");
    expect(fr.sav.surCommande("CMD-2026-00042")).toBe("Commande CMD-2026-00042");
    expect(fr.sav.enCoursSurArticle("S-0007")).toBe("demande S-0007 en cours");
    expect(fr.sav.etapes).toHaveLength(3);
  });
  test("le pied : droits de l'année, avec ou sans origine", () => {
    expect(fr.pied.droits(2026, "Maymar")).toBe("© 2026 Maymar");
    expect(fr.pied.droits(2026, "Maymar", "Tunis")).toBe("© 2026 Maymar — Tunis");
    expect(fr.pied.reseauAria("Facebook", "Facebook")).toBe("Facebook (nouvel onglet)");
    expect(fr.pied.reseauAria("Instagram", "@maymar.tn")).toBe("Instagram — @maymar.tn (nouvel onglet)");
    expect(fr.pied.livrePar("Aramex")).toBe("Livré par Aramex");
    expect(fr.pied.retraitA("Sousse")).toBe("Retrait au magasin, à Sousse");
  });
  test("le contact nomme la boutique", () => {
    expect(fr.contact.chapo("Maymar")).toBe("Une question sur une pièce, une commande ou une livraison ? Maymar vous répond.");
    expect(fr.contact.messageWhatsapp("Maymar")).toBe("Bonjour Maymar, j'ai une question : ");
  });
});

describe("reprise, favoris, comparaison, commerce, vente, site vitrine", () => {
  test("la reprise d'un panier", () => {
    expect(fr.reprise.chapo("Maymar")).toBe("Les pièces que vous aviez choisies chez Maymar, à leur prix d'aujourd'hui.");
  });
  test("les favoris : aucun, un, plusieurs", () => {
    expect(fr.favoris.lienAria(0)).toBe("Mes favoris");
    expect(fr.favoris.lienAria(1)).toBe("Mes favoris, 1 pièce");
    expect(fr.favoris.lienAria(4)).toBe("Mes favoris, 4 pièces");
    expect(fr.favoris.ajouter("Valise")).toBe("Ajouter aux favoris : Valise");
    expect(fr.favoris.retirer("Valise")).toBe("Retirer des favoris : Valise");
  });
  test("la comparaison : le maximum annoncé, le retrait jusqu'à zéro", () => {
    expect(fr.comparaison.ajouter("Valise")).toBe("Comparer : Valise");
    expect(fr.comparaison.retirer("Valise")).toBe("Retirer de la comparaison : Valise");
    expect(fr.comparaison.comparer(2)).toBe("Comparer (2)");
    expect(fr.comparaison.ajoutee(1, 4)).toBe("1 pièce à comparer.");
    expect(fr.comparaison.ajoutee(3, 4)).toBe("3 pièces à comparer.");
    expect(fr.comparaison.ajoutee(4, 4)).toBe("4 pièces à comparer : c'est le maximum, la prochaine remplacera la plus ancienne.");
    expect(fr.comparaison.retiree(0)).toBe("Plus rien à comparer.");
    expect(fr.comparaison.retiree(1)).toBe("Retirée : 1 pièce à comparer.");
    expect(fr.comparaison.retiree(2)).toBe("Retirée : 2 pièces à comparer.");
  });
  test("la structure Commerce : rayon, panier vide ou compté", () => {
    expect(fr.commerce.toutLeRayon("Bagagerie")).toBe("Tout le rayon Bagagerie");
    expect(fr.commerce.panierAria(0)).toBe("Panier, vide");
    expect(fr.commerce.panierAria(1)).toBe("Panier, 1 article");
    expect(fr.commerce.panierAria(5)).toBe("Panier, 5 articles");
  });
  test("la page de vente monoproduit", () => {
    expect(fr.vente.commanderTotal(prix(89000))).toBe("Commander · 89,000 TND");
    expect(fr.vente.offreChoisie("2 pièces")).toBe("Votre offre : 2 pièces.");
    expect(fr.vente.rappel(prix(89000), true)).toBe("Dès 89,000 TND, payé à la livraison.");
    expect(fr.vente.rappel(prix(89000), false)).toBe("Dès 89,000 TND.");
  });
  test("le site vitrine : le message prêt, avec la référence si elle existe", () => {
    expect(fr.siteVitrine.appeler("+216 71 234 567")).toBe("Appeler le +216 71 234 567");
    expect(fr.siteVitrine.message("Maymar", "Valise Chatelet", "DLS-001")).toBe("Bonjour Maymar, cette pièce m'intéresse : Valise Chatelet (réf. DLS-001). ");
    expect(fr.siteVitrine.message("Maymar", "Valise Chatelet", null)).toBe("Bonjour Maymar, cette pièce m'intéresse : Valise Chatelet. ");
    expect(fr.siteVitrine.sujet("Valise Chatelet")).toBe("Renseignement : Valise Chatelet");
    expect(fr.siteVitrine.commandeTexte("Maymar")).toStartWith("Pour commander, écrivez à Maymar ou appelez");
  });
});

describe("précommande et alerte de retour", () => {
  test("la précommande dit comment elle se paie, selon la boutique", () => {
    const debut = "Elle n'est pas encore en stock : commandez-la maintenant, nous l'expédions dès son arrivée. ";
    expect(fr.precommande.texte("livraison")).toBe(`${debut}Vous ne payez qu'à la livraison.`);
    expect(fr.precommande.texte("les-deux")).toBe(`${debut}Vous pouvez la payer à la livraison.`);
    expect(fr.precommande.texte("en-ligne")).toBe(`${debut}Vous la payez en ligne en commandant.`);
  });
  test("le reste à précommander : « Plus qu'une » à 1", () => {
    expect(fr.precommande.reste(1)).toBe("Plus qu'une à précommander sur cet arrivage.");
    expect(fr.precommande.reste(5)).toBe("Encore 5 à précommander sur cet arrivage.");
  });
  test("la date d'arrivée prévue, partout", () => {
    expect(fr.precommande.titre("20 août")).toBe("En précommande · arrivée prévue vers le 20 août");
    expect(fr.precommande.valeurs("Noir, L", "20 août")).toBe("Noir, L : en précommande, arrivée prévue vers le 20 août.");
    expect(fr.precommande.ligne("20 août")).toBe("Précommande · arrivée vers le 20 août");
    expect(fr.precommande.suivi("20 août")).toBe("Elle attend son arrivage, prévu vers le 20 août : elle part dès qu'il est là.");
  });
  test("au tunnel et à la page de fin : payée maintenant en ligne, ou rien avant la livraison", () => {
    expect(fr.precommande.tunnel("20 août", true)).toBe("Une partie de votre commande est à recevoir : elle part dès l'arrivage, prévu vers le 20 août. Vous la payez maintenant, en ligne.");
    expect(fr.precommande.tunnel("20 août", false)).toBe("Une partie de votre commande est à recevoir : elle part dès l'arrivage, prévu vers le 20 août. Vous payez à la livraison, rien avant.");
    expect(fr.precommande.merci("20 août", true)).toBe("Une partie est à recevoir : nous l'expédions dès l'arrivage, prévu vers le 20 août.");
    expect(fr.precommande.merci("20 août", false)).toBe("Une partie est à recevoir : nous l'expédions dès l'arrivage, prévu vers le 20 août. Rien n'est à payer avant.");
  });
  test("aucun arrivage annoncé : on ne promet pas de date", () => {
    expect(fr.precommande.tunnel("20 août", false, true)).toContain("prévu vers le 20 août. Rien n'est à payer avant.");
    expect(fr.precommande.tunnel(null, false)).toBe("Une partie de votre commande est à recevoir : elle part dès que tout est là. Vous payez à la livraison, rien avant.");
    expect(fr.precommande.merci(null, true)).toBe("Une partie est à recevoir : nous l'expédions dès que tout est là, et la boutique vous tient au courant.");
    expect(fr.precommande.suivi(null)).toBe("Elle attend des pièces à recevoir : elle part dès que tout est là.");
    expect(fr.precommande.aRecevoir(50, "4 janvier")).toBe("50 à recevoir, vers le 4 janvier");
    expect(fr.precommande.aRecevoir(50, null)).toBe("50 à recevoir");
  });
  test("l'alerte de retour : « au » numéro, « à » l'adresse e-mail", () => {
    expect(fr.alerte.notee("20 123 456", true)).toBe("C'est noté : nous vous prévenons au 20 123 456 dès son retour.");
    expect(fr.alerte.notee("amel@exemple.tn", false)).toBe("C'est noté : nous vous prévenons à amel@exemple.tn dès son retour.");
    expect(fr.alerte.deja("amel@exemple.tn")).toBe("C'est déjà noté pour amel@exemple.tn : nous vous prévenons dès son retour.");
    expect(fr.alerte.ruptureExpliquee("Noir")).toBe("Noir : en rupture. Choisissez-la pour qu'on vous prévienne de son retour.");
  });
  test("le suivi sans compte et les pages", () => {
    expect(fr.suivi.numeroAide("CMD-2026-00042")).toBe("Par exemple CMD-2026-00042");
    expect(fr.pages.miseAJour("10 août 2026")).toBe("Mise à jour le 10 août 2026");
  });
});

describe("SEO", () => {
  test("le gabarit de titre garde le %s pour Next", () => {
    expect(fr.seo.gabaritTitre("Maymar")).toBe("%s | Maymar");
  });
  test("les descriptions du site, du catalogue, d'un produit", () => {
    expect(fr.seo.descriptionSite("Maymar")).toBe("Maymar : stock réel, prix en dinars, paiement à la livraison partout en Tunisie.");
    expect(fr.seo.catalogueDescription("Maymar", true)).toBe("Le catalogue Maymar : stock réel, prix en dinars, paiement à la livraison partout en Tunisie.");
    // Sans paiement à la livraison, ou un site vitrine : rien de promis qui ne soit vrai.
    expect(fr.seo.catalogueDescription("Maymar", false)).toBe("Le catalogue Maymar : stock réel, prix en dinars, livraison partout en Tunisie.");
    expect(fr.seo.catalogueDescription("Maymar", null)).toBe("Le catalogue Maymar. Pour commander, contactez la boutique.");
    expect(fr.seo.produitDescription("Valise Chatelet", prix(459000), true)).toBe("Valise Chatelet — 459,000 TND. Paiement à la livraison partout en Tunisie.");
    expect(fr.seo.produitDescription("Valise Chatelet", prix(459000), false)).toBe("Valise Chatelet — 459,000 TND. Livraison partout en Tunisie.");
    expect(fr.seo.produitDescription("Valise Chatelet", prix(459000), null)).toBe("Valise Chatelet — 459,000 TND. Pour le commander, contactez la boutique.");
  });
  test("un rayon : la description courte sans son point final, la promesse selon le paiement", () => {
    expect(fr.seo.rayonDescription("Valises", "Maymar", "Rigides et légères.", true)).toBe("Valises chez Maymar : Rigides et légères. Prix en dinars, paiement à la livraison partout en Tunisie.");
    expect(fr.seo.rayonDescription("Valises", "Maymar", "Rigides et légères . ", false)).toBe("Valises chez Maymar : Rigides et légères. Prix en dinars, livraison partout en Tunisie.");
    expect(fr.seo.rayonDescription("Valises", "Maymar", "", null)).toBe("Valises chez Maymar.");
  });
  test("une liste filtrée devenue page : son nombre de produits, le paiement à la livraison ou non", () => {
    expect(fr.seo.filtreDescription("Perceuses STANLEY", "Comptoir Triphasé", 12, true)).toBe("Perceuses STANLEY chez Comptoir Triphasé : 12 produits, stock réel. Prix en dinars, paiement à la livraison partout en Tunisie.");
    expect(fr.seo.filtreDescription("Perceuses STANLEY", "Comptoir Triphasé", 12, false)).toBe("Perceuses STANLEY chez Comptoir Triphasé : 12 produits, stock réel. Prix en dinars, livraison partout en Tunisie.");
  });
  test("llms.txt : le retrait, le nombre de produits accordé", () => {
    expect(fr.seo.llms.retrait("Sousse")).toBe("Retrait possible au magasin, à Sousse.");
    expect(fr.seo.llms.nbProduits(0)).toBe("0 produit");
    expect(fr.seo.llms.nbProduits(1)).toBe("1 produit");
    expect(fr.seo.llms.nbProduits(87)).toBe("87 produits");
  });
});

describe("e-mails", () => {
  test("le code de connexion", () => {
    expect(fr.courriels.code.sujet("Maymar")).toBe("Votre code de connexion — Maymar");
    expect(fr.courriels.code.apercu("482913")).toBe("482913 : votre code pour vous connecter.");
    expect(fr.courriels.code.texte("Maymar")).toBe("Voici le code pour vous connecter à Maymar et suivre vos commandes.");
  });
  test("invitation, mot de passe, changement d'adresse", () => {
    expect(fr.courriels.invitation.sujet("Maymar")).toBe("Votre accès à Maymar");
    expect(fr.courriels.invitation.titre("Maymar")).toBe("Votre accès à Maymar");
    expect(fr.courriels.motDePasse.sujet("Maymar")).toBe("Nouveau mot de passe — Maymar");
    expect(fr.courriels.changementEmail.sujet("Maymar")).toBe("Confirmez votre nouvelle adresse — Maymar");
    expect(fr.courriels.changementEmail.apercu("482913")).toBe("482913 : le code pour confirmer votre nouvelle adresse.");
  });
  test("la lettre : confirmation, déjà inscrit, raison", () => {
    expect(fr.courriels.lettre.sujet("Maymar")).toBe("Confirmez votre inscription à la lettre — Maymar");
    expect(fr.courriels.lettre.texte("Maymar")).toContain("la lettre de Maymar");
    expect(fr.courriels.lettre.dejaSujet("Maymar")).toBe("Vous êtes déjà inscrit à la lettre — Maymar");
    expect(fr.courriels.lettre.dejaTexte("Maymar")).toStartWith("Votre adresse reçoit déjà la lettre de Maymar");
    expect(fr.courriels.lettre.raison("Maymar")).toBe("Vous recevez cet e-mail parce que votre adresse a été inscrite à la lettre de Maymar.");
  });
  test("les étapes d'une commande : sujets avec numéro et marque", () => {
    const c = fr.courriels.commande;
    expect(c.recue.sujet("CMD-2026-00042", "Maymar")).toBe("Commande CMD-2026-00042 reçue — Maymar");
    expect(c.recue.texte("CMD-2026-00042")).toStartWith("Votre commande CMD-2026-00042 est bien arrivée.");
    expect(c.confirmee.sujet("CMD-2026-00042", "Maymar")).toBe("Commande CMD-2026-00042 confirmée — Maymar");
    expect(c.livree.sujet("CMD-2026-00042", "Maymar")).toContain("Commande CMD-2026-00042");
    expect(c.livree.texte("CMD-2026-00042")).toStartWith("Votre commande CMD-2026-00042 vous a été remise.");
    expect(c.annulee.sujet("CMD-2026-00042", "Maymar")).toBe("Commande CMD-2026-00042 annulée — Maymar");
    expect(c.annulee.texte("CMD-2026-00042")).toBe("Votre commande CMD-2026-00042 est annulée : elle ne vous sera pas livrée, et vous n'avez rien à payer.");
    expect(c.annulee.motif("rupture de stock")).toBe("Motif : rupture de stock");
  });
  test("confirmée et expédiée : un texte pour le retrait, un pour la livraison", () => {
    const c = fr.courriels.commande;
    expect(c.confirmee.texte("CMD-1", true)).toBe("Votre commande CMD-1 est confirmée : nous la préparons, et vous dirons quand venir la retirer.");
    expect(c.confirmee.texte("CMD-1", false)).toBe("Votre commande CMD-1 est confirmée : nous la préparons. Un e-mail vous dira quand elle part.");
    expect(c.expediee.sujet("CMD-1", "Maymar", true)).toBe("Commande CMD-1 prête au retrait — Maymar");
    expect(c.expediee.sujet("CMD-1", "Maymar", false)).toBe("Votre commande CMD-1 est en route — Maymar");
    expect(c.expediee.apercu(true)).toBe("Elle vous attend au magasin.");
    expect(c.expediee.apercu(false)).toBe("Le livreur vous appellera avant de passer.");
    expect(c.expediee.titre(true)).toBe("Votre commande vous attend");
    expect(c.expediee.titre(false)).toBe("Votre commande est en route");
    expect(c.expediee.texte("CMD-1", true)).toBe("Votre commande CMD-1 est prête : elle vous attend au magasin.");
    expect(c.expediee.texte("CMD-1", false)).toBe("Votre commande CMD-1 a été remise au livreur. Il vous appellera avant de passer.");
  });
  test("les e-mails de l'équipe : nouvelle commande, annulation par le client", () => {
    const c = fr.courriels.commande;
    expect(c.equipe.sujet("CMD-1", prix(189000))).toBe("Nouvelle commande CMD-1 — 189,000 TND");
    expect(c.equipe.apercu("Amel Ben Salah")).toBe("Amel Ben Salah vient de commander sur la vitrine.");
    expect(c.equipe.texte("Amel Ben Salah")).toBe("Amel Ben Salah vient de commander sur la vitrine. Elle attend dans le backoffice.");
    expect(c.equipeAnnulee.sujet("CMD-1")).toBe("Commande CMD-1 annulée par le client");
    expect(c.equipeAnnulee.apercu("Amel")).toBe("Amel a annulé sa commande avant votre appel.");
    expect(c.equipeAnnulee.texte("Amel")).toContain("Ne la préparez pas : le stock est revenu.");
    expect(c.equipeCorrigee.sujet("CMD-1")).toBe("Commande CMD-1 : adresse corrigée par le client");
    expect(c.equipeCorrigee.apercu("Amel")).toContain("avant votre appel");
    expect(c.equipeCorrigee.texte("Amel")).toContain("l'historique de la commande garde l'ancienne");
  });
  test("le récapitulatif : remise avec ou sans code, paiement, colis", () => {
    const c = fr.courriels.commande;
    expect(c.suiviNote("CMD-1")).toBe("Pour la suivre, gardez son numéro, CMD-1, et le téléphone de la commande.");
    expect(c.remise("ETE26")).toBe("Remise (ETE26)");
    expect(c.remise(null)).toBe("Remise");
    expect(c.paiementCod(prix(189000))).toBe("À la livraison, en espèces : 189,000 TND.");
    expect(c.paiementCodRetrait(prix(189000))).toBe("Au magasin, au retrait : 189,000 TND.");
    expect(c.colis("Aramex", "AX123")).toBe("Transporteur : Aramex · Numéro de suivi : AX123");
    expect(c.colis(null, "SIM-00000042")).toBe("Numéro de suivi : SIM-00000042");
    expect(c.colis("Aramex", null)).toBe("Transporteur : Aramex");
    expect(c.colis(null, null)).toBe("");
    expect(c.raison("Maymar")).toBe("Vous recevez cet e-mail parce que vous avez commandé sur Maymar.");
  });
  test("les raisons d'un e-mail, côté acheteur et côté équipe", () => {
    expect(fr.courriels.raisonAcheteur("Maymar")).toBe("Vous recevez cet e-mail parce que votre adresse a été saisie sur Maymar.");
    expect(fr.courriels.raisonEquipe("Maymar")).toBe("Vous recevez cet e-mail parce qu'un accès à Maymar a été ouvert à votre adresse.");
  });
});

describe("Studio, formulaire de contact, e-mail de demande", () => {
  test("les domaines du Studio : « 1 projet », « n projets »", () => {
    expect(fr.studio.domaine(1)).toBe("1 projet");
    expect(fr.studio.domaine(7)).toBe("7 projets");
    expect(fr.studio.etape(2)).toBe("Étape 2");
    expect(fr.studio.voirLeProjet("Riad Sidi Bou")).toBe("Voir le projet : Riad Sidi Bou");
  });
  test("le titre de contact du Studio va à la ligne", () => {
    expect(fr.studio.contactTitre.split("\n")).toEqual(["Parlons de", "votre projet."]);
  });
  test("le formulaire : à propos de, la mention nommant la boutique", () => {
    expect(fr.formulaire.aPropos("Riad Sidi Bou")).toBe("À propos de : Riad Sidi Bou");
    expect(fr.formulaire.mention("Maymar")).toBe("Vos coordonnées ne servent qu'à Maymar pour vous répondre.");
  });
  test("le merci du formulaire : numéro de demande, « au » téléphone, « à » l'adresse e-mail", () => {
    expect(fr.formulaire.merciTexte("Maymar", null)).toBe("Maymar l'a reçue et vous répond au plus vite.");
    expect(fr.formulaire.merciTexte("Maymar", "D-0042")).toBe("Maymar l'a reçue (n° D-0042) et vous répond au plus vite.");
    expect(fr.formulaire.merciTexte("Maymar", "D-0042", "+216 20 123 456")).toBe("Maymar l'a reçue (n° D-0042) et vous répond au plus vite, au +216 20 123 456.");
    expect(fr.formulaire.merciTexte("Maymar", null, "amel@exemple.tn")).toBe("Maymar l'a reçue et vous répond au plus vite, à amel@exemple.tn.");
  });
  test("l'e-mail d'une demande à l'équipe", () => {
    expect(fr.courrielDemande.sujet("D-0042", "Amel Ben Salah")).toBe("Nouvelle demande D-0042 — Amel Ben Salah");
    expect(fr.courrielDemande.apercu("Aménagement")).toBe("Aménagement : à rappeler.");
    expect(fr.courrielDemande.apercu(null)).toBe("Une demande à rappeler.");
    expect(fr.courrielDemande.texte("Amel")).toBe("Amel a écrit depuis le formulaire de la vitrine.");
    expect(fr.courrielDemande.aPropos("Riad")).toBe("À propos de : Riad");
  });
});

describe("la recherche qui ne trouve pas tout", () => {
  const r = Object.values(fr as unknown as Record<string, Record<string, unknown>>).find((x) => x && typeof x === "object" && "resultatsConseils" in x) as unknown as {
    resultatsConseils: (n: number, q: string) => string; resultatsProches: (n: number, q: string) => string;
  };
  test("des conseils y répondent, au singulier et au pluriel", () => {
    expect(r.resultatsConseils(1, "derby")).toBe("Aucune pièce trouvée pour « derby », mais un de nos conseils y répond");
    expect(r.resultatsConseils(3, "derby")).toEndWith("mais 3 de nos conseils y répondent");
  });
  test("les noms les plus proches", () => {
    expect(r.resultatsProches(1, "percuseuse")).toBe("Rien pour « percuseuse ». La pièce au nom le plus proche :");
    expect(r.resultatsProches(4, "percuseuse")).toContain("Les 4 pièces au nom le plus proche");
  });
});

describe("le devis fait par la boutique, à l'écran et sur sa feuille", () => {
  test("qui l'a fait, son numéro, ses jours, le règlement convenu", () => {
    const f = fr.feuilleDevis;
    expect(fr.devis.faitLe("3 janvier")).toBe("Fait par la boutique le 3 janvier");
    expect(fr.devis.expire("demain")).toBe("expire demain");
    expect([f.titreNumero("DEV-00012"), f.le("3 janvier 2027"), f.valable("18 janvier 2027"), f.matricule("1234567A/M/000"), f.reglement("par chèque, 30 jours après la livraison")])
      .toEqual(["Devis DEV-00012", "Le 3 janvier 2027", "Valable jusqu'au 18 janvier 2027", "Matricule fiscal : 1234567A/M/000", "Règlement par chèque, 30 jours après la livraison."]);
  });
});

describe("ce qui suit la commande", () => {
  test("l'échange, vu du client", () => {
    expect(fr.suites.echangeDe("SEL-7")).toBe("Échange de la commande SEL-7");
    expect(fr.suites.aRendre("1 × Blazer · 40")).toBe("À rendre au livreur : 1 × Blazer · 40.");
    expect(fr.suites.reprise("1 × Blazer · 40", "20,000 TND")).toBe("Un livreur passe reprendre : 1 × Blazer · 40. Il vous remet 20,000 TND en espèces.");
    // Un autre a reçu la commande : c'est chez lui que le livreur passe, et à lui qu'il remet l'argent.
    expect(fr.suites.reprise("1 × Blazer · 40", "20,000 TND", true)).toBe("Un livreur passe reprendre : 1 × Blazer · 40, chez la personne qui a reçu le colis. Il lui remet 20,000 TND en espèces.");
    expect(fr.suites.reprise("1 × Blazer · 40", null, true)).toBe("Un livreur passe reprendre : 1 × Blazer · 40, chez la personne qui a reçu le colis.");
    expect(fr.suites.dire.echange.jusquau("4 janvier")).toBe("possible jusqu'au 4 janvier");
    expect(fr.suites.demande.reponse("Chez Nadia")).toBe("Réponse de Chez Nadia");
  });
  test("le signalement : combien, et les photos (alpha, clients N050)", () => {
    expect(fr.sav.surRecues(2, 5)).toBe("2 sur 5");
    expect(fr.sav.photosAide(3)).toContain("3 au plus");
    expect([fr.sav.photosJointes(1), fr.sav.photosJointes(2)]).toEqual(["Votre photo est jointe.", "Vos 2 photos sont jointes."]);
  });
  test("le bas de page dit aussi le remboursement (alpha, clients N008)", () => {
    expect(fr.pied.retractation(10)).toBe("10 jours ouvrables après la réception pour changer d'avis et être remboursé.");
  });
});
