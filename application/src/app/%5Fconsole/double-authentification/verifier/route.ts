import { cookies } from "next/headers";
import { COOKIE_REPRISE_MDP } from "@/lib/console/suite";
import { acces, accesEquipe, clientSession } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { retourCompte } from "@/lib/console/compte";
import { attenteDuRefus, messageDoubleAuth, type CodeDoubleAuth } from "@/lib/console/messages-porte";

/* Vérifie le code TOTP : la session passe en aal2 (nouveaux jetons écrits
   dans les cookies par @supabase/ssr). La base compte les essais, comme pour
   les codes de secours : cinq par quart d'heure. */
/* Deux façons de répondre : JSON pour le formulaire avec JavaScript (le QR
   code reste à l'écran), redirection 303 pour le formulaire sans. */
/* Activée depuis « Mon compte » (retour), ou pour la première fois à la
   connexion : on mène à « Mon compte », sur ses codes de secours (la
   console, ou le backoffice de sa première boutique) ; sinon, la porte
   décide (« / »). */
/* Un refus voyage en code (« ?erreur=code&attente=12 »), que la page traduit : jamais une phrase dans
   l'adresse (lib/console/messages-porte.ts). Le formulaire avec JavaScript reçoit, lui, la phrase. */
function reponse(req: Request, ok: boolean, code?: CodeDoubleAuth, retour?: string | null, attente?: number | null): Response {
  const suite = retour
    ? `${retour}?${new URLSearchParams({ ok: "Double authentification activée. Créez maintenant vos codes de secours, pour le jour où vous perdriez votre téléphone.", carte: "secours" })}#t-secours`
    : "/";
  if (req.headers.get("accept")?.includes("application/json")) {
    return Response.json(ok ? { ok, suite } : { ok, erreur: messageDoubleAuth(code, attente ? String(attente) : undefined) },
      { headers: { "cache-control": "no-store" } });
  }
  if (ok) return vers(suite);
  return versAvecErreur("/double-authentification", code ?? "indisponible", {
    ...(attente ? { attente: String(attente) } : {}),
    ...(retour ? { activer: "1", retour } : {}),
  });
}

export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const f = await req.formData();
  const facteur = String(f.get("facteur") ?? "");
  const retour = f.get("retour") ? retourCompte(f.get("retour")) : null;
  const code = String(f.get("code") ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return reponse(req, false, "format", retour);

  const sb = await clientSession();
  // Cinq essais par quart d'heure et par compte (…_essais_double_auth), demandé AVANT de vérifier : la base
  // note l'essai, ou refuse en disant quand réessayer. Sans réponse de sa part, le code n'est pas vérifié.
  const { error: essai } = await sb.rpc("compte_essai_double_auth");
  if (essai) {
    return essai.hint === "essais"
      ? reponse(req, false, "essais", retour, attenteDuRefus(essai.message))
      : reponse(req, false, "indisponible", retour);
  }
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: facteur, code });
  // Le crochet de GoTrue (…_comptes_et_codes) refuse aussi, en 429, quand des essais ont été faits en direct.
  if (error?.status === 429) return reponse(req, false, "essais", retour, attenteDuRefus(error.message));
  if (error) return reponse(req, false, "code", retour);
  // Vérifié : le compteur repart à zéro (un échec ici ne retient pas la personne ; il se lit au journal).
  const { error: remise } = await sb.rpc("compte_double_auth_reussie");
  if (remise) console.error(`compte_double_auth_reussie : ${remise.message}`);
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
