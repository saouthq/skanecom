import { chargeCadre } from "@/lib/boutique";
import { planDuSite, planMarques } from "@/lib/catalogue";
import { FILTRES_VIDES, cheminFiltres } from "@/lib/filtres";
import { urlFichier } from "@/lib/photos";
import { SEUIL_PAGE_FILTREE, echappeXml } from "@/lib/seo";
import { avecCachePublic } from "@/lib/cache-public";

/* Plan du site de CHAQUE boutique : accueil, catalogue, rayons, pages de la
   boutique, fiches — chaque fiche avec la date de sa dernière modification et
   sa photo (Google Images). */
export const revalidate = 3600;

export async function GET(_: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre?.boutique.hote_principal) return new Response("", { status: 404 });

  const racine = `https://${cadre.boutique.hote_principal}`;
  const [produits, marques] = await Promise.all([planDuSite(cadre.boutique.id), planMarques(cadre.boutique.id, SEUIL_PAGE_FILTREE)]);
  const fixes = [
    `${racine}/`,
    `${racine}/catalogue`,
    ...cadre.categories.map((c) => `${racine}/categorie/${c.slug}`),
    ...cadre.pages.map((p) => `${racine}/${p.slug}`),
    // Les pages de marque (« Perceuses STANLEY ») : seulement celles qui réunissent assez de produits.
    ...marques.map((m) => `${racine}${cheminFiltres(m.rayon ? `/categorie/${m.rayon}` : "/catalogue", { ...FILTRES_VIDES, options: { marque: [m.marque] } })}`),
  ];
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
    fixes.map((u) => `  <url><loc>${echappeXml(u)}</loc></url>`).join("\n") + "\n" +
    produits.map((p) =>
      `  <url><loc>${echappeXml(`${racine}/produit/${p.slug}`)}</loc><lastmod>${p.maj.slice(0, 10)}</lastmod>` +
      (p.image ? `<image:image><image:loc>${echappeXml(urlFichier(p.image))}</image:loc></image:image>` : "") +
      `</url>`).join("\n") +
    `\n</urlset>\n`;
  return new Response(xml, { headers: avecCachePublic("public, max-age=3600", { "content-type": "application/xml; charset=utf-8" }) });
}
