import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { ecriture, vers } from "@/lib/console/http";
import { photosParLaConsole, retirerEnvoi } from "@/lib/console/photos-import-serveur";

/* C5 · Retirer un envoi de photos entier (public.console_retirer_lot_photos, tracé). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const boutique = await boutiqueDe(slug);
    return boutique ? retirerEnvoi(photosParLaConsole(slug, user.id, boutique.id, ip), formulaire) : vers("/");
  });
}
