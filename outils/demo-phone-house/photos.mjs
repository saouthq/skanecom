// Les visuels de la démonstration « Phone House Tunis » : des appareils DESSINÉS (aucune photo de
// marque, aucun logo), un par référence, plus l'ouverture de l'accueil. Rejouable :
//   node outils/demo-phone-house/photos.mjs
// écrit supabase/fichiers-demo/phone-house-tunis/{produits,accueil}/<nom>-<largeur>.webp et sa
// moitié (la règle des photos : application/src/lib/photos.ts). Demande Chromium (Playwright de
// l'application) et ImageMagick (convert).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = await import(path.join(RACINE, "application/node_modules/playwright-core/index.mjs"));
const SORTIE = path.join(RACINE, "supabase/fichiers-demo/phone-house-tunis");

const fond = (clair = true) => clair
  ? `<defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F6F7F9"/><stop offset="1" stop-color="#E3E6EB"/></linearGradient>
     <radialGradient id="o" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".28"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
     <rect width="1200" height="1200" fill="url(#f)"/>`
  : "";
const ombre = (cx, cy, rx, ry = 34) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#o)"/>`;

// Un téléphone de face : la coque, l'écran et son fond, la caméra (« ilot » ou poinçon).
function face(x, y, l, h, coque, [a, b], ilot = false, id = "e") {
  const r = l * 0.13;
  return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
    <clipPath id="c${id}"><rect x="${x + 17}" y="${y + 17}" width="${l - 34}" height="${h - 34}" rx="${r - 15}"/></clipPath></defs>
    <rect x="${x - 5}" y="${y + h * 0.22}" width="6" height="${h * 0.1}" rx="3" fill="${coque}"/>
    <rect x="${x + l - 1}" y="${y + h * 0.26}" width="6" height="${h * 0.14}" rx="3" fill="${coque}"/>
    <rect x="${x}" y="${y}" width="${l}" height="${h}" rx="${r}" fill="${coque}"/>
    <rect x="${x + 2}" y="${y + 2}" width="${l - 4}" height="${h - 4}" rx="${r - 2}" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="2"/>
    <rect x="${x + 13}" y="${y + 13}" width="${l - 26}" height="${h - 26}" rx="${r - 11}" fill="#050507"/>
    <rect x="${x + 17}" y="${y + 17}" width="${l - 34}" height="${h - 34}" rx="${r - 15}" fill="url(#${id})"/>
    <g clip-path="url(#c${id})"><circle cx="${x + l * 0.28}" cy="${y + h * 0.68}" r="${l * 0.5}" fill="#fff" fill-opacity=".1"/>
    <circle cx="${x + l * 0.85}" cy="${y + h * 0.28}" r="${l * 0.34}" fill="#fff" fill-opacity=".08"/></g>
    ${ilot ? `<rect x="${x + l / 2 - l * 0.14}" y="${y + 34}" width="${l * 0.28}" height="${l * 0.075}" rx="${l * 0.04}" fill="#050507"/>`
           : `<circle cx="${x + l / 2}" cy="${y + 46}" r="${l * 0.026}" fill="#050507"/>`}
    <rect x="${x + l / 2 - l * 0.16}" y="${y + h - 34}" width="${l * 0.32}" height="6" rx="3" fill="#fff" fill-opacity=".75"/>`;
}
// Le même, de dos : la coque mate et ses objectifs.
function dos(x, y, l, h, coque, objectifs = 3) {
  const r = l * 0.13, c = l * 0.085;
  const yeux = Array.from({ length: objectifs }, (_, i) =>
    `<circle cx="${x + l * 0.2}" cy="${y + h * 0.1 + i * c * 2.9}" r="${c}" fill="#0b0b0d"/><circle cx="${x + l * 0.2}" cy="${y + h * 0.1 + i * c * 2.9}" r="${c * 0.55}" fill="#1e2630"/>
     <circle cx="${x + l * 0.2 - c * 0.2}" cy="${y + h * 0.1 + i * c * 2.9 - c * 0.2}" r="${c * 0.16}" fill="#fff" fill-opacity=".5"/>`).join("");
  return `<rect x="${x - 5}" y="${y + h * 0.26}" width="6" height="${h * 0.14}" rx="3" fill="${coque}"/>
    <rect x="${x}" y="${y}" width="${l}" height="${h}" rx="${r}" fill="${coque}"/>
    <rect x="${x}" y="${y}" width="${l}" height="${h}" rx="${r}" fill="url(#lustre)"/>
    <rect x="${x + 2}" y="${y + 2}" width="${l - 4}" height="${h - 4}" rx="${r - 2}" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="2"/>${yeux}
    <circle cx="${x + l * 0.42}" cy="${y + h * 0.1}" r="${c * 0.3}" fill="#f4f1e6"/>`;
}
const LUSTRE = `<defs><linearGradient id="lustre" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient></defs>`;
const svg = (corps, l = 1200, h = 1200) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${l} ${h}" width="${l}" height="${h}">${corps}</svg>`;

const telephone = (coque, ecran, { ilot = false, vue = "face", objectifs = 3 } = {}) => svg(`${fond()}${LUSTRE}${ombre(600, 1075, 290)}
  ${vue === "face" ? face(385, 150, 430, 900, coque, ecran, ilot) : vue === "dos" ? dos(385, 150, 430, 900, coque, objectifs)
    : `${dos(250, 190, 390, 820, coque, objectifs)}${face(560, 150, 430, 900, coque, ecran, ilot)}`}`);

const VISUELS = {
  "galaxy-a55-noir": telephone("#1B1C22", ["#27324F", "#0D0F1A"], { vue: "duo" }),
  "galaxy-a55-noir-face": telephone("#1B1C22", ["#27324F", "#0D0F1A"]),
  "galaxy-a55-bleu": telephone("#3F63AE", ["#7FA8F2", "#27408B"], { vue: "duo" }),
  "redmi-note-13-pro-noir": telephone("#22252B", ["#4B3B7A", "#15121F"], { vue: "duo", objectifs: 2 }),
  "redmi-note-13-pro-vert": telephone("#3F7D5C", ["#8ED6A9", "#1F5B43"], { vue: "duo", objectifs: 2 }),
  "iphone-15-noir": telephone("#2B2B2F", ["#5A6072", "#17181D"], { vue: "duo", ilot: true, objectifs: 2 }),
  "iphone-15-rose": telephone("#EBBFCA", ["#FBD9E1", "#D98CA1"], { vue: "duo", ilot: true, objectifs: 2 }),
  // Les écouteurs : le boîtier ouvert et ses deux écouteurs.
  "ecouteurs-buds-fe-blanc": svg(`${fond()}${LUSTRE}${ombre(600, 905, 300)}
    <rect x="360" y="560" width="480" height="330" rx="120" fill="#F4F4F6"/><rect x="360" y="560" width="480" height="330" rx="120" fill="url(#lustre)"/>
    <rect x="360" y="560" width="480" height="330" rx="120" fill="none" stroke="#D6D8DE" stroke-width="3"/>
    <path d="M380 600 Q600 520 820 600" fill="none" stroke="#C9CCD3" stroke-width="4"/><circle cx="600" cy="800" r="9" fill="#7EE2A8"/>
    <g><ellipse cx="490" cy="400" rx="92" ry="112" fill="#FBFBFC"/><ellipse cx="490" cy="400" rx="92" ry="112" fill="url(#lustre)"/><ellipse cx="490" cy="400" rx="92" ry="112" fill="none" stroke="#D6D8DE" stroke-width="3"/><ellipse cx="490" cy="455" rx="40" ry="26" fill="#C9CCD3"/></g>
    <g><ellipse cx="710" cy="400" rx="92" ry="112" fill="#FBFBFC"/><ellipse cx="710" cy="400" rx="92" ry="112" fill="url(#lustre)"/><ellipse cx="710" cy="400" rx="92" ry="112" fill="none" stroke="#D6D8DE" stroke-width="3"/><ellipse cx="710" cy="455" rx="40" ry="26" fill="#C9CCD3"/></g>`),
  "chargeur-rapide-25w": svg(`${fond()}${LUSTRE}${ombre(600, 900, 250)}
    <rect x="520" y="250" width="34" height="150" rx="8" fill="#B9BDC6"/><rect x="646" y="250" width="34" height="150" rx="8" fill="#B9BDC6"/>
    <rect x="400" y="380" width="400" height="500" rx="62" fill="#FAFAFB"/><rect x="400" y="380" width="400" height="500" rx="62" fill="url(#lustre)"/>
    <rect x="400" y="380" width="400" height="500" rx="62" fill="none" stroke="#D6D8DE" stroke-width="3"/>
    <text x="600" y="660" text-anchor="middle" font-family="Arial, sans-serif" font-size="64" font-weight="700" fill="#AEB3BD">25 W</text>`),
  "coque-silicone-a55-noir": svg(`${fond()}${LUSTRE}${ombre(600, 1075, 290)}
    <rect x="385" y="150" width="430" height="900" rx="62" fill="#18181B"/><rect x="385" y="150" width="430" height="900" rx="62" fill="url(#lustre)"/>
    <rect x="397" y="162" width="406" height="876" rx="52" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="3"/>
    <rect x="425" y="200" width="118" height="330" rx="56" fill="#E6E8EC"/><rect x="425" y="200" width="118" height="330" rx="56" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="3"/>`),
  "cable-usb-c-1m": svg(`${fond()}${LUSTRE}${ombre(600, 930, 330)}
    <g fill="none" stroke="#3A3D45" stroke-width="30" stroke-linecap="round"><circle cx="600" cy="600" r="250"/><circle cx="600" cy="600" r="205"/><circle cx="600" cy="600" r="160"/></g>
    <g fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="5"><circle cx="600" cy="600" r="250"/><circle cx="600" cy="600" r="205"/><circle cx="600" cy="600" r="160"/></g>
    <rect x="770" y="300" width="70" height="150" rx="18" fill="#2B2D33" transform="rotate(35 805 375)"/><rect x="786" y="262" width="38" height="44" rx="8" fill="#B9BDC6" transform="rotate(35 805 375)"/>
    <rect x="360" y="750" width="70" height="150" rx="18" fill="#2B2D33" transform="rotate(215 395 825)"/><rect x="376" y="712" width="38" height="44" rx="8" fill="#B9BDC6" transform="rotate(215 395 825)"/>`),
  "verre-trempe-iphone-15": svg(`${fond()}${LUSTRE}${ombre(600, 1075, 290)}
    <rect x="395" y="160" width="410" height="880" rx="56" fill="#CFE8F3" fill-opacity=".55"/><rect x="395" y="160" width="410" height="880" rx="56" fill="url(#lustre)"/>
    <rect x="395" y="160" width="410" height="880" rx="56" fill="none" stroke="#8FB9CC" stroke-width="4"/>
    <rect x="543" y="194" width="114" height="32" rx="16" fill="#8FB9CC" fill-opacity=".7"/>
    <path d="M440 900 L760 300" stroke="#fff" stroke-opacity=".7" stroke-width="26" stroke-linecap="round"/><path d="M440 760 L640 380" stroke="#fff" stroke-opacity=".45" stroke-width="12" stroke-linecap="round"/>`),
};
// L'enceinte : un cylindre couché, sa grille, ses deux flancs.
const enceinte = (c, flanc) => svg(`${fond()}${LUSTRE}${ombre(600, 810, 400)}
  <defs><pattern id="g" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="7" cy="7" r="2.6" fill="#000" fill-opacity=".28"/></pattern></defs>
  <rect x="210" y="430" width="780" height="340" rx="170" fill="${c}"/><rect x="210" y="430" width="780" height="340" rx="170" fill="url(#g)"/>
  <rect x="210" y="430" width="780" height="340" rx="170" fill="url(#lustre)"/>
  <ellipse cx="282" cy="600" rx="62" ry="150" fill="${flanc}"/><ellipse cx="282" cy="600" rx="34" ry="92" fill="#000" fill-opacity=".25"/>
  <ellipse cx="918" cy="600" rx="62" ry="150" fill="${flanc}"/><ellipse cx="918" cy="600" rx="34" ry="92" fill="#000" fill-opacity=".25"/>
  <g fill="#fff" fill-opacity=".8"><circle cx="520" cy="470" r="9"/><rect x="570" y="463" width="34" height="14" rx="7"/><circle cx="660" cy="470" r="9"/></g>`);
VISUELS["enceinte-flip-6-noir"] = enceinte("#1E1F22", "#2C2D31");
VISUELS["enceinte-flip-6-rouge"] = enceinte("#C62828", "#8E1B1B");

// L'ouverture de l'accueil : trois téléphones sur fond nuit, la lueur de l'accent.
const scene = (l, h, appareils) => svg(`<defs><radialGradient id="lu" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="#38BDF8" stop-opacity=".5"/><stop offset=".55" stop-color="#1D4ED8" stop-opacity=".16"/><stop offset="1" stop-color="#0A0C12" stop-opacity="0"/></radialGradient>
  <radialGradient id="o" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
  <rect width="${l}" height="${h}" fill="#0A0C12"/><rect width="${l}" height="${h}" fill="url(#lu)"/>${LUSTRE}${appareils}`, l, h);
const OUVERTURES = {
  "ouverture": [2000, 1125, scene(2000, 1125, `<g transform="translate(880 0)">${ombre(520, 1040, 520, 46)}
    <g transform="rotate(-9 250 600)">${face(60, 250, 350, 740, "#3F63AE", ["#7FA8F2", "#27408B"], false, "e1")}</g>
    <g transform="rotate(9 790 600)">${face(620, 250, 350, 740, "#EBBFCA", ["#FBD9E1", "#D98CA1"], true, "e3")}</g>
    ${face(320, 150, 400, 850, "#1B1C22", ["#38BDF8", "#1E3A8A"], false, "e2")}</g>`)],
  "ouverture-portrait": [1200, 1500, scene(1200, 1500, `<g transform="translate(90 330)">${ombre(520, 1040, 520, 46)}
    <g transform="rotate(-9 250 600)">${face(60, 250, 350, 740, "#3F63AE", ["#7FA8F2", "#27408B"], false, "e1")}</g>
    <g transform="rotate(9 790 600)">${face(620, 250, 350, 740, "#EBBFCA", ["#FBD9E1", "#D98CA1"], true, "e3")}</g>
    ${face(320, 150, 400, 850, "#1B1C22", ["#38BDF8", "#1E3A8A"], false, "e2")}</g>`)],
};

const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
const page = await navigateur.newPage();
const tmp = fs.mkdtempSync("/tmp/phone-house-");
async function ecrire(dossier, nom, source, l, h) {
  fs.mkdirSync(path.join(SORTIE, dossier), { recursive: true });
  await page.setViewportSize({ width: l, height: h });
  await page.setContent(`<body style="margin:0">${source}</body>`);
  const png = path.join(tmp, `${nom}.png`);
  await page.screenshot({ path: png });
  for (const largeur of [l, l / 2]) {
    execFileSync("convert", [png, "-resize", `${largeur}x`, "-quality", "82", "-define", "webp:method=6", path.join(SORTIE, dossier, `${nom}-${largeur}.webp`)]);
  }
}
for (const [nom, source] of Object.entries(VISUELS)) await ecrire("produits", nom, source, 1200, 1200);
for (const [nom, [l, h, source]] of Object.entries(OUVERTURES)) await ecrire("accueil", nom, source, l, h);
await navigateur.close();
fs.rmSync(tmp, { recursive: true });
console.log(`${Object.keys(VISUELS).length} visuels de produits, ${Object.keys(OUVERTURES).length} ouvertures → ${SORTIE}`);
