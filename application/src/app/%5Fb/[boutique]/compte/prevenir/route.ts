import { chargeCadre } from "@/lib/boutique";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { tourCourrielsEquipe } from "@/lib/courriels/equipe";
import { enFond } from "@/lib/en-fond";
import { tourNotifications } from "@/lib/notifications";
import { memeOrigine } from "@/lib/origine";

/* Une demande de compte pro, de devis ou de service après-vente vient d'être
   enregistrée, une commande d'être annulée par son client (le navigateur l'a
   écrit dans la base) : les e-mails et les notifications que la base a mis en
   file pour l'équipe partent maintenant, sans attendre qu'elle ouvre son backoffice. On n'envoie
   que ce qui est dû : appelée pour rien, cette adresse ne fait rien. */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const cadre = await chargeCadre((await params).boutique);
  if (cadre) {
    enFond(tourCourrielsEquipe(cadre.boutique.id));
    enFond(envoyerCourrielsCommandes(cadre.boutique.id));
    enFond(tourNotifications(cadre.boutique.id));
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
