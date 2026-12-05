import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, versCarte } from "@/lib/console/http";

/* Le préfixe des numéros de commande (MAY-2026-00001) : réglage de la plateforme.
   Les commandes déjà passées gardent leur numéro ; vide = les trois premières lettres de l'adresse. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const { data: prefixe, error } = await clientService(ip).rpc("console_regler_prefixe_commandes", {
      p_acteur: user.id,
      p_boutique_id: String(formulaire.get("boutique_id") ?? ""),
      p_prefixe: String(formulaire.get("prefixe") ?? ""),
    });
    if (error) return versCarte(`/boutiques/${slug}`, "vie", { erreur: error.hint === "prefixe" ? (error.message ?? "") : messageBase(error) });
    return versCarte(`/boutiques/${slug}`, "vie", { ok: `Les prochaines commandes seront numérotées ${prefixe}-${new Date().getFullYear()}-…. Celles déjà passées gardent leur numéro.` });
  });
}
