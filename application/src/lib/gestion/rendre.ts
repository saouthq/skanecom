import { formatePrix } from "@/lib/prix";
import { deduitDe, sortiDe, type Rendu } from "@/lib/rendu";

export { deduitDe, sortiDe, type Rendu };

/* ============================================================================
   CE QU'ON REND — la même règle pour le retour, l'échange, son annulation et
   le service après-vente, celle de la base (private.controle_rendu) : ce que
   le client doit encore se déduit d'abord, le reste seul lui est rendu, dans
   le même geste ; et on ne rend que de l'argent reçu, une seule fois.
   ========================================================================== */

/** Quand la commande, ou celle d'où vient l'échange, se règle plus tard ; null : payée à la livraison, rien de particulier. */
export type PeutRendre = {
  /** Ce qu'il doit encore sur cette commande, ce qu'il y a réglé, et la part réglée avec un avoir. */
  du_millimes: number; regle_millimes: number; par_avoir_millimes: number;
  /** Ce qui est vraiment entré sur la vente et ses échanges, moins ce qui en est déjà ressorti. */
  recu_millimes: number;
  /** Une vente d'avant, pas encore réglée : la pièce reçue en échange vient d'elle. */
  origine: { numero: string; du_millimes: number } | null;
};
export type ModeRendu = "deduit" | "especes" | "virement" | "avoir";
type Argent = Exclude<ModeRendu, "deduit">;

const COMMENT: Record<string, string> = { especes: "en espèces", virement: "par virement", avoir: "en avoir" };

/** « 80,000 TND rendus en espèces », « 27,000 TND déduits de ce qu'il devait, 80,000 TND rendus en espèces ». */
export function direRendu(r: Rendu): string {
  const deduit = deduitDe(r);
  const sorti = sortiDe(r);
  return [deduit > 0 ? `${formatePrix(deduit)} déduits de ce qu'il devait` : "", sorti > 0 ? `${formatePrix(sorti)} rendus ${COMMENT[r.mode] ?? ""}`.trim() : ""].filter(Boolean).join(", ");
}

/** Comment rendre, le plus juste d'abord. `montant` : la somme, si on la connaît déjà ; sinon, tout ce qui pourra servir. */
export function modesDeRendre(r: PeutRendre | null | undefined, montant: number | null = null): ModeRendu[] {
  if (!r) return ["especes", "virement", "avoir"];
  if (montant !== null && montant <= r.du_millimes && r.du_millimes > 0) return ["deduit"];
  const reste = Math.max((montant ?? 0) - r.du_millimes, 0);
  // (la vente d'origine pas encore réglée : la base dit quoi y noter d'abord)
  const argent: Argent[] = (r.recu_millimes <= 0 || reste > r.recu_millimes) && !r.origine ? []
    // Ce qu'il a réglé avec un avoir redevient un avoir, jamais de l'argent.
    : r.regle_millimes === 0 && r.par_avoir_millimes > 0 ? ["avoir"] : ["especes", "virement", "avoir"];
  return montant === null && r.du_millimes > 0 ? ["deduit", ...argent] : argent;
}

/** Le nom d'un choix : tant qu'il doit, « en espèces » ne dit que le reste. */
export const libelleRendre = (r: PeutRendre | null | undefined, mode: ModeRendu, sinon: Record<Argent, string>): string =>
  mode === "deduit" ? "Déduit de ce qu'il doit encore" : r && r.du_millimes > 0 ? `Déduit, et le reste ${COMMENT[mode]}` : sinon[mode];

/** Ce qui peut lui revenir en tout : ce qu'il doit, déduit, et ce qu'il a donné. null : pas de limite de plus que la commande. */
export const plafondRendu = (r: PeutRendre | null | undefined): number | null => (r ? r.du_millimes + r.recu_millimes : null);

export type CompteDuRendu = {
  texte: string;
  /** On ne peut pas rendre cette somme, pas tout de suite. */
  refuse: boolean;
  /** La vente où noter un règlement d'abord. */
  origine: string | null;
};

/** Ce que fera ce rendu, en clair : ce qui se déduit, ce qui sort, ou pourquoi ça ne se peut pas. null : rien à dire.
 *  `commande` : celle dont on parle, quand l'écran n'est pas sur elle. */
export function compteDuRendu(r: PeutRendre | null | undefined, montant: number, commande: string | null = null): CompteDuRendu | null {
  if (!r) return null;
  const du = r.du_millimes;
  const reste = Math.max(montant - du, 0);
  if (reste > r.recu_millimes && r.origine) {
    const noter = Math.min(reste - r.recu_millimes, r.origine.du_millimes);
    return { refuse: true, origine: r.origine.numero, texte: `La commande d'origine, ${r.origine.numero}, n'est pas encore réglée. Notez-y d'abord ${formatePrix(noter)} de règlement, puis rendez-lui ${formatePrix(montant)} ici : ${reste > noter ? `il n'en sort que ${formatePrix(reste - noter)}` : "rien ne sort de la caisse"}.` };
  }
  if (reste > r.recu_millimes) {
    return { refuse: true, origine: null, texte: du + r.recu_millimes <= 0 ? "Tout ce qu'il avait payé lui a déjà été rendu."
      : `On ne rend que de l'argent reçu : ${formatePrix(du + r.recu_millimes)} au plus, ${du > 0 ? `dont ${formatePrix(du)} déduits de ce qu'il doit` : "le reste lui a déjà été rendu"}.` };
  }
  if (du <= 0) return null;
  const doit = `Il doit encore ${formatePrix(du)} sur ${commande ? `la commande ${commande}` : "cette commande"}`;
  if (montant <= 0) return { refuse: false, origine: null, texte: `${doit} : ce qui lui revient s'en déduit d'abord${r.recu_millimes > 0 ? ", vous lui rendez le reste" : ""}.` };
  if (reste <= 0) return { refuse: false, origine: null, texte: `${doit} : ces ${formatePrix(montant)} s'en déduisent, ${montant < du ? `il en devra ${formatePrix(du - montant)}` : "il ne doit plus rien"}. Rien ne sort de la caisse.` };
  return { refuse: false, origine: null, texte: `${doit} : ils se déduisent, et vous lui rendez ${formatePrix(reste)}.` };
}
