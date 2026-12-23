import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";

/* Annuler le dernier « Prix en série » (24 heures) : chaque déclinaison
   revient à son prix d'avant, sauf celles retouchées depuis (revue de Luna,
   doc. 3, C1). */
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
  const serie = String(f.get("serie") ?? "").trim();
  const page = (p: Record<string, string>) => vers(`/gestion/${slug}/produits/prix?${new URLSearchParams(p)}`);
  if (!/^[0-9a-f-]{36}$/.test(serie)) return page({ erreur: "Ce changement de prix est introuvable." });

  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_annuler_prix_serie", { p_boutique_id: boutique.boutique_id, p_serie_id: serie });
  if (error) return page({ erreur: error.hint === "role" ? "Seuls la propriétaire et les administrateurs changent les prix." : error.message });
  const r = data as { rendus: number; pro_rendus: number; laisses: number };
  rafraichirVitrine(slug);
  const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
  return page({
    // (une série de prix pro seulement, posée depuis « Saisie en série », ne touche pas au prix public)
    ok: `Changement annulé : ${r.rendus || !r.pro_rendus ? `${r.rendus} prix revenu${r.rendus > 1 ? "s" : ""} à l'ancien${r.pro_rendus ? `, ${r.pro_rendus} prix pro aussi` : ""}` : `${r.pro_rendus} prix pro revenu${r.pro_rendus > 1 ? "s" : ""} comme avant`}.`
      + (r.laisses ? ` ${pluriel(r.laisses, "déclinaison")} retouchée${r.laisses > 1 ? "s" : ""} depuis ${r.laisses > 1 ? "gardent leur" : "garde son"} prix.` : ""),
  });
}
