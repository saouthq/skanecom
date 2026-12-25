import { supabase } from "@/lib/supabase";
import { clientService } from "@/lib/console/service";
import { chargeCadre } from "@/lib/boutique";
import { empreinteVisiteur } from "@/lib/empreinte";
import { memeOrigine } from "@/lib/origine";
import type { LigneDuJour } from "@/lib/panier-contrat";
import type { Manque, ReponseManques } from "@/lib/panier-manques";
import type { StocksFrais } from "@/lib/stock-frais";

/* Le stock de maintenant, jamais gardé en cache.

   GET  /stock?p=<produit>,<produit>… : ce que la vitrine montre des pièces de
        la page (lib/stock-frais.ts) — la page, elle, est gardée cinq minutes.
   POST /stock { lignes } : ce qui manque au panier (lib/panier-manques.ts),
        et le prix public du jour de chaque ligne.
        Le vrai stock n'est dit qu'à qui en demande trop, et compté par
        visiteur : c'est pourquoi l'appel passe par le serveur
        (public.panier_du_jour, qui lit public.panier_stock). */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Contexte = { params: Promise<{ boutique: string }> };

const reponse = (corps: unknown, statut = 200) =>
  Response.json(corps, { status: statut, headers: { "cache-control": "private, no-store" } });

export async function GET(req: Request, { params }: Contexte) {
  // Le segment porte la boutique, et le jeton d'un aperçu de brouillon après « ~ ».
  const slug = (await params).boutique.split("~")[0];
  const produits = (new URL(req.url).searchParams.get("p") ?? "").split(",").filter((p) => UUID.test(p)).slice(0, 60);
  if (produits.length === 0) return reponse({ produits: {} satisfies StocksFrais });
  const { data, error } = await supabase.rpc("stock_vitrine", { p_slug: slug, p_produits: produits });
  if (error) {
    console.error(`stock_vitrine (${slug}) : ${error.code} ${error.message}`);
    return reponse({ ok: false }, 503);
  }
  return reponse({ produits: (data ?? {}) as StocksFrais });
}

export async function POST(req: Request, { params }: Contexte) {
  if (!memeOrigine(req)) return reponse({ ok: false } satisfies ReponseManques, 403);
  const cadre = await chargeCadre((await params).boutique);
  const corps = (await req.json().catch(() => null)) as { lignes?: unknown } | null;
  if (!cadre || !Array.isArray(corps?.lignes)) return reponse({ ok: false } satisfies ReponseManques, 404);
  const { data, error } = await clientService().rpc("panier_du_jour", {
    p_boutique_id: cadre.boutique.id, p_lignes: corps.lignes, p_empreinte: await empreinteVisiteur(req, "stock"),
  });
  if (error) {
    if (error.hint !== "panier") console.error(`panier_du_jour (${cadre.boutique.slug}) : ${error.code} ${error.message}`);
    return reponse({ ok: false } satisfies ReponseManques, error.hint === "panier" ? 422 : 503);
  }
  return reponse({ ok: true, ...(data as { manques: Manque[]; prix: LigneDuJour[] }) } satisfies ReponseManques);
}
