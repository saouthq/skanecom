import { chargeCadre } from "@/lib/boutique";
import { memeOrigine } from "@/lib/origine";
import { clientService } from "@/lib/console/service";
import { ipDuVisiteur, turnstileActif, verifierTurnstile } from "@/lib/turnstile";
import { empreinteVisiteur } from "@/lib/empreinte";

/* Avant de demander un code par e-mail (components/Connexion.tsx), la vitrine
   annonce l'adresse, comme elle annonce un numéro avant un SMS (/code-sms).
   Le crochet des e-mails n'envoie aucun code de connexion pour une adresse
   qu'aucune vitrine n'a annoncée, et cinq au plus par adresse et par heure
   (audit de sécurité du 07/12, migration …_comptes_et_codes) : un robot qui
   appelle Supabase Auth en direct n'obtient rien. Avec les clés Turnstile de
   la plateforme, le visiteur est vérifié ici : refusé, il le sait (403) ;
   l'annonce garde qu'il l'a été, et le crochet refuse une annonce non
   vérifiée (migration …_turnstile_courriel). La base n'en garde qu'une
   empreinte, un quart d'heure. */

export const dynamic = "force-dynamic";

const reponse = () => new Response(null, { status: 204, headers: { "cache-control": "private, no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return new Response(null, { status: 403 });
  const { boutique } = await params;
  const corps = (await req.json().catch(() => null)) as { email?: unknown; turnstile?: unknown } | null;
  const email = typeof corps?.email === "string" ? corps.email.trim().slice(0, 320) : "";
  if (!email) return reponse();
  const actif = turnstileActif();
  if (actif && !(await verifierTurnstile(corps?.turnstile, ipDuVisiteur(req)))) {
    return Response.json({ raison: "robot" }, { status: 403, headers: { "cache-control": "private, no-store" } });
  }
  try {
    const cadre = await chargeCadre(boutique);
    if (cadre) {
      // Avec l'empreinte du visiteur (lib/empreinte.ts) : au plus compte.max_codes_par_visiteur annonces par
      // heure depuis une même connexion (…_codes_par_visiteur) ; au-delà, le client le lit, aucun code ne part.
      const { error } = await clientService().rpc("vitrine_annoncer_courriel", {
        p_boutique_id: cadre.boutique.id, p_email: email, p_verifiee: actif, p_empreinte: await empreinteVisiteur(req, "code-email"),
      });
      if (error?.hint === "essais") return Response.json({ raison: "essais" }, { status: 429, headers: { "cache-control": "private, no-store" } });
    }
  } catch { /* l'annonce n'a pas pu s'écrire : le crochet refusera, le client redemande son code */ }
  return reponse();
}
