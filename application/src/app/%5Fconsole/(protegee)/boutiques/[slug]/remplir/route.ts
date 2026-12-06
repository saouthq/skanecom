import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { deNom } from "@/lib/console/libelles";

/* Remplir une démonstration vide avec le catalogue d'une autre (public.console_remplir_demonstration :
   la base revérifie l'administrateur, les deux démonstrations, la cible vide, et trace le geste). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = `/boutiques/${slug}`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const { data, error } = await clientService(ip).rpc("console_remplir_demonstration", {
      p_acteur: user.id,
      p_cible: String(formulaire.get("boutique_id") ?? ""),
      p_source: String(formulaire.get("source") ?? ""),
    });
    if (error) return versAvecErreur(`${retour}#t-catalogue`, error.hint === "demonstration" ? (error.message ?? "") : messageBase(error));
    const r = (data ?? {}) as { produits?: number; variantes?: number; source?: string };
    const ok = `Catalogue ${r.source ? deNom(r.source) : "de la démonstration"} posé : ${r.produits ?? 0} articles, ${r.variantes ?? 0} déclinaisons, leurs photos et l'accueil. Simulez maintenant son activité, plus bas.`;
    return vers(`${retour}?${new URLSearchParams({ ok })}#t-catalogue`);
  });
}
