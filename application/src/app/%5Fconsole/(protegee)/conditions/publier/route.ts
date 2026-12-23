import { clientService } from "@/lib/console/service";
import { tourConditions } from "@/lib/console/conditions-serveur";
import { ecriture, messageBase, vers } from "@/lib/console/http";

/* Publier le brouillon (super-administrateur) : refusé tant qu'un champ
   entre crochets reste à compléter, ou, après la première, sans dire ce
   qui change. Publiée, la version ne change plus. */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const { data, error } = await clientService(ip).rpc("console_publier_conditions", {
      p_acteur: user.id, p_version: Number(formulaire.get("version") ?? 0),
    });
    if (error) {
      const lisible = ["a_completer", "changements", "version"].includes(error.hint ?? "");
      return vers(`/conditions?${new URLSearchParams({ erreur: lisible ? `${error.message}.` : messageBase(error) })}#cdt-brouillon`);
    }
    // Les premiers e-mails partent tout de suite ; la tâche de l'heure finit la liste, et reprend les ratés.
    const { partis } = await tourConditions().catch(() => ({ partis: 0 }));
    return vers(`/conditions?${new URLSearchParams({
      ok: `Version ${data} publiée : chaque propriétaire la trouve dans son backoffice, à accepter${partis ? ", et la reçoit par e-mail avec ce qui change" : ". Un e-mail le leur dit dans l'heure"}.`,
    })}`);
  });
}
