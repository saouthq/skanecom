import { PAGE_HORS_LIGNE } from "@/lib/gestion/application";

/* L'écran « hors connexion » que le service worker garde (lib/gestion/application.ts). Rien de personnel. */

export function GET() {
  return new Response(PAGE_HORS_LIGNE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
}
