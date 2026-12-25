/* ============================================================================
   LE TUNNEL DE COMMANDE — les formes échangées avec la base, et les petits
   outils communs à la page (navigateur) et aux gestionnaires (serveur).

   La base fait foi (supabase/migrations/…_tunnel_commande.sql) :
   · `devis_commande` relit prix, stock et frais ; la page n'affiche que ça ;
   · `passer_commande` recalcule tout et refuse un total différent de celui
     que l'acheteur a lu ; chaque refus porte une RAISON (l'indice HINT de
     l'erreur SQL), que la page traduit en phrase ;
   · `commande_suivie` rend la commande à qui a son numéro et son jeton.
   ========================================================================== */
import { chiffresLatins } from "@/lib/chiffres";
import type { Reglement, ReglementConvenu } from "@/lib/reglement";
import type { CommandeEnEtat } from "@/lib/suites";
import type { LivraisonPrevue } from "@/lib/livraison";

export type LigneDevis = {
  variante_id: string;
  disponible: boolean;
  quantite: number;
  quantite_disponible: number;
  /** Il n'en reste pas autant, sans qu'on dise combien (trop de stocks demandés d'ici, …_stock_montre). */
  insuffisant?: boolean;
  /** Le minimum de commande de la déclinaison (migration 35) ; null si elle
   *  n'est pas vendable. */
  quantite_min?: number | null;
  produit_nom: string | null;
  produit_slug: string | null;
  variante_libelle: string | null;
  sku: string | null;
  image: string | null;
  prix_unitaire_millimes: number | null;
  /** Le prix public, quand le prix pro appliqué est plus bas. */
  prix_public_millimes?: number | null;
  /** Le prix par quantité appliqué (« 2 pour 99 », migration 71) : sa
   *  quantité, et ce que la ligne aurait coûté sans lui. */
  palier?: number | null;
  total_sans_palier_millimes?: number | null;
  /** Le lot qui baisse la ligne (module promotions, migration 86) : son nom,
   *  ce qu'il lui retire, ce qu'elle aurait coûté sans lui. */
  lot?: string | null;
  remise_lot_millimes?: number | null;
  total_sans_lot_millimes?: number | null;
  /** Épuisée, la déclinaison se précommande sur un arrivage annoncé
   *  (réglage catalogue.precommandes, migration 88) : la date prévue. */
  precommande?: { arrivage_id: string | null; date_prevue: string | null; /** Au devis : combien de pièces sont à recevoir. */ manque?: number } | null;
  total_ligne_millimes: number | null;
};

/** Un lot appliqué au panier : combien de fois, ce qu'il fait économiser. */
export type LotDevis = { id: string; nom: string; prix_millimes: number; fois: number; economie_millimes: number };

/** Le magasin où retirer une commande (module retrait_magasin : adresse,
 *  horaires, temps de préparation). `id`, `nom` et la suite : un lieu de stock
 *  ouvert au retrait (…_magasins_retrait) ; absents, l'adresse des réglages. */
export type Magasin = {
  adresse: string;
  ville: string;
  horaires: string | null;
  delai_heures: number;
  id?: string;
  nom?: string;
  gouvernorat?: string | null;
  telephone?: string | null;
  /** Le délai annoncé quand un article vient d'un autre lieu. */
  delai_transfert_heures?: number;
  /** Combien d'articles de la commande viennent d'un autre lieu. */
  a_faire_venir?: number;
};

/** Un magasin, devant un panier : ce qu'il a, et quand la commande y serait prête. */
export type MagasinDuPanier = Magasin & { id: string; nom: string; a_faire_venir: number; pret_heures: number };

export type ModeLivraison = "domicile" | "retrait";

export type Devis = {
  lignes: LigneDevis[];
  complet: boolean;
  sous_total_millimes: number;
  seuil_gratuite_millimes: number | null;
  gouvernorat: { code: string; nom_fr: string; nom_ar: string } | null;
  zone: { nom_fr: string | null; nom_ar: string | null; delai_jours_min: number | null; delai_jours_max: number | null } | null;
  mode: ModeLivraison;
  /** Le magasin, pour un devis en retrait. */
  retrait: Magasin | null;
  /** Les lieux ouverts au retrait, avec ce que chacun a de ce panier (…_magasins_retrait) ; absent sinon. */
  magasins?: MagasinDuPanier[];
  frais_livraison_millimes: number | null;
  /** Le poids du colis (somme des déclinaisons), et le supplément qu'il
   *  ajoute aux frais — déjà compris dans frais_livraison_millimes. */
  poids_grammes?: number;
  supplement_poids_millimes?: number;
  /** Module comptes_pro : « pro » quand le prix pro d'un pro validé
   *  s'applique, et ce qu'il économise sur le prix public. */
  tarif?: "pro" | "public" | "devis";
  economie_pro_millimes?: number | null;
  /** Les lots que le panier réunit (déjà déduits des lignes et du sous-total). */
  lots?: LotDevis[];
  economie_lots_millimes?: number | null;
  /** Une ligne au moins en précommande : la commande part quand le dernier
   *  arrivage qu'elle attend est là (sa date prévue). */
  precommande?: { date_prevue: string | null } | null;
  /** Au tunnel d'un devis : comment le client le règle, quand ce n'est pas à la livraison. */
  reglement?: Reglement | null;
  /** Au tunnel d'un devis (module devis) : son numéro, sa validité, la note. */
  devis?: { numero: string; valide_jusqu_au: string; note: string | null;
    /** Les frais fixés par le devis : null = ceux de la zone, 0 = offerte. */
    frais_livraison_millimes?: number | null };
  /** Le code promo tapé (module promotions) : appliqué, ou pourquoi pas. */
  code?: CodeDevis | null;
  /** Ce que le code retire (déjà déduit de total_millimes). */
  remise_millimes?: number;
  /** Réglage livraison.seuil_apres_remise : la remise fait repasser sous le seuil de la livraison offerte. */
  livraison_reprise?: boolean;
  total_millimes: number | null;
};

/** Pourquoi un code tapé ne s'applique pas (private.applique_code). */
export type RaisonCode =
  | "inconnu" | "coupe" | "pas_encore" | "expire" | "devis" | "epuise" | "deja" | "minimum" | "retrait" | "offerte";

export type CodeDevis = {
  code: string;
  applique: boolean;
  raison: RaisonCode | null;
  type: "pourcentage" | "montant" | "livraison" | null;
  valeur: number | null;
  minimum_millimes: number | null;
  manque_millimes: number | null;
  debut: string | null;
  fin: string | null;
  /** Un avoir rendu sur un retour : un solde, dont la commande prend ce qu'il faut. */
  avoir?: boolean;
  /** Ce qui reste de l'avoir avant cette commande. */
  solde_millimes?: number | null;
};

/** Les raisons de refus de la base, plus trois de la vitrine (reseau, inconnue, robot). */
export type Raison =
  | "boutique" | "cle" | "panier" | "contact" | "adresse" | "compte" | "stock" | "total"
  | "en_attente" | "bloque" | "paiement" | "conditions" | "retrait" | "reseau" | "inconnue"
  // Le magasin où retirer : à choisir, ou fermé au retrait entre-temps (…_magasins_retrait).
  | "magasin"
  // Le devis accepté (module devis) : introuvable, expiré, déjà accepté, module coupé.
  | "devis" | "expire" | "deja" | "module"
  // Le code promo, refusé à la commande alors que l'acheteur l'avait vu appliqué.
  | "code"
  // La facture au nom d'une société, illisible pour la base.
  | "facturation"
  // Audit du 07/12 (…_audit_abus) : trop de commandes d'un même visiteur dans l'heure, le passage
  // remis par le serveur absent ou déjà servi, une quantité au-delà des plafonds de la boutique ;
  // et, de la vitrine, l'anti-robots (Turnstile) qui n'a pas reconnu l'acheteur.
  | "essais" | "passage" | "quantite" | "robot"
  // La boutique vient d'être suspendue, fermée ou mise en pause (lib/boutique-non-servie.ts).
  | "fermee";

const RAISONS: Raison[] = [
  "boutique", "cle", "panier", "contact", "adresse", "compte", "stock", "total", "en_attente", "bloque", "paiement", "conditions", "retrait", "magasin",
  "devis", "expire", "deja", "module", "code", "facturation", "essais", "passage", "quantite",
];

export function raisonDe(indice: string | null | undefined): Raison {
  return RAISONS.includes(indice as Raison) ? (indice as Raison) : "inconnue";
}

/** `joindre` : fermée entre-temps, par où la joindre (ou SkanEcom, suspendue pour fraude). */
export type RefusCommande = { ok: false; raison: Raison; message: string; joindre?: { href: string; texte: string }[] };
export type ReponseDevis = { ok: true; devis: Devis } | RefusCommande;
export type ReponsePasser =
  | { ok: true; numero: string; /** Payer en ligne : la page de Konnect. */ payer?: string; paiement?: "indisponible" }
  | RefusCommande;

export type LigneSuivie = {
  produit_nom: string;
  variante_libelle: string | null;
  sku: string | null;
  quantite: number;
  prix_unitaire_millimes: number;
  total_ligne_millimes: number;
  /** Le lot qui a baissé la ligne (migration 86). */
  lot?: string | null;
  /** Une précommande pas encore servie (migration 88). */
  precommande?: boolean;
  image: string | null;
};

/** Ce qui part au client, et s'il y a une adresse où l'envoyer (migration …_rester_joignable). */
export type ConfirmationCommande = { courriel: "non" | "a_donner" | "connue"; message: "aucun" | "sms" | "whatsapp" };

export type CommandeSuivie = {
  numero: string;
  statut: string;
  cree_le: string;
  mode_paiement: string;
  /** Convenu avec un client professionnel : par chèque ou virement, à échéance (migration …_paiement_a_echeance). */
  reglement?: ReglementConvenu | null;
  mode_livraison: ModeLivraison;
  /** Le magasin où la retirer (commande en retrait). */
  retrait: Magasin | null;
  contact: { nom: string; telephone: string; email: string | null };
  /** Vide pour une commande à retirer en magasin. */
  livraison: {
    /** Qui reçoit, si ce n'est pas qui a commandé (…_a_qui_on_livre). */
    nom?: string | null;
    telephone?: string | null;
    ligne1: string | null;
    ligne2: string | null;
    ville: string | null;
    code_postal: string | null;
    gouvernorat: string | null;
    gouvernorat_code?: string | null;
    zone: string | null;
  };
  /** Pas encore confirmée, et la boutique laisse le client la corriger. */
  corrigeable?: boolean;
  confirmation?: ConfirmationCommande;
  note_client: string | null;
  /** Un cadeau, et le mot à joindre (…_cadeau). */
  cadeau?: boolean;
  cadeau_mot?: string | null;
  /** Il veut le payer lui-même avant l'envoi, et ne l'a pas encore fait (…_c_est_moi_qui_paie). */
  cadeau_je_paie?: boolean;
  sous_total_millimes: number;
  frais_livraison_millimes: number;
  remise_millimes: number;
  /** Le code promo appliqué (module promotions). */
  code_promo: string | null;
  total_millimes: number;
  /** La commande attend un arrivage : la date prévue du dernier (migration 88). */
  arrivage_prevu?: string | null;
  /** Des pièces sont à recevoir (`arrivage_prevu` : quand, si c'est annoncé). */
  attend_pieces?: boolean;
  /** Le délai annoncé, compté depuis la confirmation (private.livraison_prevue, …_page_de_fin_en_retard). */
  prevue?: LivraisonPrevue | null;
  /** Partie, livrée, revenue ou annulée : ce qu'en dit le suivi sans compte (…_ce_que_lit_le_client). */
  etat?: CommandeEnEtat | null;
  lignes: LigneSuivie[];
};

/** Le cookie qui garde « numéro.jeton » de la dernière commande, pour la
 *  page de fin (HttpOnly : aucun script ne le lit). */
export const COOKIE_COMMANDE = "skanecom_commande";

/** Un code promo tel que l'acheteur le tape (la base le range en capitales). */
export const SAISIE_CODE = /^[A-Za-z0-9 _-]{1,40}$/;

/** Un numéro de commande (MAY-2026-00012). */
export const NUMERO_COMMANDE = /^[A-Z0-9]{1,6}-\d{4}-\d{5,}$/;

/** Un numéro de devis (DEV-00012). */
export const NUMERO_DEVIS = /^DEV-\d{5,}$/;

/** Un numéro de demande (DEM-00012) : au moins cinq chiffres, la cent millième en a six (facture simple relue, 24/12). */
export const NUMERO_DEMANDE = /^DEM-\d{5,}$/;

/** Les 8 chiffres d'un numéro tunisien saisi, ou null. Accepte « 20 123 456 »,
 *  « +216 20 123 456 », « 0021620123456 ». La base revérifie. */
export function chiffresTelephone(saisie: string): string | null {
  // Un clavier arabe du téléphone peut écrire ٢٠ au lieu de 20.
  const brut = chiffresLatins(saisie)
    .replace(/[^\d+]/g, "").replace(/^(\+|00)?216(?=\d{8}$)/, "");
  return /^[2-579]\d{7}$/.test(brut) ? brut : null;
}

/** Un fixe (71 à 79) ne reçoit pas de SMS : le code ne lui part pas. */
export function estFixe(huit: string): boolean {
  return /^7\d{7}$/.test(huit);
}

/** « 21620123456 », « +21620123456 » ou « 20123456 » → « +216 20 123 456 ». */
export function telephoneLisible(numero: string): string {
  const huit = numero.replace(/\D/g, "").replace(/^216(?=\d{8}$)/, "");
  if (!/^\d{8}$/.test(huit)) return numero;
  return `+216 ${huit.slice(0, 2)} ${huit.slice(2, 5)} ${huit.slice(5)}`;
}

/** Le numéro sans ce qui permet d'appeler : « +216 •• ••• •78 ». */
export function telephoneDiscret(numero: string): string {
  const chiffres = numero.replace(/\D/g, "");
  return chiffres.length >= 4 ? `+216 •• ••• •${chiffres.slice(-2)}` : "••";
}

/** La page de fin de commande reste ouverte trente jours sur l'appareil (le paiement, l'état de la
 *  commande) ; ses coordonnées — nom, adresse, téléphone, facturation — un jour seulement : au-delà,
 *  quiconque reprend ce téléphone ne les relit plus. Elles restent dans le compte, derrière un code. */
export const COORDONNEES_VISIBLES_MS = 24 * 3600 * 1000;
export function coordonneesDiscretes(creeLe: string, maintenant = Date.now()): boolean {
  const le = Date.parse(creeLe);
  return Number.isFinite(le) && maintenant - le > COORDONNEES_VISIBLES_MS;
}

/** « Sfax » plutôt que « Sfax, Sfax » quand la ville porte le nom de son
 *  gouvernorat ; « La Marsa, Tunis » sinon. */
export function lieu(ville: string | null, gouvernorat: string | null): string {
  if (!ville || !gouvernorat) return (ville ?? gouvernorat ?? "").trim();
  const pareil = ville.trim().localeCompare(gouvernorat.trim(), "fr", { sensitivity: "base" }) === 0;
  return pareil ? ville.trim() : `${ville.trim()}, ${gouvernorat}`;
}

/** Le prénom, pour « Merci, Amel. » : le premier mot du nom saisi. */
export function prenomDe(nom: string): string {
  return nom.trim().split(/\s+/)[0] ?? nom;
}

/* La clé d'idempotence du panier en cours (navigateur seulement) : la même
   tant que le panier ne change pas, même après un rechargement (réponse
   perdue, puis nouvel essai), même d'un autre onglet : la page fermée, on
   recommande d'un onglet neuf, et c'était une seconde commande (alpha,
   clients N058). Un jour sur l'appareil, oubliée dès que la commande est
   passée : d'ici là, renvoyer le même panier rend la même commande. Le numéro
   et l'adresse, eux, n'y sont pas : un résumé, qui dit seulement « pareil ». */
function aleatoire(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (o) => o.toString(16).padStart(2, "0")).join("");
}

const cleStockage = (boutique: string) => `skanecom.commande.${boutique}`;

/** Deux hachages de 32 bits (FNV-1a, deux départs) : assez pour dire « le même panier, la même adresse ». */
function resume(texte: string): string {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < texte.length; i++) {
    const c = texte.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
  }
  return `${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
}

export function cleDeCommande(boutique: string, empreinte: string): string {
  const pareil = resume(empreinte);
  try {
    const garde = JSON.parse(window.localStorage.getItem(cleStockage(boutique)) ?? "null") as { empreinte?: string; cle?: string; le?: number } | null;
    const age = Date.now() - Number(garde?.le);
    if (garde?.empreinte === pareil && typeof garde.cle === "string" && age >= 0 && age < ENVOI_VAUT_MS) return garde.cle;
  } catch {}
  const nouvelle = `cmd-${aleatoire()}`;
  try {
    window.localStorage.setItem(cleStockage(boutique), JSON.stringify({ empreinte: pareil, cle: nouvelle, le: Date.now() }));
  } catch {}
  return nouvelle;
}

/* L'envoi parti, sa réponse pas encore reçue. La page fermée pendant « Envoi de la commande », la commande était
   passée et rien ne le disait : le panier restait plein, on commandait deux fois (testeurs du 4/01, N058). La clé
   de l'envoi survit donc à l'onglet, un jour, sur l'appareil : elle seule, un nombre au hasard — ni nom, ni
   adresse. Au retour, elle retrouve la commande (lib/commande-retrouvee.ts). */
export const CLE_ENVOI = /^cmd-[0-9a-f]{32}$/;
const cleEnvoi = (boutique: string) => `skanecom.envoi.${boutique}`;
const ENVOI_VAUT_MS = 24 * 60 * 60 * 1000;
export type Envoi = { cle: string; le: number; express: boolean };

export function noteEnvoi(boutique: string, cle: string, express: boolean): void {
  try {
    window.localStorage.setItem(cleEnvoi(boutique), JSON.stringify({ cle, le: Date.now(), express }));
  } catch {}
}

export function envoiSansReponse(boutique: string, maintenant = Date.now()): Envoi | null {
  try {
    const e = JSON.parse(window.localStorage.getItem(cleEnvoi(boutique)) ?? "null") as Partial<Envoi> | null;
    if (!e || typeof e.cle !== "string" || !CLE_ENVOI.test(e.cle) || typeof e.le !== "number") return null;
    return maintenant - e.le < ENVOI_VAUT_MS && maintenant >= e.le ? { cle: e.cle, le: e.le, express: e.express === true } : null;
  } catch {
    return null;
  }
}

export function oublieEnvoi(boutique: string): void {
  try {
    window.localStorage.removeItem(cleEnvoi(boutique));
  } catch {}
}

/** Un code tel que la base le lit (private.code_saisi) : en capitales, sans espace ; « avoir 9eeff9b1bf » est
 *  « AVOIR-9EEFF9B1BF » (alpha, clients N059 : une espace à la place du tiret, « Ce code n'existe pas »). */
export const normaliseCode = (code: string): string => code.toUpperCase().replace(/\s+/g, "").replace(/^AVOIR[-–—_:]*([0-9A-F]{10})$/, "AVOIR-$1");

/* Le code promo appliqué, gardé le temps de la visite (onglet) : revenir au
   panier puis au tunnel ne le fait pas retaper. Oublié à la commande. */
const cleCode = (boutique: string) => `skanecom.code.${boutique}`;

export function codeGarde(boutique: string): string | null {
  try {
    const c = window.sessionStorage.getItem(cleCode(boutique));
    return c && SAISIE_CODE.test(c) ? c : null;
  } catch {
    return null;
  }
}

export function gardeCode(boutique: string, code: string | null): void {
  try {
    if (code) window.sessionStorage.setItem(cleCode(boutique), code);
    else window.sessionStorage.removeItem(cleCode(boutique));
  } catch {}
}

/* La commande qui vient de passer, notée à la bonne réponse et partagée par
   les onglets, une demi-heure :
   · « Retour » ramène au tunnel, panier vidé : il dit que la commande est
     enregistrée, au lieu d'un « panier vide » qui fait croire qu'elle s'est
     perdue ;
   · tant que la page de fin ne s'est pas ouverte (`vue`), chaque page le dit
     (components/CommandeRetrouvee.tsx). La page fermée juste après l'envoi,
     rien ne le disait, et on commandait deux fois (alpha, clients N058).
   `aPart` : un achat express ou un devis, qui n'avaient pas pris le panier. */
const clePassee = (boutique: string) => `skanecom.commande-passee.${boutique}`;
const DEMI_HEURE = 30 * 60 * 1000;
const PASSEE_EVENEMENT = "skanecom:commande-passee";
type Passee = { numero: string; le: number; vue?: boolean; aPart?: boolean };

function commandeNotee(boutique: string): Passee | null {
  try {
    const lu = JSON.parse(window.localStorage.getItem(clePassee(boutique)) ?? "null") as Partial<Passee> | null;
    if (typeof lu?.numero !== "string" || typeof lu.le !== "number" || Date.now() - lu.le > DEMI_HEURE) return null;
    return { numero: lu.numero, le: lu.le, vue: lu.vue === true, aPart: lu.aPart === true };
  } catch {
    return null;
  }
}

export function noteCommandePassee(boutique: string, numero: string, { vue = false, aPart = false }: { vue?: boolean; aPart?: boolean } = {}): void {
  try {
    window.localStorage.setItem(clePassee(boutique), JSON.stringify({ numero, le: Date.now(), vue, aPart }));
    window.dispatchEvent(new Event(PASSEE_EVENEMENT));
  } catch {}
}

/** Déjà notée, son panier déjà vidé : la page de fin rouverte ne touche pas à celui d'après. */
export const commandeEstNotee = (boutique: string, numero: string): boolean => commandeNotee(boutique)?.numero === numero;

/** Celle qui a pris le panier : la page de commande vide le dit. */
export function commandePasseeRecente(boutique: string): string | null {
  const c = commandeNotee(boutique);
  return c && !c.aPart ? c.numero : null;
}

/** Celle dont le client n'a pas encore vu la page de fin : son numéro, à dire sur toutes les pages. */
export function commandeADire(boutique: string): string | null {
  const c = commandeNotee(boutique);
  return c && !c.vue ? c.numero : null;
}

/** Il l'a lu, et refermé (la croix) : dans aucun onglet on ne le redit. */
export function commandeDite(boutique: string): void {
  const c = commandeNotee(boutique);
  if (!c) return;
  try {
    window.localStorage.setItem(clePassee(boutique), JSON.stringify({ ...c, vue: true }));
    window.dispatchEvent(new Event(PASSEE_EVENEMENT));
  } catch {}
}

/** Une commande passe, ou la page de fin s'ouvre, ici ou dans un autre onglet. */
export function ecouteCommandePassee(rappel: () => void): () => void {
  window.addEventListener("storage", rappel);
  window.addEventListener(PASSEE_EVENEMENT, rappel);
  return () => {
    window.removeEventListener("storage", rappel);
    window.removeEventListener(PASSEE_EVENEMENT, rappel);
  };
}

/** « Se déconnecter » : rien ne reste de la commande dans cet onglet ni sur l'appareil (la saisie, le code demandé,
 *  la commande passée). Le cookie de la page de fin, HttpOnly, s'efface par le serveur (/commande/oublier). */
export function oublieAcheteur(boutique: string): void {
  try {
    for (const cle of [cleSaisie, cleDemande, cleCode]) window.sessionStorage.removeItem(cle(boutique));
    for (const cle of [cleStockage, clePassee]) window.localStorage.removeItem(cle(boutique));
  } catch {}
  oublieEnvoi(boutique);
}

/* Le code demandé, le temps de lire le SMS : au téléphone, quitter la page pour la messagerie l'effaçait — le
   numéro à retaper, un second code à demander, et le premier qui ne marche plus (testeurs du 23/12, N016).
   Dans l'onglet seulement, dix minutes ; jamais le code lui-même. */
const cleDemande = (boutique: string) => `skanecom.code-demande.${boutique}`;
export const DEMANDE_VAUT_MS = 10 * 60 * 1000;
export type DemandeCode = { canal: "sms" | "email"; valeur: string; le: number };

/** La demande gardée, et il y a combien de secondes ; null passé dix minutes. */
export function demandeGardee(boutique: string, maintenant = Date.now()): (DemandeCode & { age: number }) | null {
  try {
    const d = JSON.parse(window.sessionStorage.getItem(cleDemande(boutique)) ?? "null") as Partial<DemandeCode> | null;
    if (!d || (d.canal !== "sms" && d.canal !== "email") || typeof d.valeur !== "string" || typeof d.le !== "number") return null;
    return maintenant - d.le < DEMANDE_VAUT_MS && maintenant >= d.le ? { canal: d.canal, valeur: d.valeur.slice(0, 254), le: d.le, age: Math.floor((maintenant - d.le) / 1000) } : null;
  } catch {
    return null;
  }
}

export function gardeDemande(boutique: string, demande: DemandeCode | null): void {
  try {
    if (demande) window.sessionStorage.setItem(cleDemande(boutique), JSON.stringify(demande));
    else window.sessionStorage.removeItem(cleDemande(boutique));
  } catch {}
}

export function oublieCleDeCommande(boutique: string): void {
  try {
    window.localStorage.removeItem(cleStockage(boutique));
    window.sessionStorage.removeItem(cleSaisie(boutique));
  } catch {}
  oublieEnvoi(boutique);
}

/* La saisie du tunnel (numéro, adresse, précision), gardée le temps de
   l'onglet : au téléphone, le navigateur recharge souvent un onglet laissé
   derrière soi (lire le code dans sa messagerie, chercher son code postal),
   et tout était à retaper. Dans l'onglet seulement — jamais sur l'appareil —,
   oubliée à la fin de la commande (ci-dessus). */
const cleSaisie = (boutique: string) => `skanecom.saisie.${boutique}`;

export function saisieGardee(boutique: string): Record<string, string> {
  try {
    const lu = JSON.parse(window.sessionStorage.getItem(cleSaisie(boutique)) ?? "null") as unknown;
    if (!lu || typeof lu !== "object") return {};
    return Object.fromEntries(Object.entries(lu).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, (v as string).slice(0, 500)]));
  } catch {
    return {};
  }
}

export function gardeSaisie(boutique: string, saisie: Record<string, string>): void {
  try {
    if (Object.values(saisie).some((v) => v.trim())) window.sessionStorage.setItem(cleSaisie(boutique), JSON.stringify(saisie));
    else window.sessionStorage.removeItem(cleSaisie(boutique));
  } catch {}
}

/* La ville tapée au tunnel dit souvent son gouvernorat : « Sfax », « Djerba »,
   « La Marsa ». Quand c'est sans ambiguïté, il se présélectionne (jamais par-
   dessus un choix) — les frais paraissent aussitôt. Les villes courantes qui
   ne portent pas le nom de leur gouvernorat ; une ville partagée entre deux
   (El Menzah) n'y est pas. */
const VILLES: Record<string, string[]> = {
  tunis: ["la marsa", "marsa", "carthage", "le bardo", "bardo", "le kram", "kram", "la goulette", "goulette", "sidi bou said", "sidi bousaid"],
  ariana: ["la soukra", "soukra", "raoued", "ennasr", "cite ennasr", "kalaat el andalous", "sidi thabet"],
  "ben-arous": ["rades", "ezzahra", "megrine", "hammam lif", "hammam chott", "mornag", "fouchana", "el mourouj", "mourouj", "boumhel"],
  manouba: ["la manouba", "den den", "douar hicher", "oued ellil", "tebourba"],
  nabeul: ["hammamet", "kelibia", "korba", "menzel temime", "dar chaabane", "beni khiar", "grombalia", "soliman", "menzel bouzelfa"],
  sousse: ["hammam sousse", "akouda", "msaken", "kalaa kebira", "port el kantaoui", "sahloul"],
  monastir: ["ksar hellal", "moknine", "jemmal", "sahline", "skanes", "bembla"],
  mahdia: ["el jem", "ksour essef", "chebba"],
  sfax: ["sakiet ezzit", "sakiet eddaier", "thyna", "agareb"],
  medenine: ["djerba", "houmt souk", "houmt essouk", "midoun", "zarzis", "ben gardane", "ajim"],
  gabes: ["mareth", "el hamma"],
  bizerte: ["menzel bourguiba", "mateur", "ras jebel"],
  tozeur: ["nefta"],
  kebili: ["douz"],
  gafsa: ["metlaoui", "redeyef"],
  kef: ["le kef", "el kef", "kef"],
};

const plie = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[-'’.]/g, " ").replace(/\s+/g, " ").trim();

/** Ce qui manque pour la livraison offerte, quand on y est presque (un quart du seuil au plus) : 147 TND d'achats,
 *  offerte dès 150, et la page de commande n'en disait rien (testeurs du 23/12, N024). Trop loin : `null`, on ne
 *  pousse pas à la dépense au moment de payer. */
export function manqueGratuite(d: { frais_livraison_millimes: number | null; seuil_gratuite_millimes?: number | null; sous_total_millimes: number }): number | null {
  const seuil = d.seuil_gratuite_millimes ?? 0;
  const manque = seuil - d.sous_total_millimes;
  return d.frais_livraison_millimes && manque > 0 && manque * 4 <= seuil ? manque : null;
}

/** Un numéro comme ceux de la boutique, pour l'exemple du suivi : son préfixe réglé, sinon les trois premières lettres
 *  de son adresse, comme la base les prend (public.numerote_commande). « CMD-2026-00012 » s'affichait chez une
 *  boutique dont les numéros commencent par CHE (testeurs du 23/12, N036). */
export function exempleNumero(prefixe: unknown, slug: string, annee: number): string {
  const p = String(prefixe ?? "").trim().toUpperCase() || slug.replace(/[^a-z0-9]/g, "").slice(0, 3).toUpperCase();
  return `${p}-${annee}-00012`;
}

/** Le code du gouvernorat que dit la ville (« Djerba » → « medenine »), ou null. */
export function gouvernoratDeVille(ville: string, gouvernorats: { code: string; nom: string }[]): string | null {
  const v = plie(ville);
  if (v.length < 3) return null;
  for (const g of gouvernorats) if (plie(g.nom) === v || plie(g.code) === v) return g.code;
  for (const [code, villes] of Object.entries(VILLES)) {
    if (villes.includes(v) && gouvernorats.some((g) => g.code === code)) return code;
  }
  return null;
}

/** Ce qu'on a demandé sur une ville et son gouvernorat : la même question ne se repose pas (components/VilleAilleurs.tsx). */
export const cleVille = (ville: string, gouvernorat: string): string => `${plie(ville)}|${gouvernorat}`;

/** Une ville connue dans un autre gouvernorat que celui choisi (« Kairouan, Tunis », clients N055) : le frais
 *  et le livreur se tromperaient. Rend celui de la ville ; `null` si tout va, si la ville n'est pas connue, ou
 *  pour « Tunis » écrit dans la banlieue (Ariana, Ben Arous, Manouba) : on l'y dit comme ça. */
export function villeAilleurs<G extends { code: string; nom: string }>(ville: string, gouvernorat: string, gouvernorats: G[]): G | null {
  if (!gouvernorat) return null;
  const code = gouvernoratDeVille(ville, gouvernorats);
  if (code === "tunis" && plie(ville) === "tunis" && ["ariana", "ben-arous", "manouba"].includes(gouvernorat)) return null;
  return code && code !== gouvernorat ? gouvernorats.find((g) => g.code === code) ?? null : null;
}
