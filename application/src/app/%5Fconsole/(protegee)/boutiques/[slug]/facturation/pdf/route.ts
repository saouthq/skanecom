import { clientService } from "@/lib/console/service";
import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { ecriture, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { deposeCapture } from "@/lib/assistance-serveur";

/* La facture en PDF, pour le commerçant (alpha, mourad N066) : SkanFact ne la donne pas par son API, elle se joint
   ici. Chiffrée comme les documents de l'assistance, rendue à la direction de la boutique seule. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = `/boutiques/${slug}/facturation`;
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const b = await boutiqueDe(slug);
    if (!b) return vers("/");
    const numero = String(formulaire.get("numero") ?? "").slice(0, 60), retirer = formulaire.get("retirer") === "1";
    let chemin: string | null = null;
    if (!retirer) {
      const f = formulaire.get("fichier");
      if (!f || typeof f === "string" || f.size === 0 || (await f.slice(0, 5).text()) !== "%PDF-") return versAvecErreur(page, "Joignez la facture en PDF.");
      const d = await deposeCapture(slug, f);
      if ("erreur" in d) return versAvecErreur(page, d.erreur);
      chemin = d.chemin;
    }
    const { error } = await clientService(ip).rpc("console_facture_pdf", { p_acteur: user.id, p_boutique_id: b.id, p_numero: numero, p_chemin: chemin });
    if (error) return versAvecErreur(page, error.hint ? `${error.message}.` : messageBase(error));
    return vers(`${page}?${new URLSearchParams({ ok: retirer ? `Le PDF de ${numero} est retiré.` : `Le PDF de ${numero} est chez le commerçant : il le télécharge depuis sa page Abonnement.` })}`);
  });
}
