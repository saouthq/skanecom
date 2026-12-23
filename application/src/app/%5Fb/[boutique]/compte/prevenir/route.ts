import { chargeCadre } from "@/lib/boutique";
import { tourCourrielsEquipe } from "@/lib/courriels/equipe";
import { enFond } from "@/lib/en-fond";
import { memeOrigine } from "@/lib/origine";

/* Une demande de compte pro ou de devis vient d'être enregistrée (le navigateur
   l'a écrite dans la base) : les e-mails que la base a mis en file pour l'équipe
   partent maintenant, sans attendre qu'elle ouvre son backoffice. On n'envoie
   que ce qui est dû : appelée pour rien, cette adresse ne fait rien. */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const cadre = await chargeCadre((await params).boutique);
  if (cadre) enFond(tourCourrielsEquipe(cadre.boutique.id));
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
