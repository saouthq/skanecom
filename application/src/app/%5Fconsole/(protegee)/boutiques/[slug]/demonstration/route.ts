import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { clienteDite, type DevenueCliente } from "@/lib/console/cliente";
import { adresseProvisoire, provisoireReservee } from "@/lib/console/domaines-cloudflare";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { oublierMaintenance } from "@/lib/maintenance";
import { rafraichirSite } from "@/lib/site-cache";

/* Marquer une boutique de démonstration (public.console_marquer_demonstration), ou en faire une cliente
   (public.console_devient_cliente) : la base revérifie l'administrateur, la remet en préparation et trace
   le geste. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const retour = `/boutiques/${slug}`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const boutiqueId = String(formulaire.get("boutique_id") ?? "");
    // Ses pages gardées en cache portent le ruban « démonstration » : elles tombent avec le geste, comme le site public.
    const suivre = () => { oublierMaintenance(); rafraichirVitrine(slug); rafraichirSite(); };
    if (formulaire.get("demonstration") === "true") {
      const { error } = await clientService(ip).rpc("console_marquer_demonstration", { p_acteur: user.id, p_boutique_id: boutiqueId, p_demonstration: true });
      if (error) return versAvecErreur(retour, messageBase(error));
      suivre();
      return vers(`${retour}?${new URLSearchParams({ ok: "Boutique de démonstration : elle ne compte plus dans la synthèse ni dans « À surveiller »." })}#t-demonstration`);
    }
    // Sa vitrine se ferme : la confirmation se vérifie avant le geste.
    if (formulaire.get("confirme") !== "1") return versAvecErreur(retour, "Confirmez d'abord : en faire une boutique cliente ferme sa vitrine au public, le temps de la préparer.");
    const adresse = String(formulaire.get("adresse") ?? "").trim().toLowerCase();
    if (adresse && !/^[a-z0-9]([a-z0-9-]{0,46}[a-z0-9])?$/.test(adresse)) return versAvecErreur(retour, "Son adresse ne prend que des lettres sans accent, des chiffres et des tirets. Rien n'a changé.");
    if (adresse && provisoireReservee(adresse)) return versAvecErreur(retour, `L'adresse « ${adresse} » est gardée par la plateforme : choisissez-en une autre. Rien n'a changé.`);
    const { data, error } = await clientService(ip).rpc("console_devient_cliente", {
      p_acteur: user.id, p_boutique_id: boutiqueId,
      p_choix: { prospect: String(formulaire.get("prospect") ?? "") || null, hote: (adresse && adresseProvisoire(adresse)) || null, vider: formulaire.get("vider") === "1" },
    });
    if (error) return versAvecErreur(retour, error.hint === "demonstration" ? `${error.message}.` : `${messageBase(error)} Rien n'a changé.`);
    suivre();
    return vers(`${retour}?${new URLSearchParams({ ok: clienteDite((data ?? {}) as DevenueCliente) })}`);
  });
}
