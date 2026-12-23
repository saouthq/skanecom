import entree from "vinext/server/fetch-handler";
import { oublierJetonInterne, tirerJetonInterne } from "@/lib/console/interne";
import { pagePanne } from "@/lib/maintenance";
import { politiquePublique } from "@/lib/cache-public";
import { hoteDe, plusOuverte } from "@/lib/annuaire";

export * from "vinext/server/fetch-handler";

/* ============================================================================
   LE WORKER — vinext répond aux requêtes ; le déclencheur planifié
   (cloudflare.config.ts, chaque heure) lance la surveillance. Il passe par
   la route de la console comme une requête (POST /crochets/surveillance sur
   l'hôte de la console), dans le même isolat, avec un jeton tiré pour cet
   appel puis oublié : de l'extérieur, la route ne répond rien.
   ========================================================================== */

// Le contexte d'exécution du Worker (types de Cloudflare non chargés ici).
type Contexte = { waitUntil(promesse: Promise<unknown>): void; passThroughOnException(): void };
type Gestionnaire = {
  fetch(requete: Request, env: unknown, ctx: Contexte): Promise<Response> | Response;
};
const application = entree as unknown as Gestionnaire;
/** Le déclencheur du relevé du trafic (cloudflare.config.ts). */
const CRON_TRAFIC = "17 * * * *";

/** Une page que le navigateur affiche (pas un appel de données, pas la navigation interne en RSC). */
function pageDemandee(r: Request): boolean {
  if (r.method !== "GET") return false;
  if (r.headers.has("rsc") || new URL(r.url).searchParams.has("_rsc")) return false;
  return (r.headers.get("accept") ?? "").includes("text/html");
}

const worker = {
  ...(entree as object),
  // Une page qui casse au rendu : jamais le message technique brut (ni la pile, qui dit les chemins du serveur),
  // mais la page « Un contretemps », qui réessaie seule.
  async fetch(requete: Request, env: unknown, ctx: Contexte): Promise<Response> {
    try {
      let r = await application.fetch(requete, env, ctx);
      // Introuvable parce que la boutique vient d'être suspendue : sa page de fermeture, pas la nôtre.
      if (r.status === 404 && pageDemandee(requete) && await plusOuverte(hoteDe(requete.headers.get("host") ?? new URL(requete.url).host))) {
        r = await application.fetch(requete, env, ctx);
      }
      if (r.status >= 500 && pageDemandee(requete) && !(r.headers.get("content-type") ?? "").includes("text/html")) {
        console.error(`page en panne (${r.status}) : ${new URL(requete.url).pathname} ${(await r.text().catch(() => "")).slice(0, 200)}`);
        return pagePanne();
      }
      // Les routes publiques de la vitrine retrouvent leur politique de cache (lib/cache-public.ts).
      return politiquePublique(requete, r);
    } catch (e) {
      if (!pageDemandee(requete)) throw e;
      console.error(`page en panne : ${new URL(requete.url).pathname}`, e);
      return pagePanne();
    }
  },

  async scheduled(controleur: { cron: string; scheduledTime: number }, env: unknown, ctx: Contexte) {
    const hote = process.env.NEXT_PUBLIC_CONSOLE_HOTE;
    if (!hote) {
      console.error("surveillance : NEXT_PUBLIC_CONSOLE_HOTE manque, le passage de l'heure ne part pas");
      return;
    }
    const jeton = tirerJetonInterne();
    try {
      const r = await application.fetch(
        // À la 17e minute (cloudflare.config.ts), le relevé du trafic seul ; à l'heure pile, la surveillance.
        new Request(`https://${hote}/crochets/surveillance${controleur.cron === CRON_TRAFIC ? "?quoi=trafic" : ""}`, { method: "POST", headers: { host: hote, "x-surveillance": jeton } }),
        env, ctx,
      );
      const corps = await r.text();
      if (!r.ok) console.error(`surveillance (${controleur.cron}) : le passage a échoué (${r.status}) ${corps.slice(0, 300)}`);
    } finally {
      oublierJetonInterne();
    }
  },
};

export default worker;
