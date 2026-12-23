import { acces } from "@/lib/console/session";
import { vers } from "@/lib/console/http";
import { parLaConsole, telechargerRefusees } from "@/lib/console/import-serveur";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const [a, { slug, id }] = [await acces(), await params];
  if (a.etat !== "ok") return vers("/connexion");
  return parLaConsole(slug, a.user.id, null, (porte) => telechargerRefusees(porte, id));
}
