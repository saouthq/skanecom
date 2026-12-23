import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { MOT_OUVERTURE, oublierMaintenance } from "@/lib/maintenance";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    // « active-equipe » : ouverte pour son équipe seulement — la page d'attente d'abord, puis l'ouverture :
    // les visiteurs ne voient jamais la vitrine en chantier, l'équipe la voit dans son éditeur (l'aperçu).
    const demande = String(formulaire.get("statut") ?? "");
    const equipeSeule = demande === "active-equipe";
    const statut = equipeSeule ? "active" : demande;
    // Fermer ou suspendre retire une vitrine en ligne : la confirmation se vérifie AVANT le geste.
    if ((statut === "fermee" || statut === "suspendue") && formulaire.get("confirme") !== "1") {
      return versAvecErreur(`/boutiques/${slug}`, statut === "fermee"
        ? "Cochez la confirmation pour fermer la boutique." : "Confirmez la suspension : la vitrine cesse d'être servie.");
    }
    const boutiqueId = String(formulaire.get("boutique_id") ?? "");
    // « public » : la boutique ouverte pour son équipe seulement s'ouvre à tous — sa page d'attente se lève.
    if (demande === "public") {
      const { error: ep } = await clientService(ip).rpc("console_regler_maintenance", {
        p_acteur: user.id, p_boutique_id: boutiqueId, p_actif: false, p_message: "",
      });
      if (ep) return versAvecErreur(`/boutiques/${slug}`, messageBase(ep));
      oublierMaintenance();
      rafraichirVitrine(slug);
      return vers(`/boutiques/${slug}?${new URLSearchParams({ ok: "La boutique est ouverte au public : sa vitrine est servie à tous d'ici une vingtaine de secondes." })}`);
    }
    if (equipeSeule) {
      const { error: em } = await clientService(ip).rpc("console_regler_maintenance", {
        p_acteur: user.id, p_boutique_id: boutiqueId, p_actif: true, p_message: MOT_OUVERTURE,
      });
      if (em) return versAvecErreur(`/boutiques/${slug}`, `La page d'attente n'a pas pu être posée : la boutique n'est pas ouverte. ${messageBase(em)}`);
      oublierMaintenance();
    }
    // Suspendre dit pourquoi, et peut laisser un message que l'équipe de la boutique lira.
    const { error } = statut === "suspendue"
      ? await clientService(ip).rpc("console_suspendre", {
          p_acteur: user.id, p_boutique_id: boutiqueId,
          p_motif: String(formulaire.get("motif") ?? ""), p_message: String(formulaire.get("message") ?? "").slice(0, 600),
        })
      : await clientService(ip).rpc("console_changer_statut", { p_acteur: user.id, p_boutique_id: boutiqueId, p_statut: statut });
    if (error) return versAvecErreur(`/boutiques/${slug}`, error.hint === "motif" || error.hint === "message" ? error.message ?? "" : messageBase(error));
    // Ses pages gardées en cache (cinq minutes) tombent avec le geste : suspendue, l'accueil restait servi
    // pendant que les autres pages disaient la boutique fermée (alpha, 23/12).
    rafraichirVitrine(slug);
    const message = equipeSeule
      ? "La boutique est ouverte pour son équipe seulement : ses visiteurs voient une page d'attente, son équipe voit la vitrine dans son éditeur (Apparence → Aperçu). Le jour venu : « Ouvrir au public », en haut de cette page."
      : statut === "active" ? "La boutique est ouverte : sa vitrine est servie d'ici quelques secondes."
      : statut === "fermee" ? "La boutique est fermée : sa vitrine n'est plus servie, ses données sont gardées. Elle peut rouvrir."
      : "La boutique est suspendue : sa vitrine n'est plus servie, et son équipe lit pourquoi en tête de son backoffice. Son abonnement SkanFact continue : il se suspend dans Facturation.";
    return vers(`/boutiques/${slug}?${new URLSearchParams({ ok: message })}`);
  });
}
