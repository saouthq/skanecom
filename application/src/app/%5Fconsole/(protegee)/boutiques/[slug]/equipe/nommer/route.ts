import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { cheminEquipe, nomEnregistre, nomEnvoye } from "@/lib/console/equipe";
import { boutiqueDe, equipeDe } from "@/lib/console/equipe-serveur";

/* Comment s'appelle un membre (console_nommer_membre) : son nom signe ses gestes. Vide, il s'enlève. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = cheminEquipe(slug);
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const boutique = await boutiqueDe(slug);
    if (!boutique) return new Response("Boutique introuvable", { status: 404 });
    const userId = String(formulaire.get("user_id") ?? "");
    const membre = (await equipeDe(boutique.id)).find((m) => m.user_id === userId);
    if (!membre) return versAvecErreur(retour, "Ce compte ne fait pas partie de l'équipe.");
    const n = nomEnvoye(formulaire);
    if ("erreur" in n) return versAvecErreur(retour, n.erreur);
    const { error } = await clientService(ip).rpc("console_nommer_membre", { p_acteur: user.id, p_boutique_id: boutique.id, p_user_id: userId, p_nom: n.nom });
    if (error) return versAvecErreur(retour, error.hint === "nom" ? error.message : messageBase(error));
    return vers(`${retour}?${new URLSearchParams({ ok: nomEnregistre(membre.email, n.nom) })}`);
  });
}
