import { deposer, parLaBoutique } from "@/lib/console/import-serveur";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return parLaBoutique(req, (await params).slug, async (porte) => deposer(porte, await req.formData()));
}
