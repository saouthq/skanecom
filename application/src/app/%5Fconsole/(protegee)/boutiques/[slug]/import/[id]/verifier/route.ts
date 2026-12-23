import { ecriture } from "@/lib/console/http";
import { parLaConsole, verifier } from "@/lib/console/import-serveur";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return ecriture(req, ({ user, formulaire, ip }) => parLaConsole(slug, user.id, ip, (porte) => verifier(porte, id, formulaire)));
}
