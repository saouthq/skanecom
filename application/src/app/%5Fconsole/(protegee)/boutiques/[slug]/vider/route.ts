import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { videeDite, type Vidage } from "@/lib/console/cliente";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";

/* Vider une démonstration, son activité ou tout (public.console_vider_demonstration : la base refuse une boutique
   cliente, et trace le geste). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = `/boutiques/${slug}`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const quoi = String(formulaire.get("quoi") ?? "");
    const { data, error } = await clientService(ip).rpc("console_vider_demonstration", {
      p_acteur: user.id, p_boutique_id: String(formulaire.get("boutique_id") ?? ""), p_quoi: quoi,
    });
    if (error) return versAvecErreur(retour, error.hint === "demonstration" ? `${error.message}.` : messageBase(error));
    rafraichirVitrine(slug);
    return vers(`${retour}?${new URLSearchParams({ ok: videeDite((data ?? {}) as Vidage, quoi === "tout") })}#t-catalogue`);
  });
}
