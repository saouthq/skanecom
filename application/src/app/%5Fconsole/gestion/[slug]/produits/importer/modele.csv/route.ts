import { reponseModele } from "@/lib/console/import-ecran";
import { parLaBoutique } from "@/lib/console/import-serveur";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return parLaBoutique(req, (await params).slug, async () => reponseModele());
}
