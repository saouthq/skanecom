import { chargeCadre } from "@/lib/boutique";
import { cleIndexNow } from "@/lib/indexnow";
import { indexable } from "@/lib/seo";
import { avecCachePublic } from "@/lib/cache-public";

/* ============================================================================
   LA CLÉ INDEXNOW de CHAQUE boutique, sur son propre domaine (/indexnow.txt) :
   la preuve, pour Bing et les autres moteurs du protocole, que les annonces
   de la tâche de l'heure (lib/indexnow.ts) viennent bien de ce site — chaque
   annonce la désigne (keyLocation). Elle est dérivée d'un secret du serveur :
   la même à chaque lecture, rien en base.

   Une boutique qui ne se référence pas (démonstration, aperçu d'un brouillon,
   workers.dev, environnement d'essai, sans domaine) n'en a pas : 404.
   ========================================================================== */
export const revalidate = 3600;

export async function GET(_: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  const cle = cadre?.boutique.hote_principal && indexable(cadre) ? await cleIndexNow(cadre.boutique.id) : null;
  if (!cle) return new Response("", { status: 404 });
  return new Response(cle, { headers: avecCachePublic("public, max-age=86400", { "content-type": "text/plain; charset=utf-8" }) });
}
