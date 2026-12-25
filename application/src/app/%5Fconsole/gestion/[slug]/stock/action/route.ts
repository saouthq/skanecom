import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { messageCatalogue } from "@/lib/gestion/catalogue";
import { litVus, phraseARecompter } from "@/lib/gestion/comptage";
import { enNombre } from "@/lib/gestion/mots";

/* ============================================================================
   LE STOCK — l'inventaire en série. Un formulaire ordinaire : v_<variante> =
   quantité comptée ; la base journalise les écarts (gestion_inventaire) et
   revérifie le rôle. Réponse : la page de l'inventaire, sur le même rayon.
   ========================================================================== */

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
  const rayon = new URL(req.url).searchParams.get("rayon") ?? "";
  const lieuDit = new URL(req.url).searchParams.get("lieu") ?? "";
  const lieu = /^[0-9a-f-]{36}$/.test(lieuDit) ? lieuDit : null;
  const page = `/gestion/${slug}/stock/inventaire?rayon=${encodeURIComponent(rayon)}${lieu ? `&lieu=${lieu}` : ""}`;
  const retour = (m: string, ok = false) => vers(`${page}&${new URLSearchParams(ok ? { ok: m } : { erreur: m })}`);
  if (String(f.get("action")) !== "inventaire") return retour("Geste inconnu.");

  const comptes: Record<string, string> = {};
  for (const [k, v] of f.entries()) {
    if (k.startsWith("v_") && String(v).trim()) comptes[k.slice(2)] = String(v).trim();
  }
  if (!Object.keys(comptes).length) return retour("Rien de compté : tapez au moins une quantité.");
  const vus = litVus(f.get("vus"));
  const sb = await clientSession();
  // Plusieurs lieux de stock : on a compté un lieu.
  const { data, error } = lieu
    ? await sb.rpc("gestion_inventaire_lieu", { p_boutique_id: boutique.boutique_id, p_lieu_id: lieu, p_comptes: comptes, p_note: String(f.get("note") ?? "") || null, p_vus: vus })
    : await sb.rpc("gestion_inventaire", { p_boutique_id: boutique.boutique_id, p_comptes: comptes, p_note: String(f.get("note") ?? "") || null, p_vus: vus });
  if (error) return retour(messageCatalogue(error.hint, error.message));
  const r = data as { ecarts: number; confirmes: number; pieces: number; manquent?: { sku: string | null; manque: number }[]; a_recompter?: string[] };
  // Moins sur l'étagère que de pièces promises : une commande en cours ne partira pas entière.
  const manquent = (r.manquent ?? []).length
    ? ` Attention : il manque ${(r.manquent ?? []).map((m) => `${m.manque} pièce${m.manque > 1 ? "s" : ""} promise${m.manque > 1 ? "s" : ""} de ${m.sku ?? "une référence"}`).join(", ")} — vérifiez les commandes en cours.`
    : "";
  const pieces = r.pieces ? ` (${r.pieces > 0 ? "+" : "−"}${enNombre(Math.abs(r.pieces))} pièce${Math.abs(r.pieces) > 1 ? "s" : ""})` : "";
  // Vendue pendant qu'on comptait : le compte ne vaut plus, la vente reste (alpha, Mourad N081).
  const bouge = r.a_recompter ?? [];
  const aRecompter = phraseARecompter(bouge);
  if (bouge.length && !r.ecarts && !r.confirmes) return retour(aRecompter, true);
  return retour(
    (r.ecarts
      ? `Inventaire enregistré : ${enNombre(r.ecarts)} écart${r.ecarts > 1 ? "s" : ""} corrigé${r.ecarts > 1 ? "s" : ""}${pieces}, ${enNombre(r.confirmes)} confirmé${r.confirmes > 1 ? "s" : ""}. Les corrections sont au journal du stock.`
      : `Inventaire enregistré : ${r.confirmes > 1 ? `les ${enNombre(r.confirmes)} comptés sont justes` : "le compte est juste"}, rien à corriger.`) + (aRecompter ? ` ${aRecompter}` : "") + manquent,
    true,
  );
}
