import { cookies } from "next/headers";
import { chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { COOKIE_COMMANDE } from "@/lib/commande";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { enFond } from "@/lib/gestion/skanfact";
import { memeOrigine } from "@/lib/origine";

/* La page de fin de commande (components/GarderCommande.tsx) : un client connecté par SMS n'a pas donné
   d'e-mail ; il en laisse un, et la confirmation part. La commande est celle du cookie de la page
   (HttpOnly : le navigateur ne connaît pas son jeton) ; la base ne prend l'adresse qu'une fois
   (public.commande_donner_email). */

export const dynamic = "force-dynamic";

const reponse = (corps: { ok: boolean; raison?: string }, statut = 200) =>
  Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return reponse({ ok: false, raison: "erreur" }, 403);
  const cadre = await chargeCadre((await params).boutique);
  const [numero, jeton] = ((await cookies()).get(COOKIE_COMMANDE)?.value ?? "").split(".");
  const corps = (await req.json().catch(() => null)) as { email?: unknown } | null;
  if (!cadre || !numero || !jeton) return reponse({ ok: false, raison: "introuvable" }, 404);
  const { data, error } = await clientService().rpc("commande_donner_email", {
    p_boutique_id: cadre.boutique.id, p_numero: numero, p_jeton: jeton, p_email: typeof corps?.email === "string" ? corps.email.slice(0, 320) : "",
  });
  if (error) {
    console.error(`commande_donner_email (${cadre.boutique.slug}) : ${error.code} ${error.message}`);
    return reponse({ ok: false, raison: "erreur" }, 500);
  }
  const res = data as { ok: boolean; raison?: string };
  if (res.ok) enFond(envoyerCourrielsCommandes(cadre.boutique.id));
  return reponse(res, res.ok ? 200 : 422);
}
