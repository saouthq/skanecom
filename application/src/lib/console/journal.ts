/* ============================================================================
   LE JOURNAL DE LA PLATEFORME — les gestes tracés dans plateforme.journal_audit
   (console et back-office), et ce qu'on en dit.
   ========================================================================== */

import { lignesJournal, type EtatReglages } from "@/lib/gestion/reglages";
import { formateMontant } from "@/lib/prix";
import { direReglement, parMoyen, type Reglement } from "@/lib/reglement";
import { direJournal, type EntreeJournal } from "@/lib/gestion/devis";
import { SANS_FORMULE } from "./formules";
import { REGLES, type Emplacement } from "./images-marque";
import { ribLisible } from "./payer";
import { phrasePrixChanges, type PrixChanges } from "./prix-casses";
import { jourLisible } from "./skanfact";
import { LIBELLES_MODULES, LIBELLES_STATUT } from "./libelles";
import { ETAPES_MISE_EN_PLACE, type CleEtape } from "./mise-en-place";
import { LIBELLE_ETAPE, type EtapeProspect } from "./prospects";
import { MODES_SUPPORT, type ModeSupport } from "./support";

export const ACTIONS: Record<string, string> = {
  "boutique.creer": "Boutique créée",
  "boutique.metier": "Préréglage du métier posé",
  "demonstration.remplir": "Démonstration remplie depuis une autre",
  "demonstration.vider": "Démonstration vidée",
  "boutique.activite_simulee": "Activité simulée",
  "boutique.prefixe_commandes": "Préfixe des numéros de commande changé",
  "boutique.statut": "Statut changé",
  "boutique.demonstration": "Cliente ou démonstration",
  "boutique.sur_le_site": "Sur le site de SkanEcom",
  "boutique.ouverte_equipe": "Vitrine ouverte à son équipe",
  "domaine.ajouter": "Domaine ajouté",
  "theme.modifier": "Marque modifiée",
  "theme.image": "Image de la marque",
  "module.activer": "Module activé",
  "module.couper": "Module coupé",
  "mise_en_place.faite": "Étape de mise en place faite",
  "mise_en_place.a_faire": "Étape de mise en place à refaire",
  "catalogue.importer": "Fichier importé au catalogue",
  "catalogue.import_annule": "Import annulé",
  "catalogue.photos": "Photos importées",
  "catalogue.photos_retirees": "Photos d'un import retirées",
  "equipe.ajouter": "Membre invité",
  "equipe.modifier": "Accès modifié",
  "equipe.lien": "Lien d'accès remis",
  "equipe.nommer": "Nom d'un membre",
  "support.ouvert": "Accès support ouvert",
  "support.ferme": "Accès support fermé",
  // Ce que l'assistance change dans le backoffice pendant un accès (private.support_trace) : toujours noté.
  "support.article": "Article changé par l'assistance", "support.photo": "Photos changées par l'assistance",
  "support.caracteristique": "Caractéristiques changées par l'assistance", "support.commande": "Commande changée par l'assistance",
  "support.client": "Client changé par l'assistance", "support.versement": "Versement changé par l'assistance",
  "support.fournisseur": "Fournisseur changé par l'assistance",
  "facturation.lier": "Reliée à son client SkanFact",
  "facturation.delier": "Déliée de son client SkanFact",
  "facturation.abonnement": "Abonnement suivi",
  "facturation.abonnement_oublie": "Abonnement plus suivi",
  "facturation.abonnement_suspendu": "Abonnement suspendu",
  "facturation.abonnement_repris": "Abonnement repris",
  "facturation.consigne": "Facture : ce que le client doit faire",
  "facturation.dite_payee": "Le client dit avoir payé",
  "facturation.pdf": "Facture en PDF pour le client",
  "facturation.relance": "Client relancé",
  "boutique.fermeture_prevue": "Fermeture notée pour une date",
  "boutique.fermeture_annulee": "Fermeture annulée, elle reste ouverte",
  "boutique.formule": "Formule changée",
  "boutique.droits": "Droits ajustés (formule sur mesure)",
  "boutique.renommer": "Boutique renommée",
  "boutique.cloner": "Configuration clonée",
  "domaine.principal": "Domaine principal changé",
  "domaine.retirer": "Domaine retiré",
  "domaine.certificats_verifies": "Certificats des domaines vérifiés",
  "note.ajouter": "Note de suivi",
  "note.epingler": "Note épinglée",
  "note.detacher": "Note détachée",
  "note.supprimer": "Note retirée",
  "note.rappel_fait": "Rappel fait",
  "formule.creer": "Formule créée",
  "formule.modifier": "Formule modifiée",
  "formule.supprimer": "Formule supprimée",
  "annonce.publier": "Annonce publiée",
  "annonce.arreter": "Annonce arrêtée",
  "annonce.supprimer": "Annonce supprimée",
  "administrateur.nommer": "Entrée dans l'équipe SkanEcom",
  "administrateur.role": "Rôle SkanEcom changé",
  "administrateur.retirer": "Sortie de l'équipe SkanEcom",
  "administrateur.double_auth": "Double authentification réinitialisée",
  "reglages.modifier": "Réglages modifiés (back-office)",
  "compte.mot_de_passe": "Mot de passe changé",
  "compte.adresse": "Adresse de connexion changée",
  "compte.adresse_autorisee": "Nouvelle adresse demandée pour un commerçant (boîte perdue)",
  "compte.deconnexion_partout": "Déconnecté de tous les appareils",
  "compte.codes_secours": "Codes de secours créés",
  "compte.code_secours": "Code de secours utilisé",
  "compte.double_auth_refaite": "Nouvelle application d'authentification enregistrée",
  "export.journal": "Journal exporté",
  "export.tableau": "Tableau de bord exporté",
  "export.boutiques": "Liste des boutiques exportée",
  "boutique.contact": "Coordonnées du client",
  "ticket.fichier_pris": "Fichier d'un ticket téléchargé par SkanEcom",
  "identite.donnee": "Pièce d'identité donnée pour la facture",
  "identite.lue": "Pièce d'identité lue par SkanEcom",
  "identite.retiree": "Pièce d'identité retirée",
  "boutique.effacee": "Données de la boutique effacées",
  "boutique.fichiers_effaces": "Fichiers de la boutique effacés",
  "plateforme.delai_effacement": "Délai avant d'effacer une boutique partie",
  "plateforme.site_prix": "Prix des formules sur le site",
  "administrateur.double_auth_exigee": "Double authentification de l'équipe SkanEcom : réglage changé",
  "administrateur.double_auth_boutiques": "Double authentification de toutes les boutiques : réglage changé",
  "administrateur.lien_affiche": "Liens d'accès : montrés à qui invite, ou envoyés par e-mail seulement",
  "plateforme.alertes": "Alertes de la surveillance : réglage changé",
  "plateforme.seuil_retard": "Retard d'un client : jours avant « À surveiller » changés",
  "plateforme.redaction": "Rédaction par l'IA : limite par boutique et par jour changée",
  "plateforme.erreurs_reglees": "Erreurs de l'application marquées réglées",
  "plateforme.maintenance": "Maintenance de toute la plateforme",
  "boutique.maintenance": "Maintenance de la vitrine",
  "boutique.file_relancee": "File d'envois relancée",
  "boutique.cache_vide": "Cache de la vitrine vidé",
  "plateforme.taches_lancees": "Tâches de fond lancées à la main",
  "plateforme.fournisseurs_essayes": "Fournisseurs essayés à la main",
  "plateforme.trafic_relu": "Trafic relu à la main",
  "plateforme.conditions_brouillon": "Conditions de service : brouillon enregistré",
  "plateforme.conditions_publiees": "Conditions de service : version publiée",
  "boutique.conditions_acceptees": "Conditions de service acceptées par le propriétaire",
  "boutique.double_auth_exigee": "Double authentification de l'équipe de la boutique : réglage changé",
  "prospect.creer": "Prospect ajouté",
  "prospect.modifier": "Prospect modifié",
  "prospect.etape": "Prospect : étape changée",
  "prospect.gagne": "Prospect gagné",
  "prospect.demonstration": "Démonstration préparée pour un prospect",
  "prospect.retirer": "Prospect retiré",
  "boutique.quotas": "Quotas d'envoi de la boutique",
  "boutique.credit_envois": "Crédit d'envois du mois",
  "boutique.credit_envois_retire": "Crédit d'envois retiré",
  "formule.quotas": "Quotas d'envoi de la formule",
  "plateforme.forfait_envoi": "Forfait du fournisseur d'envois",
  "boutique.courriels": "E-mails de la boutique : nom affiché, réponses",
  "boutique.domaine_envoi": "Domaine d'envoi des e-mails",
  "boutique.domaine_branche": "Domaine branché chez Cloudflare",
  "boutique.domaine_achete": "Domaine acheté",
  "plateforme.courriels": "E-mails de l'équipe : adresse de réponse",
  "plateforme.contact": "Téléphone et WhatsApp de SkanEcom",
  "plateforme.paiement": "Compte où les commerçants paient SkanEcom",
  "konnect.brancher": "Compte Konnect branché (paiement en ligne)",
  "konnect.retirer": "Compte Konnect retiré",
  "transporteur.brancher": "Transporteur branché",
  "transporteur.retirer": "Transporteur retiré",
  // Les gestes des back-offices (tracés par la boutique elle-même)
  "accueil.modifier": "Accueil de la vitrine modifié",
  "produit.supprimer": "Produit supprimé", "produit.tva": "TVA d'un article changée",
  "commande.retour_client": "Retour d'un client", "commande.colis_perdu": "Colis refusé perdu",
  "commande.reprise": "Pièce à reprendre chez un client", "commande.reprise_annulee": "Reprise chez un client annulée",
  "commande.paye_par": "Moyen de paiement au magasin corrigé", "commande.sortie_caisse": "Caisse d'un remboursement précisée",
  "lieu.retrait_ouvert": "Retrait ouvert dans un magasin", "lieu.retrait_modifie": "Magasin de retrait modifié", "lieu.retrait_ferme": "Retrait fermé dans un magasin",
  "lieu.desserte": "Gouvernorats livrés d'abord par un lieu",
  "envoi.parti": "Pièces envoyées à un autre magasin", "envoi.recu": "Pièces reçues d'un autre magasin", "envoi.defait": "Envoi entre magasins défait",
  "lieu.creer": "Lieu de stock créé", "lieu.modifier": "Lieu de stock modifié", "lieu.retirer": "Lieu de stock retiré",
  "declinaison.supprimer": "Version supprimée", "fournisseur.supprimer": "Fournisseur retiré",
  "lettre.envoyer": "Lettre envoyée aux inscrits", "lettre.arreter": "Envoi d'une lettre arrêté",
  "ticket.ouvrir": "Ticket d'assistance ouvert", "ticket.repondre": "Réponse à un ticket", "ticket.note": "Note interne sur un ticket",
  "ticket.prendre": "Ticket pris en charge", "ticket.resoudre": "Ticket résolu", "ticket.rouvrir": "Ticket rouvert", "ticket.message_efface": "Message d'un ticket effacé",
  "client.creer": "Client créé", "client.numero_reconnu": "Numéro d'un compte client reconnu", "client.modifier": "Coordonnées d'un client corrigées", "panier.reprendre": "Panier ignoré repris",
  "rayon.creer": "Rayon créé", "rayon.modifier": "Rayon modifié", "rayon.ordonner": "Rayons réordonnés",
  "rayon.image": "Image d'un rayon", "rayon.retirer": "Rayon retiré", "rayon.choisir": "Rayons de départ choisis", "rayon.referencement": "Rayon : titre et description pour Google",
  "conseil.creer": "Conseil créé", "conseil.retirer": "Conseil retiré",
  "apparence.publier": "Apparence de la vitrine publiée",
  "page.creer": "Page créée", "page.modifier": "Page modifiée", "page.ordonner": "Pages réordonnées", "page.retirer": "Page retirée",
  "arrivage.annoncer": "Arrivage annoncé", "arrivage.modifier": "Arrivage modifié", "arrivage.annuler": "Arrivage annulé", "arrivage.recevoir": "Arrivage reçu", "arrivage.prix": "Prix d'un arrivage reçu corrigé",
  "avis.publier": "Avis publié", "avis.ecarter": "Avis écarté", "avis.repondre": "Réponse à un avis", "avis.retirer_photo": "Photo d'un avis retirée",
  "clients.compte_pro": "Compte pro d'un client", "clients.siege": "Siège d'un client professionnel", "clients.confiance": "Confiance accordée à un client", "clients.conditions": "Conditions de règlement d'un client",
  "code_promo.creer": "Code promo créé", "code_promo.modifier": "Code promo modifié", "code_promo.retirer": "Code promo retiré",
  "code_promo.couper": "Code promo coupé", "code_promo.reactiver": "Code promo réactivé",
  "soldes.lancer": "Prix barrés lancés", "soldes.terminer": "Prix barrés terminés", "soldes.dater": "Prix barrés : dernier jour changé",
  "lot.creer": "Pack créé", "lot.modifier": "Pack modifié", "lot.retirer": "Pack retiré",
  "lot.couper": "Pack retiré de la vente", "lot.rallumer": "Pack remis en vente",
  "panier.relance": "Panier abandonné relancé", "panier.ignore": "Panier abandonné laissé",
  "alerte_retour.prevenue": "Clients prévenus du retour en stock", "alerte_retour.annulee": "Demandes de retour en stock closes",
  "commande.facturation": "Facturation d'une commande corrigée",
  "devis.creer": "Devis commencé", "devis.envoyer": "Devis envoyé", "devis.annuler": "Devis annulé",
  "devis.accord": "Devis accepté", "devis.refus": "Devis refusé par le client",
  "reglement.noter": "Règlement reçu noté", "reglement.annuler": "Règlement annulé", "reglement.porter": "Chèque ou traite porté à la banque",
  "reglement.deja_paye": "Commande payée avant la remise", "reglement.rendre": "Paiement d'avance rendu au client",
  "objectif.fixer": "Objectif du mois fixé",
  "lettre.retirer": "Inscrit à la lettre retiré",
  "export.commandes": "Commandes exportées", "export.tva": "TVA du mois exportée", "export.caisse": "Caisse du mois exportée", "export.factures": "Factures exportées", "export.stock_au": "Stock à une date exporté", "export.inventaire": "Feuille d'inventaire exportée", "export.lettre": "Inscrits à la lettre exportés",
  "export.articles": "Articles des commandes exportés", "export.clients": "Clients exportés",
  "export.catalogue": "Catalogue exporté", "export.stock": "Journal du stock exporté",
  "export.complet": "Toutes les données exportées", "export.photos": "Photos exportées",
  "export.sav": "Demandes de SAV exportées", "export.versements": "Versements des livreurs exportés", "export.reglements": "Règlements reçus exportés",
  "catalogue.saisie_serie": "Prix, poids et TVA saisis en série", "prix.pro_en_serie": "Prix pro posés en série",
  "catalogue.geste_groupe": "Geste groupé sur le catalogue", "catalogue.geste_groupe_annule": "Geste groupé sur le catalogue annulé",
  "prix.annuler_serie": "Prix en série annulés",
  "produit.premiere_declinaison": "Deuxième version ajoutée", "produit.declinaisons_ajoutees": "Versions ajoutées",
  "produit.axe_renomme": "Noms des versions changés", "variante.corrigee": "Version corrigée",
  "commande.geste_defait": "Dernier geste sur une commande défait", "commande.jour_livraison": "Jour de livraison corrigé", "versement.ecart_en_frais": "Écart d'un versement compté en frais", "commande.retour_annule": "Retour d'un client annulé",
  "commande.echange": "Pièce échangée", "commande.echange_annule": "Échange annulé", "commande.piece_echange": "Pièce échangée revenue",
  "commande.demande_vue": "Message d'un client lu, sur sa commande",
  "commande.demande_repondue": "Réponse à un client sur sa commande", "commande.client_ecrit": "Message écrit à un client, sur sa commande",
  "commande.demande_appliquee": "Demande d'un client appliquée à sa commande",
  "facture.faite": "Facture faite", "facture.avoir": "Avoir fait", "facture.annulee": "Facture annulée par un avoir", "facture.envoyee": "Facture envoyée au client",
  "commande.facture_remise": "Facture remise au client", "commande.facture_a_remettre": "Facture de nouveau à remettre",
  "commande.retractation_repondue": "Rétractation : le client a une réponse", "commande.retractation_traitee": "Rétractation traitée", "commande.retractation_rouverte": "Rétractation rouverte",
  "reglages.zone": "Zone de livraison", "reglages.zone_supprimee": "Zone de livraison supprimée", "reglages.gouvernorats": "Gouvernorats livrés",
  "reglages.tranche_poids": "Tranche de poids", "reglages.tranche_poids_supprimee": "Tranche de poids supprimée",
  "vigilance.reportee": "Signal mis à plus tard",
  "vigilance.reprise": "Signal repris",
};

/** Les genres de gestes, pour filtrer le journal (le préfixe de l'action) :
 *  un par préfixe de ACTIONS, car la base filtre sur le préfixe exact. D'où
 *  deux genres de clients, « client.* » et « clients.* ». */
export const GENRES_JOURNAL: { cle: string; titre: string }[] = [
  { cle: "boutique", titre: "Boutiques" },
  { cle: "demonstration", titre: "Démonstrations" },
  { cle: "formule", titre: "Formules" },
  { cle: "module", titre: "Modules" },
  { cle: "domaine", titre: "Domaines" },
  { cle: "theme", titre: "Marque" },
  { cle: "catalogue", titre: "Catalogue" },
  { cle: "produit", titre: "Produits" },
  { cle: "declinaison", titre: "Versions" },
  { cle: "fournisseur", titre: "Fournisseurs" },
  { cle: "lieu", titre: "Lieux de stock" },
  { cle: "envoi", titre: "Envois entre magasins" },
  { cle: "rayon", titre: "Rayons" },
  { cle: "equipe", titre: "Équipes des boutiques" },
  { cle: "support", titre: "Accès support" },
  { cle: "facturation", titre: "Facturation" },
  { cle: "facture", titre: "Factures des commandes" },
  { cle: "versement", titre: "Versements des livreurs" },
  { cle: "reglages", titre: "Réglages" },
  { cle: "note", titre: "Notes de suivi" },
  { cle: "annonce", titre: "Annonces" },
  { cle: "administrateur", titre: "Équipe SkanEcom" },
  { cle: "mise_en_place", titre: "Mise en place" },
  { cle: "compte", titre: "Comptes (mot de passe, codes de secours)" },
  { cle: "identite", titre: "Pièces d'identité" },
  { cle: "export", titre: "Exports" },
  { cle: "vigilance", titre: "À surveiller (mis à plus tard)" },
  { cle: "prospect", titre: "Prospects" },
  { cle: "plateforme", titre: "Plateforme (fournisseurs, e-mails)" },
  { cle: "page", titre: "Pages de la vitrine" },
  { cle: "conseil", titre: "Conseils de la vitrine" },
  { cle: "apparence", titre: "Apparence de la vitrine" },
  { cle: "accueil", titre: "Accueil de la vitrine" },
  { cle: "avis", titre: "Avis clients" },
  { cle: "code_promo", titre: "Codes promo" },
  { cle: "soldes", titre: "Prix barrés" },
  { cle: "lot", titre: "Packs" },
  { cle: "arrivage", titre: "Arrivages" },
  { cle: "devis", titre: "Devis" },
  { cle: "reglement", titre: "Règlements reçus" },
  { cle: "client", titre: "Clients (création, coordonnées)" },
  { cle: "clients", titre: "Clients (compte pro, confiance)" },
  { cle: "ticket", titre: "Tickets d'assistance" },
  { cle: "objectif", titre: "Objectif du mois" },
  { cle: "lettre", titre: "Lettre d'information" },
  { cle: "konnect", titre: "Paiement en ligne (Konnect)" },
  { cle: "transporteur", titre: "Transporteurs connectés" },
  { cle: "prix", titre: "Prix en série" },
  { cle: "variante", titre: "Versions corrigées" },
  { cle: "panier", titre: "Paniers abandonnés" },
  { cle: "alerte_retour", titre: "Retours en stock" },
  { cle: "commande", titre: "Commandes" },
];

/** Le nom d'un geste ; un geste sans nom (ajouté depuis) se lit quand même,
 *  sans son code : « code_promo.couper » → « Code promo : couper ». */
export function libelleAction(action: string): string {
  if (ACTIONS[action]) return ACTIONS[action];
  const [genre, geste = ""] = action.split(".");
  const titre = GENRES_JOURNAL.find((g) => g.cle === genre)?.titre ?? genre.replace(/_/g, " ");
  return `${titre.charAt(0).toUpperCase()}${titre.slice(1)}${geste ? ` : ${geste.replace(/_/g, " ")}` : ""}`;
}

/** Une tranche de poids, comme le backoffice la dit (la base la trace en grammes). */
function tranchePoids(c: string): string {
  if (!/^\d+$/.test(c)) return c === "au-delà" ? "Au-delà de la dernière tranche" : c;
  const g = Number(c);
  return `Jusqu'à ${g >= 1000 ? `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(g / 1000)} kg` : `${g} g`}`;
}

/** Un geste groupé sur le catalogue (sa cible est le geste), dit comme ses boutons. */
const GESTES_CATALOGUE: Record<string, string> = {
  publier: "En vitrine", brouillon: "En brouillon", avant: "Mis en avant", pas_avant: "Plus mis en avant",
  rayon: "Rangés dans un rayon", marque: "Marque posée",
};

/** Le canal d'un geste sur les envois (crédit, forfait du fournisseur), au journal. */
export const CANAL_JOURNAL: Record<string, string> = { email: "E-mails", sms: "SMS" };
/** Le détail d'une ligne, sans identifiant technique (le numéro d'une page retirée ne dit rien). */
export const cibleLisible = (c: string | null) => (c && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i.test(c) ? c : "");
export const estGesteEnvois = (action: string) => action.startsWith("boutique.credit_envois") || action === "plateforme.forfait_envoi";

/** Le détail d'une ligne du journal, dit comme à l'écran (jamais un code) :
 *  le même au journal de la plateforme, à celui d'une boutique et à l'export.
 *  `noms` : les formules et les métiers par leur code, quand la page les a. */
export function detailJournal(action: string, cible: string | null, noms: { formules?: Map<string, string>; metiers?: Map<string, string> } = {}): string {
  // (une apparence publiée porte « apparence » pour cible : il ne dit rien de plus que le geste)
  if (action.startsWith("note.") || action.startsWith("annonce.") || action.startsWith("catalogue.photos") || action.startsWith("apparence.")) return "";
  if (action === "boutique.formule") return cible ? noms.formules?.get(cible) ?? cible : SANS_FORMULE;
  if (action.startsWith("vigilance.")) return libelleSignal(cible);
  if (!cible) return "";
  if (action === "formule.quotas") return noms.formules?.get(cible) ?? cible;
  if (action === "boutique.metier") return noms.metiers?.get(cible) ?? cible;
  if (action === "boutique.statut") return LIBELLES_STATUT[cible] ?? cible;
  if (action === "theme.image") return REGLES[cible as Emplacement]?.titre ?? cible;
  if (action.startsWith("module.")) return LIBELLES_MODULES[cible] ?? cible;
  if (action.startsWith("mise_en_place.")) return ETAPES_MISE_EN_PLACE[cible as CleEtape]?.titre ?? cible;
  if (action.startsWith("support.")) return MODES_SUPPORT[cible as ModeSupport]?.titre ?? cible;
  if (action.startsWith("reglages.tranche_poids")) return tranchePoids(cible);
  if (estGesteEnvois(action)) return CANAL_JOURNAL[cible] ?? cible;
  if (action === "boutique.file_relancee") return cible === "courriels" ? "E-mails de commande" : cible === "skanfact" ? "Envois à SkanFact" : cible;
  if (action.startsWith("catalogue.geste_groupe")) return GESTES_CATALOGUE[cible] ?? cible;
  return cibleLisible(cible);
}

type Etat = Record<string, unknown> | null | undefined;
const liste = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const prixDit = (v: unknown, sinon: string) => (typeof v === "number" ? `${formateMontant(v)} TND HT` : sinon);
/** Au-delà, une ligne du journal devient illisible : le reste se compte. */
const CHANGEMENTS_DITS = 4;

/** Ce qui a changé, « avant → après » : un prix, une formule, un réglage — ce
 *  qu'il faut relire le jour d'un litige (alpha, 23/12 : « Formule changée ·
 *  Essentiel », mais depuis quoi ?). Rien à en dire : une liste vide, et la
 *  ligne garde son détail (detailJournal). */
export function changementsJournal(
  l: { action: string; cible: string | null; avant?: Etat; apres?: Etat },
  noms: { formules?: Map<string, string>; droits?: Map<string, string>; zones?: Map<string, string> } = {},
): string[] {
  const { avant, apres } = l;
  const droit = (code: string) => noms.droits?.get(code) ?? code;
  const dits: string[] = [];
  switch (l.action) {
    case "boutique.formule": {
      const nom = (e: Etat) => (typeof e?.formule === "string" ? noms.formules?.get(e.formule) ?? e.formule : SANS_FORMULE);
      if (avant && apres) dits.push(`${nom(avant)} → ${nom(apres)}`);
      break;
    }
    case "compte.adresse":
    case "compte.adresse_autorisee":
      if (avant?.email && apres?.email) dits.push(`${avant.email} → ${apres.email}`);
      break;
    case "boutique.statut": {
      const nom = (e: Etat) => LIBELLES_STATUT[String(e?.statut)] ?? String(e?.statut);
      if (avant?.statut && apres?.statut) dits.push(`${nom(avant)} → ${nom(apres)}`);
      break;
    }
    case "boutique.effacee": {
      const n = (cle: string, un: string) => (typeof apres?.[cle] === "number" ? `${apres[cle].toLocaleString("fr-FR")} ${un}${(apres[cle] as number) > 1 ? "s" : ""}` : null);
      dits.push(...[n("commandes", "commande"), n("clients", "client"), n("produits", "produit"), apres?.sans_export ? "sans export : le commerçant n'en voulait pas" : null].filter((x) => x !== null));
      break;
    }
    case "boutique.fichiers_effaces":
      if (typeof apres?.fichiers === "number") dits.push(`${apres.fichiers.toLocaleString("fr-FR")} fichier${apres.fichiers > 1 ? "s" : ""}`);
      break;
    case "plateforme.paiement": {
      const dit = (e: Etat) => (typeof e?.rib === "string" ? `${e.titulaire ?? ""}, ${ribLisible(e.rib)}` : "aucun");
      dits.push(`${dit(avant)} → ${dit(apres)}`);
      break;
    }
    case "plateforme.site_prix":
      dits.push(apres?.oui ? "cachés → montrés" : "montrés → cachés");
      break;
    case "plateforme.delai_effacement":
    case "plateforme.seuil_retard":
      if (avant?.jours != null && apres?.jours != null) dits.push(`${avant.jours} → ${apres.jours} jours`);
      break;
    case "prospect.etape": {
      const nom = (e: Etat) => LIBELLE_ETAPE[String(e?.etape) as EtapeProspect] ?? String(e?.etape);
      if (avant?.etape && apres?.etape) dits.push(`${l.cible ? `${l.cible} : ` : ""}${nom(avant)} → ${nom(apres)}`);
      break;
    }
    case "boutique.droits": {
      // (un droit ouvert ou fermé d'un geste : sa cible ; sinon le prix et les écarts à la formule)
      if (l.cible) dits.push(`${droit(l.cible)} : ${avant?.[l.cible] ? "ouvert" : "fermé"} → ${apres?.[l.cible] ? "ouvert" : "fermé"}`);
      else {
        if (avant?.prix !== apres?.prix) dits.push(`prix ${prixDit(avant?.prix, "de la formule")} → ${prixDit(apres?.prix, "de la formule")}`);
        // (un droit prêté porte son dernier jour au lieu de « vrai »)
        const a = (avant?.exceptions ?? {}) as Record<string, boolean | string>;
        const b = (apres?.exceptions ?? {}) as Record<string, boolean | string>;
        const dit = (v: boolean | string | undefined) =>
          (v === undefined ? "comme la formule" : typeof v === "string" ? `prêté jusqu'au ${jourLisible(v)}` : v ? "ouvert" : "fermé");
        if (apres?.fin_du_pret) dits.push(...Object.keys(a).sort().map((code) => `${droit(code)} : prêt fini le ${jourLisible(String(a[code]))}`));
        else for (const code of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
          if (a[code] !== b[code]) dits.push(`${droit(code)} : ${dit(a[code])} → ${dit(b[code])}`);
        }
      }
      break;
    }
    case "formule.modifier": {
      if (avant?.nom !== apres?.nom && avant?.nom) dits.push(`${avant.nom} → ${apres?.nom}`);
      else if (apres?.nom) dits.push(String(apres.nom));
      if (avant?.prix !== apres?.prix) dits.push(`prix ${prixDit(avant?.prix, "à fixer")} → ${prixDit(apres?.prix, "à fixer")}`);
      const [a, b] = [liste(avant?.droits), liste(apres?.droits)];
      dits.push(...b.filter((d) => !a.includes(d)).map((d) => `+ ${droit(d)}`), ...a.filter((d) => !b.includes(d)).map((d) => `− ${droit(d)}`));
      break;
    }
    case "devis.envoyer":
      // Le vrai total, transport compris (alpha, N038).
      dits.push(`${l.cible ?? ""} · ${direJournal({ action: l.action, apres: apres as EntreeJournal["apres"] }).replace(/^Envoyé : /, "")}`.replace(/^ · /, ""));
      break;
    case "catalogue.importer": {
      // Combien de prix, et combien tombés de moitié : la ligne qu'on cherche le jour où tout est à 9,600 (alpha, console N111).
      const prix = phrasePrixChanges(apres?.prix as PrixChanges | undefined);
      if (prix) dits.push(...(l.cible ? [l.cible] : []), prix);
      break;
    }
    case "catalogue.import_annule": {
      const n = typeof apres?.commandes === "number" ? apres.commandes : 0;
      if (n) dits.push(...(l.cible ? [l.cible] : []), `${n.toLocaleString("fr-FR")} commande${n > 1 ? "s passées" : " passée"} entre-temps à ces prix`);
      break;
    }
    case "facture.envoyee":
      // À qui, masqué par la base : partie chez un tiers, le commerçant le retrouve (facture simple relue, 24/12).
      if (apres?.a) dits.push(`${l.cible ? `${l.cible} · ` : ""}à ${String(apres.a)}`);
      break;
    case "reglement.noter":
    case "reglement.deja_paye":
    case "reglement.rendre":
    case "reglement.annuler": {
      const r = (l.action === "reglement.annuler" ? avant : apres) as { montant?: number; moyen?: string; reference?: string | null } | null | undefined;
      if (typeof r?.montant === "number") dits.push(`${l.cible ?? ""} · ${formateMontant(r.montant)} TND ${parMoyen(r.moyen)}${r.reference ? ` (${r.reference})` : ""}`);
      break;
    }
    // Les gestes du dernier tour : leur ligne ne disait que le geste (une cible sans sens, ou un numéro).
    case "arrivage.prix": {
      const prix = (Array.isArray(apres?.prix) ? apres.prix : []) as { avant?: number | null; apres?: number | null }[];
      dits.push(...(apres?.nom ? [String(apres.nom)] : []), ...prix.map((x) => `${prixDit(x.avant, "sans prix")} → ${prixDit(x.apres, "sans prix")}`));
      break;
    }
    case "equipe.nommer": {
      const dit = (e: Etat) => (e?.nom ? String(e.nom) : "sans nom");
      dits.push(`${l.cible ? `${l.cible} · ` : ""}${dit(avant)} → ${dit(apres)}`);
      break;
    }
    case "commande.jour_livraison": {
      const jour = (e: Etat, cle: string) => (e?.[cle] ? jourLisible(String(e[cle])) : null);
      if (jour(avant, "livree_le") && jour(apres, "livree_le")) dits.push(`${l.cible ? `${l.cible} · ` : ""}${jour(avant, "livree_le")} → ${jour(apres, "livree_le")}`);
      if (dits.length && jour(avant, "echeance_le") && jour(apres, "echeance_le")) dits.push(`échéance ${jour(avant, "echeance_le")} → ${jour(apres, "echeance_le")}`);
      break;
    }
    case "clients.siege": {
      const dit = (e: Etat) => (e?.ligne1 ? `${String(e.ligne1)}, ${String(e.ville ?? "")}` : "aucun");
      dits.push(`${dit(avant)} → ${dit(apres)}`);
      break;
    }
    case "clients.conditions": {
      const dit = (e: Etat) => (e?.moyen ? direReglement(e as Reglement) : "à la livraison");
      dits.push(`${dit(avant)} → ${dit(apres)}`);
      break;
    }
    case "soldes.lancer": case "soldes.terminer": case "soldes.dater":
      if (apres?.nom) dits.push(`« ${String(apres.nom)} »${typeof apres.pourcentage === "number" ? `, −${apres.pourcentage} %` : ""}`);
      break;
    case "support.article": case "support.photo": case "support.caracteristique": case "support.commande":
    case "support.client": case "support.versement": case "support.fournisseur":
      dits.push(...changementsAssistance(avant, apres));
      break;
    case "reglages.modifier":
    case "reglages.zone":
      if (apres) dits.push(...lignesJournal({ ...l, avant: avant ?? null, apres } as EtatReglages["journal"][number], noms.zones ?? new Map(), new Map()));
      break;
  }
  return dits.length > CHANGEMENTS_DITS + 1 ? [...dits.slice(0, CHANGEMENTS_DITS), `et ${dits.length - CHANGEMENTS_DITS} autres changements`] : dits;
}

/* Les colonnes qu'un accès de l'assistance peut changer, dites comme à l'écran. */
const CHAMPS_ASSISTANCE: Record<string, string> = {
  nom_fr: "nom", nom: "nom", description_fr: "description", marque: "marque", categorie_id: "rayon", tva: "TVA", publie: "en vitrine", mis_en_avant: "mis en avant",
  prix_millimes: "prix", prix_barre_millimes: "prix barré", stock: "stock", seuil_alerte_stock: "alerte de stock", poids_grammes: "poids", code_barres: "code-barres",
  sku: "référence", options: "version", actif: "en vente", caracteristiques: "fiche technique", statut: "statut", contact_telephone: "téléphone",
  contact_nom: "nom du client", total_millimes: "total", note_interne: "note", telephone: "téléphone", email: "e-mail", chemin: "photo", alt_fr: "légende",
};
/** « prix 180,000 → 175,000, description ». Une valeur courte se montre, avant et après ; le reste se nomme. */
function changementsAssistance(avant: Etat, apres: Etat): string[] {
  const geste = apres?.geste;
  const nombre = typeof apres?.nombre === "number" ? apres.nombre : 1;
  if (nombre > 1) return [`${nombre.toLocaleString("fr-FR")} d'un coup`];
  if (geste === "cree") return ["ajouté"];
  if (geste === "retire") return ["retiré"];
  const dit = (cle: string, v: unknown): string | null => (v === null || v === undefined ? "vide"
    : cle.endsWith("_millimes") && typeof v === "number" ? formateMontant(v)
      : typeof v === "boolean" ? (v ? "oui" : "non")
        : typeof v === "number" ? v.toLocaleString("fr-FR") : null);
  const cles = Object.keys(apres ?? {}).filter((c) => c !== "geste" && c in CHAMPS_ASSISTANCE);
  return cles.map((c) => {
    const [a, b] = [dit(c, avant?.[c]), dit(c, apres?.[c])];
    return a && b ? `${CHAMPS_ASSISTANCE[c]} ${a} → ${b}` : CHAMPS_ASSISTANCE[c];
  });
}

/** Le détail d'une ligne : ce qui a changé, sinon ce qu'elle désigne. */
export function detailComplet(
  l: { action: string; cible: string | null; avant?: Etat; apres?: Etat },
  noms: { formules?: Map<string, string>; metiers?: Map<string, string>; droits?: Map<string, string> } = {},
): string {
  return changementsJournal(l, noms).join(" · ") || detailJournal(l.action, l.cible, noms);
}

/** Où mène une ligne : un import s'ouvre sur ce qu'il a changé (alpha, console N111). */
export function lienJournal(l: { action: string; apres?: Etat; boutique?: { slug: string } | null }): string | null {
  const id = (l.action === "catalogue.importer" || l.action === "catalogue.import_annule") && l.apres?.import;
  return typeof id === "string" && l.boutique ? `/boutiques/${l.boutique.slug}/import/${id}` : null;
}

/** Un jour « 2026-10-05 » d'un formulaire, ou rien. */
export function jourValide(v: string | null | undefined): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  // (le 30 février n'existe pas : on relit le jour)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

/** Ce qu'un signal d'« À surveiller » mis à plus tard ou repris désigne
 *  (sa clé : « <boutique>:<genre>[:<détail>] », lib/console/pilotage.ts),
 *  lisible au journal. */
const SIGNAUX: Record<string, string> = {
  attente: "Commandes à confirmer", arret: "Commandes qui ne sont plus traitées", refus: "Refus à la livraison", silence: "Aucune commande récente",
  formule: "Ouverte sans formule", sav: "SAV sans réponse", devis: "Devis à chiffrer", avis: "Avis à relire",
  epuises: "Produits épuisés", google: "Pas validée chez Google", "prix-casse": "Commandes à un prix cassé", facturation: "Facture en retard", "sans-client": "Sans client SkanFact",
  preparation: "Mise en place à finir", support: "Accès support ouvert", suspendue: "Boutique suspendue",
  rappel: "Rappel d'une note", "quota-email": "Quota d'e-mails", "quota-sms": "Quota de SMS",
  "forfait-email": "Forfait d'e-mails du fournisseur", "forfait-sms": "Forfait de SMS du fournisseur",
  erreurs: "Erreurs de l'application", maintenance: "En maintenance",
  depart: "Données d'une boutique partie à effacer", fichiers: "Fichiers d'une boutique effacée",
  conditions: "Conditions de service non acceptées", envois: "E-mails refusés",
  "premiere-facture": "Première facture pas partie", colis: "Colis partis depuis longtemps",
  fermeture: "Fermeture notée pour une date", "arret-demande": "Demande d'arrêt de l'abonnement",
  // La surveillance horaire
  lente: "Vitrine lente", panne: "Vitrine qui ne s'ouvre pas",
  "courriels-coinces": "E-mails de commande qui ne partent pas", "skanfact-coince": "Factures qui n'arrivent pas dans SkanFact",
  "domaine-envoi": "Domaine d'envoi éteint", surveillance: "Surveillance horaire arrêtée",
};
/** Le même genre, quand c'est la plateforme elle-même qu'il désigne. */
const SIGNAUX_PLATEFORME: Record<string, string> = { conditions: "Conditions de service pas encore publiées", contact: "Aucun numéro pour vous joindre" };
export function libelleSignal(cle: string | null): string {
  if (!cle) return "";
  const [qui, genre = "", detail] = cle.split(":");
  if (genre === "certificat" && detail) return `Certificat de ${detail}`;
  // (une vitrine lente ou qui ne s'ouvre pas porte son adresse en détail)
  if ((genre === "lente" || genre === "panne") && detail) return `${SIGNAUX[genre]} sur ${detail}`;
  if (qui === "plateforme" && SIGNAUX_PLATEFORME[genre]) return SIGNAUX_PLATEFORME[genre];
  return SIGNAUX[genre] ?? genre;
}
