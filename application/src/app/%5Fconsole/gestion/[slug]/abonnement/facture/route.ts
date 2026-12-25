import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { vers } from "@/lib/console/http";
import { rendreDocument } from "@/lib/assistance-serveur";

/* Sa facture SkanEcom en PDF (…/abonnement/facture?numero=FAC-2027-005), quand la console l'a jointe : la base dit si
   elle est à qui la demande (public.gestion_facture_skanecom ; alpha, mourad N066). */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });
  const numero = (new URL(req.url).searchParams.get("numero") ?? "").slice(0, 60);
  const { data } = await (await clientSession()).rpc("gestion_facture_skanecom", { p_boutique_id: boutique.boutique_id, p_numero: numero });
  return rendreDocument(data as { chemin: string; nom: string } | null);
}
