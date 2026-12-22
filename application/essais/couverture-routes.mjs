import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/* ============================================================================
   LA COUVERTURE DES ÉCRANS ET DES ROUTES — quelles pages (page.tsx) et quelles
   routes (route.ts) les parcours ont réellement touchées.

   Les parcours, lancés avec COUVERTURE=<fichier>, écrivent chaque page ouverte
   et chaque envoi à l'application (testeur.mjs) : « MÉTHODE genre hôte chemin ».
   Ce script relit ces traces, refait le routage de src/proxy.ts (console et
   gestion → /_console/…, le site public → /_site/…, une vitrine → /_b/<boutique>/…) et range chaque
   requête sous le fichier qui la sert (le plus précis d'abord : le plus de
   segments fixes, puis le moins de parties variables).

     node essais/couverture-routes.mjs trace1.txt trace2.txt …   (le bilan)
     node essais/couverture-routes.mjs --json trace*.txt          (pour un outil)
   ========================================================================== */

const RACINE = new URL("../src/app/", import.meta.url).pathname;
const json = process.argv.includes("--json");
const traces = process.argv.slice(2).filter((a) => !a.startsWith("--"));

function fichiers(dossier) {
  const sortie = [];
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) sortie.push(...fichiers(chemin));
    else if (nom === "page.tsx" || nom === "route.ts") sortie.push(chemin);
  }
  return sortie;
}

// Un fichier → son motif d'adresse interne.
const cibles = fichiers(RACINE).map((f) => {
  const rel = relative(RACINE, f).replace(/%5F/g, "_");
  const segments = rel.split("/").slice(0, -1).filter((s) => !/^\(.*\)$/.test(s));
  let dynamiques = 0;
  const fixes = segments.filter((s) => !/^\[.*\]$/.test(s)).length;
  const motif = segments.map((s) => {
    if (/^\[\[\.\.\..+\]\]$/.test(s)) { dynamiques += 3; return "(?:/.*)?"; }
    if (/^\[\.\.\..+\]$/.test(s)) { dynamiques += 2; return "/.+"; }
    if (/^\[.+\]$/.test(s)) { dynamiques += 1; return "/[^/]+"; }
    return "/" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("");
  const genre = f.endsWith("page.tsx") ? "page" : "route";
  const zone = rel.startsWith("_b/") ? "vitrine" : rel.startsWith("_console/gestion/") ? "backoffice" : rel.startsWith("_console/") ? "console" : rel.startsWith("_site/") ? "site" : "autre";
  return { fichier: relative(new URL("../", import.meta.url).pathname, f), motif: new RegExp(`^${motif || ""}/?$`), fixes, dynamiques, genre, zone, touches: 0, methodes: new Set() };
// Le plus précis d'abord : le plus de segments fixes, puis le moins de parties variables.
}).sort((a, b) => b.fixes - a.fixes || a.dynamiques - b.dynamiques);

// Une requête tracée → l'adresse interne, comme src/proxy.ts la réécrit.
function interne(hote, chemin, genre) {
  // Un parcours qui sait quelle adresse interne il a servie le dit lui-même (t.couvre) : une boutique fermée,
  // que le proxy sert à l'adresse même de la boutique (/_fermee/<boutique>).
  if (genre === "interne") return chemin;
  if (hote === "console.localhost" || hote === "gestion.localhost") return `/_console${chemin === "/" ? "" : chemin}`;
  if (hote === "skanecom.localhost") return `/_site${chemin === "/" ? "" : chemin}`;
  const boutique = hote.replace(/\.localhost$/, "");
  return `/_b/${boutique}${chemin === "/" ? "" : chemin}`;
}

let inconnues = 0;
for (const trace of traces) {
  for (const ligne of readFileSync(trace, "utf8").split("\n")) {
    const [methode, genre, hote, chemin] = ligne.split(" ");
    if (!chemin) continue;
    const adresse = interne(hote, decodeURIComponent(chemin), genre);
    // Une page s'ouvre par GET (navigation) ; une route reçoit tout le reste (formulaires, fetch).
    const candidates = cibles.filter((c) => c.motif.test(adresse));
    const choisie = candidates.find((c) => (methode === "GET" && genre === "page" ? c.genre === "page" : c.genre === "route")) ?? candidates[0];
    if (!choisie) { inconnues++; continue; }
    choisie.touches++;
    choisie.methodes.add(methode);
  }
}

const zones = ["vitrine", "backoffice", "console", "autre"];
if (json) {
  console.log(JSON.stringify(cibles.map((c) => ({ fichier: c.fichier, genre: c.genre, zone: c.zone, touches: c.touches })), null, 1));
} else {
  for (const z of zones) {
    const dans = cibles.filter((c) => c.zone === z);
    if (!dans.length) continue;
    for (const g of ["page", "route"]) {
      const l = dans.filter((c) => c.genre === g);
      if (!l.length) continue;
      const vues = l.filter((c) => c.touches > 0).length;
      console.log(`${z.padEnd(10)} ${g.padEnd(5)} ${String(vues).padStart(3)} / ${String(l.length).padEnd(3)} (${Math.round((vues / l.length) * 100)} %)`);
    }
  }
  console.log(`\nJamais touchées :`);
  for (const c of cibles.filter((x) => x.touches === 0).sort((a, b) => a.fichier.localeCompare(b.fichier))) console.log(`  ${c.genre.padEnd(5)} ${c.fichier}`);
  if (inconnues) console.log(`\n${inconnues} requête(s) sans fichier (assets, redirections, 404 voulues).`);
}
