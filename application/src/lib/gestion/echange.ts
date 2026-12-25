import type { DepartPropose, LieuDuPanier } from "@/lib/gestion/lieux";
import { deduitDe, sortiDe, type PeutRendre } from "@/lib/gestion/rendre";
import { formatePrix } from "@/lib/prix";
import { ouEnEstSaCommande, commentReglee, resteDe, type Reglement, type ReglementConvenu } from "@/lib/reglement";

/* ============================================================================
   L'ÉCHANGE D'UNE PIÈCE — ce que rendent public.gestion_echanger (chiffré ou
   enregistré), gestion_echange et gestion_echanges (…_echange_contre.sql) ;
   ce que l'écran lui envoie, relu au serveur ; et ses phrases. Un échange est
   une commande attachée à celle d'où vient la pièce : elle porte la pièce
   donnée à la place, et l'écart de prix.
   ========================================================================== */

export type PieceEchange = { nom: string; libelle: string | null; quantite: number };
export type PieceRendue = PieceEchange & { id: string; attendue: boolean; /** Remplacée sans être reprise (…_echange_sans_reprise). */ gardee?: boolean; remis_en_stock: boolean; en_catalogue: boolean; note: string | null };

/** Un échange, tel que la base le lit (private.echange_lu). */
export type EchangeLu = {
  /** L'écart d'un compte professionnel se règle plus tard, comme ses commandes ; null : à la livraison. */
  reglement?: ReglementConvenu | null;
  /** La vente d'origine se règle plus tard : ce qu'on peut y rendre (lib/gestion/rendre.ts). */
  doit?: PeutRendre | null;
  /** Ce que valent les pièces rendues, moins ce qui en a déjà été rendu ou déduit : ce qu'on lui rend si on les garde. */
  pieces_millimes: number | null;
  numero: string; statut: string; mode_livraison: "domicile" | "retrait"; sur_place: boolean; cree_le: string; origine: string;
  a_encaisser_millimes: number; credit_millimes: number; frais_livraison_millimes: number; offert_millimes: number;
  nouvelles: PieceEchange[]; rendues: PieceRendue[];
  rendu: { montant_millimes: number; /** La part déduite de ce qu'il devait. */ deduit_millimes?: number; mode: string; code: string | null } | null;
  /** Annulé ou refusé, la pièce rendue est restée : il faut encore dire ce qu'on en fait. */
  a_regler: boolean;
  annulable: boolean;
};

export type EtatEchange = {
  lui: EchangeLu | null;
  echanges: EchangeLu[];
  /** Ce qu'on peut rendre sur cette commande : null, payée à la livraison. */
  rendre?: PeutRendre | null;
  /** Les conditions du client : un écart à payer les suivra ; null : à la livraison. */
  reglement?: Reglement | null;
  pieces: { ligne_id: string; variante_id: string | null; produit_id: string | null }[];
  peut_echanger: boolean; direction: boolean; envoi: boolean; retrait: boolean;
  magasins: { id: string; nom: string }[] | null;
  lieux: { id: string; nom: string }[] | null;
  lieu: string | null;
  /** Plusieurs magasins : tous, et celui où l'on se tient, pour compter ce qu'il a (…_echange_du_magasin). */
  tous_les_lieux?: { id: string; nom: string }[] | null;
  ici?: string | null;
};

/** Ce que rend l'échange chiffré. */
export type ChiffreEchange = {
  ok: boolean; enregistre: boolean; change?: boolean; numero?: string; complet: boolean;
  nouvelles: (PieceEchange & { variante_id: string; total_ligne_millimes: number; meme_article: boolean; stock: number; disponible: boolean; /** Sur place, à plusieurs magasins : pas assez dans celui-ci, et où sont les autres. */ ou?: string })[];
  credit_millimes: number; sous_total_millimes: number; offert_millimes: number; frais_livraison_millimes: number; livraison_millimes: number;
  a_encaisser_millimes: number; a_rendre_millimes: number;
  /** Envoyée au client, à plusieurs lieux : d'où elle partirait, et ce qui manque à chacun. */
  depart?: DepartPropose | null; lieux?: LieuDuPanier[] | null;
};

/** « 1 × Blazer · 38, 2 × Pull ». */
export const piecesEnClair = (pieces: PieceEchange[]): string =>
  pieces.map((p) => `${p.quantite} × ${p.nom}${p.libelle ? ` · ${p.libelle}` : ""}`).join(", ");

export const RENDU_PAR: Record<string, string> = { especes: "en espèces", carte: "sur sa carte", virement: "par virement", avoir: "en avoir" };

/** L'écart de prix, en une phrase : ce qu'il reste à encaisser, ou ce qui a été rendu. */
export function phraseEcart(e: Pick<EchangeLu, "a_encaisser_millimes" | "frais_livraison_millimes" | "offert_millimes" | "rendu" | "statut" | "sur_place" | "mode_livraison" | "reglement">): string {
  if (e.a_encaisser_millimes > 0) {
    const quoi = formatePrix(e.a_encaisser_millimes);
    const dont = e.frais_livraison_millimes > 0 ? (e.frais_livraison_millimes === e.a_encaisser_millimes ? " de livraison" : `, livraison comprise (${formatePrix(e.frais_livraison_millimes)})`) : " d'écart de prix";
    const annule = e.statut === "annulee" || e.statut === "refusee";
    // Un compte professionnel : « encaissés » à la livraison, quand rien n'était entré (relecture de la facture simple).
    if (e.reglement) {
      const reste = resteDe(e.reglement, e.a_encaisser_millimes);
      return `${quoi}${dont}, ${annule ? "qu'il n'a plus à régler" : reste > 0 ? ouEnEstSaCommande(e.reglement, e.a_encaisser_millimes, formatePrix)
        : (e.reglement.regle_millimes ?? 0) > 0 ? `réglés ${commentReglee(e.reglement)}` : "qu'il ne doit plus"}.`;
    }
    // Remis sur place, il avait payé : l'annulation le lui a rendu.
    if (annule) return e.sur_place ? `${quoi}${dont}, annulés : rien n'est gardé.` : `${quoi}${dont}, non encaissés.`;
    if (e.statut === "livree") return `${quoi}${dont}, encaissés.`;
    return `${quoi}${dont}, à encaisser ${e.mode_livraison === "retrait" ? "au retrait" : "à la livraison"}.`;
  }
  if (e.rendu) {
    const deduit = deduitDe(e.rendu);
    if (!sortiDe(e.rendu)) return `${formatePrix(deduit)} d'écart, déduits de ce qu'il devait.`;
    const somme = deduit > 0 ? `${formatePrix(e.rendu.montant_millimes)} d'écart : ${formatePrix(deduit)} déduits de ce qu'il devait, ${formatePrix(sortiDe(e.rendu))}` : `${formatePrix(sortiDe(e.rendu))} d'écart`;
    if (e.rendu.mode === "especes" && e.mode_livraison === "domicile" && !["livree", "annulee", "refusee"].includes(e.statut)) return `${somme} à rendre au client : le livreur les lui remet en livrant, en espèces.`;
    if (e.rendu.mode === "especes" && e.mode_livraison === "domicile" && e.statut === "livree") return `${somme} rendus au client en espèces, par le livreur : il vous en doit d'autant moins.`;
    return `${somme} rendus au client ${RENDU_PAR[e.rendu.mode] ?? ""}${e.rendu.code ? ` (code ${e.rendu.code})` : ""}.`;
  }
  if (e.offert_millimes > 0) return `L'écart de prix (${formatePrix(e.offert_millimes)}) est offert : rien à encaisser.`;
  // (le même prix, ou le client a laissé la différence)
  return "Rien à encaisser, rien à rendre.";
}

/** Ce que le livreur remet au client en portant l'échange : l'écart, quand il est rendu en espèces à la porte. */
export const aRemettre = (e: Pick<EchangeLu, "rendu" | "mode_livraison"> | undefined): number =>
  e?.rendu?.mode === "especes" && e.mode_livraison === "domicile" ? sortiDe(e.rendu) : 0;

/** L'écart que des livreurs portent encore : pas rendu tant que l'échange n'est pas livré. */
export const enChemin = (echanges: Pick<EchangeLu, "rendu" | "mode_livraison" | "statut">[] | null | undefined): number =>
  (echanges ?? []).filter((e) => !["livree", "annulee", "refusee"].includes(e.statut)).reduce((s, e) => s + aRemettre(e), 0);

/** Où en est la pièce que le client rend. Au retrait, aucun livreur : c'est lui qui la rapporte (alpha, Mourad N080). */
export function etatPieceRendue(p: PieceRendue, statut: string, retrait = false): string {
  if (p.gardee) return "le client la garde, rien à reprendre";
  if (p.attendue && retrait) return statut === "livree" ? "le client doit vous la rapporter" : "le client la rapporte en venant";
  if (p.attendue) return statut === "livree" ? "le livreur doit vous la rapporter" : "le livreur la reprend en livrant";
  if (p.remis_en_stock) return "revenue, remise en vente";
  return p.note?.includes("jamais revenue") ? "jamais revenue" : "revenue, pas remise en vente";
}

const MESSAGES: Record<string, string> = {
  role: "Échanger une pièce revient à qui saisit les commandes : la direction, les appels ou le magasin.",
  ajustement: "Seule la direction (propriétaire, administrateur) fait cadeau de l'écart.",
  lignes: "Indiquez au moins une pièce qui revient.",
  contre: "Choisissez la pièce donnée à la place.",
  article: "Cet article n'est plus en vente : choisissez-en un autre.",
  raison: "Dites pourquoi la pièce revient.",
  note: "La note compte 300 caractères au plus.",
  cle: "L'échange a expiré : rechargez la page.",
  adresse: "Cette commande n'a pas d'adresse de livraison : remettez la pièce sur place, ou au retrait.",
  retrait: "Cette boutique ne propose pas le retrait au magasin.",
  paye_par: "Dites comment il paie : espèces, carte, chèque ou virement.",
  magasin: "Choisissez le magasin où le client vient chercher sa pièce.",
  nom: "Dites à quel nom garder la pièce : 2 à 80 caractères.",
  telephone: "Ce numéro n'est pas un numéro tunisien : huit chiffres.",
  change: "La commande a changé entre-temps : rechargez la fiche avant de recommencer.",
};

/** Un refus de la base, dit pour l'équipe ; sans phrase à nous, celle de la base (elle nomme la pièce et le stock). */
export const messageEchange = (indice: string | undefined, message: string): string =>
  (indice && MESSAGES[indice]) || message || "L'échange n'a pas pu être enregistré. Réessayez dans un instant.";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const objet = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const mot = (x: unknown, max: number): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
const entier = (x: unknown): number | null => (typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null);
const lignes = (x: unknown, cle: "ligne_id" | "variante_id") => (Array.isArray(x) ? x : []).slice(0, 50).flatMap((l) => {
  const o = objet(l);
  const q = Number(o.quantite);
  const id = o[cle];
  return typeof id === "string" && ID.test(id) && Number.isInteger(q) && q > 0 && q <= 999
    ? [{ [cle]: id, quantite: q, ...(cle === "ligne_id" ? { remettre: o.remettre === true } : {}) }] : [];
});

/** Ce que l'écran envoie, relu : les arguments de public.gestion_echanger. */
export function lireEchange(corps: unknown) {
  const c = objet(corps);
  const remise = objet(c.remise);
  const ecart = objet(c.ecart);
  return {
    p_cle: mot(c.cle, 100),
    p_lignes: lignes(c.rendues, "ligne_id"),
    p_contre: lignes(c.contre, "variante_id"),
    p_raison: mot(c.raison, 20),
    p_note: mot(c.note, 300),
    p_remise: {
      mode: ["place", "envoi", "retrait"].includes(String(remise.mode)) ? String(remise.mode) : "place",
      piece: remise.piece === "livreur" || remise.piece === "garde" ? remise.piece : "la",
      frais: remise.frais === true,
      ...(typeof remise.lieu === "string" && ID.test(remise.lieu) ? { lieu: remise.lieu } : {}),
      // Vendue sans numéro, et la pièce attend le client : qui prévenir, ou « il n'en donne pas » (alpha, Mourad N104).
      ...(typeof remise.telephone === "string" ? { telephone: remise.telephone.slice(0, 20), nom: mot(remise.nom, 80) ?? "", sans_numero: remise.sans_numero === true } : {}),
    },
    p_ecart: {
      cadeau: ecart.cadeau === true, mode: mot(ecart.mode, 20),
      // Remis sur place : comment il paie l'écart, comme une vente au comptoir (…_carte_dans_les_deux_sens).
      ...(mot(ecart.paye_par, 20) ? { paye_par: mot(ecart.paye_par, 20), paye_reference: mot(ecart.paye_reference, 80) } : {}),
    },
    p_simuler: c.simuler !== false,
    p_encaisser_attendu: entier(c.a_encaisser),
    p_rendre_attendu: entier(c.a_rendre),
  };
}
