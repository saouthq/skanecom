#!/usr/bin/env node
// L'ouverture de l'accueil d'Escale Bagages : trois valises de la marque sur un fond nuit.
//
// Refaite le 02/12/2026 (la première laissait sous les roues l'ombre claire des photos d'origine, et
// partait de photos trop petites) : les photos de la marque en 2400 px, détourées par
// outils/demo-valises/detoure.sh (fond, blanc entre les tubes de la poignée, ombre sous les roues, bord
// rentré), posées à droite — le titre de l'ouverture tient la moitié gauche — avec une ombre au sol
// dessinée. Deux formats : paysage (2000 et 1000 px) et portrait (1200 et 600 px).
//
//   node outils/demo-valises/ouverture.mjs      (ImageMagick et le Chromium de Playwright requis)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const RACINE = path.join(import.meta.dirname, "../..");
const CACHE = path.join(RACINE, ".outils/demo-valises/ouverture");
const SORTIE = path.join(RACINE, "supabase/fichiers-demo/escale-bagages/accueil");
const CDN = "https://cdn.shopify.com/s/files/1/0607/5786/8791/files";
// Châtelet Air 2.0 marron, Shadow 5.0 rose cendré, Carrousel 2 bleu : les valises cabine 55 cm.
const TRIO = [
  ["chatelet", `${CDN}/delsey-chatelet_20air_202.0-00167680106-01_0f5d8e9c-a917-4c0f-ad04-e7a76fef0242.jpg?v=1790866588&width=2400`],
  ["shadow", `${CDN}/delsey-shadow_205.0-00287880129-01_6656d0a0-3910-4f35-ae5c-43ba7e5cf646.jpg?v=1785318124&width=2400`],
  ["carrousel", `${CDN}/delsey-carrousel_202-00209780102-01_e8ffdb2a-adf7-4252-ac5b-30b865c44911.jpg?v=1785318096&width=2400`],
];

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(SORTIE, { recursive: true });
const valises = [];
for (const [nom, url] of TRIO) {
  const source = path.join(CACHE, `${nom}.jpg`);
  if (!fs.existsSync(source)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${nom} : ${r.status}`);
    fs.writeFileSync(source, Buffer.from(await r.arrayBuffer()));
  }
  const detoure = path.join(CACHE, `${nom}.png`);
  execFileSync("bash", [path.join(import.meta.dirname, "detoure.sh"), source, detoure], { stdio: ["ignore", "inherit", "ignore"] });
  valises.push(`data:image/png;base64,${fs.readFileSync(detoure).toString("base64")}`);
}

const { chromium } = await import(path.join(RACINE, "application/node_modules/playwright-core/index.mjs"));
const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
const page = await navigateur.newPage();
// [nom, largeur, hauteur, hauteur d'une valise, écart, distance au bas, placement, foyer de la lumière, voile]
// Le voile : au téléphone le texte de l'ouverture passe devant les valises — elles s'effacent dans la
// nuit là où il s'écrit, et ressortent vers le sol.
const FORMATS = [
  ["ouverture-valises", 2000, 1125, 552, 30, 130, "flex-end;padding-right:64px", "76% 58%", ""],
  ["ouverture-valises-portrait", 1200, 1500, 600, 22, 110, "center", "50% 74%",
    "linear-gradient(180deg,rgba(20,28,37,0) 30%,rgba(20,28,37,.6) 52%,rgba(20,28,37,.56) 72%,rgba(20,28,37,.14) 94%,rgba(20,28,37,0) 100%)"],
];
for (const [nom, l, h, haut, ecart, bas, placement, foyer, voile] of FORMATS) {
  await page.setViewportSize({ width: l, height: h });
  await page.setContent(`<body style="margin:0;height:100vh;overflow:hidden;box-sizing:border-box;display:flex;align-items:flex-end;justify-content:${placement};padding-bottom:${bas}px;
      background:radial-gradient(120% 90% at ${foyer},#3A5068 0%,#22303F 45%,#141C25 100%)">
    <!-- Le sol : sa ligne passe derrière les valises (au cinquième de leur hauteur), elles posent dessus. -->
    <div style="position:absolute;left:0;right:0;bottom:0;height:${bas + Math.round(haut * 0.2)}px;background:linear-gradient(180deg,rgba(255,255,255,.075),rgba(255,255,255,.015) 70%,rgba(0,0,0,.12))"></div>
    ${valises.map((src, i) => `<div style="position:relative;margin-left:${i ? ecart : 0}px;line-height:0">
      <div style="position:absolute;left:-2%;right:-2%;bottom:-16px;height:40px;background:radial-gradient(closest-side,rgba(0,0,0,.62),rgba(0,0,0,0));filter:blur(5px)"></div>
      <img src="${src}" style="position:relative;height:${Math.round(i === 1 ? haut * 1.12 : haut)}px"></div>`).join("")}
    ${voile ? `<div style="position:absolute;inset:0;background:${voile}"></div>` : ""}</body>`);
  await page.waitForTimeout(400);
  const png = path.join(CACHE, `${nom}.png`);
  await page.screenshot({ path: png });
  for (const largeur of [l, l / 2]) {
    execFileSync("convert", [png, "-resize", `${largeur}x`, "-quality", "88", "-define", "webp:method=6", path.join(SORTIE, `${nom}-${largeur}.webp`)]);
  }
}
await navigateur.close();
console.log("Ouverture refaite :", fs.readdirSync(SORTIE).filter((f) => f.startsWith("ouverture-valises")).join(", "));
