import { avecCachePublic } from "@/lib/cache-public";
import { adresseReferencable } from "@/lib/seo";
import { adresseHote, hoteSite } from "@/lib/site";

/* robots.txt du site public de SkanEcom : tout est à lire, sauf la route de la demande ; l'aperçu
   (NEXT_PUBLIC_SANS_INDEX, adresse workers.dev) ne se laisse pas référencer. */
export const revalidate = 3600;

export function GET() {
  const hote = hoteSite();
  const ouvert = Boolean(hote) && adresseReferencable(hote);
  const lignes = ouvert
    ? ["User-agent: *", "Allow: /", "Disallow: /demander", "", `Sitemap: ${adresseHote(hote)}/sitemap.xml`]
    : ["User-agent: *", "Disallow: /"];
  return new Response(lignes.join("\n") + "\n", { headers: avecCachePublic("public, max-age=3600", { "content-type": "text/plain; charset=utf-8" }) });
}
