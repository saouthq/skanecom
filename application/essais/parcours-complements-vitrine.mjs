import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   PARCOURS DES COMPLÉMENTS DE LA VITRINE — ce que la vitrine fait autour de
   ses pages, joué comme le vivent une cliente, l'équipe, un robot de partage
   et le paiement en ligne. Boutique : Maison Selma (mode.localhost).

   1. Une cliente, au téléphone : une pièce au panier, l'adresse /panier
      (le tiroir s'ouvre seul, la page dit le panier derrière), puis la
      commande payée à la livraison.
   2. Une pièce épuisée : « Prévenez-moi de son retour » (POST /alerte-retour),
      notée en base, une seconde fois « déjà noté » ; les refus de la route
      (pièce disponible, numéro illisible, pièce inconnue).
   3. La commande livrée : son avis, avec une photo envoyée juste après
      (POST /compte/avis/photos) ; la route refuse un envoi sans session ou
      d'une autre origine.
   4. Une propriétaire de Selma (un compte créé pour ce passage, double
      authentification à l'inscription) branche Konnect (simulé par le
      relais local) et allume le paiement en ligne.
   5. La cliente paie en ligne ; Konnect prévient la boutique
      (GET /paiement/konnect?payment_ref=…) : en attente, puis payée, et un
      même appel reçu deux fois ne change rien de plus.
   6. L'icône d'onglet et la vitrine installable : /favicon.ico (rien, puis
      l'icône posée dans l'éditeur de la vitrine), /manifest.webmanifest
      (absent, puis le manifeste), chacun avec l'en-tête de cache que pose sa
      route ; tout est remis comme avant : réglage, icône, Konnect, module,
      et le stock des deux pièces vendues (une correction tracée au journal).
   7. Le catalogue sans JavaScript : « Filtrer » ouvre le formulaire des
      filtres (un popover HTML) ; filtres et tri passent par /filtrer, qui
      redirige vers l'adresse canonique. Chez Selma (gabarit éditorial, au
      bureau), puis à la Quincaillerie du Sud (gabarit technique, en lecture
      seule : sa colonne au bureau, la feuille « Filtrer » au téléphone).
   8. Un lien de fiche collé dans WhatsApp : l'image d'aperçu
      (/partage/<photo>.jpg), un JPEG 1 200 × 630 gardé un an ; une vraie
      photo d'une autre boutique, un chemin qui remonte vers elle, une photo
      absente et un fichier qui n'est pas une image sont refusés.
   9. Une boutique fermée puis suspendue (créée par ce parcours, base locale), ses clients gardent suivi et compte :
      sa page dit comment la joindre, et le suivi d'une commande passée
      (app/_fermee) ; puis elle est retirée. Ensuite Maison Selma annonce
      qu'elle ferme dans trois jours (la vitrine et le tunnel le disent), et
      ferme pendant qu'une cliente valide son panier ; elle rouvre aussitôt.
  10. Les conseils (supabase/seed-conseils.sql, en lecture seule) : la liste
      /conseils et un conseil, chez Escale Bagages (gabarit éditorial) et
      DEWALT Tunisie (technique), au bureau et au téléphone — la une, la
      signature, la couverture, le sommaire et ses ancres, les produits au
      prix de la base, les rayons ; le pied de page y mène, pas le menu
      (réglage éteint) ; la fiche et le rayon cités mènent au conseil.

     cd application && set -a; . ../.outils/api-locale.env; set +a
     node essais/parcours-complements-vitrine.mjs
     (base locale avec le jeu de démo, API locale, vitrine lancée sur 4200 ;
     psql pour poser la boutique fermée et le compte d'essai. Tout ce que le
     parcours crée porte un suffixe horodaté : il se rejoue sans réinitialiser.)
   ========================================================================== */

const t = creeTesteur();
const { pause, note, verifie, capture, clic, tape, etape } = t;
const HOTE = "mode.localhost";
const S = t.adresse(HOTE);
const C = t.adresse("gestion.localhost");
const RELAIS = process.env.RELAIS ?? "http://127.0.0.1:54321";
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL ?? RELAIS;
const FICHIERS = process.env.NEXT_PUBLIC_FICHIERS_URL ?? `${RELAIS}/fichiers`;
const CLE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const SELMA = "00000000-0000-4000-8000-000000000003";
const MDP = "equipe-locale-skanecom";
const SUFFIXE = Date.now().toString(36).slice(-6);
// Des numéros neufs à chaque passage : un même numéro n'a qu'un SMS par minute.
const horloge = String(Date.now() % 1_000_000).padStart(6, "0");
const TEL_CLIENTE = `29${horloge}`;
const TEL_ALERTE = `98${horloge}`;
const lisible = (n) => `${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}`;
const PROPRIETAIRE = `vitrine-${SUFFIXE}@selma.test`;
const annee = new Date().getFullYear();

/* ---------------------------------------------------------------- outils */

/* La base locale, pour ce que l'écran ne pose pas (la boutique fermée, un membre d'équipe). */
const sql = (requete) => execFileSync("psql", ["-X", "-q", "-At", "-h", "127.0.0.1", "-p", process.env.BASE_LOCALE_PORT ?? "54322",
  "-U", "postgres", "-d", process.env.BASE_LOCALE_NOM ?? "skanecom", "-v", "ON_ERROR_STOP=1", "-c", requete],
  { encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env } }).trim();

/* L'API de données avec la clé de service : ce que l'équipe ferait depuis son backoffice. */
async function rest(chemin, methode = "GET", corps) {
  const r = await fetch(`${SUPA}/rest/v1/${chemin}`, {
    method: methode,
    headers: { apikey: CLE, authorization: `Bearer ${CLE}`, "content-type": "application/json", prefer: "return=representation" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  if (!r.ok) throw new Error(`${methode} ${chemin} : ${r.status} ${(await r.text()).slice(0, 200)}`);
  const texte = await r.text();
  return texte ? JSON.parse(texte) : null;
}
const rpc = (nom, corps) => rest(`rpc/${nom}`, "POST", corps);

async function gotrue(methode, chemin, corps) {
  const r = await fetch(`${SUPA}/auth/v1${chemin}`, {
    method: methode,
    headers: { apikey: CLE, authorization: `Bearer ${CLE}`, "content-type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  if (!r.ok) throw new Error(`GoTrue ${methode} ${chemin} : HTTP ${r.status}`);
  return r.status === 204 ? null : r.json();
}

/* Une requête « hors navigateur » à la vitrine — un robot de partage, l'appel
   de Konnect, un formulaire posté à la main : le code, les en-têtes, le corps. */
function brut(hote, methode, chemin, { entetes = {}, corps } = {}) {
  return new Promise((ok, ko) => {
    const req = http.request({
      host: "127.0.0.1", port: Number(t.port), method: methode, path: chemin,
      headers: { host: `${hote}:${t.port}`, ...entetes, ...(corps !== undefined ? { "content-length": Buffer.byteLength(corps) } : {}) },
    }, (r) => {
      const morceaux = [];
      r.on("data", (m) => morceaux.push(m));
      r.on("end", () => {
        const octets = Buffer.concat(morceaux);
        ok({ status: r.statusCode, entetes: r.headers, octets, texte: octets.toString("utf8") });
      });
    });
    req.on("error", ko);
    req.end(corps);
  });
}
const json = (r) => { try { return JSON.parse(r.texte); } catch { return null; } };

async function codeRecu(numero) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${RELAIS}/sms-dev/dernier?telephone=216${numero}`).catch(() => null);
    if (r?.ok) return (await r.json()).code;
    await pause(250);
  }
  throw new Error(`aucun SMS pour le ${numero}`);
}

/* TOTP (RFC 6238), le calcul d'une application d'authentification (comme parcours-gestion.mjs). */
function base32(s) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of s.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const octets = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) octets.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(octets);
}
function totp(secret) {
  const pas = Buffer.alloc(8);
  pas.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac("sha1", base32(secret)).update(pas).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/* Largeur et hauteur d'un JPEG (son segment SOF) et d'un PNG (IHDR). */
function tailleJpeg(o) {
  if (o[0] !== 0xff || o[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < o.length;) {
    if (o[i] !== 0xff) return null;
    const m = o[i + 1];
    const l = (o[i + 2] << 8) | o[i + 3];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [(o[i + 7] << 8) | o[i + 8], (o[i + 5] << 8) | o[i + 6]];
    i += 2 + l;
  }
  return null;
}
const taillePng = (o) => (o[0] === 0x89 ? [o.readUInt32BE(16), o.readUInt32BE(20)] : null);

/* Ce qu'une personne attend de voir, dans un délai. */
const attend = async (fn, ms = 8000) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await fn().catch(() => false)) return true; await pause(150); } return false; };
const echappeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* Un doigt sur l'écran : l'élément amené à l'écran, puis touché. */
async function touche(page, loc) {
  await loc.scrollIntoViewIfNeeded();
  await pause(200);
  await loc.tap();
  await pause(150);
}

/* Les valeurs d'une déclinaison, choisies sur sa fiche : la couleur d'abord (une pastille), puis le reste. */
async function choisitDeclinaison(page, options) {
  const valeurs = Object.entries(options).sort(([a], [b]) => (a === "couleur" ? -1 : b === "couleur" ? 1 : 0)).map(([, v]) => String(v));
  for (const v of valeurs) {
    const pastille = page.locator(`.valeur[aria-label="${v}"]`);
    const bouton = (await pastille.count()) ? pastille.first() : page.locator(".valeur", { hasText: new RegExp(`^\\s*${echappeRe(v)}(\\s|$)`) }).first();
    await touche(page, bouton);
  }
}

/* Une pièce de Selma qu'on peut acheter : la déclinaison la mieux fournie (le stock baisse à chaque passage). */
async function pieceEnStock() {
  const [v] = await rest(`variantes?boutique_id=eq.${SELMA}&actif=is.true&stock=gte.2&quantite_min=eq.1`
    + "&select=id,sku,options,stock,prix_millimes,produits!inner(slug,nom:nom_fr,publie)&produits.publie=is.true&order=stock.desc,sku.asc&limit=1");
  if (!v) throw new Error("aucune pièce en stock chez Selma");
  return v;
}

/* Le numéro, le code du SMS, puis « Numéro confirmé » (le tunnel de commande). */
async function confirmeNumero(page, numero) {
  await touche(page, page.getByLabel("Téléphone"));
  await tape(page, lisible(numero));
  await touche(page, page.getByRole("button", { name: "Recevoir le code" }));
  await page.getByLabel("Code reçu par SMS").waitFor();
  await tape(page, await codeRecu(numero));
  await page.locator(".tunnel-identite").waitFor({ timeout: 10000 });
}

async function remplitAdresse(page, { nom, adresse, ville, gouvernorat }) {
  await page.getByLabel("Nom et prénom").fill(nom);
  await page.getByLabel(/^Adresse/).first().fill(adresse);
  await page.getByLabel("Ville ou délégation").fill(ville);
  await page.getByLabel("Gouvernorat", { exact: true }).selectOption({ label: gouvernorat });
  await page.locator(".tunnel-livraison").waitFor({ timeout: 8000 });
}

/* Le backoffice : connexion d'un membre de l'équipe, double authentification proposée au propriétaire. */
async function entre(p, slug) {
  await p.waitForURL(new RegExp(`/gestion/${slug}(/compte)?([?#]|$)`), { timeout: 15000 });
  if (new URL(p.url()).pathname.endsWith("/compte")) await p.goto(`${C}/gestion/${slug}`, { waitUntil: "networkidle" });
}

/* ---------------------------------------------------------------- départ */

const navigateur = await t.navigateur();
// L'état de Selma au départ : ce que le parcours change, il le remet tel quel.
const depart = {};
try {
  const [theme] = await rest(`themes?boutique_id=eq.${SELMA}&select=favicon_chemin`);
  const reglages = await rest(`reglages?boutique_id=eq.${SELMA}&cle=in.(vitrine.installable,paiement.konnect_actif)&select=cle,valeur`);
  depart.favicon = theme?.favicon_chemin ?? null;
  depart.installable = reglages.some((r) => r.cle === "vitrine.installable" && r.valeur === true);
  depart.konnectActif = reglages.some((r) => r.cle === "paiement.konnect_actif" && r.valeur === true);
  depart.module = sql(`select count(*) from plateforme.modules_actifs where boutique_id = '${SELMA}' and module = 'paiement_en_ligne' and actif`) !== "0";
  depart.compteKonnect = sql(`select count(*) from plateforme.konnect_comptes where boutique_id = '${SELMA}'`) !== "0";
  note("INFO  ", `Selma au départ : icône ${depart.favicon ?? "aucune"}, installable ${depart.installable}, paiement en ligne ${depart.module}, `
    + `compte Konnect ${depart.compteKonnect}, interrupteur Konnect ${depart.konnectActif}`);
} catch (e) {
  note("DÉFAUT", `l'état de départ de Selma est illisible : ${String(e.message ?? e).slice(0, 200)}`);
}

/* ------------------------------------------------------------------ */
console.log("\n== 1. Une cliente, au téléphone : le panier, puis la commande payée à la livraison ==");
const cliente = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" });
const p = await cliente.newPage();
// Le relais local tient lieu de la page de paiement de Konnect : il n'a pas d'icône d'onglet.
t.espion(p, "cliente", (url) => /127\.0\.0\.1:54321\/favicon\.ico/.test(url));
let piece = null;
let numeroCod = "";

await etape("une pièce au panier, depuis sa fiche", async () => {
  piece = await pieceEnStock();
  note("INFO  ", `la pièce : ${piece.produits.nom} (${piece.sku}, ${piece.stock} en stock)`);
  await p.goto(`${S}/produit/${piece.produits.slug}`, { waitUntil: "networkidle" });
  await choisitDeclinaison(p, piece.options);
  await touche(p, p.locator(".achat .btn-ajout"));
  await p.locator(".confirmation-ajout").waitFor({ timeout: 5000 });
  verifie((await p.locator("header .bouton-panier-compte").innerText()).trim() === "1", "le panier de l'en-tête compte une pièce");
});

await etape("l'adresse /panier : le tiroir s'ouvre de lui-même, la page dit le panier derrière", async () => {
  await p.goto(`${S}/panier`, { waitUntil: "networkidle" });
  const tiroir = p.locator(".tiroir-panier");
  verifie(await attend(() => tiroir.isVisible(), 5000), "le tiroir du panier s'ouvre sans geste");
  verifie((await tiroir.innerText()).includes(piece.produits.nom), `le tiroir montre la pièce (${piece.produits.nom})`);
  verifie((await p.locator('meta[name="robots"]').first().getAttribute("content") ?? "").includes("noindex"), "la page n'est pas proposée aux moteurs de recherche (noindex)");
  await capture(p, "cv-panier-tiroir");
  await touche(p, tiroir.getByRole("button", { name: "Continuer mes achats" }));
  verifie(await attend(async () => !(await tiroir.isVisible()), 3000), "« Continuer mes achats » referme le tiroir");
  verifie((await p.locator("main h1").innerText()).trim() === "Votre panier", "la page s'intitule « Votre panier »");
  const page = p.locator(".panier-page");
  verifie((await page.locator(".panier-page-compte").innerText()).trim() === "Panier (1)", "derrière le tiroir, la page dit « Panier (1) »");
  const ligne = (await page.locator(".panier-ligne").first().innerText()).replace(/\s+/g, " ");
  verifie(ligne.includes(piece.produits.nom) && ligne.includes(piece.sku) && ligne.includes("Quantité : 1"), `la ligne : la pièce, sa référence, sa quantité (« ${ligne} »)`);
  verifie(await page.getByRole("button", { name: "Modifier les quantités" }).count() === 1 && await page.getByRole("link", { name: "Continuer mes achats" }).count() === 1,
    "elle propose de modifier les quantités ou de continuer ses achats");
  const deborde = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  verifie(!deborde, "rien ne déborde en largeur sur le téléphone");
  await capture(p, "cv-panier-page");
  await touche(p, page.getByRole("button", { name: "Modifier les quantités" }));
  verifie(await attend(() => tiroir.isVisible(), 3000), "« Modifier les quantités » rouvre le tiroir");
  await touche(p, tiroir.getByRole("button", { name: "Continuer mes achats" }));
  await attend(async () => !(await tiroir.isVisible()), 3000);
  await touche(p, page.getByRole("link", { name: /^Commander/ }));
  await p.waitForURL(/\/commande$/);
  // Au téléphone, le récapitulatif est replié sous sa bascule (le montant en tête) : on le déplie, on le relit, on le replie.
  const bascule = p.locator(".tunnel-recap-bascule");
  await bascule.waitFor({ timeout: 10000 });
  await touche(p, bascule);
  const lignesRecap = p.locator(".tunnel-recap .tunnel-ligne");
  const vu = await attend(async () => (await lignesRecap.count()) === 1 && (await lignesRecap.first().isVisible())
    && (await lignesRecap.first().locator(".tunnel-ligne-nom").innerText()).trim() === piece.produits.nom);
  const ligneRecap = vu ? (await lignesRecap.first().innerText()).replace(/\s+/g, " ").trim() : "";
  verifie(vu && ligneRecap.includes("Quantité : 1") && (await bascule.getAttribute("aria-expanded")) === "true",
    `« Commander » mène au tunnel : son récapitulatif, déplié, montre la pièce et sa quantité (« ${ligneRecap} »)`);
  await touche(p, bascule);
});

await etape("la commande, payée à la livraison", async () => {
  await confirmeNumero(p, TEL_CLIENTE);
  verifie((await p.locator(".tunnel-identite").innerText()).includes("Numéro confirmé"), `le numéro ${lisible(TEL_CLIENTE)} est confirmé par le code du SMS`);
  await remplitAdresse(p, { nom: "Rim Gharbi", adresse: "14 rue de Marseille", ville: "Tunis", gouvernorat: "Tunis" });
  await touche(p, p.locator(".tunnel-conditions input[type=checkbox]"));
  await touche(p, p.locator(".tunnel-bouton"));
  await p.waitForURL(/\/commande\/merci$/, { timeout: 15000 });
  await p.locator(".merci").waitFor();
  numeroCod = (await p.locator(".merci").innerText()).match(/SEL-\d{4}-\d{5}/)?.[0] ?? "";
  verifie(Boolean(numeroCod) && (await p.locator(".merci").innerText()).includes("Merci, Rim."), `« Merci, Rim. » : la commande ${numeroCod} est passée`);
  verifie((await p.locator("header .bouton-panier-compte").innerText().catch(() => "")).trim() === "0", "le panier s'est vidé");
  await capture(p, "cv-commande-merci");
});

/* ------------------------------------------------------------------ */
console.log("\n== 2. Une pièce épuisée : « Prévenez-moi de son retour » ==");
let epuisee = null;

await etape("la fiche d'une pièce épuisée propose de prévenir, le numéro est noté", async () => {
  // Une déclinaison à zéro, d'un produit en vitrine, sans arrivage annoncé (la fiche le dit : « Précommander » sinon).
  const candidates = await rest(`variantes?boutique_id=eq.${SELMA}&actif=is.true&stock=lte.0`
    + "&select=id,sku,options,produits!inner(slug,nom:nom_fr,publie)&produits.publie=is.true&order=sku.asc");
  candidates.sort((a, b) => (a.sku === "SEL03-GRI-XL" ? -1 : b.sku === "SEL03-GRI-XL" ? 1 : 0));
  for (const c of candidates.slice(0, 6)) {
    await p.goto(`${S}/produit/${c.produits.slug}`, { waitUntil: "networkidle" });
    await choisitDeclinaison(p, c.options);
    if (await attend(() => p.locator(".alerte-retour-ouvrir").isVisible(), 2000)) { epuisee = c; break; }
  }
  if (!epuisee) throw new Error("aucune pièce épuisée ne propose « Prévenez-moi de son retour »");
  note("INFO  ", `la pièce épuisée : ${epuisee.produits.nom} (${epuisee.sku})`);
  verifie((await p.locator(".achat").innerText().catch(() => "")).includes("Rupture") || (await p.locator("main").innerText()).includes("n'est pas disponible"),
    "la fiche dit que la déclinaison n'est pas disponible");
  await capture(p, "cv-alerte-fiche");
  await touche(p, p.locator(".alerte-retour-ouvrir"));
  const champ = p.locator(".alerte-retour input[type=tel]");
  verifie(await attend(() => champ.evaluate((e) => e === document.activeElement)), "le champ du téléphone s'ouvre, le curseur dedans");
  // Un numéro incomplet : dit tout de suite, rien ne part.
  let envois = 0;
  const compte = (r) => { if (r.method() === "POST" && r.url().endsWith("/alerte-retour")) envois++; };
  p.on("request", compte);
  await tape(p, "98 12");
  await touche(p, p.getByRole("button", { name: "Me prévenir" }));
  verifie((await p.locator(".alerte-retour .tunnel-alerte").innerText()).includes("un numéro tunisien en a huit") && envois === 0,
    "un numéro incomplet : refusé sous le champ, sans rien envoyer");
  await champ.fill("");
  await tape(p, lisible(TEL_ALERTE));
  const reponse = p.waitForResponse((r) => r.url().endsWith("/alerte-retour") && r.request().method() === "POST");
  await touche(p, p.getByRole("button", { name: "Me prévenir" }));
  const r = await reponse;
  p.off("request", compte);
  const notee = p.locator(".alerte-retour-notee");
  await notee.waitFor({ timeout: 5000 });
  verifie(r.status() === 200 && (await notee.innerText()).includes(`nous vous prévenons au ${lisible(TEL_ALERTE)} dès son retour`),
    `« C'est noté » : la réponse de la route (HTTP ${r.status()}) et la phrase à l'écran`);
  verifie(await notee.evaluate((e) => e === document.activeElement), "la réponse prend le focus (un lecteur d'écran la lit)");
  const enBase = await rest(`alertes_retour?boutique_id=eq.${SELMA}&variante_id=eq.${epuisee.id}&telephone=eq.%2B216${TEL_ALERTE}&select=statut,email`);
  verifie(enBase.length === 1 && enBase[0].statut === "attend" && enBase[0].email === null, `en base : une demande, en attente du retour (${JSON.stringify(enBase)})`);
  await capture(p, "cv-alerte-notee");
});

await etape("redemandé plus tard : « déjà noté », rien de plus en base", async () => {
  await p.reload({ waitUntil: "networkidle" });
  await choisitDeclinaison(p, epuisee.options);
  await touche(p, p.locator(".alerte-retour-ouvrir"));
  await tape(p, TEL_ALERTE);
  await touche(p, p.getByRole("button", { name: "Me prévenir" }));
  const notee = p.locator(".alerte-retour-notee");
  await notee.waitFor({ timeout: 5000 });
  verifie((await notee.innerText()).includes(`C'est déjà noté pour ${lisible(TEL_ALERTE)}`), `« ${(await notee.innerText()).trim()} »`);
  const enBase = await rest(`alertes_retour?boutique_id=eq.${SELMA}&variante_id=eq.${epuisee.id}&telephone=eq.%2B216${TEL_ALERTE}&select=id`);
  verifie(enBase.length === 1, "toujours une seule demande en base");
});

await etape("la route refuse ce que le formulaire ne laisserait pas passer", async () => {
  const poste = (corps) => brut(HOTE, "POST", "/alerte-retour", { entetes: { "content-type": "application/json", origin: S }, corps: JSON.stringify(corps) });
  let r = await poste({ variante_id: piece.id, telephone: TEL_ALERTE });
  verifie(r.status === 422 && json(r)?.raison === "disponible" && /Bonne nouvelle/.test(json(r)?.message ?? ""),
    `une pièce en stock : « ${json(r)?.message} » (HTTP ${r.status})`);
  r = await poste({ variante_id: epuisee.id, telephone: "12 345 678" });
  verifie(r.status === 422 && json(r)?.raison === "telephone", `un numéro qui n'est pas tunisien : « ${json(r)?.message} »`);
  r = await poste({ variante_id: "pas-une-piece", telephone: TEL_ALERTE });
  verifie(r.status === 422 && json(r)?.raison === "variante", `une pièce inconnue : « ${json(r)?.message} »`);
  r = await poste({ variante_id: epuisee.id });
  verifie(r.status === 422 && json(r)?.raison === "contact", `ni téléphone ni e-mail : « ${json(r)?.message} »`);
  // La route pose « private, no-store » ; vinext remplace l'en-tête de cache de toute route par un
  // « no-store » plus strict (défaut n° 2, vérifié en 6 et 8) : ici, rien à vérifier qui puisse échouer.
  note("INFO  ", `en-tête de cache de la réponse (le contact d'une personne) : ${r.entetes["cache-control"]}`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 3. La commande livrée : l'avis, avec une photo ==");

await etape("l'équipe confirme, expédie, livre la commande", async () => {
  // Les gestes du backoffice, par l'API de la boutique (le backoffice a son propre parcours).
  const [commande] = await rest(`commandes?boutique_id=eq.${SELMA}&numero=eq.${numeroCod}&select=id`);
  if (!commande) throw new Error(`commande ${numeroCod} introuvable`);
  await rest("confirmations", "POST", { boutique_id: SELMA, commande_id: commande.id, canal: "appel", resultat: "confirmee" });
  for (const etat of [{ statut: "confirmee" }, { statut: "expediee", transporteur: "Aramex", numero_suivi: `TN${horloge}` }, { statut: "livree", statut_paiement: "paye" }]) {
    await rest(`commandes?id=eq.${commande.id}`, "PATCH", etat);
  }
  const [relue] = await rest(`commandes?id=eq.${commande.id}&select=statut`);
  verifie(relue?.statut === "livree", `${numeroCod} est livrée`);
});

await etape("« Donner mon avis », une photo du téléphone jointe : réduite, envoyée, rangée", async () => {
  await p.goto(`${S}/compte#commandes`, { waitUntil: "networkidle" });
  const bloc = p.locator(".compte-carte", { hasText: numeroCod }).locator(".avis-commande");
  await bloc.waitFor({ timeout: 10000 });
  await touche(p, bloc.getByRole("button", { name: "Donner mon avis" }).first());
  const f = bloc.locator(".avis-formulaire");
  await touche(p, f.locator(".avis-saisie-etoiles label").nth(4));
  await touche(p, f.getByLabel(/Votre avis/));
  await tape(p, "Bien coupée, la matière est belle.");
  // Une photo de téléphone, lourde ; le navigateur la réduit avant l'envoi.
  const lourde = await p.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 2000; c.height = 1500;
    const g = c.getContext("2d");
    for (let i = 0; i < 2000; i += 4) { g.fillStyle = `hsl(${200 + (i % 29)}, 45%, ${40 + (i % 13)}%)`; g.fillRect(i, 0, 4, 1500); }
    const b = await new Promise((r) => c.toBlob(r, "image/png"));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  await f.locator("input[type=file]").setInputFiles({ name: "IMG_5120.png", mimeType: "image/png", buffer: Buffer.from(lourde) });
  await f.locator(".avis-depot-apercu").waitFor({ timeout: 5000 });
  verifie(await f.locator(".avis-depot-apercu").count() === 1, "la photo choisie se voit avant l'envoi");
  await capture(p, "cv-avis-photo-choisie");
  const envoi = p.waitForResponse((r) => r.url().endsWith("/compte/avis/photos") && r.request().method() === "POST", { timeout: 20000 });
  await touche(p, f.getByRole("button", { name: "Publier mon avis" }));
  const r = await envoi;
  const corps = await r.json().catch(() => null);
  verifie(r.status() === 200 && corps?.passees === 1 && corps?.erreur === null, `la route des photos répond : ${JSON.stringify(corps)}`);
  await bloc.locator(".avis-merci").waitFor({ timeout: 15000 });
  verifie((await bloc.locator(".avis-merci").innerText()).includes("Avec 1 photo."), "« Merci ! … Avec 1 photo. »");
  const [commande] = await rest(`commandes?boutique_id=eq.${SELMA}&numero=eq.${numeroCod}&select=id`);
  const photos = await rest(`avis_photos?boutique_id=eq.${SELMA}&select=chemin,largeur,hauteur,avis!inner(commande_id)&avis.commande_id=eq.${commande.id}`);
  verifie(photos.length === 1 && /^maison-selma\/avis\/[0-9a-f-]{36}\/[a-z0-9]{12}\.(webp|jpg|png)$/.test(photos[0].chemin) && photos[0].largeur <= 1600,
    `en base : rangée sous le dossier de l'avis, réduite (${photos[0]?.chemin} ${photos[0]?.largeur}×${photos[0]?.hauteur})`);
  const fichier = await fetch(`${FICHIERS}/${photos[0]?.chemin}`);
  const poids = (await fichier.arrayBuffer()).byteLength;
  verifie(fichier.ok && poids < lourde.length, `le fichier est déposé, plus léger que l'original (${poids} octets contre ${lourde.length})`);
  await capture(p, "cv-avis-merci");
});

await etape("la route des photos refuse un envoi sans session, ou venu d'ailleurs", async () => {
  const limite = `----essai${SUFFIXE}`;
  const corps = `--${limite}\r\nContent-Disposition: form-data; name="avis_id"\r\n\r\n00000000-0000-4000-8000-000000000000\r\n--${limite}--\r\n`;
  const entetes = { "content-type": `multipart/form-data; boundary=${limite}` };
  let r = await brut(HOTE, "POST", "/compte/avis/photos", { entetes: { ...entetes, origin: S }, corps });
  verifie(r.status === 401 && json(r)?.erreur === "Reconnectez-vous pour joindre vos photos.", `sans session : « ${json(r)?.erreur} » (HTTP ${r.status})`);
  r = await brut(HOTE, "POST", "/compte/avis/photos", { entetes: { ...entetes, origin: "https://ailleurs.example" }, corps });
  verifie(r.status === 403 && json(r)?.erreur === "Origine refusée.", `posté depuis un autre site : « ${json(r)?.erreur} » (HTTP ${r.status})`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 4. La propriétaire branche Konnect et allume le paiement en ligne ==");
let proprietaireId = null;
let adminId = null;
const equipe = await navigateur.newContext({ viewport: { width: 1366, height: 860 }, locale: "fr-FR" });
const g = await equipe.newPage();
t.espion(g, "proprietaire");
const carteKonnect = g.locator("section:has(#t-konnect)");
const moyens = g.locator("section:has(#t-paiement)");
let konnectBranche = false;
let konnectAllume = false;
let moduleAllume = false;

await etape("une propriétaire de plus pour Selma, et sa première connexion", async () => {
  const compte = await gotrue("POST", "/admin/users", { email: PROPRIETAIRE, password: MDP, email_confirm: true });
  proprietaireId = compte.id;
  sql(`insert into plateforme.membres (boutique_id, user_id, role) values ('${SELMA}', '${proprietaireId}', 'proprietaire')`);
  await g.goto(C + "/connexion", { waitUntil: "networkidle" });
  await clic(g, g.locator("#email")); await tape(g, PROPRIETAIRE);
  await clic(g, g.locator("#mot_de_passe")); await tape(g, MDP);
  await g.keyboard.press("Enter");
  await g.waitForURL(/double-authentification/, { timeout: 15000 });
  const secret = (await g.locator("[data-secret-totp]").textContent()).trim();
  await clic(g, g.locator("#code"));
  await tape(g, totp(secret));
  await g.keyboard.press("Enter");
  await entre(g, "maison-selma");
  verifie(new URL(g.url()).pathname === "/gestion/maison-selma", "elle entre dans le backoffice de Maison Selma");
});

await etape("SkanEcom allume le paiement en ligne pour Selma ; elle branche son compte Konnect", async () => {
  // L'administrateur de la plateforme (jeu de démo), lu en base : une liste paginée de comptes peut le manquer.
  adminId = sql("select id from auth.users where email = 'admin@skanecom.test'");
  if (!/^[0-9a-f-]{36}$/.test(adminId)) throw new Error("admin@skanecom.test introuvable dans auth.users");
  if (!depart.module) {
    await rpc("console_changer_module", { p_acteur: adminId, p_boutique_id: SELMA, p_module: "paiement_en_ligne", p_actif: true });
    moduleAllume = true;
  }
  await g.goto(`${C}/gestion/maison-selma/reglages/paiement`, { waitUntil: "networkidle" });
  if (!depart.compteKonnect) {
    verifie(await moyens.getByLabel("Paiement en ligne (Konnect), compte à brancher").isDisabled(), "sans compte, l'interrupteur du paiement en ligne reste grisé");
    await clic(g, carteKonnect.getByLabel("Identifiant du portefeuille"));
    await tape(g, "6a8b31c0d2e4f60718293a4b");
    await clic(g, carteKonnect.getByLabel("Clé d'API"));
    await tape(g, `sk_essai_selma_${SUFFIXE}`);
    await t.envoie(g, carteKonnect.getByRole("button", { name: "Brancher mon compte Konnect" }));
    verifie(await attend(async () => (await carteKonnect.innerText()).includes("Compte Konnect branché, en mode essai")), "le compte est branché, en mode essai");
    konnectBranche = true;
  }
  const inter = moyens.getByRole("checkbox", { name: /Paiement en ligne \(Konnect\)/ });
  if (!(await inter.isChecked())) {
    await clic(g, inter);
    await t.envoie(g, moyens.getByRole("button", { name: "Enregistrer" }));
    konnectAllume = true;
  }
  await g.reload({ waitUntil: "networkidle" });
  verifie(await moyens.getByRole("checkbox", { name: /Paiement en ligne \(Konnect\)/ }).isChecked() && await moyens.getByLabel("Paiement à la livraison").isChecked(),
    "enregistré : le paiement en ligne est allumé, à côté du paiement à la livraison");
  await capture(g, "cv-konnect-branche");
});

/* ------------------------------------------------------------------ */
console.log("\n== 5. La cliente paie en ligne ; Konnect prévient la boutique ==");

await etape("une seconde commande, « Payer en ligne » : la page de paiement de Konnect", async () => {
  const autre = await pieceEnStock();
  await p.goto(`${S}/produit/${autre.produits.slug}`, { waitUntil: "networkidle" });
  verifie((await p.locator("main").innerText()).includes("Ou en ligne, par carte"), "la fiche dit maintenant les deux moyens de payer");
  await choisitDeclinaison(p, autre.options);
  await touche(p, p.locator(".achat .btn-ajout"));
  await p.locator(".confirmation-ajout").waitFor({ timeout: 5000 });
  await p.goto(`${S}/commande`, { waitUntil: "networkidle" });
  await p.locator(".tunnel-identite").waitFor({ timeout: 10000 });
  verifie((await p.locator(".tunnel-identite").innerText()).includes("Numéro confirmé"), "connectée depuis la première commande : le numéro est déjà confirmé");
  await remplitAdresse(p, { nom: "Rim Gharbi", adresse: "14 rue de Marseille", ville: "Tunis", gouvernorat: "Tunis" });
  await touche(p, p.getByText("Payer en ligne", { exact: true }));
  verifie((await p.locator(".tunnel-mode:has(input:checked)").innerText()).includes("Payer en ligne"), "« Payer en ligne » est choisi");
  await touche(p, p.locator(".tunnel-conditions input[type=checkbox]"));
  const bouton = p.locator("button.tunnel-bouton");
  verifie((await bouton.innerText()).includes("Confirmer et payer en ligne"), "le bouton dit ce qui va se passer");
  await capture(p, "cv-konnect-tunnel");
  await touche(p, bouton);
  await p.waitForURL(/\/konnect-dev\/payer\//, { timeout: 15000 });
  // La commande et son montant, lus en base par la référence du paiement (celle de l'adresse).
  const [numero = "", total = "", montant = ""] = sql(`select c.numero || '|' || c.total_millimes || '|' || p.montant_millimes
    from plateforme.paiements p join public.commandes c on c.id = p.commande_id where p.reference = '${reference().replace(/'/g, "")}'`).split("|");
  const libelle = (await p.locator(".commande").innerText()).trim();
  const affiche = (await p.locator(".montant").innerText()).replace(/\D/g, "");
  verifie(/^SEL-\d{4}-\d{5}$/.test(numero) && libelle === `Commande ${numero} — Maison Selma` && total === montant && affiche === total,
    `la page de paiement de Konnect (simulée) : « ${libelle} », ${(Number(total) / 1000).toFixed(3).replace(".", ",")} TND, le total de la commande en base`);
  await capture(p, "cv-konnect-page-paiement");
});

function reference() { return p.url().match(/\/konnect-dev\/payer\/([\w-]+)/)?.[1] ?? ""; }
const appelKonnect = (ref) => brut(HOTE, "GET", `/paiement/konnect${ref === null ? "" : `?payment_ref=${encodeURIComponent(ref)}`}`);
let refPaiement = "";
let numeroKonnect = "";

await etape("Konnect prévient avant le paiement : la boutique relit, le paiement attend", async () => {
  refPaiement = reference();
  if (!refPaiement) throw new Error(`pas de référence de paiement dans ${p.url()}`);
  const r = await appelKonnect(refPaiement);
  verifie(r.status === 200 && json(r)?.ok === true && json(r)?.statut === "en_attente", `l'appel de Konnect est reçu : ${r.texte} (HTTP ${r.status})`);
  const ligne = sql(`select p.statut || '|' || c.numero || '|' || c.statut_paiement from plateforme.paiements p join public.commandes c on c.id = p.commande_id where p.reference = '${refPaiement}'`);
  numeroKonnect = ligne.split("|")[1] ?? "";
  verifie(ligne.startsWith("en_attente|") && ligne.endsWith("|en_attente"), `en base : le paiement de ${numeroKonnect} attend (${ligne})`);
});

await etape("la carte acceptée : payée, et Konnect prévient de nouveau", async () => {
  await p.getByLabel("Nom sur la carte").fill("RIM GHARBI");
  await p.getByLabel("Numéro de carte").fill("4242 4242 4242 4242");
  await p.getByLabel("Expiration").fill("12/29");
  await p.getByLabel("Code de sécurité").fill("123");
  await touche(p, p.getByRole("button", { name: /^Payer \d/ }));
  await p.waitForURL(/\/commande\/merci\?paiement=retour/, { timeout: 15000 });
  await p.locator(".merci-paiement").waitFor({ timeout: 10000 });
  verifie((await p.locator(".merci-paiement").innerText()).includes("est reçu"), "de retour sur la vitrine : « Votre paiement … est reçu »");
  await capture(p, "cv-konnect-paye");
  const r = await appelKonnect(refPaiement);
  verifie(r.status === 200 && json(r)?.statut === "paye", `l'appel de Konnect après paiement : ${r.texte}`);
  const avant = sql(`select statut || '|' || paye_le from plateforme.paiements where reference = '${refPaiement}'`);
  const deux = await appelKonnect(refPaiement);
  const apres = sql(`select statut || '|' || paye_le from plateforme.paiements where reference = '${refPaiement}'`);
  verifie(deux.status === 200 && json(deux)?.statut === "paye" && avant === apres && avant.startsWith("paye|"),
    `le même appel reçu deux fois ne change rien de plus (payé le ${avant.split("|")[1]})`);
  const [c] = await rest(`commandes?boutique_id=eq.${SELMA}&numero=eq.${numeroKonnect}&select=mode_paiement,statut_paiement`);
  verifie(c?.mode_paiement === "konnect" && c?.statut_paiement === "paye", `en base : ${numeroKonnect} payée en ligne`);
});

await etape("un appel sans référence, ou d'un paiement inconnu, n'est pas pris", async () => {
  let r = await appelKonnect("inconnue000000000000");
  verifie(r.status === 404 && r.texte === "Paiement inconnu", `une référence inconnue : « ${r.texte} » (HTTP ${r.status})`);
  r = await appelKonnect(null);
  verifie(r.status === 404 && r.texte === "Inconnu", `sans référence : « ${r.texte} » (HTTP ${r.status})`);
  r = await appelKonnect("../../rest");
  verifie(r.status === 404, `une référence qui n'en est pas une : refusée (HTTP ${r.status})`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 6. L'icône d'onglet, la vitrine installable ; puis tout remis comme avant ==");
const ligneImage = (e) => g.locator(`.im-ligne[data-emplacement="${e}"]`);
/* Un geste sur une image de la marque, puis la réponse de sa ligne (comme parcours-console.mjs). */
async function gesteImage(e, faire) {
  const l = ligneImage(e);
  const avant = (await l.locator(".im-message").count()) ? await l.locator(".im-message").innerText() : "";
  await faire(l);
  await g.waitForFunction(([sel, avant]) => {
    const el = document.querySelector(sel);
    const m = el?.querySelector(".im-message");
    return el && !el.hasAttribute("data-occupe") && m && m.textContent.trim() !== avant.trim();
  }, [`.im-ligne[data-emplacement="${e}"]`, avant], { timeout: 20_000 });
  return (await l.locator(".im-message").innerText()).trim();
}
async function ouvreApparence() {
  await g.goto(`${C}/gestion/maison-selma/apparence`, { waitUntil: "networkidle" });
  const onglet = g.locator("#ap-onglet-cadre");
  if ((await onglet.getAttribute("aria-selected")) !== "true") await clic(g, onglet);
  await ligneImage("favicon").waitFor({ timeout: 10000 });
}
async function reglageInstallable(allume) {
  await g.goto(`${C}/gestion/maison-selma/reglages/vitrine`, { waitUntil: "networkidle" });
  const formulaire = g.locator("form:has(input[name='vitrine.installable'])");
  const caseInstallable = formulaire.locator("input[type=checkbox][name='vitrine.installable']");
  if ((await caseInstallable.isChecked()) !== allume) {
    await clic(g, formulaire.locator("label:has(input[name='vitrine.installable'])"));
    await t.envoie(g, formulaire.getByRole("button", { name: "Enregistrer" }));
  }
  await g.reload({ waitUntil: "networkidle" });
  return g.locator("form:has(input[name='vitrine.installable']) input[type=checkbox][name='vitrine.installable']").isChecked();
}
let iconePosee = null;
let installableAllume = false;

await etape("sans icône d'onglet ni réglage : pas d'icône, pas de manifeste", async () => {
  if (depart.favicon) { note("INFO  ", `Selma a déjà une icône (${depart.favicon}) : l'état « sans icône » n'est pas rejouable ici`); return; }
  const icone = await brut(HOTE, "GET", "/favicon.ico");
  verifie(icone.status === 204 && icone.octets.length === 0, `/favicon.ico : « pas de contenu » (HTTP ${icone.status}), le navigateur n'insiste pas`);
  const manifeste = await brut(HOTE, "GET", "/manifest.webmanifest");
  verifie(manifeste.status === 404, `/manifest.webmanifest : absent (HTTP ${manifeste.status}), le navigateur ne propose pas d'installer`);
});

await etape("l'icône d'onglet, posée dans l'éditeur de la vitrine : /favicon.ico y mène", async () => {
  await ouvreApparence();
  if (!depart.favicon) {
    const png = Buffer.from(await g.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 320; c.height = 320;
      const x = c.getContext("2d");
      x.fillStyle = "#b5543a"; x.fillRect(0, 0, 320, 320);
      x.fillStyle = "#f6efe6"; x.font = "bold 200px serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("S", 160, 172);
      const b = await new Promise((r) => c.toBlob(r, "image/png"));
      return Array.from(new Uint8Array(await b.arrayBuffer()));
    }));
    const m = await gesteImage("favicon", (l) => l.locator('input[type="file"]').setInputFiles({ name: "icone-selma.png", mimeType: "image/png", buffer: png }));
    verifie(m === "Icône enregistrée.", `l'éditeur répond « ${m} »`);
    const [theme] = await rest(`themes?boutique_id=eq.${SELMA}&select=favicon_chemin`);
    iconePosee = theme?.favicon_chemin ?? null;
    verifie(/^maison-selma\/marque\/favicon-[a-z0-9]+\.png$/.test(iconePosee ?? ""), `en base : l'icône du thème (${iconePosee})`);
    await capture(g, "cv-apparence-icone");
  }
  const attendu = iconePosee ?? depart.favicon;
  const r = await brut(HOTE, "GET", "/favicon.ico");
  verifie(r.status === 302 && r.entetes.location === `${FICHIERS}/${attendu}`, `/favicon.ico renvoie vers l'icône de la boutique (HTTP ${r.status} → ${r.entetes.location})`);
  verifie(r.entetes["cache-control"] === "public, max-age=3600",
    `ce renvoi se garde une heure, comme le pose la route (cache-control : ${r.entetes["cache-control"]})`);
  const fichier = await fetch(r.entetes.location ?? "about:blank").catch(() => null);
  const octets = fichier?.ok ? Buffer.from(await fichier.arrayBuffer()) : Buffer.alloc(0);
  verifie(fichier?.ok && (taillePng(octets)?.join("×") === "256×256" || /\.svg$/.test(attendu)), `l'icône se charge : ${taillePng(octets)?.join(" × ") ?? "SVG"} px`);
  const vitrine = await equipe.newPage();
  await vitrine.goto(`${S}/mentions-legales`, { waitUntil: "networkidle" });
  const lien = await vitrine.locator('link[rel="icon"]').first().getAttribute("href").catch(() => null);
  verifie((lien ?? "").includes(attendu), `la vitrine déclare la même icône d'onglet (${lien})`);
  await vitrine.close();
});

await etape("« Installable sur le téléphone » : le manifeste de Selma", async () => {
  if (!depart.installable) {
    installableAllume = await reglageInstallable(true);
    verifie(installableAllume, "Réglages → Vitrine : « Installable sur le téléphone » est allumé, enregistré");
    await capture(g, "cv-reglage-installable");
  }
  const r = await brut(HOTE, "GET", "/manifest.webmanifest");
  const m = json(r);
  const icone = iconePosee ?? depart.favicon;
  verifie(r.status === 200 && (r.entetes["content-type"] ?? "").startsWith("application/manifest+json"), `le manifeste est servi (HTTP ${r.status}, ${r.entetes["content-type"]})`);
  verifie(r.entetes["cache-control"] === "public, max-age=300",
    `il se garde cinq minutes, comme le pose la route (cache-control : ${r.entetes["cache-control"]})`);
  verifie(m?.name === "Maison Selma" && m?.short_name === "Maison Selma" && m?.start_url === "/" && m?.scope === "/" && m?.display === "standalone" && m?.lang === "fr",
    `son nom, son départ, plein écran : ${JSON.stringify({ name: m?.name, short_name: m?.short_name, start_url: m?.start_url, display: m?.display })}`);
  verifie(m?.icons?.length === 1 && m.icons[0].src === `${FICHIERS}/${icone}` && m.icons[0].sizes === (/\.svg$/i.test(icone ?? "") ? "any" : "256x256"),
    `son icône, celle de l'onglet (${m?.icons?.[0]?.src}, ${m?.icons?.[0]?.sizes})`);
  verifie(/^#[0-9a-f]{3,8}$/i.test(m?.theme_color ?? "") && m?.theme_color === m?.background_color, `ses couleurs, le fond de la vitrine (${m?.theme_color})`);
  const tel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
  const v = await tel.newPage();
  await v.goto(`${S}/`, { waitUntil: "networkidle" });
  verifie(await v.locator('link[rel="manifest"]').getAttribute("href") === "/manifest.webmanifest", "l'accueil de la vitrine annonce son manifeste au téléphone");
  verifie(await v.locator('meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"]').count() > 0, "et le plein écran pour Safari");
  await capture(v, "cv-vitrine-installable");
  await tel.close();
});

await etape("tout est remis comme avant : réglage coupé, icône retirée", async () => {
  if (installableAllume) verifie(!(await reglageInstallable(false)), "« Installable sur le téléphone » est coupé de nouveau");
  if (iconePosee) {
    await ouvreApparence();
    const m = await gesteImage("favicon", (l) => l.getByRole("button", { name: /Retirer/ }).click());
    verifie(m === "Icône d'onglet retirée.", `l'éditeur répond « ${m} »`);
    verifie((await fetch(`${FICHIERS}/${iconePosee}`)).status === 404, "son fichier quitte le dépôt");
  }
  if (!depart.favicon) {
    const r = await brut(HOTE, "GET", "/favicon.ico");
    verifie(r.status === 204, `/favicon.ico : de nouveau « pas de contenu » (HTTP ${r.status})`);
  }
  if (!depart.installable) {
    const r = await brut(HOTE, "GET", "/manifest.webmanifest");
    verifie(r.status === 404, `/manifest.webmanifest : de nouveau absent (HTTP ${r.status})`);
  }
});

await etape("Konnect retiré, le paiement à la livraison seul", async () => {
  if (!konnectBranche && !konnectAllume && !moduleAllume) return;
  await g.goto(`${C}/gestion/maison-selma/reglages/paiement`, { waitUntil: "networkidle" });
  const enLigne = moyens.getByRole("checkbox", { name: /Paiement en ligne/ });
  if (konnectBranche) {
    // « Retirer le compte » remet aussi l'interrupteur à son défaut (migrations/…_konnect.sql).
    await t.clic(g, carteKonnect.getByRole("button", { name: "Retirer le compte" }));
    await t.envoie(g, g.getByRole("button", { name: "Oui, retirer le compte" }));
    verifie(await attend(async () => (await carteKonnect.innerText()).includes("Compte Konnect retiré")), "« Retirer le compte » : la carte dit que le compte est retiré");
  } else if (konnectAllume) {
    // Le compte était là avant le parcours : il reste, seul l'interrupteur allumé ici est coupé.
    if (await enLigne.isChecked()) {
      await clic(g, enLigne);
      await t.envoie(g, moyens.getByRole("button", { name: "Enregistrer" }));
    }
    await g.reload({ waitUntil: "networkidle" });
    verifie(!(await enLigne.isChecked()), "le compte Konnect d'avant reste branché, l'interrupteur du paiement en ligne est coupé de nouveau");
  }
  if (moduleAllume) await rpc("console_changer_module", { p_acteur: adminId, p_boutique_id: SELMA, p_module: "paiement_en_ligne", p_actif: false });
  await g.reload({ waitUntil: "networkidle" });
  verifie(await moyens.getByLabel("Paiement à la livraison").isChecked() && !(await enLigne.isChecked()) && (!konnectBranche || await enLigne.isDisabled()),
    "le paiement à la livraison reste allumé, le paiement en ligne n'est plus proposé");
  // Relu en base : Selma comme au départ (module, compte, interrupteur).
  const [reglage] = await rest(`reglages?boutique_id=eq.${SELMA}&cle=eq.paiement.konnect_actif&select=valeur`);
  const apres = {
    module: sql(`select count(*) from plateforme.modules_actifs where boutique_id = '${SELMA}' and module = 'paiement_en_ligne' and actif`) !== "0",
    compteKonnect: sql(`select count(*) from plateforme.konnect_comptes where boutique_id = '${SELMA}'`) !== "0",
    konnectActif: reglage?.valeur === true,
  };
  verifie(apres.module === depart.module && apres.compteKonnect === depart.compteKonnect && apres.konnectActif === depart.konnectActif,
    `en base, comme au départ : paiement en ligne ${apres.module}, compte Konnect ${apres.compteKonnect}, interrupteur ${apres.konnectActif}`);
  const nom = piece?.produits.nom ?? "";
  const fiche = await brut(HOTE, "GET", `/produit/${piece?.produits.slug ?? "robe-midi-jersey"}`);
  const texte = fiche.texte.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&");
  verifie(fiche.status === 200 && Boolean(nom) && texte.includes(nom) && !texte.includes("Ou en ligne, par carte"),
    `la fiche de ${nom || "la pièce"} répond (HTTP ${fiche.status}) et ne parle plus de payer par carte`);
});

await etape("le stock des deux pièces vendues est remis (une correction tracée)", async () => {
  // Les ventes de ce parcours, lues au journal du stock (le mouvement « vente » de chaque commande) :
  // d'autres parcours peuvent vendre les mêmes pièces en même temps, on ne rend que les nôtres.
  const numeros = [numeroCod, numeroKonnect].filter(Boolean);
  if (numeros.length === 0) return;
  const liste = numeros.map((n) => `'${n.replace(/'/g, "")}'`).join(",");
  const ventes = sql(`select m.variante_id || '|' || sum(m.delta) from public.stock_mouvements m join public.commandes c on c.id = m.commande_id
    where c.boutique_id = '${SELMA}' and c.numero in (${liste}) and m.motif = 'vente' group by m.variante_id`)
    .split("\n").filter(Boolean).map((l) => l.split("|")).map(([id, delta]) => [id, -Number(delta)]);
  const commentaire = `Parcours d'essai ${SUFFIXE} : les ventes ${numeros.join(" et ")} sont remises`;
  for (const [id, quantite] of ventes) {
    if (quantite > 0) await rpc("mouvement_stock", { p_boutique_id: SELMA, p_variante_id: id, p_delta: quantite, p_motif: "correction", p_commentaire: commentaire });
  }
  const rendu = Number(sql(`select coalesce(sum(delta), 0) from public.stock_mouvements
    where boutique_id = '${SELMA}' and motif = 'correction' and commentaire = '${commentaire.replace(/'/g, "''")}'`));
  const vendu = ventes.reduce((s, [, q]) => s + q, 0);
  verifie(vendu === numeros.length && rendu === vendu,
    `vendues par ${numeros.join(" et ")} : ${vendu} pièces ; remises au stock par une correction du journal : ${rendu}`);
});

await cliente.close();

/* ------------------------------------------------------------------ */
console.log("\n== 7. Le catalogue sans JavaScript : « Filtrer », les filtres et le tri passent par /filtrer ==");
{
  const ctx = await navigateur.newContext({ viewport: { width: 1366, height: 900 }, locale: "fr-FR", javaScriptEnabled: false });
  const page = await ctx.newPage();
  t.espion(page, "sans-javascript");
  const Q = t.adresse("quincaillerie.localhost");
  const prix = async () => (await page.locator(".ed-carte-prix, .prix-carte").allInnerTexts().catch(() => []))
    .map((x) => Number(x.replace(/[^\d,]/g, "").split(",")[0])).filter((n) => Number.isFinite(n) && n > 0);
  const croissants = (montants) => montants.every((m, i) => i === 0 || m >= montants[i - 1]);
  const modeles = async (pg = page) => Number((await pg.locator(".listing-outils").innerText()).match(/(\d+)\s+modèles?/)?.[1] ?? Number.NaN);
  const selecteurCase = (nom, valeur) => `input[name="${nom}"][value="${valeur.replace(/"/g, '\\"')}"]`;
  // Dans la feuille, le pied (« Voir les résultats ») reste collé en bas : on fait défiler la case
  // jusqu'au milieu, comme un doigt ou une molette, pour ne pas viser sous le pied.
  const auMilieu = (loc) => loc.evaluate((e) => e.scrollIntoView({ block: "center" }));
  /* « Trier » sans script (le bouton de <noscript>) : le formulaire du tri part vers /filtrer, qui redirige. */
  async function trie(valeur, adresse) {
    const tri = page.locator("form:has(select#tri)");
    await tri.locator("select#tri").selectOption(valeur);
    const envoi = page.waitForRequest((r) => new URL(r.url()).pathname === "/filtrer");
    await clic(page, tri.getByRole("button", { name: "Trier" }));
    const q = new URL((await envoi).url()).searchParams;
    await page.waitForURL(adresse, { timeout: 10000 });
    await page.waitForLoadState("networkidle");
    return q;
  }

  await etape("Maison Selma sans script : le tri passe par /filtrer", async () => {
    await page.goto(`${S}/catalogue`, { waitUntil: "networkidle" });
    const total = await modeles();
    const q = await trie("prix-asc", /\/catalogue\/tri=prix-asc$/);
    verifie(q.get("base") === "/catalogue" && q.get("tri") === "prix-asc", `« Trier » envoie le formulaire du tri à /filtrer (${[...q].map(([k, v]) => `${k}=${v}`).join("&")})`);
    const montants = await prix();
    verifie(await modeles() === total && montants.length > 1 && croissants(montants),
      `la liste revient triée, à son adresse canonique, les ${total} modèles (${montants.slice(0, 5).join(", ")}…)`);
    await capture(page, "cv-selma-tri-sans-script");
  });

  await etape("Maison Selma sans script : « Filtrer » ouvre les filtres, cochés puis appliqués par /filtrer", async () => {
    // Le gabarit éditorial range ses filtres dans un tiroir que seul un script ouvre ; sans script,
    // « Filtrer » ouvre le même formulaire, que la page porte dans un <noscript> (popover HTML, Listing.tsx).
    if (!/\/catalogue\/tri=prix-asc$/.test(page.url())) await page.goto(`${S}/catalogue/tri=prix-asc`, { waitUntil: "networkidle" });
    const total = await modeles();
    const filtrer = page.locator("button.btn-filtrer");
    const feuille = page.locator("#filtres-sans-script");
    verifie(await filtrer.isVisible() && !(await feuille.isVisible()), "« Filtrer » est là, ses filtres repliés");
    await clic(page, filtrer);
    const form = feuille.locator("form.filtres-form[action='/filtrer']");
    const ouverte = await attend(() => feuille.isVisible(), 3000);
    // Sa glissée d'entrée finie, elle tient au bord droit de l'écran, son bouton d'envoi visible.
    await attend(() => feuille.evaluate((e) => e.getAnimations().every((a) => a.playState !== "running")), 3000);
    const droite = await feuille.evaluate((e) => Math.round(e.getBoundingClientRect().right));
    const cases = await form.locator("input[type=checkbox]:not([disabled])").count();
    verifie(ouverte && (await feuille.locator("h2").innerText()).trim() === "Filtres" && cases > 0 && droite === 1366
      && await form.getByRole("button", { name: "Voir les résultats" }).isVisible(),
      `sans script, « Filtrer » ouvre la feuille « Filtres » au bord droit : ${cases} cases à cocher, « Voir les résultats » en bas`);
    const tailles = await form.locator("input[type=checkbox][name='a.taille']:not([disabled])").evaluateAll((l) => l.map((e) => e.value));
    const taille = tailles.includes("M") ? "M" : tailles.find((v) => /^[A-Za-z0-9]+$/.test(v));
    if (!taille) throw new Error(`aucune taille à cocher (${tailles.join(", ")})`);
    const caseTaille = form.locator(selecteurCase("a.taille", taille));
    for (const label of [form.locator(`label:has(${selecteurCase("a.taille", taille)})`), form.locator("label.opt:has(input[name='stock'])")]) {
      await auMilieu(label);
      await clic(page, label);
    }
    verifie(await caseTaille.isChecked() && await form.locator("input[name='stock']").isChecked(), `deux cases cochées : la taille « ${taille} » et « En stock seulement »`);
    await capture(page, "cv-selma-filtres-sans-script");
    const envoi = page.waitForRequest((r) => new URL(r.url()).pathname === "/filtrer");
    await clic(page, form.getByRole("button", { name: "Voir les résultats" }));
    const q = new URL((await envoi).url()).searchParams;
    verifie(q.get("base") === "/catalogue" && q.getAll("a.taille").join() === taille && q.get("stock") === "1" && q.get("tri") === "prix-asc",
      `« Voir les résultats » envoie les filtres à /filtrer, le tri avec (${[...q].map(([k, v]) => `${k}=${v}`).join("&")})`);
    const attendue = `/catalogue/taille=${taille}/stock/tri=prix-asc`;
    await page.waitForURL((u) => u.pathname === attendue, { timeout: 10000 });
    await page.waitForLoadState("networkidle");
    const filtres = await modeles();
    const montants = await prix();
    verifie(filtres > 0 && filtres < total && montants.length > 0 && croissants(montants),
      `la liste revient filtrée et toujours triée, à son adresse canonique ${attendue} (${total} modèles → ${filtres})`);
    await clic(page, filtrer);
    verifie(await attend(() => feuille.isVisible(), 3000) && await caseTaille.isChecked() && await form.locator("input[name='stock']").isChecked(),
      "rouverte, la feuille garde les deux cases cochées");
    await capture(page, "cv-selma-filtres-appliques");
    await clic(page, form.getByRole("link", { name: "Tout effacer" }));
    await page.waitForURL((u) => u.pathname === "/catalogue", { timeout: 10000 });
    await page.waitForLoadState("networkidle");
    verifie(await modeles() === total, `« Tout effacer » ramène tout le catalogue (${total} modèles)`);
  });
  await ctx.close();

  // Le gabarit technique, sans script (Quincaillerie du Sud, en lecture seulement : rien n'y est changé) :
  // au bureau, la colonne de filtres ; au téléphone, où la colonne se replie, la feuille « Filtrer ».
  const ctxQ = await navigateur.newContext({ viewport: { width: 1366, height: 900 }, locale: "fr-FR", javaScriptEnabled: false });
  const pageQ = await ctxQ.newPage();
  t.espion(pageQ, "sans-javascript-technique");
  await etape("la colonne de filtres sans script : cocher, appliquer, l'adresse canonique", async () => {
    await pageQ.goto(`${Q}/catalogue`, { waitUntil: "networkidle" });
    const form = pageQ.locator("aside form.filtres-form");
    await form.waitFor({ timeout: 8000 });
    verifie(await form.isVisible() && !(await pageQ.locator("button.btn-filtrer").isVisible()) && !(await pageQ.locator("#filtres-sans-script").isVisible()),
      "au bureau, la colonne des filtres est dans la page ; « Filtrer » et sa feuille n'y sont pas");
    const avant = await modeles(pageQ);
    const caseOption = form.locator("input[type=checkbox][name^='a.']:not([disabled])").first();
    const [cle, valeur] = await caseOption.evaluate((e) => [e.name.slice(2), e.value]);
    const selecteur = selecteurCase(`a.${cle}`, valeur);
    await clic(pageQ, form.locator(`label:has(${selecteur})`).first());
    await clic(pageQ, form.locator("label.opt:has(input[name='stock'])"));
    verifie(await caseOption.isChecked() && await form.locator("input[name='stock']").isChecked(), `deux cases cochées sans script : « ${valeur} » (${cle}) et « en stock »`);
    await capture(pageQ, "cv-technique-filtres-coches");
    const envoi = pageQ.waitForRequest((r) => new URL(r.url()).pathname === "/filtrer");
    await clic(pageQ, form.locator("button[type=submit]"));
    const q = new URL((await envoi).url()).searchParams;
    verifie(q.get("base") === "/catalogue" && q.getAll(`a.${cle}`).includes(valeur) && q.get("stock") === "1", "le formulaire part vers /filtrer avec ses deux cases");
    const attendue = `/catalogue/${cle}=${encodeURIComponent(valeur)}/stock`;
    await pageQ.waitForURL((u) => u.pathname === attendue, { timeout: 10000 });
    await pageQ.waitForLoadState("networkidle");
    const apres = await modeles(pageQ);
    verifie(apres > 0 && apres < avant, `la liste revient filtrée, à son adresse canonique ${attendue} (${avant} modèles → ${apres})`);
    verifie(await pageQ.locator(`aside form.filtres-form ${selecteur}`).isChecked(), "la case reste cochée sur la liste filtrée");
    await capture(pageQ, "cv-technique-filtres-appliques");
  });
  await ctxQ.close();

  const ctxT = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR", javaScriptEnabled: false });
  const tel = await ctxT.newPage();
  t.espion(tel, "sans-javascript-telephone");
  await etape("au téléphone, sans script : la colonne repliée, « Filtrer » ouvre la feuille des filtres", async () => {
    await tel.goto(`${Q}/catalogue`, { waitUntil: "networkidle" });
    const filtrer = tel.locator("button.btn-filtrer");
    const feuille = tel.locator("#filtres-sans-script");
    verifie(!(await tel.locator("aside form.filtres-form").isVisible()) && await filtrer.isVisible() && !(await feuille.isVisible()),
      "au téléphone, la colonne des filtres est repliée ; « Filtrer » la remplace");
    const avant = await modeles(tel);
    await touche(tel, filtrer);
    const form = feuille.locator("form.filtres-form[action='/filtrer']");
    const ouverte = await attend(() => feuille.isVisible(), 3000);
    // Sa glissée d'entrée finie, la feuille couvre l'écran, sans rien faire déborder.
    const posee = await attend(() => feuille.evaluate((e) => e.getAnimations().every((a) => a.playState !== "running")), 3000);
    const [gauche, largeur] = await feuille.evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; });
    const deborde = await tel.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    verifie(ouverte && posee && gauche === 0 && largeur === 390 && !deborde,
      `« Filtrer » ouvre la feuille des filtres, sur toute la largeur du téléphone (${largeur} px depuis ${gauche} px)`);
    const caseOption = form.locator("input[type=checkbox][name^='a.']:not([disabled])").first();
    const [cle, valeur] = await caseOption.evaluate((e) => [e.name.slice(2), e.value]);
    const label = form.locator(`label:has(${selecteurCase(`a.${cle}`, valeur)})`).first();
    await auMilieu(label);
    await touche(tel, label);
    verifie(await caseOption.isChecked(), `une case cochée du doigt : « ${valeur} » (${cle})`);
    await capture(tel, "cv-technique-telephone-feuille");
    const envoi = tel.waitForRequest((r) => new URL(r.url()).pathname === "/filtrer");
    await touche(tel, form.getByRole("button", { name: "Voir les résultats" }));
    const q = new URL((await envoi).url()).searchParams;
    verifie(q.get("base") === "/catalogue" && q.getAll(`a.${cle}`).join() === valeur, `« Voir les résultats » envoie la case à /filtrer (${[...q].map(([k, v]) => `${k}=${v}`).join("&")})`);
    const attendue = `/catalogue/${cle}=${encodeURIComponent(valeur)}`;
    await tel.waitForURL((u) => u.pathname === attendue, { timeout: 10000 });
    await tel.waitForLoadState("networkidle");
    const apres = await modeles(tel);
    verifie(apres > 0 && apres < avant && await caseOption.isChecked(), `la liste revient filtrée, à son adresse canonique ${attendue} (${avant} modèles → ${apres}), la case cochée`);
    await capture(tel, "cv-technique-telephone-filtree");
  });
  await ctxT.close();

  await etape("/filtrer, appelé à la main : la redirection, et jamais vers ailleurs", async () => {
    let r = await brut(HOTE, "GET", "/filtrer?base=%2Fcatalogue&a.taille=M&stock=1&tri=prix-asc");
    verifie(r.status === 303 && r.entetes.location === "/catalogue/taille=M/stock/tri=prix-asc", `les filtres d'un formulaire : 303 → ${r.entetes.location}`);
    r = await brut(HOTE, "GET", "/filtrer?base=%2Fcategorie%2Frobes&min=150&max=250&a.couleur=Noir&a.couleur=Terracotta");
    verifie(r.status === 303 && /^\/categorie\/robes\/couleur=[^/]+\/prix=150-250$/.test(r.entetes.location ?? "") && /Noir/.test(r.entetes.location) && /Terracotta/.test(r.entetes.location),
      `un rayon, deux couleurs, un prix : 303 → ${r.entetes.location}`);
    r = await brut(HOTE, "GET", "/filtrer?base=https%3A%2F%2Failleurs.example%2Fpiege&a.taille=M");
    verifie(r.status === 303 && r.entetes.location === "/catalogue", `une base venue d'ailleurs : le catalogue, jamais un autre site (→ ${r.entetes.location})`);
    r = await brut(HOTE, "GET", "/filtrer");
    verifie(r.status === 303 && r.entetes.location === "/catalogue", `sans rien : le catalogue (→ ${r.entetes.location})`);
  });
}

/* ------------------------------------------------------------------ */
console.log("\n== 8. Un lien de fiche collé dans WhatsApp : l'image d'aperçu ==");

await etape("la fiche annonce un JPEG 1 200 × 630, que le robot de partage obtient", async () => {
  const fiche = await brut(HOTE, "GET", "/produit/robe-midi-jersey", { entetes: { "user-agent": "WhatsApp/2.24.1 A" } });
  const og = fiche.texte.match(/<meta property="og:image" content="([^"]+)"/)?.[1] ?? "";
  verifie(/\/partage\/maison-selma\/.+\.jpg\?v=\d+$/.test(og), `og:image : ${og}`);
  verifie(fiche.texte.includes('<meta property="og:image:width" content="1200"') && fiche.texte.includes('<meta property="og:image:type" content="image/jpeg"'),
    "ses dimensions et son type sont annoncés");
  const u = new URL(og);
  const r = await brut(HOTE, "GET", u.pathname + u.search, { entetes: { "user-agent": "WhatsApp/2.24.1 A" } });
  const dims = tailleJpeg(r.octets);
  verifie(r.status === 200 && r.entetes["content-type"] === "image/jpeg" && dims?.join("×") === "1200×630",
    `le robot reçoit un JPEG ${dims?.join(" × ")} (HTTP ${r.status}, ${r.octets.length} octets)`);
  const source = decodeURIComponent(u.pathname.replace(/^\/partage\//, "").replace(/\.jpg$/, ""));
  verifie((await fetch(`${FICHIERS}/${source}`)).headers.get("content-type") === "image/webp", `la photo d'origine est un WebP (${source}), que WhatsApp n'afficherait pas`);
  // Le nom d'une photo ne change jamais : la route pose un an de cache (partage/[...chemin]/route.ts).
  verifie(r.entetes["cache-control"] === "public, max-age=31536000, immutable",
    `l'aperçu se garde un an, comme le pose la route (cache-control : ${r.entetes["cache-control"]})`);
});

await etape("la route ne convertit que les photos de la boutique", async () => {
  // Une vraie photo d'une autre boutique (la Quincaillerie du Sud, lue seulement) : servie à la source,
  // convertie par sa propre vitrine — donc refusée par Selma pour la seule raison qu'elle n'est pas à elle.
  const [photo] = await rest("produit_images?chemin=like.quincaillerie-demo/produits/*&select=chemin&order=chemin.asc&limit=1");
  if (!photo) throw new Error("aucune photo de la Quincaillerie du Sud en base");
  const aLaSource = await fetch(`${FICHIERS}/${photo.chemin}`);
  const chezElle = await brut("quincaillerie.localhost", "GET", `/partage/${photo.chemin}.jpg`);
  verifie(aLaSource.status === 200 && aLaSource.headers.get("content-type") === "image/webp" && chezElle.status === 200 && chezElle.entetes["content-type"] === "image/jpeg",
    `une photo de la Quincaillerie du Sud (${photo.chemin}) : servie à la source, convertie par sa vitrine (HTTP ${chezElle.status})`);
  // Le dossier de démonstration de Selma n'a aucun fichier qui ne soit pas une image : celui-ci est refusé par son nom.
  const refus = [
    [`/partage/${photo.chemin}.jpg`, "cette photo, demandée à Selma : refusée"],
    [`/partage/maison-selma/${encodeURIComponent(`../${photo.chemin}`)}.jpg`, "un chemin qui remonte du dossier de Selma vers elle : refusé"],
    ["/partage/maison-selma/produits/photo-qui-n-existe-pas.webp.jpg", "une photo de Selma qui n'existe pas : refusée"],
    ["/partage/maison-selma/notes.txt.jpg", "un fichier qui n'est pas une image : refusé"],
  ];
  for (const [chemin, quoi] of refus) {
    const r = await brut(HOTE, "GET", chemin);
    verifie(r.status === 404 && r.texte === "Introuvable", `${quoi} (HTTP ${r.status}, « ${r.texte.slice(0, 40)} »)`);
  }
});

/* ------------------------------------------------------------------ */
console.log("\n== 9. Une boutique fermée, puis suspendue : la joindre, suivre sa commande ==");
{
  const SLUG = `atelier-ferme-${SUFFIXE}`;
  const HOTE_F = `${SLUG}.localhost`;
  const F = t.adresse(HOTE_F);
  const NUMERO = `AFE-${annee}-00042`;
  // Fermée : 404 ; suspendue : 503 — voulus.
  const ctx = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "fermee", (url, texte) => url.includes(HOTE_F) && (/^(404|503)$/.test(texte) || /status of (404|503)/.test(texte)));
  let boutiqueId = null;

  await etape("Atelier Nour ferme ; une commande en route reste à suivre", async () => {
    boutiqueId = sql(`
      with b as (insert into plateforme.boutiques (slug, nom, statut) values ('${SLUG}', 'Atelier Nour', 'fermee') returning id),
      d as (insert into plateforme.domaines (hote, boutique_id, type, principal) select '${HOTE_F}', id, 'sous_domaine', true from b returning 1),
      r as (insert into public.reglages (boutique_id, cle, valeur) select id, x.cle, x.valeur::jsonb from b,
              (values ('contact.telephone', '"71 340 200"'), ('contact.whatsapp', '"21671340200"'), ('legal.email', '"bonjour@atelier-nour.exemple.tn"'), ('livraison.delai_ailleurs', '"2-4"')) x(cle, valeur) returning 1),
      c as (insert into public.commandes (boutique_id, numero, contact_nom, contact_telephone, sous_total_millimes, frais_livraison_millimes, total_millimes,
                                          statut, created_at, expediee_at, transporteur, numero_suivi, livraison_ligne1, livraison_ville, livraison_gouvernorat)
              select id, '${NUMERO}', 'Sonia Ayari', '+216${TEL_CLIENTE}', 118000, 7000, 125000, 'expediee', now() - interval '21 days', now() - interval '20 days', 'Aramex', 'TN${horloge}9',
                     '3 rue Ibn Khaldoun', 'Sousse', 'sousse' from b returning 1)
      select id from b where (select count(*) from d) = 1 and (select count(*) from r) = 4 and (select count(*) from c) = 1`);
    verifie(/^[0-9a-f-]{36}$/.test(boutiqueId), `la boutique fermée est posée (${SLUG})`);
  });

  await etape("toute adresse mène à sa page : la joindre, et ses deux portes", async () => {
    const reponse = await page.goto(`${F}/produit/une-piece`, { waitUntil: "networkidle" });
    verifie(reponse.status() === 404 && reponse.headers()["x-robots-tag"]?.includes("noindex"), `fermée : 404, jamais indexée (HTTP ${reponse.status()})`);
    verifie((await page.locator("h1").innerText()) === "Atelier Nour a fermé", `le titre : « ${await page.locator("h1").innerText()} »`);
    verifie((await page.locator("main").innerText()).includes("Vos commandes déjà passées restent ici"), "ses commandes restent, c'est dit");
    const contacts = page.locator("section .contacts a");
    verifie((await contacts.allInnerTexts()).join(" | ") === "Appeler le +216 71 340 200 | WhatsApp | bonjour@atelier-nour.exemple.tn", `de quoi la joindre : ${(await contacts.allInnerTexts()).join(" · ")}`);
    verifie(await page.locator('a[href="tel:+21671340200"]').count() === 1 && await page.locator('a[href="https://wa.me/21671340200"]').count() === 1,
      "le téléphone s'appelle d'un geste, le WhatsApp s'ouvre");
    await capture(page, "cv-boutique-fermee");
    // Cette page n'est servie que par app/_fermee (le proxy la cache derrière l'adresse de la boutique) : on le note.
    t.couvre("GET", `/_fermee/${SLUG}`);
  });

  await etape("le suivi, comme avant : un mauvais téléphone, le bon, un message (alpha, clients N070)", async () => {
    await touche(page, page.getByRole("link", { name: "Suivre ma commande" }));
    await page.waitForURL(/\/suivi$/);
    verifie(await page.getByRole("heading", { name: "Atelier Nour a fermé" }).count() === 1 && await page.locator('a[href="/catalogue"], a[href="/panier"]').count() === 0,
      "la page dit qu'elle a fermé, et rien ne mène à acheter");
    await touche(page, page.getByLabel("Numéro de commande"));
    await tape(page, NUMERO);
    await touche(page, page.getByLabel("Téléphone"));
    await tape(page, "20 000 001");
    await touche(page, page.getByRole("button", { name: "Voir où elle en est" }));
    verifie(await page.locator("[role=alert]").first().waitFor({ timeout: 8000 }).then(() => true, () => false), "un autre téléphone : aucune commande, c'est dit");
    await page.getByLabel("Téléphone").fill("");
    await touche(page, page.getByLabel("Téléphone"));
    await tape(page, lisible(TEL_CLIENTE));
    await touche(page, page.getByRole("button", { name: "Voir où elle en est" }));
    await page.getByText(NUMERO).first().waitFor({ timeout: 8000 });
    const texte = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    verifie(texte.includes("la fermeture de la boutique ne l'arrête pas") && texte.includes("Aramex") && texte.includes("125,000"), `où elle en est, et ce qui l'attend : « ${texte.slice(0, 220)} »`);
    await capture(page, "cv-boutique-fermee-suivi");
    await touche(page, page.getByRole("button", { name: "Mon colis tarde, ou je l'ai manqué" }));
    await page.getByRole("textbox").last().fill("Le colis est-il bien parti ?");
    await touche(page, page.getByRole("button", { name: "Prévenir la boutique" }));
    const recu = await attend(async () => sql(`select count(*) from public.commande_demandes where boutique_id = '${boutiqueId}' and genre = 'retard' and message = 'Le colis est-il bien parti ?'`) === "1", 8000);
    verifie(recu, "son message arrive à la boutique");
    // Parti il y a vingt jours, promis en deux à quatre jours : le retard se lit, et le client peut dire qu'il n'en veut plus (alpha, clients N071).
    verifie(/Ce colis devait arriver le .+ : il est en retard\./.test(await page.locator("[data-retard]").first().innerText()), "la date annoncée reste, et le retard est dit");
    await touche(page, page.getByRole("button", { name: "Je n'en veux plus" }));
    await capture(page, "cv-colis-en-retard-plus-voulu");
    await touche(page, page.getByRole("button", { name: "Le dire à la boutique" }));
    const plusVoulu = await attend(async () => sql(`select count(*) from public.commande_demandes where boutique_id = '${boutiqueId}' and genre = 'plus_voulue' and traitee_le is null`) === "1", 8000);
    verifie(plusVoulu, "« Je n'en veux plus » : la boutique l'apprend, la commande n'est pas annulée toute seule");
    // Au suivi, sans se connecter : on ne lui fait pas dire « vous avez dit » (alpha, clients N079).
    await page.getByText("« Je n'en veux plus » a été dit au suivi, sans se connecter").first().waitFor({ timeout: 8000 });
    verifie(sql(`select statut from public.commandes where boutique_id = '${boutiqueId}'`) === "expediee", "elle reste « Expédiée » : c'est la boutique qui arrête le livreur");
    await capture(page, "cv-colis-plus-voulu-dit");
  });

  await etape("le compte s'ouvre ; commander, jamais", async () => {
    await touche(page, page.getByRole("link", { name: "Mon compte" }));
    await page.getByRole("button", { name: "Recevoir le code" }).waitFor({ timeout: 8000 });
    verifie(await page.getByRole("heading", { name: "Atelier Nour a fermé" }).count() === 1 && (await page.locator("main").innerText()).includes("si vous avez déjà commandé ici"),
      "la connexion reste, et dit à qui part un code");
    await capture(page, "cv-boutique-fermee-compte");
    const autre = await brut(HOTE_F, "POST", "/commande/passer", { entetes: { "content-type": "application/json" }, corps: "{}" });
    // Une page restée ouverte lit ce refus : la boutique a fermé, et par où la joindre (alpha, console N126).
    const refus = json(autre);
    verifie(autre.status === 503 && refus?.raison === "fermee" && refus.joindre?.length === 3, `une commande postée à une boutique fermée : refusée (HTTP ${autre.status}, « ${refus?.message} »)`);
    const panier = await page.goto(`${F}/panier`, { waitUntil: "networkidle" });
    verifie(panier.status() === 404 && (await page.locator("h1").innerText()) === "Atelier Nour a fermé", "le panier mène à la page de fermeture");
  });

  await etape("suspendue : fermée en ce moment, 503 ; pour fraude, SkanEcom et pas son numéro", async () => {
    sql(`update plateforme.boutiques set statut = 'suspendue' where id = '${boutiqueId}'`);
    // L'annuaire de la vitrine redemande une boutique non servie toutes les dix secondes.
    let r = null;
    const vu = await attend(async () => { r = await brut(HOTE_F, "GET", "/"); return r.status === 503; }, 25_000);
    verifie(vu && r.entetes["retry-after"] === "3600", `suspendue : 503, « revenez dans une heure » aux moteurs (retry-after ${r?.entetes["retry-after"]})`);
    const reponse = await page.goto(`${F}/`, { waitUntil: "networkidle" });
    verifie(reponse.status() === 503 && (await page.locator("h1").innerText()) === "Atelier Nour est fermée en ce moment"
      && !(await page.locator("main").innerText()).includes("rouvre bientôt"), `« ${await page.locator("h1").innerText()} » : elle ne promet pas de date`);
    await capture(page, "cv-boutique-suspendue");
    sql(`update plateforme.boutiques set suspension_motif = 'securite' where id = '${boutiqueId}'`);
    await page.goto(`${F}/`, { waitUntil: "networkidle" });
    const fraude = await page.locator("main").innerText();
    verifie(fraude.includes("Joindre SkanEcom") && fraude.includes("N'envoyez pas d'argent d'avance") && !fraude.includes("71 340 200"), "suspendue pour fraude : SkanEcom, une prudence, et pas le numéro de la boutique");
    await capture(page, "cv-boutique-suspendue-fraude");
  });

  await etape("la boutique d'essai est retirée", async () => {
    if (boutiqueId) sql(`delete from plateforme.boutiques where id = '${boutiqueId}'`);
    verifie(sql(`select count(*) from plateforme.boutiques where slug = '${SLUG}'`) === "0", "plus rien d'Atelier Nour en base");
  });
  await ctx.close();
}

await etape("Maison Selma ferme dans trois jours : la vitrine le dit, et le tunnel ; elle ferme pendant qu'une cliente valide son panier (alpha, console N126, N128)", async () => {
  /** Un enregistrement au backoffice, même sans changement : la vitrine se renouvelle aussitôt. */
  const renouvelle = async () => {
    await g.goto(`${C}/gestion/maison-selma/reglages/livraison`, { waitUntil: "networkidle" });
    await t.envoie(g, g.locator("form:has([name='livraison.mode_frais'])").getByRole("button", { name: "Enregistrer" }));
  };
  const statut = (x) => sql(`update plateforme.boutiques set statut = '${x}' where id = '${SELMA}'`);
  const ctx = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR", timezoneId: "Africa/Tunis" });
  const q = await ctx.newPage();
  // Une commande refusée répond 404 ou 409 : c'est ce qu'on éprouve.
  t.espion(q, "ferme-en-route", (_url, texte) => /status of (404|409|503)|ERR_CONNECTION_RESET/.test(texte) || /^(404|409|503)$/.test(texte));
  try {
    sql(`insert into plateforme.fermetures_prevues (boutique_id, le, annoncer) values ('${SELMA}', (now() at time zone 'Africa/Tunis')::date + 3, true)`);
    await renouvelle();
    await q.goto(`${S}/`, { waitUntil: "networkidle" });
    const ruban = (await q.locator(".ruban-fermeture").innerText()).replace(/\s+/g, " ");
    verifie(/^Maison Selma ferme le .+ au soir\. Vous pouvez commander jusque-là/.test(ruban), `la vitrine : « ${ruban} »`);
    verifie(await q.evaluate(() => document.documentElement.scrollWidth) <= 390, "le ruban tient dans la largeur");
    await capture(q, "cv-ferme-bientot");
    const v = await pieceEnStock();
    await q.goto(`${S}/produit/${v.produits.slug}`, { waitUntil: "networkidle" });
    await choisitDeclinaison(q, v.options);
    await touche(q, q.locator(".achat .btn-ajout"));
    await q.locator(".confirmation-ajout").waitFor({ timeout: 5000 });
    await q.goto(`${S}/commande`, { waitUntil: "networkidle" });
    await confirmeNumero(q, `27${horloge}`);
    await remplitAdresse(q, { nom: "Rim Gharbi", adresse: "14 rue de Marseille", ville: "Tunis", gouvernorat: "Tunis" });
    const avant = (await q.locator(".tunnel-fermeture").innerText()).replace(/\s+/g, " ");
    verifie(/Votre commande restera suivie ici après\. Pour un échange ou une question, joignez-la avant/.test(avant), `avant de commander : « ${avant} »`);
    await capture(q, "cv-ferme-bientot-tunnel");
    await touche(q, q.locator(".tunnel-conditions input[type=checkbox]"));
    statut("fermee");
    await touche(q, q.locator(".tunnel-bouton"));
    const dit = q.locator("[role=alert]", { hasText: "ne prend plus de commandes" }).first();
    await dit.waitFor({ timeout: 10000 });
    const phrase = (await dit.innerText()).replace(/\s+/g, " ");
    verifie(/Maison Selma a fermé et ne prend plus de commandes\. Rien n'a été commandé/.test(phrase), `elle ferme, la cliente valide : « ${phrase} »`);
    verifie(await q.locator("a[href^='tel:']", { hasText: "Appeler" }).count() > 0, "et par où la joindre");
    await capture(q, "cv-ferme-en-route");
    verifie(sql(`select count(*) from public.commandes where boutique_id = '${SELMA}' and contact_telephone like '%27${horloge}'`) === "0", "rien n'est commandé");
    // Suspendue : elle peut rouvrir, le panier est promis.
    statut("suspendue");
    await touche(q, q.locator(".tunnel-bouton"));
    const garde = q.locator("[role=alert]", { hasText: "Votre panier est gardé : vous le retrouverez ici quand elle rouvrira" }).first();
    verifie(await garde.waitFor({ timeout: 10000 }).then(() => true, () => false), "suspendue seulement : son panier est gardé, et c'est dit");
    await capture(q, "cv-suspendue-en-route");
    statut("active");
    const passe = await attend(async () => { await q.goto(`${S}/panier`, { waitUntil: "networkidle" }); return (await q.locator(".panier-page-compte").innerText()).trim() === "Panier (1)"; }, 25_000);
    verifie(passe, "elle rouvre : le panier est toujours là");
    // Rouverte : la commande passe, la réponse se perd, et la boutique ferme pour de bon avant que la cliente réessaie.
    await q.goto(`${S}/commande`, { waitUntil: "networkidle" });
    await remplitAdresse(q, { nom: "Rim Gharbi", adresse: "14 rue de Marseille", ville: "Tunis", gouvernorat: "Tunis" });
    if (!(await q.locator(".tunnel-conditions input[type=checkbox]").isChecked())) await touche(q, q.locator(".tunnel-conditions input[type=checkbox]"));
    // Par node:http, vers 127.0.0.1 : « route.fetch » ne connaît pas *.localhost.
    await q.route("**/commande/passer", async (route) => {
      const u = new URL(route.request().url());
      const entetes = Object.fromEntries(Object.entries(await route.request().allHeaders()).filter(([k]) => !k.startsWith(":")));
      await new Promise((ok, non) => {
        const envoi = http.request({ host: "127.0.0.1", port: u.port, path: u.pathname, method: "POST", headers: { ...entetes, host: u.host } }, (rep) => { rep.resume(); rep.on("end", ok); });
        envoi.on("error", non);
        envoi.end(route.request().postDataBuffer());
      });
      await route.abort("connectionreset");
    }, { times: 1 });
    await q.route("**/commande/retrouver", (route) => route.abort("connectionreset"), { times: 1 });
    await touche(q, q.locator(".tunnel-bouton"));
    await q.locator("[role=alert]", { hasText: "La connexion a été coupée" }).first().waitFor({ timeout: 10000 });
    const numero = sql(`select string_agg(numero, ' ') from public.commandes where boutique_id = '${SELMA}' and contact_telephone like '%27${horloge}'`);
    verifie(/^SEL-\d{4}-\d{5}$/.test(numero), `réponse perdue : la commande est passée (${numero}), la page n'en sait rien`);
    statut("fermee");
    await touche(q, q.locator(".tunnel-bouton"));
    const enregistree = q.getByRole("heading", { name: `Votre commande ${numero} est bien enregistrée` });
    verifie(await enregistree.waitFor({ timeout: 15000 }).then(() => true, () => false), "elle ferme, la cliente réessaie : sa commande est enregistrée, jamais « Rien n'a été commandé »");
    verifie(await q.getByRole("link", { name: "Suivre ma commande" }).count() === 1, "et le suivi, à un geste");
    await capture(q, "cv-ferme-deja-passee");
  } finally {
    statut("active");
    sql(`delete from plateforme.fermetures_prevues where boutique_id = '${SELMA}'`);
    await renouvelle();
    await ctx.close();
  }
});

/* ------------------------------------------------------------------ */
console.log("\n== 10. Les conseils, à la vitrine : la liste et un conseil, dans les deux gabarits, au bureau et au téléphone ==");
{
  // Le jeu de démo (supabase/seed-conseils.sql) : un conseil par gabarit. Rien n'y est changé ici.
  const VITRINES = [
    { nom: "Escale Bagages", hote: "valises.localhost", gabarit: "editorial", conseil: "choisir-sa-valise-cabine", titre: "Comment choisir sa valise cabine",
      question: "comment choisir une valise cabine", sansPiece: "poids Transavia", frappe: "valise" },
    { nom: "DEWALT Tunisie", hote: "dewalt.localhost", gabarit: "technique", conseil: "choisir-sa-perceuse-visseuse-18-v", titre: "Perceuse-visseuse 18 V : comment la choisir",
      question: "quelle perceuse visseuse choisir", sansPiece: "comment la choisir", frappe: "perceuse" },
  ];
  const ECRANS = [
    { nom: "au bureau", code: "bureau", options: { viewport: { width: 1366, height: 900 }, locale: "fr-FR" } },
    { nom: "au téléphone", code: "telephone", options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" } },
  ];
  const deborde = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const chargee = (img) => img.evaluate((i) => i.complete && i.naturalWidth > 0);
  const aLEcran = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight; });

  for (const v of VITRINES) for (const e of ECRANS) {
    const ctx = await navigateur.newContext(e.options);
    const page = await ctx.newPage();
    const suffixe = `${v.gabarit}-${e.code}`;
    t.espion(page, `conseils-${suffixe}`);
    const V = t.adresse(v.hote);
    const geste = (loc) => (e.code === "telephone" ? touche(page, loc) : clic(page, loc));

    await etape(`${v.nom} (${v.gabarit}), ${e.nom} : la liste des conseils`, async () => {
      const r = await page.goto(`${V}/conseils`, { waitUntil: "networkidle" });
      verifie(r.status() === 200 && await page.locator("html").getAttribute("data-gabarit") === v.gabarit, `/conseils : HTTP ${r.status()}, gabarit ${v.gabarit}`);
      // textContent, pas innerText : le gabarit technique met les titres en capitales (CSS), le texte reste le même.
      verifie((await page.locator("h1").textContent()).trim() === "Conseils" && await page.locator(".conseils-une .conseil-carte").count() === 1,
        "« Conseils » : le plus récent à la une");
      const carte = page.locator(`.conseil-carte a[href="/conseils/${v.conseil}"]`).first();
      const texte = (await carte.textContent()).replace(/\s+/g, " ");
      verifie(await carte.isVisible() && texte.includes(v.titre) && /\d+ min de lecture/.test(texte), `la carte : « ${v.titre} », sa date, son temps de lecture`);
      verifie(await chargee(page.locator(".conseils-une .conseil-carte-image img")), "sa couverture est chargée");
      verifie(!(await deborde(page)), "rien ne déborde en largeur");
      // Au pied de page dès qu'un conseil est en ligne ; au menu, non : « Conseils au menu » est éteint par défaut.
      verifie(await page.locator('footer[data-zone="pied"] a[href="/conseils"]').count() === 1, "le pied de page mène aux conseils");
      if (e.code === "bureau") verifie(await page.locator('nav[aria-label="Principale"] a[href="/conseils"]').count() === 0, "le menu, non (réglage « Conseils au menu » éteint)");
      await capture(page, `cv-conseils-liste-${suffixe}`);
      await geste(carte);
      await page.waitForURL((u) => u.pathname === `/conseils/${v.conseil}`, { timeout: 10000 });
      await page.waitForLoadState("networkidle");
    });

    let produit = null, rayon = null;
    await etape(`${v.nom}, ${e.nom} : le conseil — titre, signature, couverture, sommaire, produits, rayons`, async () => {
      verifie((await page.locator("h1").textContent()).replace(/\s+/g, " ").trim() === v.titre && await page.locator("h1").count() === 1, `« ${v.titre} », un seul titre`);
      const signature = (await page.locator(".conseil-signature").innerText()).replace(/\s+/g, " ").trim();
      verifie(signature.includes(`Par ${v.nom}`) && /Publié le \d{1,2} \S+ \d{4}/.test(signature) && /\d+ min de lecture/.test(signature),
        `signé par la boutique, daté, son temps de lecture (« ${signature} »)`);
      const couverture = page.locator(".conseil-couverture img");
      verifie(await chargee(couverture) && Boolean(await couverture.getAttribute("alt")), "la couverture, chargée et décrite");
      const parties = page.locator(".conseil-sommaire li a");
      const n = await parties.count();
      verifie(n >= 3, `le sommaire : ${n} parties`);
      // Une partie du sommaire : l'adresse prend son ancre, l'intertitre vient à l'écran.
      const lien = parties.nth(1);
      const ancre = (await lien.getAttribute("href")).slice(1);
      await geste(lien);
      verifie(await attend(async () => new URL(page.url()).hash === `#${ancre}` && await aLEcran(page.locator(`h2#${ancre}`)), 3000),
        `« ${(await lien.innerText()).trim()} » : l'intertitre vient à l'écran (#${ancre})`);
      const liens = await page.locator(".conseil-produits a[href^='/produit/']").evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href").split("?")[0]))]);
      const prix = await page.locator(".conseil-produits .ed-carte-prix, .conseil-produits .prix-carte").count();
      verifie(liens.length > 0 && prix === liens.length, `les produits du conseil : ${liens.length} cartes du gabarit, chacune avec son prix`);
      produit = liens[0];
      rayon = await page.locator(".conseil-rayons a").first().getAttribute("href");
      verifie(Boolean(rayon?.startsWith("/categorie/")), `ses rayons : ${rayon}`);
      verifie(!(await deborde(page)), "rien ne déborde en largeur");
      await page.evaluate(() => window.scrollTo(0, 0));
      await capture(page, `cv-conseil-${suffixe}`);
      await page.locator(".conseil-produits").scrollIntoViewIfNeeded();
      await capture(page, `cv-conseil-produits-${suffixe}`);
    });

    await etape(`${v.nom}, ${e.nom} : la fiche et le rayon cités mènent au conseil`, async () => {
      if (!produit || !rayon) { verifie(false, "le conseil n'a pas donné de produit ni de rayon"); return; }
      await page.goto(`${V}${produit}`, { waitUntil: "networkidle" });
      const surFiche = page.locator(`.conseils-lies a[href="/conseils/${v.conseil}"]`);
      verifie(await surFiche.count() === 1, `la fiche ${produit} : « Nos conseils » mène au conseil`);
      await surFiche.scrollIntoViewIfNeeded();
      verifie(!(await deborde(page)), "rien ne déborde en largeur");
      await capture(page, `cv-conseil-sur-fiche-${suffixe}`);
      await page.goto(`${V}${rayon}`, { waitUntil: "networkidle" });
      const surRayon = page.locator(`.conseils-lies a[href="/conseils/${v.conseil}"]`);
      verifie(await surRayon.count() === 1, `le rayon ${rayon} : « Nos conseils » mène au conseil`);
      await surRayon.scrollIntoViewIfNeeded();
      await capture(page, `cv-conseil-sur-rayon-${suffixe}`);
      await geste(surRayon);
      await page.waitForURL((u) => u.pathname === `/conseils/${v.conseil}`, { timeout: 10000 });
      verifie(true, "et y mène, d'un geste");
    });

    await etape(`${v.nom}, ${e.nom} : la recherche connaît le conseil`, async () => {
      const cherche = async (q) => { await page.goto(`${V}/recherche?q=${encodeURIComponent(q)}`, { waitUntil: "networkidle" }); };
      const lie = page.locator(`main .conseils-lies a[href="/conseils/${v.conseil}"]`);
      await cherche(v.question);
      verifie(await lie.count() === 1, `« ${v.question} » : le conseil est proposé`);
      verifie(!(await deborde(page)), "rien ne déborde en largeur");
      await capture(page, `cv-conseil-recherche-${suffixe}`);
      // Aucune pièce à ce nom : le conseil passe devant, et le bilan le dit.
      await cherche(v.sansPiece);
      const bilan = (await page.locator(".recherche-bilan").textContent()).trim();
      verifie(await lie.count() === 1 && (/un de nos conseils y répond/.test(bilan) || /^Rien pour/.test(bilan)), `« ${v.sansPiece} » : « ${bilan} »`);
      await cherche("zzqqxx introuvable");
      verifie(await lie.count() === 0, "une recherche sans rapport n'en propose pas");
      // Pendant la frappe : le conseil sous les pièces, au clavier comme au doigt.
      const champ = page.locator("#q-entete, #q").locator("visible=true").first();
      await champ.fill("");
      await champ.pressSequentially(v.frappe, { delay: 40 });
      const propose = page.locator(".recherche-suggestions[data-ouvert] .suggestion-conseil").first();
      await propose.waitFor({ timeout: 5000 });
      await pause(700); // la réponse à la dernière lettre : elle remet la sélection à zéro
      verifie(/^Conseil/.test((await propose.innerText()).trim()), `« ${v.frappe} » : un conseil parmi les suggestions`);
      await capture(page, `cv-conseil-suggestion-${suffixe}`);
      const avant = await page.locator(".recherche-suggestions[data-ouvert] .suggestion:not(.suggestion-conseil)").count();
      for (let i = 0; i <= avant; i++) await champ.press("ArrowDown");
      verifie(await propose.getAttribute("aria-selected") === "true", "les flèches du clavier l'atteignent");
      await champ.press("Enter");
      await page.waitForURL((u) => u.pathname === `/conseils/${v.conseil}`, { timeout: 10000 });
      verifie(true, "Entrée l'ouvre");
    });
    await ctx.close();
  }
}

/* ------------------------------------------------------------------ */
await etape("le compte d'essai de Selma est retiré", async () => {
  await equipe.close();
  if (!proprietaireId) return;
  try {
    await gotrue("DELETE", `/admin/users/${proprietaireId}`);
  } catch (e) {
    note("INFO  ", `compte gardé (${String(e.message ?? e).slice(0, 80)}) : on lui retire Selma`);
  }
  sql(`delete from plateforme.membres where user_id = '${proprietaireId}'`);
  verifie(sql(`select count(*) from plateforme.membres where user_id = '${proprietaireId}'`) === "0", `${PROPRIETAIRE} n'a plus accès à Selma`);
});

await navigateur.close();
process.exit(t.bilan());
