import { accesEquipe, clientSession } from "@/lib/console/session";
import { memeOrigine } from "@/lib/console/http";
import { tourNotifications } from "@/lib/notifications";

/* ============================================================================
   SES APPAREILS PRÉVENUS (« Mon compte ») — allumer celui-ci, en oublier un,
   lui envoyer un essai. La base revérifie tout : membre pour de vrai, son
   appareil à soi, l'adresse d'un service de navigateur (…_notifications).
   ========================================================================== */

export const dynamic = "force-dynamic";

const dire = (statut: number, corps: Record<string, unknown>) => new Response(JSON.stringify(corps), { status: statut, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const mot = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return dire(403, { ok: false });
  const { slug } = await params;
  const a = await accesEquipe();
  const boutique = a.etat === "ok" ? a.boutiques.find((b) => b.slug === slug) : undefined;
  if (!boutique) return dire(a.etat === "ok" ? 404 : 401, { ok: false, message: "Votre session a expiré : reconnectez-vous." });
  const c = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const sb = await clientSession();
  const id = boutique.boutique_id;

  if (c.geste === "allumer") {
    const { error } = await sb.rpc("gestion_prevenir_appareil", { p_boutique_id: id, p_endpoint: mot(c.endpoint, 1000), p_p256dh: mot(c.p256dh, 100), p_auth: mot(c.auth, 40), p_nom: mot(c.nom, 60) });
    if (error) return dire(422, { ok: false, message: error.hint === "appareil" ? "Ce navigateur ne sait pas recevoir nos notifications." : "Cela n'a pas pu être enregistré." });
  } else if (c.geste === "oublier") {
    const { error } = await sb.rpc("gestion_oublier_appareil", { p_boutique_id: id, p_id: mot(c.id, 36) });
    if (error) return dire(422, { ok: false, message: "Cet appareil n'a pas pu être retiré." });
  } else if (c.geste === "essayer") {
    const { data, error } = await sb.rpc("gestion_essayer_appareil", { p_boutique_id: id, p_id: mot(c.id, 36) });
    if (error) return dire(422, { ok: false, message: "Cet appareil n'est plus dans la liste." });
    if (data === false) return dire(429, { ok: false, message: "Un essai vient de partir : attendez une demi-minute." });
    await tourNotifications(id);
  } else return dire(400, { ok: false });
  const { data: etat } = await sb.rpc("gestion_mes_appareils", { p_boutique_id: id });
  return dire(200, { ok: true, etat });
}
