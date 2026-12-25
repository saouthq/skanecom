import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { arriveDepuis, type AvantDePartir } from "@/lib/gestion/avant-de-partir";
import { envoyerApres } from "@/lib/gestion/skanfact";

/* ============================================================================
   LES GESTES GROUPÉS DE LA LISTE — les cases cochées (`n`, un numéro chacune)
   et le geste : « expedier » (remettre au livreur, avec le transporteur
   tapé, sinon celui de chaque commande) ou « livrer » (le point du livreur :
   livrées, le livreur a encaissé). La base fait chaque commande comme un geste
   de sa fiche et nomme celles qu'elle laisse de côté (…_gestes_groupes.sql) ;
   puis les factures SkanFact partent, et la liste revient avec le bilan.
   ========================================================================== */

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  role: "Ce geste n'est pas dans votre rôle.",
  lot: "Cochez au moins une commande (200 au plus d'un coup).",
  motif: "Le nom du transporteur est trop long (80 caractères).",
};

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
  const geste = String(f.get("geste") ?? "");
  const etape = geste === "livrer" ? "expediees" : "a_preparer";
  const liste = `/gestion/${slug}`;
  const numeros = f.getAll("n").map((x) => String(x).trim()).filter(Boolean);

  const sb = await clientSession();
  // Un message arrivé pendant qu'on cochait : le lot attend qu'on l'ait lu (…_avant_de_partir ; clients N072).
  if (geste === "expedier" && numeros.length) {
    const { data: avant } = await sb.rpc("gestion_avant_de_partir", { p_boutique_id: boutique.boutique_id, p_numeros: numeros });
    const depuis = arriveDepuis((avant ?? []) as AvantDePartir[], f.getAll("vu").map(String));
    if (depuis) return versAvecErreur(liste, depuis, { etape });
  }
  const { data, error } = geste === "livrer"
    ? await sb.rpc("gestion_livrer_lot", { p_boutique_id: boutique.boutique_id, p_numeros: numeros, p_livree_le: String(f.get("livree_le") ?? "").trim() || null })
    : geste === "expedier"
      ? await sb.rpc("gestion_expedier_lot", {
          p_boutique_id: boutique.boutique_id, p_numeros: numeros, p_transporteur: String(f.get("transporteur") ?? "").trim() || null,
        })
      : { data: null, error: { hint: "", message: "Geste inconnu" } };
  if (error) return versAvecErreur(liste, (error.hint && MESSAGES[error.hint]) || error.message, { etape });
  const r = data as { faites: string[]; ignorees: string[]; attendent?: string[]; partis_apres?: string[]; a_recevoir_millimes?: number };
  if (r.faites.length) await envoyerApres(boutique.boutique_id);
  const bilan = new URLSearchParams({ etape, fait: `lot-${geste}`, n: String(r.faites.length) });
  // Le point du livreur : ce qu'il doit remettre pour ces colis, redit après le geste (alpha, Mourad R4).
  if (r.a_recevoir_millimes) bilan.set("recevoir", String(r.a_recevoir_millimes));
  if (r.ignorees.length) bilan.set("ignorees", r.ignorees.join(","));
  // Parties après le jour dit : encore en route, et nommées (alpha, Mourad N088).
  if (r.partis_apres?.length) bilan.set("partis", r.partis_apres.join(","));
  // Elles attendent une pièce d'un autre magasin : pas parties, et dites à part.
  if (r.attendent?.length) bilan.set("attendent", r.attendent.join(","));
  // Les colis qu'on vient de remettre : leur tournée s'envoie depuis le bilan, sans ceux d'hier
  // encore en route. Au-delà de 60, l'adresse serait trop longue : l'onglet « Expédiées » prend le relais.
  if (geste === "expedier" && r.faites.length && r.faites.length <= 60) bilan.set("colis", r.faites.join(","));
  return vers(`${liste}?${bilan}`);
}
