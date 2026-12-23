import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { changementsGrille, phraseGrille } from "@/lib/gestion/grille";

/* Enregistrer la grille : les seules cases changées, toutes ou aucune (la base juge chaque ligne). */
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

  const champs = [...(await req.formData()).entries()].map(([k, v]) => [k, String(v)] as [string, string]);
  const f = new Map(champs);
  const page = (m: Record<string, string>) => vers(`/gestion/${slug}/produits/saisie?${new URLSearchParams(Object.fromEntries(
    Object.entries({ q: f.get("q") ?? "", rayon: f.get("rayon") ?? "", marque: f.get("marque") ?? "", manque: f.get("manque") ?? "", page: f.get("page") ?? "", ...m }).filter(([, x]) => x)))}`);
  const { lignes, fautes } = changementsGrille(champs);
  if (fautes.length) return page({ erreur: `Rien n'est enregistré. ${fautes.slice(0, 5).join(" ; ")}${fautes.length > 5 ? `, et ${fautes.length - 5} autres` : ""}. Écrivez par exemple 12,500.` });
  if (!lignes.length) return page({ ok: "Rien n'a changé." });

  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_enregistrer_grille", { p_boutique_id: boutique.boutique_id, p_lignes: lignes });
  if (error) return page({ erreur: error.hint === "role" ? "Seuls le propriétaire et les administrateurs changent les prix." : `Rien n'est enregistré. ${error.message.replace(/\.$/, "")}.` });
  rafraichirVitrine(slug);
  return page({ ok: phraseGrille(data as { changes: number; barres_tombes: number }) });
}
