import { photosParLaBoutique, retirerEnvoi } from "@/lib/console/photos-import-serveur";

/* Retirer un envoi de photos entier (public.gestion_retirer_lot_photos, tracé). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return photosParLaBoutique(req, (await params).slug, async (porte) => retirerEnvoi(porte, await req.formData()));
}
