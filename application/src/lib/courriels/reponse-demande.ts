import { cadre as chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { adresseHote } from "./commandes";
import { courrielReponse } from "./demandes";
import { envoyer } from "./envoi";
import { marqueDeBoutique } from "./messages";

/* ============================================================================
   ENVOYER LA RÉPONSE À UNE DEMANDE DE CONTACT (…_reponses_gardees) — la base
   l'a déjà gardée ; l'e-mail parti, elle le note. Refusé : le texte reste,
   l'écran dit « pas partie » et propose de la renvoyer.
   ========================================================================== */

/** Ce que rend gestion_ecrire_a_la_demande. */
export type ReponseAEnvoyer = { numero: string; cle: string; nom: string; email: string; message: string; reponse: string };

/** Vrai : l'e-mail est parti. Ne lève jamais. */
export async function envoyerReponseDemande(boutique: { id: string; slug: string; nom: string }, r: ReponseAEnvoyer): Promise<boolean> {
  try {
    const cadre = await chargeCadre(boutique.slug);
    const site = adresseHote(cadre.boutique.hote_principal);
    const sb = clientService();
    const { data: x } = await sb.rpc("courriels_expediteur", { p_boutique_id: boutique.id });
    const lue = cadre.reglages["legal.email"];
    const adresse = typeof lue === "string" && lue.trim() ? lue.trim() : null;
    const repondre = Boolean((x as { reponse_a?: string | null } | null)?.reponse_a ?? adresse);
    const c = courrielReponse(marqueDeBoutique(cadre, site), r, { repondre, contact: site ? `${site}/contact` : null });
    const envoi = await envoyer({ a: r.email, nom: boutique.nom, sujet: c.sujet, html: c.html, texte: c.texte, boutique: boutique.id, nature: "commande", repondreA: adresse });
    if (!envoi.ok) return false;
    await sb.rpc("demande_reponse_partie", { p_boutique_id: boutique.id, p_numero: r.numero, p_cle: r.cle });
    return true;
  } catch (err) {
    console.error("demande de contact : la réponse n'est pas partie", err instanceof Error ? err.message : String(err));
    return false;
  }
}
