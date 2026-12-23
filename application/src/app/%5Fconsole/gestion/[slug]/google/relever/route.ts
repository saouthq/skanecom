import { accesEquipe, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { DIRECTION } from "@/lib/gestion/tableau";
import { releverMaintenant } from "@/lib/search-console";

/* « Relever maintenant » : la direction de la boutique demande ses chiffres à Google sans attendre le
   relevé du jour — surtout juste après avoir ajouté SkanEcom à sa propriété, pour savoir si c'est bon.
   La base tient la garde (un quart d'heure entre deux relevés). */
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
  const dit = (cle: "ok" | "erreur", message: string) => vers(`/gestion/${slug}/google?${new URLSearchParams({ [cle]: message })}`);
  if (!DIRECTION.includes(boutique.role)) return dit("erreur", "Le relevé se demande par la direction de la boutique.");
  const r = await releverMaintenant(boutique.boutique_id);
  return dit(r.ok ? "ok" : "erreur", r.message);
}
