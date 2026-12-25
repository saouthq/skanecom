import { accesEquipe, clientSession } from "@/lib/console/session";
import { memeOrigine } from "@/lib/console/http";
import { PEUT_SAISIR } from "@/lib/gestion/saisie";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";
import { enFond } from "@/lib/en-fond";

/* ============================================================================
   CORRIGER LE NOM OU LE TÉLÉPHONE D'UNE COMMANDE, et dire qui reçoit le colis
   si ce n'est pas qui l'a commandé — l'écran de la commande
   (ModifierContact.tsx) l'envoie, public.gestion_modifier_contact décide.
   Réponse JSON, toujours.
   ========================================================================== */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; numero: string }> }) {
  const repond = (corps: unknown, status = 200) => Response.json(corps, { status, headers: { "cache-control": "no-store" } });
  if (!memeOrigine(req)) return repond({ ok: false, raison: "origine" }, 403);
  const { slug, numero } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return repond({ ok: false, raison: "session" }, 401);
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return repond({ ok: false, raison: "introuvable" }, 404);
  // Ajouter un numéro qui manque, le magasin le peut ; en corriger un, la base le garde à qui confirme (Mourad N104).
  if (!PEUT_SAISIR.includes(boutique.role)) return repond({ ok: false, raison: "role" }, 403);

  const corps = (await req.json().catch(() => null)) as { contact?: Record<string, unknown> } | null;
  const champ = (k: string) => (typeof corps?.contact?.[k] === "string" ? String(corps.contact[k]).slice(0, 120) : "");
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_modifier_contact", {
    p_boutique_id: boutique.boutique_id, p_numero: decodeURIComponent(numero),
    p_contact: { nom: champ("nom"), telephone: champ("telephone"), recoit_nom: champ("recoit_nom"), recoit_telephone: champ("recoit_telephone") },
  });
  if (error) return repond({ ok: false, raison: error.hint === "role" ? "role" : "erreur" }, error.hint === "role" ? 403 : 500);
  // Le client l'apprend, si la boutique envoie ces messages : au bon numéro.
  const r = data as { ok: boolean; inchangee?: boolean } | null;
  if (r?.ok && !r.inchangee) {
    enFond(envoyerCourrielsCommandes(boutique.boutique_id));
    enFond(envoyerMessagesCommandes(boutique.boutique_id));
  }
  return repond(data);
}
