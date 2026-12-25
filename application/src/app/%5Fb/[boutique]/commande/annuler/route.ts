import { chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { enFond } from "@/lib/en-fond";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";
import { tourNotifications } from "@/lib/notifications";
import { memeOrigine } from "@/lib/origine";

/* ============================================================================
   DEMANDER L'ANNULATION SANS COMPTE — depuis « Suivre ma commande » : la base
   vérifie le numéro et le téléphone, compte les essais manqués et enregistre
   une demande, que la boutique applique après avoir rappelé
   (public.annuler_suivie, réservée au serveur ; la commande d'un compte y est
   refusée). Avec un compte, la page appelle public.annuler_ma_commande avec la
   session du client. Mêmes règles :
   pas encore confirmée, rien de payé, et la boutique l'a permis ou laisse une
   relance un jour sans réponse.
   ========================================================================== */

export const dynamic = "force-dynamic";

const reponse = (corps: { ok: boolean; raison?: string }, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, raison: "erreur" }, 403);
  const cadre = await chargeCadre((await params).boutique);
  const c = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!cadre || typeof c?.numero !== "string" || typeof c.telephone !== "string") return reponse({ ok: false, raison: "introuvable" }, 404);
  const { data, error } = await clientService().rpc("annuler_suivie", { p_boutique_id: cadre.boutique.id, p_numero: c.numero.slice(0, 40), p_telephone: c.telephone.slice(0, 20) });
  if (error) {
    if (error.hint === "essais") return reponse({ ok: false, raison: "essais" }, 429);
    console.error(`annuler une commande suivie (${cadre.boutique.slug}) : ${error.code} ${error.message}`);
    return reponse({ ok: false, raison: "erreur" }, 500);
  }
  const r = data as { ok: boolean; raison?: string };
  if (r.ok) {
    enFond(envoyerCourrielsCommandes(cadre.boutique.id));
    enFond(envoyerMessagesCommandes(cadre.boutique.id));
    enFond(tourNotifications(cadre.boutique.id));
  }
  return reponse(r);
}
