import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { rafraichirVitrine } from "@/lib/console/vitrine-cache";
import { messageArrivage, jourArrivage, type ReceptionArrivage } from "@/lib/gestion/arrivages";
import { ditPrixCorriges, messageAchats, prixTapes, type PrixCorriges } from "@/lib/gestion/achats";
import { enNombre } from "@/lib/gestion/mots";
import { millimes } from "@/lib/console/import";

/* ============================================================================
   LES GESTES SUR LES ARRIVAGES — annoncer ou changer
   (public.gestion_enregistrer_arrivage), réceptionner
   (public.gestion_recevoir_arrivage : les quantités reçues, `q:<id>`),
   corriger les prix d'un arrivage reçu (public.gestion_corriger_prix_arrivage),
   annuler (public.gestion_annuler_arrivage). Formulaires HTML ordinaires,
   réponse par une redirection 303 vers l'écran, sur l'arrivage concerné.
   La base revérifie le rôle, les déclinaisons et les quantités. Chaque
   geste réussi renouvelle la vitrine : la précommande y paraît (ou s'en va)
   tout de suite, le stock reçu aussi.
   ========================================================================== */

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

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
  const geste = texte("geste");
  const id = texte("arrivage_id");
  const base = `/gestion/${slug}/produits/arrivages`;
  // L'ancre deux fois : en fragment (le navigateur y va, sans script) et en
  // paramètre (le geste en place la lit : fetch perd le fragment).
  const retour = (m: string, ok: boolean, page = base, ancre = "") =>
    vers(`${page}?${new URLSearchParams({ ...(ok ? { ok: m } : { erreur: m }), ...(ancre ? { ancre } : {}) })}${ancre ? `#${ancre}` : ""}`);
  if (id && !UUID.test(id)) return retour("Arrivage inconnu.", false);
  const lignes = () => {
    const l: { variante_id: string; quantite: string }[] = [];
    for (const [cle, brut] of f.entries()) {
      if (!cle.startsWith("q:")) continue;
      const quantite = String(brut).replace(/\s/g, "");
      if (quantite === "" || quantite === "0") continue;
      l.push({ variante_id: cle.slice(2), quantite });
    }
    return l;
  };
  const sb = await clientSession();

  if (geste === "enregistrer") {
    const page = id ? `${base}/${id}` : `${base}/nouveau`;
    const date = texte("date_prevue");
    if (!DATE.test(date)) return retour("La date prévue est illisible.", false, page);
    const { data, error } = await sb.rpc("gestion_enregistrer_arrivage", {
      p_boutique_id: boutique.boutique_id,
      p_arrivage_id: id || null,
      p_nom: texte("nom"),
      p_date_prevue: date,
      p_lignes: lignes(),
      p_note: texte("note") || null,
    });
    if (error) return retour(messageArrivage(error.hint, error.message), false, page);
    const r = data as { id: string; nom: string };
    // Le fournisseur et les prix d'achat (réglage achats.suivi) : seulement si le formulaire les montrait.
    if (f.has("achats")) {
      const prixLignes: { variante_id: string; prix_achat: number }[] = [];
      for (const l of lignes()) {
        const brut = texte(`p:${l.variante_id}`);
        if (!brut) continue;
        const m = millimes(brut);
        if (m === null || Number.isNaN(m)) return retour(`« ${r.nom} » enregistré, mais un prix d'achat est illisible (écrivez par exemple 120,500) : corrigez-le ici.`, false, `${base}/${r.id}`);
        prixLignes.push({ variante_id: l.variante_id, prix_achat: m });
      }
      const fournisseur = texte("fournisseur_id");
      const { error: e } = await sb.rpc("gestion_arrivage_achats", {
        p_boutique_id: boutique.boutique_id, p_arrivage_id: r.id, p_fournisseur_id: UUID.test(fournisseur) ? fournisseur : null, p_prix: prixLignes,
      });
      if (e) return retour(`« ${r.nom} » enregistré, mais pas ses prix d'achat : ${messageAchats(e.hint, e.message)}`, false, `${base}/${r.id}`);
    }
    rafraichirVitrine(slug);
    // « Se précommandent dès maintenant » : seulement si la vitrine le propose (réglage, et formule).
    const { data: ecran } = id ? { data: null } : await sb.rpc("gestion_arrivages", { p_boutique_id: boutique.boutique_id });
    return retour(
      id ? `« ${r.nom} » enregistré, prévu le ${jourArrivage(date)}.`
         : `« ${r.nom} » est annoncé pour le ${jourArrivage(date)}.${(ecran as { actif: boolean } | null)?.actif ? " Ses pièces épuisées se précommandent dès maintenant." : ""}`,
      true, base, `arrivage-${r.id}`);
  }

  if (!UUID.test(id)) return retour("Arrivage inconnu.", false);

  if (geste === "recevoir") {
    // Un lieu choisi (réglage stock.lieux) : les pièces y entrent ; sinon, le lieu qui reçoit les arrivages.
    const lieu = UUID.test(texte("lieu")) ? texte("lieu") : null;
    // Les prix du bon (propriétaire, administrateur) : corrigés dans le même geste que les quantités.
    const prix = f.has("achats") ? prixTapes(f) : [];
    if (!prix) return retour("Un prix d'achat est illisible : écrivez par exemple 120,500. Rien n'est enregistré.", false, base, `arrivage-${id}`);
    const { data, error } = f.has("achats")
      ? await sb.rpc("gestion_recevoir_arrivage_prix", { p_boutique_id: boutique.boutique_id, p_arrivage_id: id, p_lignes: lignes(), p_prix: prix, p_lieu_id: lieu })
      : lieu
      ? await sb.rpc("gestion_recevoir_arrivage_lieu", { p_boutique_id: boutique.boutique_id, p_lieu_id: lieu, p_arrivage_id: id, p_lignes: lignes() })
      : await sb.rpc("gestion_recevoir_arrivage", { p_boutique_id: boutique.boutique_id, p_arrivage_id: id, p_lignes: lignes() });
    if (error) return retour(messageArrivage(error.hint, error.message), false, base, `arrivage-${id}`);
    const r = data as ReceptionArrivage;
    rafraichirVitrine(slug);
    const servies = r.servies.length
      ? ` ${r.servies.length} précommande${r.servies.length > 1 ? "s servies" : " servie"} (${r.servies.join(", ")}) : ${r.servies.length > 1 ? "elles passent" : "elle passe"} « À préparer ».`
      : "";
    const attente = r.en_attente ? ` ${r.en_attente} commande${r.en_attente > 1 ? "s attendent" : " attend"} encore.` : "";
    const reliquat = r.reliquat
      ? ` Il manquait ${r.reliquat.pieces} pièce${r.reliquat.pieces > 1 ? "s" : ""} : « ${r.reliquat.nom} » ${r.reliquat.pieces > 1 ? "les " : "l'"}attend, prévu le ${jourArrivage(r.reliquat.date_prevue)}.`
      : "";
    const changes = r.prix_changes ? ` ${r.prix_changes > 1 ? `${enNombre(r.prix_changes)} prix d'achat ont changé` : "Un prix d'achat a changé"} : la marge suit.` : "";
    return retour(`« ${r.nom} » reçu : ${r.pieces} pièce${r.pieces > 1 ? "s" : ""} au stock.${reliquat}${changes}${servies}${attente}`, true, base, r.reliquat ? `arrivage-${r.reliquat.id}` : "");
  }

  if (geste === "prix") {
    const prix = prixTapes(f)?.filter((p) => p.prix_achat !== null);
    if (!prix) return retour("Un prix d'achat est illisible : écrivez par exemple 120,500. Rien n'est enregistré.", false, base, `arrivage-${id}`);
    if (prix.length === 0) return retour("Aucun prix à corriger : rien n'a changé.", false, base, `arrivage-${id}`);
    const { data, error } = await sb.rpc("gestion_corriger_prix_arrivage", { p_boutique_id: boutique.boutique_id, p_arrivage_id: id, p_prix: prix });
    if (error) return retour(error.hint === "role" || error.hint === "coupe" ? messageAchats(error.hint, error.message) : messageArrivage(error.hint, error.message), false, base, `arrivage-${id}`);
    const r = data as PrixCorriges;
    return r.corriges ? retour(ditPrixCorriges(r), true, base, `arrivage-${id}`) : retour("Ces prix étaient déjà ceux du bon : rien n'a changé.", true, base, `arrivage-${id}`);
  }

  if (geste === "annuler") {
    const { data, error } = await sb.rpc("gestion_annuler_arrivage", { p_boutique_id: boutique.boutique_id, p_arrivage_id: id });
    if (error) return retour(messageArrivage(error.hint, error.message), false, base, `arrivage-${id}`);
    const r = data as { nom: string; en_attente: number };
    rafraichirVitrine(slug);
    return retour(
      `« ${r.nom} » annulé.${r.en_attente ? ` ${r.en_attente} commande${r.en_attente > 1 ? "s l'attendaient" : " l'attendait"} : prévenez les clients.` : ""}`,
      true);
  }

  return retour("Geste inconnu.", false);
}
