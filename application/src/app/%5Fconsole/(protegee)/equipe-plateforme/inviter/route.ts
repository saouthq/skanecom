import { cookies } from "next/headers";
import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { envoyerAccesParCourriel, envoyerLienParCourriel, jetonAcces, modeRemise } from "@/lib/console/equipe-serveur";
import { lienBienvenue } from "@/lib/console/equipe";
import { COOKIE_LIEN_ADMIN, ROLES_PLATEFORME } from "@/lib/console/equipe-plateforme";
import { adresseConsole } from "@/lib/console/portes";
import { origineLocale } from "@/lib/origine";

/* Ajouter quelqu'un à l'équipe SkanEcom (super-administrateur seulement,
   revérifié par la base). Un compte neuf : un lien d'invitation — le compte
   naît de l'invitation de l'équipe SkanEcom. Un compte existant pas encore
   confirmé n'en reçoit un que s'il en est né lui aussi et ne s'est jamais
   connecté (console_lien_permis) ; sinon, comme un compte confirmé, il entre
   avec son mot de passe (ou « Mot de passe oublié »).
   Audit de sécurité du 07/12 : le lien part par e-mail à la recrue ; il
   n'est remis à cette page (cookie HttpOnly limité à elle) que si la
   plateforme le permet (réglage « invitations.lien_affiche », carte
   « Sécurité »). La double authentification lui sera demandée à la première
   connexion, comme à tout administrateur. */
export async function POST(req: Request) {
  const retour = "/equipe-plateforme";
  return ecriture(req, async ({ user, formulaire, ip, roleAdmin }) => {
    // Avant tout lien : sinon un compte serait créé (ou son lien d'invitation remplacé) pour un refus.
    if (roleAdmin !== "super_admin") return versAvecErreur(retour, "Seul un super-administrateur invite dans l'équipe SkanEcom.");
    const email = String(formulaire.get("email") ?? "").trim().toLowerCase();
    const role = String(formulaire.get("role") ?? "");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return versAvecErreur(retour, "Adresse e-mail invalide.", { email, role });
    if (!ROLES_PLATEFORME.some((r) => r.code === role)) return versAvecErreur(retour, "Choisissez un rôle.", { email, role });
    const svc = clientService(ip);
    const { data: compte } = await svc.rpc("console_compte", { p_email: email });
    const existant = compte as { user_id: string; confirme: boolean } | null;
    const remise = await modeRemise();
    let userId = existant?.user_id;
    let jeton: string | null = null;
    // Le lien mène à la console, à son adresse réglée — jamais à l'en-tête Origin, que le client écrit
    // (en local seulement, à défaut d'adresse réglée : lib/origine.ts).
    const origine = adresseConsole() ?? origineLocale(req);
    if (!existant || !existant.confirme) {
      if (!origine) return versAvecErreur(retour, "L'adresse de la console n'est pas réglée : aucun lien d'invitation ne peut être fabriqué.", { email, role });
      let permis = !existant;
      if (existant) {
        const { error: refus } = await svc.rpc("console_lien_permis", { p_acteur: user.id, p_boutique_id: null, p_user_id: existant.user_id });
        if (refus && refus.hint !== "lien") return versAvecErreur(retour, messageBase(refus), { email, role });
        permis = !refus;
      }
      if (permis) {
        const j = await jetonAcces(ip, email, "invite", { boutique: null });
        if (!j.ok) return versAvecErreur(retour, j.message, { email, role });
        userId = j.userId;
        jeton = j.jeton;
      }
    }
    const { error } = await svc.rpc("console_nommer_administrateur", { p_acteur: user.id, p_user_id: userId, p_role: role });
    if (error) return versAvecErreur(retour, messageBase(error), { email, role });

    if (jeton && origine && remise === "afficher") {
      (await cookies()).set(COOKIE_LIEN_ADMIN, encodeURIComponent(JSON.stringify({ email, lien: lienBienvenue(origine, jeton, "invite", email) })), {
        httpOnly: true, sameSite: "strict", secure: origine.startsWith("https:"), path: retour, maxAge: 15 * 60,
      });
      return vers(`${retour}?${new URLSearchParams({ ok: `Invitation prête pour ${email}. Envoyez le lien ci-dessous : à l'ouverture, le mot de passe, puis la double authentification.` })}`);
    }
    if (jeton && origine && remise === "courriel") {
      const r = await envoyerLienParCourriel({ email, lien: lienBienvenue(origine, jeton, "invite", email), type: "invite" });
      if (!r.ok) return versAvecErreur(retour, `Invitation enregistrée pour ${email}, mais l'e-mail n'est pas parti (${r.raison}) : réinvitez cette adresse dans un instant.`);
      return vers(`${retour}?${new URLSearchParams({ ok: `Invitation envoyée par e-mail à ${email} : à l'ouverture du lien, le mot de passe, puis la double authentification.` })}`);
    }
    if (jeton) {
      return vers(`${retour}?${new URLSearchParams({ ok: `Invitation enregistrée pour ${email}. Aucun e-mail ne part encore de la plateforme : réinvitez cette adresse quand l'envoi sera branché, ou montrez le lien à qui invite (carte « Sécurité »).` })}`);
    }
    // Un compte qui existe déjà : il entre avec son mot de passe ; un e-mail le lui dit, si la plateforme en envoie.
    if (remise === "courriel" && origine) await envoyerAccesParCourriel(email, `${adresseConsole() ?? origine}/connexion`);
    return vers(`${retour}?${new URLSearchParams({ ok: existant?.confirme
      ? `${email} rejoint l'équipe SkanEcom : la connexion se fait avec le mot de passe habituel.`
      : `${email} rejoint l'équipe SkanEcom, sans lien : ce compte existait déjà. La personne choisit son mot de passe elle-même, par « Mot de passe oublié ».` })}`);
  });
}
