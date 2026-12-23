import { cookies } from "next/headers";
import { chargeCadre } from "@/lib/boutique";
import { memeOrigine } from "@/lib/origine";
import { COOKIE_COMMANDE, raisonDe, type Raison } from "@/lib/commande";
import { clientService } from "@/lib/console/service";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { JETON_DEVIS, STATUTS_LIEN } from "@/lib/devis-lien";
import { empreinteVisiteur } from "@/lib/empreinte";
import { enFond } from "@/lib/gestion/skanfact";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";
import { ouvrirPourCommande, regleAEcheance } from "@/lib/paiement/commande";
import { ipDuVisiteur, verifierTurnstile } from "@/lib/turnstile";
import { t } from "@/lib/i18n";

/* ============================================================================
   ACCEPTER UN DEVIS PAR SON LIEN — sans compte : le jeton dit quel devis, la
   base refait tout le reste (public.devis_lien_accepter : les prix du devis, le
   stock, les règles d'une commande). Les mêmes gardes que le tunnel : même
   origine, Turnstile, un passage qui compte les commandes d'un visiteur.
   Une commande naît, même s'il manque des pièces : la boutique s'est engagée,
   elle attendra ce qui doit arriver (…_devis_pieces_a_venir).
   ========================================================================== */

export const dynamic = "force-dynamic";

type Reponse = { ok: true; payer?: string } | { ok: false; raison: Raison; message: string };
const reponse = (corps: Reponse, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string; jeton: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, raison: "inconnue", message: "Origine refusée" }, 403);
  const { boutique, jeton } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre || !JETON_DEVIS.test(jeton)) return reponse({ ok: false, raison: "devis", message: t.devis.indisponible }, 404);
  const corps = (await req.json().catch(() => null)) as { cle?: unknown; contact?: unknown; livraison?: unknown; total?: unknown; turnstile?: unknown } | null;
  if (!corps || typeof corps.cle !== "string") return reponse({ ok: false, raison: "panier", message: t.lienDevis.erreur }, 400);
  if (!(await verifierTurnstile(corps.turnstile, ipDuVisiteur(req)))) return reponse({ ok: false, raison: "robot", message: t.commande.robot }, 422);

  const service = clientService();
  const { data: passage, error: refus } = await service.rpc("commande_passage", { p_boutique_id: cadre.boutique.id, p_empreinte: await empreinteVisiteur(req, "commande") });
  if (refus || typeof passage !== "string") {
    console.error(`commande_passage (${boutique}) : ${refus?.code ?? ""} ${refus?.message ?? "passage absent"}`);
    return reponse({ ok: false, raison: "inconnue", message: t.lienDevis.erreur }, 500);
  }
  const { data, error } = await service.rpc("devis_lien_accepter", {
    p_boutique_id: cadre.boutique.id, p_jeton: jeton, p_cle: corps.cle, p_contact: corps.contact ?? {}, p_livraison: corps.livraison ?? {},
    p_total_attendu_millimes: typeof corps.total === "number" ? Math.round(corps.total) : null, p_passage: passage,
  });
  if (error) {
    const raison = raisonDe(error.hint);
    if (raison === "inconnue") {
      // (jamais le jeton au journal : il ouvre le devis)
      console.error(`devis_lien_accepter (${boutique}) : ${error.code} ${error.message}`);
      return reponse({ ok: false, raison, message: t.lienDevis.erreur }, 500);
    }
    return reponse({ ok: false, raison, message: error.message }, STATUTS_LIEN[raison] ?? 422);
  }
  const r = data as { numero: string; jeton: string; rejouee?: boolean };
  if (!r.rejouee) {
    enFond(envoyerCourrielsCommandes(cadre.boutique.id));
    enFond(envoyerMessagesCommandes(cadre.boutique.id));
  }
  const origine = req.headers.get("origin") ?? new URL(req.url).origin;
  (await cookies()).set(COOKIE_COMMANDE, `${r.numero}.${r.jeton}.devis`, {
    httpOnly: true, sameSite: "lax", secure: origine.startsWith("https:"), path: "/commande", maxAge: 60 * 60 * 24 * 30,
  });
  // Une boutique sans paiement à la livraison ouvre le paiement en ligne, comme le tunnel ; pas à qui règle à échéance.
  if (cadre.konnectActif && !cadre.livraison.cod && !(await regleAEcheance(cadre.boutique.id, r.numero, r.jeton))) {
    const o = await ouvrirPourCommande({ boutiqueId: cadre.boutique.id, nomBoutique: cadre.boutique.nom, numero: r.numero, jeton: r.jeton, origine });
    if (o.ok) return reponse({ ok: true, payer: o.adresse });
  }
  return reponse({ ok: true });
}
