import { clientSession } from "@/lib/console/session";
import { parRequete } from "@/lib/par-requete";

/* ============================================================================
   LE NOM DES MEMBRES DANS LES HISTORIQUES — la base rend l'adresse e-mail de
   qui a fait un geste ; si ce membre a dit son nom (Mon compte), ou si sa
   boutique le lui a donné (écran Équipe), on lit ce nom à la place. Une
   lecture par requête (public.gestion_noms_equipe) ; illisible, ou pas de
   nom donné : l'adresse, comme avant.
   ========================================================================== */

export const nomsEquipe = parRequete("gestion.noms-equipe", async (boutiqueId: string) => {
  let noms: Record<string, string> = {};
  try {
    const { data } = await (await clientSession()).rpc("gestion_noms_equipe", { p_boutique_id: boutiqueId });
    if (data && typeof data === "object") noms = data as Record<string, string>;
  } catch { /* l'adresse reste */ }
  return <T extends string | null | undefined>(qui: T): T | string => (qui && noms[qui.toLowerCase()]) || qui;
});

/** Un refus de la base nomme un collègue par son adresse (« rim@… vient de prendre cette commande ») :
 *  son nom à la place, quand on le connaît (alpha, mourad N012). */
export async function avecLesNoms(boutiqueId: string, texte: string): Promise<string> {
  if (!texte.includes("@")) return texte;
  const nomDe = await nomsEquipe(boutiqueId);
  // (le point qui finit la phrase n'est pas de l'adresse)
  return texte.replace(/[^\s@«»(),;:]+@[^\s@«»(),;:]*[^\s@«»(),;:.]/g, (adresse) => nomDe(adresse));
}
