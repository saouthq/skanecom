import { cadre as chargeCadre } from "@/lib/boutique";
import { clientService } from "@/lib/console/service";
import { t } from "@/lib/i18n";
import { envoyerTexteSms } from "@/lib/sms/envoi";
import { nomPourSms } from "@/lib/sms/texte";
import { adresseHote } from "./commandes";
import { envoyer } from "./envoi";
import { marqueDeBoutique } from "./messages";
import { rendre, type Courriel, type Marque } from "./modele";

/* ============================================================================
   LA RÉPONSE À UNE DEMANDE DE COMPTE PRO — validé en une minute, Bâtiplus
   l'avait découvert en voyant les prix changer (testeurs du 23/12, N033). La
   réponse part par les moyens que la boutique a choisis pour écrire à ses
   clients (public.compte_pro_reponse) ; rien d'allumé, ou aucune adresse :
   rien ne part, et l'écran le dit à l'équipe.

   Un compte que la boutique ouvre d'elle-même (N029) : le client n'a rien
   demandé, le message dit ce que c'est et comment se connecter.
   ========================================================================== */

export type ReponsePro = {
  statut: "valide" | "refuse";
  raison_sociale: string;
  motif: string | null;
  /** « equipe » : ouvert par la boutique, sans demande. */
  origine?: "client" | "equipe";
  boutique: { id: string; slug: string; nom: string };
  email: string | null;
  telephone: string | null;
};

export function courrielComptePro(m: Marque, r: ReponsePro, site: string | null): Courriel {
  const ouvert = r.statut === "valide" && r.origine === "equipe";
  const x = ouvert ? t.courrielPro.ouvert : r.statut === "valide" ? t.courrielPro.valide : t.courrielPro.refuse;
  return rendre(m, {
    sujet: x.sujet(m.nom),
    apercu: x.apercu(r.raison_sociale),
    titre: x.titre,
    paragraphes: [x.texte(r.raison_sociale), ...(r.motif ? [t.courrielPro.motif(r.motif)] : [])],
    bouton: site ? { libelle: x.bouton, url: r.statut === "valide" && !ouvert ? `${site}/catalogue` : `${site}/compte${ouvert ? "" : "#pro"}` } : undefined,
    notes: [],
    raison: ouvert ? t.courrielPro.ouvert.raison(m.nom) : t.courrielPro.raison(m.nom),
    propulse: t.courriels.propulse,
  });
}

/** Dit la réponse au client ; rend par où (« e-mail », « SMS »), ou rien. Ne lève jamais : la décision est prise. */
export async function repondreComptePro(boutiqueId: string, clientId: string): Promise<("e-mail" | "SMS")[]> {
  const partis: ("e-mail" | "SMS")[] = [];
  try {
    const { data } = await clientService().rpc("compte_pro_reponse", { p_boutique_id: boutiqueId, p_client_id: clientId });
    const r = data as ReponsePro | null;
    if (!r) return partis;
    if (r.email) {
      const cadre = await chargeCadre(r.boutique.slug);
      const site = adresseHote(cadre.boutique.hote_principal);
      const c = courrielComptePro(marqueDeBoutique(cadre, site), r, site);
      const envoi = await envoyer({ a: r.email, nom: r.boutique.nom, sujet: c.sujet, html: c.html, texte: c.texte, boutique: r.boutique.id, nature: "commande" });
      if (envoi.ok) partis.push("e-mail");
    }
    if (r.telephone) {
      const envoi = await envoyerTexteSms({
        a: r.telephone, nom: r.boutique.nom, boutique: r.boutique.id, sujet: "Compte professionnel",
        texte: (r.statut !== "valide" ? t.courrielPro.smsRefuse : r.origine === "equipe" ? t.courrielPro.smsOuvert : t.courrielPro.smsValide)(nomPourSms(r.boutique.nom)),
      });
      if (envoi.ok) partis.push("SMS");
    }
  } catch (err) {
    console.error("compte pro : la réponse n'est pas partie", err instanceof Error ? err.message : String(err));
  }
  return partis;
}
