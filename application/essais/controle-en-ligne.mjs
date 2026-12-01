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
let passageres = 0;

// Une photo vue cassée l'est-elle vraiment ? On la redemande, trois fois au plus, en laissant passer
// un peu de temps. Le dépôt des photos de l'aperçu est servi par son adresse r2.dev, que Cloudflare
// bride (elle n'est pas faite pour la production) : il lui arrive de répondre autre chose qu'une
// image à une photo qui existe, et le navigateur la refuse (net::ERR_BLOCKED_BY_ORB, vu le 01/12 sur
// trois photos de deux accueils). Une photo qui revient est dite « passagère » : signalée, non
// comptée. Une photo qui ne revient pas manque vraiment : c'est un défaut.
const revoir = async (contexte, url) => {
  const reponses = [];
  for (const attente of [1500, 4000, 8000]) {
    await new Promise((r) => setTimeout(r, attente));
    try {
      const r = await contexte.request.get(url, { timeout: 15_000 });
      const type = r.headers()["content-type"] ?? "sans type";
      reponses.push(`${r.status()} ${type}`);
      await r.dispose();
      if (r.ok() && type.startsWith("image/")) return { revenue: true, reponses };
    } catch (e) {
      reponses.push(String(e).split("\n")[0].slice(0, 80));
    }
  }
  return { revenue: false, reponses };
};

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
    page.on("response", (r) => { if (r.status() >= 400) erreurs.push({ url: r.url(), image: r.request().resourceType() === "image", texte: `HTTP ${r.status()} ${r.url()}` }); });
    // Une requête abandonnée : quand (depuis le début de la page), quoi, et
    // la largeur de l'écran à ce moment — de quoi savoir ce qui l'a demandée.
    page.on("requestfailed", (r) => {
      if (enCapture || demandeesEnCapture.has(r)) return;
      // La mesure d'audience part en « ping » quand on quitte la page (sendBeacon : la vitesse réelle,
      // components/MesureAudience.tsx) : personne n'attend sa réponse, le navigateur la dit
      // « abandonnée » dès que la page suivante s'ouvre. Ce n'est pas une ressource de la page.
      if (r.resourceType() === "ping" && r.failure()?.errorText === "net::ERR_ABORTED" && new URL(r.url()).pathname === "/stats") return;
      const largeur = page.viewportSize()?.width;
      erreurs.push({ url: r.url(), image: r.resourceType() === "image", texte: `échec (${r.failure()?.errorText}) ${r.url()} [${r.resourceType()}, à ${Date.now() - depart} ms, écran ${largeur} px]` });
    });
    page.on("pageerror", (e) => erreurs.push({ texte: `JavaScript : ${String(e).slice(0, 200)}` }));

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

      // Les photos vues cassées, ou dont la demande a échoué : on les redemande avant de conclure.
      const douteuses = [...new Set([...etat.cassees, ...erreurs.filter((e) => e.image).map((e) => e.url)])];
      const revenues = new Map();
      for (const url of douteuses.slice(0, 12)) {
        const v = await revoir(contexte, url);
        if (v.revenue) revenues.set(url, v.reponses);
      }
      const cassees = etat.cassees.filter((u) => !revenues.has(u));
      const restantes = erreurs.filter((e) => !(e.image && revenues.has(e.url)));
      passageres += revenues.size;

      const policesOk = etat.enErreur.length === 0 && etat.titreDispo && etat.texteDispo;
      const imagesOk = cassees.length === 0;
      const erreursOk = restantes.length === 0;
      if (!policesOk || !imagesOk || !erreursOk) defauts++;
      ecrire(
        `| ${nom} ${chemin} (${(duree / 1000).toFixed(1)} s) | ${ecran} | ` +
          `${policesOk ? "✓" : "✗"} titres ${etat.titre}, texte ${etat.texte}${etat.enErreur.length ? ` — en échec : ${etat.enErreur.join(", ")}` : ""} | ` +
          `${imagesOk ? "✓" : "✗"} ${etat.images} image(s)${cassees.length ? `, ${cassees.length} cassée(s)` : ""}${revenues.size ? `, ${revenues.size} passagère(s)` : ""}${etat.enAttente ? `, ${etat.enAttente} en attente` : ""} | ` +
          `${erreursOk ? "✓" : `✗ ${restantes.length}`} |`,
      );
      for (const x of [...cassees.map((u) => `image cassée ${u}`), ...restantes.map((e) => e.texte)].slice(0, 8)) console.log(`    ${x}`);
      for (const [url, reponses] of revenues) {
        const premier = erreurs.find((e) => e.url === url)?.texte ?? "vue cassée dans la page";
        console.log(`    photo passagère ${url} — d'abord : ${premier.split(" http")[0]} ; redemandée : ${reponses.join(" puis ")}`);
      }
      if (restantes.length && etat.ouverture) console.log(`    (ouverture affichée : ${etat.ouverture})`);
    }
    await contexte.close();
  }
}
await navigateur.close();
ecrire(defauts ? `\n**${defauts} page(s) avec un défaut** (détail dans le journal de l'étape).` : "\nAucun défaut : polices, images et réponses en ordre.");
if (passageres) ecrire(`\n${passageres} photo(s) n'ont pas répondu du premier coup, puis sont revenues : le dépôt des photos (adresse r2.dev de l'aperçu) a répondu de travers un instant. Signalé, non compté — détail dans le journal de l'étape.`);
process.exit(defauts ? 1 : 0);
