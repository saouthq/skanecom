import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   PARCOURS DES ACHATS — le gérant de Maymar suit ce qu'il achète, ce qu'il
   reçoit et ce que ça rapporte.

   1. Les réglages : le suivi des achats (achats.suivi) et plusieurs lieux de
      stock (stock.lieux), coupés au départ, s'allument par l'écran Réglages ;
      deux lieux nommés s'il n'y en a pas encore (Magasin, Réserve).
   2. Les fournisseurs : un importateur ajouté (téléphone, e-mail, note), un
      nom déjà pris refusé, la note corrigée ; un doublon créé puis retiré.
   3. Les marges avant l'arrivage : ce que vaut le stock au prix d'achat.
   4. Un arrivage : annoncé avec son fournisseur, ses prix d'achat et ses
      quantités ; changé (la date glisse, une quantité revue) ; le
      fournisseur voit ce qu'il doit livrer.
   5. Au téléphone, dans la réserve : la réception (une pièce manque), le
      reliquat attendu ; un second écran, resté ouvert, ne reçoit pas deux
      fois. Le stock, le prix d'achat moyen et la marge de chaque article,
      la valeur du stock aux Marges ; le reliquat qui ne viendra pas, annulé.
   6. Au téléphone : l'inventaire de la réserve, un écart, relu au journal.
   7. Les données : le journal du stock et le catalogue en tableur, relus.
   8. Le catalogue : une caractéristique complétée en série ; les fiches
      vues par Google ; la boutique dans Google (Search Console : une
      propriété illisible refusée aux Réglages, puis l'écran — ses chiffres
      relevés, ou la marche à suivre avec l'adresse du compte de SkanEcom).
   9. Le fichier de la caisse : déposé, ses colonnes reconnues, vérifié,
      importé en vitrine ; redonné au téléphone (rien ne change), annulé.
      La saisie en série : des poids à la file, un refus, un seul envoi.
  10. Tout revient comme avant : les pièces du conteneur ressortent du stock
      (un inventaire du lieu), les deux valises retrouvent leur prix
      d'achat, les réglages leur état de départ, le compte du gérant n'a
      plus la double authentification enregistrée par ce passage.

     cd application && node essais/parcours-complements-achats.mjs
     (API locale et base avec le jeu de démo ; application lancée sur le
     port 4200 ; clés : set -a; . ../.outils/api-locale.env; set +a)
   Rejouable : chaque fournisseur, arrivage, caractéristique porte un nom
   horodaté ; rien n'est supposé d'un autre parcours. Restent, comme un
   historique : le fournisseur et ses arrivages (un fournisseur qui a des
   arrivages ne se retire pas), les lignes du journal du stock, et les deux
   lieux s'ils ont été créés (sans effet tant que « Plusieurs lieux » est
   coupé ; repris au passage suivant).
   ========================================================================== */

const t = creeTesteur();
const { pause, note, verifie, capture, clic, tape, etape } = t;
const C = t.adresse("gestion.localhost");
const SLUG = "maymar";
const B = `${C}/gestion/${SLUG}`;
const MDP = "equipe-locale-skanecom";
const GERANT = "gerant@maymar.test";

// Un nom par passage : le parcours se rejoue sur une base déjà utilisée.
const ID = new Date().toISOString().replace(/\D/g, "").slice(4, 14);
const ARRIVAGE = `Conteneur ${ID}`;
const RELIQUAT = `${ARRIVAGE} (reliquat)`;
const FOURNISSEUR = `Importateur ${ID}`;
const DOUBLON = `Doublon ${ID}`;
const CARACTERISTIQUE = `Contenance ${ID}`;
const NOTE_INVENTAIRE = `Inventaire de la réserve ${ID}`;
// Les deux articles du conteneur : la grande valise bordeaux et la cabine souple grise. Leur prix
// d'achat : `base` sur une base neuve ; rejoué, le fournisseur a changé son prix (le coût moyen se pondère).
const A = { sku: "VAL-ABS-75-BOR", base: 140_000, annonce: 4, change: 5, recu: 4 };
const S = { sku: "VAL-SPL-55-GRI", base: 62_500, annonce: 6, change: 6, recu: 6 };
/* 152500 → « 152,500 », comme on le tape (et comme le formulaire le reprend). */
const tape3 = (m) => `${Math.floor(m / 1000)},${String(m % 1000).padStart(3, "0")}`;
/* Le même, écrit pour être lu (« 1 060,000 »). */
const montant = (m) => tape3(m).replace(/\B(?=(\d{3})+,)/g, " ");
/* Le montant d'une commande au fournisseur, pour des quantités données. */
const commande = (q) => q(A) * A.achat + q(S) * S.achat;

/* Les jours, à Tunis, comme l'écran les écrit (lib/gestion/arrivages.ts). */
const jourTunis = (dans = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date(Date.now() + dans * 86_400_000));
const JOUR = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Tunis" });
const jourArrivage = (d) => JOUR.format(new Date(`${d}T12:00:00`)).replace(/\b1 /, "1er ");
/* Un montant lu à l'écran (« 1 075,000 TND ») → des millimes. */
const millimes = (texte) => {
  const n = Number(String(texte).replace(/[^\d]/g, ""));
  return /[−-]\s*\d/.test(texte) ? -n : n;
};
const espaces = (s) => String(s).replace(/\s+/g, " ").trim();
/* La base locale, pour compter ce que l'écran ne dit pas (les photos rangées). */
const sql = (requete) => execFileSync("psql", ["-X", "-q", "-At", "-h", "127.0.0.1", "-p", process.env.BASE_LOCALE_PORT ?? "54322",
  "-U", "postgres", "-d", process.env.BASE_LOCALE_NOM ?? "skanecom", "-v", "ON_ERROR_STOP=1", "-c", requete],
{ encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env } }).trim();
/* La marge comme lib/gestion/achats.ts la calcule et l'écrit (« 57,4 % »). */
const taux = (prix, cout) => `${String(Math.round(((prix - cout) / prix) * 1000) / 10).replace(".", ",")} %`;

/* ------------------------------------------------------------------ */
/* La connexion du gérant (propriétaire : double authentification).    */

/* TOTP (RFC 6238), le même calcul que parcours-gestion.mjs. */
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

/* Comme un téléphone neuf : pas encore de double authentification (API
   d'administration de GoTrue, clé de .outils/api-locale.env). Rend
   l'identifiant du compte, pour défaire à la fin ce que ce passage enregistre. */
const GOTRUE = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`;
const ENTETES_ADMIN = { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` };
const facteursDe = async (compteId) => (await (await fetch(`${GOTRUE}/admin/users/${compteId}/factors`, { headers: ENTETES_ADMIN })).json()) ?? [];
const retireFacteur = (compteId, id) => fetch(`${GOTRUE}/admin/users/${compteId}/factors/${id}`, { method: "DELETE", headers: ENTETES_ADMIN });
async function sansDoubleAuthentification(email) {
  const { users } = await (await fetch(`${GOTRUE}/admin/users?per_page=1000`, { headers: ENTETES_ADMIN })).json();
  const compte = users.find((u) => u.email === email);
  if (!compte) throw new Error(`${email} introuvable : lancer outils/api-locale.sh demarrer`);
  for (const f of await facteursDe(compte.id)) await retireFacteur(compte.id, f.id);
  return compte.id;
}

/** Après le code : « Mon compte » d'abord (les codes de secours), puis le backoffice. */
async function entre(p) {
  await p.waitForURL(new RegExp(`/gestion/${SLUG}(/compte)?([?#]|$)`), { timeout: 15000 });
  if (new URL(p.url()).pathname.endsWith("/compte")) await p.goto(B, { waitUntil: "networkidle" });
}

/* Une requête « à la main », hors du navigateur, avec les cookies de la
   session : son code, sa redirection, son en-tête et son corps. `origine` :
   le site qui l'envoie (le backoffice lui-même, par défaut). */
async function brut(contexte, methode, chemin, formulaire, origine = C) {
  const cookies = (await contexte.cookies(C)).map((c) => `${c.name}=${c.value}`).join("; ");
  const corps = formulaire ? new URLSearchParams(formulaire).toString() : undefined;
  return new Promise((ok, ko) => {
    const req = request({
      host: "127.0.0.1", port: Number(t.port), method: methode, path: chemin,
      headers: {
        host: new URL(C).host, origin: origine, cookie: cookies,
        ...(corps ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(corps) } : {}),
      },
    }, (r) => {
      const morceaux = [];
      r.on("data", (m) => morceaux.push(m));
      r.on("end", () => ok({
        status: r.statusCode, location: decodeURIComponent((r.headers.location ?? "").replace(/\+/g, " ")),
        type: r.headers["content-type"] ?? "", disposition: r.headers["content-disposition"] ?? "", corps: Buffer.concat(morceaux).toString("utf8"),
      }));
    });
    req.on("error", ko);
    req.end(corps);
  });
}

/* Un fichier CSV du backoffice (lib/gestion/export.ts) : BOM, point-virgule,
   guillemets doublés, fins de ligne CRLF → des lignes de cellules. */
function litCsv(texte) {
  const lignes = [];
  let ligne = [], cellule = "", guillemets = false;
  const corps = texte.replace(/^﻿/, "");
  for (let i = 0; i < corps.length; i++) {
    const c = corps[i];
    if (guillemets) {
      if (c === '"' && corps[i + 1] === '"') { cellule += '"'; i++; }
      else if (c === '"') guillemets = false;
      else cellule += c;
    } else if (c === '"') guillemets = true;
    else if (c === ";") { ligne.push(cellule); cellule = ""; }
    else if (c === "\r" && corps[i + 1] === "\n") { ligne.push(cellule); lignes.push(ligne); ligne = []; cellule = ""; i++; }
    else cellule += c;
  }
  if (cellule || ligne.length) { ligne.push(cellule); lignes.push(ligne); }
  const [tete, ...reste] = lignes;
  return { tete, lignes: reste.map((l) => Object.fromEntries(tete.map((titre, k) => [titre, l[k] ?? ""]))) };
}

const message = (page) => page.locator(".message-succes, [role=status].message").first().innerText().catch(() => "");
const erreur = (page) => page.locator(".message-erreur").first().innerText().catch(() => "");
/* Ce qu'une personne attend de voir à l'écran, dans un délai. */
const attend = async (fn, ms = 8000) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await fn().catch(() => false)) return true; await pause(150); } return false; };
/* La fiche produit est en onglets (OngletsFiche) : ouvrir le bon avant d'y lire. */
async function onglet(p, nom) {
  const o = p.getByRole("tab", { name: new RegExp(`^${nom}`) });
  if ((await o.count()) && (await o.getAttribute("aria-selected")) !== "true") await o.click();
}
/* La carte d'un arrivage, par son nom exact. */
const carte = (p, nom) => p.locator(".ar-carte", { has: p.locator(".ar-nom", { hasText: new RegExp(`^${nom.replace(/[()]/g, "\\$&")}$`) }) });
/* La carte d'un fournisseur, par son nom exact. */
const fiche = (p, nom) => p.locator(".frn-carte", { has: p.locator(".frn-nom", { hasText: new RegExp(`^${nom}$`) }) });
const fait = async (f, titre) => Number((await f.locator(".frn-faits div", { hasText: titre }).locator("dd").innerText()).replace(/\D/g, "") || 0);
/* Rien ne dépasse de l'écran du téléphone. */
const tientDansLEcran = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const DEBUT = Date.now();
const compteGerant = await sansDoubleAuthentification(GERANT);
let nosFacteurs = []; // la double authentification que ce passage enregistre (retirée à la fin)
const navigateur = await t.navigateur();
const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
/* Un onglet qui plante (le navigateur à bout de ressources) le dit ; `rouvre` en ouvre un autre dans la
   même session, pour que la fin du parcours remette tout comme avant. */
const plantes = new WeakSet();
const suit = (p, nom) => {
  t.espion(p, nom);
  p.on("crash", () => { plantes.add(p); note("DÉFAUT", `${nom} : l'onglet a planté (${p.url()})`); });
  return p;
};
let page = suit(await ctx.newPage(), "bureau");
const envoie = (bouton, p = page) => t.envoie(p, bouton);

// Ce que le parcours mesure, d'une étape à l'autre.
const avant = { lieux: null, achats: null };
let cible = null; // le lieu où entre le conteneur (pas celui qui reçoit d'office)
// `delta` : ce que ce passage a ajouté (ou retiré) au stock de l'article, défait à la fin.
const art = { [A.sku]: { ...A, delta: 0 }, [S.sku]: { ...S, delta: 0 } };
const marges = { valeur: 0, sansCout: 0 };
let momentInventaire = 0;
const DATE1 = jourTunis(10);
const DATE2 = jourTunis(12);

/* ================================================================== */
console.log("\n== 1. Le gérant entre ; les achats et les lieux de stock s'allument ==");

await etape("connexion du gérant, double authentification", async () => {
  await page.goto(C + "/connexion", { waitUntil: "networkidle" });
  await clic(page, page.locator("#email"));
  await tape(page, GERANT);
  await clic(page, page.locator("#mot_de_passe"));
  await tape(page, MDP);
  await page.keyboard.press("Enter");
  await page.waitForURL(/double-authentification/, { timeout: 15000 });
  const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
  await clic(page, page.locator("#code"));
  await tape(page, totp(secret));
  await page.keyboard.press("Enter");
  await entre(page);
  verifie(new URL(page.url()).pathname === `/gestion/${SLUG}`, "le propriétaire enregistre sa double authentification et entre dans le backoffice de Maymar");
  nosFacteurs = (await facteursDe(compteGerant)).filter((f) => Date.parse(f.created_at) >= DEBUT - 5000).map((f) => f.id);
  verifie(nosFacteurs.length === 1, `une double authentification enregistrée par ce passage (${nosFacteurs.length})`);
});

await etape("les réglages « Stock et achats » : les deux s'allument", async () => {
  await page.goto(`${B}/reglages/stock`, { waitUntil: "networkidle" });
  const section = page.locator("section:has(#t-stock)");
  avant.lieux = await section.locator('input[name="stock.lieux"]:checked').getAttribute("value");
  avant.achats = await section.locator('input[name="achats.suivi"]:checked').getAttribute("value");
  note("INFO  ", `au départ : stock.lieux = ${avant.lieux}, achats.suivi = ${avant.achats}`);
  if (avant.achats === "0") {
    const [f, m] = [await brut(ctx, "GET", `/gestion/${SLUG}/produits/fournisseurs`), await brut(ctx, "GET", `/gestion/${SLUG}/marges`)];
    verifie(f.status === 404 && m.status === 404, `suivi coupé : ni Fournisseurs ni Marges n'existent encore (HTTP ${f.status}, ${m.status})`);
  }
  await clic(page, section.locator("label.choix-carte", { hasText: "Plusieurs lieux (dépôt, magasin, réserve)" }));
  await clic(page, section.locator("label.choix-carte", { hasText: "Prix d'achat, marges et fournisseurs" }));
  await capture(page, "achats-reglages-avant-envoi");
  await envoie(section.getByRole("button", { name: "Enregistrer" }));
  const texte = espaces(await page.locator("section:has(#t-stock)").innerText());
  // Déjà allumés tous les deux (un passage interrompu) : rien ne change, et l'écran le dit.
  const confirme = avant.lieux === "1" && avant.achats === "1" ? "Rien n'a changé." : "Réglages enregistrés : la vitrine en tient compte aussitôt.";
  verifie(texte.includes(confirme), `l'enregistrement est confirmé (« ${texte.match(/(Réglages enregistrés[^.]*\.|Rien n'a changé\.)/)?.[0] ?? ""} »)`);
  await page.reload({ waitUntil: "networkidle" });
  const relu = page.locator("section:has(#t-stock)");
  verifie(await relu.locator('input[name="stock.lieux"][value="1"]').isChecked() && await relu.locator('input[name="achats.suivi"][value="1"]').isChecked(),
    "relus après rechargement : « Plusieurs lieux » et « Prix d'achat, marges et fournisseurs » sont cochés");
  verifie(espaces(await page.locator("main").innerText()).includes("Plusieurs lieux de stock"), "le résumé du thème dit « Plusieurs lieux de stock »");
});

/* « 1 234 pièces à vendre » (lieux, état du stock) → 1234. */
const piecesAVendre = (texte) => Number(espaces(texte).match(/(\d[\d\s]*) pièces? à vendre/)?.[1].replace(/\D/g, "") ?? NaN);

await etape("les lieux : le premier reçoit tout le stock, un second pour la réserve", async () => {
  await page.goto(`${B}/stock/lieux`, { waitUntil: "networkidle" });
  verifie(await page.locator(".st-nav a", { hasText: "Lieux" }).count() === 1, "l'onglet « Lieux » paraît dans les écrans du stock");
  const noms = async () => (await page.locator(".lx-lieu .lx-quoi > b").allInnerTexts()).map((x) => x.trim());
  // Sur une base neuve, aucun lieu encore : tout le stock de la boutique ira dans le premier créé.
  let total = null;
  if ((await noms()).length === 0) {
    await page.goto(`${B}/stock/etat`, { waitUntil: "networkidle" });
    total = piecesAVendre(await page.locator(".jr-bilan").innerText());
    await page.goto(`${B}/stock/lieux`, { waitUntil: "networkidle" });
    verifie(espaces(await page.locator("main").innerText()).includes("toutes vos pièces y seront rangées"), `aucun lieu encore : le premier, dit l'écran, recevra tout le stock (${total} pièces)`);
  } else note("INFO  ", `les lieux existent déjà (${(await noms()).join(", ")})`);
  for (const nom of ["Magasin", "Réserve"]) {
    if ((await noms()).length >= 2) break;
    if ((await noms()).includes(nom)) continue;
    const premier = (await noms()).length === 0;
    await clic(page, page.locator(".lx-nouveau input[name=nom]"));
    await tape(page, nom);
    await envoie(page.locator(".lx-nouveau").getByRole("button", { name: premier ? "Créer le lieu" : "Ajouter le lieu" }));
    verifie((await message(page)).includes(`« ${nom} » est créé.`), `le lieu « ${nom} » est créé (« ${espaces(await message(page))} »)`);
    const carteLieu = espaces(await page.locator(".lx-lieu", { has: page.locator(".lx-quoi > b", { hasText: new RegExp(`^${nom}$`) }) }).innerText());
    if (premier && total !== null) {
      verifie(piecesAVendre(carteLieu) === total && carteLieu.includes("Sert les commandes") && carteLieu.includes("Reçoit les arrivages"),
        `le premier lieu reçoit tout le stock (${total} pièces), sert les commandes et reçoit les arrivages (« ${carteLieu.slice(0, 90)} »)`);
    } else if (total !== null) {
      verifie(carteLieu.includes("0 pièce à vendre · 0 référence") && !/Sert les commandes|Reçoit les arrivages/.test(carteLieu),
        `le second part vide, sans rôle (« ${carteLieu.slice(0, 60)} »)`);
    }
  }
  const lieux = (await page.locator(".lx-lieu").allInnerTexts()).map(espaces);
  const recoit = lieux.find((l) => l.includes("Reçoit les arrivages"));
  cible = (await noms()).find((n) => !recoit?.startsWith(n)) ?? null;
  verifie(lieux.length >= 2 && Boolean(recoit) && Boolean(cible), `deux lieux au moins, l'un reçoit les arrivages ; le conteneur ira dans « ${cible} » (${lieux.map((x) => x.slice(0, 40)).join(" | ")})`);
  await capture(page, "achats-lieux");
});

/* ================================================================== */
console.log("\n== 2. Les fournisseurs ==");

await etape("un importateur ajouté, avec ses coordonnées", async () => {
  await page.goto(`${B}/produits/arrivages`, { waitUntil: "networkidle" });
  await clic(page, page.getByRole("link", { name: "Fournisseurs" }).first());
  await page.waitForURL(/\/produits\/fournisseurs$/);
  await page.waitForLoadState("networkidle");
  verifie((await page.locator("h1").innerText()).includes("Fournisseurs"), "« Fournisseurs » s'ouvre depuis les arrivages (suivi des achats allumé)");
  const pli = page.locator("details.carte-pli");
  if (!(await pli.evaluate((d) => d.open))) await clic(page, pli.locator("summary"));
  await clic(page, page.locator("#frn-nom-nouveau"));
  await tape(page, FOURNISSEUR);
  await clic(page, page.locator("#fo-tel-nouveau"));
  await tape(page, "+216 71 555 210");
  await clic(page, page.locator("#fo-mail-nouveau"));
  await tape(page, `achats-${ID}@importateur.test`);
  await clic(page, page.locator("#fo-note-nouveau"));
  await tape(page, "Paiement à 30 jours");
  await envoie(pli.getByRole("button", { name: "Ajouter" }));
  verifie((await message(page)).includes(`« ${FOURNISSEUR} » ajouté. Rattachez-lui ses arrivages en les annonçant.`), `il est ajouté (« ${espaces(await message(page))} »)`);
  const f = fiche(page, FOURNISSEUR);
  const texte = espaces(await f.innerText());
  verifie(texte.includes("+216 71 555 210") && texte.includes(`achats-${ID}@importateur.test`) && texte.includes("Paiement à 30 jours"),
    "sa carte montre son téléphone, son e-mail et sa note");
  verifie((await f.locator(`a[href^="tel:"]`).getAttribute("href")) === "tel:+21671555210" && (await f.locator(`a[href^="mailto:"]`).count()) === 1,
    "le téléphone s'appelle d'un geste, l'e-mail s'écrit d'un geste");
  verifie(await fait(f, "Arrivages attendus") === 0 && await fait(f, "Arrivages reçus") === 0, "rien d'attendu ni de reçu pour l'instant");
});

await etape("le même nom une deuxième fois : refusé", async () => {
  const pli = page.locator("details.carte-pli");
  if (!(await pli.evaluate((d) => d.open))) await clic(page, pli.locator("summary"));
  await clic(page, page.locator("#frn-nom-nouveau"));
  await tape(page, FOURNISSEUR);
  await envoie(pli.getByRole("button", { name: "Ajouter" }));
  verifie((await erreur(page)).includes("Un fournisseur porte déjà ce nom."), `le doublon de nom est refusé (« ${espaces(await erreur(page))} »)`);
  verifie(await fiche(page, FOURNISSEUR).count() === 1, `la liste n'a toujours qu'un « ${FOURNISSEUR} »`);
  verifie((await page.locator("#frn-nom-nouveau").inputValue()) === FOURNISSEUR, "refusé, ce qui a été tapé reste dans le champ, pour corriger");
});

await etape("sa note corrigée", async () => {
  const f = fiche(page, FOURNISSEUR);
  await clic(page, f.locator("summary", { hasText: "Modifier" }));
  const champ = f.locator("input[name=note]");
  await champ.fill("");
  await clic(page, champ);
  await tape(page, "Paiement à 60 jours, commercial : Sami");
  await envoie(f.getByRole("button", { name: "Enregistrer" }));
  verifie((await message(page)).includes(`« ${FOURNISSEUR} » enregistré.`), `la modification est enregistrée (« ${espaces(await message(page))} »)`);
  verifie(espaces(await fiche(page, FOURNISSEUR).innerText()).includes("Paiement à 60 jours, commercial : Sami"), "la carte montre la nouvelle note");
});

await etape("un fournisseur créé en double, retiré", async () => {
  const pli = page.locator("details.carte-pli");
  if (!(await pli.evaluate((d) => d.open))) await clic(page, pli.locator("summary"));
  await page.locator("#frn-nom-nouveau").fill("");
  await clic(page, page.locator("#frn-nom-nouveau"));
  await tape(page, DOUBLON);
  await envoie(pli.getByRole("button", { name: "Ajouter" }));
  verifie((await message(page)).includes(`« ${DOUBLON} » ajouté`), "le doublon est ajouté");
  const d = fiche(page, DOUBLON);
  await clic(page, d.locator("summary", { hasText: "Modifier" }));
  await clic(page, d.getByRole("button", { name: "Retirer ce fournisseur" }));
  const boite = page.getByRole("dialog", { name: `Retirer « ${DOUBLON} » ?` });
  verifie(await attend(() => boite.isVisible()) && (await boite.innerText()).includes("Aucun arrivage n'est à son nom"), "retirer demande d'abord, et dit pourquoi c'est sans risque");
  await envoie(boite.getByRole("button", { name: "Oui, retirer le fournisseur" }));
  verifie((await message(page)).includes(`« ${DOUBLON} » est retiré.`), `il est retiré (« ${espaces(await message(page))} »)`);
  verifie(await fiche(page, DOUBLON).count() === 0 && await fiche(page, FOURNISSEUR).count() === 1, "il quitte la liste ; l'importateur reste");
  // La liste s'allonge d'un fournisseur à chaque passage : l'écran, sur l'importateur, pas la page entière.
  await fiche(page, FOURNISSEUR).scrollIntoViewIfNeeded();
  await capture(page, "achats-fournisseurs");
});

/* ================================================================== */
console.log("\n== 3. Les marges, avant l'arrivage ==");

await etape("les marges : ce que vaut le stock au prix d'achat", async () => {
  await page.goto(`${B}/marges`, { waitUntil: "networkidle" });
  verifie((await page.locator("h1").innerText()).includes("Marges"), "l'écran Marges s'ouvre (suivi des achats allumé)");
  const tuile = page.locator(".mg-tuile", { hasText: "Le stock vaut" });
  marges.valeur = millimes(await tuile.locator(".mg-tuile-valeur").innerText());
  const attention = await page.locator(".message-attention", { hasText: "sans prix d'achat" }).innerText().catch(() => "");
  marges.sansCout = Number(attention.match(/^(\d+) version/)?.[1] ?? 0);
  verifie(await page.locator(".mg-tuile").count() === 3 && await page.locator(".mg-table tbody tr").count() >= 1,
    `trois tuiles (ce mois-ci, 12 mois, le stock) et le tableau mois par mois ; le stock vaut ${marges.valeur / 1000} TND, ${marges.sansCout} déclinaison(s) sans prix d'achat`);
  await capture(page, "achats-marges-avant", true);
});

/* ================================================================== */
console.log("\n== 4. Un arrivage : annoncé, changé ==");

await etape("annoncer le conteneur : fournisseur, prix d'achat, quantités", async () => {
  await page.goto(`${B}/produits/arrivages`, { waitUntil: "networkidle" });
  verifie((await page.locator(".st-nav [aria-current=page]").innerText()).includes("Arrivages") && await page.locator(".st-nav a", { hasText: "Lieux" }).count() === 1,
    "les arrivages, parmi les écrans du stock (avec « Lieux »)");
  await clic(page, page.getByRole("link", { name: "Annoncer un arrivage" }).first());
  await page.waitForURL(/\/arrivages\/nouveau$/);
  await page.waitForLoadState("networkidle");
  const form = page.locator("form.ar-form");
  verifie(await form.locator("#fournisseur-nouveau").count() === 1 && await form.locator(".ar-prix").count() > 0,
    "le formulaire demande le fournisseur, et un prix d'achat sur chaque ligne");
  await clic(page, form.locator("#nom-nouveau"));
  await tape(page, ARRIVAGE);
  await form.locator("#date-nouveau").fill(DATE1);
  await form.locator("#fournisseur-nouveau").selectOption({ label: FOURNISSEUR });
  await clic(page, form.locator("#note-nouveau"));
  await tape(page, "Port de Radès, connaissement 4471");
  for (const x of [A, S]) {
    // On cherche l'article par sa référence (sans Entrée : Entrée compterait une pièce, comme une douchette).
    const filtre = form.getByRole("searchbox", { name: "Filtrer les produits" });
    await filtre.fill("");
    await clic(page, filtre);
    await tape(page, x.sku);
    const ligne = form.locator(".rc-ligne", { hasText: x.sku });
    await ligne.waitFor({ state: "visible" });
    const a = art[x.sku];
    a.vid = (await ligne.locator("input[name^='q:']").getAttribute("name")).slice(2);
    const stock = await ligne.locator(".rc-stock").innerText();
    a.avant = /Épuisée/.test(stock) ? 0 : Number(stock.match(/(\d+) en stock/)?.[1] ?? NaN);
    const indice = await ligne.locator(".ar-prix").getAttribute("placeholder");
    a.coutAvant = /^\d/.test(indice ?? "") ? millimes(indice) : null;
    x.achat = a.coutAvant === null || a.coutAvant !== x.base ? x.base : x.base + 12_500;
    x.prix = tape3(x.achat);
    note("INFO  ", `${x.sku} : ${a.avant} en stock, prix d'achat connu ${a.coutAvant === null ? "aucun" : a.coutAvant / 1000} ; ce conteneur : ${x.achat / 1000}`);
    await clic(page, ligne.locator(".ar-prix"));
    await tape(page, x.prix);
    await clic(page, ligne.locator(".rc-quantite"));
    await tape(page, String(x.annonce));
  }
  await form.getByRole("searchbox", { name: "Filtrer les produits" }).fill("");
  const total = espaces(await form.locator(".rc-total").innerText());
  verifie(total.startsWith("10 pièces sur 2 versions") && millimes(total.split("·")[1] ?? "") === commande((x) => x.annonce),
    `le pied fait le compte : pièces, déclinaisons, montant au prix d'achat (« ${total} »)`);
  await capture(page, "achats-annoncer");
  await envoie(form.getByRole("button", { name: "Annoncer l'arrivage" }));
  await page.waitForURL(/\/produits\/arrivages\?/);
  verifie((await message(page)).includes(`« ${ARRIVAGE} » est annoncé pour le ${jourArrivage(DATE1)}`), `l'arrivage est annoncé (« ${espaces(await message(page))} »)`);
  const c = carte(page, ARRIVAGE);
  const texte = espaces(await c.innerText());
  verifie(texte.includes("Dans 10 jours") && texte.includes(`Prévu le ${jourArrivage(DATE1)}`), "sa carte : dans 10 jours, la date prévue");
  verifie(texte.includes(FOURNISSEUR) && millimes(await c.locator(".ar-achat").innerText().then((x) => x.split("Commande de")[1] ?? "")) === commande((x) => x.annonce),
    `son fournisseur et le montant de la commande (« ${espaces(await c.locator(".ar-achat").innerText())} »)`);
  verifie(texte.includes("Port de Radès, connaissement 4471") && texte.includes("4 attendues") && texte.includes("6 attendues") && texte.includes("10 pièces"),
    "sa note, ce qu'il apporte ligne par ligne, et le total");
});

await etape("le fournisseur voit ce qu'il doit livrer", async () => {
  await page.goto(`${B}/produits/fournisseurs`, { waitUntil: "networkidle" });
  const f = fiche(page, FOURNISSEUR);
  verifie(await fait(f, "Arrivages attendus") === 1 && await fait(f, "Pièces à recevoir") === 10 && await fait(f, "Reste à recevoir") === commande((x) => x.annonce),
    `un arrivage attendu, 10 pièces, ${montant(commande((x) => x.annonce))} TND (${espaces(await f.locator(".frn-faits").innerText())})`);
});

await etape("changer l'arrivage : la date glisse, une quantité revue par le fournisseur", async () => {
  await page.goto(`${B}/produits/arrivages`, { waitUntil: "networkidle" });
  await clic(page, carte(page, ARRIVAGE).getByRole("link", { name: "Changer" }));
  await page.waitForURL(/\/arrivages\/[0-9a-f-]{36}$/);
  await page.waitForLoadState("networkidle");
  verifie((await page.locator("h1").innerText()).includes(`Changer « ${ARRIVAGE} »`), "l'écran « Changer » s'ouvre sur l'arrivage");
  const form = page.locator("form.ar-form");
  const ligneA = form.locator(".rc-ligne", { hasText: A.sku });
  const ligneS = form.locator(".rc-ligne", { hasText: S.sku });
  const choisi = await form.locator("select[name=fournisseur_id] option:checked").innerText();
  verifie((await form.locator("input[name=nom]").inputValue()) === ARRIVAGE && (await form.locator("input[name=date_prevue]").inputValue()) === DATE1 && choisi === FOURNISSEUR,
    "le nom, la date et le fournisseur sont repris");
  verifie((await ligneA.locator(".ar-prix").inputValue()) === A.prix && (await ligneS.locator(".ar-prix").inputValue()) === S.prix
    && (await ligneA.locator(".rc-quantite").inputValue()) === String(A.annonce) && (await ligneS.locator(".rc-quantite").inputValue()) === String(S.annonce),
    "les prix d'achat et les quantités annoncés sont repris, ligne par ligne");
  // Ses articles d'abord, pas au milieu du catalogue (alpha, mourad N092).
  const premieres = (await form.locator(".rc-ligne").evaluateAll((l) => l.filter((x) => !x.hidden).slice(0, 12).map((x) => x.textContent ?? "")));
  verifie(espaces(await form.locator(".ar-groupe").first().innerText()).startsWith("Dans cet arrivage") && [A.sku, S.sku].every((x) => premieres.some((l) => l.includes(x))),
    "les articles de cet arrivage sont en tête de la liste, sous « Dans cet arrivage »");
  await form.locator("input[name=date_prevue]").fill(DATE2);
  await ligneA.locator(".rc-quantite").fill("");
  await clic(page, ligneA.locator(".rc-quantite"));
  await tape(page, String(A.change));
  const total = espaces(await form.locator(".rc-total").innerText());
  verifie(total.startsWith("11 pièces sur 2 versions") && millimes(total.split("·")[1] ?? "") === commande((x) => x.change), `le pied suit (« ${total} »)`);
  await capture(page, "achats-arrivage-changer");
  await envoie(form.getByRole("button", { name: "Enregistrer les changements" }));
  await page.waitForURL(/\/produits\/arrivages\?/);
  verifie((await message(page)).includes(`« ${ARRIVAGE} » enregistré, prévu le ${jourArrivage(DATE2)}.`), `les changements sont enregistrés (« ${espaces(await message(page))} »)`);
  const c = carte(page, ARRIVAGE);
  const texte = espaces(await c.innerText());
  verifie(texte.includes("Dans 12 jours") && texte.includes("5 attendues") && texte.includes("11 pièces")
    && millimes((await c.locator(".ar-achat").innerText()).split("Commande de")[1] ?? "") === commande((x) => x.change),
    `la carte suit : dans 12 jours, 5 grandes valises, ${montant(commande((x) => x.change))} TND au prix d'achat`);
  await c.scrollIntoViewIfNeeded();
  await capture(page, "achats-arrivage-change");
});

await etape("ce que la route refuse d'elle-même", async () => {
  // Une date illisible (le champ du navigateur ne le permet pas : posté à la main).
  const r = await brut(ctx, "POST", `/gestion/${SLUG}/produits/arrivages/action`, { geste: "enregistrer", nom: "Essai", date_prevue: "jeudi prochain" });
  verifie(r.status === 303 && r.location.includes("/arrivages/nouveau?erreur=La date prévue est illisible."), `une date illisible : refusée, retour au formulaire (${r.status})`);
  const g = await brut(ctx, "POST", `/gestion/${SLUG}/produits/arrivages/action`, { geste: "envoler", arrivage_id: "00000000-0000-4000-8000-000000000000" });
  verifie(g.status === 303 && g.location.includes("erreur=Geste inconnu."), "un geste inconnu : refusé");
  // Une page piégée ailleurs, ouverte par le gérant connecté : la session part avec l'envoi.
  const o = await brut(ctx, "POST", `/gestion/${SLUG}/produits/arrivages/action`, { geste: "annuler" }, "https://ailleurs.example");
  verifie(o.status === 403 && o.corps === "Origine refusée", `un envoi venu d'un autre site, même avec la session : refusé (HTTP ${o.status}, « ${o.corps.slice(0, 40)} »)`);
});

await etape("avant l'arrivage : où sont rangées les deux valises", async () => {
  if (!cible) return verifie(false, "aucun lieu où faire entrer le conteneur");
  for (const x of [A, S]) {
    const a = art[x.sku];
    await page.goto(`${B}/stock/etat?q=${encodeURIComponent(x.sku)}`, { waitUntil: "networkidle" });
    const c = page.locator(`li.es-case[title^="${x.sku}"]`);
    const total = Number((await c.locator("b").first().innerText()).trim());
    const lieux = (await c.locator(".es-case-lieu").allInnerTexts()).map(espaces);
    // Une déclinaison qui n'a jamais eu de pièce dans un lieu n'y est pas listée : 0.
    a.iciAvant = Number(lieux.find((l) => l.startsWith(`${cible} `))?.slice(cible.length + 1) ?? 0);
    const somme = lieux.reduce((s, l) => s + Number(l.match(/(\d+)$/)?.[1] ?? 0), 0);
    verifie(total === a.avant && somme === total,
      `${x.sku} : ${total} en stock, comme à l'annonce, réparties entre les lieux ; ${a.iciAvant} dans « ${cible} » (${lieux.join(", ") || "aucune pièce"})`);
  }
});

/* ================================================================== */
console.log("\n== 5. Au téléphone, dans la réserve : la réception ==");

const tel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" });
await tel.addCookies(await ctx.cookies());
let mobile = suit(await tel.newPage(), "téléphone");
async function rouvre() {
  if (plantes.has(page) || page.isClosed()) page = suit(await ctx.newPage(), "bureau");
  if (plantes.has(mobile) || mobile.isClosed()) mobile = suit(await tel.newPage(), "téléphone");
}

await etape("le conteneur reçu au téléphone : une grande valise manque", async () => {
  // Le bureau garde l'écran des arrivages ouvert pendant ce temps (voir l'étape suivante).
  await page.goto(`${B}/produits/arrivages`, { waitUntil: "networkidle" });
  await mobile.goto(`${B}/produits/arrivages`, { waitUntil: "networkidle" });
  verifie(await tientDansLEcran(mobile), "au téléphone, l'écran des arrivages tient dans la largeur");
  const c = carte(mobile, ARRIVAGE);
  await c.locator("summary", { hasText: "Réceptionner" }).tap();
  const form = c.locator("form.ar-recevoir");
  await form.waitFor({ state: "visible" });
  const qA = form.locator(`input[name="q:${art[A.sku].vid}"]`);
  const qS = form.locator(`input[name="q:${art[S.sku].vid}"]`);
  verifie((await qA.inputValue()) === String(A.change) && (await qS.inputValue()) === String(S.change), "les quantités annoncées sont proposées d'abord");
  // Le prix d'achat se lit à côté de la quantité, et se corrige là (alpha, mourad N092).
  const pA = form.locator(`input[name="p:${art[A.sku].vid}"]`);
  verifie(millimes(await pA.inputValue()) === A.achat, `le prix d'achat de l'arrivage est à côté de la quantité (« ${await pA.inputValue()} »)`);
  // « Rien reçu, je coche ce qui est là », et retour (alpha, nadia N111).
  await form.getByRole("button", { name: "Rien reçu, je coche ce qui est là" }).tap();
  verifie((await qA.inputValue()) === "" && (await qS.inputValue()) === "", "« Rien reçu, je coche ce qui est là » : les quantités se vident");
  await capture(mobile, "achats-reception-pointage-telephone");
  await form.getByRole("button", { name: "Tout est là, je corrige" }).tap();
  verifie((await qA.inputValue()) === String(A.change) && (await qS.inputValue()) === String(S.change), "« Tout est là, je corrige » : elles reviennent");
  const lieu = form.locator("select[name=lieu]");
  verifie(await lieu.count() === 1 && /\S/.test(await lieu.locator("option:checked").innerText()), `plusieurs lieux : la réception demande où entrent les pièces (« ${await lieu.locator("option:checked").innerText().catch(() => "")} » d'office)`);
  await lieu.selectOption({ label: cible });
  await qA.tap();
  await qA.fill("");
  await tape(mobile, String(A.recu));
  // La virgule oubliée : dix fois le prix. La question se pose avant, comme à l'inventaire (alpha, mourad N100).
  await pA.fill(tape3(A.achat * 10));
  await form.getByRole("button", { name: "Enregistrer la réception" }).tap();
  const question = form.locator(".confirmation");
  verifie(await question.isVisible() && espaces(await question.innerText()).includes("Ce prix d'achat est très différent") && espaces(await question.innerText()).includes(`tapé ${montant(A.achat * 10)}`),
    `un prix dix fois trop grand : la question avant d'enregistrer (« ${espaces(await question.innerText())} »)`);
  await capture(mobile, "achats-reception-prix-surprenant-telephone");
  await question.getByRole("button", { name: "Revoir" }).tap();
  verifie(!(await question.isVisible()), "« Revoir » ferme la question, rien n'est parti");
  await pA.fill(A.prix);
  await capture(mobile, "achats-reception-telephone");
  await envoie(form.getByRole("button", { name: "Enregistrer la réception" }), mobile);
  const m = espaces(await message(mobile));
  if (m.includes(`« ${ARRIVAGE} » reçu :`)) for (const x of [A, S]) Object.assign(art[x.sku], { delta: art[x.sku].delta + x.recu, recuFait: true }); // à défaire à la fin
  verifie(m.includes(`« ${ARRIVAGE} » reçu : 10 pièces au stock.`) && m.includes(`Il manquait 1 pièce : « ${RELIQUAT} »`) && m.includes(`prévu le ${jourArrivage(DATE2)}.`),
    `la réception est enregistrée, le reliquat annoncé (« ${m} »)`);
  // Une seule pièce manque : « l'attend » (élision), comme on l'écrit — pas « la attend ».
  const phrase = m.match(/Il manquait 1 pièce : « [^»]+ » [^,]+,/)?.[0] ?? "";
  verifie(phrase === `Il manquait 1 pièce : « ${RELIQUAT} » l'attend,`, `le message accorde le reliquat d'une seule pièce (« ${phrase} »)`);
  const recu = espaces(await carte(mobile, ARRIVAGE).innerText());
  verifie(/Reçu/.test(recu) && recu.includes("Reçu en partie : 1 pièce manquait.") && await carte(mobile, ARRIVAGE).locator("summary", { hasText: "Réceptionner" }).count() === 0,
    "l'arrivage passe aux « Reçus », reçu en partie, sans geste de réception");
  const rappel = espaces(await carte(mobile, ARRIVAGE).locator(".ar-reliquat-msg").innerText().catch(() => ""));
  verifie(rappel === `Reçu en partie : 1 pièce manquait. « ${RELIQUAT} » l'attend encore.`, `la carte accorde, elle aussi, la pièce qui manque (« ${rappel} »)`);
  const r = carte(mobile, RELIQUAT);
  const rt = espaces(await r.innerText());
  verifie(rt.includes(`Reliquat de « ${ARRIVAGE} »`) && rt.includes(FOURNISSEUR) && rt.includes("1 attendue") && millimes(rt.split("Commande de")[1]?.split("TND")[0] ?? "") === (A.change - A.recu) * A.achat,
    `le reliquat attend : même fournisseur, la pièce manquante, à son prix d'achat (« ${rt.slice(0, 160)} »)`);
  // Pas la page entière : les arrivages reçus et annulés s'y ajoutent à chaque passage (plus de 8 000 px
  // au téléphone sur une base déjà servie, de quoi faire planter le navigateur) ; l'écran, sur le reliquat.
  await r.scrollIntoViewIfNeeded();
  await capture(mobile, "achats-reliquat-telephone");
});

await etape("un second écran resté ouvert : la même réception refusée", async () => {
  // Le bureau, qui n'a pas rechargé, voit encore le conteneur « attendu ».
  const c = carte(page, ARRIVAGE);
  await clic(page, c.locator("summary", { hasText: "Réceptionner" }));
  await envoie(c.getByRole("button", { name: "Enregistrer la réception" }));
  verifie((await erreur(page)).includes("Cet arrivage est déjà reçu ou annulé."), `recevoir deux fois est refusé (« ${espaces(await erreur(page))} »)`);
});

await etape("le bon disait un autre prix : il se corrige après la réception, avec sa trace", async () => {
  await page.goto(`${B}/produits/arrivages`, { waitUntil: "networkidle" });
  const corrige = async (m) => {
    const c = carte(page, ARRIVAGE);
    await clic(page, c.locator("summary", { hasText: "Corriger un prix" }));
    const champ = c.locator(`form.ar-corriger input[name="p:${art[S.sku].vid}"]`);
    const avant = millimes(await champ.inputValue());
    await champ.fill(tape3(m));
    await capture(page, "achats-corriger-prix");
    await envoie(c.locator("form.ar-corriger").getByRole("button", { name: "Corriger ce prix" }));
    return avant;
  };
  verifie(await corrige(S.achat + 2_000) === S.achat, "le prix du bon est repris dans la case");
  const dit = espaces(await message(page));
  verifie(dit.includes(`« ${ARRIVAGE} » : prix corrigé.`) && dit.includes("Le prix d'achat moyen et la marge suivent."), `corrigé (« ${dit} »)`);
  const trace = espaces(await carte(page, ARRIVAGE).locator(".ar-corrections").innerText());
  verifie(!(await carte(page, ARRIVAGE).locator("form.ar-corriger").isVisible()), "le volet se referme, le prix corrigé");
  verifie(trace.includes(`${montant(S.achat + 2_000)} au lieu de ${montant(S.achat)}`) && trace.includes("corrigé aujourd'hui à"), `la carte garde la trace (« ${trace} »)`);
  verifie(await corrige(S.achat) === S.achat + 2_000 && await carte(page, ARRIVAGE).locator(".ar-corrections li").count() === 2, "et se corrige encore : deux traces, le premier prix revient");
  // Entrée dans la case presse le bouton d'envoi du formulaire : la question se pose quand même, rien ne part.
  const c = carte(page, ARRIVAGE);
  await clic(page, c.locator("summary", { hasText: "Corriger un prix" }));
  const champ = c.locator(`form.ar-corriger input[name="p:${art[S.sku].vid}"]`);
  await champ.fill(tape3(S.achat * 100));
  await champ.press("Enter");
  await c.locator("form.ar-corriger .confirmation").waitFor({ state: "visible" });
  await c.locator("form.ar-corriger .confirmation").getByRole("button", { name: "Revoir" }).click();
  await page.goto(`${B}/produits/arrivages`, { waitUntil: "networkidle" });
  verifie(await carte(page, ARRIVAGE).locator(".ar-corrections li").count() === 2, "la touche Entrée sur un prix cent fois trop grand : la question, et rien n'est enregistré");
});

await etape("le stock a bougé : le journal, dans la réserve", async () => {
  await mobile.goto(`${B}/stock/journal?motif=reception&q=${encodeURIComponent(A.sku)}`, { waitUntil: "networkidle" });
  const lignesA = (await mobile.locator(".jr-ligne", { hasText: `Arrivage « ${ARRIVAGE} »` }).allInnerTexts()).map(espaces);
  art[A.sku].apres = art[A.sku].avant + A.recu;
  verifie(lignesA.length === 1 && lignesA[0].startsWith(`+${A.recu} Réception`) && lignesA[0].includes(`reste ${art[A.sku].apres}`) && lignesA[0].includes(cible),
    `une seule entrée au journal pour la grande valise : +${A.recu}, reste ${art[A.sku].apres}, dans « ${cible} » (${lignesA[0]?.slice(0, 120)})`);
  await mobile.goto(`${B}/stock/journal?motif=reception&q=${encodeURIComponent(S.sku)}`, { waitUntil: "networkidle" });
  const lignesS = (await mobile.locator(".jr-ligne", { hasText: `Arrivage « ${ARRIVAGE} »` }).allInnerTexts()).map(espaces);
  art[S.sku].apres = art[S.sku].avant + S.recu;
  verifie(lignesS.length === 1 && lignesS[0].startsWith(`+${S.recu} Réception`) && lignesS[0].includes(`reste ${art[S.sku].apres}`),
    `et pour la cabine souple : +${S.recu}, reste ${art[S.sku].apres}`);
  await capture(mobile, "achats-journal-reception");
});

await etape("la fiche de chaque article : stock, prix d'achat moyen, marge", async () => {
  for (const x of [A, S]) {
    const a = art[x.sku];
    // Le coût moyen pondéré : l'ancien stock à l'ancien coût, l'arrivage à son prix (gestion_recevoir_arrivage).
    a.cout = a.coutAvant === null || a.avant <= 0 ? x.achat : Math.round((a.coutAvant * a.avant + x.achat * x.recu) / (a.avant + x.recu));
    await page.goto(`${B}/stock/journal?motif=reception&q=${encodeURIComponent(x.sku)}`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".jr-ligne", { hasText: `Arrivage « ${ARRIVAGE} »` }).locator("a[href*='/produits/']").first());
    await page.waitForURL(/\/produits\/[0-9a-f-]{36}/);
    await page.waitForLoadState("networkidle");
    await onglet(page, "Prix et stock");
    const v = page.locator(".var", { has: page.locator(`[id="achat-${a.vid}"]`) });
    const prix = millimes(await v.locator("input[name=prix]").inputValue());
    const cout = millimes(await v.locator(`[id="achat-${a.vid}"]`).inputValue());
    const marge = espaces(await v.locator(`[id="marge-${a.vid}"]`).innerText());
    verifie(cout === a.cout, `${x.sku} : prix d'achat moyen ${cout / 1000} TND (attendu ${a.cout / 1000})`);
    // Maymar ne s'occupe pas de TVA : ni HT ni TTC, ce qu'elle vend moins ce qu'elle a payé (bêta, Slim S007).
    verifie(marge === `marge ${taux(prix, a.cout)}`, `${x.sku} : la marge sur ${prix / 1000} TND se lit à côté (« ${marge} »)`);
    const stock = Number((await v.locator(".var-qte b").innerText()).trim());
    verifie(stock === a.apres, `${x.sku} : ${stock} en stock sur la fiche (attendu ${a.apres})`);
    a.ici = Number((await v.locator(".var-lieux li", { hasText: cible }).locator("b").innerText().catch(() => "-1")).trim());
    verifie(a.ici === a.iciAvant + x.recu, `${x.sku} : la fiche dit où sont les pièces, ${a.ici} dans « ${cible} » (${a.iciAvant} + ${x.recu} reçues ; ${espaces(await v.locator(".var-lieux").innerText().catch(() => ""))})`);
  }
  await capture(page, "achats-fiche-marge");
});

await etape("la TVA de l'article : le hors taxe sous le prix, la marge juste, le réglage de la boutique", async () => {
  // Sur la fiche ouverte (la cabine souple) : sans taux, l'écran ne réclame rien ; à 19 %, la marge passe au hors taxe.
  const a = art[S.sku];
  const v = page.locator(".var", { has: page.locator(`[id="achat-${a.vid}"]`) });
  verifie(espaces(await page.locator("#tva").innerText()).includes("Votre boutique ne s'occupe pas de TVA : rien à choisir ici."), "sans taux, la fiche ne réclame pas de TVA");
  verifie(!/\b(HT|TTC)\b/.test(await v.innerText()), "et ne parle ni de HT ni de TTC");
  const prix = millimes(await v.locator("input[name=prix]").inputValue());
  const ht = (taux) => Math.round((prix * 100) / (100 + taux));
  await page.locator("#tva-taux").selectOption("19");
  await envoie(page.locator("#tva").getByRole("button", { name: "Enregistrer" }));
  verifie((await message(page)).includes("TVA de l'article : 19 %."), `le taux est posé (« ${espaces(await message(page))} »)`);
  await onglet(page, "Prix et stock");
  verifie(millimes((await v.locator(".var-ht").first().innerText()).replace("HT", "")) === ht(19), `${ht(19) / 1000} HT s'écrit sous ${prix / 1000} TTC`);
  const marge = espaces(await v.locator(".var-marge").innerText());
  verifie(marge === `marge ${taux(ht(19), a.cout)}`, `la marge se compte hors taxe (« ${marge} », ${taux(prix, a.cout)} sur le TTC)`);
  await capture(page, "achats-fiche-tva");
  // Le taux de la boutique vaut pour les articles sans le leur ; celui de la fiche l'emporte.
  await page.locator("#tva-taux").selectOption("");
  await envoie(page.locator("#tva").getByRole("button", { name: "Enregistrer" }));
  await page.goto(`${B}/reglages/legal`, { waitUntil: "networkidle" });
  const section = page.locator("section:has(#t-tva)");
  await section.locator("#tva-defaut").selectOption("7");
  await envoie(section.getByRole("button", { name: "Enregistrer" }));
  await capture(page, "achats-reglage-tva");
  await page.goto(`${B}/marges`, { waitUntil: "networkidle" });
  verifie(await page.locator("#mg-tva").count() === 0 && (await page.locator(".mg-table thead").innerText()).includes("Prix d'achat HT"),
    "les marges : plus rien à réclamer, l'achat est dit hors taxe");
  await page.goto(`${B}/reglages/legal`, { waitUntil: "networkidle" });
  await section.locator("#tva-defaut").selectOption("");
  await envoie(section.getByRole("button", { name: "Enregistrer" }));
  verifie(await section.locator(".ui-etat").first().innerText() === "Sans TVA", "« non » enregistré : la boutique ne facture pas la TVA");
  await page.goto(`${B}/marges`, { waitUntil: "networkidle" });
  verifie(await page.locator("#mg-tva").count() === 0 && !/\b(HT|TTC)\b/.test(await page.locator(".mg-table thead").innerText())
    && espaces(await page.locator("main").innerText()).includes("Votre boutique ne s'occupe pas de TVA"),
    "sans TVA, les marges ne réclament rien et ne parlent ni de HT ni de TTC");
});

await etape("le poids d'une pièce : sur la fiche, en kg ou en g, et la liste de celles qui n'en ont pas", async () => {
  await page.goto(`${B}/stock/etat?q=${encodeURIComponent(S.sku)}`, { waitUntil: "networkidle" });
  await clic(page, page.locator(".es-article", { has: page.locator(`li.es-case[title^="${S.sku}"]`) }).locator(".ss-produit a"));
  await page.waitForURL(/\/produits\/[0-9a-f-]{36}/);
  await page.waitForLoadState("networkidle");
  await onglet(page, "Prix et stock");
  const v = page.locator(".var", { has: page.locator(".var-sku", { hasText: new RegExp(`^${S.sku}$`) }) });
  const enregistre = async (valeur, unite) => {
    await v.locator("input[name=poids]").fill(valeur);
    await v.locator("select[name=poids_unite]").selectOption(unite);
    await envoie(v.locator("form.var-prix").getByRole("button", { name: "Enregistrer" }));
    await onglet(page, "Prix et stock");
    return `${await v.locator("input[name=poids]").inputValue()} ${await v.locator("select[name=poids_unite]").inputValue()}`;
  };
  const avantPoids = [await v.locator("input[name=poids]").inputValue(), await v.locator("select[name=poids_unite]").inputValue()];
  verifie(await enregistre("lourd", "kg").then(() => erreur(page)).then((m) => m.includes("Poids illisible")), "un poids illisible est refusé, avec un exemple");
  const [enKg, enG] = [await enregistre("2,45", "kg"), await enregistre("800", "g")];
  verifie(enKg === "2,45 kg" && enG === "800 g", `2,45 kg puis 800 g, relus tels quels (« ${enKg} », « ${enG} »)`);
  await capture(page, "achats-fiche-poids");
  // Sans poids : les réglages de livraison le comptent, et leur lien mène à la liste où il se retrouve.
  await enregistre("", "kg");
  const nom = espaces(await page.locator("h1").innerText()).replace(/ (En vitrine|Brouillon).*$/, "");
  const fiche = page.url().split(/[?#]/)[0];
  await page.goto(`${B}/reglages/livraison`, { waitUntil: "networkidle" });
  await clic(page, page.locator("section:has(#t-poids) .rg-poids-manque a"));
  await page.waitForURL(/manque=poids/);
  await page.waitForLoadState("networkidle");
  verifie((await page.locator(".onglets a[aria-current=page]").innerText()).includes("Sans poids") && espaces(await page.locator("#grille").innerText()).includes(nom),
    `le lien des réglages mène à la saisie en série des articles sans poids, « ${nom} » dedans`);
  await page.goto(fiche, { waitUntil: "networkidle" });
  await onglet(page, "Prix et stock");
  const rendu = await enregistre(...avantPoids);
  verifie(rendu.startsWith(avantPoids[0]), "le poids d'avant est remis");
});

await etape("les marges : la valeur du stock a suivi l'arrivage", async () => {
  await page.goto(`${B}/marges`, { waitUntil: "networkidle" });
  const valeur = millimes(await page.locator(".mg-tuile", { hasText: "Le stock vaut" }).locator(".mg-tuile-valeur").innerText());
  const ecart = [A, S].reduce((s, x) => {
    const a = art[x.sku];
    return s + a.apres * a.cout - (a.coutAvant === null ? 0 : Math.max(a.avant, 0) * a.coutAvant);
  }, 0);
  verifie(valeur - marges.valeur === ecart, `le stock vaut ${valeur / 1000} TND : ${ecart / 1000} TND de plus, ce que valent les pièces reçues au prix d'achat`);
  const attention = await page.locator(".message-attention", { hasText: "sans prix d'achat" }).innerText().catch(() => "");
  const sansCout = Number(attention.match(/^(\d+) version/)?.[1] ?? 0);
  const couvertes = [A, S].filter((x) => art[x.sku].coutAvant === null && art[x.sku].avant > 0).length;
  verifie(sansCout === marges.sansCout - couvertes, `les déclinaisons sans prix d'achat : ${marges.sansCout} → ${sansCout}`);
  await capture(page, "achats-marges-apres", true);
});

await etape("le reliquat ne viendra pas : annulé", async () => {
  await page.goto(`${B}/produits/arrivages`, { waitUntil: "networkidle" });
  const r = carte(page, RELIQUAT);
  await clic(page, r.locator("summary", { hasText: "Annuler l'arrivage" }));
  verifie((await r.locator("form.ar-annuler").innerText()).includes("Personne ne l'attend"), "annuler dit d'abord ce que ça change");
  await envoie(r.getByRole("button", { name: "Oui, il ne viendra pas" }));
  verifie((await message(page)).includes(`« ${RELIQUAT} » annulé.`), `le reliquat est annulé (« ${espaces(await message(page))} »)`);
  const passe = carte(page, RELIQUAT);
  verifie((await passe.getAttribute("data-etat")) === "annule" && await passe.locator("summary").count() === 0, "il passe aux « annulés », sans plus de geste");
  verifie(espaces(await carte(page, ARRIVAGE).innerText()).includes(`« ${RELIQUAT} » : annulé.`), "le conteneur le dit : son reliquat est annulé");
  await page.goto(`${B}/produits/fournisseurs`, { waitUntil: "networkidle" });
  const f = fiche(page, FOURNISSEUR);
  verifie(await fait(f, "Arrivages attendus") === 0 && await fait(f, "Pièces à recevoir") === 0 && await fait(f, "Arrivages reçus") === 1
    && (await f.locator(".frn-faits div", { hasText: "Reste à recevoir" }).innerText()).includes("—"),
    `l'importateur : plus rien d'attendu, un arrivage reçu (${espaces(await f.locator(".frn-faits").innerText())})`);
  verifie((await f.locator("p.frn-retirer").textContent().catch(() => "")).includes("Il a des arrivages à son nom") && await f.locator("button.frn-retirer").count() === 0,
    "un fournisseur qui a des arrivages ne se retire plus : l'historique le garde");
  await capture(page, "achats-fournisseur-apres");
});

/* ================================================================== */
console.log("\n== 6. Au téléphone : l'inventaire de la réserve ==");

/* Une ligne de l'inventaire (liste, ou case d'une grille de tailles) ; « sur l'étagère » : le stock du
   lieu et ce qui y est promis à des commandes pas encore parties (« dont N promises »). */
const ligneInv = (sku) => mobile.locator(`li.inv-ligne:has-text("${sku}"), li.inv-case[title^="${sku}"]`).first();
const etagere = async (sku) => Number((await ligneInv(sku).locator(".inv-attendu b").first().innerText()).trim());
const promises = async (sku) => {
  const r = ligneInv(sku).locator(".inv-reserve");
  return (await r.count()) ? Number((await r.innerText()).match(/\d+/)?.[0] ?? 0) : 0;
};

let compteA = 0, compteS = 0;
await etape("compter la réserve : un écart, une confirmation", async () => {
  await mobile.goto(`${B}/stock/inventaire`, { waitUntil: "networkidle" });
  verifie((await mobile.locator(".vide").innerText()).includes("Choisissez le rayon à compter"), "l'inventaire demande d'abord le rayon à compter");
  await mobile.locator(".inv-rayons a", { hasText: "Valises" }).first().tap();
  await mobile.waitForURL(/rayon=/);
  await mobile.waitForLoadState("networkidle");
  const lieu = mobile.locator(".es-etats a", { hasText: cible });
  verifie(await mobile.locator(".es-etats a").count() >= 2, "plusieurs lieux : on compte un lieu à la fois");
  await lieu.tap();
  await mobile.waitForURL(/lieu=/);
  await mobile.waitForLoadState("networkidle");
  await attend(async () => (await mobile.locator(".es-etats a[aria-current]").innerText()).trim() === cible);
  verifie((await mobile.locator(".es-etats a[aria-current]").innerText()).trim() === cible && (await mobile.locator("main").innerText()).includes(`à compter dans ${cible}`),
    `la liste est celle de « ${cible} »`);
  verifie(await tientDansLEcran(mobile), "au téléphone, l'inventaire tient dans la largeur");
  const lA = await etagere(A.sku), lS = await etagere(S.sku);
  const pA = await promises(A.sku), pS = await promises(S.sku);
  verifie(lA === art[A.sku].ici + pA && lS === art[S.sku].ici + pS,
    `sur l'étagère de « ${cible} », ce que dit la fiche (${A.sku} ${lA}, ${S.sku} ${lS}${pA || pS ? `, dont ${pA + pS} promises` : ""})`);
  compteA = lA;
  compteS = lS - 1;
  await ligneInv(A.sku).locator("input[name^='v_']").tap();
  await tape(mobile, String(lA));
  verifie((await ligneInv(A.sku).locator(".inv-ecart").innerText()).trim() === "✓", "le compte juste : une coche");
  await ligneInv(S.sku).locator("input[name^='v_']").tap();
  await tape(mobile, String(compteS));
  verifie((await ligneInv(S.sku).locator(".inv-ecart").innerText()).trim() === "−1", "une pièce de moins : « −1 » se lit à la frappe");
  const pied = async () => espaces(await mobile.locator(".ss-bas p.discret").innerText());
  verifie(await pied() === "2 comptés · 1 écart (−1 pièce) · gardé sur cet appareil", `le pied fait le compte (« ${await pied()} »)`);
  // « 2,5 » n'est pas vingt-cinq (alpha, mourad N068).
  const autre = mobile.locator("input[name^='v_']").filter({ visible: true });
  const vide = await autre.evaluateAll((l) => l.findIndex((c) => !c.value));
  if (vide >= 0) {
    await autre.nth(vide).tap();
    await tape(mobile, "2,5");
    verifie(await autre.nth(vide).inputValue() === "2,5" && (await pied()).includes("un nombre entier de pièces") && await mobile.locator(".ss-bas button[type=submit]").isDisabled(),
      `« 2,5 » reste écrit, dit faux, et rien ne part (« ${await pied()} »)`);
    await autre.nth(vide).fill("");
  }
  // La page se ferme au milieu du comptage : on le reprend.
  await mobile.reload({ waitUntil: "networkidle" });
  await mobile.locator(".inv-repris").waitFor();
  verifie(await ligneInv(A.sku).locator("input[name^='v_']").inputValue() === String(lA) && await ligneInv(S.sku).locator("input[name^='v_']").inputValue() === String(compteS)
    && espaces(await mobile.locator(".inv-repris").innerText()).startsWith("Comptage repris : 2 versions comptées"), `la page rechargée, le comptage est toujours là (« ${espaces(await mobile.locator(".inv-repris").innerText())} »)`);
  verifie(await tientDansLEcran(mobile), "et tient dans la largeur");
  await mobile.locator(".inv-note input[name=note]").tap();
  await tape(mobile, NOTE_INVENTAIRE);
  await capture(mobile, "achats-inventaire-telephone");
  await envoie(mobile.getByRole("button", { name: "Corriger 1 écart" }), mobile);
  momentInventaire = Date.now();
  const m = espaces(await message(mobile));
  if (m.includes("Inventaire enregistré")) art[S.sku].delta -= 1; // à défaire à la fin
  verifie(m.includes("Inventaire enregistré : 1 écart corrigé (−1 pièce), 1 confirmé. Les corrections sont au journal du stock."), `l'inventaire est enregistré (« ${m} »)`);
  verifie(new URL(mobile.url()).searchParams.get("lieu") !== null && (await mobile.locator(".es-etats a[aria-current]").innerText()).trim() === cible,
    "on revient sur le même rayon, dans le même lieu");
  verifie(await etagere(S.sku) === compteS && await etagere(A.sku) === lA, `l'étagère dit maintenant ce qui a été compté (${S.sku} ${compteS})`);
  // Ce qui a été compté se voit sur la ligne, même quand le compte était juste (alpha, mourad N091).
  for (const x of [A, S]) {
    const fait = espaces((await ligneInv(x.sku).locator(".inv-fait .sr-only, .inv-fait").first().textContent()) ?? "");
    verifie(/Compté à \d{2}:\d{2} par /.test(fait), `${x.sku} : l'heure et la personne qui a compté (« ${fait} »)`);
  }
  await capture(mobile, "achats-inventaire-compte-telephone");
  art[S.sku].final = art[S.sku].apres - 1;
  art[A.sku].final = art[A.sku].apres;
});

await etape("la feuille d'inventaire : compté, écart, valeur au prix d'achat ; à l'écran et dans un tableur", async () => {
  await mobile.getByRole("link", { name: "Feuille d'inventaire" }).tap();
  await mobile.waitForURL(/encaissements\/inventaire/);
  await mobile.waitForLoadState("networkidle");
  verifie(await tientDansLEcran(mobile), "au téléphone, la feuille tient dans la largeur");
  await capture(mobile, "achats-feuille-inventaire-telephone");
  await page.goto(mobile.url(), { waitUntil: "networkidle" });
  const de = async (sku) => (await page.locator(".fi-table tr", { hasText: sku }).last().locator("td").allInnerTexts()).map(espaces);
  const lA = await de(A.sku), lS = await de(S.sku);
  // Rejoué le même jour, la feuille additionne les écarts de chaque passage : attendu et écart font toujours le compte.
  const nombre = (x) => Number(x.replace("−", "-").replace(/[^\d-]/g, ""));
  const juste = (l, compte) => nombre(l[1]) === compte && nombre(l[0]) + nombre(l[2]) === compte;
  verifie(juste(lA, compteA) && juste(lS, compteS) && nombre(lS[2]) <= -1,
    `le compte juste y est aussi, et l'écart (${A.sku} : ${lA.slice(0, 3).join(" / ")} ; ${S.sku} : ${lS.slice(0, 3).join(" / ")})`);
  verifie(millimes(lS[4]) === millimes(lS[3]) * compteS, `la valeur : ${compteS} × ${lS[3]} = ${lS[4]}`);
  await capture(page, "achats-feuille-inventaire");
  const [telechargement] = await Promise.all([page.waitForEvent("download"), clic(page, page.getByRole("link", { name: "Tableur" }))]);
  const { lignes } = litCsv(await readFile(await telechargement.path(), "utf8"));
  const total = (await page.locator(".fi-table tfoot td").allInnerTexts()).map(espaces);
  const colonne = Object.keys(lignes[0]).find((k) => k.startsWith("Valeur")) ?? "";
  verifie(lignes.reduce((n, l) => n + Number(l["Compté"]), 0) === Number(total[1].replace(/\s/g, "")) && lignes.reduce((n, l) => n + millimes(l[colonne] || "0"), 0) === millimes(total[4]),
    `le tableur et l'écran disent le même total (${total[1]} pièces, ${total[4]} TND)`);
});

await etape("l'écart, au journal du stock", async () => {
  await mobile.goto(`${B}/stock/journal?motif=correction`, { waitUntil: "networkidle" });
  const ligne = espaces(await mobile.locator(".jr-ligne", { hasText: NOTE_INVENTAIRE }).first().innerText());
  verifie(ligne.startsWith("−1 Inventaire") && ligne.includes(S.sku) && ligne.includes(`reste ${art[S.sku].final}`) && ligne.includes(cible),
    `−1, « Inventaire », sa note, l'article, ce qui reste, le lieu (« ${ligne.slice(0, 150)} »)`);
  verifie(await mobile.locator(".jr-ligne", { hasText: NOTE_INVENTAIRE }).count() === 1, "le compte juste n'a rien écrit au journal : une seule ligne pour cet inventaire");
  await capture(mobile, "achats-journal-inventaire");
});

/* ================================================================== */
console.log("\n== 7. Les données, dans un tableur ==");

await etape("le journal du stock, téléchargé et relu", async () => {
  await page.goto(`${B}/reglages/donnees`, { waitUntil: "networkidle" });
  const donnees = page.locator("section:has(#t-donnees)");
  const [telechargement] = await Promise.all([
    page.waitForEvent("download"),
    clic(page, donnees.locator(".rg-export", { hasText: "Journal du stock" }).getByRole("link", { name: /Télécharger/ })),
  ]);
  verifie(new RegExp(`^${SLUG}-stock-\\d{4}-\\d{2}-\\d{2}\\.csv$`).test(telechargement.suggestedFilename()), `un fichier nommé ${telechargement.suggestedFilename()}`);
  const texte = await readFile(await telechargement.path(), "utf8");
  const { tete, lignes } = litCsv(texte);
  verifie(texte.startsWith("﻿") && tete.join(";") === "Date;Référence;Produit;Motif;Mouvement;Stock après;Lieu;Commande;Auteur;Commentaire",
    "UTF-8 avec BOM, les colonnes du journal en français");
  const recues = lignes.filter((l) => l.Commentaire === `Arrivage « ${ARRIVAGE} »`);
  const ra = recues.find((l) => l["Référence"] === A.sku), rs = recues.find((l) => l["Référence"] === S.sku);
  verifie(recues.length === 2 && ra?.Motif === "Réception" && ra?.Mouvement === String(A.recu) && ra?.["Stock après"] === String(art[A.sku].apres)
    && rs?.Mouvement === String(S.recu) && ra?.Auteur === GERANT && ra?.Produit === "Valise rigide ABS 4 roues",
    `les deux entrées du conteneur : motif, quantité, stock après, auteur (${recues.map((l) => `${l["Référence"]} +${l.Mouvement}`).join(", ")})`);
  const inv = lignes.filter((l) => l.Commentaire === NOTE_INVENTAIRE);
  verifie(inv.length === 1 && inv[0].Motif === "Inventaire" && inv[0].Mouvement === "-1" && inv[0]["Référence"] === S.sku && inv[0]["Stock après"] === String(art[S.sku].final) && inv[0].Lieu === cible,
    `l'écart d'inventaire : « Inventaire », -1 (un nombre pour le tableur), stock après ${art[S.sku].final}, dans « ${inv[0]?.Lieu} »`);
  // L'heure de l'inventaire, à Tunis (UTC+1, le serveur compte en UTC) : à la minute près.
  const HEURE = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Tunis", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const proches = [-2, -1, 0, 1].map((k) => HEURE.format(new Date(momentInventaire + k * 60_000)));
  verifie(proches.includes(inv[0]?.Date), `la date de l'inventaire, à l'heure de Tunis (« ${inv[0]?.Date} », attendu vers ${HEURE.format(new Date(momentInventaire))})`);
  await capture(page, "achats-donnees");
});

await etape("le stock à une date : aujourd'hui, et un jour d'avant la boutique", async () => {
  // Ce que le comptable demande au 31 décembre (alpha, mourad N068).
  await page.goto(`${B}/encaissements`, { waitUntil: "networkidle" });
  await clic(page, page.getByRole("link", { name: "Stock à une date" }));
  await page.waitForURL(/encaissements\/stock/);
  await clic(page, page.locator("main").getByRole("link", { name: "Aujourd'hui", exact: true }));
  await page.waitForURL(/le=/);
  await page.waitForLoadState("networkidle");
  const total = await page.locator(".sa-table tfoot td").allInnerTexts();
  const [telechargement] = await Promise.all([page.waitForEvent("download"), clic(page, page.getByRole("link", { name: "Le détail, dans un tableur" }))]);
  verifie(new RegExp(`^${SLUG}-stock-au-\\d{4}-\\d{2}-\\d{2}\\.csv$`).test(telechargement.suggestedFilename()), `un fichier nommé ${telechargement.suggestedFilename()}`);
  const { lignes } = litCsv(await readFile(await telechargement.path(), "utf8"));
  const somme = (titre) => lignes.reduce((n, l) => n + millimes(l[titre] || "0"), 0);
  const pieces = lignes.reduce((n, l) => n + Number(l["Pièces"]), 0);
  verifie(Number(total[0].replace(/\s/g, "")) === pieces && millimes(total[1]) === somme("Valeur d'achat HT") && millimes(total[2]) === somme("Valeur de vente TTC"),
    `le fichier et l'écran disent le même total : ${pieces} pièces, ${total[1]} à l'achat`);
  const la = lignes.find((l) => l["Référence"] === A.sku);
  verifie(Number(la?.["À vendre"]) === art[A.sku].final && /^\d[\d\s]*,\d{3}$/.test(la["PA HT"]), `${A.sku} : ${la?.["À vendre"]} à vendre, comme sa fiche, achetée ${la?.["PA HT"]}`);
  await capture(page, "achats-stock-au");
  await page.goto(`${B}/encaissements/stock?le=2020-12-31`, { waitUntil: "networkidle" });
  verifie(espaces(await page.locator("main").innerText()).includes("Votre stock est suivi ici depuis le"), "avant le premier arrivage : rien, et depuis quand le stock est suivi");
});

await etape("le catalogue en tableur : le stock de chaque article", async () => {
  await page.goto(`${B}/reglages/donnees`, { waitUntil: "networkidle" });
  const donnees = page.locator("section:has(#t-donnees)");
  const [telechargement] = await Promise.all([
    page.waitForEvent("download"),
    clic(page, donnees.locator(".rg-export", { hasText: "Catalogue" }).getByRole("link", { name: /Télécharger/ })),
  ]);
  const { lignes } = litCsv(await readFile(await telechargement.path(), "utf8"));
  const la = lignes.find((l) => l["Référence"] === A.sku), ls = lignes.find((l) => l["Référence"] === S.sku);
  // Une colonne de stock par lieu : leur somme est le stock de la fiche.
  const stock = (l) => Object.entries(l ?? {}).filter(([k]) => k.startsWith("Stock à vendre")).reduce((s, [, n]) => s + Number(n), 0);
  verifie(stock(la) === art[A.sku].final && stock(ls) === art[S.sku].final && la?.["En vente"] === "oui" && Object.keys(la).filter((k) => k.startsWith("Stock à vendre : ")).length >= 2,
    `le stock exporté est celui de la fiche, lieu par lieu : ${A.sku} ${stock(la)}, ${S.sku} ${stock(ls)}`);
  verifie(["Code-barres", "PA HT", "TVA", "Poids (g)", "Description", "Photos (adresses)", "Adresse de la fiche"].every((k) => k in la) && /^\d[\d\s]*,\d{3}$/.test(la["PA HT"]),
    `code-barres, prix d'achat, TVA, poids, description, photos : tout y est (achat ${la["PA HT"]})`);
  // Le même fichier, redonné à « Importer un fichier » : rien ne change.
  await page.goto(`${B}/produits/importer`, { waitUntil: "networkidle" });
  await page.locator("#fichier").setInputFiles({ name: "maymar-catalogue.csv", mimeType: "text/csv", buffer: await readFile(await telechargement.path()) });
  await envoie(page.getByRole("button", { name: "Continuer" }));
  await envoie(page.getByRole("button", { name: "Vérifier les lignes" }));
  await envoie(page.getByRole("button", { name: /^Importer/ }));
  verifie(/C'est importé : \d+ références déjà à jour\.$/.test(espaces(await page.getByRole("status").innerText())), `exporté puis redonné : « ${espaces(await page.getByRole("status").innerText())} »`);
  // L'adresse de l'export, lue à la main : un CSV qui ne se garde nulle part en cache ; une adresse inconnue n'exporte rien.
  const r = await brut(ctx, "GET", `/gestion/${SLUG}/export/stock`);
  verifie(r.status === 200 && r.type.startsWith("text/csv") && /attachment; filename="maymar-stock-/.test(r.disposition) && r.corps.includes(NOTE_INVENTAIRE),
    `l'adresse de l'export : ${r.status}, ${r.type}, en pièce jointe, avec l'inventaire`);
  const x = await brut(ctx, "GET", `/gestion/${SLUG}/export/mots-de-passe`);
  verifie(x.status === 404 && x.corps === "Export inconnu", `un export qui n'existe pas : 404 (« ${x.corps.slice(0, 40)} »)`);
});

/* ================================================================== */
console.log("\n== 8. Le catalogue : une caractéristique en série, les fiches vues par Google ==");

let attribut = null;
await etape("une caractéristique pour les valises, complétée en série", async () => {
  await page.goto(`${B}/produits/caracteristiques`, { waitUntil: "networkidle" });
  const nouvelle = page.locator("section:has(#t-nouvel-attribut)");
  await clic(page, nouvelle.locator("#label-nouveau"));
  await tape(page, CARACTERISTIQUE);
  await clic(page, nouvelle.locator("#unite-nouveau"));
  await tape(page, "L");
  await clic(page, nouvelle.locator("label.choix-carte", { hasText: "Un nombre" }));
  await clic(page, nouvelle.locator("label.opt", { hasText: "Valises" }));
  await envoie(nouvelle.getByRole("button", { name: "Ajouter la caractéristique" }));
  verifie((await message(page)).includes(`« ${CARACTERISTIQUE} » ajoutée`), `la caractéristique est ajoutée (« ${espaces(await message(page))} »)`);
  const li = page.locator(".ft-attribut", { hasText: CARACTERISTIQUE });
  const lien = li.getByRole("link", { name: /^Compléter les \d+ manquants?$/ });
  const manquants = Number((await lien.innerText()).match(/\d+/)?.[0] ?? 0);
  verifie(manquants >= 2, `aucun produit n'en a encore : « Compléter les ${manquants} manquants »`);
  await clic(page, lien);
  await page.waitForURL(/\/caracteristiques\/completer\?a=/);
  await page.waitForLoadState("networkidle");
  attribut = new URL(page.url()).searchParams.get("a");
  verifie((await page.locator("h1").innerText()).includes(`Compléter « ${CARACTERISTIQUE} »`)
    && (await page.locator(".page-description").innerText()).includes(`${manquants} produits de ses rayons n'en ont pas encore`),
    "l'écran en série dit combien il en reste");
  const lignes = page.locator(".ss-ligne");
  verifie(await lignes.count() === manquants && (await lignes.first().locator(".ft-unite span").innerText()) === "L", `une case par produit, l'unité à côté (${await lignes.count()})`);
  const noms = [];
  for (const [i, valeur] of [[0, "39"], [1, "75"]]) {
    noms.push((await lignes.nth(i).locator(".ss-produit a").innerText()).trim());
    await clic(page, lignes.nth(i).locator("input[name^='v_']"));
    await tape(page, valeur);
  }
  verifie(espaces(await page.locator(".ss-bas p").innerText()).startsWith("2 produits à enregistrer") && await page.getByRole("button", { name: "Enregistrer (2)" }).isEnabled(),
    "le pied compte les deux cases remplies");
  await capture(page, "achats-caracteristique-serie");
  await envoie(page.getByRole("button", { name: "Enregistrer (2)" }));
  const m = espaces(await message(page));
  const reste = manquants - 2;
  verifie(m.includes("2 produits complétés.") && m.includes(reste ? `Encore ${reste}.` : "C'est complet."), `les deux sont enregistrés (« ${m} »)`);
  const restants = (await page.locator(".ss-ligne .ss-produit a").allInnerTexts()).map((x) => x.trim());
  verifie(restants.length === reste && noms.every((n) => !restants.includes(n)), `les produits complétés quittent la liste (${restants.length} restent)`);
});

await etape("la caractéristique relue, puis retirée", async () => {
  await page.goto(`${B}/produits/caracteristiques`, { waitUntil: "networkidle" });
  const li = page.locator(".ft-attribut", { hasText: CARACTERISTIQUE });
  const couverture = espaces(await li.locator(".ft-couverture-texte").innerText());
  verifie(/^2 sur \d+ produits renseignés/.test(couverture) && couverture.includes("39 L") && couverture.includes("75 L"),
    `la couverture : 2 renseignés, les valeurs avec leur unité (« ${couverture} »)`);
  await clic(page, li.locator("summary", { hasText: "Retirer" }));
  await envoie(li.getByRole("button", { name: `Oui, retirer « ${CARACTERISTIQUE} »` }));
  verifie((await message(page)).includes("Caractéristique retirée, et sa valeur de 2 produits."), `retirée, et ses valeurs avec (« ${espaces(await message(page))} »)`);
  verifie(await page.locator(".ft-attribut", { hasText: CARACTERISTIQUE }).count() === 0, "elle quitte la liste");
  if (attribut) {
    const r = await brut(ctx, "GET", `/gestion/${SLUG}/produits/caracteristiques/completer?a=${attribut}`);
    verifie([302, 303, 307].includes(r.status) && /\/produits\/caracteristiques$/.test(r.location),
      `son écran de saisie, rouvert, ramène aux caractéristiques (HTTP ${r.status}${r.location ? ` → ${r.location.replace(/^https?:\/\/[^/]+/, "")}` : ""})`);
  }
});

await etape("les fiches, vues par Google", async () => {
  await page.goto(`${B}/produits/referencement`, { waitUntil: "networkidle" });
  verifie((await page.locator("h1").innerText()).includes("Vos fiches, vues par Google"), "l'écran du référencement s'ouvre");
  const bilan = espaces(await page.locator("#seo-bilan-titre").innerText());
  const [, pretes, total] = bilan.match(/^(\d+) fiches? sur (\d+)/) ?? [];
  const pourcent = Number((await page.locator(".seo-bilan-valeur").innerText()).replace(/\D/g, ""));
  verifie(Number(total) >= 4 && pourcent === Math.round((Number(pretes) / Number(total)) * 100), `le bilan : ${bilan}, ${pourcent} %`);
  await capture(page, "achats-referencement", true);
  const manques = page.locator(".seo-manque");
  if (await manques.count()) {
    const premier = manques.first();
    const n = Number((await premier.locator(".seo-manque-tete b").innerText()).trim());
    const titre = (await premier.locator(".seo-manque-titre").innerText()).trim();
    await clic(page, premier);
    await page.waitForURL(/manque=/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator("#seo-liste-titre").innerText()).trim() === titre && await page.locator(".seo-fiche").count() === Math.min(n, 50)
      && (await page.locator(".seo-manque.est-actif").count()) === 1,
      `le filtre « ${titre} » : ${n} fiche(s), toutes listées, la carte choisie en surbrillance`);
    const choisie = page.locator(".seo-fiche").first();
    const nom = (await choisie.locator(".seo-fiche-nom").innerText()).trim();
    const vers = await choisie.getAttribute("href");
    await clic(page, choisie);
    await page.waitForURL(/\/produits\/[0-9a-f-]{36}/);
    await page.waitForLoadState("networkidle");
    const h1 = espaces(await page.locator("h1").innerText());
    verifie(new URL(page.url()).pathname === vers && h1.startsWith(nom), `une fiche de la liste s'ouvre d'un clic, pour la corriger (« ${nom} » → « ${h1.slice(0, 60)} »)`);
  } else {
    verifie((await page.locator(".message-succes").innerText()).includes("Rien à corriger"), "toutes les fiches sont complètes : l'écran le dit");
  }
});

await etape("la boutique dans Google : depuis Réglages → Référencement, ses chiffres relevés ou la marche à suivre", async () => {
  await page.goto(`${B}/reglages/referencement`, { waitUntil: "networkidle" });
  const section = page.locator("section:has(#t-referencement)");
  const champ = section.locator('input[name="seo.search_console_propriete"]');
  verifie(await champ.count() === 1 && await section.locator('input[name="seo.rapport_mensuel"]').count() === 1,
    "Réglages → Référencement : la propriété Search Console et le rapport mensuel s'y règlent");
  const proprieteAvant = await champ.inputValue();
  const rapportAvant = await section.locator('input[name="seo.rapport_mensuel"]').isChecked();
  // Une propriété illisible : la base la refuse, et le dit ; rien ne change.
  await clic(page, champ);
  await champ.fill("");
  await tape(page, "ma boutique");
  await envoie(section.getByRole("button", { name: "Enregistrer" }));
  const refus = espaces(await page.locator("section:has(#t-referencement)").innerText());
  verifie(refus.includes("Propriété Search Console illisible"), `une propriété illisible est refusée (« ${refus.match(/Propriété Search Console illisible[^»]*»/)?.[0] ?? ""} »)`);
  await page.reload({ waitUntil: "networkidle" });
  const relu = page.locator("section:has(#t-referencement)");
  verifie(await relu.locator('input[name="seo.search_console_propriete"]').inputValue() === proprieteAvant
    && await relu.locator('input[name="seo.rapport_mensuel"]').isChecked() === rapportAvant, "rien n'a changé : la propriété et le rapport sont ceux d'avant");

  await clic(page, relu.getByRole("link", { name: "Votre boutique dans Google" }));
  await page.waitForURL(/\/google$/);
  await page.waitForLoadState("networkidle");
  verifie((await page.locator("h1").innerText()).trim() === "Votre boutique dans Google", "l'écran s'ouvre d'un clic");
  if (await page.locator("#gg-jours").count()) {
    // Relevée (un tour des tâches de fond est passé) : les chiffres de Google, deux graphiques d'une mesure chacun.
    verifie(await page.locator(".tb-chiffre").count() === 4, "quatre chiffres : apparitions, clics, position, sur le nom de la boutique");
    const graphes = page.locator(".gg-barres");
    verifie(await graphes.count() === 2 && await graphes.first().locator("li").count() === 28 && await graphes.last().locator("li").count() === 28,
      "deux graphiques de 28 jours : les apparitions, les clics");
    const derniere = graphes.first().locator("li").last();
    await derniere.focus();
    verifie(await derniere.locator(".gg-bulle").isVisible(), `au clavier, la dernière colonne dit son jour et son chiffre (« ${espaces(await derniere.getAttribute("aria-label"))} »)`);
    await clic(page, page.locator("summary", { hasText: "Le tableau jour par jour" }));
    const cellules = await page.locator("section[aria-labelledby='gg-jours'] details.gg-suite table tbody tr td:nth-child(2)").allInnerTexts();
    const somme = cellules.reduce((n, x) => n + (Number(x.replace(/\D/g, "")) || 0), 0);
    const tuile = Number((await page.locator(".tb-chiffre").first().locator(".tb-valeur").innerText()).replace(/\D/g, ""));
    verifie(cellules.length === 28 && somme === tuile, `le tableau jour par jour redit les apparitions de la tuile (${somme} = ${tuile})`);
    verifie(await page.locator("section[aria-labelledby='gg-recherches'] table tbody tr").count() > 0, "les recherches où la boutique est apparue");
    verifie(await page.locator("section[aria-labelledby='gg-index'] .gg-pages li").count() > 0, "l'indexation de l'accueil et des fiches récentes");
    await capture(page, "achats-google", true);
  } else {
    // Pas encore relevée : la marche à suivre, avec l'adresse du compte de SkanEcom (celle du poste, outils/api-locale.sh).
    const texte = espaces(await page.locator("main").innerText());
    verifie(texte.includes("Ouvrir vos chiffres à SkanEcom") && texte.includes("releves-search-console@skanecom-local.test") && texte.includes("Restreint"),
      "pas encore relevée : la marche à suivre, l'adresse à ajouter en lecture à la propriété");
    verifie(await page.getByRole("button", { name: "Copier l'adresse" }).count() === 1, "l'adresse se copie d'un geste");
    verifie(!texte.includes("apparitions"), "aucun chiffre tant que Google n'en a pas donné");
    await capture(page, "achats-google-a-ouvrir", true);
  }
});

// Les fiches de Maymar ont toutes une description pour Google (données de démonstration) : le lot n'aurait
// rien à proposer. Trois sont vidées à la main, comme un commerçant qui reprend ses textes, et remises à la fin.
const videes = [];
const dansGoogle = async (lien, titre, description) => {
  await page.goto(`${C}${lien}`, { waitUntil: "networkidle" });
  await onglet(page, "Général");
  await page.locator("#meta-titre").fill(titre);
  await page.locator("#meta-description").fill(description);
  await envoie(page.locator("section:has(#t-google)").getByRole("button", { name: "Enregistrer", exact: true }));
};
await etape("trois fiches sans description pour Google, pour que l'IA ait à proposer", async () => {
  await page.goto(`${B}/produits`, { waitUntil: "networkidle" });
  const liens = [...new Set(await page.locator(`a[href^="/gestion/${SLUG}/produits/"]`).evaluateAll((as) => as.map((a) => a.getAttribute("href"))))]
    .filter((h) => /\/produits\/[0-9a-f-]{36}$/.test(h)).slice(0, 3);
  for (const lien of liens) {
    await page.goto(`${C}${lien}`, { waitUntil: "networkidle" });
    await onglet(page, "Général");
    videes.push({ lien, titre: await page.locator("#meta-titre").inputValue(), description: await page.locator("#meta-description").inputValue() });
    await dansGoogle(lien, "", "");
  }
  verifie(videes.length === 3, `${videes.length} fiches vidées de leur texte pour Google`);
});

// Les descriptions pour Google proposées par l'IA, en lot (module redaction, allumé sur Maymar par les
// données de démonstration ; le relais tient lieu de l'API Claude, outils/claude-dev.mjs). Chaque
// proposition se relit : l'une acceptée, l'autre retouchée, la troisième écartée, les autres pour plus tard.
await etape("les descriptions pour Google, proposées par l'IA en lot, puis relues une à une", async () => {
  await page.goto(`${B}/produits/referencement`, { waitUntil: "networkidle" });
  const carte = page.locator("section.seo-ia");
  verifie(await carte.count() === 1 && (await carte.innerText()).includes("proposées par l'IA"), "l'écran propose de les faire écrire par l'IA, dit combien de fiches attendent");
  const bouton = carte.getByRole("button", { name: /Proposer pour/ });
  if (await bouton.count()) {
    await clic(page, bouton);
    await page.waitForURL(/\/referencement\/propositions\?/, { timeout: 90000 });
    await page.waitForLoadState("networkidle");
    verifie(/propositions? à relire/.test(await message(page)), `le lot proposé, à relire (« ${espaces(await message(page)).slice(0, 140)} »)`);
  } else {
    await page.goto(`${B}/produits/referencement/propositions`, { waitUntil: "networkidle" });
  }
  const fiches = page.locator(".ia-relecture-fiche");
  const n = await fiches.count();
  verifie(n >= 3, `${n} propositions, chacune à côté de ce que Google montre aujourd'hui`);
  const titreDe = async (i) => fiches.nth(i).locator('input[name^="titre."]').inputValue();
  const lienDe = async (i) => fiches.nth(i).locator("h2 a").getAttribute("href");
  const premiere = { titre: await titreDe(0), lien: await lienDe(0) };
  const retouche = `${(await titreDe(1)).slice(0, 40)} (retouché)`;
  const seconde = { lien: await lienDe(1) };
  verifie((await fiches.nth(0).locator(".ia-etiquette").first().textContent()).includes("Aujourd'hui dans Google"), "« Aujourd'hui dans Google », puis la proposition, à retoucher si besoin");
  await capture(page, "achats-ia-relecture", true);
  await fiches.nth(0).getByLabel("Accepter").check();
  await fiches.nth(1).locator('input[name^="titre."]').fill(retouche);
  await fiches.nth(1).getByLabel("Accepter").check();
  await fiches.nth(2).getByLabel("Écarter").check();
  await envoie(page.getByRole("button", { name: "Enregistrer mes choix" }));
  const fait = espaces(await message(page));
  verifie(fait.includes("1 fiche acceptée") && fait.includes("1 fiche retouchée puis enregistrée") && fait.includes("1 proposition écartée"),
    `chaque choix fait, dit (« ${fait} »)`);
  verifie(await page.locator(".ia-relecture-fiche").count() === n - 3, "les propositions laissées pour plus tard attendent toujours");
  // La fiche acceptée : son titre pour Google est celui proposé ; la retouchée, celui retouché.
  for (const [quoi, attendu] of [[premiere, premiere.titre], [seconde, retouche]]) {
    await page.goto(`${C}${quoi.lien}`, { waitUntil: "networkidle" });
    verifie(await page.locator("#meta-titre").inputValue() === attendu, `sur la fiche, « Dans Google » : « ${attendu} »`);
  }
});

await etape("les trois fiches retrouvent leur texte pour Google d'avant", async () => {
  for (const v of videes) {
    await dansGoogle(v.lien, v.titre, v.description);
    verifie(await page.locator("#meta-description").inputValue() === v.description, `${v.lien} : la description d'avant est remise`);
  }
});

/* ================================================================== */
console.log("\n== 9. Le fichier de la caisse, importé puis annulé ==");

/* Un export de caisse : latin-1, un titre au-dessus des noms de colonnes, une quantité par lieu, un double, un prix
   absent, une vente sous l'achat, une ligne TOTAL. */
const REF = `IMP${ID}`;
const CAISSE = ["ETAT DES ARTICLES;;;;;;;;", ";;;;;;;;", "CODE ART;DESIGNATION;FAMILLE;PV TTC;PA HT;TVA;QTE MAGASIN;QTE RESERVE;EMPLACEMENT",
  `${REF}-1;Sac à dos décontracté ${ID};Accessoires ${ID};89,000;41,500;19;4;6;A1`, `${REF}-2;Étiquette de bagage ${ID};Accessoires ${ID};9,900;3,100;19;30;0;B2`,
  `${REF}-1;Sac à dos décontracté ${ID};Accessoires ${ID};89,000;41,500;19;4;6;A1`, `${REF}-3;Cadenas ${ID};Accessoires ${ID};;5,000;19;2;0;`,
  `${REF}-4;Housse ${ID};Accessoires ${ID};19,000;25,000;19;-2;0;`, "TOTAL;4 ARTICLES;;;;;;;"].join("\r\n");
const fichierCaisse = { name: "export-caisse.csv", mimeType: "text/csv", buffer: Buffer.from(CAISSE, "latin1") };
const sansDebord = (p) => p.evaluate(() => document.documentElement.scrollWidth <= screen.width);
async function deposeCaisse(p) {
  await p.goto(`${B}/produits/importer`, { waitUntil: "networkidle" });
  await p.locator("#fichier").setInputFiles(fichierCaisse);
  await envoie(p.getByRole("button", { name: "Continuer" }), p);
}

await etape("depuis le catalogue : le fichier déposé, ses colonnes reconnues", async () => {
  await page.goto(`${B}/produits`, { waitUntil: "networkidle" });
  await clic(page, page.locator(".cat-outils > summary"));
  await clic(page, page.getByRole("link", { name: "Importer un fichier" }));
  await page.waitForURL(/\/produits\/importer$/);
  await deposeCaisse(page);
  const colonnes = Object.fromEntries(await page.locator(".imp-colonnes li:not(.imp-colonnes-tete)").evaluateAll((l) =>
    l.map((x) => [x.querySelector("label").textContent, x.querySelector("select").selectedOptions[0].text])));
  verifie(colonnes["CODE ART"] === "Référence" && colonnes["PV TTC"] === "Prix de vente TTC" && colonnes["PA HT"] === "Prix d'achat HT" && colonnes["QTE RESERVE"] === "Stock : Réserve",
    `« CODE ART », « PV TTC », « PA HT », et chaque quantité dans son lieu (${JSON.stringify(colonnes)})`);
  verifie(colonnes.EMPLACEMENT === "Ignorer cette colonne", "une colonne inconnue est ignorée d'office : l'acheteur ne la lira jamais");
  await capture(page, "achats-import-colonnes", true);
  // Un choix qui ne tient pas revient tel quel, avec la phrase.
  await page.getByLabel("EMPLACEMENT", { exact: true }).selectOption("reference");
  await envoie(page.getByRole("button", { name: "Vérifier les lignes" }));
  verifie(/toutes les deux « Référence »/.test(espaces(await page.locator(".message-erreur").innerText())) && await page.getByLabel("EMPLACEMENT", { exact: true }).inputValue() === "reference",
    "deux colonnes pour la référence : refusé, le choix gardé à l'écran");
  await page.getByLabel("EMPLACEMENT", { exact: true }).selectOption("ignorer");
});

await etape("vérifier : ce qui passe, ce qui est refusé, ce qui se regarde", async () => {
  await envoie(page.getByRole("button", { name: "Vérifier les lignes" }));
  const chiffres = espaces(await page.locator(".imp-chiffres").innerText());
  verifie(/^3 lignes à importer 1 à regarder 2 refusées$/.test(chiffres), `« ${chiffres} » : la ligne TOTAL n'est pas un article`);
  const refus = espaces(await page.locator("section:has(#t-refusees) .imp-lignes").innerText());
  verifie(/répétée/.test(refus) && /Prix de vente manquant/.test(refus), "le double et le prix manquant sont nommés, avec leur ligne");
  const signale = espaces(await page.locator(".imp-sortes").innerText());
  verifie(/sous son prix d'achat/.test(signale) && /Stock négatif/.test(signale), "la vente à perte et le stock négatif se regardent");
  await capture(page, "achats-import-verifier", true);
  const [dl] = await Promise.all([page.waitForEvent("download"), clic(page, page.getByRole("link", { name: /Télécharger les 2\s*lignes/ }))]);
  const csv = await readFile(await dl.path(), "utf8");
  verifie(csv.startsWith("\uFEFFCODE ART;DESIGNATION") && csv.includes("Motif du refus") && csv.trim().split("\r\n").length === 3, `les refusées, prêtes à corriger (${dl.suggestedFilename()})`);
});

let produitImporte = "";
await etape("importer en vitrine : l'article s'y vend, son stock est dans chaque lieu", async () => {
  await clic(page, page.getByText("En vitrine tout de suite"));
  await envoie(page.getByRole("button", { name: /Importer les 3\s*lignes/ }));
  verifie(/C'est importé : 3 nouveaux articles en vitrine\. 2 lignes refusées/.test(espaces(await page.getByRole("status").innerText())), "« C'est importé »");
  const bilan = espaces(await page.locator(".imp-bilan").innerText());
  verifie(/Magasin : 34 pièces/.test(bilan) && /Réserve : 6 pièces/.test(bilan), `le bilan dit combien, et où (« ${bilan.slice(-120)} »)`);
  await page.goto(`${B}/produits?q=${REF}-1`, { waitUntil: "networkidle" });
  await clic(page, page.locator(".cat-ligne-lien").first());
  await page.waitForURL(/\/produits\/[0-9a-f-]{36}/);
  produitImporte = page.url();
  await onglet(page, "Prix et stock");
  verifie(await page.locator("input[name=prix_achat]").inputValue() === "41,500", "son prix d'achat est sur la fiche");
  const v = await page.context().newPage();
  await v.goto(`${t.adresse("maymar.localhost")}/recherche?q=${encodeURIComponent(`décontracté ${ID}`)}`, { waitUntil: "networkidle" });
  verifie((await v.locator("main").innerText()).includes("89,000"), "la vitrine le vend, au prix du fichier");
  await v.close();
});

/* Deux photos : l'une nommée d'après sa référence, l'autre comme les nomme un téléphone. */
const photoDemo = await readFile(new URL("../../supabase/fichiers-demo/quincaillerie-demo/produits/perceuse-percussion-1000.webp", import.meta.url));
await etape("les photos des articles importés, d'un coup, au téléphone ; puis l'envoi se retire", async () => {
  await mobile.goto(`${B}/produits`, { waitUntil: "networkidle" });
  await clic(mobile, mobile.locator(".cat-outils summary"));
  await clic(mobile, mobile.getByRole("link", { name: /Photos en lot/ }));
  await mobile.waitForURL(/\/importer\/photos$/);
  await mobile.waitForLoadState("networkidle");
  await mobile.locator(".pi-entree").setInputFiles([
    { name: `${REF}-1.webp`, mimeType: "image/webp", buffer: photoDemo },
    { name: "IMG_2041.webp", mimeType: "image/webp", buffer: photoDemo },
  ]);
  await mobile.locator(".pi-bilan").waitFor();
  verifie(/1 photo pour 1 article · 1 photo sans article/.test(espaces(await mobile.locator(".pi-bilan-texte").innerText())), `« ${espaces(await mobile.locator(".pi-bilan-texte").innerText())} »`);
  await mobile.getByLabel("L'article de la photo IMG_2041.webp").selectOption({ label: `Étiquette de bagage ${ID}` });
  verifie(await sansDebord(mobile) && /2 photos pour 2 articles/.test(espaces(await mobile.locator(".pi-bilan-texte").innerText())), "l'article dit sous la photo du téléphone : elle partira aussi");
  await capture(mobile, "achats-photos-en-lot-telephone", true);
  // La première arrive, mais sa réponse se perd : « Reprendre » la renvoie, l'article ne la montre qu'une fois.
  await mobile.evaluate(() => {
    const vrai = window.fetch;
    window.fetch = async (...a) => {
      const r = await vrai(...a);
      if (!String(a[0]).endsWith("/photos/envoyer")) return r;
      window.fetch = vrai;
      window.arrivee = (await r.json()).ok;
      throw new TypeError("Failed to fetch");
    };
  });
  await clic(mobile, mobile.getByRole("button", { name: "Envoyer 2 photos" }));
  await mobile.locator("#t-pi-fin").waitFor({ timeout: 60_000 });
  verifie(await mobile.evaluate(() => window.arrivee) === true && /Aucune photo ajoutée/.test(espaces(await mobile.locator("#t-pi-fin").innerText())), "le réseau coupe avant la réponse : la page n'en compte aucune");
  await clic(mobile, mobile.getByRole("button", { name: "Reprendre avec les 2 photos qui restent" }));
  await clic(mobile, mobile.getByRole("button", { name: "Envoyer 2 photos" }));
  await mobile.waitForFunction(() => /2 photos ajoutées/.test(document.querySelector("#t-pi-fin")?.textContent ?? ""), null, { timeout: 60_000 });
  const rangees = sql(`select string_agg(n::text, ',') from (select count(distinct i.id) n from public.produit_images i join public.variantes v on v.produit_id = i.produit_id and v.boutique_id = i.boutique_id
    where v.sku in ('${REF}-1', '${REF}-2', '${REF}-3') group by i.produit_id) x`);
  verifie(rangees === "1,1", `reprises : 2 articles, une seule photo chacun (${rangees})`);
  await mobile.waitForLoadState("networkidle");
  await clic(mobile, mobile.locator(".pi-lot").first().locator("summary"));
  await envoie(mobile.getByRole("button", { name: "Oui, retirer" }), mobile);
  verifie(/2 photos retirées de 2 articles/.test(espaces(await mobile.getByRole("status").first().innerText())), "l'envoi se retire d'un geste");
});

await etape("au téléphone : le même fichier est « déjà à jour », puis l'import s'annule", async () => {
  await deposeCaisse(mobile);
  verifie(await sansDebord(mobile), "« Vos colonnes » tient dans l'écran d'un téléphone");
  await capture(mobile, "achats-import-colonnes-telephone", true);
  await envoie(mobile.getByRole("button", { name: "Vérifier les lignes" }), mobile);
  verifie(await sansDebord(mobile) && /3 références déjà au catalogue/.test(espaces(await mobile.locator(".imp-faits").innerText())), "« Vérifier » aussi : trois références déjà au catalogue");
  await capture(mobile, "achats-import-verifier-telephone", true);
  await envoie(mobile.getByRole("button", { name: /Importer les 3\s*lignes/ }), mobile);
  verifie(/3 références déjà à jour/.test(espaces(await mobile.getByRole("status").innerText())), "redonné, le même fichier ne change rien");
  // Le premier import, dans la liste : ce que l'annulation ferait, puis l'annulation.
  await mobile.goto(`${B}/produits/importer`, { waitUntil: "networkidle" });
  await clic(mobile, mobile.locator(".imp-derniers a").nth(1));
  await mobile.waitForURL(/importer\/[0-9a-f-]{36}$/);
  await clic(mobile, mobile.getByRole("link", { name: "Annuler cet import" }));
  await mobile.waitForSelector("#t-annulation");
  verifie(/3 articles créés/.test(espaces(await mobile.locator(".imp-annulation").innerText())), "l'écran dit d'abord ce qui repart : trois articles");
  await capture(mobile, "achats-import-annuler-telephone", true);
  await envoie(mobile.getByRole("button", { name: "Oui, annuler l'import" }), mobile);
  verifie(/Import annulé : 3 articles retirés/.test(espaces(await mobile.locator(".message").first().innerText())), "annulé : les trois articles sont repartis");
  await page.goto(`${B}/produits?q=${REF}-1`, { waitUntil: "networkidle" });
  const r = await brut(ctx, "GET", new URL(produitImporte).pathname);
  verifie(r.status === 404, `la fiche n'existe plus (HTTP ${r.status})`);
});

/* Le cahier d'une commerçante : ni référence, ni code-barres, une ligne par taille et couleur. */
await etape("au téléphone : un cahier sans référence, ses tailles et ses couleurs, redonné sans doublon", async () => {
  const cahier = (prix) => ({ name: "mon-cahier.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + ["Article;Rayon;Taille;Couleur;Prix;Quantité",
    `Gilet ${ID};Cahier ${ID};S;Écru;59,000;3`, `Gilet ${ID};Cahier ${ID};M;Écru;59,000;2`, `Gilet ${ID};Cahier ${ID};M;Noir;59,000;1`, `Foulard ${ID};Cahier ${ID};;;${prix};8`].join("\r\n")) });
  const depose = async (f) => {
    await mobile.goto(`${B}/produits/importer`, { waitUntil: "networkidle" });
    await mobile.locator("#fichier").setInputFiles(f);
    await envoie(mobile.getByRole("button", { name: "Continuer" }), mobile);
    await envoie(mobile.getByRole("button", { name: "Vérifier les lignes" }), mobile);
  };
  await depose(cahier("19,000"));
  verifie(/^4 lignes à importer/.test(espaces(await mobile.locator(".imp-chiffres").innerText())) && await mobile.locator("section:has(#t-refusees)").count() === 0,
    "quatre lignes sans référence : aucune refusée");
  verifie(await sansDebord(mobile), "l'écran tient dans un téléphone");
  await capture(mobile, "achats-import-cahier-telephone", true);
  await envoie(mobile.getByRole("button", { name: /Importer les 4\s*lignes/ }), mobile);
  verifie(/C'est importé : 2 nouveaux articles/.test(espaces(await mobile.getByRole("status").innerText())), "deux articles, pas quatre : le gilet a ses trois versions");
  const premier = mobile.url();
  // Redonné le lendemain, un prix changé : rien ne se dédouble, et l'écran dit ce qui bouge avant d'écrire.
  await depose(cahier("24,000"));
  const change = espaces(await mobile.locator("section:has(#t-change)").innerText());
  verifie(/Ce qui change sur 1 article déjà là/.test(change) && change.includes(`Foulard ${ID}`) && /19,000.*24,000/.test(change), `redonné : l'ancien prix, puis le nouveau (« ${change.slice(-110)} »)`);
  await capture(mobile, "achats-import-cahier-change-telephone", true);
  await envoie(mobile.getByRole("button", { name: /Importer les 4\s*lignes/ }), mobile);
  const second = mobile.url();
  await mobile.goto(`${B}/produits?q=${ID}`, { waitUntil: "networkidle" });
  const restent = (await mobile.locator(".cat-ligne-lien").allInnerTexts()).filter((x) => /Gilet|Foulard/.test(x));
  verifie(restent.length === 2, `au catalogue : toujours deux articles (${restent.length})`);
  // Les deux imports s'annulent, le plus récent d'abord : le catalogue redevient ce qu'il était.
  for (const [url, dit] of [[second, /19,000/], [premier, /2 articles créés/]]) {
    await mobile.goto(url.split("?")[0], { waitUntil: "networkidle" });
    await clic(mobile, mobile.getByRole("link", { name: "Annuler cet import" }));
    await mobile.waitForSelector("#t-annulation");
    verifie(dit.test(espaces(await mobile.locator(".imp-annulation").innerText())), `avant d'annuler, l'écran dit ce qui revient (${dit.source})`);
    await envoie(mobile.getByRole("button", { name: "Oui, annuler l'import" }), mobile);
  }
  verifie(/Import annulé/.test(espaces(await mobile.locator(".message").first().innerText())), "annulés : plus rien du cahier");
});

await etape("la saisie en série : deux cases à la file, un refus qui garde tout, un seul envoi", async () => {
  await page.goto(`${B}/produits`, { waitUntil: "networkidle" });
  await clic(page, page.locator(".cat-outils > summary"));
  await clic(page, page.getByRole("link", { name: "Saisie en série" }));
  await page.waitForURL(/\/produits\/saisie/);
  await page.locator(".gr-q input").fill("VAL-SPL-55");
  await envoie(() => page.keyboard.press("Enter"));
  const cases = (col) => page.locator(`#grille [data-col=${col}]`);
  const nb = await cases("poids").count();
  verifie(nb >= 2 && await cases("achat").count() === nb, `les ${nb} déclinaisons de la cabine souple, avec leur prix d'achat`);
  const avant = [await cases("poids").nth(0).inputValue(), await cases("poids").nth(1).inputValue()], prix = await cases("prix").nth(0).inputValue();
  // Entrée descend d'une ligne, et n'envoie rien.
  await cases("poids").nth(0).fill("3,1");
  await page.keyboard.press("Enter");
  await page.keyboard.type("3,25");
  verifie(await cases("poids").nth(1).inputValue() === "3,25" && /2 cases changées/.test(await page.locator(".gr-compte").innerText()), "Entrée passe à la ligne d'en dessous ; le pied compte deux cases");
  await cases("prix").nth(0).fill("cher");
  await envoie(page.locator("#grille").getByRole("button", { name: "Enregistrer" }));
  verifie(/Rien n'est enregistré\. « VAL-SPL-55-\w+ » : prix de vente illisible/.test(espaces(await page.locator("#grille .message-erreur").innerText())) && await cases("poids").nth(1).inputValue() === "3,25",
    "un prix illisible : rien n'est enregistré, l'article est nommé, la saisie reste");
  await cases("prix").nth(0).fill(prix);
  await envoie(page.locator("#grille").getByRole("button", { name: "Enregistrer" }));
  verifie(/^2 articles enregistrés\./.test(espaces(await page.locator(".gr .message-succes").innerText())), "corrigé : deux articles enregistrés d'un coup");
  await capture(page, "achats-saisie-en-serie");
  // Au téléphone, la même grille en cartes ; les poids d'avant reviennent.
  await mobile.goto(`${B}/produits/saisie?q=VAL-SPL-55`, { waitUntil: "networkidle" });
  const la = (n) => mobile.locator("#grille [data-col=poids]").nth(n);
  verifie(await sansDebord(mobile) && await la(0).inputValue() === "3,1" && await la(1).inputValue() === "3,25", "relus au téléphone, dans l'écran");
  await la(0).fill(avant[0]);
  await la(1).fill(avant[1]);
  await capture(mobile, "achats-saisie-en-serie-telephone");
  await envoie(mobile.locator("#grille").getByRole("button", { name: "Enregistrer" }), mobile);
  verifie(/^2 articles enregistrés\./.test(espaces(await mobile.locator(".gr .message-succes").innerText())), "et leurs poids d'avant, remis");
});

/* ================================================================== */
console.log("\n== 10. Tout revient comme avant : le stock, les prix d'achat, les réglages, le compte ==");

/* L'inventaire du rayon « Valises », dans le lieu `cible`, au téléphone : comme on y va à la main. */
async function ouvreInventaire() {
  await mobile.goto(`${B}/stock/inventaire`, { waitUntil: "networkidle" });
  await mobile.locator(".inv-rayons a", { hasText: "Valises" }).first().tap();
  await mobile.waitForURL(/rayon=/);
  await mobile.waitForLoadState("networkidle");
  await mobile.locator(".es-etats a", { hasText: cible }).tap();
  await mobile.waitForURL(/lieu=/);
  await mobile.waitForLoadState("networkidle");
  await attend(async () => (await mobile.locator(".es-etats a[aria-current]").innerText()).trim() === cible);
}

await etape("le stock des deux valises, remis comme avant le conteneur", async () => {
  await rouvre();
  const aDefaire = [A, S].filter((x) => art[x.sku].delta !== 0);
  if (!aDefaire.length) return note("INFO  ", "rien n'est entré ni sorti du stock : rien à défaire");
  // Un inventaire de « cible », où tout est entré : on y compte ce qu'il y avait avant ce passage.
  await ouvreInventaire();
  verifie((await mobile.locator(".es-etats a[aria-current]").innerText()).trim() === cible, `l'inventaire de « ${cible} », rouvert`);
  let solde = 0;
  for (const x of aDefaire) {
    const a = art[x.sku];
    const compte = (await etagere(x.sku)) - a.delta;
    if (compte < 0) return verifie(false, `${x.sku} : moins de pièces dans « ${cible} » que ce passage n'en a fait entrer, stock non remis`);
    solde -= a.delta;
    await ligneInv(x.sku).locator("input[name^='v_']").tap();
    await tape(mobile, String(compte));
  }
  const n = aDefaire.length, s = n > 1 ? "s" : "";
  const pieces = `${solde > 0 ? "+" : "−"}${Math.abs(solde)} pièce${Math.abs(solde) > 1 ? "s" : ""}`;
  const bas = espaces(await mobile.locator(".ss-bas p.discret").innerText());
  verifie(bas === `${n} compté${s} · ${n} écart${s} (${pieces}) · gardé sur cet appareil`, `le pied fait le compte (« ${bas} »)`);
  await mobile.locator(".inv-note input[name=note]").tap();
  await tape(mobile, `Remise en état ${ID}`);
  await envoie(mobile.getByRole("button", { name: `Corriger ${n} écart${s}` }), mobile);
  const m = espaces(await message(mobile));
  const ok = m.includes(`Inventaire enregistré : ${n} écart${s} corrigé${s} (${pieces}), 0 confirmé. Les corrections sont au journal du stock.`);
  if (ok) for (const x of aDefaire) art[x.sku].delta = 0;
  verifie(ok, `les pièces de ce passage ressortent (« ${m} »)`);
});

await etape("leur fiche : le stock et le prix d'achat d'avant", async () => {
  await rouvre();
  for (const x of [A, S]) {
    const a = art[x.sku];
    // La fiche, depuis « Tout le stock » : ce qui précède a pu échouer avant de l'ouvrir.
    await page.goto(`${B}/stock/etat?q=${encodeURIComponent(x.sku)}`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".es-article", { has: page.locator(`li.es-case[title^="${x.sku}"]`) }).locator(".ss-produit a"));
    await page.waitForURL(/\/produits\/[0-9a-f-]{36}/);
    await page.waitForLoadState("networkidle");
    await onglet(page, "Prix et stock");
    const v = page.locator(".var", { has: page.locator(".var-sku", { hasText: new RegExp(`^${x.sku}$`) }) });
    const stock = Number((await v.locator(".var-qte b").innerText()).trim());
    const ici = Number((await v.locator(".var-lieux li", { hasText: cible }).locator("b").innerText().catch(() => "-1")).trim());
    verifie(stock === a.avant && ici === a.iciAvant, `${x.sku} : ${stock} en stock, dont ${ici} dans « ${cible} », comme avant l'arrivage (${a.avant}, dont ${a.iciAvant})`);
    if (!a.recuFait) { note("INFO  ", `${x.sku} : rien n'a été reçu, son prix d'achat n'a pas bougé`); continue; }
    // Le prix d'achat d'avant le conteneur ; aucun (base neuve) : le champ vidé le retire.
    const champ = v.locator("input[name=prix_achat]");
    await champ.fill("");
    if (a.coutAvant !== null) { await clic(page, champ); await tape(page, tape3(a.coutAvant)); }
    const prix = millimes(await v.locator("input[name=prix]").inputValue());
    await envoie(v.locator("form.var-prix").getByRole("button", { name: "Enregistrer" }));
    verifie((await message(page)).includes(`Enregistré : ${tape3(prix)} TND`), `${x.sku} : enregistrée (« ${espaces(await message(page))} »)`);
    await onglet(page, "Prix et stock");
    const relu = await champ.inputValue();
    const marge = espaces(await v.locator(".var-marge").innerText());
    verifie((a.coutAvant === null ? relu === "" : millimes(relu) === a.coutAvant) && marge === `marge ${a.coutAvant === null ? "—" : taux(prix, a.coutAvant)}`,
      `${x.sku} : le prix d'achat d'avant, ${a.coutAvant === null ? "aucun" : `${a.coutAvant / 1000} TND`} (« ${relu || "vide"} », « ${marge} »)`);
  }
});

await etape("le suivi des achats et les lieux, remis comme au départ", async () => {
  await rouvre();
  if (avant.lieux === null || avant.achats === null) return verifie(false, "l'état de départ des réglages n'a pas été lu");
  await page.goto(`${B}/reglages/stock`, { waitUntil: "networkidle" });
  const section = page.locator("section:has(#t-stock)");
  await clic(page, section.locator(`label.choix-carte:has(input[name="stock.lieux"][value="${avant.lieux}"])`));
  await clic(page, section.locator(`label.choix-carte:has(input[name="achats.suivi"][value="${avant.achats}"])`));
  await envoie(section.getByRole("button", { name: "Enregistrer" }));
  const texte = espaces(await page.locator("section:has(#t-stock)").innerText());
  const confirme = avant.lieux === "1" && avant.achats === "1" ? "Rien n'a changé." : "Réglages enregistrés : la vitrine en tient compte aussitôt.";
  verifie(texte.includes(confirme), `l'enregistrement est confirmé (« ${texte.match(/(Réglages enregistrés[^.]*\.|Rien n'a changé\.)/)?.[0] ?? ""} »)`);
  await page.reload({ waitUntil: "networkidle" });
  const relu = page.locator("section:has(#t-stock)");
  verifie(await relu.locator(`input[name="stock.lieux"][value="${avant.lieux}"]`).isChecked() && await relu.locator(`input[name="achats.suivi"][value="${avant.achats}"]`).isChecked(),
    `relus : stock.lieux = ${avant.lieux}, achats.suivi = ${avant.achats}, comme au départ`);
  if (avant.achats === "0") {
    const f = await brut(ctx, "GET", `/gestion/${SLUG}/produits/fournisseurs`);
    verifie(f.status === 404, `le suivi recoupé : Fournisseurs n'existe plus (HTTP ${f.status})`);
    await page.goto(`${B}/produits/arrivages`, { waitUntil: "networkidle" });
    verifie(await page.getByRole("link", { name: "Fournisseurs" }).count() === 0 && (await page.locator(".ar-achat").count()) === 0,
      "les arrivages ne parlent plus ni de fournisseur ni de prix d'achat");
  }
  if (avant.lieux === "0") {
    // Les écrans du stock, sans les lieux : la navigation est là, l'onglet « Lieux » n'y est plus.
    await page.goto(`${B}/stock`, { waitUntil: "networkidle" });
    verifie(await page.locator(".st-nav").count() === 1 && await page.locator(".st-nav a", { hasText: "Lieux" }).count() === 0, "les lieux recoupés : l'onglet « Lieux » s'en va");
  }
  await capture(page, "achats-reglages-remis");
});

await tel.close();
await ctx.close();
await navigateur.close();

await etape("le compte du gérant, sans la double authentification de ce passage", async () => {
  if (!nosFacteurs.length) return note("INFO  ", "aucune double authentification enregistrée par ce passage");
  for (const id of nosFacteurs) await retireFacteur(compteGerant, id);
  const restants = (await facteursDe(compteGerant)).map((f) => f.id);
  verifie(nosFacteurs.every((id) => !restants.includes(id)),
    `retirée : le compte revient comme sur un téléphone neuf${restants.length ? ` (une autre, d'un autre parcours, reste : ${restants.length})` : ""}`);
});

process.exit(t.bilan());
