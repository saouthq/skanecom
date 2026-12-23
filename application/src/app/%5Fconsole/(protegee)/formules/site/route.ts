import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { rafraichirSite } from "@/lib/site-cache";

/* Montrer ou cacher les prix des formules sur le site public de SkanEcom
   (super-administrateur ; public.console_regler_site_prix). Le site suit tout de suite. */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const oui = formulaire.get("oui") === "1";
    const { data, error } = await clientService(ip).rpc("console_regler_site_prix", { p_acteur: user.id, p_oui: oui });
    if (error) return versAvecErreur("/formules", messageBase(error));
    if (data) rafraichirSite();
    return vers(`/formules?${new URLSearchParams({ ok: oui ? "Les prix fixés paraissent sur le site de SkanEcom." : "Les prix ne paraissent plus sur le site : « Prix donné au premier appel »." })}`);
  });
}
