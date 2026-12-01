import { ICONES_APPLICATION } from "@/lib/gestion/icones-application";

/* Les icônes de l'application du backoffice : ?t=192, 512, masque (Android, bords rognés) ou apple. */

export function GET(req: Request) {
  const icone = ICONES_APPLICATION[new URL(req.url).searchParams.get("t") ?? "192"];
  if (!icone) return new Response(null, { status: 404 });
  const octets = Uint8Array.from(atob(icone.png), (c) => c.charCodeAt(0));
  return new Response(octets, { headers: { "content-type": "image/png", "cache-control": "public, max-age=604800" } });
}
