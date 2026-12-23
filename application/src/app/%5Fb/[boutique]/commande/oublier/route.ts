import { cookies } from "next/headers";
import { COOKIE_COMMANDE } from "@/lib/commande";
import { memeOrigine } from "@/lib/origine";

/* « Se déconnecter », sur un ordinateur partagé : la page de fin de commande, elle, montrait encore le nom,
   l'adresse et le téléphone à qui la rouvrait (testeurs du 23/12, N026) — elle se lit avec ce cookie, pas avec
   la session. On l'efface ici : HttpOnly, la page ne le peut pas elle-même. */

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response(null, { status: 403 });
  (await cookies()).set(COOKIE_COMMANDE, "", { httpOnly: true, sameSite: "lax", secure: (req.headers.get("origin") ?? "").startsWith("https:"), path: "/commande", maxAge: 0 });
  return new Response(null, { status: 204, headers: { "cache-control": "private, no-store" } });
}
