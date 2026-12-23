import { chargeCadre } from "@/lib/boutique";
import { raisonDe } from "@/lib/commande";
import { clientService } from "@/lib/console/service";
import { JETON_DEVIS, STATUTS_LIEN } from "@/lib/devis-lien";
import { t } from "@/lib/i18n";

/* Les frais et le total d'un devis pour un gouvernorat, quand la boutique ne les a pas fixés (public.devis_lien_chiffrer). */

export const dynamic = "force-dynamic";

const reponse = (corps: unknown, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string; jeton: string }> }) {
  const { boutique, jeton } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre || !JETON_DEVIS.test(jeton)) return reponse({ ok: false, message: t.devis.indisponible }, 404);
  const corps = (await req.json().catch(() => null)) as { gouvernorat?: unknown; mode?: unknown } | null;
  const { data, error } = await clientService().rpc("devis_lien_chiffrer", {
    p_boutique_id: cadre.boutique.id, p_jeton: jeton, p_gouvernorat: typeof corps?.gouvernorat === "string" ? corps.gouvernorat : null, p_mode: corps?.mode === "retrait" ? "retrait" : "domicile",
  });
  if (error) {
    const raison = raisonDe(error.hint);
    if (raison === "inconnue") console.error(`devis_lien_chiffrer (${boutique}) : ${error.code} ${error.message}`);
    return reponse({ ok: false, message: raison === "inconnue" ? t.lienDevis.erreur : error.message }, STATUTS_LIEN[raison] ?? (raison === "inconnue" ? 500 : 422));
  }
  return reponse({ ok: true, ...(data as object) });
}
