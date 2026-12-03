#!/usr/bin/env node
// L'ouverture de l'accueil de Comptoir Triphasé : de VRAIES photos des marques (celles du catalogue,
// outils/demo-triphase/generer.mjs les a déjà téléchargées en 1 200 px), détourées et posées sur un fond
// nuit — un interrupteur différentiel et trois disjoncteurs alignés comme sur leur rail, une bobine de
// fil, un multimètre (des sujets sans blanc enfermé : le détourage part des coins). Le titre de l'ouverture tient la moitié gauche : le matériel est à droite.
// Deux formats : paysage (2000 et 1000 px) et portrait (1200 et 600 px).
//
//   node outils/demo-triphase/generer.mjs && node outils/demo-triphase/ouverture.mjs
//   (ImageMagick et le Chromium de Playwright requis)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const RACINE = path.join(import.meta.dirname, "../..");
const CACHE = path.join(RACINE, ".outils/demo-triphase");
const SORTIE = path.join(RACINE, "supabase/fichiers-demo/comptoir-triphase/accueil");
// [référence du catalogue, hauteur relative, décalage vers la gauche (les modules se touchent, comme sur un rail)]
const SUJETS = [["leg411505", 0.86, 0], ["leg406773", 0.86, -0.012], ["leg406774", 0.86, -0.012], ["leg406777", 0.86, -0.012], ["nex01273362", 0.66, 0.028], ["sefsefram7212", 1, 0.024]];

fs.mkdirSync(SORTIE, { recursive: true });
const tmp = fs.mkdtempSync("/tmp/triphase-ouverture-");
const images = [];
for (const [ref] of SUJETS) {
  const source = path.join(CACHE, `${ref}.src`);
  if (!fs.existsSync(source)) throw new Error(`${ref} : photo absente du cache — lancer generer.mjs d'abord`);
  const png = path.join(tmp, `${ref}.png`);
  const [l, h] = execFileSync("identify", ["-format", "%w %h", `${source}[0]`]).toString().split(" ").map(Number);
  // Le blanc du fond part depuis les quatre coins ; le bord est rentré d'un pixel et adouci (pas de liseré
  // clair sur le fond sombre) ; puis rogné au sujet.
  execFileSync("convert", [`${source}[0]`, "-background", "white", "-flatten", "-alpha", "set", "-fuzz", "2.2%", "-fill", "none",
    "-draw", "matte 0,0 floodfill", "-draw", `matte ${l - 1},0 floodfill`, "-draw", `matte 0,${h - 1} floodfill`, "-draw", `matte ${l - 1},${h - 1} floodfill`,
    "-channel", "A", "-morphology", "Erode", "Disk:1.5", "-blur", "0x0.8", "-level", "45%,100%", "+channel", "-trim", "+repage", png]);
  images.push(`data:image/png;base64,${fs.readFileSync(png).toString("base64")}`);
}

const { chromium } = await import(path.join(RACINE, "application/node_modules/playwright-core/index.mjs"));
const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
const page = await navigateur.newPage();
// [nom, largeur, hauteur, hauteur du plus grand sujet, distance au bas, placement, foyer de la lumière, voile]
// Le voile : au téléphone le texte passe devant le matériel — il s'efface dans la nuit là où le texte s'écrit.
const FORMATS = [
  ["ouverture", 2000, 1125, 372, 215, "flex-end;padding-right:70px", "74% 56%", ""],
  ["ouverture-portrait", 1200, 1500, 300, 130, "center", "50% 78%",
    "linear-gradient(180deg,rgba(11,13,16,0) 40%,rgba(11,13,16,.5) 56%,rgba(11,13,16,.3) 78%,rgba(11,13,16,0) 100%)"],
];
for (const [nom, l, h, haut, bas, placement, foyer, voile] of FORMATS) {
  await page.setViewportSize({ width: l, height: h });
  await page.setContent(`<body style="margin:0;height:100vh;overflow:hidden;box-sizing:border-box;display:flex;align-items:flex-end;justify-content:${placement};padding-bottom:${bas}px;
      background:radial-gradient(110% 90% at ${foyer},#4A2A14 0%,#23160E 42%,#0B0D10 100%)">
    <!-- Le sol : sa ligne passe derrière le matériel, il pose dessus. -->
    <div style="position:absolute;left:0;right:0;bottom:0;height:${bas + Math.round(haut * 0.16)}px;background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.015) 70%,rgba(0,0,0,.14))"></div>
    ${images.map((src, i) => `<div style="position:relative;margin-left:${Math.round(SUJETS[i][2] * l)}px;line-height:0">
      <div style="position:absolute;left:-4%;right:-4%;bottom:-14px;height:34px;background:radial-gradient(closest-side,rgba(0,0,0,.66),rgba(0,0,0,0));filter:blur(5px)"></div>
      <img src="${src}" style="position:relative;height:${Math.round(haut * SUJETS[i][1])}px"></div>`).join("")}
    ${voile ? `<div style="position:absolute;inset:0;background:${voile}"></div>` : ""}
  </body>`);
  await page.waitForTimeout(300);
  const png = path.join(tmp, `${nom}.png`);
  await page.screenshot({ path: png });
  for (const largeur of [l, l / 2]) {
    execFileSync("convert", [png, "-resize", `${largeur}x`, "-quality", "84", "-define", "webp:method=6", path.join(SORTIE, `${nom}-${largeur}.webp`)]);
  }
  if (process.env.PLANCHE) fs.copyFileSync(png, path.join(process.env.PLANCHE, `${nom}.png`));
}
await navigateur.close();
fs.rmSync(tmp, { recursive: true });
console.log(`Ouvertures écrites dans ${SORTIE}`);
