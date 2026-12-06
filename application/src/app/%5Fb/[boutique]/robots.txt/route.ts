import { chargeCadre } from "@/lib/boutique";
import { ROBOTS_IA, assistantsAutorises } from "@/lib/seo";
import { avecCachePublic } from "@/lib/cache-public";

/* robots.txt de CHAQUE boutique, sur son propre domaine. Les robots des
   assistants (ChatGPT, Gemini, Claude, Perplexity…) y sont les bienvenus,
   comme tout robot, sauf si la boutique le refuse (Réglages → Référencement). */
export const revalidate = 3600;

export async function GET(_: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  const hote = cadre?.boutique.hote_principal;
  const lignes = ["User-agent: *", "Allow: /", "Disallow: /recherche", "Disallow: /filtrer"];
  if (cadre && !assistantsAutorises(cadre)) {
    lignes.push("", ...ROBOTS_IA.map((r) => `User-agent: ${r}`), "Disallow: /");
  }
  if (hote) lignes.push("", `Sitemap: https://${hote}/sitemap.xml`);
  return new Response(lignes.join("\n") + "\n", { headers: avecCachePublic("public, max-age=3600", { "content-type": "text/plain; charset=utf-8" }) });
}
