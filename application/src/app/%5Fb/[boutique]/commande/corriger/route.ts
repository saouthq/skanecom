import { chargeCadre } from "@/lib/boutique";
import { clientAcheteur } from "@/lib/supabase-acheteur";
import { clientService } from "@/lib/console/service";
import { memeOrigine } from "@/lib/origine";
import { cookies } from "next/headers";
import { COOKIE_COMMANDE } from "@/lib/commande";
import { ADRESSE_VIDE, CHAMPS_VIDES, type ReponseCorrection } from "@/lib/correction";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { enFond } from "@/lib/gestion/skanfact";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";
import { tourNotifications } from "@/lib/notifications";

/* ============================================================================
   CORRIGER SA COMMANDE — le nom, le téléphone, l'adresse et qui reçoit, tant
   que la boutique n'a pas confirmé (public.corriger_ma_commande). « simuler » rend le nouveau total
   sans rien écrire ; sinon, enregistrée au total que le client a accepté.

   Avec un téléphone (le suivi sans compte), la base vérifie le numéro et le
   téléphone, compte les essais manqués et n'enregistre qu'une demande : la
   boutique l'applique après avoir rappelé (public.corriger_commande_suivie,
   réservée au serveur ; la commande d'un compte y est refusée) ; « passee » (la
   page qui suit la commande), le jeton que garde le navigateur qui l'a
   passée (public.corriger_commande_passee) ; sinon, la session.
   ========================================================================== */

export const dynamic = "force-dynamic";

const reponse = (corps: ReponseCorrection, statut = 200) =>
  Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, raison: "erreur" }, 403);
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  const corps = (await req.json().catch(() => null)) as { numero?: unknown; telephone?: unknown; passee?: unknown; champs?: Record<string, unknown>; simuler?: unknown; total?: unknown } | null;
  if (!cadre || typeof corps?.numero !== "string") return reponse({ ok: false, raison: "introuvable" }, 404);

  // L'adresse, toujours ; le téléphone, celui qui reçoit, le carnet et « à livrer », seulement s'ils sont écrits (absents, ils ne changent pas).
  const champs = Object.fromEntries(
    [...Object.keys(CHAMPS_VIDES), "carnet", "mode"].flatMap((k) =>
      typeof corps.champs?.[k] === "string" ? [[k, String(corps.champs[k]).slice(0, 220)]] : k in ADRESSE_VIDE ? [[k, ""]] : []),
  );
  const [numeroPasse, jeton] = corps.passee === true ? ((await cookies()).get(COOKIE_COMMANDE)?.value ?? "").split(".") : [];
  if (corps.passee === true && numeroPasse !== corps.numero) return reponse({ ok: false, raison: "introuvable" }, 404);
  const commun = {
    p_boutique_id: cadre.boutique.id, p_numero: corps.numero.slice(0, 40), p_champs: champs,
    p_simuler: corps.simuler !== false, p_total_attendu: typeof corps.total === "number" && Number.isSafeInteger(corps.total) ? corps.total : null,
  };
  const { data, error } = typeof corps.telephone === "string"
    ? await clientService().rpc("corriger_commande_suivie", { ...commun, p_telephone: corps.telephone.slice(0, 20) })
    : corps.passee === true ? await clientService().rpc("corriger_commande_passee", { ...commun, p_jeton: jeton ?? "" })
    : await (await clientAcheteur()).rpc("corriger_ma_commande", commun);
  if (error) {
    if (error.hint === "essais") return reponse({ ok: false, raison: "essais" }, 429);
    // Sans session (ou expirée), la base refuse la fonction elle-même.
    if (error.code === "42501") return reponse({ ok: false, raison: "anonyme" }, 401);
    console.error(`corriger la commande (${cadre.boutique.slug}) : ${error.code} ${error.message}`);
    return reponse({ ok: false, raison: "erreur" }, 500);
  }
  const res = data as ReponseCorrection;
  // L'équipe l'apprend par e-mail et sur son téléphone, si elle les reçoit : en fond.
  if (res.ok && res.enregistree && !res.inchangee) {
    enFond(envoyerCourrielsCommandes(cadre.boutique.id));
    enFond(envoyerMessagesCommandes(cadre.boutique.id));
    if (res.demande) enFond(tourNotifications(cadre.boutique.id));
  }
  return reponse(res);
}
