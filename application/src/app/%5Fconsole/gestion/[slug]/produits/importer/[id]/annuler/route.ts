import { annuler, parLaBoutique } from "@/lib/console/import-serveur";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return parLaBoutique(req, slug, (porte) => annuler(porte, id));
}
