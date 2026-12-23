import { chargeCadre } from "@/lib/boutique";
import { supabase } from "@/lib/supabase";
import { ipDe } from "@/lib/console/http";
import { pagePrivee } from "@/lib/page-privee";

/* Une page vue de la vitrine (components/MesureAudience.tsx, réglage
   vitrine.statistiques), ou un article ajouté au panier (evenement :
   « panier »), ou sur la page de vente le produit regardé et la commande
   commencée (« fiche », « commande » : public.compter_etape). L'adresse IP et le navigateur ne servent qu'à calculer, ici,
   une clé — leur empreinte — que la base sale du sel du jour
   (public.compter_vue, compter_ajout_panier) : ni l'une ni l'autre n'est
   gardée. La campagne du lien d'arrivée (utm_campaign) range la visite ;
   sa source (utm_source) l'emporte sur le site d'où l'on vient. Les robots
   (moteurs, aperçus de liens) ne comptent pas. Réponse vide, toujours. */

export const dynamic = "force-dynamic";

const ROBOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|embedly|lighthouse|pingdom|uptime|monitor|curl|wget|python|httpclient/i;

const rien = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

async function empreinte(texte: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte));
  return [...new Uint8Array(h)].map((o) => o.toString(16).padStart(2, "0")).join("");
}

function appareilDe(ua: string): "telephone" | "tablette" | "ordinateur" {
  if (/ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))/i.test(ua)) return "tablette";
  if (/mobi|iphone|ipod|android|windows phone|opera mini/i.test(ua)) return "telephone";
  return "ordinateur";
}

export async function POST(req: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || ROBOTS.test(ua)) return rien();
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre?.statistiques) return rien();
  const corps = (await req.json().catch(() => null)) as
    { chemin?: unknown; source?: unknown; campagne?: unknown; support?: unknown; evenement?: unknown; lcp?: unknown; inp?: unknown; cls?: unknown } | null;
  const chemin = typeof corps?.chemin === "string" ? corps.chemin.slice(0, 300) : "";
  if (!chemin.startsWith("/") || pagePrivee(chemin)) return rien();
  if (corps?.evenement === "vitesse") {
    // La vitesse mesurée par le navigateur (MesureAudience) : rangée par genre de page et par appareil.
    const nombre = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
    const genre = chemin === "/" ? "accueil" : /^\/(categorie|catalogue)(\/|$)/.test(chemin) ? "rayon" : chemin.startsWith("/produit/") ? "fiche" : "autre";
    const { error } = await supabase.rpc("compter_vitesse", {
      p_boutique_id: cadre.boutique.id, p_genre: genre, p_appareil: appareilDe(ua),
      p_lcp: Math.round(nombre(corps.lcp)), p_inp: Math.round(nombre(corps.inp)), p_cls: Math.min(nombre(corps.cls), 99),
    });
    if (error) console.error(`compter_vitesse (${boutique}) : ${error.message}`);
    return rien();
  }
  if (corps?.evenement === "panier") {
    const cle = await empreinte(`${ipDe(req) ?? "?"}|${ua}`);
    const { error } = await supabase.rpc("compter_ajout_panier", { p_boutique_id: cadre.boutique.id, p_cle: cle });
    if (error) console.error(`compter_ajout_panier (${boutique}) : ${error.message}`);
    return rien();
  }
  if (corps?.evenement === "fiche" || corps?.evenement === "commande") {
    const cle = await empreinte(`${ipDe(req) ?? "?"}|${ua}`);
    const { error } = await supabase.rpc("compter_etape", { p_boutique_id: cadre.boutique.id, p_cle: cle, p_etape: corps.evenement === "fiche" ? 1 : 3 });
    if (error) console.error(`compter_etape (${boutique}) : ${error.message}`);
    return rien();
  }
  // La source : le nom de domaine du site d'où l'on vient — jamais la boutique elle-même.
  let source: string | null = null;
  if (typeof corps?.source === "string" && corps.source) {
    try {
      const hote = new URL(corps.source).hostname.toLowerCase();
      if (hote && hote !== (req.headers.get("host") ?? "").split(":")[0].toLowerCase()) source = hote.slice(0, 120);
    } catch {
      // une source illisible ne compte pas
    }
  }
  // Le lien d'une campagne dit lui-même d'où il vient (une publicité ouverte
  // dans l'application Instagram n'a souvent aucun référent).
  const support = typeof corps?.support === "string" ? corps.support.toLowerCase().replace(/[^a-z0-9.-]+/g, "").slice(0, 60) : "";
  if (support) source = support;
  const campagne = typeof corps?.campagne === "string" && corps.campagne.trim() ? corps.campagne.slice(0, 120) : null;
  const cle = await empreinte(`${ipDe(req) ?? "?"}|${ua}`);
  const { error } = await supabase.rpc("compter_vue", {
    p_boutique_id: cadre.boutique.id, p_cle: cle, p_chemin: chemin, p_source: source, p_appareil: appareilDe(ua), p_campagne: campagne,
  });
  if (error) console.error(`compter_vue (${boutique}) : ${error.message}`);
  return rien();
}
