import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers } from "@/lib/console/http";

/* Le délai promis avant d'effacer les données d'une boutique partie
   (super-administrateur ; public.console_regler_delai_effacement). */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const jours = Number(formulaire.get("jours"));
    const { data, error } = await clientService(ip).rpc("console_regler_delai_effacement", { p_acteur: user.id, p_jours: Number.isInteger(jours) ? jours : null });
    const retour = (m: Record<string, string>) => vers(`/conditions?${new URLSearchParams(m)}#cdt-delai`);
    if (error) return retour({ erreur: error.hint === "delai" ? `${error.message}.` : messageBase(error) });
    return retour({ ok: data ? `Les prochaines boutiques fermées auront ${jours} jours pour reprendre leurs données.` : `Rien à changer : le délai est déjà de ${jours} jours.` });
  });
}
