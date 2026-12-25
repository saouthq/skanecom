import { codeDeValidation, proprieteSearchConsole } from "@/lib/seo";
import { millimes } from "@/lib/console/import";
import { formateMontant } from "@/lib/prix";
import { lisDelai } from "@/lib/delais";
import { TVA_A_DIRE } from "@/lib/tva";
import { ecrisFermetures, lisFermetures } from "@/lib/jours";
import { refusPeriode } from "@/lib/horaires";
import { compteColle, refusReseau, type Reseau } from "@/lib/reseaux";

/* ============================================================================
   LES RÉGLAGES DE LA BOUTIQUE AU BACKOFFICE — types, champs de chaque
   section, et lecture des formulaires (supabase/migrations/…_gestion_reglages.sql).
   ========================================================================== */

export type Reglage = {
  cle: string;
  valeur: unknown;
  defaut: unknown;
  personnalise: boolean;
  type: "booleen" | "entier" | "texte" | "choix" | "liste" | "objet";
  choix: string[] | null;
  groupe: string;
  module: string | null;
  module_actif: boolean;
  modifiable: boolean;
  libelle: string;
  description: string | null;
  modifie_le: string | null;
  modifie_par: string | null;
};

export type Zone = {
  id: string;
  nom: string;
  frais: number;
  delai_min: number | null;
  delai_max: number | null;
  actif: boolean;
  gouvernorats: number;
};

export type EtatReglages = {
  reglages: Reglage[];
  zones: Zone[];
  /** Le supplément selon le poids : jusqu'à N grammes (null : au-delà). */
  tranches: { id: string; jusqu_a_grammes: number | null; supplement: number }[];
  gouvernorats: { code: string; nom: string; zone_id: string | null }[];
  /** L'exemple d'« Échanges et retours » de son métier, montré dans l'aide. */
  exemple_echanges?: string | null;
  journal: { le: string; action: string; cible: string | null; avant: Record<string, unknown> | null; apres: Record<string, unknown> | null; auteur: string | null }[];
};

/** Comment un champ de formulaire devient une valeur de réglage. */
type Genre = "booleen" | "choix" | "entier" | "montant" | "texte" | "numero" | "pixel" | "validation" | "propriete" | "delai" | "reseau" | "jours";

/** Les champs de chaque section de l'écran, dans l'ordre. */
export const SECTIONS: Record<string, { cle: string; genre: Genre }[]> = {
  commandes: [
    { cle: "vitrine.site_vitrine", genre: "booleen" },
    { cle: "vitrine.prix_masques", genre: "booleen" },
    { cle: "compte.obligatoire", genre: "booleen" },
    { cle: "compte.verification", genre: "choix" },
    { cle: "compte.mot_de_passe", genre: "booleen" },
    { cle: "commande.mode_confirmation", genre: "choix" },
    { cle: "commande.achat_express", genre: "booleen" },
    { cle: "commande.facture_societe", genre: "booleen" },
    // « C'est un cadeau » à la commande, et le mot à joindre (…_cadeau).
    { cle: "commande.cadeau", genre: "booleen" },
    { cle: "commande.correction_client", genre: "booleen" },
    { cle: "commande.annulation_client", genre: "booleen" },
    // L'échange demandé depuis « Mes commandes » (…_demandes_client) : 0 = de vive voix.
    { cle: "commande.echange_client_jours", genre: "entier" },
    { cle: "commande.relance_paniers", genre: "booleen" },
    { cle: "commande.courriels_client", genre: "booleen" },
    { cle: "commande.courriel_equipe", genre: "booleen" },
    // Le rappel des commandes qui attendent (…_rappel_au_commercant).
    { cle: "commande.rappel_equipe_jours", genre: "choix" },
    { cle: "commande.messages_client", genre: "choix" },
    // Ce que ces voies disent en plus (…_messages_en_plus) : éteints d'office.
    { cle: "commande.prevenir_retard", genre: "booleen" },
    { cle: "commande.prevenir_echec", genre: "booleen" },
    { cle: "commande.messages_reponse", genre: "booleen" },
    // Une demande faite au suivi, sans se connecter : le client en est prévenu (…_la_voie_se_dit_partout).
    { cle: "commande.prevenir_demande", genre: "booleen" },
    { cle: "commande.max_en_attente", genre: "entier" },
    // Audit du 07/12 (…_audit_abus) : les garde-fous contre les commandes de robots.
    { cle: "commande.max_par_visiteur", genre: "entier" },
    // Les codes de connexion par e-mail, par connexion et par heure (…_codes_par_visiteur).
    { cle: "compte.max_codes_par_visiteur", genre: "entier" },
    { cle: "commande.max_par_article", genre: "entier" },
    { cle: "commande.max_pieces", genre: "entier" },
    // Les commandes jamais confirmées rendent leur stock (…_expiration_commandes) : 0 = jamais.
    { cle: "commande.expiration_heures", genre: "entier" },
    { cle: "fidelite.actif", genre: "booleen" },
    { cle: "fidelite.palier_millimes", genre: "montant" },
    { cle: "fidelite.remise_pourcentage", genre: "entier" },
  ],
  // Revue de Luna n° 2, G4 : sortis de « Commandes », où personne ne les cherchait.
  stock: [
    { cle: "stock.retour_au_colis_revenu", genre: "booleen" },
    { cle: "stock.lieux", genre: "booleen" },
    // Le seuil d'alerte des versions neuves (…_stock_bas_raisonnable).
    { cle: "stock.seuil_alerte", genre: "entier" },
    { cle: "achats.suivi", genre: "booleen" },
  ],
  tva: [
    { cle: "catalogue.tva_defaut", genre: "choix" },
  ],
  // La facture simple, dans toutes les formules (…_facture_simple).
  facture: [
    { cle: "facture.timbre_millimes", genre: "montant" },
    { cle: "facture.mention", genre: "texte" },
  ],
  equipe: [
    { cle: "equipe.preparation_restreinte", genre: "booleen" },
    { cle: "equipe.caisse_du_magasin", genre: "booleen" },
    { cle: "equipe.comptable_achats", genre: "booleen" },
    { cle: "backoffice.accueil", genre: "choix" },
  ],
  livraison: [
    { cle: "livraison.mode_frais", genre: "choix" },
    { cle: "livraison.frais_fixes_millimes", genre: "montant" },
    { cle: "livraison.delai_ailleurs", genre: "delai" },
    // Les jours où l'on ne livre pas (…_jours_feries) ; l'adresse imprimée sur les colis (…_expediteur_colis).
    { cle: "livraison.jours_feries", genre: "booleen" },
    { cle: "livraison.jours_fermes", genre: "jours" },
    { cle: "livraison.adresse_expediteur", genre: "texte" },
    { cle: "livraison.seuil_gratuite_millimes", genre: "montant" },
    { cle: "livraison.transporteur", genre: "texte" },
    { cle: "livraison.supplement_poids", genre: "booleen" },
    { cle: "livraison.seuil_apres_remise", genre: "booleen" },
  ],
  // « Puis-je ouvrir le colis avant de payer ? » : sa propre carte. Au bas du formulaire des tarifs, personne ne la voyait (clients N077).
  colis: [
    { cle: "livraison.ouvrir_colis", genre: "choix" },
  ],
  retrait: [
    { cle: "retrait.adresse", genre: "texte" },
    { cle: "retrait.ville", genre: "texte" },
    { cle: "retrait.horaires", genre: "texte" },
    { cle: "retrait.delai_heures", genre: "entier" },
  ],
  paiement: [
    { cle: "paiement.cod_actif", genre: "booleen" },
    { cle: "paiement.konnect_actif", genre: "booleen" },
    { cle: "paiement.echeance", genre: "booleen" },
    // Un e-mail au client avant sa date, un autre le lendemain (…_rappel_echeance) : 0 = aucun.
    { cle: "paiement.rappel_echeance_jours", genre: "entier" },
  ],
  vitrine: [
    { cle: "catalogue.afficher_prix_barres", genre: "booleen" },
    { cle: "catalogue.prevenir_retour", genre: "booleen" },
    { cle: "catalogue.precommandes", genre: "booleen" },
    { cle: "catalogue.favoris", genre: "booleen" },
    { cle: "catalogue.achetes_ensemble", genre: "booleen" },
    { cle: "catalogue.ajout_carte", genre: "booleen" },
    { cle: "catalogue.marque_carte", genre: "booleen" },
    { cle: "catalogue.filtres_rapides", genre: "booleen" },
    { cle: "catalogue.guide_pointures", genre: "booleen" },
    { cle: "catalogue.recherche_phrase", genre: "booleen" },
    { cle: "vitrine.statistiques", genre: "booleen" },
    { cle: "vitrine.installable", genre: "booleen" },
    { cle: "vitrine.partage", genre: "booleen" },
    { cle: "vitrine.lettre", genre: "booleen" },
    { cle: "vitrine.lettre_accroche", genre: "texte" },
    { cle: "catalogue.revendeur_officiel", genre: "texte" },
    { cle: "vitrine.annonce", genre: "texte" },
    { cle: "vitrine.annonce_jusquau", genre: "texte" },
  ],
  contact: [
    { cle: "contact.whatsapp", genre: "numero" },
    { cle: "contact.telephone", genre: "numero" },
    { cle: "vitrine.whatsapp_flottant", genre: "booleen" },
    { cle: "vitrine.formulaire_contact", genre: "booleen" },
    { cle: "vitrine.contact_sujets", genre: "texte" },
    { cle: "contact.horaires", genre: "texte" },
    // Les horaires d'une période : écrits une fois, ils valent partout (…_horaires_d_une_periode, lib/horaires.ts).
    { cle: "contact.periode_du", genre: "texte" },
    { cle: "contact.periode_au", genre: "texte" },
    { cle: "contact.periode_horaires", genre: "texte" },
    { cle: "contact.adresse_visite", genre: "booleen" },
    { cle: "contact.instagram", genre: "reseau" },
    { cle: "contact.facebook", genre: "reseau" },
    { cle: "contact.tiktok", genre: "reseau" },
  ],
  publicite: [
    { cle: "pub.pixel_meta", genre: "pixel" },
    { cle: "pub.pixel_tiktok", genre: "pixel" },
  ],
  referencement: [
    { cle: "seo.google_verification", genre: "validation" },
    { cle: "seo.bing_verification", genre: "validation" },
    { cle: "seo.titre", genre: "texte" },
    { cle: "seo.description", genre: "texte" },
    { cle: "seo.flux_google", genre: "booleen" },
    { cle: "seo.marque_boutique", genre: "texte" },
    { cle: "seo.pages_filtres", genre: "choix" },
    { cle: "seo.robots_ia", genre: "choix" },
    // Google Search Console, relevée par SkanEcom (…_search_console) : la propriété, si elle ne se trouve
    // pas d'elle-même ; le rapport mensuel au propriétaire (éteint par défaut).
    { cle: "seo.search_console_propriete", genre: "propriete" },
    { cle: "seo.rapport_mensuel", genre: "booleen" },
  ],
  sav: [
    { cle: "sav.garantie_mois", genre: "entier" },
  ],
  avis: [
    { cle: "avis.moderation", genre: "choix" },
    { cle: "avis.photos", genre: "booleen" },
    { cle: "avis.invitation", genre: "booleen" },
  ],
  legal: [
    { cle: "legal.raison_sociale", genre: "texte" },
    { cle: "legal.forme_juridique", genre: "texte" },
    { cle: "legal.adresse", genre: "texte" },
    { cle: "legal.identifiant_rne", genre: "texte" },
    { cle: "legal.matricule_fiscal", genre: "texte" },
    { cle: "legal.email", genre: "texte" },
    { cle: "legal.retractation_jours", genre: "entier" },
    { cle: "legal.echanges", genre: "texte" },
    { cle: "legal.retour_frais", genre: "choix" },
    { cle: "legal.inpdp_reference", genre: "texte" },
  ],
};

export const TITRES_SECTIONS: Record<string, string> = {
  commandes: "Commandes",
  livraison: "Livraison",
  retrait: "Retrait en magasin",
  sav: "Service après-vente",
  paiement: "Paiement",
  vitrine: "Fonctions de la vitrine",
  contact: "Contact et réseaux",
  publicite: "Publicité",
  referencement: "Référencement",
  legal: "Informations légales",
  facture: "Factures",
};

/** « 21 612 345 » → « 21621612345 » : chiffres seuls, indicatif tunisien
 *  ajouté à un numéro à 8 chiffres ; vide reste vide. */
export function numeroInternational(texte: string): string {
  let n = texte.replace(/\D/g, "");
  if (n.startsWith("00")) n = n.slice(2);
  if (n.length === 8) n = `216${n}`;
  return n;
}

/** Ce qui a été tapé pour un réglage ; un délai se tape en deux champs, les jours sans livraison en lignes de trois. */
function saisieDe(f: FormData, cle: string, genre: Genre): string {
  const lit = (nom: string) => String(f.get(nom) ?? "").trim();
  if (genre === "jours") {
    const colonne = (nom: string) => f.getAll(`${cle}.${nom}`).map((x) => String(x).replace(/\s+/g, " ").trim());
    const [du, au, nom] = [colonne("du"), colonne("au"), colonne("nom")];
    // Un seul des deux jours rempli vaut pour les deux.
    return [...du.map((d, i) => (d || au[i] || nom[i] ? `${d || au[i]}/${au[i] || d}${nom[i] ? ` ${nom[i]}` : ""}` : "")).filter(Boolean), ...f.getAll(`${cle}.fete`).map(String)].join("\n");
  }
  return genre === "delai" ? `${lit(`${cle}.min`)}|${lit(`${cle}.max`)}` : lit(cle);
}

/** Une saisie devient une valeur, ou la phrase qui dit ce qui ne va pas. */
function lisChamp(cle: string, genre: Genre, brut: string): { valeur: unknown } | { refus: string } {
  switch (genre) {
    case "booleen":
      return { valeur: brut === "1" };
    case "choix":
      // « À choisir » n'est pas une réponse : l'enregistrer dirait « non » à la place de la boutique.
      return brut === TVA_A_DIRE ? { refus: "Choisissez votre réponse : oui, à quel taux, ou non." } : { valeur: brut };
    case "entier": {
      const n = Number.parseInt(brut || "0", 10);
      return !Number.isFinite(n) || n < 0 ? { refus: "Nombre illisible." } : { valeur: n };
    }
    case "montant": {
      const m = millimes(brut);
      return m !== null && Number.isNaN(m) ? { refus: "Montant illisible : écrivez par exemple 7,000." } : { valeur: m ?? 0 };
    }
    case "delai": {
      // Deux champs, « de 2 à 4 jours » (saisieDe les réunit : « 2|4 ») ; un seul rempli vaut pour les deux.
      const bornes = brut.split("|");
      if (bornes.some((x) => x && !/^\d{1,2}$/.test(x))) return { refus: "Délai illisible : un nombre de jours, de 0 à 60." };
      const [min, max] = [bornes[0] || bornes[1], bornes[1] || bornes[0]];
      if (min && Number(min) > Number(max)) return { refus: "Délai : le plus tôt d'abord, puis le plus tard, par exemple de 2 à 4." };
      return { valeur: min ? `${Number(min)}-${Number(max)}` : "" };
    }
    case "jours": {
      const lignes = brut ? brut.split("\n") : [];
      const lues = lisFermetures(brut);
      if (lues.length < lignes.length) return { refus: "Jours sans livraison : un premier jour, puis un dernier (le même pour un seul jour)." };
      // Celles qui sont passées s'effacent d'elles-mêmes.
      return { valeur: ecrisFermetures(lues, new Date().toISOString().slice(0, 10)) };
    }
    case "numero": {
      const n = numeroInternational(brut);
      return n && !/^[0-9]{8,15}$/.test(n) ? { refus: "Numéro illisible : huit chiffres, ou l'indicatif du pays et le numéro." } : { valeur: n };
    }
    case "validation":
      // Collé depuis Google ou Bing : la balise entière est acceptée, on en garde le code.
      return { valeur: codeDeValidation(brut) };
    case "propriete":
      // « maymar.tn » → « sc-domain:maymar.tn » ; une adresse reçoit sa barre finale, comme chez Google.
      return { valeur: proprieteSearchConsole(brut) };
    case "pixel":
      // Copié depuis le gestionnaire d'événements : sans espaces, en majuscules (TikTok).
      return { valeur: brut.replace(/\s+/g, "").toUpperCase() };
    case "reseau": {
      // Le lien copié depuis l'application : on en garde le compte (lib/reseaux.ts).
      const reseau = cle.replace("contact.", "") as Reseau["reseau"];
      const compte = compteColle(reseau, brut);
      const refus = refusReseau(reseau, compte);
      return refus ? { refus } : { valeur: compte };
    }
    default:
      // Un texte de plusieurs lignes (les objets du formulaire) : des sauts « \n », pas « \r\n ».
      return { valeur: brut.replace(/\r\n?/g, "\n") };
  }
}

/** Tout ce qui ne se lit pas dans une section, chaque refus avec son champ : on les corrige d'un coup,
 *  sans en découvrir un nouveau à chaque envoi. */
export function refusDe(section: string, f: FormData, modulesActifs: (cle: string) => boolean): { cle: string; refus: string }[] {
  const lit = (cle: string) => String(f.get(cle) ?? "").trim();
  const periode = section === "contact" && f.has("contact.periode_horaires") ? refusPeriode(lit("contact.periode_du"), lit("contact.periode_au"), lit("contact.periode_horaires")) : null;
  return (SECTIONS[section] ?? []).flatMap(({ cle, genre }) => {
    if (periode?.cle === cle) return [periode];
    if ((!f.has(cle) && !f.has(`champ.${cle}`)) || !modulesActifs(cle)) return [];
    const lu = lisChamp(cle, genre, saisieDe(f, cle, genre));
    return "refus" in lu ? [{ cle, refus: lu.refus }] : [];
  });
}

/** Le champ dont parle un refus de la base : elle dit une phrase, l'écran doit montrer où. Le nom du réglage
 *  cité dans la phrase, sinon le texte trop long, sinon ce que la phrase reconnaît. */
export function champDuRefus(message: string, valeurs: Record<string, unknown>, reglages: Pick<Reglage, "cle" | "libelle">[]): string | null {
  const envoyes = Object.keys(valeurs);
  const cite = reglages.filter((r) => envoyes.includes(r.cle) && r.libelle && message.includes(r.libelle)).sort((a, b) => b.libelle.length - a.libelle.length)[0];
  if (cite) return cite.cle;
  const limite = Number(/\((\d+) caractères au plus\)/.exec(message)?.[1] ?? 0);
  if (limite) {
    const long = envoyes.find((c) => typeof valeurs[c] === "string" && (valeurs[c] as string).length > limite);
    if (long) return long;
  }
  const MOTS: [RegExp, string][] = [
    [/rétractation/i, "legal.retractation_jours"], [/électronique/i, "legal.email"], [/matricule/i, "legal.matricule_fiscal"], [/RNE/, "legal.identifiant_rne"],
    [/dernier jour de l'annonce/i, "vitrine.annonce_jusquau"], [/annonce/i, "vitrine.annonce"], [/horaires d'une période/i, "contact.periode_horaires"], [/horaires/i, "contact.horaires"], [/objets/i, "vitrine.contact_sujets"], [/garantie/i, "sav.garantie_mois"],
    [/échange demandé en ligne/i, "commande.echange_client_jours"], [/rappel de l'échéance/i, "paiement.rappel_echeance_jours"], [/sans livraison/i, "livraison.jours_fermes"], [/temps de préparation/i, "retrait.delai_heures"], [/pixel Meta/i, "pub.pixel_meta"], [/pixel TikTok/i, "pub.pixel_tiktok"],
    [/validation Google/i, "seo.google_verification"], [/validation Bing/i, "seo.bing_verification"], [/titre pour Google/i, "seo.titre"],
    [/description pour Google/i, "seo.description"], [/Search Console/i, "seo.search_console_propriete"], [/alerte de stock/i, "stock.seuil_alerte"],
    [/remise de fidélité/i, "fidelite.remise_pourcentage"], [/palier de fidélité/i, "fidelite.palier_millimes"], [/moyen de paiement/i, "paiement.cod_actif"],
  ];
  return MOTS.find(([mot, cle]) => mot.test(message) && envoyes.includes(cle))?.[1] ?? null;
}

/** Les valeurs d'une section, lues dans son formulaire. Une case à cocher
 *  absente vaut « non » (le formulaire porte `champ.<cle>` pour dire qu'elle
 *  y était). Rend un message si une saisie est illisible. */
export function valeursDe(section: string, f: FormData, modulesActifs: (cle: string) => boolean): Record<string, unknown> | string {
  const champs = SECTIONS[section];
  if (!champs) return "Section inconnue.";
  const valeurs: Record<string, unknown> = {};
  for (const { cle, genre } of champs) {
    if (!f.has(cle) && !f.has(`champ.${cle}`)) continue;
    if (!modulesActifs(cle)) continue;
    const lu = lisChamp(cle, genre, saisieDe(f, cle, genre));
    if ("refus" in lu) return lu.refus;
    valeurs[cle] = lu.valeur;
  }
  return valeurs;
}

/** Les gouvernorats dont on ne sait pas dire le délai : ni leur zone, ni « partout ailleurs » n'en a un. Tant qu'il
 *  en reste, la vitrine n'annonce plus de délai pour toute la Tunisie (lib/delais.ts, N034). */
export function sansDelai(e: Pick<EtatReglages, "zones" | "gouvernorats">, ailleurs: unknown): string[] {
  if (lisDelai(ailleurs)) return [];
  const connues = new Set(e.zones.filter((z) => z.actif && z.delai_min !== null && z.delai_max !== null).map((z) => z.id));
  return e.gouvernorats.filter((g) => !g.zone_id || !connues.has(g.zone_id)).map((g) => g.nom);
}

/** Le montant d'un réglage en millimes, pour un champ (« 7,000 »). */
export function montantChamp(v: unknown): string {
  const n = Number(v ?? 0);
  return n > 0 ? formateMontant(n) : "";
}

/* ---- Le journal : ce qui a changé, en mots ---- */

const LIBELLES_COURTS: Record<string, string> = {
  "vitrine.site_vitrine": "Site vitrine",
  "vitrine.prix_masques": "Prix masqués",
  "vitrine.formulaire_contact": "Formulaire de contact",
  "vitrine.contact_sujets": "Objets du formulaire",
  "compte.obligatoire": "Compte client",
  "compte.verification": "Code de connexion",
  "compte.mot_de_passe": "Mot de passe client",
  "stock.retour_au_colis_revenu": "Stock rendu au retour du colis",
  "stock.lieux": "Plusieurs lieux de stock",
  "stock.seuil_alerte": "Alerte de stock bas",
  "achats.suivi": "Prix d'achat, marges et fournisseurs",
  "catalogue.tva_defaut": "TVA de la boutique",
  "equipe.preparation_restreinte": "La préparation limitée à son travail",
  "equipe.caisse_du_magasin": "Le magasin voit toute sa caisse du soir",
  "equipe.comptable_achats": "La comptabilité voit les prix d'achat et les marges",
  "commande.messages_client": "Messages au client",
  "commande.prevenir_retard": "Prévenir d'un retard",
  "commande.prevenir_echec": "Prévenir quand ça n'a pas marché",
  "commande.messages_reponse": "Vos réponses sur son téléphone",
  "commande.prevenir_demande": "Prévenir d'une demande faite sans se connecter",
  "fidelite.actif": "Fidélité",
  "fidelite.palier_millimes": "Palier de fidélité",
  "fidelite.remise_pourcentage": "Remise de fidélité",
  "backoffice.accueil": "Page d'arrivée du backoffice",
  "commande.mode_confirmation": "Confirmation",
  "commande.max_en_attente": "Commandes en attente par numéro",
  "commande.max_par_visiteur": "Commandes par heure depuis une même connexion",
  "compte.max_codes_par_visiteur": "Codes par e-mail par heure depuis une même connexion",
  "commande.max_par_article": "Pièces par article dans une commande",
  "commande.max_pieces": "Pièces par commande",
  "commande.expiration_heures": "Annulation des commandes non confirmées",
  "commande.achat_express": "Achat express",
  "commande.facture_societe": "Facture au nom d'une société",
  "commande.cadeau": "Commander pour offrir",
  "commande.correction_client": "Correction par le client",
  "commande.annulation_client": "Annulation par le client",
  "commande.echange_client_jours": "Échange demandé en ligne",
  "commande.relance_paniers": "Relance des paniers",
  "commande.courriels_client": "E-mails au client",
  "commande.courriel_equipe": "E-mail à l'équipe",
  "commande.rappel_equipe_jours": "Rappel des commandes qui attendent",
  "livraison.mode_frais": "Frais de livraison",
  "livraison.frais_fixes_millimes": "Tarif de livraison",
  "livraison.seuil_gratuite_millimes": "Livraison offerte dès",
  "livraison.transporteur": "Transporteur",
  "livraison.ouvrir_colis": "Ouvrir le colis avant de payer",
  "livraison.supplement_poids": "Supplément au poids",
  "livraison.seuil_apres_remise": "Seuil de la livraison offerte après le code promo",
  "paiement.cod_actif": "Paiement à la livraison",
  "paiement.konnect_actif": "Paiement en ligne",
  "paiement.echeance": "Règlement à échéance des professionnels",
  "paiement.rappel_echeance_jours": "Rappel de l'échéance par e-mail (jours avant)",
  "catalogue.afficher_prix_barres": "Prix barrés",
  "catalogue.prevenir_retour": "Prévenir du retour",
  "catalogue.precommandes": "Précommandes sur arrivage",
  "catalogue.favoris": "Favoris",
  "catalogue.achetes_ensemble": "Souvent achetés ensemble",
  "catalogue.ajout_carte": "Ajout depuis la carte",
  "catalogue.marque_carte": "Marque sur les cartes",
  "catalogue.filtres_rapides": "Filtre rapide au-dessus des listes",
  "catalogue.guide_pointures": "Guide des pointures",
  "catalogue.recherche_phrase": "Recherche en phrase",
  "vitrine.statistiques": "Mesure d'audience",
  "vitrine.installable": "Installable sur le téléphone",
  "vitrine.partage": "Partager une fiche",
  "vitrine.lettre": "Lettre d'information",
  "vitrine.lettre_accroche": "Accroche de la lettre",
  "catalogue.revendeur_officiel": "Revendeur officiel",
  "sav.garantie_mois": "Garantie annoncée",
  "avis.moderation": "Publication des avis",
  "avis.photos": "Photos dans les avis",
  "contact.whatsapp": "WhatsApp",
  "contact.telephone": "Téléphone",
  "contact.horaires": "Horaires",
  "contact.periode_du": "Horaires d'une période : premier jour",
  "contact.periode_au": "Horaires d'une période : dernier jour",
  "contact.periode_horaires": "Horaires d'une période",
  "contact.instagram": "Instagram",
  "contact.facebook": "Facebook",
  "contact.tiktok": "TikTok",
  "vitrine.whatsapp_flottant": "Bouton WhatsApp",
  "vitrine.signature_pied": "Nom en grand au pied de page",
  "vitrine.conseils_menu": "Conseils au menu",
  "vitrine.annonce": "Annonce",
  "vitrine.annonce_jusquau": "Annonce jusqu'au",
  "seo.google_verification": "Validation Google",
  "seo.bing_verification": "Validation Bing",
  "seo.titre": "Titre dans Google",
  "seo.description": "Description dans Google",
  "seo.pages_filtres": "Pages par marque et par critère",
  "avis.invitation": "Invitation à donner son avis",
  "seo.flux_google": "Flux produits pour Google",
  "seo.marque_boutique": "Marque de la boutique",
  "seo.robots_ia": "Robots des assistants",
  "seo.search_console_propriete": "Propriété Search Console",
  "seo.rapport_mensuel": "Rapport mensuel de Google",
  "pub.pixel_meta": "Pixel Meta",
  "pub.pixel_tiktok": "Pixel TikTok",
  "facture.timbre_millimes": "Timbre fiscal des factures",
  "facture.mention": "Phrase au bas des factures",
  "legal.raison_sociale": "Raison sociale",
  "legal.forme_juridique": "Forme juridique",
  "legal.adresse": "Adresse du siège",
  "legal.identifiant_rne": "Identifiant RNE",
  "legal.matricule_fiscal": "Matricule fiscal",
  "legal.email": "Courriel",
  "legal.retractation_jours": "Rétractation",
  "legal.echanges": "Échanges et retours",
  "legal.retour_frais": "Frais de retour",
  "livraison.delai_ailleurs": "Délai partout ailleurs",
  "livraison.jours_feries": "Pas de livraison les jours fériés",
  "livraison.jours_fermes": "Vos jours sans livraison",
  "livraison.adresse_expediteur": "Adresse sur les bordereaux",
  "contact.adresse_visite": "Venir à l'adresse",
  "legal.inpdp_reference": "Déclaration INPDP",
  "retrait.adresse": "Adresse du magasin",
  "retrait.ville": "Ville du magasin",
  "retrait.horaires": "Horaires du magasin",
  "retrait.delai_heures": "Délai de préparation du retrait",
};

function lisible(cle: string, v: unknown): string {
  if (cle === "compte.obligatoire") return v ? "obligatoire" : "invité possible";
  if (cle === "compte.verification") return v === "sms" ? "par SMS" : v === "email" ? "par e-mail" : "SMS ou e-mail, au choix";
  if (cle === "backoffice.accueil") return v === "aujourdhui" ? "Aujourd'hui" : "les commandes";
  if (cle === "commande.mode_confirmation") return v === "automatique" ? "automatique" : "par téléphone";
  if (cle === "livraison.ouvrir_colis") return v === "oui" ? "oui, devant le livreur" : v === "non" ? "non, une fois payé" : v ? "ne pas en parler" : "pas encore dit";
  if (cle === "livraison.mode_frais") return v === "zone" ? "par zone" : "même tarif partout";
  if (cle === "livraison.seuil_gratuite_millimes") return Number(v) > 0 ? `${formateMontant(Number(v))} TND` : "jamais";
  if (cle === "livraison.delai_ailleurs") return v ? `${String(v).replace("-", " à ")} jours ouvrés` : "non annoncé";
  if (cle === "legal.echanges" && (v === null || v === undefined)) return "le texte de l'apparence";
  if (cle === "facture.timbre_millimes") return Number(v) > 0 ? `${formateMontant(Number(v))} TND` : "aucun";
  if (cle.endsWith("_millimes")) return `${formateMontant(Number(v ?? 0))} TND`;
  if (cle === "commande.max_en_attente" || cle === "commande.max_par_visiteur" || cle === "compte.max_codes_par_visiteur") return Number(v) > 0 ? String(v) : "sans limite";
  if (cle === "commande.max_par_article") return Number(v) > 0 ? String(v) : "999 (la limite technique)";
  if (cle === "commande.max_pieces") return Number(v) > 0 ? String(v) : "sans plafond";
  if (cle === "commande.expiration_heures") return Number(v) > 0 ? `après ${v} heure${Number(v) > 1 ? "s" : ""}` : "jamais";
  if (cle === "commande.echange_client_jours") return Number(v) > 0 ? `${v} jour${Number(v) > 1 ? "s" : ""} après la livraison` : "non";
  if (cle === "commande.rappel_equipe_jours") return Number(v) > 0 ? `après ${v} jour${Number(v) > 1 ? "s ouvrés" : " ouvré"}` : "jamais";
  if (cle === "livraison.jours_fermes") return lisFermetures(v).map((f) => f.nom ?? f.du).join(", ") || "aucun";
  if (cle === "stock.seuil_alerte") return Number(v) > 0 ? `à ${v} pièce${Number(v) > 1 ? "s" : ""}` : "seulement quand il n'y en a plus";
  if (cle === "legal.retractation_jours") return `${v} jours ouvrables`;
  if (cle === "sav.garantie_mois") return Number(v) > 0 ? `${v} mois` : "aucune durée";
  if (cle === "retrait.delai_heures" && Number(v) > 0) return `${v} heure${Number(v) > 1 ? "s" : ""}`;
  if (cle === "legal.retour_frais") return v === "boutique" ? "offerts par la boutique" : "à la charge du client";
  if (cle === "catalogue.tva_defaut") return v === null || v === undefined ? "pas encore dit" : v === "" ? "pas de TVA" : `${v} %`;
  if (typeof v === "boolean") return v ? "oui" : "non";
  return v === "" || v === null || v === undefined ? "vide" : String(v);
}

/** « jusqu'à 5 kg », « au-delà » : une tranche de poids, en mots. */
export function libelleTranche(jusquA: number | null | undefined): string {
  return jusquA === null || jusquA === undefined ? "au-delà" : `jusqu'à ${kilos(jusquA)}`;
}

/** 5000 → « 5 kg » ; 2500 → « 2,5 kg ». */
export function kilos(grammes: number): string {
  return `${kilosChamp(grammes)} kg`;
}

/** 2500 → « 2,5 », pour un champ en kilos. */
export function kilosChamp(grammes: number | null | undefined): string {
  return grammes === null || grammes === undefined ? "" : new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3, useGrouping: false }).format(grammes / 1000);
}

/** Un poids saisi en kilos : « 2,5 » → 2500 g ; vide → null ; illisible → NaN. */
export function grammesSaisis(texte: string): number | null {
  const t = texte.replace(/\s|kg/gi, "").replace(",", ".");
  if (!t) return null;
  if (!/^\d+(\.\d{1,3})?$/.test(t)) return Number.NaN;
  return Math.round(Number(t) * 1000);
}

/** Une ligne du journal en phrases courtes : « Compte client : obligatoire → invité possible ». */
export function lignesJournal(e: EtatReglages["journal"][number], zones: Map<string, string>, gouvernorats: Map<string, string>): string[] {
  switch (e.action) {
    case "reglages.modifier":
      return Object.keys(e.apres ?? {}).map(
        (cle) => `${LIBELLES_COURTS[cle] ?? cle} : ${lisible(cle, e.avant?.[cle])} → ${lisible(cle, e.apres?.[cle])}`,
      );
    case "reglages.zone":
      return [e.avant ? `Zone « ${e.cible} » modifiée` : `Zone « ${e.cible} » créée, ${formateMontant(Number(e.apres?.frais ?? 0))} TND`];
    case "reglages.zone_supprimee":
      return [`Zone « ${e.cible} » supprimée`];
    case "reglages.tranche_poids":
      return [`${e.avant ? "Tranche modifiée" : "Tranche ajoutée"} : ${libelleTranche(e.apres?.jusqu_a_grammes as number | null)}, + ${formateMontant(Number(e.apres?.supplement ?? 0))} TND`];
    case "reglages.tranche_poids_supprimee":
      return [`Tranche supprimée : ${libelleTranche(e.avant?.jusqu_a_grammes as number | null)}`];
    case "reglages.gouvernorats":
      return Object.keys(e.apres ?? {}).map((code) => {
        const z = e.apres?.[code] as string | null;
        return `${gouvernorats.get(code) ?? code} → ${z ? (zones.get(z) ?? "une zone supprimée") : "tarif fixe"}`;
      });
    default:
      return [e.action];
  }
}

/** Le message à l'équipe pour un refus de la base. */
export function messageReglages(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Seuls le propriétaire et l'administrateur changent les réglages.";
    case "module":
      return "Ce réglage dépend d'un module que la boutique n'a pas encore : demandez-le à SkanEcom.";
    case "trop":
      return "Douze tranches au plus : regroupez-en.";
    case "seo":
      return message;
    default:
      return message;
  }
}
