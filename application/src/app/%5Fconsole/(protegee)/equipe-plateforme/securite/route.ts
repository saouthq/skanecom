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
