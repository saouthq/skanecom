import { ecriture } from "@/lib/console/http";
import { annuler, parLaConsole } from "@/lib/console/import-serveur";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return ecriture(req, ({ user, ip }) => parLaConsole(slug, user.id, ip, (porte) => annuler(porte, id)));
}
