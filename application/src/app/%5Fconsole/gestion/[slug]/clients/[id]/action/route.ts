import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { LIBELLES_CONFIANCE, messageClients, type Confiance } from "@/lib/gestion/clients";
import { lisSiege, messagePro } from "@/lib/gestion/pro";
import { messageReglement } from "@/lib/gestion/reglements";
import { direReglement, lisReglement, type Reglement } from "@/lib/reglement";
import { repondreComptePro } from "@/lib/courriels/compte-pro";

/* ============================================================================
   LES GESTES SUR UN CLIENT — sa confiance (normal, surveillé, bloqué, avec
   un motif), la note de l'équipe, et son compte professionnel (module
   comptes_pro : valider, refuser, retirer, rouvrir, ouvrir d'emblée ; depuis
   la fiche ou depuis la liste des comptes pro, où l'on revient). Formulaires HTML ordinaires, réponse par
   une redirection 303 vers la fiche. La base revérifie le rôle
   (…_gestion_clients.sql).
   ========================================================================== */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug, id } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });

  const fiche = `/gestion/${slug}/clients/${id}`;
  const retour = (ancre: string) => (m: string, ok = false) =>
    vers(`${fiche}?${new URLSearchParams(ok ? { ok: m } : { erreur: m })}#${ancre}`);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return retour("t-confiance")("Client introuvable.");

  const f = await req.formData();
  const texte = (cle: string) => String(f.get(cle) ?? "").trim();
  const sb = await clientSession();

  switch (texte("action")) {
    case "confiance": {
      const r = retour("t-confiance");
      const niveau = texte("niveau") as Confiance;
      const { error } = await sb.rpc("gestion_confiance_client", {
        p_boutique_id: boutique.boutique_id, p_client_id: id, p_niveau: niveau, p_motif: texte("motif") || null,
      });
      if (error) return r(messageClients(error.hint, error.message));
      const effet =
        niveau === "bloque" ? "Client bloqué : la boutique en ligne refuse désormais ses commandes."
        : niveau === "surveille" ? "Client surveillé : ses commandes s'afficheront signalées."
        : `Client ${LIBELLES_CONFIANCE.normal.toLowerCase()} : ses commandes suivent le chemin habituel.`;
      return r(effet, true);
    }

    case "conditions": {
      // Comment il règle d'office : un moyen, une échéance (réglage paiement.echeance).
      const r = lisReglement(f);
      const { data, error } = await sb.rpc("gestion_regler_conditions_pro", {
        p_boutique_id: boutique.boutique_id, p_client_id: id, p_moyen: r?.moyen ?? null, p_delai: r?.delai ?? 0,
      });
      if (error) return retour("t-pro")(messageReglement(error.hint, error.message));
      const d = data as Reglement | null;
      return retour("t-pro")(`Conditions enregistrées : il règle ${d?.moyen ? direReglement(d) : "en espèces, à la livraison"}. Ses commandes déjà passées ne changent pas.`, true);
    }
    case "siege": {
      // L'adresse de sa société, pour ses factures ; les trois champs vides : aucune.
      const { data, error } = await sb.rpc("gestion_adresse_pro", { p_boutique_id: boutique.boutique_id, p_client_id: id, p_adresse: lisSiege(f) });
      if (error) return retour("t-pro")(messagePro(error.hint, error.message));
      return retour("t-pro")(data ? "Siège enregistré : ses prochaines factures le prennent. Celles déjà faites ne changent pas." : "Siège retiré : ses factures prennent l'adresse de livraison.", true);
    }
    case "coordonnees": {
      // Un nom mal orthographié, un numéro qui a changé. Un client qui a un compte garde son numéro et son e-mail.
      const { data, error } = await sb.rpc("gestion_enregistrer_client", {
        p_boutique_id: boutique.boutique_id, p_client_id: id, p_nom: texte("nom"), p_telephone: texte("telephone"), p_email: texte("email"),
        p_raison_sociale: texte("raison_sociale"), p_matricule: texte("matricule"),
      });
      if (error) {
        return vers(`${fiche}?${new URLSearchParams({
          erreur: ["nom", "telephone", "email", "double", "compte", "raison_sociale", "matricule", "facturation"].includes(error.hint ?? "") ? `${error.message}.` : messageClients(error.hint, error.message),
          coordonnees: "1",
        })}#t-coordonnees`);
      }
      return retour("t-coordonnees")((data as { inchange?: boolean }).inchange ? "Rien à changer : ses coordonnées sont déjà celles-là." : "Coordonnées enregistrées.", true);
    }

    case "note": {
      const r = retour("t-note");
      const { error } = await sb.rpc("gestion_note_client", { p_boutique_id: boutique.boutique_id, p_client_id: id, p_note: texte("note") });
      if (error) return r(messageClients(error.hint, error.message));
      return r("Note enregistrée.", true);
    }

    case "compte_pro": {
      const depuisListe = texte("depuis") === "pros";
      const r = depuisListe
        ? (m: string, ok = false) => vers(`/gestion/${slug}/clients/pros?${new URLSearchParams(ok ? { ok: m } : { erreur: m })}`)
        : retour("t-pro");
      const decision = texte("decision");
      const { error } = await sb.rpc("gestion_decider_compte_pro", {
        p_boutique_id: boutique.boutique_id, p_client_id: id, p_decision: decision,
        p_motif: texte("motif") || null, p_statut_vu: texte("statut_vu") || null, p_raison_sociale: texte("raison_sociale") || null,
      });
      if (error) return r(messagePro(error.hint, error.message));
      // Le client l'apprend tout de suite, par les moyens que la boutique a réglés pour lui écrire ; sinon, on dit à l'équipe de le faire.
      const partis = decision === "valide" || decision === "refuse" ? await repondreComptePro(boutique.boutique_id, id) : [];
      const prevenu = partis.length ? `Le client est prévenu par ${partis.join(" et par ")}.`
        : `Aucun message n'est parti (pas d'adresse, ou e-mails au client éteints) : prévenez-le${decision === "valide" ? ", le message WhatsApp est prêt ci-dessous" : ""}.`;
      // Son compte est ouvert et rien n'est parti : sur sa fiche, où le message WhatsApp est prêt (alpha, Mourad R8).
      if (decision === "valide" && !partis.length) {
        return vers(`${fiche}?${new URLSearchParams({ ok: `Compte professionnel ouvert : ses prix pro s'affichent dès sa prochaine visite. ${prevenu}`, prevenir: "pro" })}#compte-pro`);
      }
      return r(
        decision === "valide" ? `Compte professionnel ouvert : ses prix pro s'affichent dès sa prochaine visite. ${prevenu}`
        : decision === "refuse" ? `Demande refusée : le client lira votre motif dans son compte. ${prevenu}`
        : "Compte professionnel retiré : il repaie le prix public.",
        true,
      );
    }

    default:
      return retour("t-confiance")("Geste inconnu.");
  }
}
