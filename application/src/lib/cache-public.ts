/* ============================================================================
   LE CACHE DES ROUTES PUBLIQUES DE LA VITRINE

   vinext pose « private, no-cache, no-store » sur toute route (route.ts) atteinte
   par une réécriture du proxy, quoi que la route ait demandé (le chemin brut est
   « observable », app-route-handler-execution.js). Or chaque vitrine passe par la
   réécriture vers /_b/<boutique>/… : l'aperçu de partage (une photo redessinée,
   censée se garder un an), l'icône, le manifeste, robots.txt, le plan du site, le
   flux Merchant et llms.txt n'étaient donc jamais gardés, ni par le navigateur, ni
   par WhatsApp, ni par les robots (constaté sur l'aperçu en ligne, 05/12).

   Une route publique, qui ne lit ni cookie ni session, dit sa vraie politique dans
   un en-tête à elle (avecCachePublic) ; le Worker (src/worker.ts) la remet en
   Cache-Control et retire l'en-tête (politiquePublique). Jamais pour une réponse
   qui pose un cookie, ni pendant l'aperçu d'un brouillon, ni pour une politique
   qui ne commence pas par « public ».
   ========================================================================== */

/** L'en-tête où une route publique dépose sa politique de cache. */
export const ENTETE_CACHE_PUBLIC = "x-skanecom-cache";

const COOKIE_APERCU = "skanecom_apercu";

/** Les en-têtes d'une réponse publique : Cache-Control (pour le cas où vinext le garde) et sa copie pour le Worker. */
export function avecCachePublic(politique: string, entetes: Record<string, string> = {}): Record<string, string> {
  return { ...entetes, "cache-control": politique, [ENTETE_CACHE_PUBLIC]: politique };
}

/** La réponse telle qu'elle part : la politique de la route remise, l'en-tête interne retiré. */
export function politiquePublique(requete: Request, reponse: Response): Response {
  const politique = reponse.headers.get(ENTETE_CACHE_PUBLIC);
  if (politique === null) return reponse;
  const entetes = new Headers(reponse.headers);
  entetes.delete(ENTETE_CACHE_PUBLIC);
  const lecture = requete.method === "GET" || requete.method === "HEAD";
  const apercu = new URL(requete.url).searchParams.has("apercu")
    || (requete.headers.get("cookie") ?? "").split(";").some((c) => c.trim().startsWith(`${COOKIE_APERCU}=`));
  if (lecture && !apercu && !entetes.has("set-cookie") && /^public\s*,/.test(politique.trim())) entetes.set("cache-control", politique);
  return new Response(reponse.body, { status: reponse.status, statusText: reponse.statusText, headers: entetes });
}
