import { aRemettre, RENDU_PAR, type EchangeLu } from "@/lib/gestion/echange";
import { formatePrix } from "@/lib/prix";
import { direReglement, ditPayePar, commentReglee, resteDe, type ReglementConvenu } from "@/lib/reglement";
import { deduitDe, sortiDe, type Rendu } from "@/lib/rendu";

/* ============================================================================
   CE QUE LE REÇU DIT DE L'ARGENT — comment la commande est payée, et ce qui
   reste payé une fois les retours comptés. Mis ici pour être essayé : le reçu
   d'un échange rapporté disait « Reste payé -50,000 », et « Réglé par
   virement » pour zéro dinar (dernière relecture de la facture simple).
   ========================================================================== */

export type PayeRecu = {
  statut: string; sur_place: boolean; mode_livraison: "domicile" | "retrait"; mode_paiement: string; statut_paiement: string;
  paye_par?: string | null; paye_reference?: string | null; reglement?: ReglementConvenu | null;
  total_millimes: number; par_avoir_millimes: number;
};
type Echange = Pick<EchangeLu, "origine" | "rendu">;

/** L'écart d'un échange qui coûte moins cher : ce qui s'est déduit, ce qui est rendu, et si le livreur le porte encore. */
export function ecartRecu(f: PayeRecu, echange: Echange | null): { deduit: number; rendu: number; aPorter: boolean } {
  const rendu = echange?.rendu ?? null;
  return {
    deduit: rendu ? deduitDe(rendu) : 0,
    rendu: rendu && f.total_millimes === 0 ? sortiDe(rendu) : 0,
    // Un virement ou un avoir se font en même temps que l'échange : seules les espèces du livreur restent « à rendre ».
    aPorter: f.statut !== "livree" && !f.sur_place && aRemettre({ rendu, mode_livraison: f.mode_livraison }) > 0,
  };
}

/** À qui l'argent a été donné : au comptoir, au retrait, au livreur ; en ligne, seulement si c'est vrai (alpha, Mourad N054). */
export function phraseRecu(f: PayeRecu, echange: Echange | null, payeLe: string): string {
  const parAvoir = f.par_avoir_millimes;
  if (echange && f.total_millimes === 0) {
    const { deduit, rendu, aPorter } = ecartRecu(f, echange);
    const mode = echange.rendu ? RENDU_PAR[echange.rendu.mode] : undefined;
    return [
      `Échange de la commande ${echange.origine} : rien à payer.`,
      deduit ? `${formatePrix(deduit)} d'écart sont déduits de ce qu'il devait encore.` : "",
      rendu ? `${formatePrix(rendu)} ${aPorter ? "à rendre" : "rendus"} au client${mode ? ` ${mode}` : ""}${echange.rendu!.code ? ` (${echange.rendu!.code})` : ""}.` : "",
    ].filter(Boolean).join(" ");
  }
  const r = f.reglement ?? null;
  if (r) {
    const recu = r.regle_millimes ?? 0, reste = resteDe(r, f.total_millimes);
    if (f.total_millimes === 0) return parAvoir > 0 ? "Réglé avec un avoir." : "Rien à régler.";
    if (reste <= 0) return recu >= f.total_millimes ? `Réglé ${commentReglee(r, true)}.` : recu > 0 ? `${formatePrix(recu)} reçus ${commentReglee(r)}, rien ne reste à régler.` : "Rien ne reste à régler.";
    return `À régler ${direReglement(r)}${recu > 0 ? ` : ${formatePrix(recu)} reçus, ${formatePrix(reste)} restent dus` : reste < f.total_millimes + parAvoir ? ` : ${formatePrix(reste)}` : ""}.`;
  }
  if (f.sur_place) return parAvoir > 0 && f.total_millimes === 0 ? `Réglé au comptoir avec un avoir le ${payeLe}.` : `Payé au comptoir ${ditPayePar(f.paye_par, f.paye_reference)} le ${payeLe}.`;
  // Tout réglé avec un avoir : « À payer à la livraison, en espèces », pour zéro dinar.
  if (f.total_millimes === 0) return parAvoir > 0 ? "Réglé avec un avoir." : "Rien à payer.";
  const retrait = f.mode_livraison === "retrait";
  if (f.statut_paiement !== "paye") return retrait ? "À payer au retrait, au comptoir." : "À payer à la livraison, en espèces.";
  if (f.mode_paiement !== "cod") return "Payé en ligne.";
  return retrait ? `Payé au retrait ${ditPayePar(f.paye_par, f.paye_reference)} le ${payeLe}.` : `Payé au livreur le ${payeLe}.`;
}

/** La dernière ligne, une fois comptés les retours et ce qu'il a déjà réglé ; null : le total suffit.
 *  `ancienne` : ce que l'ancienne pièce d'un échange couvre. `depuis` : ce qu'un échange rapporté plus tard a déduit ici
 *  (« Reste payé 50,000 » pour 30 donnés). */
export function ligneFinale(f: PayeRecu, rendus: Rendu[], ancienne: number, depuis = 0): { libelle: string; montant: number } | null {
  const r = f.reglement ?? null;
  const reste = r ? resteDe(r, f.total_millimes) : 0;
  const recu = r?.regle_millimes ?? 0;
  const rendu = rendus.reduce((s, x) => s + x.montant_millimes, depuis);
  if (reste > 0) return rendu > 0 || (f.par_avoir_millimes > 0 && recu > 0) ? { libelle: "Reste à régler", montant: reste } : null;
  // Une pièce reçue en échange, rapportée à son tour, vaut plus que l'argent donné ici : « Reste payé » tombait sous zéro.
  if (rendu <= 0 || ancienne > 0) return null;
  const toutDeduit = r !== null && recu <= 0 && f.par_avoir_millimes <= 0 && (depuis > 0 || rendus.some((x) => deduitDe(x) > 0));
  return { libelle: toutDeduit ? "Total, une fois déduit" : "Reste payé", montant: f.total_millimes + f.par_avoir_millimes - rendu };
}
