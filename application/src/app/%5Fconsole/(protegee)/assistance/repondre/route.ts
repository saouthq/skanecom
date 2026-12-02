import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers } from "@/lib/console/http";
import { deposeCapture } from "@/lib/assistance-serveur";
import { annoncerALaBoutique } from "@/lib/courriels/tickets";
import { retirerFichier } from "@/lib/gestion/fichiers";

/* Répondre à un ticket (ou y laisser une note interne). La boutique est prévenue par e-mail, en fond. Tracé. */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const numero = Number.parseInt(String(formulaire.get("numero") ?? ""), 10) || 0;
    const texte = String(formulaire.get("texte") ?? "").slice(0, 4200);
    const interne = Boolean(formulaire.get("interne"));
    const retour = `/assistance/${numero}`;
    const refus = (m: string) => vers(`${retour}?${new URLSearchParams({ erreur: m, texte: texte.slice(0, 1500) })}#repondre`);
    const slug = String(formulaire.get("boutique") ?? "");
    const depot = /^[a-z0-9-]{1,60}$/.test(slug) ? await deposeCapture(slug, formulaire.get("capture")) : { chemin: null };
    if ("erreur" in depot) return refus(depot.erreur);
    const { data, error } = await clientService(ip).rpc("console_repondre_ticket", {
      p_acteur: user.id, p_numero: numero, p_texte: texte, p_interne: interne,
      p_etat: String(formulaire.get("etat") ?? "attente"), p_capture: depot.chemin,
    });
    if (error) {
      if (depot.chemin) await retirerFichier(depot.chemin).catch(() => undefined);
      return refus(error.hint ? error.message : messageBase(error));
    }
    const r = data as { numero: number; interne: boolean; sujet?: string; etat?: string; prevenir: string[]; boutique?: { slug: string; nom: string } };
    if (!r.interne && r.boutique) {
      annoncerALaBoutique(r.prevenir, {
        numero: r.numero, sujet: r.sujet ?? "", boutique: r.boutique, texte: texte.trim() || null, etat: r.etat ?? "attente", nouveau: false, capture: Boolean(depot.chemin),
      });
    }
    const ok = r.interne ? "Note interne enregistrée : la boutique ne la voit pas."
      : r.etat === "resolu" ? "Réponse envoyée, ticket résolu. La boutique est prévenue."
      : r.etat === "en_cours" ? "Réponse envoyée : le ticket reste chez nous. La boutique est prévenue."
      : "Réponse envoyée : à la boutique de répondre. Elle est prévenue.";
    return vers(`${retour}?${new URLSearchParams({ ok })}`);
  });
}
