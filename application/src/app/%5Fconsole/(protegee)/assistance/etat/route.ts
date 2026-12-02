import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers } from "@/lib/console/http";

const FAIT: Record<string, string> = {
  pris: "Vous suivez ce ticket : la boutique le voit « pris en charge ».",
  resolu: "Ticket résolu. La boutique peut le rouvrir en y répondant.",
  rouvert: "Ticket rouvert.",
};

/* Changer l'état d'un ticket sans écrire : je m'en occupe, résolu, rouvrir. Tracé. */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const numero = Number.parseInt(String(formulaire.get("numero") ?? ""), 10) || 0;
    const geste = String(formulaire.get("geste") ?? "");
    const { error } = await clientService(ip).rpc("console_etat_ticket", { p_acteur: user.id, p_numero: numero, p_geste: geste });
    const retour = `/assistance/${numero}`;
    if (error) return vers(`${retour}?${new URLSearchParams({ erreur: error.hint ? error.message : messageBase(error) })}`);
    return vers(`${retour}?${new URLSearchParams({ ok: FAIT[geste] ?? "Fait." })}`);
  });
}
