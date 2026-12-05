import { cookies } from "next/headers";
import { COOKIE_REPRISE_MDP } from "@/lib/console/suite";
import { acces, accesEquipe, clientSession } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { retourCompte } from "@/lib/console/compte";

/* Vérifie le code TOTP : la session passe en aal2 (nouveaux jetons écrits
   dans les cookies par @supabase/ssr). */
/* Deux façons de répondre : JSON pour le formulaire avec JavaScript (le QR
   code reste à l'écran), redirection 303 pour le formulaire sans. */
/* Activée depuis « Mon compte » (retour), ou pour la première fois à la
   connexion : on mène à « Mon compte », sur ses codes de secours (la
   console, ou le backoffice de sa première boutique) ; sinon, la porte
   décide (« / »). */
function reponse(req: Request, ok: boolean, erreur?: string, retour?: string | null): Response {
  const suite = retour
    ? `${retour}?${new URLSearchParams({ ok: "Double authentification activée. Créez maintenant vos codes de secours, pour le jour où vous perdriez votre téléphone.", carte: "secours" })}#t-secours`
    : "/";
  if (req.headers.get("accept")?.includes("application/json")) {
    return Response.json(ok ? { ok, suite } : { ok, erreur }, { headers: { "cache-control": "no-store" } });
  }
  return ok ? vers(suite) : versAvecErreur("/double-authentification", erreur ?? "", retour ? { activer: "1", retour } : {});
}

export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const f = await req.formData();
  const facteur = String(f.get("facteur") ?? "");
  const retour = f.get("retour") ? retourCompte(f.get("retour")) : null;
  const code = String(f.get("code") ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return reponse(req, false, "Le code fait six chiffres.", retour);

  const sb = await clientSession();
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: facteur, code });
  if (error) return reponse(req, false, "Code incorrect ou expiré : réessayez avec le code suivant.", retour);
  // Un nouveau mot de passe attendait ce code (« Mot de passe oublié » d'un compte protégé) : on y retourne.
  const jarre = await cookies();
  if (jarre.get(COOKIE_REPRISE_MDP)) {
    jarre.delete(COOKIE_REPRISE_MDP);
    if (req.headers.get("accept")?.includes("application/json")) return Response.json({ ok: true, suite: "/bienvenue?reprise=1" }, { headers: { "cache-control": "no-store" } });
    return vers("/bienvenue?reprise=1");
  }
  return reponse(req, true, undefined, retour ?? (f.get("premiere") ? await compteDe() : null));
}

/** « Mon compte » de la personne : la console, ou le backoffice de sa première boutique. */
async function compteDe(): Promise<string | null> {
  const a = await acces();
  if (a.etat === "ok") return "/compte";
  const e = await accesEquipe();
  return e.etat === "ok" && e.boutiques[0] ? `/gestion/${e.boutiques[0].slug}/compte` : null;
}
