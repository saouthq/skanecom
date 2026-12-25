import { formatePrix } from "@/lib/prix";
import { typographie } from "@/lib/typographie";
import type { ChangementLu } from "./prevenir";

/* ============================================================================
   UN GESTE SUR LE PRIX, COLIS EN ROUTE (…_un_geste_en_route ; alpha, Nadia
   N099 et N115) — la remise et la livraison offerte s'arrêtaient au départ du
   colis. Tant que le client ne l'a pas, rien n'est encaissé : le prix change
   encore, si le livreur le sait. Son bordereau, lui, garde l'ancien montant.
   ========================================================================== */

/** Ce que rend public.gestion_prix_en_route : `raison` null, le prix se change encore. */
export type PrixEnRoute = {
  raison: "pas_partie" | "finie" | "comptoir" | "echange" | "payee" | "facturee" | null;
  code: string | null;
  /** La boutique fait des codes promo : c'est le geste d'après la livraison. */
  promotions: boolean;
  /** null : un code porte déjà la remise. */
  remise_millimes: number | null;
  /** null : rien à offrir (retrait, ou un code l'offre déjà). */
  livraison_offerte: boolean | null;
};

/** Le total écrit sur le bordereau, quand le prix a changé depuis le départ ; null : c'est toujours le bon. */
export function totalDuBordereau(changements: ChangementLu[] | null | undefined, partieLe: string | null, total: number): number | null {
  if (!partieLe) return null;
  const premier = (changements ?? []).find((c) => c.quoi === "prix" && Date.parse(c.le) > Date.parse(partieLe) && typeof c.total_avant === "number");
  return premier && premier.total_avant !== total ? premier.total_avant! : null;
}

type RecuLu = { avance?: boolean; note_le?: string; annule_le: string | null };
/** Ce que le livreur doit demander, et ce que dit son bordereau, quand les deux ne vont plus ensemble : un prix changé, un
 *  paiement noté ou défait depuis le départ. null : son bordereau dit juste. */
export function aDireAuLivreur({ total, payeeAvance, changements, partieLe, recus }: {
  total: number; payeeAvance: boolean; changements: ChangementLu[] | null | undefined; partieLe: string | null; recus: RecuLu[];
}): { demande: number; ecrit: number } | null {
  // (une base d'avant ne dit pas quand un paiement a été noté : on n'affirme rien)
  if (!partieLe || (payeeAvance && !recus.some((r) => r.note_le))) return null;
  const depart = Date.parse(partieLe);
  const payeeAuDepart = recus.some((r) => r.avance && r.note_le && Date.parse(r.note_le) <= depart && (!r.annule_le || Date.parse(r.annule_le) > depart));
  const ecrit = payeeAuDepart ? 0 : totalDuBordereau(changements, partieLe, total) ?? total;
  const demande = payeeAvance ? 0 : total;
  return ecrit === demande ? null : { demande, ecrit };
}

/** La même chose, en mots : l'ordre à lui donner, puis pourquoi. */
export function direAuLivreur({ demande, ecrit }: { demande: number; ecrit: number }, payeeAvance: boolean): { ordre: string; pourquoi: string } {
  const dit = demande === 0
    ? { ordre: "Dites-le au livreur : rien à demander.", pourquoi: `${payeeAvance ? "C'est payé" : "Le prix a changé"} depuis le départ, son bordereau porte encore ${formatePrix(ecrit)}.` }
    : ecrit === 0
      ? { ordre: `Dites-le au livreur : ${formatePrix(demande)} à demander.`, pourquoi: "Son bordereau dit de ne rien demander." }
      : { ordre: `Dites-le au livreur : ${formatePrix(demande)}, et non plus ${formatePrix(ecrit)}.`, pourquoi: "Le prix a changé depuis le départ, son bordereau porte encore l'ancien." };
  return { ordre: typographie(dit.ordre), pourquoi: typographie(dit.pourquoi) };
}

/** Ce qui se passe quand on enregistre : à dire avant. */
export function suiteDuGeste({ prenom, total, retrait, echeance, avance }: { prenom: string; total: number; retrait: boolean; echeance: boolean; avance: boolean }): string {
  if (avance) return typographie(`${prenom} a déjà payé ${formatePrix(total)} : ce que vous retirez sera à lui rendre.`);
  if (echeance) return "Ce qu'il doit change tout de suite.";
  if (retrait) return typographie(`${prenom} paiera le nouveau total au comptoir.`);
  return typographie(`Le colis est parti avec ${formatePrix(total)} écrit sur son bordereau. Appelez le livreur pour lui donner le nouveau montant : cet écran le garde écrit jusqu'à la livraison.`);
}

const REFUS: Record<string, string> = {
  remise: "La remise dépasse le prix des articles : baissez-la.",
  illisible: "La remise se tape en dinars, par exemple 10 ou 9,500.",
  code_remise: "Un code promo s'y applique : une commande n'a qu'une remise.",
  hors_zone: "Aucun tarif de livraison pour ce gouvernorat : laissez la livraison offerte, ou réglez ce tarif dans Livraison.",
  change: "Le total a changé entre-temps : relisez-le, puis recommencez.",
  facturee: "Sa facture est déjà faite, avec l'ancien total : annulez-la d'abord par un avoir.",
  payee: "Payée en ligne : le montant reçu ne change pas.",
  echange: "C'est un échange : son prix tient à la pièce rendue.",
  finie: "Elle est livrée, ou n'est plus en route : son prix ne change plus.",
  pas_partie: "Elle n'est plus en route : son prix se change dans « Modifier les articles ou le prix ».",
  comptoir: "Vendue au comptoir : son prix ne change plus.",
  role: "La remise et la livraison offerte sont réservées à la direction.",
};
export const refusDuGeste = (raison: string | null | undefined) => typographie(REFUS[raison ?? ""] ?? "Le prix n'a pas pu changer. Réessayez dans un instant.");
