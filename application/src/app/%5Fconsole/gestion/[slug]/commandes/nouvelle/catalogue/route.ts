import { accesEquipe, clientSession } from "@/lib/console/session";
import type { Saisie } from "@/lib/gestion/saisie";

/* Le catalogue de la saisie (public.gestion_saisie), pour ajouter un article
   à une commande pas encore partie (« Modifier les articles ») : chargé à la
   demande, pas avec chaque fiche de commande. */
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return Response.json({ produits: [] }, { status: 401 });
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return Response.json({ produits: [] }, { status: 404 });
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_saisie", { p_boutique_id: boutique.boutique_id });
  if (error) return Response.json({ produits: [] }, { status: 500 });
  return Response.json({ produits: (data as Saisie).produits }, { headers: { "cache-control": "no-store" } });
}
