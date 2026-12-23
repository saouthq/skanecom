import { parLaBoutique, telechargerRefusees } from "@/lib/console/import-serveur";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return parLaBoutique(req, slug, (porte) => telechargerRefusees(porte, id));
}
