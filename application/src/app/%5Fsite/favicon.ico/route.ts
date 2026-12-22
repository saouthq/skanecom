import { avecCachePublic } from "@/lib/cache-public";

/* L'icône d'onglet du site public : le « S » de SkanEcom, blanc sur l'encre. */
const ICONE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#14131A"/><text x="16" y="23" text-anchor="middle" font-family="system-ui,sans-serif" font-size="20" font-weight="700" fill="#FFFFFF">S</text></svg>`;

export function GET() {
  return new Response(ICONE, { headers: avecCachePublic("public, max-age=86400", { "content-type": "image/svg+xml" }) });
}
