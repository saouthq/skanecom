import { chargeCadre } from "@/lib/boutique";
import { clientAcheteur } from "@/lib/supabase-acheteur";
import { clientService } from "@/lib/console/service";
import { memeOrigine } from "@/lib/origine";
import { ADRESSE_VIDE, type ReponseCorrection } from "@/lib/correction";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { enFond } from "@/lib/gestion/skanfact";

/* ============================================================================
   CORRIGER SA COMMANDE — le nom et l'adresse, tant que la boutique n'a pas
   confirmé (public.corriger_ma_commande). « simuler » rend le nouveau total
   sans rien écrire ; sinon, enregistrée au total que le client a accepté.

   Avec un téléphone (le suivi sans compte), c'est le numéro et le téléphone
   qui font foi, et la base compte les essais manqués
   (public.corriger_commande_suivie, réservée au serveur) ; sans, la session.
   ========================================================================== */

export const dynamic = "force-dynamic";

const reponse = (corps: ReponseCorrection, statut = 200) =>
  Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, raison: "erreur" }, 403);
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  const corps = (await req.json().catch(() => null)) as { numero?: unknown; telephone?: unknown; champs?: Record<string, unknown>; simuler?: unknown; total?: unknown } | null;
  if (!cadre || typeof corps?.numero !== "string") return reponse({ ok: false, raison: "introuvable" }, 404);

  const champs = Object.fromEntries(Object.keys(ADRESSE_VIDE).map((k) => [k, typeof corps.champs?.[k] === "string" ? String(corps.champs[k]).slice(0, 220) : ""]));
  const commun = {
    p_boutique_id: cadre.boutique.id, p_numero: corps.numero.slice(0, 40), p_champs: champs,
    p_simuler: corps.simuler !== false, p_total_attendu: typeof corps.total === "number" && Number.isSafeInteger(corps.total) ? corps.total : null,
  };
  const { data, error } = typeof corps.telephone === "string"
    ? await clientService().rpc("corriger_commande_suivie", { ...commun, p_telephone: corps.telephone.slice(0, 20) })
    : await (await clientAcheteur()).rpc("corriger_ma_commande", commun);
  if (error) {
    if (error.hint === "essais") return reponse({ ok: false, raison: "essais" }, 429);
    // Sans session (ou expirée), la base refuse la fonction elle-même.
    if (error.code === "42501") return reponse({ ok: false, raison: "anonyme" }, 401);
    console.error(`corriger la commande (${cadre.boutique.slug}) : ${error.code} ${error.message}`);
    return reponse({ ok: false, raison: "erreur" }, 500);
  }
  const res = data as ReponseCorrection;
  // L'équipe l'apprend par e-mail, si elle reçoit ceux des commandes : en fond.
  if (res.ok && res.enregistree && !res.inchangee) enFond(envoyerCourrielsCommandes(cadre.boutique.id));
  return reponse(res);
}
