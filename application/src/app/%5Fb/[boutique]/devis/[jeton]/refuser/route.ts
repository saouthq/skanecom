import { chargeCadre } from "@/lib/boutique";
import { memeOrigine } from "@/lib/origine";
import { raisonDe } from "@/lib/commande";
import { clientService } from "@/lib/console/service";
import { tourCourrielsEquipe } from "@/lib/courriels/equipe";
import { JETON_DEVIS, STATUTS_LIEN } from "@/lib/devis-lien";
import { enFond } from "@/lib/gestion/skanfact";
import { t } from "@/lib/i18n";

/* Refuser un devis par son lien, avec ou sans raison : la boutique la lit (public.devis_lien_refuser). */

export const dynamic = "force-dynamic";

const reponse = (corps: { ok: boolean; message?: string }, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string; jeton: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, message: "Origine refusée" }, 403);
  const { boutique, jeton } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre || !JETON_DEVIS.test(jeton)) return reponse({ ok: false, message: t.devis.indisponible }, 404);
  const corps = (await req.json().catch(() => null)) as { motif?: unknown } | null;
  const { error } = await clientService().rpc("devis_lien_refuser", {
    p_boutique_id: cadre.boutique.id, p_jeton: jeton, p_motif: typeof corps?.motif === "string" ? corps.motif.trim() || null : null,
  });
  if (error) {
    const raison = raisonDe(error.hint);
    if (raison === "inconnue" && error.hint !== "motif") {
      console.error(`devis_lien_refuser (${boutique}) : ${error.code} ${error.message}`);
      return reponse({ ok: false, message: t.lienDevis.erreur }, 500);
    }
    return reponse({ ok: false, message: error.message }, STATUTS_LIEN[raison] ?? 422);
  }
  enFond(tourCourrielsEquipe(cadre.boutique.id));
  return reponse({ ok: true });
}
