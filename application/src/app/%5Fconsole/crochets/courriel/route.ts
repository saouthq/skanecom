import { composer, type EvenementCourriel } from "@/lib/courriels/composer";
import { signatureValide } from "@/lib/courriels/crochet";
import { envoyer } from "@/lib/courriels/envoi";
import { clientService } from "@/lib/console/service";
import { turnstileActif } from "@/lib/turnstile";

/* ============================================================================
   LE CROCHET « SEND EMAIL » DE SUPABASE AUTH — Supabase ne rédige plus nos
   e-mails : il nous confie l'événement (le code, le lien, l'adresse), nous
   rédigeons aux couleurs de la boutique (lib/courriels) et nous envoyons
   (lib/courriels/envoi.ts). Signé par Supabase (secret
   COURRIELS_CROCHET_SECRET) : sans signature valide, rien ne part.
   Avec l'anti-robots (Turnstile) actif, un code de connexion ne part que si
   la vitrine a annoncé l'adresse après avoir vérifié le visiteur
   (/compte/code-email) : un robot qui appelle Supabase Auth en direct ne
   fait rien envoyer. Les e-mails de l'équipe (invitation, mot de passe) et
   ceux d'un client déjà connecté ne sont pas concernés.
   Réponses au format attendu par Supabase Auth ({ error: { http_code, message } }).
   ========================================================================== */

export const dynamic = "force-dynamic";

const erreur = (http_code: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code, message } }), {
    status: http_code,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export async function POST(req: Request) {
  const secret = process.env.COURRIELS_CROCHET_SECRET ?? "";
  if (!secret) return erreur(503, "Le crochet des e-mails n'est pas configuré");
  const corps = await req.text();
  if (!(await signatureValide(secret, req.headers, corps))) return erreur(401, "Signature refusée");

  let evenement: EvenementCourriel;
  try {
    evenement = JSON.parse(corps) as EvenementCourriel;
  } catch {
    return erreur(400, "Événement illisible");
  }
  const pret = await composer(evenement);
  if ("erreur" in pret) return erreur(400, pret.erreur);

  if (pret.connexion && turnstileActif()) {
    let verifiee = false;
    try {
      const { data } = await clientService().rpc("console_annonce_du_courriel", { p_email: pret.a });
      verifiee = (data as { verifiee?: boolean } | null)?.verifiee === true;
    } catch { /* annonce illisible : pas de code */ }
    if (!verifiee) {
      console.error("Crochet des e-mails : code refusé, l'adresse n'a pas été annoncée par une vitrine après vérification (anti-robots)");
      return erreur(403, "Vérification anti-robots absente");
    }
  }

  const r = await envoyer({ a: pret.a, nom: pret.nom, ...pret.courriel, code: pret.code, boutique: pret.boutique, nature: pret.nature });
  if (!r.ok) {
    console.error(`Crochet des e-mails : ${r.raison}`);
    return erreur(502, "L'e-mail n'a pas pu partir");
  }
  return new Response("{}", { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
