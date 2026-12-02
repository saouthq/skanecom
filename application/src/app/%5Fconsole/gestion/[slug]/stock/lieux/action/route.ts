import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { messageCatalogue } from "@/lib/gestion/catalogue";

/* ============================================================================
   LES LIEUX DE STOCK — créer, régler, retirer un lieu. La base revérifie le
   rôle (propriétaire, administrateur) et les règles (un lieu plein ne se
   retire pas, un seul sert les commandes, un seul reçoit les arrivages).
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
  const texte = (cle: string) => String(f.get(cle) ?? "").trim();
  const page = `/gestion/${slug}/stock/lieux`;
  const retour = (m: string, ok = false) => vers(`${page}?${new URLSearchParams(ok ? { ok: m } : { erreur: m })}`);
  const refus = (e: { hint?: string; message: string }) =>
    retour(["nom", "nombre", "plein", "role_lieu", "lieu"].includes(e.hint ?? "") ? `${e.message}.` : messageCatalogue(e.hint, e.message));
  const sb = await clientSession();
  const lieu = /^[0-9a-f-]{36}$/.test(texte("lieu")) ? texte("lieu") : null;

  switch (texte("action")) {
    case "enregistrer": {
      const nom = texte("nom");
      const { error } = await sb.rpc("gestion_enregistrer_lieu", {
        p_boutique_id: boutique.boutique_id, p_lieu_id: lieu, p_nom: nom,
        p_sert_les_commandes: f.get("sert") !== null ? true : null, p_recoit_les_arrivages: f.get("recoit") !== null ? true : null,
      });
      if (error) return refus(error);
      return retour(lieu ? `« ${nom} » est enregistré.` : `« ${nom} » est créé.`, true);
    }
    case "retirer": {
      if (!lieu) return retour("Lieu introuvable.");
      const { error } = await sb.rpc("gestion_retirer_lieu", { p_boutique_id: boutique.boutique_id, p_lieu_id: lieu });
      if (error) return refus(error);
      return retour("Le lieu est retiré.", true);
    }
    default:
      return retour("Geste inconnu.");
  }
}
