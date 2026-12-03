#!/usr/bin/env node
// L'ouverture de l'accueil de Phone House Tunis : de VRAIES photos des marques (celles du catalogue,
// outils/demo-phone-house/generer.mjs les a déjà téléchargées), détourées et posées sur un fond nuit
// que l'accent bleu de l'enseigne éclaire — trois smartphones, de dos et de face : un iPhone 17 lavande,
// un Galaxy A57 bleu nuit, un Redmi Note 17 Pro noir. Le titre de l'ouverture tient la moitié gauche :
// les appareils sont à droite. Deux formats : paysage (2000 et 1000 px) et portrait (1200 et 600 px).
// Les fichiers portent un nouveau nom (« ouverture-photos ») : l'ancienne ouverture, dessinée, peut
// rester dans le cache d'un navigateur.
//
//   node outils/demo-phone-house/generer.mjs && node outils/demo-phone-house/ouverture.mjs
//   (ImageMagick et le Chromium de Playwright requis)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const RACINE = path.join(import.meta.dirname, "../..");
const CACHE = path.join(RACINE, ".outils/demo-phone-house");
const SORTIE = path.join(RACINE, "supabase/fichiers-demo/phone-house-tunis/accueil");
// L'éventail : [référence du catalogue, hauteur relative, décalage horizontal (part de la hauteur), rotation, plan].
// Le Galaxy, droit, au premier plan ; l'iPhone et le Redmi penchés derrière lui, de part et d'autre.
const SUJETS = [["mg6m4f-a", 0.9, -0.42, -8, 1], ["sm-a576bdbbeub", 1, 0, 0, 2], ["mzb0ovieu", 0.9, 0.42, 8, 1]];

fs.mkdirSync(SORTIE, { recursive: true });
const tmp = fs.mkdtempSync("/tmp/phone-ouverture-");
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
// [nom, largeur, hauteur, hauteur de l'appareil du milieu, distance au bas, centre de l'éventail, foyer de la lumière, voile]
// Le voile : au téléphone le texte passe devant les appareils — ils s'effacent dans la nuit là où le texte s'écrit.
const FORMATS = [
  ["ouverture-photos", 2000, 1125, 590, 215, 1490, "74% 50%", ""],
  ["ouverture-photos-portrait", 1200, 1500, 560, 120, 600, "50% 72%",
    "linear-gradient(180deg,rgba(7,11,18,0) 30%,rgba(7,11,18,.6) 50%,rgba(7,11,18,.3) 74%,rgba(7,11,18,0) 100%)"],
];
for (const [nom, l, h, haut, bas, centre, foyer, voile] of FORMATS) {
  await page.setViewportSize({ width: l, height: h });
  await page.setContent(`<body style="margin:0;height:100vh;overflow:hidden;position:relative;
      background:radial-gradient(95% 85% at ${foyer},#14506F 0%,#0C2536 38%,#070B12 100%)">
    <!-- Le sol : sa ligne passe derrière les appareils, ils posent dessus. -->
    <div style="position:absolute;left:0;right:0;bottom:0;height:${bas + Math.round(haut * 0.08)}px;background:linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.012) 70%,rgba(0,0,0,.14))"></div>
    <div style="position:absolute;left:${centre - Math.round(haut * 0.75)}px;width:${Math.round(haut * 1.5)}px;bottom:${bas - 26}px;height:60px;background:radial-gradient(closest-side,rgba(0,0,0,.7),rgba(0,0,0,0));filter:blur(8px)"></div>
    ${images.map((src, i) => { const [, k, dx, angle, plan] = SUJETS[i]; return `<img src="${src}" style="position:absolute;bottom:${bas + (plan === 1 ? Math.round(haut * 0.03) : 0)}px;left:${centre + Math.round(dx * haut)}px;height:${Math.round(haut * k)}px;z-index:${plan};
      transform:translateX(-50%) rotate(${angle}deg);transform-origin:50% 100%;filter:drop-shadow(0 18px 30px rgba(0,0,0,.45))">`; }).join("")}
    ${voile ? `<div style="position:absolute;inset:0;z-index:3;background:${voile}"></div>` : ""}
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
