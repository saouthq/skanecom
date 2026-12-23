import { acces } from "@/lib/console/session";
import { boutiqueDe } from "@/lib/console/equipe-serveur";

/* « Continuer » (Nouvelle boutique, étape 1) : cet identifiant est-il déjà celui d'une boutique ? Le dire
   là, et pas à la cinquième étape (alpha, 23/12). */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const a = await acces();
  if (a.etat !== "ok") return Response.json({ ok: false }, { status: 403 });
  const slug = (new URL(req.url).searchParams.get("slug") ?? "").trim().toLowerCase();
  const prise = /^[a-z0-9][a-z0-9-]{0,47}$/.test(slug) ? await boutiqueDe(slug) : null;
  return Response.json({ ok: true, prise: prise ? prise.nom : null }, { headers: { "cache-control": "no-store" } });
}
