import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { rafraichirSite } from "@/lib/site-cache";

/* Montrer une démonstration sur le site public de SkanEcom, ou l'en retirer
   (public.console_montrer_sur_le_site : la base revérifie l'administrateur,
   refuse une boutique cliente et trace le geste). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = `/boutiques/${slug}`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const oui = formulaire.get("sur_le_site") === "true";
    const { error } = await clientService(ip).rpc("console_montrer_sur_le_site", {
      p_acteur: user.id,
      p_boutique_id: String(formulaire.get("boutique_id") ?? ""),
      p_oui: oui,
    });
    if (error) return versAvecErreur(retour, messageBase(error));
    rafraichirSite();
    const ok = oui
      ? "Montrée sur le site de SkanEcom : elle est parmi les modèles."
      : "Retirée du site de SkanEcom : elle n'est plus parmi les modèles.";
    return vers(`${retour}?${new URLSearchParams({ ok })}#t-demonstration`);
  });
}
