import { signatureValide } from "@/lib/courriels/crochet";
import { clientService } from "@/lib/console/service";
import { envoyerSms } from "@/lib/sms/envoi";
import { turnstileActif } from "@/lib/turnstile";

/* ============================================================================
   LE CROCHET « SEND SMS » DE SUPABASE AUTH — Supabase confie le code et le
   numéro ; nous retrouvons la boutique qui l'a demandé (la vitrine annonce
   le numéro juste avant, /code-sms : public.console_boutique_du_sms), puis
   le SMS part à son nom (lib/sms/envoi.ts), compté à son mois. Signé par
   Supabase avec le même secret que le crochet des e-mails
   (COURRIELS_CROCHET_SECRET) : sans signature valide, rien ne part.
   Avec l'anti-robots (Turnstile) actif, un code dont l'annonce n'a pas été
   vérifiée — un robot qui appelle Supabase Auth en direct — ne part pas.
   ========================================================================== */

export const dynamic = "force-dynamic";

const erreur = (http_code: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code, message } }), {
    status: http_code,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export async function POST(req: Request) {
  const secret = process.env.COURRIELS_CROCHET_SECRET ?? "";
  if (!secret) return erreur(503, "Le crochet des SMS n'est pas configuré");
  const corps = await req.text();
  if (!(await signatureValide(secret, req.headers, corps))) return erreur(401, "Signature refusée");

  let evenement: { user?: { phone?: string }; sms?: { otp?: string } };
  try {
    evenement = JSON.parse(corps);
  } catch {
    return erreur(400, "Événement illisible");
  }
  const chiffres = (evenement.user?.phone ?? "").replace(/\D/g, "");
  const code = evenement.sms?.otp ?? "";
  if (!chiffres || !/^\d{4,10}$/.test(code)) return erreur(400, "numéro ou code absents");
  // Les vitrines servent la Tunisie : un code ne part que vers un numéro tunisien (+216, huit chiffres).
  // Sans cela, un robot qui appelle Supabase Auth en direct ferait partir des SMS vers des numéros
  // surtaxés à l'étranger, aux frais de la plateforme (audit de sécurité du 07/12).
  if (!/^216\d{8}$/.test(chiffres)) {
    console.error("Crochet des SMS : code refusé, le numéro n'est pas tunisien");
    return erreur(403, "Les codes par SMS ne partent que vers les numéros tunisiens");
  }

  let boutique: { id: string; nom: string; verifiee?: boolean } | null = null;
  try {
    const { data } = await clientService().rpc("console_boutique_du_sms", { p_telephone: chiffres });
    boutique = (data as { id: string; nom: string; verifiee?: boolean } | null) ?? null;
  } catch { /* base injoignable : rien ne part (plus bas) */ }
  // Un code part seulement si une vitrine a annoncé ce numéro juste avant (/compte/code-sms, limité par
  // adresse IP et par numéro) : un appel direct à Supabase Auth, sans annonce, ne fait rien partir.
  if (!boutique) {
    console.error("Crochet des SMS : code refusé, aucune vitrine n'a annoncé ce numéro");
    return erreur(403, "Numéro non annoncé par une vitrine");
  }
  if (turnstileActif() && boutique.verifiee !== true) {
    console.error("Crochet des SMS : code refusé, l'annonce du numéro n'a pas été vérifiée (anti-robots)");
    return erreur(403, "Vérification anti-robots absente");
  }

  const r = await envoyerSms({ a: `+${chiffres}`, code, nom: boutique.nom, boutique: boutique.id });
  if (!r.ok) {
    console.error(`Crochet des SMS : ${r.raison}`);
    return erreur(502, "Le SMS n'a pas pu partir");
  }
  return new Response("{}", { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
