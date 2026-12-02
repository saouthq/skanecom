import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { messageAchats } from "@/lib/gestion/achats";

/* Ajouter ou modifier un fournisseur (public.gestion_enregistrer_fournisseur). */
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const f = await req.formData();
  const t = (k: string) => String(f.get(k) ?? "").trim();
  const id = t("id");
  const page = `/gestion/${slug}/produits/fournisseurs`;
  if (id && !UUID.test(id)) return vers(`${page}?${new URLSearchParams({ erreur: "Fournisseur inconnu." })}`);
  const sb = await clientSession();
  if (t("geste") === "retirer") {
    // Créé en double : il se retire tant qu'aucun arrivage n'est à son nom (la base revérifie).
    const { data: fait, error: refus } = await sb.rpc("gestion_supprimer_fournisseur", { p_boutique_id: boutique.boutique_id, p_fournisseur_id: id });
    if (refus) return vers(`${page}?${new URLSearchParams({ erreur: refus.hint === "retenu" ? `${refus.message}.` : messageAchats(refus.hint, refus.message), f: id })}#fournisseur-${id}`);
    return vers(`${page}?${new URLSearchParams({ ok: `« ${(fait as { nom: string }).nom} » est retiré.` })}`);
  }
  const { data, error } = await sb.rpc("gestion_enregistrer_fournisseur", {
    p_boutique_id: boutique.boutique_id, p_id: id || null, p_nom: t("nom"), p_telephone: t("telephone"), p_email: t("email"), p_note: t("note"),
  });
  if (error) return vers(`${page}?${new URLSearchParams({ erreur: messageAchats(error.hint, error.message), f: id || "nouveau" })}`);
  const nouveau = String(data);
  return vers(`${page}?${new URLSearchParams({ ok: id ? `« ${t("nom")} » enregistré.` : `« ${t("nom")} » ajouté. Rattachez-lui ses arrivages en les annonçant.` })}#fournisseur-${nouveau}`);
}
