import { accesEquipe, clientSession } from "@/lib/console/session";
import { memeOrigine } from "@/lib/console/http";
import { lireEchange, messageEchange, type ChiffreEchange } from "@/lib/gestion/echange";
import { PEUT_SAISIR } from "@/lib/gestion/saisie";
import { envoyerApres } from "@/lib/gestion/skanfact";

/* ============================================================================
   ÉCHANGER UNE PIÈCE — la fiche d'une commande livrée (EchangeClient.tsx)
   envoie ce qui revient et ce qui est donné à la place : « simuler » rend
   l'écart de prix sans rien écrire ; sinon, enregistré à l'écart vu
   (public.gestion_echanger : le retour, la commande d'échange qui réserve la
   nouvelle pièce, l'argent). Réponse JSON, toujours.
   ========================================================================== */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; numero: string }> }) {
  const repond = (corps: unknown, status = 200) => Response.json(corps, { status, headers: { "cache-control": "no-store" } });
  if (!memeOrigine(req)) return repond({ ok: false, message: "Origine refusée." }, 403);
  const { slug, numero } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return repond({ ok: false, message: "Votre session a expiré : reconnectez-vous, puis recommencez." }, 401);
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return repond({ ok: false, message: "Boutique introuvable." }, 404);
  if (!PEUT_SAISIR.includes(boutique.role)) return repond({ ok: false, message: messageEchange("role", "") }, 403);

  const envoi = lireEchange(await req.json().catch(() => null));
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_echanger", { p_boutique_id: boutique.boutique_id, p_numero: decodeURIComponent(numero), ...envoi });
  if (error) return repond({ ok: false, indice: error.hint, message: messageEchange(error.hint, error.message) }, 422);
  const r = data as ChiffreEchange;
  // L'écart à facturer, l'avoir, l'e-mail au client : ce que l'échange a mis en file part tout de suite.
  if (r.enregistre) await envoyerApres(boutique.boutique_id, r.numero);
  return repond(r);
}
