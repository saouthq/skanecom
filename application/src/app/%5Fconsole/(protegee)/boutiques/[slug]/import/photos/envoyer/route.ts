import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { acces } from "@/lib/console/session";
import { ipDe, memeOrigine } from "@/lib/console/http";
import { photosParLaConsole, recevoirPhoto, refusEnvoi } from "@/lib/console/photos-import-serveur";

/* C5 · Une photo à l'import, déposée par SkanEcom (lib/console/photos-import-serveur.ts). */
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return refusEnvoi("origine refusée", 403);
  const a = await acces();
  if (a.etat !== "ok") return refusEnvoi("session à rouvrir", 401);
  const { slug } = await params;
  const boutique = await boutiqueDe(slug);
  if (!boutique) return refusEnvoi("boutique introuvable", 404);
  return recevoirPhoto(req, photosParLaConsole(slug, a.user.id, boutique.id, ipDe(req)));
}
