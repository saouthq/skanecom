import { clientSession } from "@/lib/console/session";
import { clientService } from "@/lib/console/service";
import { ipDe, memeOrigine, vers, versAvecErreur } from "@/lib/console/http";
import { COOKIE_SUITE, suiteSure } from "@/lib/console/suite";

/* Connexion par mot de passe (GoTrue). La session est écrite dans les
   cookies par @supabase/ssr ; la suite (administrateur ? double
   authentification ?) est décidée par /double-authentification.
   Les échecs sont comptés en base (…_restes_relecture) : 5 par adresse, ou
   20 par adresse IP, en un quart d'heure, et on attend. GoTrue ne voit que
   l'adresse du Worker : sans ce compte, un robot essaierait sans fin — ou
   ferait bloquer tout le monde. */
export async function POST(req: Request) {
  if (!memeOrigine(req)) return new Response("Origine refusée", { status: 403 });
  const f = await req.formData();
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const motDePasse = String(f.get("mot_de_passe") ?? "");

  const suite = suiteSure(String(f.get("suite") ?? ""));
  const garde = { email, ...(suite ? { suite } : {}) };
  const ip = ipDe(req);
  const service = clientService(ip);
  const { data: attente } = await service.rpc("connexion_attente", { p_email: email, p_ip: ip });
  // Des codes, que la page traduit (lib/console/messages-porte.ts) : jamais une phrase dans l'adresse.
  if (Number(attente) > 0) {
    return versAvecErreur("/connexion", "essais", { ...garde, attente: String(Math.min(60, Math.ceil(Number(attente)))) });
  }

  const sb = await clientSession();
  const { error } = await sb.auth.signInWithPassword({ email, password: motDePasse });
  // Un essai noté ; si la base ne répond pas, l'entrée n'en dépend pas.
  await service.rpc("connexion_noter", { p_email: email, p_ip: ip, p_reussie: !error }).then(() => null, () => null);
  // Un seul message pour « inconnu » et « mauvais mot de passe » : on ne dit
  // pas quelles adresses ont un compte.
  if (error) return versAvecErreur("/connexion", "identifiants", garde);
  const reponse = vers("/double-authentification");
  // La page d'où la session avait pris fin : l'entrée du backoffice y ramène (quart d'heure).
  if (suite) {
    const sur = new URL(req.url).protocol === "https:" ? "; Secure" : "";
    reponse.headers.append("set-cookie", `${COOKIE_SUITE}=${encodeURIComponent(suite)}; Path=/; Max-Age=900; HttpOnly; SameSite=Lax${sur}`);
  }
  return reponse;
}
