import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { bilanEnvoi, bilanReception, pieceCochee } from "@/lib/gestion/envois";

/* ============================================================================
   ENTRE MAGASINS — « Envoyé » (les pièces cochées partent de ce lieu), « Reçu »
   (elles sont arrivées), et le pas en arrière d'un geste fait par erreur. La
   base revérifie le rôle, le lieu de la personne et l'état de la commande ; un
   geste envoyé deux fois ne compte qu'une fois (…_envois_entre_magasins).
   ========================================================================== */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/;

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
  const lieu = String(f.get("lieu") ?? "");
  const retour = (m: string, ok = false) =>
    vers(`/gestion/${slug}/stock/envois?${new URLSearchParams({ ...(UUID.test(lieu) ? { lieu } : {}), ...(ok ? { ok: m } : { erreur: m }) })}`);
  const refus = (e: { hint?: string; message: string }) => retour(e.hint === "role" ? "Votre rôle dans l'équipe ne permet pas ce geste." : `${e.message.replace(/\.$/, "")}.`);
  const sb = await clientSession();
  const p_boutique_id = boutique.boutique_id;

  // Le bouton « Annuler » d'une ligne vit dans le même formulaire que ses cases.
  const defaire = String(f.get("defaire") ?? "");
  if (defaire) {
    if (!UUID.test(defaire)) return retour("Envoi introuvable.");
    const { data, error } = await sb.rpc("gestion_defaire_envoi", { p_boutique_id, p_envoi: defaire });
    if (error) return refus(error);
    const r = data as { numero: string; recue: boolean; de: string; vers: string };
    return retour(r.recue ? `${r.numero} : la pièce est de nouveau en route vers ${r.vers}.` : `${r.numero} : la pièce est de nouveau à ${r.de}, à envoyer.`, true);
  }

  switch (String(f.get("geste") ?? "")) {
    case "envoyer": {
      const pieces = f.getAll("p").map((x) => pieceCochee(String(x))).filter((x) => x !== null);
      if (!pieces.length) return retour("Cochez au moins une pièce à envoyer.");
      const { data, error } = await sb.rpc("gestion_envoyer_pieces", { p_boutique_id, p_de: UUID.test(String(f.get("de"))) ? String(f.get("de")) : null, p_pieces: pieces });
      if (error) return refus(error);
      return retour(bilanEnvoi(data as { pieces: number; deja: number; vers: string[] }), true);
    }
    case "recevoir": {
      const envois = f.getAll("e").map(String).filter((x) => UUID.test(x));
      if (!envois.length) return retour("Cochez au moins une pièce reçue.");
      const { data, error } = await sb.rpc("gestion_recevoir_pieces", { p_boutique_id, p_envois: envois });
      if (error) return refus(error);
      return retour(bilanReception(data as { pieces: number; completes: string[] }), true);
    }
    default:
      return retour("Geste inconnu.");
  }
}
