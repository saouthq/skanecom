import type { SupabaseClient } from "@supabase/supabase-js";
import { accesEquipe, clientSession } from "@/lib/console/session";

/* Ce qu'un écran demande en cours de route (le catalogue d'un devis, le stock d'une ligne, un client cherché) :
   avec la session du membre, la base revérifie ses droits. Jamais gardé. */
const reponse = (corps: unknown, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function lecture(
  params: Promise<{ slug: string }>,
  lis: (sb: SupabaseClient, boutique: string) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>,
): Promise<Response> {
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return reponse({ erreur: "session" }, 401);
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return reponse({ erreur: "boutique" }, 404);
  const { data, error } = await lis(await clientSession(), boutique.boutique_id);
  return error ? reponse({ erreur: error.message }, error.code === "42501" ? 403 : 500) : reponse(data);
}
