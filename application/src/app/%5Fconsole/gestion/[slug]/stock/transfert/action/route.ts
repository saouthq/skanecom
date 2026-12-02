import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { messageCatalogue } from "@/lib/gestion/catalogue";

/* ============================================================================
   LE TRANSFERT EN SÉRIE — q:<variante> = quantité qui part, `de` et `vers` les
   deux lieux. La base revérifie le rôle et chaque quantité, et refuse le lot
   entier si le lieu de départ n'a pas assez d'une pièce (gestion_transferer_lot).
   ========================================================================== */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
  const de = String(f.get("de") ?? ""), versLieu = String(f.get("vers") ?? "");
  const page = `/gestion/${slug}/stock/transfert`;
  const retour = (m: string, ok = false) =>
    vers(`${page}?${new URLSearchParams({ ...(UUID.test(de) ? { de } : {}), ...(UUID.test(versLieu) ? { vers: versLieu } : {}), ...(ok ? { ok: m } : { erreur: m }) })}`);
  if (!UUID.test(de) || !UUID.test(versLieu)) return retour("Choisissez le lieu de départ et le lieu d'arrivée.");

  const lignes: { variante_id: string; quantite: string }[] = [];
  for (const [cle, brut] of f.entries()) {
    if (!cle.startsWith("q:")) continue;
    const quantite = String(brut).replace(/\s/g, "");
    if (quantite === "" || /^0+$/.test(quantite)) continue;
    lignes.push({ variante_id: cle.slice(2), quantite });
  }
  if (!lignes.length) return retour("Rien à transférer : tapez au moins une quantité.");

  const sb = await clientSession();
  const { data, error } = await sb.rpc("gestion_transferer_lot", {
    p_boutique_id: boutique.boutique_id, p_de: de, p_vers: versLieu, p_lignes: lignes, p_note: String(f.get("note") ?? "").trim() || null,
  });
  if (error) return retour(["lieu", "stock", "quantite"].includes(error.hint ?? "") ? `${error.message}.` : messageCatalogue(error.hint, error.message));
  const r = data as { declinaisons: number; pieces: number; de: string; vers: string };
  return retour(
    `${r.pieces} pièce${r.pieces > 1 ? "s" : ""} (${r.declinaisons} déclinaison${r.declinaisons > 1 ? "s" : ""}) transférée${r.pieces > 1 ? "s" : ""} de « ${r.de} » vers « ${r.vers} ». Le journal du stock garde le détail.`,
    true,
  );
}
