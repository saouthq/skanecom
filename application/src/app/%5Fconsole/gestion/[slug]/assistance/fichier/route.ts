import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { vers } from "@/lib/console/http";
import { rendreDocument } from "@/lib/assistance-serveur";

/* Un document joint à un ticket (…/assistance/fichier?ticket=12&message=…) :
   la base dit s'il est à qui le demande (public.gestion_ticket_fichier). */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });
  const u = new URL(req.url).searchParams;
  const numero = Number.parseInt(u.get("ticket") ?? "", 10) || 0, message = u.get("message") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(message)) return rendreDocument(null);
  const { data } = await (await clientSession()).rpc("gestion_ticket_fichier", { p_boutique_id: boutique.boutique_id, p_numero: numero, p_message: message });
  return rendreDocument(data as { chemin: string; nom: string } | null);
}
