import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";

/* Poser le prix pro de toute une liste, vu à l'aperçu (même choix, rejoué en base). */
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

  const f = await req.formData();
  const t = (k: string) => String(f.get(k) ?? "").trim();
  const vue = { q: t("q").slice(0, 60), rayon: t("rayon"), marque: t("marque").slice(0, 80), manque: t("manque") };
  const page = (m: Record<string, string>) => vers(`/gestion/${slug}/produits/saisie?${new URLSearchParams(Object.fromEntries(Object.entries({ ...vue, ...m }).filter(([, x]) => x)))}`);
  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_prix_pro_en_serie", {
    p_boutique_id: boutique.boutique_id, p_marque: vue.marque || null, p_rayon: vue.rayon || null, p_recherche: vue.q || null,
    p_remise: Number(t("remise")) || null, p_arrondi: t("arrondi") || "aucun", p_vides: t("tous") !== "1", p_appliquer: true,
  });
  // (l'aperçu se rejoue à l'écran, et dit lui-même ce qui ne va pas)
  if (error) return page({ remise: t("remise"), arrondi: t("arrondi"), tous: t("tous") });
  const r = data as { declinaisons: number };
  rafraichirVitrine(slug);
  return page({ ok: `${r.declinaisons} prix pro posé${r.declinaisons > 1 ? "s" : ""}, ${t("remise").replace(".", ",")} % sous le prix public.`, serie: r.declinaisons ? "1" : "" });
}
