/* Le contrôle de l'aperçu EN LIGNE : ce que voit vraiment un visiteur.
   Pour chaque boutique, sur grand écran et sur téléphone, l'accueil, le
   catalogue et la première fiche : les polices chargées (ou en échec), les
   images cassées, les réponses en erreur, les erreurs JavaScript — et une
   capture de chaque page (JPEG, artefact du workflow de l'aperçu).

     SITES="maymar=https://…,selma=https://…" CAPTURES=dossier node essais/controle-en-ligne.mjs

   Le bilan s'écrit aussi dans le résumé du workflow (GITHUB_STEP_SUMMARY).
   Code de sortie 1 au premier défaut constaté. */
import { chromium } from "playwright-core";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";

const SORTIE = process.env.CAPTURES ?? "../.outils/captures/en-ligne";
mkdirSync(SORTIE, { recursive: true });
const sites = (process.env.SITES ?? "").split(",").filter(Boolean).map((s) => s.split("=", 2));
if (!sites.length) { console.error("SITES attendu : nom=https://…,nom=https://…"); process.exit(2); }
const resume = process.env.GITHUB_STEP_SUMMARY;
const ecrire = (ligne) => { console.log(ligne); if (resume) appendFileSync(resume, `${ligne}\n`); };

const chromiumPoste = existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined;
// (*.localhost → 127.0.0.1 : pour essayer le contrôle sur la vitrine locale.)
const navigateur = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? chromiumPoste,
  args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"],
});
let defauts = 0;

ecrire("\n## Ce que voit un visiteur\n");
ecrire("| Page | Écran | Polices | Images | Erreurs |");
ecrire("|---|---|---|---|---|");

for (const [ecran, options] of [
  ["ordinateur", { viewport: { width: 1440, height: 900 } }],
  ["téléphone", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
]) {
  for (const [nom, base] of sites) {
    const contexte = await navigateur.newContext({ ...options, locale: "fr-FR" });
    const page = await contexte.newPage();
    let erreurs = [];
    let depart = Date.now();
    // Pendant la capture pleine page, Chromium ramène un instant la fenêtre à
    // 1×1 px : l'image d'ouverture passe à son cadrage portrait (media
    // max-width: 699px), le navigateur commence à la charger, puis l'abandonne
    // quand la fenêtre revient (net::ERR_ABORTED, vu en ligne sur l'accueil de
    // Maymar). C'est l'instrument, pas la page : ce qui échoue pendant la
    // capture ne compte pas.
    let enCapture = false;
    // Ce que la capture a fait demander : son abandon peut arriver après elle (sur la page suivante,
    // quand le serveur de photos tarde) — il ne compte pas davantage.
    const demandeesEnCapture = new WeakSet();
    page.on("request", (r) => { if (enCapture) demandeesEnCapture.add(r); });
    page.on("response", (r) => { if (r.status() >= 400) erreurs.push(`HTTP ${r.status()} ${r.url()}`); });
    // Une requête abandonnée : quand (depuis le début de la page), quoi, et
    // la largeur de l'écran à ce moment — de quoi savoir ce qui l'a demandée.
    page.on("requestfailed", (r) => {
      if (enCapture || demandeesEnCapture.has(r)) return;
      // La mesure d'audience part en « ping » quand on quitte la page (sendBeacon : la vitesse réelle,
      // components/MesureAudience.tsx) : personne n'attend sa réponse, le navigateur la dit
      // « abandonnée » dès que la page suivante s'ouvre. Ce n'est pas une ressource de la page.
      if (r.resourceType() === "ping" && r.failure()?.errorText === "net::ERR_ABORTED" && new URL(r.url()).pathname === "/stats") return;
      const largeur = page.viewportSize()?.width;
      erreurs.push(`échec (${r.failure()?.errorText}) ${r.url()} [${r.resourceType()}, à ${Date.now() - depart} ms, écran ${largeur} px]`);
    });
    page.on("pageerror", (e) => erreurs.push(`JavaScript : ${String(e).slice(0, 200)}`));

    const chemins = ["/", "/catalogue"];
    for (let i = 0; i < chemins.length; i++) {
      const chemin = chemins[i];
      erreurs = [];
      const debut = Date.now();
      depart = debut;
      try {
        await page.goto(base + chemin, { waitUntil: "networkidle", timeout: 60_000 });
      } catch (e) {
        defauts++;
        ecrire(`| ${nom} ${chemin} | ${ecran} | — | — | ne charge pas : ${String(e).slice(0, 120)} |`);
        continue;
      }
      const duree = Date.now() - debut;
      if (chemin === "/catalogue") {
        const fiche = await page.locator("a[href^='/produit/']").first().getAttribute("href").catch(() => null);
        if (fiche) chemins.push(fiche);
      }
      // Défiler comme un visiteur : les images hors écran se chargent.
      const etat = await page.evaluate(async () => {
        document.documentElement.style.scrollBehavior = "auto";
        for (let y = 0; y < document.body.scrollHeight; y += 500) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 150));
        }
        window.scrollTo(0, 0);
        document.documentElement.classList.remove("js-apparitions");
        await document.fonts.ready;
        await new Promise((r) => setTimeout(r, 800));
        // Les photos que le défilement vient de faire demander : on les attend (dix secondes au plus).
        // « networkidle » a déjà été atteint une fois : l'attendre de nouveau ne les attendrait pas, et
        // une photo encore en route serait abandonnée par la page suivante, puis comptée contre elle
        // (vu le 01/12, le dépôt des photos répondant lentement).
        await Promise.race([
          Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); }))),
          new Promise((r) => setTimeout(r, 10_000)),
        ]);
        const polices = [...document.fonts].map((f) => ({ famille: f.family.replace(/"/g, ""), etat: f.status }));
        const titre = document.querySelector("h1");
        const rendu = (el) => (el ? getComputedStyle(el).fontFamily.split(",")[0].replace(/"/g, "").trim() : null);
        return {
          enErreur: [...new Set(polices.filter((p) => p.etat === "error").map((p) => p.famille))],
          chargees: [...new Set(polices.filter((p) => p.etat === "loaded").map((p) => p.famille))],
          titre: rendu(titre),
          titreDispo: titre ? document.fonts.check(`32px "${rendu(titre)}"`) : true,
          texte: rendu(document.body),
          texteDispo: document.fonts.check(`16px "${rendu(document.body)}"`),
          // L'image d'ouverture : la source que le navigateur a retenue.
          ouverture: document.querySelector(".ed-ouverture-image img")?.currentSrc?.split("/").pop() ?? null,
          images: document.images.length,
          cassees: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.currentSrc).map((i) => i.currentSrc),
          enAttente: [...document.images].filter((i) => !i.complete).length,
        };
      });
      await page.waitForLoadState("networkidle").catch(() => {});
      const fichier = `${SORTIE}/${ecran === "téléphone" ? "telephone" : "ordinateur"}-${nom}-${chemin.replace(/[/?=]+/g, "_").replace(/^_|_$/g, "") || "accueil"}.jpg`;
      // (L'abandon arrive quand la fenêtre reprend sa taille, juste après la capture.)
      enCapture = true;
      await page.screenshot({ path: fichier, type: "jpeg", quality: 72, fullPage: true });
      await new Promise((r) => setTimeout(r, 500));
      enCapture = false;

      const policesOk = etat.enErreur.length === 0 && etat.titreDispo && etat.texteDispo;
      const imagesOk = etat.cassees.length === 0;
      const erreursOk = erreurs.length === 0;
      if (!policesOk || !imagesOk || !erreursOk) defauts++;
      ecrire(
        `| ${nom} ${chemin} (${(duree / 1000).toFixed(1)} s) | ${ecran} | ` +
          `${policesOk ? "✓" : "✗"} titres ${etat.titre}, texte ${etat.texte}${etat.enErreur.length ? ` — en échec : ${etat.enErreur.join(", ")}` : ""} | ` +
          `${imagesOk ? "✓" : "✗"} ${etat.images} image(s)${etat.cassees.length ? `, ${etat.cassees.length} cassée(s)` : ""}${etat.enAttente ? `, ${etat.enAttente} en attente` : ""} | ` +
          `${erreursOk ? "✓" : `✗ ${erreurs.length}`} |`,
      );
      for (const x of [...etat.cassees.map((u) => `image cassée ${u}`), ...erreurs].slice(0, 8)) console.log(`    ${x}`);
      if (erreurs.length && etat.ouverture) console.log(`    (ouverture affichée : ${etat.ouverture})`);
    }
    await contexte.close();
  }
}
await navigateur.close();
ecrire(defauts ? `\n**${defauts} page(s) avec un défaut** (détail dans le journal de l'étape).` : "\nAucun défaut : polices, images et réponses en ordre.");
process.exit(defauts ? 1 : 0);
