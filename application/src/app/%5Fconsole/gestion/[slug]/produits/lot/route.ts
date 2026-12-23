import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { retirerPhoto } from "@/lib/gestion/fichiers";
import { FILTRES_CATALOGUE, TRIS_CATALOGUE, type ListeProduits } from "@/lib/gestion/catalogue";

/* ============================================================================
   LES GESTES GROUPÉS DU CATALOGUE — la liste coche des produits (p) ou prend
   toute la liste filtrée (tous=1, avec ses filtres), et envoie un geste :
     · publier, brouillon, avant, pas_avant, rayon, marque — une seule
       fonction en base, qui garde l'avant pour l'annuler 24 heures
       (…_catalogue_lot) ;
     · prix — vers « Prix en série », avec ces produits ;
     · supprimer — la suppression d'un produit, une à une (ses règles :
       pas de commande ni de devis en cours, pas de lot) ;
     · annuler — le dernier geste groupé.
   La réponse revient sur la liste, avec ses filtres, et le message.
   ========================================================================== */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GESTES_LOT = ["publier", "brouillon", "avant", "pas_avant", "rayon", "marque"] as const;
const MAX_TOUS = 2000;
const MAX_PRIX = 200;
const MAX_SUPPRIMER = 100;

const liste3 = (noms: string[], total: number) =>
  `${noms.slice(0, 3).map((n) => `« ${n} »`).join(", ")}${total > 3 ? ` et ${total - 3} autre${total - 3 > 1 ? "s" : ""}` : ""}`;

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
  const t = (k: string) => String(f.get(k) ?? "").trim();
  const b = boutique.boutique_id;
  const sb = await clientSession();

  // Le retour sur la liste, telle qu'elle était (état, recherche, rayon, marque, tri, page).
  const filtre = FILTRES_CATALOGUE.find((x) => x.cle === t("filtre"))?.cle ?? "tous";
  const tri = TRIS_CATALOGUE.find((x) => x.cle === t("tri"))?.cle ?? "rayon";
  const vue = { filtre, q: t("q").slice(0, 60), rayon: /^[a-z0-9-]{1,80}$/.test(t("rayon")) ? t("rayon") : "", marque: t("marque").slice(0, 80), tri: tri === "rayon" ? "" : tri, page: /^\d{1,4}$/.test(t("page")) && t("page") !== "1" ? t("page") : "" };
  const retour = (m: Record<string, string>) =>
    vers(`/gestion/${slug}/produits?${new URLSearchParams(Object.fromEntries(Object.entries({ ...vue, ...m }).filter(([, x]) => x)))}`);
  const geste = t("geste");

  // Annuler le dernier geste groupé.
  if (geste === "annuler") {
    const lot = t("lot");
    if (!UUID.test(lot)) return retour({ erreur: "Ce geste n'existe plus." });
    const { data, error } = await sb.rpc("gestion_annuler_catalogue_lot", { p_boutique_id: b, p_lot_id: lot });
    if (error) return retour({ erreur: error.hint === "role" ? "Seuls le propriétaire et les administrateurs font les gestes groupés." : error.message });
    const r = data as { rendus: number; gardes: number; libelle: string };
    rafraichirVitrine(slug);
    return retour({
      ok: `Annulé : ${r.rendus} produit${r.rendus > 1 ? "s" : ""} revenu${r.rendus > 1 ? "s" : ""} comme avant.${r.gardes ? ` ${r.gardes} retouché${r.gardes > 1 ? "s" : ""} depuis reste${r.gardes > 1 ? "nt" : ""} tel${r.gardes > 1 ? "s" : ""} quel${r.gardes > 1 ? "s" : ""}.` : ""}`,
    });
  }

  // Les produits : ceux cochés, ou toute la liste filtrée (par pages de 200).
  let ids = f.getAll("p").map(String).filter((x) => UUID.test(x));
  if (t("tous") === "1") {
    ids = [];
    for (let decalage = 0; decalage < MAX_TOUS; decalage += 200) {
      const { data, error } = await sb.rpc("gestion_liste_produits", {
        p_boutique_id: b, p_filtre: filtre, p_recherche: vue.q || null, p_limite: 200, p_decalage: decalage,
        p_rayon: vue.rayon || null, p_marque: vue.marque || null, p_tri: tri,
      });
      if (error) return retour({ erreur: `La liste n'a pas pu être lue : ${error.message}` });
      const l = data as ListeProduits;
      ids.push(...l.produits.map((p) => p.id));
      if (l.produits.length < 200) break;
    }
  }
  ids = [...new Set(ids)];
  if (!ids.length) return retour({ erreur: "Cochez au moins un produit." });

  // Les prix : « Prix en série », sur ces produits.
  if (geste === "prix") {
    if (ids.length > MAX_PRIX) {
      return retour({ erreur: `${ids.length} produits : c'est trop pour une sélection. « Prix en série » choisit aussi par marque ou par rayon, sans limite.` });
    }
    return vers(`/gestion/${slug}/produits/prix?${new URLSearchParams({ produits: ids.join(",") })}`);
  }

  // Supprimer : la règle d'un produit, une à une.
  if (geste === "supprimer") {
    if (ids.length > MAX_SUPPRIMER) return retour({ erreur: `On supprime ${MAX_SUPPRIMER} produits au plus d'un coup.` });
    const partis: string[] = [];
    const gardes: { nom: string | null; raison: string }[] = [];
    for (const id of ids) {
      const { data, error } = await sb.rpc("gestion_supprimer_produit", { p_boutique_id: b, p_produit_id: id });
      if (error) {
        if (error.hint === "role") return retour({ erreur: "Seuls le propriétaire et les administrateurs suppriment des produits." });
        const { data: p } = await sb.from("produits").select("nom_fr").eq("boutique_id", b).eq("id", id).maybeSingle();
        gardes.push({ nom: (p as { nom_fr: string } | null)?.nom_fr ?? null, raison: error.message });
        continue;
      }
      const fait = data as { nom: string; fichiers: string[] };
      partis.push(fait.nom);
      await Promise.all((fait.fichiers ?? []).map((chemin) =>
        retirerPhoto(chemin).catch((e) => console.error("produit supprimé (geste groupé) : retrait du fichier en échec", chemin, e))));
    }
    if (partis.length) rafraichirVitrine(slug);
    const nomsGardes = gardes.map((g) => g.nom).filter((n): n is string => Boolean(n));
    const message = [
      partis.length ? `${partis.length} produit${partis.length > 1 ? "s" : ""} supprimé${partis.length > 1 ? "s" : ""}.` : null,
      gardes.length ? `${gardes.length} gardé${gardes.length > 1 ? "s" : ""}, encore engagé${gardes.length > 1 ? "s" : ""} (commande ou devis en cours, lot) : ${liste3(nomsGardes, gardes.length)}. Retirez-${gardes.length > 1 ? "les" : "le"} plutôt de la vitrine.` : null,
    ].filter(Boolean).join(" ");
    return retour(partis.length ? { ok: message } : { erreur: message });
  }

  if (!(GESTES_LOT as readonly string[]).includes(geste)) return retour({ erreur: "Geste inconnu." });
  const valeur = geste === "rayon" ? t("valeur_rayon") : geste === "marque" ? t("valeur_marque") : null;
  if (geste === "rayon" && t("valeur_rayon") === "") return retour({ erreur: "Choisissez le rayon." });
  const { data, error } = await sb.rpc("gestion_catalogue_lot", {
    p_boutique_id: b, p_produits: ids, p_geste: geste, p_valeur: valeur === "__sans" ? null : valeur,
  });
  if (error) return retour({ erreur: error.hint === "role" ? "Seuls le propriétaire et les administrateurs font les gestes groupés." : error.message });
  const r = data as { lot_id: string | null; faits: number; deja: number; ignores: number; ignores_noms: { nom: string; raison: string }[]; libelle: string };
  if (r.faits) rafraichirVitrine(slug);
  // Ceux qui étaient déjà ainsi : dit selon le geste.
  const pl = r.deja > 1;
  const dejaAinsi: Record<string, string> = {
    publier: `y ${pl ? "étaient" : "était"} déjà`, brouillon: `n'y ${pl ? "étaient" : "était"} pas`,
    avant: `l'${pl ? "étaient" : "était"} déjà`, pas_avant: `ne l'${pl ? "étaient" : "était"} pas`,
    rayon: `y ${pl ? "étaient" : "était"} déjà`, marque: `l'${pl ? "avaient" : "avait"} déjà`,
  };
  const deja = r.deja ? ` ${r.deja} ${dejaAinsi[geste]}.` : "";
  const ignores = r.ignores
    ? ` ${r.ignores} reste${r.ignores > 1 ? "nt" : ""} en brouillon, sans version en vente : ${liste3(r.ignores_noms.map((x) => x.nom), r.ignores)}.`
    : "";
  // Mis en vitrine sans rayon : ils ne sont dans aucun menu, et personne ne l'aurait su.
  let sansRayon = "";
  if (geste === "publier" && r.faits) {
    const [{ data: orphelins }, { count: rayons }] = await Promise.all([
      sb.from("produits").select("nom_fr").eq("boutique_id", b).eq("publie", true).is("categorie_id", null).in("id", ids),
      sb.from("categories").select("id", { count: "exact", head: true }).eq("boutique_id", b),
    ]);
    const noms = ((orphelins ?? []) as { nom_fr: string | null }[]).map((x) => x.nom_fr ?? "");
    if (rayons && noms.length) sansRayon = ` ${noms.length} ${noms.length > 1 ? "ne sont" : "n'est"} dans aucun rayon, seulement dans « Tout le catalogue » : ${liste3(noms, noms.length)}. Cochez-${noms.length > 1 ? "les" : "le"}, puis « Ranger dans un rayon ».`;
  }
  if (!r.faits) return retour({ info: `Rien n'a changé.${deja}${ignores}` });
  return retour({ ok: `${r.libelle}.${deja}${ignores}${sansRayon}`, lot: r.lot_id ?? "" });
}
