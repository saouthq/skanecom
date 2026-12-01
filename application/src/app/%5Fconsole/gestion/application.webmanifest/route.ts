import { accesEquipe } from "@/lib/console/session";
import { manifeste } from "@/lib/gestion/application";

/* Le manifeste de l'application du backoffice (lib/gestion/application.ts). Demandé avec la session
   (crossorigin="use-credentials") : un membre de la boutique nommée (?b=) reçoit le sien, au nom de sa
   boutique ; tout autre, le manifeste commun — on ne dit pas le nom d'une boutique à qui n'en est pas. */

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("b") ?? "";
  let boutique: { slug: string; nom: string } | null = null;
  if (/^[a-z0-9-]{1,48}$/.test(slug)) {
    const a = await accesEquipe();
    if (a.etat === "ok" || a.etat === "aal1") boutique = a.boutiques.find((b) => b.slug === slug) ?? null;
  }
  return new Response(JSON.stringify(manifeste(boutique)), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "private, no-store" },
  });
}
