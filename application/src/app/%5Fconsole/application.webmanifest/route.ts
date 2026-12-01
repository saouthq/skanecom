import { manifesteConsole } from "@/lib/gestion/application";

/* Le manifeste de l'application de la console (lib/gestion/application.ts). Rien de personnel :
   la porte des boutiques ne le sert pas (404, src/proxy.ts). */

export function GET() {
  return new Response(JSON.stringify(manifesteConsole()), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "no-cache" },
  });
}
