import { clientSession } from "@/lib/console/session";
import { parRequete } from "@/lib/par-requete";

/* ============================================================================
   LE NOM DES MEMBRES DANS LES HISTORIQUES — la base rend l'adresse e-mail de
   qui a fait un geste ; si ce membre a dit son nom (Mon compte), on lit son
   nom à la place. Une lecture par requête (public.gestion_noms_equipe) ;
   illisible, ou pas de nom donné : l'adresse, comme avant.
   ========================================================================== */

export const nomsEquipe = parRequete("gestion.noms-equipe", async (boutiqueId: string) => {
  let noms: Record<string, string> = {};
  try {
    const { data } = await (await clientSession()).rpc("gestion_noms_equipe", { p_boutique_id: boutiqueId });
    if (data && typeof data === "object") noms = data as Record<string, string>;
  } catch { /* l'adresse reste */ }
  return <T extends string | null | undefined>(qui: T): T | string => (qui && noms[qui.toLowerCase()]) || qui;
});
