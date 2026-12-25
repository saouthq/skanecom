import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { messageReglages } from "@/lib/gestion/reglages";

/* La réponse à « Voulez-vous un rappel ? » d'Aujourd'hui (alpha, console N121) : l'allumer à deux jours ouvrés, ou dire
   non une fois pour toutes. La base revérifie le rôle (public.gestion_rappel_choisir) et ne redemande pas ensuite ;
   le nombre de jours se change dans Réglages, Commandes. */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const oui = (await req.formData()).get("rappel") === "oui";
  const retour = (cle: "ok" | "erreur", texte: string) => vers(`/gestion/${slug}/aujourdhui?${new URLSearchParams({ [cle]: texte })}`);
  const { error } = await (await clientSession()).rpc("gestion_rappel_choisir", { p_boutique_id: boutique.boutique_id, p_jours: oui ? "2" : "jamais" });
  if (error) return retour("erreur", messageReglages(error.hint, error.message));
  return retour("ok", oui
    ? "C'est noté : un rappel par jour au plus, quand des commandes attendent depuis plus de 2 jours ouvrés."
    : "C'est noté : pas de rappel. Vous pourrez l'allumer dans Réglages, Commandes.");
}
