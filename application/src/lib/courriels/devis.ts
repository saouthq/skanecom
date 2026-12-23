import { cadre as chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { t } from "@/lib/i18n";
import { formatePrix } from "@/lib/prix";
import { jourLong } from "@/lib/reglement";
import { lienDevis, type Envoi } from "@/lib/gestion/devis";
import { adresseHote } from "./commandes";
import { envoyer } from "./envoi";
import { marqueDeBoutique } from "./messages";
import { rendre, type Courriel, type Marque } from "./modele";

/* ============================================================================
   LE DEVIS, PAR E-MAIL (migration …_devis_a_la_main) — quand l'équipe appuie
   sur « Envoyer le devis » : sa liste, ses prix, le total, le mot de la
   boutique, et le lien où il répond sans compte.

   C'est un geste, pas un message automatique : il part même si la boutique
   n'écrit pas à ses clients aux étapes d'une commande (réglage
   commande.courriels_client). Sans adresse, ou si l'envoi manque, l'écran le
   dit et le message WhatsApp porte le même lien.
   ========================================================================== */

/** public.devis_courriel (service). */
export type DevisAEcrire = {
  numero: string; jeton: string; valide_jusqu_au: string; note: string | null;
  articles_millimes: number; frais_millimes: number | null;
  nom: string | null; raison_sociale: string | null; telephone: string; email: string | null;
  lignes: { nom: string; detail: string | null; quantite: number; prix_millimes: number }[];
  boutique: { id: string; slug: string; nom: string; ouverte: boolean };
};

export function courrielDevis(m: Marque, d: DevisAEcrire, lien: string | null): Courriel {
  const x = t.courrielDevis;
  const jour = jourLong(d.valide_jusqu_au);
  const total = formatePrix(d.articles_millimes + (d.frais_millimes ?? 0));
  return rendre(m, {
    sujet: x.sujet(d.numero, m.nom),
    apercu: x.apercu(total, jour),
    titre: x.titre,
    paragraphes: [x.texte(d.nom)],
    recapitulatif: {
      lignes: d.lignes.map((l) => ({ nom: l.nom, detail: [l.detail, l.quantite > 1 ? x.unite(formatePrix(l.prix_millimes)) : null].filter(Boolean).join(" · ") || null, quantite: l.quantite, montant: formatePrix(l.prix_millimes * l.quantite) })),
      totaux: [
        { libelle: x.transport, montant: d.frais_millimes === null ? x.transportSelon : d.frais_millimes === 0 ? x.transportOffert : formatePrix(d.frais_millimes) },
        { libelle: d.frais_millimes === null ? x.totalSansTransport : x.total, montant: total, fort: true },
      ],
    },
    encarts: d.note ? [{ titre: x.note, lignes: d.note.split(/\n+/).filter((l) => l.trim()) }] : [],
    bouton: lien ? { libelle: x.bouton, url: lien } : undefined,
    notes: [x.valable(jour)],
    raison: x.raison(m.nom),
    propulse: t.courriels.propulse,
  });
}

/** Envoie le devis à son client ; ne lève jamais : le devis est prêt, son lien aussi. */
export async function envoyerDevis(boutiqueId: string, numero: string): Promise<{ envoi: Envoi; email: string | null }> {
  let email: string | null = null;
  try {
    const { data } = await clientService().rpc("devis_courriel", { p_boutique_id: boutiqueId, p_numero: numero });
    const d = data as DevisAEcrire | null;
    // Boutique encore fermée au public : le lien ne s'ouvrirait pas.
    if (d && !d.boutique.ouverte) return { envoi: "fermee", email: null };
    if (!d?.email) return { envoi: "sans_adresse", email: null };
    email = d.email;
    const cadre = await chargeCadre(d.boutique.slug);
    const site = adresseHote(cadre.boutique.hote_principal);
    const c = courrielDevis(marqueDeBoutique(cadre, site), d, lienDevis(site, d.jeton));
    const r = await envoyer({ a: email, nom: d.boutique.nom, sujet: c.sujet, html: c.html, texte: c.texte, boutique: d.boutique.id, nature: "commande" });
    return { envoi: r.ok ? "parti" : "echec", email };
  } catch (err) {
    console.error("devis : l'e-mail n'est pas parti", err instanceof Error ? err.message : String(err));
    return { envoi: email ? "echec" : "sans_adresse", email };
  }
}
