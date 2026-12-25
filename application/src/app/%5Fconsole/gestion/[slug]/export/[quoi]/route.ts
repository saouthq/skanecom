import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { vers } from "@/lib/console/http";
import { EXPORTS, catalogueCsv, versCsv, type ExportCatalogue } from "@/lib/gestion/export";
import { reponseExport } from "@/lib/gestion/export-serveur";
import { urlFichier } from "@/lib/photos";
import { lieuDemande } from "@/lib/gestion/lieux";
import { nomsEquipe } from "@/lib/gestion/noms";

/* ============================================================================
   TÉLÉCHARGER UN EXPORT (B8) — /gestion/<boutique>/export/<jeu>, un fichier
   CSV. La base revérifie le rôle (propriétaire, admin) et trace l'export.
   « tout » : l'archive de toutes les données ; « photos » : celle des photos
   (?partie=2 au-delà de deux cents).
   Jamais en cache : ce sont les données des clients.
   ========================================================================== */

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string; quoi: string }> }) {
  const { slug, quoi } = await params;
  const entier = quoi === "tout" || quoi === "photos" ? quoi : null;
  if (!entier && !EXPORTS[quoi]) return new Response("Export inconnu", { status: 404 });
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const sb = await clientSession();
  if (entier) {
    const partie = Math.max(1, Math.trunc(Number(new URL(req.url).searchParams.get("partie") ?? 1)) || 1);
    const r = await reponseExport((n, x) => sb.rpc(n, x), { id: boutique.boutique_id, slug, nom: boutique.nom }, entier, partie, req);
    return r instanceof Response ? r
      : vers(`/gestion/${slug}/reglages/donnees?${new URLSearchParams({ erreur: r.erreur, dans: "donnees" })}#t-donnees`);
  }
  // Les commandes d'une période (tableau de bord, « Une période précise ») : ?du=AAAA-MM-JJ&au=AAAA-MM-JJ.
  const u = new URL(req.url);
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const du = u.searchParams.get("du") ?? "", au = u.searchParams.get("au") ?? "";
  const periode = (quoi === "commandes" || quoi === "tva" || quoi === "factures" || quoi === "inventaire" || quoi === "caisse") && DATE.test(du) && DATE.test(au);
  // La TVA se déclare d'un mois à l'autre : sans ses dates, pas de fichier (…_tva_du_mois).
  if (quoi === "tva" && !periode) return vers(`/gestion/${slug}/encaissements/tva`);
  if (quoi === "factures" && !periode) return vers(`/gestion/${slug}/encaissements/factures`);
  if (quoi === "caisse" && !periode) return vers(`/gestion/${slug}/encaissements/caisse`);
  if (quoi === "inventaire" && !periode) return vers(`/gestion/${slug}/encaissements/inventaire`);
  // Le stock au soir d'un jour (…_stock_au) : ?le=AAAA-MM-JJ.
  const le = u.searchParams.get("le") ?? "";
  if (quoi === "stock-au" && !DATE.test(le)) return vers(`/gestion/${slug}/encaissements/stock`);
  const { data, error } = quoi === "stock-au"
    ? await sb.rpc("gestion_export_stock_au", { p_boutique_id: boutique.boutique_id, p_le: le, p_lieu: lieuDemande(u.searchParams.get("lieu") ?? undefined) })
    : quoi === "inventaire"
    ? await sb.rpc("gestion_export_inventaire", { p_boutique_id: boutique.boutique_id, p_du: du, p_au: au, p_lieu: lieuDemande(u.searchParams.get("lieu") ?? undefined) })
    : quoi === "caisse"
    ? await sb.rpc("gestion_export_caisse", { p_boutique_id: boutique.boutique_id, p_du: du, p_au: au, p_lieu: lieuDemande(u.searchParams.get("lieu") ?? undefined) })
    : quoi === "tva"
    ? await sb.rpc("gestion_export_tva", { p_boutique_id: boutique.boutique_id, p_du: du, p_au: au, p_lieu: lieuDemande(u.searchParams.get("lieu") ?? undefined) })
    : quoi === "factures"
    ? await sb.rpc("gestion_export_factures", { p_boutique_id: boutique.boutique_id, p_du: du, p_au: au })
    : periode
    ? await sb.rpc("gestion_export_commandes_periode", { p_boutique_id: boutique.boutique_id, p_du: du, p_au: au })
    : quoi === "catalogue"
      ? await sb.rpc("gestion_export_catalogue", { p_boutique_id: boutique.boutique_id })
      : await sb.rpc("gestion_export", { p_boutique_id: boutique.boutique_id, p_quoi: quoi });
  if (error && quoi === "inventaire" && error.hint === "date") return vers(`/gestion/${slug}/encaissements/inventaire`);
  if (error && quoi === "stock-au" && error.hint === "date") return vers(`/gestion/${slug}/encaissements/stock`);
  if (error) {
    const message = error.hint === "role" ? "Seuls le propriétaire et l'administrateur exportent les données." : error.hint === "periode" ? `${error.message}.` : error.message;
    return vers(`/gestion/${slug}/reglages/donnees?${new URLSearchParams({ erreur: message, dans: "donnees" })}#t-donnees`);
  }
  const jour = new Intl.DateTimeFormat("fr-CA", { timeZone: "Africa/Tunis" }).format(new Date());
  // Le comptable lit un nom, pas une adresse e-mail.
  if (quoi === "inventaire") {
    const nomDe = await nomsEquipe(boutique.boutique_id);
    for (const l of (data ?? []) as { compte_par: string | null }[]) l.compte_par = nomDe(l.compte_par);
  }
  const csv = quoi === "catalogue"
    ? catalogueCsv(data as ExportCatalogue, (chemin) => new URL(urlFichier(chemin), req.url).href)
    : versCsv(quoi, (data ?? []) as Record<string, unknown>[]);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${slug}-${quoi}-${quoi === "stock-au" ? le : periode ? `${du}_${au}` : jour}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
