import { SERVICE_WORKER_CONSOLE } from "@/lib/gestion/application";

/* Le service worker de la console (lib/gestion/application.ts) : sa portée est toute son adresse. */

export function GET() {
  return new Response(SERVICE_WORKER_CONSOLE, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } });
}
