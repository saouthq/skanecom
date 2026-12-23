import { avecCachePublic } from "@/lib/cache-public";
import { adresseHote, hoteSite } from "@/lib/site";

/* Le plan du site public de SkanEcom : l'accueil et la gestion. */
export const revalidate = 3600;

export function GET() {
  const hote = hoteSite();
  const base = hote ? adresseHote(hote) : "";
  const urls = ["/", "/gestion"].map((c) => `  <url><loc>${base}${c}</loc></url>\n`).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}</urlset>\n`;
  return new Response(xml, { headers: avecCachePublic("public, max-age=3600", { "content-type": "application/xml; charset=utf-8" }) });
}
