import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, versAvecErreur, vers } from "@/lib/console/http";
import { cheminEquipe, lienBienvenue, texteLienEnvoye, texteLienImpossible } from "@/lib/console/equipe";
import { boutiqueDe, envoyerLienParCourriel, equipeDe, jetonAcces, modeRemise, offreInvitation, remettreLien } from "@/lib/console/equipe-serveur";
import { adresseGestion } from "@/lib/console/portes";
import { origineLocale } from "@/lib/origine";

/* Un nouveau lien d'accès pour un membre : l'invitation à nouveau si elle
   n'a pas servi (ou a expiré), sinon un lien pour rechoisir son mot de passe.
   L'ancien lien ne marche plus. Seulement pour un compte né d'une invitation
   de cette boutique, qui ne s'est jamais connecté (console_lien_permis) ; il
   part par e-mail à la personne, montré à la console seulement si la
   plateforme le permet (audit de sécurité du 07/12). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = cheminEquipe(slug);
  return ecriture(req, async ({ user, formulaire, ip, roleAdmin }) => {
    const boutique = await boutiqueDe(slug);
    if (!boutique) return new Response("Boutique introuvable", { status: 404 });
    const userId = String(formulaire.get("user_id") ?? "");
    const membre = (await equipeDe(boutique.id)).find((m) => m.user_id === userId);
    if (!membre?.email) return versAvecErreur(retour, "Ce compte ne fait pas partie de l'équipe.");
    if (!membre.actif) return versAvecErreur(retour, "Rendez d'abord l'accès à ce membre.");
    // Un lien d'accès ouvre le compte : celui d'un propriétaire ou d'un administrateur de boutique ne se
    // remet que par un super-administrateur (comme l'inviter ou changer son rôle — l'écran le cachait
    // déjà au support, la route ne le redisait pas).
    if (roleAdmin !== "super_admin" && (membre.role === "proprietaire" || membre.role === "admin")) {
      return versAvecErreur(retour, "Seul un super-administrateur remet un lien d'accès à un propriétaire ou à un administrateur de boutique.");
    }

    // Jamais de lien pour un compte qui n'est pas né d'une invitation de cette boutique, ou qui s'est déjà
    // connecté : demandé AVANT de le fabriquer (audit du 07/12 — le support prenait ainsi n'importe quel compte).
    const { error: refus } = await clientService(ip).rpc("console_lien_permis", { p_acteur: user.id, p_boutique_id: boutique.id, p_user_id: userId });
    if (refus) return versAvecErreur(retour, refus.hint === "lien" ? refus.message : messageBase(refus));
    const remise = await modeRemise();
    if (remise === "impossible") return versAvecErreur(retour, texteLienImpossible(roleAdmin === "super_admin"));

    const type = membre.en_attente ? "invite" : "recovery";
    const j = await jetonAcces(ip, membre.email, type, { boutique: boutique.id });
    if (!j.ok) return versAvecErreur(retour, j.message);
    const offre = type === "invite" ? await offreInvitation(user.id, boutique.id, membre.role) : null;
    if (remise === "courriel") {
      const origine = adresseGestion() ?? origineLocale(req);
      if (!origine) return versAvecErreur(retour, "L'adresse du backoffice n'est pas réglée : aucun e-mail ne peut partir.");
      const { error: trace } = await clientService(ip).rpc("console_tracer_lien", { p_acteur: user.id, p_boutique_id: boutique.id, p_user_id: userId });
      if (trace) return versAvecErreur(retour, trace.message);
      const r = await envoyerLienParCourriel({ email: membre.email, lien: lienBienvenue(origine, j.jeton, type, membre.email), type, offre }, slug);
      if (!r.ok) return versAvecErreur(retour, `L'e-mail n'est pas parti (${r.raison}) : réessayez dans un instant.`);
      return vers(`${retour}?${new URLSearchParams({ ok: texteLienEnvoye(type, membre.email) })}`);
    }
    const echec = await remettreLien(req, { acteur: user.id, ip, boutique, userId, email: membre.email, jeton: j.jeton, type, offre });
    if (echec) return versAvecErreur(retour, echec);
    const ok = type === "invite"
      ? `Nouvelle invitation pour ${membre.email} : l'ancien lien ne marche plus.`
      : `Lien pour choisir un nouveau mot de passe, pour ${membre.email}. Son mot de passe actuel reste valable tant que le lien n'a pas servi.`;
    return vers(`${retour}?${new URLSearchParams({ ok, ancre: "lien" })}#lien`);
  });
}
