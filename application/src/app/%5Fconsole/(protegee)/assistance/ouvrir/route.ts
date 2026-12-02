import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers } from "@/lib/console/http";
import { annoncerALaBoutique } from "@/lib/courriels/tickets";

/* Ouvrir un ticket pour une boutique (elle a appelé, écrit ailleurs). Sa direction est prévenue. Tracé. */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const champ = (cle: string, max: number) => String(formulaire.get(cle) ?? "").slice(0, max);
    const texte = champ("texte", 4200);
    const { data, error } = await clientService(ip).rpc("console_ouvrir_ticket", {
      p_acteur: user.id, p_boutique: champ("boutique", 80), p_sujet: champ("sujet", 200), p_categorie: champ("categorie", 20), p_texte: texte,
    });
    if (error) {
      return vers(`/assistance?${new URLSearchParams({
        erreur: error.hint ? error.message : messageBase(error), pour: champ("boutique", 80), sujet: champ("sujet", 160), texte: texte.slice(0, 1500), categorie: champ("categorie", 20),
      })}`);
    }
    const r = data as { numero: number; sujet: string; etat: string; prevenir: string[]; boutique: { slug: string; nom: string } };
    annoncerALaBoutique(r.prevenir, { numero: r.numero, sujet: r.sujet, boutique: r.boutique, texte: texte.trim(), etat: r.etat, nouveau: true, capture: false });
    return vers(`/assistance/${r.numero}?${new URLSearchParams({ ok: `Ticket n° ${r.numero} ouvert pour ${r.boutique.nom} : sa direction est prévenue.` })}`);
  });
}
