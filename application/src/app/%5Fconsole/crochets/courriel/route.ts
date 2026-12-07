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
   Audit de sécurité du 07/12 — un robot qui appelle Supabase Auth en direct
   (POST /otp, /recover, avec la clé publique) ne fait plus rien partir :
   · un CODE DE CONNEXION de vitrine (magiclink, email, signup) ne part que
     si une vitrine vient d'annoncer l'adresse (/compte/code-email), que
     l'anti-robots (Turnstile) soit actif ou non — actif, l'annonce doit
     l'avoir vérifié —, et cinq au plus par adresse et par heure
     (public.console_code_courriel) ;
   · un LIEN D'ACCÈS que GoTrue enverrait lui-même (invitation, mot de passe)
     ne part que s'il a été annoncé (public.console_annoncer_lien : le
     déploiement, pour le premier administrateur). L'application, elle,
     fabrique ses liens sans GoTrue pour facteur (generateLink) et les envoie
     elle-même.
   Ceux d'un client déjà connecté (changement d'adresse, preuve récente) ne
   sont pas concernés.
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

  if (pret.connexion) {
    type Garde = { permis?: boolean; raison?: string; verifiee?: boolean };
    let garde: Garde | null = null;
    try {
      const { data } = await clientService().rpc("console_code_courriel", { p_email: pret.a });
      garde = data as Garde | null;
    } catch { /* la base ne répond pas : pas de code */ }
    if (garde?.permis !== true) {
      if (garde?.raison === "limite") {
        console.error("Crochet des e-mails : code refusé, déjà cinq codes pour cette adresse dans l'heure");
        return erreur(429, "Trop de codes pour cette adresse : réessayez dans une heure");
      }
      console.error("Crochet des e-mails : code refusé, aucune vitrine n'a annoncé cette adresse");
      return erreur(403, "Adresse non annoncée par une vitrine");
    }
    if (turnstileActif() && garde.verifiee !== true) {
      console.error("Crochet des e-mails : code refusé, l'annonce de l'adresse n'a pas été vérifiée (anti-robots)");
      return erreur(403, "Vérification anti-robots absente");
    }
  }
  if (pret.lien) {
    let annonce = false;
    try {
      const { data } = await clientService().rpc("console_lien_annonce", { p_email: pret.a, p_type: pret.lien });
      annonce = data === true;
    } catch { /* la base ne répond pas : rien ne part */ }
    if (!annonce) {
      console.error(`Crochet des e-mails : lien « ${pret.lien} » refusé, personne ne l'a annoncé (un appel direct à Supabase Auth)`);
      return erreur(403, "Lien d'accès non demandé");
    }
  }

  const r = await envoyer({ a: pret.a, nom: pret.nom, ...pret.courriel, code: pret.code, boutique: pret.boutique, nature: pret.nature });
  if (!r.ok) {
    console.error(`Crochet des e-mails : ${r.raison}`);
    return erreur(502, "L'e-mail n'a pas pu partir");
  }
  return new Response("{}", { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
