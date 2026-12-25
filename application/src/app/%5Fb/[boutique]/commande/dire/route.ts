import { chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { enFond } from "@/lib/en-fond";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";
import { tourNotifications } from "@/lib/notifications";
import { memeOrigine } from "@/lib/origine";
import { clientAcheteur } from "@/lib/supabase-acheteur";

/* ============================================================================
   DIRE QUELQUE CHOSE DE SA COMMANDE — « la boutique tarde », « je ne l'ai pas
   reçue », « elle tarde », « échanger une pièce », ou un simple message
   (public.demander_a_la_boutique). La boutique le voit sur la commande et dans « Aujourd'hui » ; son e-mail et sa
   notification partent aussitôt. `retirer` : il change d'avis, sa demande se ferme et la boutique le lit
   (clients N082). Écrit sans se connecter, la voie se dit partout, et le client peut en être prévenu
   (réglage commande.prevenir_demande, …_la_voie_se_dit_partout).

   Comme la correction d'une adresse : avec un téléphone (le suivi sans
   compte), le numéro et le téléphone font foi, et la base compte les essais
   manqués (public.demander_suivie, réservée au serveur) ; sans, la session.
   ========================================================================== */

export const dynamic = "force-dynamic";

const reponse = (corps: { ok: boolean; raison?: string }, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, raison: "erreur" }, 403);
  const cadre = await chargeCadre((await params).boutique);
  const c = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!cadre || typeof c?.numero !== "string") return reponse({ ok: false, raison: "introuvable" }, 404);

  const id = (x: unknown) => (typeof x === "string" && ID.test(x) ? x : null);
  const quantite = Number(c.quantite);
  const commun = {
    p_boutique_id: cadre.boutique.id, p_numero: c.numero.slice(0, 40),
    p_champs: {
      ...(c.retirer === true ? { retirer: true } : {}),
      genre: ["relance", "non_recue", "retard", "plus_voulue", "echange", "message", ...(c.retirer === true ? ["a_annuler", "a_corriger"] : [])].includes(String(c.genre)) ? String(c.genre) : "", message: typeof c.message === "string" ? c.message.slice(0, 500) : "",
      ligne_id: id(c.ligne_id), variante_id: id(c.variante_id), quantite: Number.isInteger(quantite) && quantite > 0 && quantite < 1000 ? quantite : 1,
    },
  };
  const { data, error } = typeof c.telephone === "string"
    ? await clientService().rpc("demander_suivie", { ...commun, p_telephone: c.telephone.slice(0, 20) })
    : await (await clientAcheteur()).rpc("demander_a_la_boutique", commun);
  if (error) {
    if (error.hint === "essais") return reponse({ ok: false, raison: "essais" }, 429);
    // Sans session (ou expirée), la base refuse la fonction elle-même.
    if (error.code === "42501") return reponse({ ok: false, raison: "anonyme" }, 401);
    console.error(`dire quelque chose d'une commande (${cadre.boutique.slug}) : ${error.code} ${error.message}`);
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
