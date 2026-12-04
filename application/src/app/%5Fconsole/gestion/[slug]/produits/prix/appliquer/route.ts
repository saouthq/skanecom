import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";

/* Appliquer les prix en série vus à l'aperçu (même choix, rejoué en base). */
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
  const choix = { marque: t("marque"), rayon: t("rayon"), q: t("q"), produits: t("produits"), arrondi: t("arrondi") || "aucun" };
  const choisis = choix.produits.split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200);
  const page = (p: Record<string, string>) => vers(`/gestion/${slug}/produits/prix?${new URLSearchParams(Object.fromEntries(Object.entries(p).filter(([, x]) => x)))}`);
  const pourcent = Number(t("pourcent"));
  const avecPro = t("pro") === "1";
  if (!Number.isFinite(pourcent) || pourcent === 0) return page({ ...choix, erreur: "Pourcentage illisible." });

  const sb = await clientSession();
  let categorie: string | null = null;
  if (choix.rayon) {
    const { data: c } = await sb.from("categories").select("id").eq("boutique_id", boutique.boutique_id).eq("slug", choix.rayon).maybeSingle();
    categorie = (c as { id: string } | null)?.id ?? null;
    if (!categorie) return page({ ...choix, pourcent: t("pourcent"), erreur: "Ce rayon n'existe plus." });
  }
  const { data, error } = await sb.rpc("gestion_prix_en_serie", {
    p_boutique_id: boutique.boutique_id, p_marque: choix.marque || null, p_categorie_id: categorie,
    p_recherche: choix.q || null, p_produits: choisis.length ? choisis : null, p_pourcent: pourcent, p_arrondi: choix.arrondi, p_appliquer: true, p_avec_pro: avecPro,
  });
  if (error) return page({ ...choix, pourcent: t("pourcent"), erreur: error.hint === "role" ? "Seuls la propriétaire et les administrateurs changent les prix." : error.message });
  const r = data as { declinaisons: number; produits: number; avec_prix_pro: number };
  rafraichirVitrine(slug);
  return page({
    ...choix,
    ok: `${r.declinaisons} prix changé${r.declinaisons > 1 ? "s" : ""} sur ${r.produits} produit${r.produits > 1 ? "s" : ""} (${pourcent > 0 ? "+" : ""}${String(pourcent).replace(".", ",")} %). ${avecPro && r.avec_prix_pro ? " Les prix pro ont suivi." : r.avec_prix_pro ? " Les prix pro n'ont pas changé." : ""} La vitrine les montre dès maintenant ; « Annuler ce changement » reste possible 24 heures.`,
  });
}
