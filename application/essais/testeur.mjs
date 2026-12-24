import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { chromium } from "playwright-core";

// COUVERTURE=fichier : les envois faits hors du navigateur (http.request, fetch) vers l'application —
// crochets, robots.txt, formulaires postés « à la main » — comptent aussi (essais/couverture-routes.mjs).
if (process.env.COUVERTURE) {
  const trace = (methode, hote, chemin) => {
    if (/\.localhost$/.test(hote)) appendFileSync(process.env.COUVERTURE, `${String(methode).toUpperCase()} brut ${hote} ${String(chemin).split("?")[0]}\n`);
  };
  const requete = http.request;
  http.request = function (options, ...reste) {
    try {
      if (options && typeof options === "object" && !(options instanceof URL)) {
        const entetes = options.headers ?? {};
        trace(options.method ?? "GET", String(entetes.host ?? entetes.Host ?? options.host ?? "").replace(/:\d+$/, ""), options.path ?? "/");
      }
    } catch { /* la trace ne gêne jamais l'envoi */ }
    return requete.call(this, options, ...reste);
  };
  syncBuiltinESMExports(); // `import { request } from "node:http"` voit aussi la version tracée
  const recupere = globalThis.fetch;
  globalThis.fetch = (entree, init = {}) => {
    try {
      const u = new URL(typeof entree === "string" || entree instanceof URL ? entree : entree.url);
      const h = new Headers(init.headers ?? (entree instanceof Request ? entree.headers : undefined));
      trace(init.method ?? (entree instanceof Request ? entree.method : "GET"), (h.get("host") ?? u.hostname).replace(/:\d+$/, ""), u.pathname);
    } catch { /* idem */ }
    return recupere(entree, init);
  };
}

/* ============================================================================
   LE TESTEUR — ce que partagent les parcours humains (vitrine, console) :
   une souris qui se déplace avant de cliquer, un clavier qui tape avec des
   pauses, une capture par étape, et un carnet où chaque observation est
   notée « OK » ou « DÉFAUT ».

     const t = creeTesteur();                 // CAPTURES, CHROMIUM, PORT_VITRINE
     const navigateur = await t.navigateur();
     await t.etape("nom", async () => { … t.verifie(condition, "texte") … });
     t.bilan();                               // code de sortie 1 s'il y a un défaut
   ========================================================================== */

export function creeTesteur() {
  const port = process.env.PORT_VITRINE ?? "4200";
  const dossier = process.env.CAPTURES ?? "../.outils/captures";
  // Sans CHROMIUM : celui du poste s'il existe, sinon celui que
  // `bunx playwright-core install chromium` a posé (CI).
  const chromiumPoste = existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined;
  const executable = process.env.CHROMIUM ?? chromiumPoste;
  mkdirSync(dossier, { recursive: true });

  const notes = [];
  let n = 0;
  const contextes = [];
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const note = (etat, texte) => { notes.push(`${etat}  ${texte}`); console.log(`${etat}  ${texte}`); };
  const verifie = (cond, texte) => note(cond ? "OK    " : "DÉFAUT", texte);

  /* Clic « humain » : la souris va jusqu'à l'élément, s'arrête, clique. */
  const clic = async (page, loc) => {
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    if (!b) throw new Error("élément invisible");
    await page.mouse.move(b.x + b.width / 2 + (Math.random() * 4 - 2), b.y + b.height / 2 + (Math.random() * 4 - 2), { steps: 12 });
    await pause(250);
    await loc.click();
    await pause(150);
  };

  /* Un formulaire envoyé (un clic, ou une touche : `geste`), puis la page
     qui a fini de répondre. Au backoffice et dans la console, le geste se
     fait en place (components/console/Retours.tsx : <html data-geste> le
     temps de l'envoi, sans rechargement) ; ailleurs, et vers une autre page,
     la page se recharge. L'adresse ne suffit pas à le savoir : elle porte
     souvent déjà « ?ok= » avant le geste. Le formulaire le dit : un envoi
     que la page a pris en main (defaultPrevented) se fait en place. */
  const envoie = async (page, geste) => {
    const recharge = page.waitForEvent("load", { timeout: 30_000 }).catch(() => {});
    await page.evaluate(() => {
      window.__envoi = "aucun";
      window.addEventListener("submit", (e) => { window.__envoi = e.defaultPrevented ? "en-place" : "ordinaire"; }, { once: true });
    });
    if (typeof geste === "function") await geste();
    else await clic(page, geste);
    const mode = await page.evaluate(() => window.__envoi).catch(() => "ordinaire"); // déjà partie : un rechargement
    if (mode === "en-place") {
      await page.waitForFunction(() => !document.documentElement.hasAttribute("data-geste"), null, { timeout: 30_000, polling: 50 })
        .catch(() => recharge); // vers une autre page : c'est son « load » qui dit la fin
    } else if (mode === "ordinaire") {
      await recharge;
    }
    await page.waitForLoadState("networkidle");
  };

  /* Les appels que le serveur fait pour afficher une page (le relais local
     les note, outils/api-locale.sh → .outils/requetes.log) : un Worker gratuit
     n'en permet que 50 par requête (« Too many subrequests »), et l'écran
     casse au-delà. Rend leur nombre, ou null sans journal. Les cadres d'une
     page (des aperçus) sont d'autres requêtes : une page qui en a se compte
     ailleurs. */
  const JOURNAL = process.env.RELAIS_JOURNAL ?? "../.outils/requetes.log";
  const appelsServeur = async (page, url) => {
    if (!existsSync(JOURNAL)) { await page.goto(url); return null; }
    const lignes = () => readFileSync(JOURNAL, "utf8").split("\n").filter((l) => l.endsWith(" serveur")).length;
    await page.waitForLoadState("networkidle").catch(() => {});
    await pause(400);
    const avant = lignes();
    await page.goto(url);
    await page.waitForLoadState("networkidle").catch(() => {});
    await pause(400);
    return lignes() - avant;
  };

  return {
    port,
    dossier,
    appelsServeur,
    pause,
    note,
    verifie,
    adresse: (hote) => `http://${hote}:${port}`,

    // *.localhost → 127.0.0.1 : la vitrine n'écoute qu'en IPv4.
    // Les pixels publicitaires (supabase/seed-pixels.sql) demandent l'accord du
    // visiteur : chaque contexte a déjà « refusé », pour que leur bandeau ne
    // couvre pas ce que les parcours regardent. `consentementPub: null` le
    // laisse paraître, `"accepte"` vaut accord donné ; les scripts de Meta et
    // de TikTok sont alors servis par un bouchon, jamais par Internet.
    navigateur: async () => {
      const nav = await chromium.launch({
        executablePath: executable,
        args: ["--no-sandbox", "--host-resolver-rules=MAP *.localhost 127.0.0.1"],
      });
      const nouveau = nav.newContext.bind(nav);
      nav.newContext = async ({ consentementPub = "refuse", ...options } = {}) => {
        // Mesure de couverture : le service worker du backoffice et de la console sert lui-même les
        // envois de formulaire, que le navigateur ne rapporte alors pas — on l'écarte le temps de la mesure.
        const ctx = await nouveau(process.env.COUVERTURE ? { serviceWorkers: "block", ...options } : options);
        contextes.push(ctx);
        if (consentementPub) {
          await ctx.addInitScript((choix) => {
            try {
              for (const b of ["maison-selma", "quincaillerie-demo", "maymar"]) {
                const cle = `skanecom.consentement-pub.${b}.v1`;
                if (localStorage.getItem(cle) === null) localStorage.setItem(cle, JSON.stringify({ choix, le: "essai" }));
              }
            } catch { /* une page sans stockage (about:blank) */ }
          }, consentementPub);
        }
        await ctx.route(/^https:\/\/(connect\.facebook\.net|analytics\.tiktok\.com)\//, (r) =>
          r.fulfill({ status: 200, contentType: "application/javascript", body: "/* bouchon du pixel */" }));
        // COUVERTURE=fichier : chaque page ouverte et chaque envoi à l'application (méthode, hôte, chemin),
        // pour mesurer quelles pages et quelles routes les parcours touchent (outils/couverture-routes.mjs).
        if (process.env.COUVERTURE) {
          ctx.on("request", (r) => {
            const u = new URL(r.url());
            if (!/\.localhost$/.test(u.hostname) || /^\/(_next|assets|_vinext|favicon)/.test(u.pathname)) return;
            const genre = r.isNavigationRequest() ? "page" : r.resourceType();
            if (!["page", "fetch", "xhr", "document"].includes(genre) && r.method() === "GET") return;
            appendFileSync(process.env.COUVERTURE, `${r.method()} ${genre} ${u.hostname} ${u.pathname}\n`);
          });
          // Un fichier téléchargé (un lien « download ») n'est pas une requête de la page : le téléchargement le dit.
          ctx.on("page", (p) => p.on("download", (d) => {
            const u = new URL(d.url().replace(/^blob:/, ""));
            if (/\.localhost$/.test(u.hostname) && !d.url().startsWith("blob:")) appendFileSync(process.env.COUVERTURE, `GET fichier ${u.hostname} ${u.pathname}\n`);
          }));
        }
        return ctx;
      };
      return nav;
    },

    async capture(page, nom, pleine = false) {
      n += 1;
      const fichier = `${dossier}/${String(n).padStart(2, "0")}-${nom}.png`;
      // Une capture pleine page montre tout : les sections qui attendent
      // d'entrer à l'écran pour apparaître sont posées d'emblée.
      if (pleine) await page.evaluate(() => document.documentElement.classList.remove("js-apparitions")).catch(() => {});
      // Les entrées animées finissent avant la capture (les boucles, elles, tournent toujours).
      await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== "running" || x.effect?.getTiming().iterations === Infinity),
        null, { timeout: 3000 }).catch(() => {});
      await page.screenshot({ path: fichier, fullPage: pleine });
      return fichier;
    },

    clic,
    envoie,

    /** Mesure de couverture : une adresse interne que le parcours sait avoir servie (le proxy la cache derrière
     *  l'adresse publique, comme /_fermee/<boutique>) — notée seulement après l'avoir vérifiée à l'écran. */
    couvre(methode, cheminInterne) {
      if (process.env.COUVERTURE) appendFileSync(process.env.COUVERTURE, `${methode} interne - ${cheminInterne}\n`);
    },

    async tape(page, texte) {
      for (const c of texte) { await page.keyboard.type(c); await pause(60 + Math.random() * 80); }
    },

    /** Erreurs JS, messages d'erreur de la console du navigateur, réponses
     *  4xx/5xx — sauf celles que le parcours provoque exprès (`attendue`). */
    espion(page, nom, attendue = () => false) {
      page.on("console", (m) => { if (m.type() === "error" && !attendue(page.url(), m.text())) note("DÉFAUT", `${nom} console : ${m.text().slice(0, 160)} (${page.url()})`); });
      page.on("pageerror", (e) => {
        // Mesure de couverture : Playwright, qui y coupe les service workers, lève dans les cadres isolés
        // (sandbox : l'aperçu d'un e-mail) — ce n'est pas une erreur de la page.
        if (process.env.COUVERTURE && String(e).includes("Failed to read the 'serviceWorker' property")) return;
        note("DÉFAUT", `${nom} erreur JS : ${String(e).slice(0, 160)}`);
      });
      page.on("response", (r) => { if (r.status() >= 400 && !attendue(r.url(), String(r.status()))) note("DÉFAUT", `${nom} HTTP ${r.status()} ${r.url()}`); });
    },

    async etape(nom, fn) {
      try { await fn(); } catch (e) {
        note("DÉFAUT", `${nom} : ${String(e.message ?? e).split("\n")[0].slice(0, 200)}`);
        // Les pages encore ouvertes, telles que l'échec les a laissées (la capture d'une page qui se ferme se tait).
        for (const page of contextes.flatMap((c) => c.pages()).slice(-3)) {
          n += 1;
          const fichier = `${dossier}/${String(n).padStart(2, "0")}-echec-${nom.normalize("NFD").replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 40)}.png`;
          await page.screenshot({ path: fichier, timeout: 5000 }).then(() => console.log(`    vu à l'échec : ${page.url()} → ${fichier}`), () => {});
        }
        // DETAIL=1 : le journal entier de Playwright (ce qu'il attendait, ce qui l'a empêché).
        if (process.env.DETAIL) console.log(String(e.message ?? e).slice(0, 3000));
      }
    },

    bilan() {
      const defauts = notes.filter((l) => l.startsWith("DÉFAUT"));
      console.log(`\n${notes.length} observations, ${defauts.length} défaut(s). Captures : ${dossier}`);
      return defauts.length > 0 ? 1 : 0;
    },
  };
}
