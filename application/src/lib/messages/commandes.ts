import { clientService } from "@/lib/console/service";
import { envoyerTexteSms } from "@/lib/sms/envoi";
import { formatePrix } from "@/lib/prix";
import { numeroLisible } from "@/lib/legal";
import { jourAnnonce } from "@/lib/livraison";
import type { ReglementConvenu } from "@/lib/reglement";
import { phraseArgent, phraseSIlArrive, type AnnulationDite, type FaitsDits, type VoixArgent } from "@/lib/suites";

/* ============================================================================
   LES MESSAGES DE COMMANDE AU CLIENT (migration 125400, réglage
   commande.messages_client) — un SMS ou un message WhatsApp à chaque étape.
   La base met chaque message dans une file ; on la vide ici, comme les
   e-mails : après la commande, après un geste du backoffice, à l'ouverture
   du backoffice. Le texte s'écrit au moment de partir. Un envoi manqué est
   retenté (cinq fois).

   WhatsApp (Cloud API de Meta) : un message à l'initiative de la boutique
   passe par un MODÈLE validé par Meta. Les modèles attendus s'appellent
   commande_recue, commande_confirmee, commande_expediee, commande_livree,
   commande_modifiee, commande_annulee, commande_appel_manque, en français, avec trois
   paramètres : la boutique, le numéro, le détail (montant, transporteur ; le numéro à
   rappeler pour un appel manqué ; annulée, ce que devient son argent, et le colis à refuser
   s'il arrive). Pour les réglages « Prévenir d'un retard », « Prévenir
   quand ça n'a pas marché » et « Vos réponses sur son téléphone » : commande_retard (le
   détail est le jour annoncé), commande_refusee (le numéro à rappeler) et
   commande_reponse (la réponse) ; pour « Prévenir d'une demande faite sans se connecter » :
   commande_demande_suivi (le numéro où le dire, si ce n'est pas lui). Le secret WHATSAPP_ENVOI :
   « meta:<id du numéro>:<jeton> ». Sans lui : rien ne part, la file le note.
   ========================================================================== */

export type MessageDu = {
  id: number;
  evenement: "recue" | "confirmee" | "expediee" | "livree" | "annulee" | "modifiee" | "appel_manque" | "retard" | "refusee" | "reponse" | "demande_suivi";
  /** Ce qu'il porte en plus : le jour annoncé (« 2027-01-22 »), la réponse de la boutique. */
  detail?: { arrivee?: string; reponse?: string } | null;
  canal: "sms" | "whatsapp";
  a: string;
  boutique: { id: string; slug: string; nom: string; hote: string | null; /** Où la rappeler (contact.telephone). */ telephone?: string | null };
  /** Le message de livraison invite à donner son avis (réglage avis.invitation) ; posé à l'envoi. */
  avis?: boolean;
  commande: { numero: string; contact_nom: string; total_millimes: number; mode_paiement: string; reglement?: ReglementConvenu | null; mode_livraison: string | null; transporteur: string | null; numero_suivi: string | null;
    /** Le magasin choisi, parmi les lieux ouverts au retrait (…_magasins_retrait). */
    magasin?: { nom?: string; ville: string } | null;
    /** Un échange (…_echange_contre) : la pièce donnée à la place d'une autre. */
    echange?: boolean;
    /** Refusée ou injoignable, puis perdue par le livreur. */
    colis_perdu?: boolean;
    /** … et si le livreur doit la reprendre (…_sms_piece_a_rendre) : gardée, ou déjà revenue, il n'a rien à rendre. */
    a_rendre?: boolean;
    /** Annulée : si le colis est dehors, et s'il peut encore arriver chez lui (sans le motif : il est dans son compte). */
    annulation?: AnnulationDite | null;
    payee_en_ligne?: boolean;
    /** Il a un compte dans cette boutique : là où il donne son avis (private.commande_a_compte). */
    compte?: boolean } & FaitsDits;
};

/** Une réponse tient en quatre SMS : au-delà, il appelle. */
const REPONSE_MAX = 200;
/** Deux SMS accentués. */
const DEUX_SMS = 134;
const ARGENT: VoixArgent = { payee: "Nous vous remboursons.", regle: (montant) => `Nous vous rendons ${montant}.`, reste: () => "Nous vous rendons le reste de votre argent." };
const court = (nom: string) => (nom.length > 24 ? `${nom.slice(0, 23).trimEnd()}…` : nom);

/** Le détail d'une étape : ce que le client doit savoir de plus (le montant à préparer, le livreur). */
export function detailMessage(m: MessageDu): string {
  const c = m.commande;
  const aLaPorte = c.mode_paiement === "livraison" || c.mode_paiement === "cod" || c.mode_paiement === "a_la_livraison";
  switch (m.evenement) {
    case "recue": case "modifiee": return c.total_millimes > 0 ? formatePrix(c.total_millimes) : "rien à régler";
    case "expediee":
      if (c.mode_livraison === "retrait") return c.magasin ? `prête au retrait, ${c.magasin.nom ?? c.magasin.ville}` : "prête au retrait";
      return [c.transporteur, c.numero_suivi ? `suivi ${c.numero_suivi}` : null, aLaPorte && c.total_millimes > 0 ? `${formatePrix(c.total_millimes)} ${c.autre_recoit ? "à régler par la personne qui reçoit" : "à la livraison"}` : null].filter(Boolean).join(", ");
    case "appel_manque": case "refusee": case "demande_suivi": return m.boutique.telephone ? numeroLisible(m.boutique.telephone) : "";
    // Pour qui n'a pas donné d'e-mail, c'est le seul message : il ne paie pas un colis annulé, et sait ce que devient son argent.
    case "annulee": return [phraseSIlArrive(c, c.annulation, true), phraseArgent(c, ARGENT), (c.avoir_revenu_millimes ?? 0) > 0 && !c.avoir_arrete ? `Les ${formatePrix(c.avoir_revenu_millimes!)} de votre avoir sont revenus dessus.` : null].filter(Boolean).join(" ");
    // Un cadeau qu'il paie lui-même : c'est maintenant, plus à la remise.
    case "confirmee": return c.je_paie ? `${formatePrix(c.total_millimes)} à payer avant l'envoi` : "";
    case "retard": return m.detail?.arrivee ? jourAnnonce(m.detail.arrivee) : "";
    case "reponse": {
      // (un paramètre de modèle WhatsApp ne porte pas de retour à la ligne)
      const r = (m.detail?.reponse ?? "").replace(/\s+/g, " ").trim();
      return r.length > REPONSE_MAX ? `${r.slice(0, REPONSE_MAX).trimEnd()}…` : r;
    }
    default: return "";
  }
}

/** Le SMS d'une étape : court (un SMS accentué tient en 70 caractères ; deux au plus). */
export function texteMessage(m: MessageDu): string {
  const b = court(m.boutique.nom);
  const n = m.commande.numero;
  const d = detailMessage(m);
  // Elle a appelé, il n'a pas répondu (…_appel_manque_ecrit) : qui rappeler, et où.
  if (m.evenement === "appel_manque") {
    return `${b} vous a appelé pour ${m.commande.echange ? "votre échange" : "la commande"} ${n}, sans vous joindre. ${d ? `Rappelez-nous au ${d}.` : "Gardez votre téléphone près de vous."}`;
  }
  const joindre = m.boutique.telephone ? numeroLisible(m.boutique.telephone) : null;
  if (m.evenement === "retard") return `${b} : votre colis ${n}${d ? `, prévu le ${d},` : ""} est en retard.${joindre ? ` Nous joindre : ${joindre}.` : ""} Déjà reçu ? Oubliez ce message.`;
  if (m.evenement === "refusee") {
    return `${b} : ${m.commande.colis_perdu ? `le livreur a perdu votre colis ${n}.` : `votre colis ${n} n'a pas pu être livré, il revient chez nous.`} ${joindre ? `Appelez-nous au ${joindre} pour la suite.` : "Une question ? Répondez-nous."}`;
  }
  // Quelqu'un, au suivi, sans se connecter (clients N079) : que cela a eu lieu, jamais ce qui est écrit.
  if (m.evenement === "demande_suivi") return `${b} : demande reçue sur votre commande ${n}, sans se connecter. Pas vous ? ${joindre ? `Appelez le ${joindre}.` : "Répondez-nous."}`;
  if (m.evenement === "reponse") return `${b}, commande ${n} : ${d}${d.endsWith("…") && joindre ? ` La suite au ${joindre}.` : ""}`;
  if (m.evenement === "annulee") {
    const dit = `${b} : ${m.commande.echange ? `votre échange ${n} est annulé` : `commande ${n} annulée`}.${d ? ` ${d}` : ""}`;
    // L'essentiel d'abord : l'invitation à répondre, seulement si elle ne coûte pas un SMS de plus.
    const invite = " Une question ? Répondez-nous.";
    return dit.length + invite.length <= DEUX_SMS || !d ? dit + invite : dit;
  }
  if (m.commande.echange) {
    const retrait = m.commande.mode_livraison === "retrait";
    switch (m.evenement) {
      case "expediee": return retrait ? `${b} : votre échange ${n} est prêt. Vous pouvez venir le chercher.` : `${b} : votre échange ${n} est remis au livreur${d ? ` (${d})` : ""}.${m.commande.a_rendre === false ? "" : m.commande.autre_recoit ? " L'autre pièce est à lui rendre." : " Rendez-lui l'autre pièce."}`;
      case "livree": return `${b} : votre échange ${n} est fait. Merci.`;
      case "modifiee": return `${b} : votre échange ${n} a changé.${m.boutique.hote ? ` Détail : https://${m.boutique.hote}/suivi` : " Une question ? Répondez-nous."}`;
      default: return `${b} : votre échange ${n} est enregistré. La nouvelle pièce vous est réservée.`;
    }
  }
  switch (m.evenement) {
    case "recue": return `${b} : commande ${n} reçue (${d}). Nous vous appelons pour la confirmer.`;
    case "confirmee": return `${b} : commande ${n} confirmée. ${m.commande.je_paie ? `Vous payez ${formatePrix(m.commande.total_millimes)} avant l'envoi.` : "Nous la préparons."}`;
    case "expediee": return m.commande.mode_livraison === "retrait"
      ? `${b} : commande ${n} prête. Vous pouvez venir la retirer${m.commande.magasin ? ` : ${m.commande.magasin.nom ?? m.commande.magasin.ville}` : ""}.`
      : `${b} : commande ${n} remise au livreur${d ? ` (${d})` : ""}.`;
    case "livree": {
      // Pour un retrait, l'étape « livree » se dit « retirée » (fr.ts : statutRetrait, etatRetrait, friseRetrait).
      const fin = m.commande.mode_livraison === "retrait" ? "retirée" : "livrée";
      // L'avis se donne dans le compte : à qui n'en a pas, on ne donne pas ce lien.
      return m.avis && m.boutique.hote && m.commande.compte !== false
        ? `${b} : commande ${n} ${fin}. Merci. Votre avis nous aide : https://${m.boutique.hote}/compte`
        : `${b} : commande ${n} ${fin}. Merci de votre confiance.`;
    }
    // Changée par la boutique (…_client_prevenu) : le nouveau total, et où lire ce qui a changé.
    case "modifiee": return `${b} : nous avons modifié votre commande ${n} (total ${d}).${m.boutique.hote ? ` Détail : https://${m.boutique.hote}/suivi` : " Une question ? Répondez-nous."}`;
  }
}

async function envoyerWhatsApp(m: MessageDu): Promise<{ ok: true } | { ok: false; raison: string }> {
  const [fournisseur = "", idNumero = "", ...reste] = (process.env.WHATSAPP_ENVOI ?? "").trim().split(":");
  const jeton = reste.join(":");
  if (fournisseur !== "meta" || !idNumero || !jeton) return { ok: false, raison: "WhatsApp : pas de clé (WHATSAPP_ENVOI « meta:<id du numéro>:<jeton> »)" };
  const r = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(idNumero)}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: m.a.replace(/\D/g, ""),
      type: "template",
      template: {
        name: `commande_${m.evenement}`,
        language: { code: "fr" },
        components: [{ type: "body", parameters: [m.boutique.nom, m.commande.numero, detailMessage(m) || "—"].map((text) => ({ type: "text", text })) }],
      },
    }),
  });
  return r.ok ? { ok: true } : { ok: false, raison: `WhatsApp : HTTP ${r.status}` };
}

/** Un tour de la file (dix messages au plus). Ne lève jamais : un envoi manqué reste dans la file. */
export async function envoyerMessagesCommandes(boutiqueId?: string | null): Promise<number> {
  const service = clientService();
  const { data, error } = await service.rpc("messages_commandes_file", { p_boutique_id: boutiqueId ?? null, p_limite: 10 });
  if (error || !Array.isArray(data)) return 0;
  let partis = 0;
  let encore = false;
  const invite = new Map<string, boolean>();
  for (const m of data as MessageDu[]) {
    try {
      if (m.evenement === "livree") {
        if (!invite.has(m.boutique.id)) {
          const { data: avis } = await service.rpc("avis_invitation", { p_boutique_id: m.boutique.id });
          invite.set(m.boutique.id, avis === true);
        }
        m.avis = invite.get(m.boutique.id);
      }
      const r = m.canal === "whatsapp"
        ? await envoyerWhatsApp(m)
        : await envoyerTexteSms({ a: m.a, texte: texteMessage(m), nom: m.boutique.nom, boutique: m.boutique.id, sujet: `Commande ${m.commande.numero} : ${m.evenement}` });
      const { data: suite } = await service.rpc("messages_commandes_noter", { p_id: m.id, p_ok: r.ok, p_erreur: r.ok ? null : r.raison });
      encore ||= r.ok && suite === true;
      if (r.ok) partis += 1;
    } catch (err) {
      await service.rpc("messages_commandes_noter", { p_id: m.id, p_ok: false, p_erreur: String(err).slice(0, 300) });
    }
  }
  // La boutique a répondu une seconde fois pendant l'envoi : ce message-là part aussitôt.
  return encore ? partis + (await envoyerMessagesCommandes(boutiqueId)) : partis;
}
