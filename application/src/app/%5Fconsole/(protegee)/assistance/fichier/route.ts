import { acces } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { ipDe, vers } from "@/lib/console/http";
import { rendreDocument } from "@/lib/assistance-serveur";

/* Un document joint à un ticket, pris par SkanEcom (/assistance/fichier?message=…) : au journal. */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const a = await acces();
  if (a.etat === "anonyme") return vers("/connexion");
  if (a.etat === "refuse") return vers("/refuse");
  if (a.etat === "aal1") return vers("/double-authentification");
  const message = new URL(req.url).searchParams.get("message") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(message)) return rendreDocument(null);
  const { data } = await clientService(ipDe(req)).rpc("console_ticket_fichier", { p_acteur: a.user.id, p_message: message });
  return rendreDocument(data as { chemin: string; nom: string } | null);
}
