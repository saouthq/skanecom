import type { NomIcone } from "@/components/console/Icone";
import type { CodeDevis, Magasin, MagasinDuPanier, RaisonCode } from "@/lib/commande";
import type { ChoixLieu, DepartPropose, LieuDuPanier } from "@/lib/gestion/lieux";
import type { Role } from "@/lib/console/session";
import type { Reglement } from "@/lib/reglement";
import type { Du } from "@/lib/gestion/reglements";
import { enNombre } from "@/lib/gestion/mots";
import { formatePrix } from "@/lib/prix";
import { dateFr } from "@/lib/dates";

/* ============================================================================
   SAISIR UNE COMMANDE — ce que rendent public.gestion_saisie,
   gestion_saisie_client et gestion_chiffrer_saisie, les canaux d'où vient
   une commande saisie par l'équipe, et les mots des refus de
   public.gestion_saisir_commande (…_saisie_commande.sql).
   ========================================================================== */

/** Qui saisit (la base revérifie) ; la direction seule ajuste le prix. */
export const PEUT_SAISIR: Role[] = ["proprietaire", "admin", "confirmateur", "vendeur"];

export const CANAUX: { cle: string; libelle: string; par: string; icone: NomIcone }[] = [
  { cle: "telephone", libelle: "Téléphone", par: "par téléphone", icone: "telephone" },
  { cle: "whatsapp", libelle: "WhatsApp", par: "sur WhatsApp", icone: "message" },
  { cle: "instagram", libelle: "Instagram", par: "sur Instagram", icone: "message" },
  { cle: "facebook", libelle: "Facebook", par: "sur Facebook", icone: "message" },
  { cle: "tiktok", libelle: "TikTok", par: "sur TikTok", icone: "message" },
  { cle: "magasin", libelle: "Au magasin", par: "au magasin", icone: "boutique" },
  { cle: "autre", libelle: "Autre", par: "hors de la vitrine", icone: "commandes" },
];

export const canal = (cle: string | null | undefined) => CANAUX.find((c) => c.cle === cle);

export type DeclinaisonSaisie = {
  id: string;
  sku: string;
  libelle: string | null;
  stock: number;
  prix_millimes: number;
  quantite_min: number;
  image: string | null;
  /** Ce que chaque lieu en a, dans l'ordre de `tous_les_lieux` ; absent à un seul stock (…_comptoir_du_magasin). */
  par_lieu?: number[];
};
export type ProduitSaisie = { id: string; nom: string; marque: string | null; image: string | null; /** Retiré de la vitrine : l'équipe le vend encore (…_vendre_hors_vitrine). */ en_vitrine?: boolean; variantes: DeclinaisonSaisie[] };
export type Saisie = {
  direction: boolean;
  /** Ce que le champ « Avoir ou code promo » peut prendre (…_avoir_au_comptoir) : le module Promotions, un avoir encore plein. */
  codes?: { promo: boolean; avoir: boolean };
  retrait: Magasin | null;
  /** Ses lieux ouverts au retrait (…_magasins_retrait) ; null à l'adresse des réglages. */
  magasins?: Magasin[] | null;
  /** Les lieux de stock (…_lieu_des_commandes) : dans lequel on vend au comptoir ; null à un seul lieu. */
  lieux?: ChoixLieu[] | null;
  /** Tous les lieux, y compris ceux où la personne ne vend pas : elle lit ce qu'ils ont. */
  tous_les_lieux?: ChoixLieu[] | null;
  produits: ProduitSaisie[];
  /** Aujourd'hui à Tunis (AAAA-MM-JJ) : l'échéance la plus tôt. */
  jour?: string;
};

/** Un avoir ou un bon de fidélité que le client reconnu peut encore dépenser (…_avoir_au_comptoir). */
export type CodeClient =
  | { genre: "avoir"; code: string; solde_millimes: number; fin: string | null; commande: string }
  | { genre: "fidelite"; code: string; pourcentage: number; fin: string | null };

export type ClientSaisi = {
  connu: boolean;
  telephone: string;
  /** Où le joindre, quand il a donné un autre numéro depuis. */
  telephone_appel?: string | null;
  id?: string;
  nom?: string | null;
  email?: string | null;
  compte?: boolean;
  nb_commandes?: number;
  nb_refus?: number;
  niveau_risque?: "normal" | "surveille" | "bloque";
  /** La note de l'équipe (sa fiche), et pourquoi il est surveillé ou bloqué : à lire pendant l'appel. */
  note?: string | null;
  vigilance?: { motif: string | null; le: string; auteur: string | null } | null;
  pro?: string | null;
  raison_sociale?: string | null;
  /** La boutique fait des échéances (réglage paiement.echeance) ; les conditions du client ; ce qu'il doit déjà. */
  echeance?: boolean;
  reglement?: Reglement | null;
  du?: Du | null;
  /** Ses avoirs et ses bons : personne ne retient « AVOIR-4911930B6E ». */
  codes?: CodeClient[];
  adresse?: { ligne1: string; ligne2: string | null; ville: string; gouvernorat: string; code_postal: string | null } | null;
  /** Des comptes qui ont donné ce numéro sans le prouver par SMS : à reconnaître (« C'est lui »), jamais pris d'office. */
  peut_etre?: { id: string; nom: string | null; raison_sociale: string | null; email: string | null; nb_commandes: number; depuis: string; pro?: boolean }[];
  /** Ses commandes pas encore parties (à confirmer, confirmées) : on y ajoute plutôt l'article. */
  en_attente?: { numero: string; statut: string; total_millimes: number; created_at: string }[];
};

export type LigneChiffree = {
  variante_id: string;
  disponible: boolean;
  quantite: number;
  quantite_disponible: number;
  quantite_min: number | null;
  prix_unitaire_millimes: number | null;
  prix_public_millimes: number | null;
  palier: number | null;
  /** Le lot qui baisse la ligne (module promotions), et ce qu'il lui retire. */
  lot?: string | null;
  remise_lot_millimes?: number | null;
  /** Épuisée, elle se précommande sur un arrivage annoncé (migration 88). */
  precommande?: { arrivage_id: string; date_prevue: string } | null;
  total_ligne_millimes: number | null;
};
/** Le code au chiffrage, avec une raison de plus qu'à la vitrine : « une fois par client », et pas de numéro. */
export type CodeSaisi = Omit<CodeDevis, "raison"> & { raison: RaisonCode | "numero" | null };

export type Chiffrage = {
  lignes: LigneChiffree[];
  complet: boolean;
  sous_total_millimes: number;
  frais_boutique_millimes: number | null;
  frais_livraison_millimes: number | null;
  livraison_offerte: boolean | null;
  remise_millimes: number;
  /** L'avoir ou le code promo tapé : appliqué, ou pourquoi pas (sa remise est dans remise_millimes). */
  code?: CodeSaisi | null;
  total_millimes: number | null;
  /** Les lots que la commande réunit, déjà déduits des articles. */
  lots?: { id: string; nom: string; fois: number; economie_millimes: number }[];
  tarif: "public" | "pro" | "devis";
  zone: { nom_fr: string | null } | null;
  supplement_poids_millimes: number;
  /** Les lieux ouverts au retrait, avec ce que chacun a de cette commande (…_magasins_retrait). */
  magasins?: MagasinDuPanier[];
  /** Combien d'articles manquent à chaque lieu pour une vente sur place. */
  lieux?: LieuDuPanier[];
  /** Une livraison, à plusieurs lieux : celui d'où elle partirait (alpha, Mourad N094) ; null, rien à en dire. */
  depart?: DepartPropose | null;
  /** Ce que chaque lieu a des articles de la commande, relu à l'instant : { variante_id: [20, 0] }. */
  par_lieu?: Record<string, number[]>;
};

const JOUR = dateFr({ timeZone: "Africa/Tunis", day: "numeric", month: "long", year: "numeric" });
/** « 1er janvier 2027 ». */
export const jourAn = (iso: string): string => JOUR.format(new Date(iso)).replace(/^1 /, "1er ");

/** Pourquoi un avoir ou un code ne s'applique pas, dit à l'équipe (la vitrine le dit au client). */
export function refusDuCode(c: CodeSaisi): string {
  switch (c.raison) {
    case "coupe": return "Ce code est coupé (Promotions) : il ne vaut plus.";
    case "pas_encore": return `Ce code ne vaut pas encore${c.debut ? ` : à partir du ${jourAn(c.debut)}` : ""}.`;
    case "expire": return `Il a expiré${c.fin ? ` le ${jourAn(c.fin)}` : ""}.`;
    case "devis": return "Un code ne s'ajoute pas à un devis : son prix est déjà négocié.";
    case "epuise": return c.avoir ? "Cet avoir est déjà dépensé en entier." : "Ce code a déjà servi autant de fois que prévu.";
    case "deja": return "Ce client s'en est déjà servi : ce code vaut une fois par client.";
    case "numero": return "Ce code vaut une fois par client : tapez d'abord son numéro.";
    case "minimum": return `Ce code vaut dès ${formatePrix(c.minimum_millimes ?? 0)} d'articles${c.manque_millimes ? ` : il manque ${formatePrix(c.manque_millimes)}` : ""}.`;
    case "retrait": return "Ce code offre la livraison : sur place ou au retrait, il n'y en a pas.";
    case "offerte": return "Ce code offre la livraison : elle est déjà gratuite.";
    default: return "Aucun avoir ni code de ce nom. Vérifiez chaque lettre.";
  }
}

/** Ce que l'avoir ou le code retire, et ce qui reste de l'avoir ; `remise` : ce que la commande en prend. */
export function effetDuCode(c: CodeSaisi, remise: number): string {
  if (c.avoir) {
    const reste = (c.solde_millimes ?? 0) - remise;
    return `${formatePrix(remise)} pris sur son avoir. ${reste > 0 ? `Il lui restera ${formatePrix(reste)}.` : "Il est dépensé en entier."}`;
  }
  if (c.type === "livraison") return "La livraison est offerte.";
  return `${formatePrix(remise)} de moins${c.type === "pourcentage" ? ` (${c.valeur} %)` : ""}.`;
}

/** Comment la commande part, telle qu'un formulaire la dit (la saisie, l'accord d'un devis) : chez le client, au retrait, au comptoir. */
export function lisLivraison(f: { get(cle: string): unknown }): Record<string, string | null> {
  const t = (cle: string) => String(f.get(cle) ?? "").trim();
  const mode = t("mode");
  return mode === "retrait" || mode === "comptoir"
    ? { mode, ...(t("magasin") ? { magasin: t("magasin") } : {}), ...(t("lieu") ? { lieu: t("lieu") } : {}) }
    : { mode: "domicile", ligne1: t("ligne1"), ligne2: t("ligne2") || null, ville: t("ville"), gouvernorat: t("gouvernorat") || null, code_postal: t("code_postal") || null,
        ...(t("depart") ? { depart: t("depart") } : {}),
        ...(t("autre_recoit") ? { recoit_nom: t("recoit_nom") || null, recoit_telephone: t("recoit_telephone") || null } : {}) };
}

/** Une version, vue d'un magasin : ce qu'il en a, et où sont les autres (« 20 à Magasin Sfax »). */
export function vueDuMagasin(lieux: ChoixLieu[], parLieu: number[] | undefined, lieuId: string): { ici: number; ailleurs: { nom: string; n: number }[] } {
  const n = (i: number) => parLieu?.[i] ?? 0;
  return {
    ici: n(lieux.findIndex((l) => l.id === lieuId)),
    ailleurs: lieux.map((l, i) => ({ id: l.id, nom: l.nom, n: n(i) })).filter((l) => l.id !== lieuId && l.n > 0).map(({ nom, n: q }) => ({ nom, n: q })),
  };
}

/** « 14 à Magasin Sfax, 3 à Dépôt » ; vide quand il n'y en a nulle part ailleurs. */
export const ouAilleurs = (ailleurs: { nom: string; n: number }[]): string => ailleurs.map((a) => `${enNombre(a.n)} à ${a.nom}`).join(", ");

const MESSAGES: Record<string, string> = {
  role: "Seuls le propriétaire, l'administrateur et l'employé des appels saisissent une commande.",
  ajustement: "Seule la direction (propriétaire, administrateur) accorde une remise ou offre la livraison.",
  remise: "La remise est illisible, ou plus grande que le prix des articles.",
  code_remise: "Un avoir ou un code promo ne s'ajoute pas à une remise : gardez l'un des deux.",
  canal: "Dites d'où vient la commande : téléphone, WhatsApp, Instagram…",
  telephone: "Le numéro du client : 8 chiffres, un numéro tunisien.",
  nom: "Le nom du client (2 caractères au moins).",
  email: "L'adresse e-mail est illisible.",
  adresse: "L'adresse de livraison : la rue et le numéro.",
  recoit: "La personne qui reçoit le colis : son nom, et un numéro tunisien à huit chiffres.",
  ville: "La ville ou la délégation.",
  gouvernorat: "Choisissez le gouvernorat : il fait les frais de livraison.",
  code_postal: "Le code postal compte 4 chiffres.",
  retrait: "Cette boutique ne propose pas le retrait au magasin.",
  magasin: "Choisissez le magasin où le client vient retirer sa commande.",
  lieu: "Dites dans quel magasin vous vendez.",
  comptoir: "Une vente au comptoir se fait au magasin : choisissez « Au magasin ».",
  panier: "Ajoutez au moins un article.",
  stock: "Un article n'est plus disponible dans la quantité demandée : la liste est à jour.",
  precommande: "Une pièce n'est pas encore arrivée : elle se précommande, mais ne se remet pas au comptoir. Enregistrez une commande à livrer ou à retirer.",
  total: "Un prix a changé pendant la saisie : le total est à jour, vérifiez-le avec le client avant d'enregistrer.",
  note: "La note compte 500 caractères au plus.",
  cle: "La saisie a expiré : rechargez la page.",
  reglement: "Dites comment le client règle : espèces, chèque, virement ou traite.",
  paye_par: "Dites comment il paie : espèces, carte, chèque ou virement.",
  echeance: "L'échéance : une date à partir d'aujourd'hui, dans l'année.",
  reglement_role: "Seule la direction accorde un autre règlement que celui du client.",
  reglement_pro: "Le chèque, le virement et l'échéance sont pour les comptes professionnels ouverts.",
  reglement_coupe: "Le règlement à échéance est éteint (Réglages, Paiement) : la commande se paie à la livraison.",
  suspendue: "La boutique est suspendue : une nouvelle commande ne s'enregistre pas. Les commandes en cours restent à traiter.",
  fermee: "La boutique est fermée : une nouvelle commande ne s'enregistre plus.",
};

/** Suspendue ou fermée, la boutique n'enregistre plus de nouvelle commande (la base refuse aussi) :
 *  l'écran le dit à la place du formulaire. En préparation, la saisie marche : seule la vitrine attend. */
export function saisieFermee(statut: string): string | null {
  return statut === "suspendue" || statut === "fermee" ? MESSAGES[statut] : null;
}

export function messageSaisie(indice: string | undefined, message: string): string {
  return (indice && MESSAGES[indice]) || message || "La commande n'a pas pu être enregistrée.";
}
