import { clientService } from "@/lib/console/service";
import { ecriture, messageBase, vers } from "@/lib/console/http";
import { retirerFichier } from "@/lib/gestion/fichiers";

/* Effacer le contenu d'un message d'un ticket (des prix d'achat ou un mot de passe collés là par
   erreur) : la base le vide et le note au journal, puis sa capture quitte le dépôt. */
export async function POST(req: Request) {
  return ecriture(req, async ({ user, formulaire, ip }) => {
    const numero = Number.parseInt(String(formulaire.get("numero") ?? ""), 10) || 0;
    const retour = (m: Record<string, string>) => vers(`/assistance/${numero}?${new URLSearchParams(m)}`);
    const { data: capture, error } = await clientService(ip).rpc("console_effacer_message", { p_acteur: user.id, p_message: String(formulaire.get("message") ?? "") });
    if (error) return retour({ erreur: error.hint ? error.message : messageBase(error) });
    if (typeof capture === "string") {
      await retirerFichier(capture).catch((e) => console.error(`capture d'un message effacé (${capture}) : ${String((e as Error)?.message ?? e)}`));
    }
    return retour({ ok: "Message effacé : son contenu n'est plus lisible, ni par la boutique, ni par vous." });
  });
}
