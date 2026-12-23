import { cookies } from "next/headers";
import { COOKIE_PLUS_TARD, DUREE_ARRIVEE } from "@/lib/console/compte";
import { COOKIE_REPRISE_MDP } from "@/lib/console/suite";
import { clientSession } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { memeOrigine, vers } from "@/lib/console/http";
import { LONGUEUR_MOT_DE_PASSE } from "@/lib/console/equipe";
import { ouverteParMotDePasse } from "@/lib/console/methodes";
import type { CodeBienvenue, CodeDoubleAuth } from "@/lib/console/messages-porte";

/* Le formulaire du lien d'accès : le jeton à usage unique ouvre la session
   (écrite dans les cookies par @supabase/ssr), puis le mot de passe choisi
   est enregistré. Ensuite, la porte du backoffice (double authentification
   d'abord pour un propriétaire).
   La session du lien est ouverte par un code (« otp ») : la console et le
   backoffice ne l'acceptent pas (lib/console/methodes.ts). Le mot de passe
   enregistré, elle est donc refermée et rouverte PAR CE MOT DE PASSE — un
   compte qui a une application d'authentification redonne alors son code. */
export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const f = await req.formData();
  const jeton = String(f.get("jeton") ?? "");
  const type = f.get("type") === "recovery" ? "recovery" : "invite";
  const reprise = f.get("reprise") === "1";
  const email = String(f.get("e") ?? "");
  const motDePasse = String(f.get("mot_de_passe") ?? "");

  const ici = (valeurs: Record<string, string>) =>
    vers(`/bienvenue?${new URLSearchParams(reprise ? { reprise: "1", ...valeurs } : { jeton, type, e: email, ...valeurs })}`);

  // Vérifié AVANT de consommer le jeton : une faute de frappe ne le grille pas. Les refus voyagent en code,
  // que la page traduit (lib/console/messages-porte.ts) : jamais une phrase dans l'adresse.
  if (motDePasse.length < LONGUEUR_MOT_DE_PASSE) return ici({ erreur: "longueur" satisfies CodeBienvenue });
  if (motDePasse !== String(f.get("confirmation") ?? "")) return ici({ erreur: "differents" satisfies CodeBienvenue });

  const sb = await clientSession();
  if (reprise) {
    const { data } = await sb.auth.getUser();
    if (!data.user) return vers("/bienvenue?perime=1");
  } else {
    if (!jeton) return vers("/bienvenue");
    const { error } = await sb.auth.verifyOtp({ token_hash: jeton, type });
    if (error) return vers(`/bienvenue?${new URLSearchParams({ perime: "1", ...(email ? { e: email } : {}) })}`);
  }

  const { data: maj, error } = await sb.auth.updateUser({ password: motDePasse });
  // Un compte en double authentification : GoTrue ne change le mot de passe qu'en session aal2.
  // On passe par son code, puis on revient ici choisir le mot de passe (le jeton a servi, la session reste).
  if (error?.code === "insufficient_aal") {
    (await cookies()).set(COOKIE_REPRISE_MDP, "1", { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 15 * 60 });
    return vers(`/double-authentification?${new URLSearchParams({ erreur: "mot_de_passe" satisfies CodeDoubleAuth })}`);
  }
  if (error) {
    // Le jeton a servi, la session est ouverte : on redemande seulement le mot de passe.
    const code: CodeBienvenue = error.code === "weak_password" ? "facile" : error.code === "same_password" ? "identique" : "echec";
    return vers(`/bienvenue?${new URLSearchParams({ reprise: "1", erreur: code })}`);
  }
  // Rouverte par le mot de passe qui vient d'être choisi — sauf si elle l'est déjà (la reprise depuis
  // « Mon compte », lib/console/compte.ts) : la session du lien, elle, est refermée.
  const { data: niveau } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!ouverteParMotDePasse(niveau?.currentAuthenticationMethods)) {
    const adresse = maj.user?.email ?? "";
    await sb.auth.signOut({ scope: "local" }).catch(() => null);
    const { error: refus } = await sb.auth.signInWithPassword({ email: adresse, password: motDePasse });
    // Le mot de passe est enregistré : au pire, on se connecte avec lui.
    if (refus) return vers(`/connexion?${new URLSearchParams({ email: adresse })}`);
  }
  // Il vient d'ouvrir son compte : qu'il voie sa boutique d'abord. La double authentification lui sera
  // proposée dans quelques jours, et demandée tout de suite si un réglage l'exige (alpha, 23/12 : une
  // commerçante s'était crue bloquée sur un code QR, avant même d'avoir vu sa boutique). Pas à l'équipe de
  // SkanEcom : elle entre chez tous les commerçants, on lui propose dès le premier jour.
  if (!reprise && type === "invite" && maj.user && !(await clientService().rpc("console_administrateur", { p_user_id: maj.user.id })).data) {
    (await cookies()).set(COOKIE_PLUS_TARD, maj.user.id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: DUREE_ARRIVEE, secure: new URL(req.url).protocol === "https:" });
  }
  // La double authentification lui est proposée (ou demandée, si un réglage l'exige) ; la porte décide.
  return vers("/double-authentification");
}
