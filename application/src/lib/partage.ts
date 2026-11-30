/* L'image d'aperçu d'un lien partagé (og:image) : sa version JPEG
   (app/%5Fb/[boutique]/partage). L'adresse est relative : Next la complète
   avec metadataBase, le domaine principal de la boutique (sur l'aperçu, son
   adresse workers.dev). Pas de headers() ici : il rendrait chaque page de la
   vitrine dynamique, sans cache. WhatsApp n'affiche pas les WebP : c'est
   pour lui. */

/** Monte quand le cadrage change : WhatsApp et Cloudflare gardent l'image un an. */
const VERSION_PARTAGE = 1;

export function imageDePartage(chemin: string): { url: string; width: number; height: number; type: string } {
  const propre = chemin.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
  return { url: `/partage/${propre}.jpg?v=${VERSION_PARTAGE}`, width: 1200, height: 630, type: "image/jpeg" };
}
