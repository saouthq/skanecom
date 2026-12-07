import { accesEquipe, clientSession, versConnexion } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";
import { deposeCapture } from "@/lib/assistance-serveur";
import { annoncerASkanEcom } from "@/lib/courriels/tickets";
import { clientService } from "@/lib/console/service";
import { retirerFichier } from "@/lib/gestion/fichiers";

/* ============================================================================
   LES GESTES DE L'ASSISTANCE, CÔTÉ BOUTIQUE — ouvrir un ticket, y répondre
   (le rouvrir s'il était résolu), le clore. Des formulaires ordinaires ; la
   base revérifie tout (gestion_ouvrir_ticket, gestion_repondre_ticket,
   gestion_resoudre_ticket) avec la session du membre. La capture est déposée
   d'abord, et retirée si la base refuse le message. SkanEcom est prévenue
   par e-mail, en fond : les adresses de son équipe sont lues ici, avec la clé
   de service, et jamais rendues au membre (migration …_audit_donnees).
   ========================================================================== */

export const dynamic = "force-dynamic";

const ENVOI_MAX = 12 * 1024 * 1024;

type Rendu = { numero: number; sujet?: string; bloquant: boolean; rouvert?: boolean; boutique: { slug: string; nom: string }; auteur: string | null };

/** Qui prévenir chez SkanEcom. Sans réponse, personne : le ticket est en base, et la console le compte. */
async function destinatairesSkanEcom(): Promise<unknown> {
  try {
    const { data, error } = await clientService().rpc("ticket_destinataires_skanecom");
    if (error) console.error(`assistance : les adresses de SkanEcom n'ont pas été lues (${error.code})`);
    return data ?? [];
  } catch {
    console.error("assistance : les adresses de SkanEcom n'ont pas été lues (clé de service absente)");
    return [];
  }
}

function lisible(hint: string | undefined, message: string): string {
  switch (hint) {
    case "support": return "En accès support, répondez depuis la console SkanEcom.";
    case "ticket": return "Ce ticket n'existe plus.";
    case "role": return message.startsWith("L'abonnement") ? message : "Votre rôle ne permet pas ce geste.";
    default: return message;
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const { slug } = await params;
  const a = await accesEquipe();
  if (a.etat === "anonyme") return vers(await versConnexion());
  if (a.etat === "aucune") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const boutique = a.boutiques.find((b) => b.slug === slug);
  if (!boutique) return new Response("Boutique introuvable", { status: 404 });
  const base = `/gestion/${slug}/assistance`;
  if (Number(req.headers.get("content-length") ?? 0) > ENVOI_MAX) {
    return vers(`${base}?${new URLSearchParams({ erreur: "Envoi trop lourd : la capture pèse 10 Mo au plus." })}`);
  }

  const f = await req.formData();
  const texte = (cle: string, max: number) => String(f.get(cle) ?? "").slice(0, max);
  const geste = texte("geste", 20);
  const numero = Number.parseInt(texte("numero", 12), 10) || 0;
  const sb = await clientSession();

  if (geste === "resoudre") {
    const { error } = await sb.rpc("gestion_resoudre_ticket", { p_boutique_id: boutique.boutique_id, p_numero: numero });
    if (error) return vers(`${base}/${numero}?${new URLSearchParams({ erreur: lisible(error.hint, error.message) })}`);
    return vers(`${base}/${numero}?${new URLSearchParams({ ok: "Ticket résolu. Il reste dans « Résolus » : répondez-y s'il faut le rouvrir." })}`);
  }

  if (geste !== "ouvrir" && geste !== "repondre") return vers(`${base}?${new URLSearchParams({ erreur: "Geste inconnu." })}`);
  const message = texte("texte", 4200);
  // Le retour sur le formulaire, ce qui était saisi gardé (sauf la capture : le navigateur ne la rend pas).
  const refus = (m: string, champ?: string) => geste === "ouvrir"
    ? vers(`${base}/nouveau?${new URLSearchParams({
        erreur: m, ...(champ ? { champ } : {}), sujet: texte("sujet", 160), texte: message.slice(0, 1500), categorie: texte("categorie", 20),
        ...(f.get("bloquant") ? { bloquant: "1" } : {}), ...(texte("page", 300) ? { depuis: texte("page", 300) } : {}),
      })}`)
    : vers(`${base}/${numero}?${new URLSearchParams({ erreur: m, texte: message.slice(0, 1500) })}#repondre`);

  const depot = await deposeCapture(slug, f.get("capture"));
  if ("erreur" in depot) return refus(depot.erreur);

  const { data, error } = geste === "ouvrir"
    ? await sb.rpc("gestion_ouvrir_ticket", {
        p_boutique_id: boutique.boutique_id, p_sujet: texte("sujet", 200), p_categorie: texte("categorie", 20), p_texte: message,
        p_bloquant: Boolean(f.get("bloquant")), p_page: texte("page", 300) || null, p_capture: depot.chemin,
      })
    : await sb.rpc("gestion_repondre_ticket", { p_boutique_id: boutique.boutique_id, p_numero: numero, p_texte: message, p_capture: depot.chemin });
  if (error) {
    if (depot.chemin) await retirerFichier(depot.chemin).catch(() => undefined);
    return refus(lisible(error.hint, error.message), error.hint === "sujet" || error.hint === "texte" ? error.hint : undefined);
  }
  const r = data as Rendu;
  annoncerASkanEcom(await destinatairesSkanEcom(), {
    numero: r.numero, sujet: r.sujet ?? texte("sujet", 140).trim(), boutique: r.boutique, auteur: r.auteur, texte: message.trim() || null,
    bloquant: r.bloquant, nouveau: geste === "ouvrir", rouvert: r.rouvert, capture: Boolean(depot.chemin),
  });
  const ok = geste === "ouvrir"
    ? `Ticket n° ${r.numero} envoyé à SkanEcom. La réponse arrive ici, et par e-mail.`
    : r.rouvert ? "Ticket rouvert : SkanEcom est prévenue." : "Message envoyé à SkanEcom.";
  return vers(`${base}/${r.numero}?${new URLSearchParams({ ok })}`);
}
