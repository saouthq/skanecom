import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { envoyerDevis } from "@/lib/courriels/devis";
import { envoyerApres } from "@/lib/gestion/skanfact";
import { lisDevis, messageDevis, phraseEnvoi } from "@/lib/gestion/devis";
import { lisLivraison, messageSaisie } from "@/lib/gestion/saisie";

/* ============================================================================
   LES GESTES SUR UN DEVIS — le composer et le chiffrer (brouillon ou envoi),
   noter l'accord du client, l'annuler. Formulaires HTML ordinaires, réponse par
   une redirection 303 : la fiche, ou la commande quand le devis en est devenu
   une. La base revérifie le rôle, l'étape et la version (…_devis_a_la_main).
   ========================================================================== */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; numero: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug, numero } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });
  if (!/^DEV-\d{5,}$/.test(numero)) return new Response("Devis introuvable", { status: 404 });

  const fiche = `/gestion/${slug}/devis/${numero}`;
  const retour = (m: string, ok = false, ancre = "chiffrage") => vers(`${fiche}?${new URLSearchParams(ok ? { ok: m } : { erreur: m })}#${ancre}`);
  const f = await req.formData();
  const texte = (cle: string) => String(f.get(cle) ?? "").trim();
  const sb = await clientSession();
  const ici = { p_boutique_id: boutique.boutique_id, p_numero: numero };

  switch (texte("action")) {
    case "chiffrer": {
      const d = lisDevis(f);
      if ("erreur" in d) return retour(d.erreur);
      const { error } = await sb.rpc("gestion_enregistrer_devis", {
        ...ici, p_cle: null, p_client: null, p_lignes: d.lignes, p_options: d.options, p_envoyer: d.envoyer, p_version: d.version,
      });
      if (error) return retour(messageDevis(error.hint, error.message));
      if (!d.envoyer) return retour("Brouillon enregistré : le client ne voit rien tant que le devis n'est pas envoyé.", true);
      const { envoi, email } = await envoyerDevis(boutique.boutique_id, numero);
      return retour(phraseEnvoi(envoi, email), true, "envoi");
    }

    case "accord": {
      const { data, error } = await sb.rpc("gestion_accorder_devis", {
        ...ici, p_cle: texte("cle"), p_canal: texte("canal") || null, p_contact: { nom: texte("nom"), telephone: texte("telephone"), email: texte("email") || null },
        p_livraison: lisLivraison(f), p_confirmee: true, p_version: texte("version") || null,
      });
      if (error) return retour(["etat", "change", "expire"].includes(error.hint ?? "") ? messageDevis(error.hint, error.message) : messageSaisie(error.hint, error.message), false, "accord");
      const r = data as { numero: string; statut: string; sur_place: boolean };
      // Confirmée : sa facture SkanFact part tout de suite, comme après une commande saisie.
      if (r.statut !== "recue") await envoyerApres(boutique.boutique_id, r.numero);
      return vers(`/gestion/${slug}/commandes/${encodeURIComponent(r.numero)}?fait=${r.sur_place ? "comptoir" : "saisie"}`);
    }

    case "annuler": {
      const { error } = await sb.rpc("gestion_annuler_devis", { ...ici, p_motif: texte("motif") || null });
      if (error) return retour(messageDevis(error.hint, error.message));
      return retour(texte("motif") ? "Devis annulé : le client lira votre motif." : "Brouillon annulé : le client n'en a rien su.", true);
    }

    default:
      return retour("Geste inconnu.");
  }
}
