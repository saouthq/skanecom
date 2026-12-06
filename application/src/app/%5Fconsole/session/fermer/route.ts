import { clientSession } from "@/lib/console/session";
import { memeOrigine, vers } from "@/lib/console/http";

/* « Se déconnecter » (la coquille du backoffice et de la console, l'écran refusé, la double
   authentification) : cet appareil seulement. Quitter le PC du magasin ne ferme pas le
   téléphone du gérant ; fermer toutes les sessions, c'est « Se déconnecter de tous les
   appareils » (Mon compte, compte/deconnexion), un geste à part et tracé. */
export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const sb = await clientSession();
  // Par défaut, auth-js ferme toutes les sessions du compte (scope « global ») : ici, la seule courante.
  await sb.auth.signOut({ scope: "local" });
  return vers("/connexion");
}
