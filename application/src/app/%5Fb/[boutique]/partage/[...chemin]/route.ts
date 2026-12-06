import { chargeCadre } from "@/lib/boutique";
import { urlFichier } from "@/lib/photos";
import { avecCachePublic } from "@/lib/cache-public";

/* ============================================================================
   L'IMAGE D'APERÇU D'UN LIEN PARTAGÉ — /partage/<chemin d'une photo>

   Les photos sont en WebP (la chaîne des photos ne produit que ce format) ;
   WhatsApp n'affiche pas d'aperçu WebP : un lien de la boutique collé dans
   une conversation n'avait qu'une icône de lien (vérifié sur un iPhone,
   30/11). Ici, la photo devient un JPEG 1 200 × 630, cadré au centre — le
   format que WhatsApp, Facebook, Telegram et X montrent en grand.

   Seules les photos du dossier de la boutique passent (pas de convertisseur
   ouvert à tout Internet). L'adresse : /partage/<chemin de la photo>.jpg. Le nom d'une photo ne change jamais : le JPEG est
   gardé un an, par le navigateur, par Cloudflare (Cache API), par WhatsApp.
   ========================================================================== */

const LARGEUR = 1200;
const HAUTEUR = 630;
const CHEMIN = /^[a-z0-9-]+\/[A-Za-z0-9/_.-]+\.(webp|png|jpe?g)$/;
const GARDE = "public, max-age=31536000, immutable";

export async function GET(req: Request, { params }: { params: Promise<{ boutique: string; chemin: string[] }> }) {
  const { boutique, chemin: morceaux } = await params;
  // L'adresse finit par « .jpg » (ce qu'elle rend) : certains lecteurs d'aperçu se fient à l'extension.
  const chemin = morceaux.map(decodeURIComponent).join("/").replace(/\.jpg$/, "");
  const cadre = await chargeCadre(boutique);
  if (!cadre || !CHEMIN.test(chemin) || chemin.includes("..") || !chemin.startsWith(`${cadre.boutique.slug}/`)) {
    return new Response("Introuvable", { status: 404 });
  }

  const cache = typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : undefined;
  const cle = new Request(new URL(req.url).toString(), { method: "GET" });
  const garde = await cache?.match(cle).catch(() => undefined);
  // Une copie gardée avant le 06/12 n'a pas l'en-tête que lit le Worker (lib/cache-public.ts) : on le remet.
  if (garde) return new Response(garde.body, { status: garde.status, headers: { ...Object.fromEntries(garde.headers), ...avecCachePublic(GARDE) } });

  const source = await fetch(urlFichier(chemin)).catch(() => null);
  if (!source?.ok) return new Response("Introuvable", { status: 404 });
  const octets = new Uint8Array(await source.arrayBuffer());

  let jpeg: Uint8Array;
  try {
    const { PhotonImage, SamplingFilter, crop, resize } = await import("@cf-wasm/photon");
    const image = PhotonImage.new_from_byteslice(octets);
    const [l, h] = [image.get_width(), image.get_height()];
    // Couvrir 1 200 × 630, puis garder le centre (un peu plus haut que le milieu : les visages, les objets posés).
    const echelle = Math.max(LARGEUR / l, HAUTEUR / h);
    const [lr, hr] = [Math.max(LARGEUR, Math.round(l * echelle)), Math.max(HAUTEUR, Math.round(h * echelle))];
    const reduite = resize(image, lr, hr, SamplingFilter.Lanczos3);
    image.free();
    const x = Math.floor((lr - LARGEUR) / 2);
    // Une photo en hauteur (un mannequin, un visage) : le haut compte plus — la tête ne saute pas.
    const y = Math.floor((hr - HAUTEUR) * (h > l ? 0.22 : 0.4));
    const cadree = crop(reduite, x, y, x + LARGEUR, y + HAUTEUR);
    reduite.free();
    jpeg = cadree.get_bytes_jpeg(82);
    cadree.free();
  } catch (e) {
    console.error(`partage (${boutique}) : ${chemin} illisible`, e);
    return new Response(null, { status: 302, headers: avecCachePublic("public, max-age=300", { location: urlFichier(chemin) }) });
  }

  const reponse = new Response(jpeg as unknown as BodyInit, {
    headers: avecCachePublic(GARDE, { "content-type": "image/jpeg", "content-length": String(jpeg.byteLength) }),
  });
  await cache?.put(cle, reponse.clone()).catch(() => {});
  return reponse;
}
