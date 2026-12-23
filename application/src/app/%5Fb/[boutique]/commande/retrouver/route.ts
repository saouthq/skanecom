import { cookies } from "next/headers";
import { chargeCadre } from "@/lib/boutique";
import { CLE_ENVOI, COOKIE_COMMANDE } from "@/lib/commande";
import { clientService } from "@/lib/console/service";
import { memeOrigine } from "@/lib/origine";

/* ============================================================================
   LA COMMANDE DONT LA RÉPONSE S'EST PERDUE — réseau coupé, page fermée pendant
   « Envoi de la commande » : au retour, le navigateur présente la clé de son
   envoi (128 bits au hasard, qu'il est seul à connaître). La base dit si une
   commande est passée avec elle dans les 24 heures (public.commande_envoyee) ;
   si oui, le même cookie que /commande/passer ouvre la page de fin.
   ========================================================================== */

export const dynamic = "force-dynamic";

const reponse = (corps: { ok: boolean; numero?: string }, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false }, 403);
  const cadre = await chargeCadre((await params).boutique);
  const c = (await req.json().catch(() => null)) as { cle?: unknown; express?: unknown } | null;
  if (!cadre || typeof c?.cle !== "string" || !CLE_ENVOI.test(c.cle)) return reponse({ ok: false }, 404);
  const { data, error } = await clientService().rpc("commande_envoyee", { p_boutique_id: cadre.boutique.id, p_cle: c.cle });
  if (error) {
    console.error(`retrouver une commande envoyée (${cadre.boutique.slug}) : ${error.code} ${error.message}`);
    return reponse({ ok: false }, 500);
  }
  const trouvee = data as { numero: string; jeton: string } | null;
  if (!trouvee) return reponse({ ok: false });
  (await cookies()).set(COOKIE_COMMANDE, `${trouvee.numero}.${trouvee.jeton}${c.express === true ? ".express" : ""}`, {
    httpOnly: true, sameSite: "lax", secure: (req.headers.get("origin") ?? "").startsWith("https:"), path: "/commande", maxAge: 60 * 60 * 24 * 30,
  });
  return reponse({ ok: true, numero: trouvee.numero });
}
