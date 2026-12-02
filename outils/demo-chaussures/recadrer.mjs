#!/usr/bin/env node
// Les photos portées de la démo Maymar chaussures, recadrées plein cadre.
//
// Le générateur met chaque photo au format des cartes (4:5) sans la rogner : ce qui manque est rempli
// de la couleur de son fond. Juste pour une photo de studio (fond uni) ; sur une photo portée, cela
// laisse deux bandes de chaque côté. Ici : une photo dont le pourtour n'est pas un fond clair uni, et
// dont l'original n'est pas au 4:5, est refaite depuis l'original en la rognant au centre.
// Rejouable. Requiert le cache du générateur (.outils/demo-chaussures) et ImageMagick.
//
//   node outils/demo-chaussures/recadrer.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const RACINE = path.join(import.meta.dirname, "../..");
const CACHE = path.join(RACINE, ".outils/demo-chaussures");
const PHOTOS = path.join(RACINE, "supabase/fichiers-demo/maymar/chaussures");
let refaites = 0;
for (const src of fs.readdirSync(CACHE).filter((f) => f.endsWith(".src") && !f.startsWith("accueil-")).sort()) {
  const nom = src.replace(/\.src$/, "");
  const sortie = path.join(PHOTOS, `${nom}-1200.webp`);
  if (!fs.existsSync(sortie)) continue;
  const brut = path.join(CACHE, src);
  const [l, h] = execFileSync("identify", ["-format", "%w %h", `${brut}[0]`]).toString().trim().split(" ").map(Number);
  if (Math.abs(l / h - 0.8) < 0.02) continue;                       // déjà au format : rien n'a été ajouté
  // Le pourtour de l'ORIGINAL : un fond clair et uni est une photo de studio (elle garde son fond).
  const points = [];
  for (const x of [2, 50, 98]) for (const y of [2, 98]) points.push([x, y]);
  for (const y of [25, 50, 75]) for (const x of [2, 98]) points.push([x, y]);
  const lus = execFileSync("convert", [`${brut}[0]`, "-background", "white", "-flatten", "-format",
    points.map(([x, y]) => `%[fx:int(255*p{w*${x / 100},h*${y / 100}}.intensity)]`).join(" "), "info:"]).toString().trim().split(" ").map(Number);
  const min = Math.min(...lus), max = Math.max(...lus);
  if (min >= 195 && max - min <= 50) continue;
  for (const largeur of [1200, 600]) {
    execFileSync("convert", [`${brut}[0]`, "-background", "white", "-flatten", "-resize", `${largeur}x${largeur * 1.25}^`, "-gravity", "center",
      "-extent", `${largeur}x${largeur * 1.25}`, "-quality", "82", "-define", "webp:method=6", path.join(PHOTOS, `${nom}-${largeur}.webp`)]);
  }
  refaites++;
}
console.log(`${refaites} photos portées recadrées plein cadre.`);
