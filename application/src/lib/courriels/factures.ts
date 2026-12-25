import { cadre as chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { lienFacture, netAPayer, sansTva, timbreEnPlus, type DocumentFacture } from "@/lib/factures";
import type { Envoi } from "@/lib/gestion/devis";
import { t } from "@/lib/i18n";
import { formatePrix } from "@/lib/prix";
import { adresseHote } from "./commandes";
import { envoyer } from "./envoi";
import { marqueDeBoutique } from "./messages";
import { rendre, type Courriel, type Marque } from "./modele";

/* ============================================================================
   LA FACTURE, PAR E-MAIL (migration …_facture_simple) — quand l'équipe appuie
   sur « Envoyer » : le total, et le lien où son client la lit en entier, sans
   compte, pour l'imprimer ou l'enregistrer en PDF.

   C'est un geste, pas un message automatique : il part même si la boutique
   n'écrit pas à ses clients aux étapes d'une commande (comme le devis).
   ========================================================================== */

/** public.facture_courriel (service). */
export type FactureAEcrire = DocumentFacture & {
  nom: string | null; email: string | null;
  boutique: { id: string; slug: string; nom: string; ouverte: boolean };
};

export function courrielFacture(m: Marque, d: FactureAEcrire, lien: string | null): Courriel {
  const x = t.courrielFacture;
  // Renvoyée, une facture d'avant demande ce qu'elle demandait : le timbre en plus (alpha, Nadia N112).
  const total = formatePrix(netAPayer(d)), enPlus = timbreEnPlus(d) > 0;
  // Un client de passage, une société : pas de prénom à saluer.
  const qui = d.contenu.client.societe || d.nom === "Client comptoir" ? null : d.nom;
  return rendre(m, {
    sujet: x.sujet(d.genre, d.numero, m.nom),
    apercu: x.apercu(total, d.commande),
    titre: x.titre(d.genre),
    paragraphes: [x.texte(d.genre, qui, d.numero, d.commande)],
    recapitulatif: {
      // Un avoir partiel n'a pas de quantité : elle est dans son nom (« 1 × 3 × Disjoncteur » : facture simple relue, 24/12).
      lignes: d.contenu.lignes.map((l) => ({ nom: l.nom, detail: l.detail || null, quantite: l.quantite ?? null, montant: formatePrix(l.ttc) })),
      totaux: [
        ...(d.timbre_millimes ? [{ libelle: enPlus ? x.timbreEnPlus : x.timbre, montant: formatePrix(d.timbre_millimes) }] : []),
        { libelle: enPlus ? x.totalTimbre : d.timbre_millimes ? x.net : sansTva(d.contenu) ? x.totalSansTva : x.total, montant: total, fort: true },
      ],
    },
    bouton: lien ? { libelle: x.bouton(d.genre), url: lien } : undefined,
    notes: [x.lien],
    raison: x.raison(m.nom),
    propulse: t.courriels.propulse,
  });
}

/** Envoie le document à cette adresse ; ne lève jamais : la facture est faite, son lien aussi. */
export async function envoyerFacture(boutiqueId: string, facture: string, email: string): Promise<Envoi> {
  try {
    const { data } = await clientService().rpc("facture_courriel", { p_boutique_id: boutiqueId, p_facture: facture });
    const d = data as FactureAEcrire | null;
    if (!d) return "echec";
    // Boutique encore fermée au public : le lien ne s'ouvrirait pas.
    if (!d.boutique.ouverte) return "fermee";
    const cadre = await chargeCadre(d.boutique.slug);
    const site = adresseHote(cadre.boutique.hote_principal);
    const c = courrielFacture(marqueDeBoutique(cadre, site), d, lienFacture(site, d.jeton));
    const r = await envoyer({ a: email, nom: d.boutique.nom, sujet: c.sujet, html: c.html, texte: c.texte, boutique: d.boutique.id, nature: "commande" });
    return r.ok ? "parti" : "echec";
  } catch (err) {
    console.error("facture : l'e-mail n'est pas parti", err instanceof Error ? err.message : String(err));
    return "echec";
  }
}
