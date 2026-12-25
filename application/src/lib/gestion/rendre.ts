import { formatePrix } from "@/lib/prix";
import { deduitDe, sortiDe, type Rendu } from "@/lib/rendu";

export { deduitDe, sortiDe, type Rendu };

/* ============================================================================
   CE QU'ON REND — la même règle pour le retour, l'échange, son annulation et
   le service après-vente, celle de la base (private.controle_rendu) : ce que
   le client doit encore se déduit d'abord, sur la commande puis sur celles
   d'où vient l'échange ; le reste seul lui est rendu, dans le même geste ;
   et on ne rend que de l'argent reçu, une seule fois.
   ========================================================================== */

/** Quand la commande, ou celle d'où vient l'échange, se règle plus tard ou a été réglée avec un avoir ; null : payée à la
 *  livraison, rien de particulier. */
export type PeutRendre = {
  /** Tout ce qu'il doit encore, et où : cette commande d'abord, puis celles d'avant l'échange. */
  du_millimes: number;
  dettes: { numero: string; du_millimes: number }[];
  /** Ce qui est vraiment entré sur la vente et ses échanges, moins ce qui en est déjà ressorti ; et la même somme sans les avoirs. */
  recu_millimes: number; argent_millimes: number;
  /** Ce qui peut revenir sur la carte : ce qu'elle a payé, moins ce qui y est déjà revenu (…_carte_dans_les_deux_sens). */
  carte_millimes?: number;
  /** Et jamais plus que ce que vaut encore la commande. */
  plafond_millimes?: number;
};
export type ModeRendu = "deduit" | "especes" | "carte" | "virement" | "avoir";
type Argent = Exclude<ModeRendu, "deduit">;

const COMMENT: Record<string, string> = { especes: "en espèces", carte: "sur sa carte", virement: "par virement", avoir: "en avoir" };

/** « 80,000 TND rendus en espèces », « 27,000 TND déduits de ce qu'il devait, 80,000 TND rendus en espèces ». */
export function direRendu(r: Rendu): string {
  const deduit = deduitDe(r);
  const sorti = sortiDe(r);
  return [deduit > 0 ? `${formatePrix(deduit)} déduits de ce qu'il devait` : "", sorti > 0 ? `${formatePrix(sorti)} rendus ${COMMENT[r.mode] ?? ""}`.trim() : ""].filter(Boolean).join(", ");
}

/** Comment rendre, le plus juste d'abord. `montant` : la somme, si on la connaît déjà ; sinon, tout ce qui pourra servir. */
export function modesDeRendre(r: PeutRendre | null | undefined, montant: number | null = null): ModeRendu[] {
  // (moins d'un dinar : aucun code d'avoir ne se fait pour si peu)
  const monnaie = (m: number) => montant !== null && m > 0 && m < 1000;
  if (!r) return monnaie(montant ?? 0) ? ["especes", "virement"] : ["especes", "virement", "avoir"];
  if (montant !== null && montant <= r.du_millimes && r.du_millimes > 0) return ["deduit"];
  const reste = Math.max((montant ?? 0) - r.du_millimes, 0);
  // Payée par carte : sur la carte d'abord, tant que le terminal peut le rendre.
  const carte: Argent[] = (r.carte_millimes ?? 0) > 0 && reste <= r.carte_millimes! ? ["carte"] : [];
  const argent: Argent[] = r.recu_millimes <= 0 || reste > r.recu_millimes ? []
    : monnaie(reste) ? [...carte, "especes", "virement"]
    // Ce qu'il a réglé avec un avoir redevient un avoir, jamais de l'argent.
    : r.argent_millimes <= 0 ? ["avoir"] : [...carte, "especes", "virement", "avoir"];
  return montant === null && r.du_millimes > 0 ? ["deduit", ...argent] : argent;
}

/** Les choix d'un formulaire dont la somme peut changer : tout ce qui pourra servir, le plus juste d'abord. La petite monnaie
 *  d'un avoir se rend en espèces : sans ce choix, la liste se grisait en entier, et le retour s'enregistrait sans rien rendre. */
export const choixDeRendre = (r: PeutRendre | null | undefined, propose: number): ModeRendu[] =>
  [...new Set([...modesDeRendre(r), ...modesDeRendre(r, propose || null), ...(r && r.recu_millimes > 0 ? ["especes", "virement"] as const : [])])];

/** Tout ce qu'il a donné l'a été avec un avoir. */
export const toutEnAvoir = (r: PeutRendre | null | undefined): boolean => Boolean(r && r.recu_millimes > 0 && r.argent_millimes <= 0);

/** Le nom d'un choix : tant qu'il doit, « en espèces » ne dit que le reste. */
export const libelleRendre = (r: PeutRendre | null | undefined, mode: ModeRendu, sinon: Record<Argent, string>): string =>
  mode === "deduit" ? "Déduit de ce qu'il doit encore" : r && r.du_millimes > 0 ? `Déduit, et le reste ${COMMENT[mode]}` : sinon[mode];

/** Ce qui peut lui revenir en tout : ce qu'il doit, déduit, et ce qu'il a donné, au plus ce que vaut encore la commande.
 *  null : pas de limite de plus que la commande. */
export const plafondRendu = (r: PeutRendre | null | undefined): number | null => (r ? Math.min(r.du_millimes + r.recu_millimes, r.plafond_millimes ?? Infinity) : null);

/** La part réglée avec un avoir, qu'on conseille de rendre en avoir ; à travers un échange, celle de la vente d'origine aussi. */
export const parAvoirDe = (r: PeutRendre | null | undefined, ici: number): number => (r ? r.recu_millimes - r.argent_millimes : ici);

/** `refuse` : on ne peut pas rendre cette somme. */
export type CompteDuRendu = { texte: string; refuse: boolean };

/** Ce que fera ce rendu, en clair : ce qui se déduit, ce qui sort, ou pourquoi ça ne se peut pas. null : rien à dire.
 *  `ici` : la commande que montre l'écran ; les autres se disent par leur numéro. */
export function compteDuRendu(r: PeutRendre | null | undefined, montant: number, ici: string | null = null): CompteDuRendu | null {
  if (!r) return null;
  const du = r.du_millimes;
  const reste = Math.max(montant - du, 0);
  const auPlus = plafondRendu(r)!;
  if (montant > auPlus) {
    return { refuse: true, texte: auPlus <= 0 ? "Tout ce qu'il avait payé lui a déjà été rendu."
      // (à 107 pour une pièce à 50, l'écran disait « il ne doit plus rien », et la base refusait)
      : auPlus === r.plafond_millimes ? `On ne rend pas plus que la commande : ${formatePrix(auPlus)} au plus.`
      : `On ne rend que de l'argent reçu : ${formatePrix(du + r.recu_millimes)} au plus, ${du > 0 ? `dont ${formatePrix(du)} déduits de ce qu'il doit` : "le reste lui a déjà été rendu"}.` };
  }
  if (du <= 0) return null;
  const ou = r.dettes.map((d) => `${formatePrix(d.du_millimes)} sur ${d.numero === ici ? "cette commande" : `la commande ${d.numero}`}`);
  const doit = `Il doit encore ${ou.length > 1 ? `${ou.slice(0, -1).join(", ")} et ${ou.at(-1)}` : ou[0]}`;
  if (montant <= 0) return { refuse: false, texte: `${doit} : ce qui lui revient s'en déduit d'abord${r.recu_millimes > 0 ? ", vous lui rendez le reste" : ""}.` };
  if (reste <= 0) return { refuse: false, texte: `${doit} : ces ${formatePrix(montant)} s'en déduisent, ${montant < du ? `il en devra ${formatePrix(du - montant)}` : "il ne doit plus rien"}. Rien ne sort de la caisse.` };
  return { refuse: false, texte: `${doit} : ils se déduisent, et vous lui rendez ${formatePrix(reste)}.` };
}
