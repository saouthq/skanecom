import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers, versCarte } from "@/lib/console/http";
import { rafraichirSite } from "@/lib/site-cache";

/* Comment joindre SkanEcom : le téléphone et le WhatsApp montrés sur
   le site public et à qui n'arrive plus à entrer (public.console_regler_contact), et l'adresse, qui
   est aussi celle où vont les réponses des équipes (vide : l'adresse
   d'expédition ; public.console_regler_reponse_plateforme). La base
   revérifie le super-administrateur et trace. Un refus rend la saisie. */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const champ = (cle: string) => String(formulaire.get(cle) ?? "").trim().slice(0, 200);
    const saisie = { telephone: champ("telephone"), whatsapp: champ("whatsapp"), reponse_a: champ("reponse_a") };
    const refus = (e: { hint?: string; code?: string; message?: string }) =>
      vers(`/courriels/envoi?${new URLSearchParams({ ...saisie, carte: "reponse", ancre: "t-reponse", erreur: e.hint === "numero" || e.code === "22023" ? `${e.message}.` : messageBase(e) })}#t-reponse`);
    const service = clientService(ip);
    const { data: numeros, error: e1 } = await service.rpc("console_regler_contact", { p_acteur: user.id, p_telephone: saisie.telephone, p_whatsapp: saisie.whatsapp });
    if (e1) return refus(e1);
    const { data: adresse, error: e2 } = await service.rpc("console_regler_reponse_plateforme", { p_acteur: user.id, p_reponse_a: saisie.reponse_a });
    if (e2) return refus(e2);
    if (!numeros && !adresse) return versCarte("/courriels/envoi", "reponse", { ok: "Rien n'a changé." });
    rafraichirSite();
    const montre = saisie.telephone || saisie.whatsapp || saisie.reponse_a;
    return versCarte("/courriels/envoi", "reponse", {
      ok: montre ? "Enregistré : le site et la page de connexion des boutiques le montrent dès maintenant." : "Enregistré : ni le site ni la page de connexion ne montrent plus comment vous joindre.",
    });
  });
}
