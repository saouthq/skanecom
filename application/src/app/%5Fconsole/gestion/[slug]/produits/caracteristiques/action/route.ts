import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { slug as versSlug } from "@/lib/console/import";
import { messageCatalogue } from "@/lib/gestion/catalogue";

/* ============================================================================
   LES CARACTÉRISTIQUES (B9) — créer, modifier, ranger, retirer. Formulaires
   ordinaires, réponse par une redirection vers la page ; la base revérifie
   le rôle et chaque valeur (…_catalogue_attributs.sql).
   ========================================================================== */

export const dynamic = "force-dynamic";

// Les autres refus de la base sont déjà dits pour l'utilisateur.
const MESSAGES: Record<string, string> = {
  attribut: "Cette caractéristique n'existe plus : rechargez la page.",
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
  const texte = (cle: string) => String(f.get(cle) ?? "").trim();
  const page = `/gestion/${slug}/produits/caracteristiques`;
  const retour = (m: string, ok = false, ancre = "") => vers(`${page}?${new URLSearchParams(ok ? { ok: m } : { erreur: m })}${ancre}`);
  const b = boutique.boutique_id;
  const sb = await clientSession();
  const id = texte("id") || null;

  switch (texte("action")) {
    case "enregistrer": {
      const label = texte("label");
      // La clé du filtre dans l'adresse : [a-z0-9_], fixée à la création.
      const cle = versSlug(label, 40).replace(/-/g, "_");
      const { error } = await sb.rpc("gestion_enregistrer_attribut", {
        p_boutique_id: b, p_id: id, p_cle: id ? null : cle, p_label: label, p_unite: texte("unite") || null,
        p_type: texte("type") || "texte", p_filtrable: f.get("filtrable") === "1", p_en_carte: f.get("en_carte") === "1",
        p_rayons: f.getAll("rayons").map(String).filter(Boolean),
      });
      if (error) return retour(MESSAGES[error.hint ?? ""] ?? messageCatalogue(error.hint, error.message));
      return retour(id ? `« ${label} » enregistrée.` : `« ${label} » ajoutée : saisissez sa valeur sur la fiche des produits de ses rayons.`, true, `#attr-${cle}`);
    }
    case "deplacer": {
      const { error } = await sb.rpc("gestion_deplacer_attribut", { p_boutique_id: b, p_id: id, p_sens: Number(texte("sens")) || 0 });
      if (error) return retour(MESSAGES[error.hint ?? ""] ?? messageCatalogue(error.hint, error.message));
      return retour("Ordre enregistré.", true);
    }
    case "retirer": {
      const { data, error } = await sb.rpc("gestion_retirer_attribut", { p_boutique_id: b, p_id: id });
      if (error) return retour(MESSAGES[error.hint ?? ""] ?? messageCatalogue(error.hint, error.message));
      const n = Number(data ?? 0);
      return retour(n ? `Caractéristique retirée, et sa valeur de ${n} produit${n > 1 ? "s" : ""}.` : "Caractéristique retirée.", true);
    }
    case "convertir": {
      // Un texte qui n'est fait que de nombres (« 2 000 W ») devient un nombre : la vitrine filtre par plage.
      const { data, error } = await sb.rpc("gestion_convertir_en_nombre", { p_boutique_id: b, p_attribut_id: id, p_unite: texte("unite") || null });
      if (error) return retour(MESSAGES[error.hint ?? ""] ?? messageCatalogue(error.hint, error.message));
      const r = data as { ok: boolean; produits?: number; bloquants?: { nom: string; valeur: string }[] };
      if (!r.ok) {
        const liste = (r.bloquants ?? []).slice(0, 3).map((x) => `« ${x.valeur} » (${x.nom})`).join(", ");
        return retour(`Pas encore : ${r.bloquants?.length ?? 0} valeur(s) ne se lisent pas comme un nombre, dont ${liste}. Corrigez-les sur leur fiche, puis réessayez.`);
      }
      return retour(`C'est un nombre : ${r.produits} valeur(s) réécrite(s). La vitrine peut maintenant filtrer par plage.`, true);
    }
    case "completer": {
      // La saisie en série : v_<produit> = valeur ; les cases vides sont laissées.
      const valeurs: Record<string, string> = {};
      const sansObjet: string[] = [];
      for (const [k, v] of f.entries()) {
        if (k.startsWith("v_") && String(v).trim()) valeurs[k.slice(2)] = String(v).trim();
        if (k.startsWith("so_") && /^[0-9a-f-]{36}$/.test(k.slice(3))) sansObjet.push(k.slice(3));
      }
      for (const s of sansObjet) delete valeurs[s];
      const ici = `${page}/completer?a=${encodeURIComponent(id ?? "")}`;
      if (!Object.keys(valeurs).length && !sansObjet.length) return vers(`${ici}&${new URLSearchParams({ erreur: "Rien à enregistrer : remplissez au moins une case." })}`);
      // « Sans objet » (revue de Luna, C11) : ces produits sortent de la liste pour cette caractéristique.
      let so = 0;
      if (sansObjet.length) {
        const { data: n, error: e } = await sb.rpc("gestion_caracteristique_sans_objet", { p_boutique_id: b, p_attribut_id: id, p_produits: sansObjet });
        if (e) return vers(`${ici}&${new URLSearchParams({ erreur: MESSAGES[e.hint ?? ""] ?? messageCatalogue(e.hint, e.message) })}`);
        so = Number(n ?? 0);
      }
      const { data, error } = Object.keys(valeurs).length
        ? await sb.rpc("gestion_completer_caracteristique", { p_boutique_id: b, p_attribut_id: id, p_valeurs: valeurs })
        : { data: { faits: 0, refusees: [] }, error: null };
      if (error) return vers(`${ici}&${new URLSearchParams({ erreur: MESSAGES[error.hint ?? ""] ?? messageCatalogue(error.hint, error.message) })}`);
      // Les cases justes sont gardées ; les refusées reviennent nommées (revue de Luna, C11).
      const r = data as { faits: number; refusees: { nom: string | null; valeur: string; message: string }[] };
      const n = r.faits;
      const ok = [n ? `${n} produit${n > 1 ? "s" : ""} complété${n > 1 ? "s" : ""}.` : "", so ? `${so} marqué${so > 1 ? "s" : ""} sans objet.` : ""].filter(Boolean).join(" ");
      if (!r.refusees.length) return vers(`${ici}&${new URLSearchParams({ ok })}`);
      const raisons = r.refusees.slice(0, 5).map((x) => `${x.nom ?? "un produit"} (« ${x.valeur} ») : ${x.message.replace(/^« [^»]+ » /, "")}`).join(" ; ");
      const reste = r.refusees.length > 5 ? ` ; et ${r.refusees.length - 5} autre${r.refusees.length - 5 > 1 ? "s" : ""}` : "";
      const erreur = `${r.refusees.length} valeur${r.refusees.length > 1 ? "s" : ""} refusée${r.refusees.length > 1 ? "s" : ""}, les autres sont gardées — ${raisons}${reste}.`;
      return vers(`${ici}&${new URLSearchParams(ok ? { ok, erreur } : { erreur })}`);
    }
    default:
      return retour("Geste inconnu.");
  }
}
