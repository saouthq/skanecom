import { chargeCadre } from "@/lib/boutique";
import { urlFichier } from "@/lib/photos";

/* La vitrine sur l'écran d'accueil du téléphone (réglage vitrine.installable,
   éteint par défaut) : son nom, son icône (celle de l'onglet), ses couleurs.
   Aucun service worker : rien n'est gardé, la vitrine reste toujours à jour.
   Sans le réglage, ou sans icône, pas de manifeste (404) : le navigateur ne
   propose rien. */
export const revalidate = 300;

export async function GET(_: Request, { params }: { params: Promise<{ boutique: string }> }) {
  const { boutique } = await params;
  const cadre = await chargeCadre(boutique);
  if (!cadre || !cadre.installable || !cadre.theme.favicon) return new Response(null, { status: 404 });
  const nom = cadre.boutique.nom.trim();
  const icone = urlFichier(cadre.theme.favicon);
  const manifeste = {
    id: "/",
    name: nom,
    short_name: nom.slice(0, 12).trim(),
    lang: cadre.boutique.langue_defaut,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: cadre.theme.couleurs.fond,
    theme_color: cadre.theme.couleurs.fond,
    icons: [{ src: icone, sizes: "any", purpose: "any" }],
  };
  return new Response(JSON.stringify(manifeste), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}
