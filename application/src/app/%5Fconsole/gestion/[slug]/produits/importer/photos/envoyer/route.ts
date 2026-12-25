import { photosParLaBoutique, recevoirPhoto, refusEnvoi } from "@/lib/console/photos-import-serveur";

/* Une photo d'un envoi en lot, déposée par la boutique (lib/console/photos-import-serveur.ts). */
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return photosParLaBoutique(req, (await params).slug, (porte) => recevoirPhoto(req, porte), refusEnvoi);
}
