import { accesEquipe, clientSession } from "@/lib/console/session";
import { memeOrigine } from "@/lib/console/http";
import { PEUT_CONFIRMER } from "@/lib/gestion/libelles";
import { envoyerCourrielsCommandes } from "@/lib/courriels/commandes";
import { envoyerMessagesCommandes } from "@/lib/messages/commandes";
import { enFond } from "@/lib/en-fond";

/* ============================================================================
   MODIFIER UNE COMMANDE PAS ENCORE PARTIE — l'écran de la commande
   (ModifierCommande.tsx) envoie les lignes voulues : « simuler » rend le
   nouveau chiffrage sans rien écrire ; sinon, enregistré au total vu
   (public.gestion_modifier_commande : stock rendu puis réservé, ce qui était
   commandé au prix convenu, le reste au prix du jour, journal tenu).
   Réponse JSON, toujours.
   ========================================================================== */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; numero: string }> }) {
  const repond = (corps: unknown, status = 200) => Response.json(corps, { status, headers: { "cache-control": "no-store" } });
  if (!memeOrigine(req)) return repond({ ok: false, raison: "origine" }, 403);
  const { slug, numero } = await params;
  const a = await accesEquipe();
  if (a.etat !== "ok") return repond({ ok: false, raison: "session" }, 401);
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return repond({ ok: false, raison: "introuvable" }, 404);
  if (!PEUT_CONFIRMER.includes(boutique.role)) return repond({ ok: false, raison: "role" }, 403);

  const corps = (await req.json().catch(() => null)) as { lignes?: unknown; simuler?: unknown; total?: unknown; ajustements?: unknown } | null;
  const lignes = Array.isArray(corps?.lignes)
    ? corps.lignes.flatMap((l) => {
        const o = l as { ligne_id?: unknown; variante_id?: unknown; quantite?: unknown; prix?: unknown };
        const q = Number(o.quantite);
        return typeof o.variante_id === "string" && Number.isInteger(q) && q > 0 && q <= 999 ? [{ variante_id: o.variante_id, quantite: q,
          // La ligne d'avant qu'elle continue (elle en garde le prix), et le prix du jour s'il a été demandé.
          ...(typeof o.ligne_id === "string" ? { ligne_id: o.ligne_id } : {}), ...(o.prix === "jour" ? { prix: "jour" } : {}) }] : [];
      })
    : [];
  const simuler = corps?.simuler !== false;
  const total = typeof corps?.total === "number" && Number.isSafeInteger(corps.total) ? corps.total : null;

  // La remise et la livraison offerte (direction) : ce qui est dit seulement, la base revérifie le rôle et le montant.
  const dits = corps?.ajustements && typeof corps.ajustements === "object" ? (corps.ajustements as { remise_millimes?: unknown; livraison_offerte?: unknown }) : null;
  const ajustements = dits && {
    ...(typeof dits.remise_millimes === "string" ? { remise_millimes: dits.remise_millimes } : {}),
    ...(typeof dits.livraison_offerte === "boolean" ? { livraison_offerte: dits.livraison_offerte } : {}),
  };

  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_modifier_commande", {
    p_boutique_id: boutique.boutique_id, p_numero: decodeURIComponent(numero), p_lignes: lignes, p_simuler: simuler, p_total_attendu: total, p_ajustements: ajustements,
  });
  if (error) return repond({ ok: false, raison: error.hint === "ajustement" ? "ajustement" : "erreur" }, error.hint === "ajustement" ? 403 : 500);
  // Enregistrée : le client en est prévenu, si la boutique envoie ces messages (…_client_prevenu).
  if ((data as { enregistree?: boolean } | null)?.enregistree) {
    enFond(envoyerCourrielsCommandes(boutique.boutique_id));
    enFond(envoyerMessagesCommandes(boutique.boutique_id));
  }
  return repond(data);
}
