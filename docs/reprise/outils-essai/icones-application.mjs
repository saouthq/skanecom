// Les icônes de l'application du backoffice : le « S » de SkanEcom, blanc, sur le dégradé de la marque.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { writeFileSync } from "node:fs";
const S = `<path d="M16.5 7.2c-.8-1.3-2.4-2.1-4.4-2.1-2.7 0-4.5 1.4-4.5 3.4 0 4.6 9 2.5 9 7.1 0 2.1-1.9 3.5-4.7 3.5-2.2 0-4-.9-4.9-2.4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`;
// echelle : la part du côté qu'occupe le cadre 24×24 du logo ; rayon : l'arrondi (0 = pleine page).
const svg = (cote, echelle, rayon, fond) => {
  const t = cote * echelle, d = (cote - t) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cote}" height="${cote}" viewBox="0 0 ${cote} ${cote}">
  <rect width="${cote}" height="${cote}" rx="${cote * rayon}" fill="${fond}"/>
  <g transform="translate(${d} ${d}) scale(${t / 24})">${S}</g></svg>`;
};
const b = await chromium.launch();
const p = await b.newPage();
const sorties = {};
// Le backoffice : l'encre du logo. La console : le bleu de sa page de connexion — on ne les confond pas.
for (const [jeu, fond] of [["gestion", "#17171C"], ["console", "#0E6F8E"]]) {
  sorties[jeu] = {};
  for (const [nom, cote, echelle, rayon] of [["192", 192, 0.62, 0.22], ["512", 512, 0.62, 0.22], ["masque", 512, 0.5, 0], ["apple", 180, 0.6, 0]]) {
    await p.setViewportSize({ width: cote, height: cote });
    await p.setContent(`<body style="margin:0;background:transparent">${svg(cote, echelle, rayon, fond)}</body>`);
    const png = await p.screenshot({ type: "png", omitBackground: true, clip: { x: 0, y: 0, width: cote, height: cote } });
    writeFileSync(new URL(`./${jeu}-${nom}.png`, import.meta.url), png);
    sorties[jeu][nom] = { taille: cote, png: png.toString("base64") };
    console.log(jeu, nom, cote, png.length, "octets");
  }
}
await b.close();
writeFileSync(new URL("./icones.json", import.meta.url), JSON.stringify(sorties));
