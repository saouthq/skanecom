import { PAGE_HORS_LIGNE_CONSOLE } from "@/lib/gestion/application";

/* L'écran « hors connexion » que le service worker de la console garde. Rien de personnel. */

export function GET() {
  return new Response(PAGE_HORS_LIGNE_CONSOLE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
}
