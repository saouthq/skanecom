import type { Role } from "@/lib/console/session";
import { margeArticle } from "@/lib/gestion/achats";
import { formateMontant } from "@/lib/prix";
import { jourLisible, jourTunis } from "@/lib/jours";
import { enNombre } from "@/lib/gestion/mots";

export { jourLisible };

/* ============================================================================
   LES PROMOTIONS AU BACKOFFICE (module promotions) — les codes promo et les
   prix barrés d'un rayon : types, libellés et phrases des écrans
   (supabase/migrations/…_promotions.sql, …_soldes.sql).
   ========================================================================== */

export type TypeCode = "pourcentage" | "montant" | "livraison";
export type EtatCode = "actif" | "programme" | "termine" | "epuise" | "coupe";

export type CodePromo = {
  id: string;
  code: string;
  type: TypeCode;
  valeur: number | null;
  minimum_millimes: number;
  debut: string | null;
  fin: string | null;
  /** Les jours de l'écran (heure de Tunis) : le premier, le dernier inclus. */
  debut_jour: string | null;
  fin_jour: string | null;
  limite_utilisations: number | null;
  une_fois_par_client: boolean;
  actif: boolean;
  etat: EtatCode;
  note: string | null;
  /** Toutes les commandes qui l'ont pris, colis refusés compris : c'est ce que compte sa limite. */
  utilisations: number;
  /** Celles que le client garde : ni annulées, ni refusées, ni tout rendu (…_commandees_et_livrees). */
  commandees: number;
  livrees: number;
  remises_millimes: number;
  ventes_millimes: number;
  /** Dans ces ventes, ce qui est livré. */
  encaisse_millimes: number;
  derniere_utilisation: string | null;
  a_servi: boolean;
  cree_le: string;
  cree_par: string | null;
};

export type ListeCodes = {
  actif: boolean;
  compteurs: { vivants: number; termines: number; utilisations: number; commandees: number; livrees: number; remises_millimes: number; ventes_millimes: number; encaisse_millimes: number };
  codes: CodePromo[];
  /** Les avoirs rendus sur des retours (…_modules_prets) : à part, avec leur solde. */
  avoirs?: AvoirClient[];
};

export type AvoirClient = {
  id: string; code: string; valeur: number; solde_millimes: number; fin: string | null; actif: boolean; note: string | null; cree_le: string;
};

/** Qui crée, règle, coupe et retire un code : c'est un prix. */
export const PEUT_PROMOUVOIR: Role[] = ["proprietaire", "admin"];

export const TYPES_CODE: { cle: TypeCode; libelle: string; aide: string }[] = [
  { cle: "pourcentage", libelle: "Un pourcentage", aide: "Sur les articles : −10 % sur 200 TND, 20 TND de moins." },
  { cle: "montant", libelle: "Un montant", aide: "En dinars, jamais plus que les articles." },
  { cle: "livraison", libelle: "La livraison offerte", aide: "Les frais de livraison s'effacent (à domicile)." },
];

export const ETATS_CODE: Record<EtatCode, { libelle: string; classe: string }> = {
  actif: { libelle: "Actif", classe: "ui-etat ui-etat-point ui-etat-vert" },
  programme: { libelle: "Programmé", classe: "ui-etat ui-etat-point ui-etat-bleu" },
  epuise: { libelle: "Épuisé", classe: "ui-etat ui-etat-point ui-etat-ambre" },
  termine: { libelle: "Terminé", classe: "ui-etat" },
  coupe: { libelle: "Coupé", classe: "ui-etat" },
};

/** Ce que le code offre, en grand : « −10 % », « −20 TND », « Livraison offerte ». */
export function offreDe(c: Pick<CodePromo, "type" | "valeur">): string {
  if (c.type === "pourcentage") return `−${c.valeur} %`;
  if (c.type === "montant") return `−${formateMontant(c.valeur ?? 0)} TND`;
  return "Livraison offerte";
}

/** Ses conditions, dans l'ordre où l'acheteur les rencontre. */
export function conditionsDe(c: CodePromo, maintenant: Date): string[] {
  const out: string[] = [];
  if (c.minimum_millimes > 0) out.push(`dès ${formateMontant(c.minimum_millimes)} TND d'achat`);
  if (c.une_fois_par_client) out.push("une fois par client");
  if (c.debut_jour && c.fin_jour) out.push(`du ${jourLisible(c.debut_jour, maintenant)} au ${jourLisible(c.fin_jour, maintenant)}`);
  else if (c.fin_jour) out.push(`jusqu'au ${jourLisible(c.fin_jour, maintenant)}`);
  else if (c.debut_jour) out.push(`à partir du ${jourLisible(c.debut_jour, maintenant)}`);
  if (c.limite_utilisations) out.push(`${c.limite_utilisations.toLocaleString("fr-FR")} utilisation${c.limite_utilisations > 1 ? "s" : ""} au plus`);
  if (out.length === 0) out.push("sans condition");
  return out;
}

/** Le message à partager (WhatsApp, story) : le code, ce qu'il offre, où. */
export function messagePartage(c: CodePromo, boutique: string, adresse: string | null, maintenant: Date): string {
  const offre = c.type === "livraison" ? "la livraison offerte" : `${offreDe(c).replace("−", "-")} sur votre commande`;
  const conditions = [
    c.minimum_millimes > 0 ? `dès ${formateMontant(c.minimum_millimes)} TND d'achat` : null,
    c.fin_jour ? `jusqu'au ${jourLisible(c.fin_jour, maintenant)}` : null,
  ].filter(Boolean);
  return `${boutique} : ${offre} avec le code ${c.code}${conditions.length ? ` (${conditions.join(", ")})` : ""}.${adresse ? ` ${adresse}` : ""}`;
}

export function messagePromotions(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Votre rôle dans l'équipe ne permet pas ce geste : un code promo est un prix, il revient à la direction.";
    case "module":
      return "Les codes promo ne sont pas ouverts pour cette boutique : SkanEcom les ouvre sur demande.";
    case "introuvable":
      return "Ce code n'existe plus dans cette boutique.";
    default:
      return message;
  }
}

/* ---------------------------------------------------------------------------
   LES PRIX BARRÉS D'UN RAYON (…_soldes.sql) — une opération baisse d'un coup
   les prix d'un rayon, l'ancien prix barré ; terminée, elle les rend.
   ------------------------------------------------------------------------- */

export type OperationPrix = {
  id: string;
  nom: string;
  pourcentage: number;
  statut: "en_cours" | "terminees";
  rayon: { id: string; nom: string; slug: string; sous_rayons: number } | null;
  lancees_le: string;
  terminees_le: string | null;
  lancees_par: string | null;
  terminees_par: string | null;
  /** Le dernier jour, inclus (AAAA-MM-JJ, heure de Tunis) ; vide : on la termine à la main. */
  dernier_jour: string | null;
  /** Terminée à minuit, d'elle-même. */
  d_office: boolean;
  declinaisons: number;
  produits: number;
  /** Terminée : les déclinaisons dont l'équipe avait changé le prix, gardé tel quel. */
  gardees: number;
  vendues: number;
  ventes_millimes: number;
  /** Dans ces ventes, ce que le client a reçu et gardé (…_commandees_et_livrees). */
  livrees: number;
  livrees_millimes: number;
};

export type EcranPrixBarres = {
  actif: boolean;
  /** Le réglage catalogue.afficher_prix_barres : la vitrine montre-t-elle l'ancien prix ? */
  prix_barres: boolean;
  rayons: { id: string; nom: string; declinaisons: number }[];
  /** Les déclinaisons en vente dans tout le catalogue. */
  declinaisons: number;
  soldes: OperationPrix[];
};

export type ApercuPrix = {
  declinaisons: number;
  deja_soldees: number;
  produits: number;
  /** La boutique suit ses achats, et ce compte peut les lire. */
  achats: boolean;
  /** Un article à un prix ; les plus chers d'abord. */
  lignes: { produit_id: string; nom: string; avant: number; apres: number; versions: number; achat: number | null; tva: number | null }[];
  /** Les codes promo en cours : ils s'ajoutent aux prix baissés. */
  codes: { code: string; type: "pourcentage" | "montant"; valeur: number }[];
};

export type LigneSoldee = ApercuPrix["lignes"][number] & { taux: number | null; perte: boolean };

/** Chaque prix avec la marge qui lui reste ; ceux qui se vendraient à perte d'abord. */
export function lignesDeSoldes(a: ApercuPrix): LigneSoldee[] {
  const lignes = a.lignes.map((l) => {
    const { taux } = margeArticle(l.apres, l.achat, l.tva);
    return { ...l, taux, perte: taux !== null && taux < 0 };
  });
  return [...lignes.filter((l) => l.perte), ...lignes.filter((l) => !l.perte)];
}

/** « Le code MERCI10 (−10 %) s'ajoute à ces prix : −30 % puis −10 %, soit −37 % en tout. » (bêta, Slim S034) */
export function phraseCodes(codes: ApercuPrix["codes"], remise: number): string {
  const dit = (c: ApercuPrix["codes"][number]) => `${c.code} (−${c.type === "pourcentage" ? `${c.valeur} %` : `${formateMontant(c.valeur)} TND`})`;
  const noms = codes.slice(0, 3).map(dit);
  const reste = codes.length - noms.length;
  if (reste > 0) noms.push(reste > 1 ? `${reste} autres` : "un autre");
  const liste = noms.length > 1 ? `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}` : noms[0];
  const debut = codes.length > 1 ? `Les codes ${liste} s'ajoutent à ces prix` : `Le code ${liste} s'ajoute à ces prix`;
  const fort = codes.filter((c) => c.type === "pourcentage").sort((x, y) => y.valeur - x.valeur)[0];
  if (!fort) return `${debut}.`;
  const total = Math.round(100 - ((100 - remise) * (100 - fort.valeur)) / 100);
  return `${debut} : −${remise} % puis −${fort.valeur} %, cela fait −${total} % pour votre client.`;
}

/** Ce qui est commandé n'est pas encore vendu : le colis peut être refusé. L'écran dit les deux, avec les mots du
 *  tableau de bord (alpha, Nadia N100). `livre` : le montant, seulement s'il dit autre chose que celui d'à côté. */
export function partLivree(commandees: number, livrees: number): { texte: string; montant: boolean } {
  const s = (n: number) => (n > 1 ? "s" : "");
  if (livrees <= 0) return { texte: `pas encore livrée${s(commandees)}`, montant: false };
  if (livrees >= commandees) return { texte: commandees > 1 ? "toutes livrées" : "livrée", montant: false };
  return { texte: `dont ${enNombre(livrees)} livrée${s(livrees)}`, montant: true };
}

/** « terminée d'elle-même le 31 janvier à minuit » : l'heure promise, pas celle où la tâche est passée (alpha, Nadia N111). null : à la main, l'écran dit quand et par qui. */
export function finieALHeure(s: Pick<OperationPrix, "d_office" | "dernier_jour">, maintenant: Date): string | null {
  return s.d_office && s.dernier_jour ? `terminée d'elle-même le ${jourLisible(s.dernier_jour, maintenant)} à minuit` : null;
}

/** « jusqu'au 31 décembre inclus », « jusqu'à ce soir, minuit ». `aujourdhui` : le jour de Tunis. */
export function jusquA(dernierJour: string, maintenant: Date): string {
  return dernierJour === jourDeTunis(maintenant) ? "jusqu'à ce soir, minuit" : `jusqu'au ${jourLisible(dernierJour, maintenant)} inclus`;
}

/** Le jour qu'il est à Tunis, en AAAA-MM-JJ. */
export const jourDeTunis = (maintenant: Date): string => jourTunis(maintenant);

/** « 1 déclinaison », « 12 déclinaisons ». */
export function pluriel(n: number, un: string, plusieurs = `${un}s`): string {
  return `${n.toLocaleString("fr-FR")} ${n > 1 ? plusieurs : un}`;
}

export function messagePrixBarres(indice: string | undefined, message: string): string {
  switch (indice) {
    case "role":
      return "Votre rôle dans l'équipe ne permet pas ce geste : des prix barrés sont des prix, ils reviennent à la direction.";
    case "module":
      return "Les promotions ne sont pas ouvertes pour cette boutique : SkanEcom les ouvre sur demande.";
    case "introuvable":
      return "Cette opération n'existe plus dans cette boutique.";
    case "etat":
      return "Cette opération est déjà terminée : ses prix ont été rendus.";
    default:
      return message;
  }
}
