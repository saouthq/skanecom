import { clientService } from "@/lib/console/service";
import { contenuSite, type ContenuSite } from "@/lib/site";
import { contenuEnCache } from "@/lib/site-cache";

/** Ce que les pages du site public lisent de la base (formules, démonstrations, métiers), gardé dix minutes. */
export async function lireContenu(): Promise<ContenuSite> {
  try {
    return await contenuEnCache(async () => {
      const { data, error } = await clientService().rpc("site_contenu");
      if (error) throw new Error(error.message);
      return contenuSite(data);
    });
  } catch (e) {
    // La page vend quand même : sans modèles ni formules, le reste et la demande restent.
    console.error(`site_contenu : ${(e as Error).message}`);
    return contenuSite(null);
  }
}
