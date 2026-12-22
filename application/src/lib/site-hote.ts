/* ============================================================================
   L'ADRESSE DU SITE PUBLIC DE SKANECOM — lue par la façade (src/proxy.ts) :
   rien que des fonctions pures, sans dépendance (lib/site.ts pour le reste).

   NEXT_PUBLIC_SITE_HOTE : skanecom.com en production, skanecom.localhost en
   local. « www. » devant redirige vers elle. Sans réglage : pas de site.
   ========================================================================== */

const propre = (v: string | undefined) => (v ?? "").trim().toLowerCase();

/** L'adresse du site public, sans « www. » (vide si elle n'est pas réglée). */
export function hoteSite(): string {
  return propre(process.env.NEXT_PUBLIC_SITE_HOTE).replace(/^www\./, "");
}

/** Ce qu'un hôte demandé est pour le site : lui-même, sa forme en « www. » (à rediriger), ou rien. */
export function hoteDuSite(hote: string): "site" | "www" | null {
  const site = hoteSite();
  if (!site || !hote) return null;
  if (hote === site) return "site";
  return hote === `www.${site}` ? "www" : null;
}

/** L'adresse publique d'un hôte : http et le port en local (*.localhost), https sinon. */
export function adresseHote(hote: string, port: string = process.env.PORT || "4200"): string {
  return hote === "localhost" || hote.endsWith(".localhost") ? `http://${hote}:${port}` : `https://${hote}`;
}
