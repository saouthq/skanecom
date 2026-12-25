import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { ROLES_EQUIPE, cheminEquipe, lienBienvenue, nomEnvoye, texteInvitation } from "@/lib/console/equipe";
import { boutiqueDe, envoyerAccesParCourriel, envoyerLienParCourriel, equipeDe, jetonAcces, modeRemise, offreInvitation, remettreLien } from "@/lib/console/equipe-serveur";
import { adresseGestion } from "@/lib/console/portes";
import { origineLocale } from "@/lib/origine";
import { LIBELLES_ROLE } from "@/lib/gestion/libelles";
import { lieuEnvoye } from "@/lib/gestion/roles";

/* Inviter une personne dans l'équipe d'une boutique : son adresse e-mail et
   son rôle. Un compte neuf : un lien d'invitation — le compte naît de cette
   invitation. Un compte qui existe déjà : il entre avec son mot de passe
   habituel, sans lien ; pas encore confirmé, il n'en reçoit un que s'il est
   né d'une invitation de cette boutique et ne s'est jamais connecté
   (console_lien_permis) — sinon il choisit son mot de passe par « Mot de
   passe oublié ».
   Audit de sécurité du 07/12 : le lien part par e-mail à la personne, et
   n'est montré à la console que si la plateforme le permet (réglage
   « invitations.lien_affiche », Équipe SkanEcom → Sécurité). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = cheminEquipe(slug);
  return ecriture(req, async ({ user, formulaire, ip, roleAdmin }) => {
    const email = String(formulaire.get("email") ?? "").trim().toLowerCase();
    const role = String(formulaire.get("role") ?? "");
    const lieu = lieuEnvoye(formulaire);
    const nomme = nomEnvoye(formulaire);
    const saisie = { email, role, nom: String(formulaire.get("nom") ?? "").slice(0, 80), ...(lieu ? { lieu } : {}) };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return versAvecErreur(retour, "Adresse e-mail invalide.", saisie);
    if (!ROLES_EQUIPE.some((r) => r.code === role)) return versAvecErreur(retour, "Choisissez un rôle.", saisie);
    if ("erreur" in nomme) return versAvecErreur(retour, nomme.erreur, saisie);
    // Avant tout lien (sinon un compte naîtrait pour un refus) : le support n'ouvre pas les rôles qui engagent.
    if (roleAdmin !== "super_admin" && (role === "proprietaire" || role === "admin")) {
      return versAvecErreur(retour, "Seul un super-administrateur donne le rôle propriétaire ou administrateur.", saisie);
    }

    const boutique = await boutiqueDe(slug);
    if (!boutique) return new Response("Boutique introuvable", { status: 404 });

    const svc = clientService(ip);
    const { data: compte } = await svc.rpc("console_compte", { p_email: email });
    const existant = compte as { user_id: string; confirme: boolean } | null;
    if (existant && (await equipeDe(boutique.id)).some((m) => m.user_id === existant.user_id && m.actif)) {
      return versAvecErreur(retour, `${email} fait déjà partie de l'équipe : changez son rôle dans la liste.`, saisie);
    }
    const remise = await modeRemise();

    let userId = existant?.user_id;
    let jeton: string | null = null;
    if (!existant) {
      // Un compte neuf, né de cette invitation (noté par la base) : sans e-mails ni lien montré, il est créé
      // quand même, et son invitation attend « Nouvelle invitation ».
      const j = await jetonAcces(ip, email, "invite", { boutique: boutique.id });
      if (!j.ok) return versAvecErreur(retour, j.message, saisie);
      userId = j.userId;
      jeton = j.jeton;
    } else if (!existant.confirme && remise !== "impossible") {
      // Un compte qui existe sans être confirmé : un lien seulement s'il est né d'une invitation de cette
      // boutique, jamais connecté — demandé AVANT de le fabriquer. Sinon, il entre sans lien.
      const { error: refus } = await svc.rpc("console_lien_permis", { p_acteur: user.id, p_boutique_id: boutique.id, p_user_id: existant.user_id });
      if (refus && refus.hint !== "lien") return versAvecErreur(retour, messageBase(refus), saisie);
      if (!refus) {
        const j = await jetonAcces(ip, email, "invite", { boutique: boutique.id });
        if (!j.ok) return versAvecErreur(retour, j.message, saisie);
        jeton = j.jeton;
      }
    }

    const { error } = await svc.rpc("console_ajouter_membre", {
      p_acteur: user.id, p_boutique_id: boutique.id, p_user_id: userId, p_role: role, p_lieu: lieu,
    });
    if (error) return versAvecErreur(retour, error.hint === "membre" ? error.message : messageBase(error), saisie);
    // Son nom : un refus n'arrête pas l'invitation (le compte existe déjà), il se redonne dans la liste.
    if (nomme.nom) await svc.rpc("console_nommer_membre", { p_acteur: user.id, p_boutique_id: boutique.id, p_user_id: userId, p_nom: nomme.nom });

    const libelle = LIBELLES_ROLE[role] ?? role;
    if (remise === "impossible") jeton = null;
    const offre = jeton ? await offreInvitation(user.id, boutique.id, role) : null;
    let envoi: { ok: boolean; raison?: string } | undefined;
    if (remise === "afficher" && jeton) {
      const echec = await remettreLien(req, { acteur: user.id, ip, boutique, userId: userId!, email, jeton, type: "invite", offre });
      if (echec) return versAvecErreur(retour, echec);
      // La carte du lien, en haut de la page : on y ramène (le formulaire est plus bas).
      return vers(`${retour}?${new URLSearchParams({ ok: `Invitation prête pour ${email} (${libelle}) : envoyez-lui le lien ci-dessous.`, ancre: "lien" })}#lien`);
    }
    if (remise === "courriel") {
      // Le membre d'une boutique entre par la porte des boutiques (en local seulement, à défaut : lib/origine.ts).
      const origine = adresseGestion() ?? origineLocale(req);
      if (!origine) return versAvecErreur(retour, "L'adresse du backoffice n'est pas réglée : aucun e-mail ne peut partir.");
      if (jeton) {
        // Tracé, et la règle redite par la base, avant que le lien ne parte.
        const { error: trace } = await svc.rpc("console_tracer_lien", { p_acteur: user.id, p_boutique_id: boutique.id, p_user_id: userId });
        if (trace) return versAvecErreur(retour, trace.message);
      }
      envoi = jeton
        ? await envoyerLienParCourriel({ email, lien: lienBienvenue(origine, jeton, "invite", email), type: "invite", offre }, slug)
        : await envoyerAccesParCourriel(email, `${origine}/connexion`, slug);
    }
    const t = texteInvitation({ email, libelle, remise, lien: Boolean(jeton), envoi, console: roleAdmin === "super_admin" });
    return "ok" in t ? vers(`${retour}?${new URLSearchParams({ ok: t.ok })}`) : versAvecErreur(retour, t.erreur);
  });
}
