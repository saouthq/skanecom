import { adresseGestion } from "@/lib/console/portes";
import { clientService } from "@/lib/console/service";
import { t } from "@/lib/i18n";
import { formatePrix } from "@/lib/prix";
import { envoiePush, paireNeuve, type AppareilPush, type ClesPush } from "@/lib/push";

/* ============================================================================
   LES NOTIFICATIONS DE L'ÉQUIPE (migration …_notifications) — une commande,
   une annulation, une demande : la base met l'événement en file, on le remet
   ici aux appareils de ceux qu'il regarde. Après l'événement, à l'ouverture
   du backoffice, aux tâches de fond. Ni nom ni téléphone : un écran
   verrouillé se lit par-dessus l'épaule.
   ========================================================================== */

export type GenreNotification = "commande" | "annulation" | "contact" | "sav" | "devis" | "compte_pro" | "demande" | "attente";
export type NotificationDue = {
  id: number;
  genre: GenreNotification | "essai";
  boutique: { slug: string; nom: string };
  faits: {
    numero?: string; total_millimes?: number; pieces?: number; gouvernorat?: string | null; retrait?: boolean;
    sujet?: string | null; /** « suivi » : demandé sans se connecter. */ voie?: string | null; article?: string | null; client_id?: string; societe?: string;
    /** Le rappel des commandes qui attendent un appel (private.rappel_commandes). */
    nombre?: number; montant_millimes?: number; jours?: number;
  };
  appareils: (AppareilPush & { id: string })[];
};

/** Ce que l'appareil affiche, et où mène un appui. `etiquette` : deux nouvelles du même objet n'en font qu'une. */
export function contenuNotification(n: Pick<NotificationDue, "genre" | "boutique" | "faits">): { titre: string; texte: string; chemin: string; etiquette: string } {
  const { faits: f, boutique } = n;
  const base = `/gestion/${boutique.slug}`;
  const tn = t.notifications;
  const suite = (...x: (string | null | undefined | false)[]) => x.filter(Boolean).join(" · ");
  const numero = encodeURIComponent(f.numero ?? "");
  switch (n.genre) {
    case "commande":
      return { titre: tn.commande(formatePrix(f.total_millimes ?? 0)), chemin: `${base}/commandes/${numero}`, etiquette: `commande-${f.numero}`,
        texte: suite(boutique.nom, tn.pieces(f.pieces ?? 0), f.retrait ? tn.retrait : f.gouvernorat, f.numero) };
    case "annulation":
      return { titre: tn.annulation(f.numero ?? ""), chemin: `${base}/commandes/${numero}`, etiquette: `commande-${f.numero}`, texte: suite(boutique.nom, tn.annulationTexte) };
    case "contact":
      return { titre: tn.contact, chemin: `${base}/demandes`, etiquette: `contact-${f.numero}`, texte: suite(boutique.nom, f.sujet, f.numero) };
    case "sav":
      return { titre: tn.sav, chemin: `${base}/sav/${numero}`, etiquette: `sav-${f.numero}`, texte: suite(boutique.nom, f.article, f.numero) };
    case "demande":
      return { titre: tn.demande[f.sujet ?? ""] ?? tn.demandeTexte, chemin: `${base}/commandes/${numero}`, etiquette: `demande-${f.numero}`, texte: suite(boutique.nom, f.voie === "suivi" && !["a_corriger", "a_annuler"].includes(f.sujet ?? "") ? tn.demandeSansSeConnecter : ["message", "correction"].includes(f.sujet ?? "") ? tn.demandeALire : ["a_corriger", "a_annuler"].includes(f.sujet ?? "") ? tn.demandeAVerifier : tn.demandeTexte, f.numero) };
    case "devis":
      return { titre: tn.devis, chemin: `${base}/devis/${numero}`, etiquette: `devis-${f.numero}`, texte: suite(boutique.nom, tn.pieces(f.pieces ?? 0), f.numero) };
    case "compte_pro":
      return { titre: tn.comptePro, chemin: `${base}/clients/${f.client_id}`, etiquette: `pro-${f.client_id}`, texte: suite(boutique.nom, f.societe) };
    case "attente":
      return { titre: tn.attente(f.nombre ?? 0), chemin: `${base}?etape=a_confirmer`, etiquette: "attente", texte: suite(boutique.nom, formatePrix(f.montant_millimes ?? 0), tn.attenteTexte(f.jours ?? 1)) };
    default:
      return { titre: tn.essai, chemin: `${base}/aujourdhui`, etiquette: "essai", texte: suite(boutique.nom, tn.essaiTexte) };
  }
}

/** La paire de clés de la plateforme : créée au premier besoin, gardée en base. */
export async function clesPlateforme(): Promise<ClesPush | null> {
  const service = clientService();
  const { data } = await service.rpc("push_cles");
  if (data) return data as ClesPush;
  const neuve = await paireNeuve();
  const { data: gardee } = await service.rpc("push_cles", { p_publique: neuve.publique, p_privee: neuve.privee });
  return (gardee as ClesPush | null) ?? null;
}

/** En local, le relais de l'API reçoit à la place de Google ou d'Apple (outils/relais-rest.mjs) ; en ligne, rien. */
const relaisLocal = () => (process.env.COURRIELS_ENVOI === "relais" ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/push-dev` : null);

/** Un tour de la file (dix événements au plus). Ne lève jamais. */
export async function tourNotifications(boutiqueId?: string | null): Promise<{ partis: number; essayes: number; raison: string | null; erreur: string | null }> {
  try {
    const service = clientService();
    const { data, error } = await service.rpc("push_file", { p_boutique_id: boutiqueId ?? null, p_limite: 10 });
    if (error) return { partis: 0, essayes: 0, raison: null, erreur: `La file ne se lit pas : ${error.message}` };
    const dues = (data ?? []) as NotificationDue[];
    if (dues.length === 0) return { partis: 0, essayes: 0, raison: null, erreur: null };
    const cles = await clesPlateforme();
    if (!cles) return { partis: 0, essayes: dues.length, raison: null, erreur: "Les clés d'envoi ne se lisent pas" };
    const contact = adresseGestion() ?? "https://skanecom.com";
    let partis = 0;
    for (const n of dues) {
      const { titre, texte, chemin, etiquette } = contenuNotification(n);
      const message = JSON.stringify({ titre, texte, chemin, etiquette });
      const sorts = await Promise.all(n.appareils.map((a) => envoiePush(a, message, cles, contact, relaisLocal())));
      const disparus = n.appareils.filter((_, i) => sorts[i] === "disparu").map((a) => a.id);
      // Un seul appareil joint suffit : retenter ferait sonner deux fois les autres.
      const ok = sorts.includes("parti") || disparus.length === n.appareils.length;
      await service.rpc("push_noter", { p_id: n.id, p_ok: ok, p_disparus: disparus });
      if (ok) partis += 1;
    }
    return { partis, essayes: dues.length, raison: partis < dues.length ? "Le service d'envoi n'a pas pris une notification." : null, erreur: null };
  } catch (e) {
    return { partis: 0, essayes: 0, raison: null, erreur: String(e).slice(0, 300) };
  }
}
