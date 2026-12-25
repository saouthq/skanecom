import type { NomIcone } from "@/components/console/Icone";
import type { Role } from "@/lib/console/session";
import { COMPTES, REGLER } from "./roles";

/** Une ligne de la palette (⌘K) : une page où aller, ou ce que la recherche
 *  a trouvé (gestion/[slug]/palette/route.ts). */
export type ElementPalette = { groupe: string; icone: NomIcone; href: string; titre: string; detail?: string };

/* ============================================================================
   LES FONCTIONS, PAR LEURS MOTS DE TOUS LES JOURS — « promotion », « soldes »,
   « facture », « carte bancaire » : la palette ne cherchait que dans le titre
   des écrans du menu, et une fonction hors de la formule n'y est pas. Nadia
   cherchait « promotion » et lisait « Rien pour promotion » (alpha, 28/12).
   Ici, chacune dit où elle se trouve, ou avec quelle formule elle vient.
   ========================================================================== */

type Fonction = {
  titre: string; icone: NomIcone;
  /** Ce qu'on taperait pour la trouver, sans accent, en minuscules. */
  mots: string;
  /** Où elle est, à partir de /gestion/<boutique>. */
  ou: string;
  /** Le droit de la formule qui l'ouvre (plateforme.droits) ; aucun : toujours là. */
  droit?: string;
  /** Les rôles à qui son écran s'ouvre, quand la page renvoie les autres à l'accueil ; aucun : à toute l'équipe. */
  roles?: Role[];
};

const FONCTIONS: Fonction[] = [
  { titre: "Codes promo", icone: "etiquette", ou: "/promotions", droit: "module.promotions", mots: "promotion promo code coupon bon reduction remise rabais" },
  { titre: "Rendre en avoir (sur la commande qui revient)", icone: "billet", ou: "?etape=toutes", mots: "avoir avoirs remboursement rembourser rendre retour bon" },
  { titre: "Prix barrés d'un rayon", icone: "etiquette", ou: "/promotions/prix-barres", droit: "module.promotions", mots: "promotion promo solde soldes remise reduction rabais prix barre barres" },
  { titre: "Packs", icone: "etiquette", ou: "/promotions/packs", droit: "module.promotions", mots: "pack lot ensemble coffret offre promotion" },
  { titre: "Précommandes sur arrivage", icone: "calendrier", ou: "/reglages/vitrine", droit: "catalogue.precommandes", mots: "precommande reserver arrivage" },
  { titre: "Prévenir du retour en stock", icone: "alerte", ou: "/reglages/vitrine", droit: "catalogue.prevenir_retour", mots: "alerte rupture retour stock epuise prevenir" },
  { titre: "Relance des paniers abandonnés", icone: "panier", ou: "/reglages/commandes", droit: "commande.relance_paniers", mots: "relance panier abandonne oublie" },
  { titre: "Lettre d'information", icone: "courriel", ou: "/reglages/vitrine", droit: "vitrine.lettre", mots: "lettre newsletter e-mail email mailing inscrits campagne" },
  { titre: "Visites de la vitrine", icone: "oeil", ou: "/visites", droit: "vitrine.statistiques", mots: "visite visites statistiques audience trafic" },
  { titre: "Pixel Meta (Facebook, Instagram)", icone: "graphique", ou: "/reglages/publicite", droit: "pub.pixel_meta", mots: "pixel publicite pub facebook instagram meta campagne" },
  { titre: "Pixel TikTok", icone: "graphique", ou: "/reglages/publicite", droit: "pub.pixel_tiktok", mots: "pixel publicite pub tiktok campagne" },
  { titre: "Paiement en ligne (Konnect)", icone: "billet", ou: "/reglages/paiement", droit: "module.paiement_en_ligne", mots: "paiement en ligne carte bancaire konnect e-dinar edinar" },
  { titre: "Retrait en magasin", icone: "boutique", ou: "/reglages/livraison#t-retrait", droit: "module.retrait_magasin", mots: "retrait magasin venir chercher sur place" },
  { titre: "Service après-vente", icone: "outil", ou: "/sav", droit: "module.sav", mots: "sav garantie reparation panne service apres vente" },
  { titre: "Avis des clients", icone: "etoile", ou: "/avis", droit: "module.avis", mots: "avis note etoile commentaire temoignage" },
  { titre: "Devis", icone: "fichier", ou: "/devis", droit: "module.devis", mots: "devis chantier proposition" },
  { titre: "Comptes professionnels et prix pro", icone: "etoile", ou: "/clients/pros", droit: "module.comptes_pro", mots: "pro professionnel grossiste gros revendeur prix pro entreprise" },
  { titre: "Prix pro d'un coup (−8 %)", icone: "etiquette", ou: "/produits/saisie?manque=pro", droit: "module.comptes_pro", mots: "prix pro remise professionnel serie grossiste" },
  { titre: "Factures automatiques (SkanFact)", icone: "billet", ou: "/skanfact", droit: "module.skanfact", roles: COMPTES, mots: "facture facturation skanfact comptable" },
  { titre: "Studio photo", icone: "magie", ou: "/produits", droit: "module.studio_photo", mots: "photo studio fond detourer image" },
  { titre: "Rédaction des fiches", icone: "crayon", ou: "/produits", droit: "module.redaction", mots: "redaction description texte ia intelligence artificielle ecrire" },
  { titre: "WhatsApp sur la vitrine", icone: "message", ou: "/reglages/contact", droit: "vitrine.whatsapp_flottant", mots: "whatsapp message bouton" },
  // Toujours là : ce qu'on cherche sans savoir dans quel écran c'est rangé.
  { titre: "Tarifs et zones de livraison", icone: "camion", ou: "/reglages/livraison", mots: "livraison frais tarif zone gouvernorat livreur transporteur delai" },
  { titre: "Informations légales", icone: "fichier", ou: "/reglages/legal", mots: "legal rne matricule fiscal registre mentions conditions echange retour" },
  { titre: "Contact et réseaux", icone: "message", ou: "/reglages/contact", mots: "contact telephone horaire instagram facebook tiktok reseau reseaux" },
  { titre: "Importer un fichier (Excel)", icone: "importer", ou: "/produits/importer", mots: "import importer excel csv fichier caisse cahier" },
  { titre: "Vos factures et avoirs", icone: "fichier", ou: "/encaissements/factures", roles: COMPTES, mots: "facture facturation avoir registre numero comptable" },
  { titre: "Timbre et mention des factures", icone: "fichier", ou: "/reglages/legal#t-facture", mots: "facture timbre fiscal mention rib" },
  { titre: "Stock à une date", icone: "calendrier", ou: "/encaissements/stock", roles: REGLER, mots: "inventaire fin annee 31 decembre comptable valeur stock etat bilan" },
  { titre: "Marges et TVA", icone: "graphique", ou: "/marges", mots: "marge benefice prix achat tva gain" },
  { titre: "La caisse du mois, jour par jour", icone: "boutique", ou: "/encaissements/caisse", roles: COMPTES, mots: "caisse mois jour especes carte cheque magasin comptoir tiroir soir tableur" },
  { titre: "Le mois en argent (ce qu'il reste)", icone: "billet", ou: "/encaissements/mois", roles: COMPTES, mots: "mois argent gagne gain benefice bilan reste chiffre affaires profit resultat" },
  { titre: "Vos données à télécharger", icone: "fichier", ou: "/reglages/donnees", mots: "export exporter telecharger donnees sauvegarde" },
  { titre: "Journal des changements", icone: "journal", ou: "/reglages/journal", mots: "journal historique changement qui a change" },
  { titre: "Inviter quelqu'un dans l'équipe", icone: "equipe", ou: "/equipe", mots: "equipe inviter employe role acces collegue mot de passe" },
];

const plat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, " ").replace(/\s+/g, " ").trim();

/** Les fonctions qu'on cherche. `fermes` : celles que la formule n'ouvre pas, avec celle qui les ouvre (gestion_formule) ;
 *  `role` : celui qui cherche, pour ne pas lui proposer un écran qui le renverrait à l'accueil (facture simple relue, 24/12). */
export function fonctionsTrouvees(q: string, base: string, fermes: Record<string, { nom: string } | null>, role?: Role): ElementPalette[] {
  // « promotions » trouve « promotion » ; chaque mot tapé doit commencer un des siens.
  const cherches = plat(q).split(" ").map((m) => (m.length > 3 ? m.replace(/[sx]$/, "") : m)).filter((m) => m.length > 1);
  if (!cherches.length) return [];
  return FONCTIONS.filter((f) => {
    if (role && f.roles && !f.roles.includes(role)) return false;
    const siens = `${plat(f.titre)} ${f.mots}`.split(" ");
    return cherches.every((m) => siens.some((x) => x.startsWith(m)));
  }).slice(0, 5).map((f) => {
    const fermee = f.droit !== undefined && f.droit in fermes;
    const formule = fermee ? fermes[f.droit!] : null;
    return {
      groupe: "Fonctions", icone: fermee ? "cle" as const : f.icone, titre: f.titre,
      href: `${base}${fermee ? `/abonnement#droit-${f.droit}` : f.ou}`,
      ...(fermee ? { detail: formule ? `Vient avec la formule ${formule.nom}` : "SkanEcom l'ouvre sur demande" } : {}),
    };
  });
}

export type RayonTrouve = { id: string; nom: string; parent_id: string | null; actif: boolean; produits: number };

/** Les rayons dont le nom dit chaque mot tapé, avec leur rayon parent (« Femme › Robes »). */
export function rayonsTrouves(q: string, base: string, rayons: RayonTrouve[]): ElementPalette[] {
  const mots = plat(q).split(" ").map((m) => (m.length > 3 ? m.replace(/[sx]$/, "") : m)).filter((m) => m.length > 1);
  if (!mots.length) return [];
  const parId = new Map(rayons.map((r) => [r.id, r]));
  return rayons.filter((r) => mots.every((m) => plat(r.nom).split(/[^a-z0-9]+/).some((x) => x.startsWith(m)))).slice(0, 4).map((r) => {
    const parent = r.parent_id ? parId.get(r.parent_id) : undefined;
    return {
      groupe: "Rayons", icone: "boutique" as const, href: `${base}#rayon-${r.id}`,
      titre: parent ? `${parent.nom} › ${r.nom}` : r.nom,
      detail: `${r.produits} produit${r.produits > 1 ? "s" : ""}${r.actif ? "" : " · masqué"}`,
    };
  });
}
