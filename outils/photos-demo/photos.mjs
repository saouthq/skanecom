// Photos de démonstration SkanEcom, depuis Openverse (moteur d'images libres
// de WordPress.org) : images sous CC0 ou dans le domaine public, utilisables
// sans condition. Nous créditons quand même chaque photo.
// Tourne dans GitHub Actions (le poste de développement n'a pas accès à
// Internet) :
//   node outils/photos-demo/photos.mjs candidats → planches contact (candidats.json) dans outils/photos-demo/candidats/
//   node outils/photos-demo/photos.mjs final     → photos retenues (choix.json) en WebP dans supabase/fichiers-demo/
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, "../..");
const API = "https://api.openverse.org/v1/images";
// Un nom neutre : l'outil n'a pas à dire pour quel projet il cherche.
const UA = { "user-agent": "photo-search-script/1.0" };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Openverse limite les demandes : insister ne sert à rien, ce qui est fait est gardé, le reste au passage suivant. */
class Limite extends Error {}

async function json(url) {
  for (let essai = 0; essai < 3; essai++) {
    const r = await fetch(url, { headers: { ...UA, accept: "application/json" } });
    if (r.ok) return r.json();
    if (r.status !== 429) throw new Error(`${url} : HTTP ${r.status}`);
    // Openverse dit combien de temps attendre ; au-delà de deux minutes, on s'arrête là (reprendre plus tard).
    const attente = Number(r.headers.get("retry-after")) || 20 * (essai + 1);
    if (attente > 120) throw new Limite(`Openverse demande d'attendre ${Math.ceil(attente / 60)} min`);
    await pause(attente * 1000);
  }
  throw new Limite("Openverse refuse encore après trois attentes");
}

/** Où prendre l'image sans passer par Openverse, qui compte chaque vignette et chaque fiche dans sa limite du
 *  jour : à la source. (StockSnap : le nom de la page finit par le numéro de la photo.) */
function adresseDirecte(p) {
  if (p.url) return p.url;
  const stocksnap = p.source === "stocksnap" && /-([A-Z0-9]{8,12})$/.exec(p.page ?? "");
  return stocksnap ? `https://cdn.stocksnap.io/img-thumbs/960w/${stocksnap[1]}.jpg` : null;
}

async function telecharge(url, fichier) {
  const r = await fetch(url, { headers: UA, redirect: "follow" });
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  mkdirSync(path.dirname(fichier), { recursive: true });
  writeFileSync(fichier, Buffer.from(await r.arrayBuffer()));
}

async function candidats() {
  const groupes = JSON.parse(readFileSync(path.join(ICI, "candidats.json"), "utf8"));
  const sortie = path.join(ICI, "candidats");
  mkdirSync(sortie, { recursive: true });
  const tmp = path.join(RACINE, ".outils/photos-tmp");
  rmSync(tmp, { recursive: true, force: true });
  // Seuls les groupes sans planche se cherchent (une recherche changée : effacer sa planche). Tout refaire à
  // chaque ajout demandait des centaines d'images déjà vues à Openverse.
  const fIndex = path.join(sortie, "index.json");
  const index = existsSync(fIndex) ? JSON.parse(readFileSync(fIndex, "utf8")) : {};
  for (const [groupe, { q, rapport, sources }] of Object.entries(groupes)) {
    if (groupe === "_" || (index[groupe] && existsSync(path.join(sortie, `${groupe}.jpg`)))) continue;
    delete index[groupe];
    const params = new URLSearchParams({ q, license: "cc0,pdm", page_size: "20", mature: "false" });
    if (rapport) params.set("aspect_ratio", rapport);
    if (sources) params.set("source", sources);
    let resultats = [];
    try {
      ({ results: resultats } = await json(`${API}/?${params}`));
    } catch (e) {
      console.log(`${groupe} : ${e.message}`);
      if (e instanceof Limite) break;
      continue;
    }
    const vignettes = [];
    for (const [i, p] of resultats.entries()) {
      const f = path.join(tmp, groupe, `${String(i + 1).padStart(2, "0")}.jpg`);
      try {
        await telecharge(p.url, f).catch(() => telecharge(p.thumbnail, f));
        vignettes.push({ f, n: i + 1 });
        (index[groupe] ??= []).push({
          n: i + 1, id: p.id, titre: p.title, auteur: p.creator, source: p.source, licence: p.license,
          page: p.foreign_landing_url, url: p.url, largeur: p.width, hauteur: p.height,
        });
      } catch (e) {
        console.log(`${groupe} n°${i + 1} : ${e.message}`);
      }
    }
    if (vignettes.length === 0) continue;
    execFileSync("montage", [
      ...vignettes.flatMap((v) => ["-label", String(v.n), v.f]),
      "-tile", "5x", "-geometry", "300x300>+6+6", "-pointsize", "26", "-background", "#ffffff",
      "-quality", "72", path.join(sortie, `${groupe}.jpg`),
    ]);
    console.log(`${groupe} : ${vignettes.length} candidates`);
  }
  writeFileSync(path.join(sortie, "index.json"), JSON.stringify(index, null, 2) + "\n");
}

async function final() {
  const { photos } = JSON.parse(readFileSync(path.join(ICI, "choix.json"), "utf8"));
  if (photos.length === 0) return console.log("Aucune photo retenue pour l'instant.");
  const credits = [];
  const tmp = path.join(RACINE, ".outils/photos-tmp/originaux");
  // Les crédits déjà écrits (chemin → ligne) : une photo venue d'ailleurs que de choix.json garde le sien.
  const fCredits = path.join(RACINE, "supabase/fichiers-demo/CREDITS.md");
  const avant = existsSync(fCredits) ? readFileSync(fCredits, "utf8") : "";
  // Ce que le fichier dit après son tableau (d'autres sources, écrites à la main) est gardé tel quel.
  const suite = avant.slice(avant.lastIndexOf("\n| `") + 1).split("\n").slice(1).join("\n");
  // Les photos déjà vues sur une planche : leur auteur, leur licence et leur adresse sont dans l'index.
  const fIndex = path.join(ICI, "candidats/index.json");
  const vues = new Map(existsSync(fIndex) ? Object.values(JSON.parse(readFileSync(fIndex, "utf8"))).flat().map((p) => [p.id, p]) : []);
  const manquees = [];
  const anciens = new Map([...avant.matchAll(/^\| `([^`]+)` \|.*$/gm)].map((m) => [m[1], m[0]]));
  for (const { id, chemin, largeurs = [1600, 800, 400], rapport, gravite = "center" } of photos) {
    // Déjà en place et créditée : ni téléchargée ni réencodée (elle a pu être allégée depuis).
    const deja = anciens.get(chemin);
    if (deja && largeurs.every((w) => existsSync(path.join(RACINE, "supabase/fichiers-demo", `${chemin}-${w}.webp`)))) { credits.push(deja); anciens.delete(chemin); continue; }
    const original = path.join(tmp, `${id}`);
    const vue = vues.get(id);
    let p = vue && { creator: vue.auteur, license: vue.licence, source: vue.source, foreign_landing_url: vue.page };
    try {
      const directe = vue && adresseDirecte(vue);
      if (existsSync(original) && p) { /* la même photo, sous un autre cadrage */ }
      else if (directe) await telecharge(directe, original);
      else { p = await json(`${API}/${id}/`); await telecharge(p.url, original); }
    } catch (e) {
      // Une photo qui manque n'empêche pas les autres ; celle-ci se retente au passage suivant.
      console.log(`${chemin} : ${e.message}`);
      manquees.push(chemin);
      continue;
    }
    for (const w of largeurs) {
      const cible = path.join(RACINE, "supabase/fichiers-demo", `${chemin}-${w}.webp`);
      mkdirSync(path.dirname(cible), { recursive: true });
      // Recadrage au rapport voulu (hauteur / largeur), puis WebP.
      const recadre = rapport ? ["-resize", `${w}x${Math.round(w * rapport)}^`, "-gravity", gravite, "-extent", `${w}x${Math.round(w * rapport)}`] : ["-resize", `${w}x`];
      execFileSync("convert", [original, "-auto-orient", "-colorspace", "sRGB", "-strip", ...recadre, "-unsharp", "0x0.6", "-quality", "78", "-define", "webp:method=6", cible]);
    }
    // (StockSnap écrit les lettres accentuées à sa façon : « %u0144 ».)
    if (p.creator) p.creator = p.creator.replace(/%u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/%20/g, " ");
    const qui = p.creator ? (p.creator_url ? `[${p.creator}](${p.creator_url})` : p.creator) : "—";
    anciens.delete(chemin);
    credits.push(`| \`${chemin}\` | ${qui} | ${p.license.toUpperCase()} | [${p.source}](${p.foreign_landing_url}) |`);
    console.log(`${chemin} ← ${id}`);
  }
  writeFileSync(path.join(RACINE, "supabase/fichiers-demo/CREDITS.md"),
    "# Photos de démonstration\n\nImages trouvées avec [Openverse](https://openverse.org), sur Wikimedia Commons ou dans des banques de photos libres, sous CC0 ou dans le domaine public : utilisables sans condition, y compris commerciale. Elles habillent les boutiques de démonstration et ne sont jamais présentées comme les photos d'un vrai client.\n\n| Fichier | Auteur | Licence | Source |\n|---|---|---|---|\n" +
    [...credits, ...anciens.values()].join("\n") + "\n" + suite);
  if (manquees.length > 0) console.log(`Manquent encore : ${manquees.join(", ")}`);
}

const mode = process.argv[2];
if (mode === "candidats") await candidats();
else if (mode === "final") await final();
else { console.error("usage : photos.mjs candidats|final"); process.exit(1); }
