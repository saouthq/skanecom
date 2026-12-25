import { phraseAnnulee, type AnnulationDite } from "@/lib/suites";
import { CAUSES, causesPour, MOTIF, type Lectures } from "./annuler-partie";

/** Ce que le client lira sur sa commande, pour chaque raison et chaque sort du colis : les phrases mêmes de son compte
 *  (phraseAnnulee), faites ici par le serveur — le navigateur de l'équipe ne charge pas tous les textes de la vitrine. */
export function lectures({ payee, regle_millimes, retrait, avoir_millimes = 0, avoir_arrete = false, code = null, autre_recoit = false }: {
  payee: boolean; regle_millimes: number; retrait: boolean; /** Ce qu'un avoir avait payé : il lui revient. */ avoir_millimes?: number; /** … s'il se dépense encore. */ avoir_arrete?: boolean; code?: string | null; autre_recoit?: boolean;
}): Lectures {
  const c = { payee_en_ligne: payee, reglement: regle_millimes ? { regle_millimes } : null, avoir_revenu_millimes: avoir_millimes, avoir_arrete, code_promo: code, autre_recoit };
  const lue = (cause: string, colis: string): string => {
    const motif = cause === "client" ? null : cause === "autre" ? MOTIF : CAUSES.find((x) => x.cle === cause)!.lu;
    const par: AnnulationDite["par"] = cause === "client" ? "demande" : "boutique";
    // Comme la base le dira (private.annulation_dite) : la raison choisie d'abord, le colis perdu sinon.
    return phraseAnnulee({ ...c, colis_perdu: colis === "perdu" }, retrait ? { par, motif } : { par, motif, partie: true, revenu: colis === "revenu",
      cause: cause === "client" ? "plus_voulue" : cause !== "autre" ? cause : colis === "perdu" ? "perdue" : null });
  };
  return Object.fromEntries(causesPour(retrait).flatMap((x) => ["", "revenu", "revient", "perdu"].map((colis) => [`${x.cle}/${colis}`, lue(x.cle, colis)])));
}
