import { telephoneLisible } from "./commande";
import { t } from "./i18n";
import { formatePrix } from "./prix";

/* ============================================================================
   CORRIGER SA COMMANDE tant que la boutique ne l'a pas confirmée (migration
   …_corriger_commande) — les formes échangées avec /commande/corriger, que
   « Mes commandes », le suivi sans compte et le carnet d'adresses appellent
   (components/CorrigerCommande.tsx).
   ========================================================================== */

/** Ce que la commande porte, et ce que le client corrige. */
export type AdresseCommande = { nom: string; ligne1: string; ligne2: string; ville: string; gouvernorat: string; code_postal: string };

export const ADRESSE_VIDE: AdresseCommande = { nom: "", ligne1: "", ligne2: "", ville: "", gouvernorat: "", code_postal: "" };

/** … avec son téléphone, et celui qui reçoit le colis si ce n'est pas lui (migration …_a_qui_on_livre). */
export type ChampsCorrection = AdresseCommande & { telephone: string; recoit_nom: string; recoit_telephone: string };

export const CHAMPS_VIDES: ChampsCorrection = { ...ADRESSE_VIDE, telephone: "", recoit_nom: "", recoit_telephone: "" };

/** Ce que /commande/corriger relit : l'adresse toujours ; le reste seulement s'il est écrit (absent, il ne change pas). */
export type CorrectionEnvoyee = Partial<ChampsCorrection> & { carnet?: "oui"; /** À retirer au magasin : la faire livrer. */ mode?: "domicile" };

export type RaisonCorrection =
  /** Au suivi : la commande d'un compte se corrige connecté ; qui reçoit ne s'y change pas (clients N062). */
  | "connexion" | "recoit_suivi"
  | "reglage" | "confirmee" | "facturee" | "payee" | "devis" | "echange" | "hors_zone" | "introuvable" | "anonyme" | "essais"
  /** Demandée puis retirée plusieurs fois dans la journée (…_la_voie_relue). */
  | "change_avis"
  | "telephone" | "telephone_suivi" | "telephone_refuse" | "recoit_nom" | "recoit_telephone"
  | "nom" | "ligne1" | "ville" | "gouvernorat" | "code_postal" | "erreur";

export type ReponseCorrection =
  /** `demande` : rien n'a changé encore, la boutique l'applique après avoir rappelé (suivi sans compte). */
  | { ok: true; enregistree: true; demande?: boolean; inchangee?: boolean; total_millimes: number }
  /** Rien d'écrit : ce que la livraison et le total deviendraient. */
  | { ok: true; enregistree: false; demande?: boolean; frais_avant_millimes: number; frais_livraison_millimes: number; total_avant_millimes: number; total_millimes: number }
  | { ok: false; raison: RaisonCorrection };

/** Les colonnes de la base (null compris) → des champs de formulaire. */
export function adresseDe(a: Partial<Record<keyof AdresseCommande, string | null>> | null | undefined): AdresseCommande {
  return Object.fromEntries(Object.keys(ADRESSE_VIDE).map((k) => [k, a?.[k as keyof AdresseCommande] ?? ""])) as AdresseCommande;
}

/** … et tout ce qui se corrige, les téléphones comme on les lit. */
export function champsDe(a: Partial<Record<keyof ChampsCorrection, string | null>> | null | undefined): ChampsCorrection {
  const tel = (n: string | null | undefined) => (n ? telephoneLisible(n) : "");
  return { ...adresseDe(a), telephone: tel(a?.telephone), recoit_nom: a?.recoit_nom ?? "", recoit_telephone: tel(a?.recoit_telephone) };
}

export const memesChamps = (a: ChampsCorrection, b: ChampsCorrection): boolean =>
  (Object.keys(CHAMPS_VIDES) as (keyof ChampsCorrection)[]).every((k) => a[k].trim() === b[k].trim());

/** Une autre adresse (pas seulement un nom ou un numéro) : elle peut aussi corriger le carnet. */
export const autreLieu = (a: AdresseCommande, b: AdresseCommande): boolean => !memeAdresse({ ...a, nom: "" }, { ...b, nom: "" });

/** La même destination, aux espaces près : il n'y a rien à proposer. */
export function memeAdresse(a: AdresseCommande, b: AdresseCommande): boolean {
  return (Object.keys(ADRESSE_VIDE) as (keyof AdresseCommande)[]).every((k) => a[k].trim() === b[k].trim());
}

/** Le champ que désigne un refus, à montrer du doigt ; null si le refus ne vient pas d'un champ. */
export function champRefuse(raison: RaisonCorrection): keyof ChampsCorrection | null {
  if (raison === "telephone_refuse") return "telephone";
  return raison in CHAMPS_VIDES ? (raison as keyof ChampsCorrection) : null;
}

/** Le nouveau total, et qui le règle (alpha, clients N082). `connu` : on sait qui reçoit (pas au
 *  suivi sans compte, qui ne montre pas l'adresse). `convenu` : un virement, une échéance ; celui qui reçoit le colis ne paie alors rien au livreur.
 *  `luiPaie` : un cadeau, « C'est moi qui paie » coché à la commande ; il paie avant l'envoi (clients N074). */
export function phraseNouveauTotal(total: number, c: { connu: boolean; autre: boolean; convenu: boolean; luiPaie?: boolean }): string {
  const prix = formatePrix(total);
  if (!c.connu || total === 0) return t.corriger.totalPasse(prix);
  if (c.luiPaie && !c.convenu) return t.cadeau.suiteJePaie(prix);
  return c.autre && !c.convenu ? t.recoit.paie(prix) : t.corriger.nouveauTotal(prix);
}
