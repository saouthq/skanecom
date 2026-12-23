#!/usr/bin/env node
/* ============================================================================
   LES ÉCRANS DU SITE DE SKANECOM — photographie le backoffice de la
   démonstration Escale Bagages et range les images à côté de la page
   (application/src/app/%5Fsite/ecrans/). À rejouer quand ces écrans changent :

     outils/base-locale.sh, outils/api-locale.sh, l'application sur :4200, puis
     node outils/captures-site.mjs [écran…]

   Le compte de démonstration d'outils/api-locale.sh. Retirés de l'image : le
   bandeau « Boutique de démonstration » (la page le dit elle-même) et le
   milieu des numéros de téléphone, tirés au hasard : l'un d'eux pourrait être
   celui de quelqu'un ; le transporteur, une vraie société, devient « Votre
   livreur ». Demande Playwright et ImageMagick (convert).
   ========================================================================== */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const SORTIE = join(dirname(fileURLToPath(import.meta.url)), "../application/src/app/%5Fsite/ecrans");
const GESTION = process.env.GESTION ?? "http://gestion.localhost:4200";
const BOUTIQUE = `${GESTION}/gestion/escale-bagages`;
const ORDI = { viewport: { width: 1360, height: 850 }, deviceScaleFactor: 2 };
const TEL = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

/** nom → l'écran, l'appareil, la largeur de l'image, et un geste avant la photo. */
const ECRANS = {
  "aujourdhui": ["/aujourdhui", ORDI, 2000],
  "aujourdhui-telephone": ["/aujourdhui", TEL, 780],
  "commandes-telephone": ["", TEL, 780],
  "colis-telephone": ["", TEL, 780, async (p) => {
    await p.goto(new URL(await p.getByRole("link", { name: /^Expédiées/ }).first().getAttribute("href"), GESTION).href);
    await p.goto(new URL(await p.locator("main a[href*='/commandes/ESC']").first().getAttribute("href"), GESTION).href);
  }],
  "saisie-telephone": ["/commandes/nouvelle", TEL, 780],
  "clients-telephone": ["/clients", TEL, 780],
  "encaissements-telephone": ["/encaissements", TEL, 780],
  "stock-telephone": ["/stock", TEL, 780],
  "vitrine": ["/apparence", ORDI, 2000, (p) => p.waitForTimeout(2500)],
  "tableau": ["/tableau", ORDI, 2000],
};

/** Dans la page : le bandeau de démonstration et les numéros. */
function nettoie() {
  for (const e of document.querySelectorAll("body *")) {
    const h = e.getBoundingClientRect().height;
    if (h > 40 && h < 90 && e.children.length < 9 && /^(Boutique de démonstration|Démonstration)\./.test(e.textContent.trim())) { e.style.display = "none"; break; }
  }
  const texte = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texte.nextNode()) {
    const n = texte.currentNode;
    n.textContent = n.textContent.replace(/(\+216 \d\d) \d{3} (\d{3})/g, "$1 ••• $2").replace(/\S+@skanecom\S*/g, "Votre compte")
      .replace(/First Delivery/g, "Votre livreur").replace(/Skander Ouni/g, "Sami Ouni").replace(/^Alertes bloquées par le navigateur$/, "");
  }
}

const voulus = process.argv.slice(2);
const tmp = mkdtempSync(join(tmpdir(), "captures-site-"));
mkdirSync(SORTIE, { recursive: true });
const navigateur = await chromium.launch({ args: ["--lang=fr-FR"] });
try {
  const entree = await navigateur.newContext({ locale: "fr-FR" });
  const p = await entree.newPage();
  await p.goto(BOUTIQUE);
  await p.locator("input[type=email]").fill("demo@skanecom.test");
  await p.locator("input[type=password]").fill("equipe-locale-skanecom");
  await p.keyboard.press("Enter");
  await p.waitForURL(/\/gestion(\/|$)/);
  const etat = await entree.storageState();
  await entree.close();
  await Promise.all(Object.entries(ECRANS).filter(([nom]) => !voulus.length || voulus.includes(nom)).map(async ([nom, [chemin, appareil, largeur, geste]]) => {
    const c = await navigateur.newContext({ ...appareil, storageState: etat, locale: "fr-FR", permissions: ["notifications"] });
    const page = await c.newPage();
    await page.goto(BOUTIQUE + chemin, { waitUntil: "load" });
    await geste?.(page);
    await page.waitForTimeout(1500);
    await page.evaluate(nettoie);
    const png = join(tmp, `${nom}.png`);
    await page.screenshot({ path: png });
    const webp = join(SORTIE, `${nom}.webp`);
    execFileSync("convert", [png, "-resize", `${largeur}x`, "-quality", "80", "-define", "webp:method=6", webp]);
    console.log(`${nom} : ${Math.round(statSync(webp).size / 1024)} Ko`);
    await c.close();
  }));
} finally {
  await navigateur.close();
  rmSync(tmp, { recursive: true, force: true });
}
