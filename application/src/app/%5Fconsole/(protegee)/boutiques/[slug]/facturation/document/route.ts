import { acces } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { ipDe, vers } from "@/lib/console/http";
import { rendreDocument } from "@/lib/assistance-serveur";

/* Le PDF joint à une facture SkanEcom (…/facturation/document?numero=…), relu par la console : ce que le commerçant a. */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await acces();
  if (a.etat === "anonyme") return vers("/connexion");
  if (a.etat === "refuse") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const b = await boutiqueDe(slug);
  if (!b) return rendreDocument(null);
  const numero = (new URL(req.url).searchParams.get("numero") ?? "").slice(0, 60);
  const { data } = await clientService(ipDe(req)).rpc("console_facture_jointe", { p_acteur: a.user.id, p_boutique_id: b.id, p_numero: numero });
  return rendreDocument(data as { chemin: string; nom: string } | null);
}
