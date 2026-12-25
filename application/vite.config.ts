import { execSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { responseStoreServiceBinding } from "./cloudflare.config";
import { FICHIER_DU_CACHE, borneLesAttentes } from "./src/lib/construction/attente-bornee";
import { responseStoreAdapter } from "@vinext/cloudflare/cache/response-store-adapter";
import { imagesOptimizer } from "@vinext/cloudflare/images/images-optimizer";

/* La version construite (src/lib/version.ts, État technique → Version en ligne) :
   le commit et son titre (la CI les donne, sinon git), l'heure, et la dernière
   migration que ce code attend de la base. */
function versionConstruite() {
  const git = (commande: string) => {
    try { return execSync(`git ${commande}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; }
  };
  let migrations: string[] = [];
  try { migrations = readdirSync(new URL("../supabase/migrations", import.meta.url)).filter((f) => f.endsWith(".sql")).sort(); } catch { /* hors du dépôt */ }
  return {
    version: (process.env.SKANECOM_VERSION || git("rev-parse --short=7 HEAD") || "locale").slice(0, 64),
    titre: (process.env.SKANECOM_TITRE || git("log -1 --format=%s")).slice(0, 300),
    construite_le: process.env.SKANECOM_CONSTRUITE_LE || new Date().toISOString(),
    migration: migrations.at(-1)?.split("_")[0] ?? null,
  };
}

/* Les balises de la page (titre, description, partage) dans le <head>, pour TOUS — next.config.ts,
   htmlLimitedBots : /.*\/. vinext 1.0.0 l'oublie quand la requête n'a pas de user-agent
   (« if (!userAgent) return true » : métadonnées en fin de page), et la régénération de fond du
   cache Cloudflare rend justement la page sans user-agent : passé ses 300 s, chaque page en cache
   perdait sa description en tête (Lighthouse « pas de meta description », aperçus WhatsApp et
   Facebook sans titre). Ici, une liste réglée s'applique aussi à un user-agent vide ; sans liste
   réglée, rien ne change. Si une version de vinext ne contient plus cette ligne, la construction
   s'arrête : à revoir (le défaut est peut-être corrigé). */
function metadonneesEnTeteSansUserAgent(): Plugin {
  const avant = "if (!userAgent) return true;";
  return {
    name: "skanecom:metadonnees-en-tete",
    enforce: "pre",
    transform(code, id) {
      if (!/vinext[\\/]dist[\\/]server[\\/]streaming-metadata\.js$/.test(id.split("?")[0])) return null;
      if (!code.includes(avant)) {
        throw new Error("vinext/streaming-metadata.js a changé : revoir metadonneesEnTeteSansUserAgent (vite.config.ts).");
      }
      return { code: code.replace(avant, "if (!userAgent && !htmlLimitedBots) return true;"), map: null };
    },
  };
}

/* Le cache des pages n'attend plus sans fin la lecture d'un visiteur parti (src/lib/construction/attente-bornee.ts). */
function cacheSansAttenteSansFin(): Plugin {
  return {
    name: "skanecom:attente-bornee",
    enforce: "pre",
    transform: (code, id) => FICHIER_DU_CACHE.test(id.split("?")[0]) ? { code: borneLesAttentes(code), map: null } : null,
  };
}

export default defineConfig({
  define: {
    __SKANECOM_VERSION__: JSON.stringify(versionConstruite()),
    // Le nom du Worker de l'application (cloudflare.config.ts) : le trafic le reconnaît parmi les autres.
    __SKANECOM_WORKER__: JSON.stringify(process.env.SKANECOM_WORKER || "skanecom-application"),
  },
  // En local seulement : autorise les faux domaines du test de séparation du
  // cache (scripts/test-domaines.sh). Sans effet sur le Worker déployé.
  preview: { allowedHosts: [".localhost"] },
  plugins: [
    metadonneesEnTeteSansUserAgent(),
    cacheSansAttenteSansFin(),
    vinext({
      cache: responseStoreAdapter(),
      images: { optimizer: imagesOptimizer() },
    }),
    cloudflare({
      auxiliaryWorkers: [{ config: responseStoreServiceBinding }],
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});
