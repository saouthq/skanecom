import { ecriture } from "@/lib/console/http";
import { deposer, parLaConsole } from "@/lib/console/import-serveur";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return ecriture(req, ({ user, formulaire, ip }) => parLaConsole(slug, user.id, ip, (porte) => deposer(porte, formulaire)));
}
