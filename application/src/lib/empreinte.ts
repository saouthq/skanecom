import { ipDuVisiteur } from "@/lib/turnstile";

/* ============================================================================
   L'EMPREINTE D'UN VISITEUR — son adresse IP signée (HMAC-SHA-256) par une
   clé du serveur : la base compte les gestes d'un même visiteur (commandes,
   inscriptions à la lettre) sans jamais connaître son adresse, et personne
   ne la retrouve à partir de l'empreinte. Le même mécanisme que le
   formulaire de contact et la demande de démonstration.

   `usage` sépare les compteurs : l'empreinte d'une commande n'est pas celle
   d'une inscription. Sans adresse connue (pas d'en-tête de Cloudflare) ou
   sans clé, aucune empreinte : la base ne limite alors pas par visiteur.
   ========================================================================== */

export async function empreinteVisiteur(req: Request, usage: string): Promise<string | null> {
  const ip = ipDuVisiteur(req) ?? "";
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!ip || !secret) return null;
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signe = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(`${usage}:${ip}`));
  return Array.from(new Uint8Array(signe), (o) => o.toString(16).padStart(2, "0")).join("");
}
