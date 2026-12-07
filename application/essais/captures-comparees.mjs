/* ============================================================================
   CAPTURES COMPARÉES — chaque page des neuf vitrines, au téléphone et au
   bureau, photographiée avant un changement de styles puis après, et comparée
   pixel à pixel. Une règle de CSS perdue (un ordre de chargement changé, une
   feuille découpée) ne se voit dans aucun parcours : elle se voit ici.

     node essais/captures-comparees.mjs prendre <dossier>        les captures
     node essais/captures-comparees.mjs comparer <avant> <après>  le rapport

   Prendre : la vitrine lancée (outils/essayer.sh, ou l'application sur 4200),
   une base neuve de préférence (le panier, la recherche, les avis dépendent des
   données). Les animations et transitions sont coupées, les polices attendues,
   les images paresseuses chargées (la page défile jusqu'en bas puis remonte).
   Pour mesurer le bruit, prendre deux fois sans rien changer et comparer.

   Comparer : chaque paire d'images est lue dans le navigateur (deux canvas) ;
   un pixel diffère quand un canal s'écarte de plus de SEUIL. Le rapport
   (<après>/rapport.txt) range les pages de la plus touchée à la moins touchée,
   et chaque page différente a son image des écarts (en rouge) à côté
   (<après>/ecarts/). Sort en erreur si une page diffère (ou manque).
   ========================================================================== */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const PORT = process.env.PORT_VITRINE ?? "4200";
const SEUIL = Number(process.env.SEUIL_PIXEL ?? 24);
const BOUTIQUES = (process.env.BOUTIQUES ?? "maymar,mode,quincaillerie,beaute,maison,studio,dewalt,phone,valises").split(",");
const ECRANS = { telephone: { width: 390, height: 844 }, bureau: { width: 1280, height: 900 } };
const FIXES = ["/", "/catalogue", "/recherche?q=a", "/panier", "/compte", "/suivi", "/contact", "/favoris", "/comparer",
  "/conditions-de-vente", "/mentions-legales", "/confidentialite", "/garantie-et-sav", "/lettre", "/devis", "/page-introuvable-essai"];
const SANS_ANIMATION = "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}";

const [, , mode, a, b] = process.argv;
const nom = (chemin) => (chemin === "/" ? "accueil" : chemin.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-").replace(/-$/, ""));

async function navigateur() {
  return chromium.launch({
    executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium",
    args: ["--no-sandbox", "--host-resolver-rules=MAP *.localhost 127.0.0.1", "--font-render-hinting=none"],
  });
}

async function photographier(page, url, fichier) {
  const r = await page.goto(url, { waitUntil: "networkidle" }).catch(() => null);
  if (!r) return false;
  await page.addStyleTag({ content: SANS_ANIMATION });
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Les images paresseuses : jusqu'en bas, par écrans, puis en haut.
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight) { window.scrollTo(0, y); await new Promise((f) => setTimeout(f, 60)); }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState("networkidle").catch(() => null);
  await page.waitForTimeout(400);
  await page.screenshot({ path: fichier, fullPage: true });
  return true;
}

async function prendre(dossier) {
  const nav = await navigateur();
  let n = 0;
  for (const hote of BOUTIQUES) {
    for (const [ecran, viewport] of Object.entries(ECRANS)) {
      const d = join(dossier, hote, ecran);
      mkdirSync(d, { recursive: true });
      const ctx = await nav.newContext({ viewport, deviceScaleFactor: 1, locale: "fr-FR", reducedMotion: "reduce", timezoneId: "Africa/Tunis" });
      // Le bandeau de consentement aux pixels : refusé d'avance, comme dans les parcours.
      await ctx.addInitScript(() => {
        try {
          for (const b of ["maymar", "maison-selma", "quincaillerie-demo"]) {
            localStorage.setItem(`skanecom.consentement-pub.${b}.v1`, JSON.stringify({ choix: "refuse", le: "essai" }));
          }
        } catch { /* une page sans stockage */ }
      });
      const page = await ctx.newPage();
      const base = `http://${hote}.localhost:${PORT}`;
      const chemins = [...FIXES];
      // Un rayon et une fiche : les premiers liens de l'accueil (ou du catalogue).
      await page.goto(base + "/catalogue", { waitUntil: "networkidle" }).catch(() => null);
      const lien = async (prefixe) => page.locator(`a[href^="${prefixe}"]`).first().getAttribute("href", { timeout: 2000 }).catch(() => null);
      const rayon = await lien("/categorie/");
      const fiche = await lien("/produit/");
      if (rayon) chemins.splice(2, 0, rayon.split("?")[0]);
      if (fiche) chemins.splice(3, 0, fiche.split("?")[0]);
      for (const chemin of chemins) if (await photographier(page, base + chemin, join(d, `${nom(chemin)}.png`))) n++;
      // Le panier rempli et le tunnel : la fiche, « Ajouter au panier » s'il est possible.
      if (fiche) {
        await page.goto(base + fiche, { waitUntil: "networkidle" });
        // Une fiche à déclinaisons (taille, couleur) : la première valeur de chaque axe encore libre.
        for (const groupe of await page.locator(".valeurs, [role=group]").all()) {
          if (await groupe.locator('button.valeur[aria-pressed="true"]').count()) continue;
          const choix = groupe.locator("button.valeur:not([disabled])").first();
          if (await choix.count()) await choix.click().catch(() => null);
        }
        const ajouter = page.getByRole("button", { name: /ajouter au panier/i }).first();
        if (await ajouter.isEnabled({ timeout: 2000 }).catch(() => false)) {
          await ajouter.click();
          await page.waitForTimeout(800);
          if (await photographier(page, base + "/panier", join(d, "panier-rempli.png"))) n++;
          if (await photographier(page, base + "/commande", join(d, "commande.png"))) n++;
        }
      }
      await ctx.close();
      console.log(`${hote} · ${ecran} : ${readdirSync(d).length} pages`);
    }
  }
  await nav.close();
  console.log(`${n} captures dans ${dossier}`);
}

async function comparer(avant, apres) {
  const nav = await navigateur();
  const page = await (await nav.newContext()).newPage();
  await page.setContent("<canvas id=a></canvas><canvas id=b></canvas>");
  const lignes = [];
  let differentes = 0;
  const parcourir = (d, pre = "") => readdirSync(join(avant, pre)).flatMap((f) =>
    f.endsWith(".png") ? [join(pre, f)] : existsSync(join(avant, pre, f)) && !f.includes(".") ? parcourir(d, join(pre, f)) : []);
  for (const f of parcourir(avant)) {
    if (!existsSync(join(apres, f))) { lignes.push({ f, part: 1, texte: "MANQUE après" }); differentes++; continue; }
    const [ia, ib] = [readFileSync(join(avant, f)), readFileSync(join(apres, f))];
    if (ia.equals(ib)) continue;
    const res = await page.evaluate(async ({ a, b, seuil }) => {
      const charge = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
      const [x, y] = await Promise.all([charge(a), charge(b)]);
      const w = Math.max(x.width, y.width), h = Math.max(x.height, y.height);
      const lire = (img) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0); return g.getImageData(0, 0, w, h); };
      const [da, db] = [lire(x), lire(y)];
      const sortie = document.createElement("canvas"); sortie.width = w; sortie.height = h;
      const go = sortie.getContext("2d"); go.drawImage(y, 0, 0); go.fillStyle = "rgba(255,255,255,.7)"; go.fillRect(0, 0, w, h);
      const ecarts = go.getImageData(0, 0, w, h);
      let n = 0;
      for (let i = 0; i < da.data.length; i += 4) {
        if (Math.abs(da.data[i] - db.data[i]) > seuil || Math.abs(da.data[i + 1] - db.data[i + 1]) > seuil || Math.abs(da.data[i + 2] - db.data[i + 2]) > seuil) {
          n++; ecarts.data[i] = 230; ecarts.data[i + 1] = 0; ecarts.data[i + 2] = 0; ecarts.data[i + 3] = 255;
        }
      }
      go.putImageData(ecarts, 0, 0);
      return { n, total: w * h, tailles: `${x.width}×${x.height} → ${y.width}×${y.height}`, image: n ? sortie.toDataURL("image/png") : null };
    }, { a: `data:image/png;base64,${ia.toString("base64")}`, b: `data:image/png;base64,${ib.toString("base64")}`, seuil: SEUIL });
    if (!res.n) continue;
    differentes++;
    const part = res.n / res.total;
    lignes.push({ f, part, texte: `${(part * 100).toFixed(3)} % des pixels (${res.n}) · ${res.tailles}` });
    const sortie = join(apres, "ecarts", f);
    mkdirSync(join(sortie, ".."), { recursive: true });
    writeFileSync(sortie, Buffer.from(res.image.split(",")[1], "base64"));
  }
  await nav.close();
  lignes.sort((x, y) => y.part - x.part);
  const rapport = [`Captures comparées : ${avant} → ${apres} (seuil ${SEUIL} par canal)`, `${differentes} page(s) différente(s)`, "",
    ...lignes.map((l) => `${l.f} : ${l.texte}`)].join("\n");
  writeFileSync(join(apres, "rapport.txt"), rapport + "\n");
  console.log(rapport);
  process.exitCode = differentes ? 1 : 0;
}

if (mode === "prendre" && a) await prendre(a);
else if (mode === "comparer" && a && b) await comparer(a, b);
else { console.error("Usage : captures-comparees.mjs prendre <dossier> | comparer <avant> <après>"); process.exitCode = 2; }
