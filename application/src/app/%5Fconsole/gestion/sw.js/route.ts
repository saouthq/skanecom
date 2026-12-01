import { SERVICE_WORKER } from "@/lib/gestion/application";

/* Le service worker du backoffice (lib/gestion/application.ts) : sa portée est /gestion/. */

export function GET() {
  return new Response(SERVICE_WORKER, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } });
}
