import type { EcranReassort } from "@/lib/gestion/reassort";
import { prixTapes } from "@/lib/gestion/achats";
import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { messageReception } from "@/lib/gestion/reception";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";

/* ============================================================================
   ENREGISTRER UNE RÉCEPTION — un formulaire HTML ordinaire : une quantité
   par déclinaison (`q:<id>`), la note du bon de livraison. Les quantités
   vides ou nulles sont ignorées ; la base passe le reste en un seul geste,
   tout ou rien (…_reception_arrivage.sql), avec la session du membre.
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
  const page = `/gestion/${slug}/produits/reception`;
  const lignes: { variante_id: string; quantite: string }[] = [];
  for (const [cle, brut] of f.entries()) {
    if (!cle.startsWith("q:")) continue;
    const quantite = String(brut).replace(/\s/g, "");
    if (quantite === "" || quantite === "0") continue;
    lignes.push({ variante_id: cle.slice(2), quantite });
  }

  const sb = await clientSession();
  // Plusieurs lieux de stock : les pièces entrent dans le lieu choisi.
  const lieuDit = String(f.get("lieu") ?? "");
  const lieu = /^[0-9a-f-]{36}$/.test(lieuDit) ? lieuDit : null;
  const note = String(f.get("note") ?? "").trim() || null;
  // Les prix d'achat du bon : un champ laissé vide ne change rien.
  const prix = f.has("achats") ? prixTapes(f, lignes.map((l) => l.variante_id))?.filter((l) => l.prix_achat !== null) : [];
  if (!prix) return versAvecErreur(page, messageReception("prix_achat", ""));
  const { data, error } = prix.length
    ? await sb.rpc("gestion_reception_prix", { p_boutique_id: boutique.boutique_id, p_lignes: lignes, p_commentaire: note, p_prix: prix, p_lieu_id: lieu })
    : await sb.rpc(lieu ? "gestion_reception_lieu" : "gestion_reception", {
        p_boutique_id: boutique.boutique_id,
        ...(lieu ? { p_lieu_id: lieu } : {}),
        p_lignes: lignes,
        p_commentaire: note,
      });
  if (error) return versAvecErreur(page, messageReception(error.hint, error.message));
  const r = data as { declinaisons: number; pieces: number; prix_changes?: number };
  // Le stock reçu paraît tout de suite sur les fiches.
  rafraichirVitrine(slug);
  // Venu de la fiche d'un produit : la page de retour le garde (son filtre, et le lien vers la fiche).
  const produit = String(f.get("produit") ?? "");
  const suite: Record<string, string> = /^[0-9a-f-]{36}$/.test(produit) ? { produit, q: String(f.get("filtre") ?? "").slice(0, 120) } : {};
  // Des pièces attendues (« Prévenez-moi ») reviennent : la suite, c'est prévenir ceux qui les attendaient.
  const recues = new Set(lignes.map((l) => l.variante_id));
  const { data: ecran } = await sb.rpc("gestion_alertes_retour", { p_boutique_id: boutique.boutique_id });
  const prevenir = ((ecran as EcranReassort | null)?.pieces ?? []).filter((x) => recues.has(x.variante_id)).reduce((n, x) => n + x.a_prevenir.length, 0);
  if (prevenir > 0) suite.prevenir = String(prevenir);
  return vers(`${page}?${new URLSearchParams({ recues: String(r.pieces), declinaisons: String(r.declinaisons), ...(r.prix_changes ? { prix: String(r.prix_changes) } : {}), ...suite })}`);
}
