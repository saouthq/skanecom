import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { oublierMaintenance } from "@/lib/maintenance";
import { cheminDeVitrine, voirSurVitrine } from "@/lib/gestion/regard";

/* « Voir ma vitrine » : le propriétaire ou l'administrateur ouvre la vitrine à son équipe seulement
   (public.gestion_ouvrir_pour_equipe), tant que la boutique est en préparation, puis la regarde dans
   l'éditeur. Ses visiteurs gardent la page « Ouverture prochaine ». La base revérifie le rôle. */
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

  const { error } = await (await clientSession()).rpc("gestion_ouvrir_pour_equipe", { p_boutique_id: boutique.boutique_id });
  if (error) {
    return vers(`/gestion/${slug}/aujourdhui?${new URLSearchParams({ erreur: error.hint === "role" || error.hint === "statut" ? `${error.message}.` : "La vitrine n'a pas pu s'ouvrir : réessayez." })}`);
  }
  oublierMaintenance();
  // Demandé depuis la fiche d'un article (« Voir sur la vitrine ») : c'est elle qu'on montre.
  const chemin = (await req.formData().catch(() => null))?.get("chemin");
  if (typeof chemin === "string" && chemin) return vers(voirSurVitrine(slug, cheminDeVitrine(chemin)));
  // « Voici votre vitrine » : au téléphone, c'est elle qui s'affiche, pas les réglages de l'éditeur.
  return vers(`/gestion/${slug}/apparence?${new URLSearchParams({ vue: "apercu", ok: "Voici votre vitrine. Vous et votre équipe êtes seuls à la voir ; vos visiteurs ont une page « Ouverture prochaine »." })}`);
}
