import { headers } from "next/headers";
import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { adresseVitrine } from "@/lib/console/libelles";
import { cadreDeGestion } from "@/lib/gestion/pages";
import { avecRegard, cheminDeVitrine } from "@/lib/gestion/regard";
import { etatMaintenance } from "@/lib/maintenance";

/* « Voir sur la vitrine » (lib/gestion/regard.ts) : la page demandée, telle que les visiteurs la voient si
   la boutique est ouverte ; derrière une page d'attente, ouverte à ce membre pour deux heures. Une boutique
   encore fermée à tous ramène aux premiers pas, où elle s'ouvre à l'équipe d'un bouton. */
export const dynamic = "force-dynamic";

const va = (ou: string) => new Response(null, { status: 307, headers: { location: ou, "cache-control": "no-store" } });

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return va(await versConnexion());
  if (a.etat === "aucune") return va("/refuse");
  if (a.etat === "aal1") return va("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const chemin = cheminDeVitrine(new URL(req.url).searchParams.get("chemin"));
  const sb = await clientSession();
  const [cadre, hoteConsole] = await Promise.all([cadreDeGestion(sb, boutique.boutique_id), headers().then((h) => h.get("host"))]);
  const hote = cadre?.boutique.hote_principal ?? null;
  if (!hote || boutique.statut === "en_preparation") return va(`/gestion/${slug}/aujourdhui`);
  const vitrine = adresseVitrine(hote, hoteConsole);
  const attente = await etatMaintenance();
  if (boutique.statut !== "active" || !(attente.plateforme || attente.boutiques[slug])) return va(`${vitrine}${chemin}`);
  const { data: jeton } = await sb.rpc("gestion_regard", { p_boutique_id: boutique.boutique_id });
  return va(`${vitrine}${typeof jeton === "string" ? avecRegard(chemin, jeton) : chemin}`);
}
