#!/usr/bin/env node
// Les fonds des photos de la démo Maymar chaussures, ramenés au blanc.
//
// Chaque marque photographie sur son fond : blanc pur, blanc cassé, gris de
// studio un peu dégradé. Côte à côte dans un rayon, la grille fait patchwork.
// Ici : une photo dont les bords sont clairs et unis (un fond de studio) voit
// son point blanc ramené à la teinte de ce fond — le fond devient blanc, le
// soulier ne bouge presque pas. Les photos portées (bords variés ou sombres)
// restent telles quelles ; un gris dégradé est rempli de blanc depuis le
// pourtour. Rejouable : un fond déjà blanc est laissé.
//
//   node outils/demo-chaussures/fonds.mjs          (ImageMagick requis)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DOSSIER = path.join(import.meta.dirname, "../../supabase/fichiers-demo/maymar/chaussures");
// Des photos portées sur fond clair : le remplissage mordrait sur un vêtement
// clair. Elles restent telles quelles.
const PORTEES = ["ballerines-molly-schutz-imprime-animal-2", "escarpins-duchess-steve-madden-noir-2",
  "sandales-a-talon-elodie-schutz-rouge-2", "sandales-a-talon-maxine-schutz-noir-2", "escarpins-claudia-schutz-noir-2"];
let faites = 0, laissees = 0, blanches = 0, degrades = 0;
for (const f of fs.readdirSync(DOSSIER).filter((x) => /-(1200|600)\.webp$/.test(x) && !x.startsWith("accueil-")).sort()) {
  const chemin = path.join(DOSSIER, f);
  if (PORTEES.includes(f.replace(/-(1200|600)\.webp$/, ""))) { laissees++; continue; }
  // Douze points du pourtour (coins et milieux des bords, à 2 % du bord).
  const points = [];
  for (const x of [2, 50, 98]) for (const y of [2, 98]) points.push([x, y]);
  for (const y of [25, 50, 75]) for (const x of [2, 98]) points.push([x, y]);
  const lus = execFileSync("convert", [chemin, "-format",
    points.map(([x, y]) => `%[fx:int(255*p{w*${x / 100},h*${y / 100}}.intensity)]`).join(" "), "info:"]).toString().trim().split(" ").map(Number);
  const min = Math.min(...lus), max = Math.max(...lus);
  if (min >= 251) { blanches++; continue; }                     // déjà blanc
  if (min < 195 || max - min > 50) { laissees++; continue; }    // une photo portée : elle reste telle quelle
  if (max - min > 26) {
    // Un gris de studio dégradé (plus sombre en haut, bandes sur les côtés) :
    // le point blanc ne suffit pas. Le fond est rempli de blanc depuis le
    // pourtour, de proche en proche ; le soulier, plus sombre, l'arrête.
    const [l, h] = execFileSync("convert", [chemin, "-format", "%w %h", "info:"]).toString().trim().split(" ").map(Number);
    const semis = [];
    for (const x of [0, 0.05, 0.5, 0.95, 1]) for (const y of [0, 0.07, 0.25, 0.5, 0.75, 0.93, 1]) {
      if (x > 0.05 && x < 0.95 && y > 0.07 && y < 0.93) continue;
      semis.push("-draw", `color ${Math.min(l - 1, Math.round(x * l))},${Math.min(h - 1, Math.round(y * h))} floodfill`);
    }
    execFileSync("convert", [chemin, "-fuzz", "7%", "-fill", "white", ...semis, "-quality", "82", "-define", "webp:method=6", chemin]);
    degrades++;
    continue;
  }
  const blanc = (((min - 2) / 255) * 100).toFixed(1);
  execFileSync("convert", [chemin, "-level", `0%,${blanc}%`, "-quality", "82", "-define", "webp:method=6", chemin]);
  faites++;
}
console.log(`${faites} photos ramenées au blanc, ${degrades} gris dégradés détourés, ${blanches} déjà blanches, ${laissees} laissées (photos portées).`);
