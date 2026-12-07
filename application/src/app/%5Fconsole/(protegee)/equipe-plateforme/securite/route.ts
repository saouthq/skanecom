import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, versCarte } from "@/lib/console/http";

/* La sécurité de l'équipe SkanEcom, deux réglages (super-administrateur
   seulement, la base le redit ; tracés) :
   · la double authentification de l'équipe : proposée (par défaut) ou exigée ;
   · les liens d'accès (invitations, mots de passe à rechoisir) : envoyés par
     e-mail à la personne seule (par défaut), ou montrés aussi à qui invite
     (« invitations.lien_affiche », audit de sécurité du 07/12). */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    // · la double authentification des propriétaires et administrateurs de toutes les boutiques
    //   (…_double_auth_boutiques ; le déploiement de production l'exige).
    if (formulaire.has("boutiques")) {
      const exigee = formulaire.get("boutiques") === "1";
      const { error } = await clientService(ip).rpc("console_exiger_double_auth_boutiques", { p_acteur: user.id, p_obligatoire: exigee });
      if (error) return versCarte("/equipe-plateforme", "boutiques", { erreur: messageBase(error) });
      return versCarte("/equipe-plateforme", "boutiques", {
        ok: exigee
          ? "Exigée de toutes les boutiques\u00a0: qui a la main sur l'une d'elles enregistre son application à sa prochaine connexion."
          : "Au choix de chaque boutique\u00a0: son propriétaire décide.",
      });
    }
    if (formulaire.has("lien_affiche")) {
      const affiche = formulaire.get("lien_affiche") === "1";
      const { error } = await clientService(ip).rpc("console_regler_lien_affiche", { p_acteur: user.id, p_affiche: affiche });
      if (error) return versCarte("/equipe-plateforme", "liens", { erreur: messageBase(error) });
      return versCarte("/equipe-plateforme", "liens", {
        ok: affiche
          ? "Liens montrés : qui invite voit le lien et le transmet lui-même."
          : "Liens envoyés par e-mail à la personne seule : qui invite ne les voit plus.",
      });
    }
    const obligatoire = formulaire.get("obligatoire") === "1";
    const { error } = await clientService(ip).rpc("console_exiger_double_auth", { p_acteur: user.id, p_obligatoire: obligatoire });
    if (error) return versCarte("/equipe-plateforme", "securite", { erreur: messageBase(error) });
    return versCarte("/equipe-plateforme", "securite", {
      ok: obligatoire ? "Exigée : qui n'a pas d'application l'enregistrera à sa prochaine page." : "Proposée : chacun peut la reporter, et l'activer depuis « Mon compte ».",
    });
  });
}
