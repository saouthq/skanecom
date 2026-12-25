import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, versCarte } from "@/lib/console/http";
import { retardDit } from "@/lib/console/revenus";

/* Revenus → « Quand un client est en retard » : après combien de jours une facture échue passe dans
   « À surveiller » (public.console_regler_seuil_retard : super-administrateur, au journal). */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const saisie = String(formulaire.get("jours") ?? "").trim();
    const { data, error } = await clientService(ip).rpc("console_regler_seuil_retard", { p_acteur: user.id, p_jours: /^\d{1,3}$/.test(saisie) ? Number(saisie) : null });
    if (error) return versCarte("/revenus", "retard", { erreur: error.hint === "seuil_retard" ? `${error.message}.` : messageBase(error) });
    return versCarte("/revenus", "retard", { ok: `Enregistré : signalé ${retardDit(Number(data))}.` });
  });
}
