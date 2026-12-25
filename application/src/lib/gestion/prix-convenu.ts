import { dateFr } from "@/lib/dates";
import { jourTunis } from "@/lib/jours";
import { formatePrix } from "@/lib/prix";

/* ============================================================================
   LE PRIX CONVENU — une robe commandée 68 pendant la promotion reste à 68
   quand sa commande change ; l'article ajouté est au prix du jour (alpha,
   Nadia N103 ; public.gestion_modifier_commande). Ici, ce que l'écran dit de
   chaque ligne, et ce qu'il propose : un prix du jour plus bas ne se donne
   pas tout seul, une pièce de plus peut se vendre au prix du jour.
   ========================================================================== */

export type PrixDemande = "convenu" | "jour";
export type LigneConvenue = {
  quantite: number;
  /** Ce que la ligne coûte dans la commande, sa remise comprise. */
  total_ligne_millimes: number;
  convenu_le: string;
  /** Autant de pièces de la même version, au prix d'aujourd'hui. */
  jour_millimes: number;
  variante_id: string;
  choix: { variante_id: string; prix_millimes: number }[];
};
/** Une ligne chiffrée par la base, avant d'enregistrer. */
export type LigneChiffree = {
  produit: string; libelle: string | null; quantite: number; prix_unitaire_millimes: number; total_ligne_millimes: number;
  prix: PrixDemande; convenu_le: string | null; lot: string | null; remise_lot_millimes: number;
};

const JOUR = dateFr({ day: "numeric", month: "long", timeZone: "Africa/Tunis" });

/** « prix convenu le 28 janvier » ; d'une commande du jour : « prix convenu aujourd'hui ». */
export function convenu(le: string, maintenant: Date = new Date()): string {
  const d = new Date(le);
  return jourTunis(d) === jourTunis(maintenant) ? "prix convenu aujourd'hui" : `prix convenu le ${JOUR.format(d)}`;
}

/** Sous une ligne qu'on modifie : son prix, et ce qui se propose (null : rien à choisir). */
export function prixDeLaLigne(l: LigneConvenue, voulu: { variante_id: string; quantite: number; prix: PrixDemande }, maintenant: Date = new Date()): { dit: string; offre: string | null } {
  const version = (id: string) => l.choix.find((c) => c.variante_id === id)?.prix_millimes ?? null;
  const jour = version(voulu.variante_id);
  const ecart = voulu.variante_id === l.variante_id || jour === null ? 0 : jour - (version(l.variante_id) ?? jour);
  const enPlus = voulu.quantite - l.quantite;
  // Le prix d'une pièce, sur la commande et aujourd'hui (le prix par quantité et le pack compris, au plus près).
  const pieceConvenue = Math.round(l.total_ligne_millimes / l.quantite) + ecart;
  const pieceDuJour = ecart === 0 && voulu.variante_id === l.variante_id ? Math.round(l.jour_millimes / l.quantite) : (jour ?? pieceConvenue);
  const dit = [
    `${formatePrix(l.total_ligne_millimes)}${l.quantite > 1 ? ` les ${l.quantite}` : ""}, ${convenu(l.convenu_le, maintenant)}`,
    ecart === 0 ? null : `${formatePrix(Math.abs(ecart))} de ${ecart > 0 ? "plus" : "moins"} la pièce pour cette version`,
  ].filter(Boolean).join(" ; ");
  if (pieceDuJour < pieceConvenue) return { dit, offre: `Donner le prix du jour, ${formatePrix(pieceDuJour)}${voulu.quantite > 1 ? " la pièce" : ""}` };
  if (enPlus > 0 && pieceDuJour > pieceConvenue) return { dit, offre: `${enPlus > 1 ? `Les ${enPlus} pièces` : "La pièce"} en plus au prix du jour, ${formatePrix(pieceDuJour)}${enPlus > 1 ? " chacune" : ""}` };
  return { dit, offre: null };
}

/** Sous une ligne chiffrée : d'où vient son prix. */
export function origineDuPrix(l: LigneChiffree, maintenant: Date = new Date()): string {
  return [
    l.prix === "convenu" && l.convenu_le ? convenu(l.convenu_le, maintenant) : "prix du jour",
    l.remise_lot_millimes > 0 ? `pack${l.lot ? ` « ${l.lot} »` : ""}, ${formatePrix(l.remise_lot_millimes)} de moins` : null,
  ].filter(Boolean).join(" ; ");
}

/** Le code retiré : ses articles sont passés sous son minimum. */
export const codePerdu = (c: { code: string | null; minimum_millimes: number }): string =>
  `Le code ${c.code ?? "promo"} demande ${formatePrix(c.minimum_millimes)} d'articles : il ne s'applique plus à cette commande, et le client pourra s'en resservir.`;
