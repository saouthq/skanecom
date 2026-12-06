import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";

/* Simuler l'activité d'une boutique de démonstration : clients, commandes à
   toutes les étapes, visites, paniers (public.console_simuler_activite : la
   base revérifie l'administrateur, la démonstration, l'absence de commande,
   et trace le geste). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = `/boutiques/${slug}`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const { data, error } = await clientService(ip).rpc("console_simuler_activite", {
      p_acteur: user.id,
      p_boutique_id: String(formulaire.get("boutique_id") ?? ""),
      p_jours: 75,
    });
    // Les refus écrits pour l'administrateur (démonstration seule, boutique neuve, catalogue en vente) : tels quels.
    if (error) return versAvecErreur(`${retour}#t-demonstration`, error.hint === "demonstration" ? (error.message ?? "") : messageBase(error));
    const r = (data ?? {}) as { commandes?: number; clients?: number };
    const ok = `Deux mois et demi d'activité : ${r.commandes ?? 0} commandes de ${r.clients ?? 0} clients, des visites et des paniers. Le backoffice de la boutique les montre dès maintenant.`;
    return vers(`${retour}?${new URLSearchParams({ ok })}#t-demonstration`);
  });
}
