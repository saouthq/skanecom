import { cookies } from "next/headers";
import { chargeCadre } from "@/lib/boutique";
import { boutiqueNonServie } from "@/lib/boutique-non-servie";
import { CLE_ENVOI } from "@/lib/commande";
import { commandeEnvoyee, cookieDeCommande } from "@/lib/commande-envoyee";
import { memeOrigine } from "@/lib/origine";

/* ============================================================================
   LA COMMANDE DONT LA RÉPONSE S'EST PERDUE — réseau coupé, page fermée pendant
   « Envoi de la commande » : au retour, le navigateur présente la clé de son
   envoi (128 bits au hasard, qu'il est seul à connaître). La base dit si une
   commande est passée avec elle dans les 24 heures (public.commande_envoyee) ;
   si oui, le même cookie que /commande/passer ouvre la page de fin. Servie
   aussi quand la boutique a fermé entre-temps (lib/boutique-fermee.ts).
   ========================================================================== */

export const dynamic = "force-dynamic";

const reponse = (corps: { ok: boolean; numero?: string }, statut = 200) => Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false }, 403);
  const { boutique } = await params;
  const c = (await req.json().catch(() => null)) as { cle?: unknown; express?: unknown } | null;
  if (typeof c?.cle !== "string" || !CLE_ENVOI.test(c.cle)) return reponse({ ok: false }, 404);
  // Elle vient de fermer, et la façade ne le sait pas encore : « aucune commande » serait faux.
  const id = (await chargeCadre(boutique))?.boutique.id ?? (await boutiqueNonServie(boutique))?.id;
  const trouvee = id ? await commandeEnvoyee(id, c.cle) : "panne";
  if (trouvee === "panne") return reponse({ ok: false }, 500);
  if (!trouvee) return reponse({ ok: false });
  (await cookies()).set(cookieDeCommande(req, trouvee, c.express === true ? "express" : ""));
  return reponse({ ok: true, numero: trouvee.numero });
}
