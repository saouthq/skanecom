import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, versCarte } from "@/lib/console/http";

/* La rédaction par l'IA (État technique) : la limite de propositions par
   boutique et par jour (public.console_regler_redaction : super-administrateur,
   au journal). 0 suspend la rédaction partout, sans toucher à la clé. */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const saisie = String(formulaire.get("par_jour") ?? "").trim();
    const parJour = /^\d{1,4}$/.test(saisie) ? Number(saisie) : NaN;
    if (!Number.isInteger(parJour)) return versCarte("/etat", "redaction", { erreur: "Écrivez un nombre de propositions, de 0 à 1 000." });
    const { error } = await clientService(ip).rpc("console_regler_redaction", { p_acteur: user.id, p_par_jour: parJour });
    if (error) return versCarte("/etat", "redaction", { erreur: error.hint === "redaction_limite" ? `${error.message}.` : messageBase(error) });
    return versCarte("/etat", "redaction", {
      ok: parJour === 0
        ? "Rédaction suspendue : plus aucune boutique ne reçoit de proposition, jusqu'à ce que vous remettiez une limite."
        : `Limite enregistrée : ${parJour.toLocaleString("fr-FR")} proposition${parJour > 1 ? "s" : ""} par boutique et par jour.`,
    });
  });
}
