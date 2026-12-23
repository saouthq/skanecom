import { boutiqueDe } from "@/lib/console/equipe-serveur";
import { acces, clientSession } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { ipDe, messageBase, vers, versAvecErreur } from "@/lib/console/http";
import { reponseExport } from "@/lib/gestion/export-serveur";

/* Les données d'une boutique, à remettre à son propriétaire (alpha, N067).
   Par la même porte que lui : un accès support de quinze minutes, avec son
   motif, que son équipe voit et que le journal garde ; la base relit alors le
   rôle à chaque tableau. Aucune clé de service ici. L'accès se referme avec
   le téléchargement.
   Un lien (GET), pour que le navigateur enregistre le fichier ; un autre site
   ne peut pas le faire suivre à l'administrateur (Sec-Fetch-Site). */

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = `/boutiques/${slug}/depart`;
  const a = await acces();
  if (a.etat === "anonyme") return vers("/connexion");
  if (a.etat === "refuse") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  if (!["same-origin", "none", null].includes(req.headers.get("sec-fetch-site"))) return new Response("Origine refusée", { status: 403 });
  if (a.role !== "super_admin") return versAvecErreur(page, "Seul un super-administrateur télécharge les données d'une boutique.");
  const b = await boutiqueDe(slug);
  if (!b) return new Response("Boutique introuvable", { status: 404 });
  const u = new URL(req.url).searchParams;
  const quoi = u.get("quoi") === "photos" ? "photos" : "tout";
  const partie = Math.max(1, Math.trunc(Number(u.get("partie") ?? 1)) || 1);

  const service = clientService(ipDe(req));
  const { error } = await service.rpc("console_ouvrir_support", {
    p_acteur: a.user.id, p_boutique_id: b.id, p_role: "admin", p_motif: quoi === "tout" ? "Télécharger vos données pour vous les remettre" : "Télécharger vos photos pour vous les remettre", p_minutes: 15,
  });
  if (error) return versAvecErreur(page, messageBase(error));
  const sb = await clientSession();
  const r = await reponseExport((n, x) => sb.rpc(n, x), { id: b.id, slug: b.slug, nom: b.nom }, quoi, partie, req,
    () => service.rpc("console_fermer_support", { p_acteur: a.user.id, p_boutique_id: b.id }));
  return r instanceof Response ? r : versAvecErreur(page, r.erreur);
}
