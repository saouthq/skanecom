import { chargeCadre } from "@/lib/boutique";
import { memeOrigine } from "@/lib/origine";
import { clientService } from "@/lib/console/service";
import { ipDuVisiteur, turnstileActif, verifierTurnstile } from "@/lib/turnstile";

/* Avant de demander un code par e-mail (components/Connexion.tsx), la vitrine
   annonce l'adresse, comme elle annonce un numéro avant un SMS (/code-sms).
   Avec les clés Turnstile de la plateforme, le visiteur est vérifié ici :
   refusé, il le sait (403) ; l'annonce garde qu'il l'a été, et le crochet des
   e-mails n'envoie aucun code de connexion pour une adresse non annoncée ou
   non vérifiée — un robot qui appelle Supabase Auth en direct n'obtient rien
   (migration …_turnstile_courriel). Sans clés : l'annonce ne sert à rien, le
   code part comme avant. La base n'en garde qu'une empreinte, un quart d'heure. */

export const dynamic = "force-dynamic";

const reponse = () => new Response(null, { status: 204, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return new Response(null, { status: 403 });
  const { boutique } = await params;
  const corps = (await req.json().catch(() => null)) as { email?: unknown; turnstile?: unknown } | null;
  const email = typeof corps?.email === "string" ? corps.email.trim().slice(0, 320) : "";
  const actif = turnstileActif();
  // Sans anti-robots, rien à garder : le crochet ne lit pas l'annonce.
  if (!email || !actif) return reponse();
  if (!(await verifierTurnstile(corps?.turnstile, ipDuVisiteur(req)))) {
    return Response.json({ raison: "robot" }, { status: 403, headers: { "cache-control": "private, no-store" } });
  }
  try {
    const cadre = await chargeCadre(boutique);
    if (cadre) await clientService().rpc("vitrine_annoncer_courriel", { p_boutique_id: cadre.boutique.id, p_email: email, p_verifiee: true });
  } catch { /* l'annonce n'a pas pu s'écrire : le crochet refusera, le client redemande son code */ }
  return reponse();
}
