import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import { unzipSync, strFromU8 } from "fflate";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   PARCOURS DES COMPLÉMENTS DE LA CONSOLE — une boutique de démonstration, de
   sa création à sa première vente, et ce qui l'entoure. Joué par un
   administrateur de SkanEcom (bureau) puis par le propriétaire de la
   boutique (téléphone).

   1. Connexion à la console (un administrateur propre à ce parcours, double
      authentification enregistrée par QR code).
   2. « Nouvelle boutique » : une démonstration, adresse gratuite, sans
      métier, le module Facturation SkanFact coché.
   3. Le modèle du catalogue (import/modele.csv) se télécharge et se relit.
   4. Le préréglage d'un métier (metier) : sans choix, la console le demande ;
      « Bagages et voyage » pose ses rayons ; reposé, il est refusé.
   5. Remplir la démonstration depuis Escale Bagages (remplir) : ses articles,
      déclinaisons et rayons apparaissent ; Escale Bagages, lue, ne change pas.
   6. Simuler son activité (simuler) : des commandes à toutes les étapes,
      numérotées avec le préfixe par défaut (les trois lettres de l'adresse).
   7. Le préfixe des numéros (prefixe, carte « Cycle de vie », champ
      « Numéros ») : trop court, arrêté avant l'envoi ; invalide, refusé avec
      la règle ; un nouveau préfixe, tapé en minuscules, enregistré.
   8. Le propriétaire, au téléphone : les commandes simulées et le catalogue
      dans son backoffice ; une vente au comptoir, la boutique encore en
      préparation (la saisie y marche, seule la vitrine attend), prend le
      NOUVEAU préfixe, le compteur continue, les anciennes gardent le leur ;
      la vente est relue en base (client, article, remise et payée, stock).
      Puis le préfixe vidé ramène les trois lettres de l'adresse.
   9. La recherche de la console (Ctrl+K → /recherche) : la boutique, son
      client (par téléphone), son propriétaire (par e-mail), Escale Bagages.
  10. Le tableau de bord exporté (tableau/export) : sans, puis avec les
      démonstrations ; le fichier relu face à l'écran.
  11. « Connecter SkanFact » (SkanFact simulé par le relais local) : refusé
      chez SkanFact, retour rejoué (skanfact/refus), une erreur et un code
      illisibles, la session fermée entre-temps, puis autorisé ; des états
      falsifiés sont refusés.
  12. Devenue cliente, sans matricule : le propriétaire donne sa CIN dans son
      Abonnement, chiffrée ; la console la lit, et cela se voit (nadia N076).
      Il joint son tarif (CSV) à un ticket ; la console le télécharge ; un
      programme déguisé est refusé (console N008).
  13. Le départ (console N065, N066, N067) : la fiche dit ce qui est en
      cours ; fermée avec un mot, le propriétaire l'apprend par e-mail et en
      tête de son backoffice, et emporte tout (données, photos). Rien ne
      s'efface avant sept jours, ni sous un nom approchant ; puis le nom tapé
      juste efface cette boutique, et elle seule.
  14. Rangement : l'administrateur du parcours quitte l'équipe SkanEcom.

     cd application && set -a; . ../.outils/api-locale.env; set +a
     node essais/parcours-complements-console-boutique.mjs
     (base locale avec le jeu de démo, API locale, application sur 4200 ;
     psql pour inscrire l'administrateur du parcours et le propriétaire de
     la boutique. Chaque passage crée sa boutique, son propriétaire et ses
     numéros (suffixe horodaté) : il se rejoue sans réinitialiser la base.
     Escale Bagages n'est que lue. À la fin, l'administrateur du parcours
     quitte l'équipe SkanEcom ; la boutique du passage est effacée, sauf
     sa ligne et son journal.)

   Défauts du produit relevés le 05/12/2026, corrigés le 06/12/2026 et
   vérifiés depuis comme le bon comportement : la phrase sous « Numéros »
   dit la règle du préfixe ; les deux gestes ont leur nom au journal
   (« Activité simulée », « Préfixe des numéros de commande changé ») ; le
   refus d'une seconde simulation est la phrase de la base, sans
   préambule ; une commande se saisit pendant la préparation ; « Catalogue
   d'Escale Bagages posé » s'élide.
   ========================================================================== */

const t = creeTesteur();
const { pause, note, verifie, capture, clic, tape, etape, envoie } = t;
const CONSOLE = t.adresse("console.localhost");
const GESTION = t.adresse("gestion.localhost");
const RELAIS = process.env.RELAIS ?? "http://127.0.0.1:54321";
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL ?? RELAIS;
const CLE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const SF = `${RELAIS}/skanfact-dev`;
// L'entreprise SkanFact du commerçant (relais local) : pas celle que le parcours du backoffice donne à Maymar.
const ATELIER = { id: "00000000-0000-4000-8888-00000000e002", nom: "Atelier des Sources SARL" };
const ESCALE = { slug: "escale-bagages", nom: "Escale Bagages" };
const annee = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis", year: "numeric" }).format(new Date()));

const SUFFIXE = Date.now().toString(36).slice(-5);
const SLUG = `voyage-${SUFFIXE}`;
const NOM = `Voyages Kerkennah ${SUFFIXE}`;
const HOTE = `${SLUG}.localhost`;
const PREFIXE_DEFAUT = "VOY";
const PREFIXE_NEUF = `K${SUFFIXE.slice(-3)}`.toUpperCase();
// Des numéros neufs à chaque passage.
const horloge = String(Date.now() % 10_000_000).padStart(7, "0");
const CONTACT = { nom: "Hela Ben Salah, la gérante", telephone: `2${horloge}` };
const CLIENT_COMPTOIR = { nom: "Sami Gharbi", telephone: `9${horloge}` };
// Un administrateur de la plateforme propre à ce parcours : sa double authentification ne gêne aucun autre parcours.
const ADMIN = { email: "complements-console@skanecom.test", mdp: "console-locale-skanecom" };
const PROPRIETAIRE = { email: `proprietaire-${SUFFIXE}@voyage.test`, mdp: "equipe-locale-skanecom" };
const lisible = (n) => `${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}`;
const numero = (prefixe, rang) => `${prefixe}-${annee}-${String(rang).padStart(5, "0")}`;

/* ---------------------------------------------------------------- outils */

const espaces = (s) => String(s).replace(/\s+/g, " ").trim();
/* La base locale, pour ce que l'écran ne pose pas (l'administrateur du parcours, le propriétaire). */
const sql = (requete) => execFileSync("psql", ["-X", "-q", "-At", "-h", "127.0.0.1", "-p", process.env.BASE_LOCALE_PORT ?? "54322",
  "-U", "postgres", "-d", process.env.BASE_LOCALE_NOM ?? "skanecom", "-v", "ON_ERROR_STOP=1", "-c", requete],
  { encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env } }).trim();

/* L'API de données, en lecture, avec la clé de service : ce qui est enregistré. */
async function lit(chemin) {
  const r = await fetch(`${SUPA}/rest/v1/${chemin}`, { headers: { apikey: CLE, authorization: `Bearer ${CLE}` } });
  if (!r.ok) throw new Error(`GET ${chemin} : ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

/* L'API d'administration de GoTrue (clé service_role, .outils/api-locale.env). */
async function gotrue(methode, chemin, corps) {
  const r = await fetch(`${SUPA}/auth/v1${chemin}`, {
    method: methode,
    headers: { apikey: CLE, authorization: `Bearer ${CLE}`, "content-type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  if (!r.ok) throw new Error(`GoTrue ${methode} ${chemin} : HTTP ${r.status}`);
  return r.status === 204 ? null : r.json();
}

/* Un compte prêt pour ce passage : créé s'il manque, son mot de passe connu, sans double authentification
   enregistrée (elle sera proposée à la connexion, puis faite). */
async function comptePret({ email, mdp }) {
  // Cherché en base plutôt que dans une page de GoTrue : une base rejouée peut compter plus de mille comptes.
  const id = sql(`select id from auth.users where lower(email) = lower('${email.replace(/'/g, "''")}')`);
  let u = id ? { id } : null;
  if (!u) u = await gotrue("POST", "/admin/users", { email, password: mdp, email_confirm: true });
  else await gotrue("PUT", `/admin/users/${u.id}`, { password: mdp });
  for (const f of (await gotrue("GET", `/admin/users/${u.id}/factors`)) ?? []) await gotrue("DELETE", `/admin/users/${u.id}/factors/${f.id}`);
  return u;
}

/* TOTP (RFC 6238) : ce que calcule une application d'authentification. Un code par pas de
   30 secondes et par compte : on attend le pas suivant plutôt que de redonner un code déjà servi. */
function base32(s) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of s.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const octets = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) octets.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(octets);
}
function totp(secret, pas) {
  const tampon = Buffer.alloc(8);
  tampon.writeBigUInt64BE(BigInt(pas));
  const h = createHmac("sha1", base32(secret)).update(tampon).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const servis = new Map();
async function codeFrais(secret) {
  while (Math.floor(Date.now() / 30_000) <= (servis.get(secret) ?? 0)) await pause(1000);
  const pas = Math.floor(Date.now() / 30_000);
  servis.set(secret, pas);
  return totp(secret, pas);
}

/* Une requête brute vers l'application (hors du navigateur) : pour lire une redirection sans la
   suivre, poster un formulaire « à la main » ou venir sans session. */
function brut(base, methode, chemin, { cookies = "", entetes = {}, formulaire } = {}) {
  const corps = formulaire ? new URLSearchParams(formulaire).toString() : undefined;
  return new Promise((ok, ko) => {
    const req = http.request({
      host: "127.0.0.1", port: Number(t.port), method: methode, path: chemin,
      headers: {
        host: new URL(base).host, ...(cookies ? { cookie: cookies } : {}), ...entetes,
        ...(corps ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(corps) } : {}),
      },
    }, (r) => {
      let texte = "";
      r.on("data", (m) => (texte += m));
      r.on("end", () => ok({ status: r.statusCode, location: r.headers.location ?? "", type: r.headers["content-type"] ?? "", texte }));
    });
    req.on("error", ko);
    req.end(corps);
  });
}
const cookiesDe = async (contexte, base) => (await contexte.cookies(base)).map((c) => `${c.name}=${c.value}`).join("; ");
/* Un formulaire de la fiche posté à la main, avec la session de l'administrateur, depuis la console. */
const posteFiche = async (contexte, geste, formulaire) => brut(CONSOLE, "POST", `/boutiques/${SLUG}/${geste}`, {
  cookies: await cookiesDe(contexte, CONSOLE), entetes: { origin: CONSOLE, referer: `${CONSOLE}/boutiques/${SLUG}` }, formulaire,
});
const parametre = (location, nom) => new URL(location || "/", CONSOLE).searchParams.get(nom) ?? "";

/* Un fichier CSV (séparateur « ; », guillemets doublés), en lignes et en cellules. */
function lignesCsv(texte) {
  const lignes = [];
  let ligne = [];
  let champ = "";
  let entre = false;
  const s = texte.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (entre) {
      if (c === '"' && s[i + 1] === '"') { champ += '"'; i++; } else if (c === '"') entre = false; else champ += c;
    } else if (c === '"') entre = true;
    else if (c === ";") { ligne.push(champ); champ = ""; }
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      ligne.push(champ); lignes.push(ligne); ligne = []; champ = "";
    } else champ += c;
  }
  if (champ || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  return lignes;
}

/* Ce qu'une personne attend de voir à l'écran, dans un délai. */
const attend = async (fn, ms = 8000) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await fn().catch(() => false)) return true; await pause(200); } return false; };
/* Au téléphone, le doigt plutôt que la souris. */
const touche = async (p, loc) => { await loc.scrollIntoViewIfNeeded(); await loc.tap(); await pause(150); };

/* ---------------------------------------------------------------- préparatifs */

const escaleId = sql(`select id from plateforme.boutiques where slug = '${ESCALE.slug}'`);
if (!escaleId) throw new Error(`${ESCALE.slug} introuvable : charger le jeu de démo (outils/base-locale.sh)`);
const admin = await comptePret(ADMIN);
sql(`insert into plateforme.administrateurs (user_id, role) values ('${admin.id}', 'super_admin')
     on conflict (user_id) do update set role = 'super_admin'`);
const proprietaire = await comptePret(PROPRIETAIRE);

const navigateur = await t.navigateur();
const ctx = await navigateur.newContext({ viewport: { width: 1366, height: 860 }, locale: "fr-FR", acceptDownloads: true });
const page = await ctx.newPage();
t.espion(page, "console");
let boutiqueId = "";
let nbSimulees = 0;

const etapeVisible = () => page.locator(".nb-etape:not([hidden]) .nb-etape-titre").innerText();
const continuer = () => clic(page, page.locator(".nb-etape:not([hidden]) [data-suivant]"));
const carteCatalogue = () => page.locator("section:has(#t-catalogue)");
const carteDemo = () => page.locator("section:has(#t-demonstration)");
const carteVie = () => page.locator("section#vie");
const journalFiche = () => page.locator("section:has(#t-journal)").innerText();
const messageOk = () => page.locator("p.message-succes[role=status]").first().innerText();
const messageErreur = () => page.locator("p.message-erreur[role=alert]").first().innerText();
/* Les compteurs de la carte « Catalogue » de la fiche : Produits, Publiés, Variantes, Rayons. */
const compteurs = async () => Object.fromEntries(await carteCatalogue().locator("dl > div").evaluateAll((ds) =>
  ds.map((d) => [d.querySelector("dt")?.textContent?.trim() ?? "", Number((d.querySelector("dd")?.textContent ?? "").replace(/\D/g, ""))])));
const fiche = () => page.goto(`${CONSOLE}/boutiques/${SLUG}`, { waitUntil: "networkidle" });
const reglagePrefixe = async () => (await lit(`reglages?select=valeur&boutique_id=eq.${boutiqueId}&cle=eq.commande.prefixe_numero`))[0]?.valeur ?? null;
const commandesDe = () => lit(`commandes?select=numero,statut,created_at&boutique_id=eq.${boutiqueId}&order=numero`);

/* ------------------------------------------------------------------ */
console.log("\n== 1. Connexion à la console ==");

let secretAdmin = "";
await etape("l'administrateur se connecte et enregistre sa double authentification", async () => {
  await page.goto(CONSOLE + "/", { waitUntil: "networkidle" });
  verifie(new URL(page.url()).pathname === "/connexion", "sans session, la console mène à la connexion");
  await clic(page, page.locator("#email"));
  await tape(page, ADMIN.email);
  await clic(page, page.locator("#mot_de_passe"));
  await tape(page, ADMIN.mdp);
  await clic(page, page.getByRole("button", { name: "Se connecter" }));
  await page.waitForURL(/double-authentification/);
  await page.waitForLoadState("networkidle");
  secretAdmin = (await page.locator("[data-secret-totp]").textContent()).trim();
  verifie(/^[A-Z2-7]{16,}$/.test(secretAdmin), "le QR code et la clé à saisir à la main s'affichent");
  await clic(page, page.locator("#code"));
  await tape(page, await codeFrais(secretAdmin));
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !u.pathname.includes("double-authentification"), { timeout: 20_000 });
  await page.goto(CONSOLE + "/", { waitUntil: "networkidle" });
  const tuiles = await page.locator(".pl-tuile .pl-nom").allInnerTexts();
  verifie(tuiles.includes(ESCALE.nom), `la console s'ouvre : ${tuiles.length} boutiques, dont ${ESCALE.nom}`);
  await capture(page, "cb-console-accueil");
});

/* ------------------------------------------------------------------ */
console.log("\n== 2. Une boutique de démonstration, en cinq étapes ==");

await etape("« Nouvelle boutique » : une démonstration, l'adresse gratuite, sans métier, SkanFact coché", async () => {
  await clic(page, page.getByRole("link", { name: "Nouvelle boutique" }).first());
  await page.waitForURL(/nouvelle-boutique/);
  await page.waitForLoadState("networkidle");
  verifie((await etapeVisible()) === "1. Le client", "l'assistant s'ouvre sur « 1. Le client »");
  await clic(page, page.locator("#nom"));
  await tape(page, NOM);
  verifie((await page.locator("#slug").inputValue()) === `voyages-kerkennah-${SUFFIXE}`, `l'identifiant suit le nom (${await page.locator("#slug").inputValue()})`);
  await clic(page, page.locator("#slug"));
  await page.keyboard.press("ControlOrMeta+a");
  await tape(page, SLUG);
  await clic(page, page.locator("#contact_nom"));
  await tape(page, CONTACT.nom);
  await clic(page, page.locator("#contact_telephone"));
  await tape(page, lisible(CONTACT.telephone));
  const demo = page.locator("label.choix-carte", { hasText: "C'est une boutique de démonstration" });
  await clic(page, demo);
  verifie(await demo.locator("input[name=demonstration]").isChecked(), "« C'est une boutique de démonstration » est cochée dès la première étape");
  await capture(page, "cb-nouvelle-demonstration");
  await continuer();
  // (l'étape vérifie d'abord au serveur que l'identifiant est libre)
  verifie(await attend(async () => (await etapeVisible()) === "2. Le domaine"), "« Continuer » : l'étape du domaine");
  verifie(await page.locator("input[name=domaine_mode][value=provisoire]").isChecked()
    && (await page.locator("[data-adresse-provisoire]").innerText()) === HOTE, `par défaut, l'adresse gratuite : ${HOTE}`);
  await continuer();
  verifie((await etapeVisible()) === "3. Le métier" && await page.locator("input[name=metier][value='']").isChecked(),
    "l'étape du métier : « Aucun : partir de zéro » (le préréglage se posera depuis sa fiche)");
  await continuer();
  verifie((await etapeVisible()) === "4. L'apparence", "l'étape de l'apparence");
  await continuer();
  verifie((await etapeVisible()) === "5. L'offre", "l'étape de l'offre");
  const caseSkanFact = page.locator(".nb-module", { has: page.locator("input[value=skanfact]") });
  await clic(page, caseSkanFact);
  verifie(await caseSkanFact.locator("input[name=module]").isChecked(), "le module Facturation SkanFact est coché, pour l'activer dès la création");
  const recap = (await page.locator("[data-recap]").innerText()).replace(/\s+/g, " ");
  verifie(recap.includes(NOM) && recap.includes(HOTE) && recap.includes(CONTACT.nom), `« Avant de créer » : ${recap.slice(0, 160)}…`);
  await capture(page, "cb-nouvelle-recap");
  await clic(page, page.getByRole("button", { name: "Créer la boutique" }));
  await page.waitForURL(new RegExp(`/boutiques/${SLUG}(\\?|$)`), { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  verifie((await messageOk()).startsWith("Boutique créée, en préparation"), `« ${await messageOk()} »`);
  verifie((await page.locator("h1").first().innerText()).includes("Démonstration"), "l'en-tête de sa fiche dit « Démonstration »");
  boutiqueId = await page.locator("input[name=boutique_id]").first().inputValue();
  verifie(/^[0-9a-f-]{36}$/.test(boutiqueId), "la boutique existe en base");
  verifie(sql(`select actif from plateforme.modules_actifs where boutique_id = '${boutiqueId}' and module = 'skanfact'`) === "t",
    "le module Facturation SkanFact est allumé pour elle");
  await capture(page, "cb-fiche-creee", true);
});

// Le propriétaire de la boutique (son invitation n'est pas l'objet de ce parcours) : inscrit dans l'équipe.
if (boutiqueId) {
  sql(`insert into plateforme.membres (boutique_id, user_id, role) values ('${boutiqueId}', '${proprietaire.id}', 'proprietaire')
       on conflict (boutique_id, user_id) do update set role = 'proprietaire', actif = true`);
}

/* ------------------------------------------------------------------ */
console.log("\n== 3. Le modèle du catalogue ==");

await etape("« Un modèle » : un CSV qu'Excel ouvre avec ses accents", async () => {
  await clic(page, carteCatalogue().getByRole("link", { name: /Importer un catalogue/ }));
  await page.waitForURL(new RegExp(`/boutiques/${SLUG}/import$`));
  await page.waitForLoadState("networkidle");
  const lien = page.getByRole("link", { name: "Un modèle" });
  verifie((await lien.getAttribute("href")) === `/boutiques/${SLUG}/import/modele.csv`, "le lien du modèle, sous « Ce que le fichier doit contenir »");
  const [telechargement] = await Promise.all([page.waitForEvent("download"), clic(page, lien)]);
  const octets = readFileSync(await telechargement.path());
  verifie(telechargement.suggestedFilename() === "modele-catalogue-skanecom.csv", `le fichier : ${telechargement.suggestedFilename()}`);
  verifie(octets[0] === 0xef && octets[1] === 0xbb && octets[2] === 0xbf, "il commence par la marque UTF-8 : Excel garde les accents");
  const lignes = lignesCsv(octets.toString("utf8"));
  const [tete, ...exemples] = lignes;
  verifie(["Référence", "Désignation", "Rayon", "PV TTC", "PA HT", "TVA", "Quantité", "Code-barres", "Taille"].every((c) => tete.includes(c)),
    `ses colonnes : ${tete.join(" · ")}`);
  verifie(exemples.length === 3 && exemples[1][1] === exemples[2][1] && exemples[1][tete.indexOf("Taille")] !== exemples[2][tete.indexOf("Taille")],
    `trois lignes d'exemple, dont un même article en deux tailles (« ${exemples[1]?.[1]} »)`);
  verifie(exemples.every((l) => /^\d+,\d{3}$/.test(l[tete.indexOf("PV TTC")])), `les prix en dinars, à la virgule (${exemples.map((l) => l[tete.indexOf("PV TTC")]).join(", ")})`);
  await capture(page, "cb-import-modele");
  const sans = await brut(CONSOLE, "GET", `/boutiques/${SLUG}/import/modele.csv`);
  verifie(sans.status === 303 && sans.location === "/connexion", `sans session, le modèle mène à la connexion (${sans.status} → ${sans.location})`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 4. Le préréglage d'un métier ==");

let rayonsMetier = 0;
await etape("sans métier choisi, « Poser le préréglage » le demande", async () => {
  await fiche();
  const c = await compteurs();
  verifie(c.Produits === 0 && c.Rayons === 0, `la boutique est vide : ${c.Produits} produit, ${c.Rayons} rayon`);
  const details = page.locator("details.mt-appliquer:not(.dc-pli)");
  await clic(page, details.locator("summary"));
  verifie(await details.locator("input[name=metier]:checked").count() === 0, "aucun métier n'est choisi d'avance");
  await envoie(page, details.getByRole("button", { name: "Poser le préréglage" }));
  verifie((await messageErreur()) === "Choisissez un métier.", `« ${await messageErreur()} »`);
  verifie((await compteurs()).Rayons === 0, "rien n'est posé");
});

await etape("« Bagages et voyage » : ses rayons, ses caractéristiques, sa palette et son accueil", async () => {
  const details = page.locator("details.mt-appliquer:not(.dc-pli)");
  if ((await details.getAttribute("open")) === null) await clic(page, details.locator("summary"));
  const carte = details.locator("label.mt-carte", { hasText: "Bagages et voyage" });
  const pose = (await carte.locator(".mt-pose").innerText()).trim();
  rayonsMetier = Number(/(\d+) rayons?/.exec(pose)?.[1] ?? 0);
  await clic(page, carte);
  verifie(await carte.locator("input[name=metier]").isChecked(), `« Bagages et voyage » choisi : ${pose}`);
  await capture(page, "cb-metier-choisi");
  await envoie(page, details.getByRole("button", { name: "Poser le préréglage" }));
  const ok = await messageOk();
  verifie(new RegExp(`^Préréglage posé : ${rayonsMetier} rayons, \\d+ caractéristiques, la palette du métier et son accueil\\.$`).test(ok), `« ${ok} »`);
  const c = await compteurs();
  verifie(c.Rayons === rayonsMetier && c.Produits === 0, `la carte « Catalogue » compte ${c.Rayons} rayons, toujours aucun produit`);
  verifie(await page.locator("details.mt-appliquer:not(.dc-pli)").count() === 0, "la boutique n'est plus vide : le préréglage ne se propose plus");
  const journal = await journalFiche();
  verifie(journal.includes("Préréglage du métier posé") && journal.includes("Bagages et voyage"), "son journal le trace : « Préréglage du métier posé · Bagages et voyage »");
  const rayons = await lit(`categories?select=slug&boutique_id=eq.${boutiqueId}`);
  verifie(rayons.length === rayonsMetier, `en base : ${rayons.map((r) => r.slug).join(", ")}`);
  await capture(page, "cb-metier-pose");
});

await etape("un second préréglage, posté à la main, est refusé", async () => {
  const inconnu = await posteFiche(ctx, "metier", { boutique_id: boutiqueId, metier: "astronomie" });
  verifie(inconnu.status === 303 && parametre(inconnu.location, "erreur") === "Métier inconnu.", `un métier qui n'existe pas : « ${parametre(inconnu.location, "erreur")} »`);
  const r = await posteFiche(ctx, "metier", { boutique_id: boutiqueId, metier: "mode" });
  const erreur = parametre(r.location, "erreur");
  verifie(r.status === 303 && erreur === "Cette boutique a déjà un catalogue : un préréglage ne vient que sur une boutique vide.", `la boutique a ses rayons : « ${erreur} »`);
  await page.goto(CONSOLE + r.location, { waitUntil: "networkidle" });
  verifie((await messageErreur()) === erreur, "la fiche le dit, en haut");
  verifie((await compteurs()).Rayons === rayonsMetier, "les rayons du métier restent ceux de « Bagages et voyage »");
});

/* ------------------------------------------------------------------ */
console.log("\n== 5. Remplir la démonstration depuis Escale Bagages ==");

const escaleAvant = { produits: (await lit(`produits?select=id&boutique_id=eq.${escaleId}`)).length, variantes: (await lit(`variantes?select=id&boutique_id=eq.${escaleId}`)).length };
let rayonsAttendus = 0;
await etape("le catalogue d'Escale Bagages, au nom de la boutique", async () => {
  await fiche();
  const mesRayons = new Set((await lit(`categories?select=slug&boutique_id=eq.${boutiqueId}`)).map((r) => r.slug));
  const rayonsEscale = await lit(`categories?select=slug&boutique_id=eq.${escaleId}&parent_id=is.null`);
  rayonsAttendus = mesRayons.size + rayonsEscale.filter((r) => !mesRayons.has(r.slug)).length;
  const form = carteCatalogue().locator(`form[action="/boutiques/${SLUG}/remplir"]`);
  verifie(await form.isVisible(), "une démonstration vide : la carte « Catalogue » propose de la remplir");
  const option = form.locator("option", { hasText: `${ESCALE.nom} · ` });
  const texte = (await option.innerText()).trim();
  verifie(texte.includes(`${escaleAvant.produits} articles`) && texte.includes("Bagages et voyage"),
    `Escale Bagages est proposée, avec son métier et ses articles : « ${texte} »`);
  // Le préréglage a dit le métier : la démonstration du même métier est choisie d'office, jamais une autre (alpha, console N113).
  verifie((await form.locator("select[name=source]").inputValue()) === await option.getAttribute("value"), "du même métier, elle est choisie d'office");
  await form.locator("select[name=source]").selectOption(await option.getAttribute("value"));
  await capture(page, "cb-remplir-choix");
  await envoie(page, form.getByRole("button", { name: "Remplir la démonstration" }));
  const ok = await messageOk();
  // « d'Escale Bagages » : élidé devant une voyelle.
  verifie(ok === `Catalogue d'${ESCALE.nom} posé : ${escaleAvant.produits} articles, ${escaleAvant.variantes} versions, leurs photos et l'accueil. Simulez maintenant son activité, plus bas.`,
    `« ${ok} »`);
  const c = await compteurs();
  verifie(c.Produits === escaleAvant.produits && c.Variantes === escaleAvant.variantes && c.Publiés > 0,
    `les compteurs de la fiche : ${c.Produits} produits (${c.Publiés} publiés), ${c.Variantes} variantes`);
  verifie(c.Rayons === rayonsAttendus, `les rayons du métier, plus ceux qui manquaient : ${c.Rayons} (attendu ${rayonsAttendus})`);
  verifie(await carteCatalogue().locator(`form[action="/boutiques/${SLUG}/remplir"]`).count() === 0, "remplie, elle ne se propose plus");
  const journal = await journalFiche();
  verifie(journal.includes("Démonstration remplie depuis une autre") && journal.includes(ESCALE.slug), "son journal le trace, avec la boutique d'origine");
  const images = await lit(`produit_images?select=chemin&boutique_id=eq.${boutiqueId}&limit=1`);
  verifie(images.length === 1, `les photos suivent (${images[0]?.chemin ?? "aucune"})`);
  await capture(page, "cb-remplie", true);
});

await etape("Escale Bagages, lue, ne change pas ; remplir une seconde fois est refusé", async () => {
  const apres = { produits: (await lit(`produits?select=id&boutique_id=eq.${escaleId}`)).length, variantes: (await lit(`variantes?select=id&boutique_id=eq.${escaleId}`)).length };
  verifie(apres.produits === escaleAvant.produits && apres.variantes === escaleAvant.variantes,
    `Escale Bagages garde ses ${apres.produits} articles et ${apres.variantes} déclinaisons`);
  const r = await posteFiche(ctx, "remplir", { boutique_id: boutiqueId, source: escaleId });
  verifie(r.status === 303 && parametre(r.location, "erreur") === "La boutique a déjà des articles : elle ne se remplit qu'à vide",
    `« ${parametre(r.location, "erreur")} »`);
  verifie((await lit(`produits?select=id&boutique_id=eq.${boutiqueId}`)).length === escaleAvant.produits, "rien n'est copié deux fois");
});

/* ------------------------------------------------------------------ */
console.log("\n== 6. Simuler son activité ==");

await etape("« Simuler l'activité » : deux mois et demi de commandes, numérotées VOY", async () => {
  await fiche();
  const bouton = carteDemo().getByRole("button", { name: "Simuler l'activité" });
  verifie(await bouton.isEnabled(), "des produits publiés : la simulation est possible");
  await envoie(page, bouton);
  const ok = await messageOk();
  const m = /: (\d+) commandes de (\d+) clients/.exec(ok);
  nbSimulees = Number(m?.[1] ?? 0);
  verifie(nbSimulees > 0 && Number(m?.[2]) > 0, `« ${ok} »`);
  verifie((await carteDemo().innerText()).includes(`Activité en place : ${nbSimulees} commandes dans son backoffice.`), "la carte de la démonstration le dit");
  const commandes = await commandesDe();
  verifie(commandes.length === nbSimulees, `en base : ${commandes.length} commandes`);
  verifie(commandes.every((k) => new RegExp(`^${PREFIXE_DEFAUT}-${annee}-\\d{5}$`).test(k.numero)),
    `toutes numérotées avec les trois lettres de l'adresse : ${commandes[0]?.numero} … ${commandes.at(-1)?.numero}`);
  const statuts = new Set(commandes.map((k) => k.statut));
  verifie(statuts.size >= 4, `à toutes les étapes : ${[...statuts].join(", ")}`);
  const plusVieille = Math.min(...commandes.map((k) => Date.parse(k.created_at)));
  verifie(Date.now() - plusVieille > 45 * 86_400_000, `étalées dans le temps (la plus ancienne le ${new Date(plusVieille).toLocaleDateString("fr-FR")})`);
  await capture(page, "cb-simulee");
});

await etape("simuler une seconde fois, posté à la main, est refusé", async () => {
  const r = await posteFiche(ctx, "simuler", { boutique_id: boutiqueId });
  const erreur = parametre(r.location, "erreur");
  const phrase = "La boutique a déjà des commandes : l'activité ne se simule qu'une fois.";
  // Comme « remplir » : la phrase de la base telle quelle, sans préambule technique.
  verifie(r.status === 303 && erreur === phrase, `refusé, la raison dite sans préambule : « ${erreur} »`);
  await page.goto(CONSOLE + r.location, { waitUntil: "networkidle" });
  verifie((await messageErreur()) === phrase, `la fiche l'affiche : « ${await messageErreur()} »`);
  verifie((await commandesDe()).length === nbSimulees, "aucune commande de plus");
});

await etape("vider la démonstration : le geste se confirme et dit ce qu'il emporte ; une cliente est refusée", async () => {
  // Remplie du mauvais catalogue, elle ne se corrigeait qu'en refaisant une boutique (alpha, console N113).
  await fiche();
  await clic(page, carteDemo().getByRole("button", { name: "Vider la démonstration…" }));
  const pli = page.locator("#vider-demonstration");
  verifie(await pli.isVisible() && (await pli.innerText()).includes(`${nbSimulees} commandes`), "la question dit ce qui partirait");
  verifie((await pli.locator("input[value=activite]").isChecked()), "par défaut, l'activité seulement : le catalogue reste");
  await capture(page, "cb-vider");
  await clic(page, pli.getByRole("button", { name: "Annuler" }));
  const cliente = sql("select id from plateforme.boutiques where slug = 'maymar'");
  if (cliente) {
    const r = await posteFiche(ctx, "vider", { boutique_id: cliente, quoi: "tout" });
    verifie(r.status === 303 && (parametre(r.location, "erreur") ?? "").includes("démonstration"), `une boutique cliente ne se vide pas : « ${parametre(r.location, "erreur")} »`);
  }
});

/* ------------------------------------------------------------------ */
console.log("\n== 7. Le préfixe des numéros de commande ==");

await etape("la carte « Cycle de vie » dit le numéro d'aujourd'hui", async () => {
  await fiche();
  const champ = carteVie().locator("#bt-prefixe");
  verifie((await champ.inputValue()) === "" && (await champ.getAttribute("placeholder")) === PREFIXE_DEFAUT, `le champ « Numéros » est vide, « ${PREFIXE_DEFAUT} » en filigrane`);
  verifie((await carteVie().locator("#bt-prefixe-aide").innerText()).includes(`Les commandes sont numérotées ${PREFIXE_DEFAUT}-${annee}-00001`),
    "l'aide donne l'exemple du numéro");
});

await etape("un préfixe d'une lettre est arrêté avant l'envoi", async () => {
  const champ = carteVie().locator("#bt-prefixe");
  await clic(page, champ);
  await tape(page, "v");
  // Ce qui part vers la route du préfixe pendant le clic : rien, si le navigateur arrête l'envoi.
  const envois = [];
  const guette = (r) => { if (r.method() === "POST" && new URL(r.url()).pathname === `/boutiques/${SLUG}/prefixe`) envois.push(r.url()); };
  page.on("request", guette);
  await clic(page, carteVie().getByRole("button", { name: "Changer le préfixe" }));
  await pause(800);
  page.off("request", guette);
  const v = await champ.evaluate((e) => ({ valide: e.validity.valid, motif: e.validity.patternMismatch, message: e.validationMessage }));
  verifie(!v.valide && v.motif, "le navigateur arrête l'envoi : une lettre ne suit pas le motif du champ");
  verifie(envois.length === 0, `aucun envoi vers /boutiques/${SLUG}/prefixe (${envois.length})`);
  const sous = (await carteVie().locator(".champ-erreur").first().innerText().catch(() => "")).trim();
  // La règle du préfixe : de 2 à 6 lettres ou chiffres (capitales permises, pas de tiret), dans l'infobulle et sous le champ.
  const regle = "De 2 à 6 lettres ou chiffres, sans espace ni accent.";
  verifie(v.message === regle, `l'infobulle dit la règle du préfixe : « ${v.message} »`);
  verifie(sous === regle, `la même phrase s'écrit sous le champ : « ${sous} »`);
  await capture(page, "cb-prefixe-trop-court");
});

await etape("un préfixe invalide posté quand même : refusé, la règle dite dans la carte", async () => {
  const r = await posteFiche(ctx, "prefixe", { boutique_id: boutiqueId, prefixe: "É-1" });
  const erreur = parametre(r.location, "erreur");
  verifie(r.status === 303 && parametre(r.location, "carte") === "vie"
    && erreur === "Le préfixe fait de 2 à 6 lettres ou chiffres, sans espace ni accent (exemple : MAY).", `« ${erreur} »`);
  await page.goto(CONSOLE + r.location, { waitUntil: "networkidle" });
  verifie((await carteVie().getByRole("alert").innerText()) === erreur, "la carte « Cycle de vie » affiche le refus, là où l'on tape");
  verifie((await reglagePrefixe()) === null, "le préfixe n'a pas changé");
  await capture(page, "cb-prefixe-refuse");
});

await etape(`le nouveau préfixe, tapé en minuscules : ${PREFIXE_NEUF}`, async () => {
  const champ = carteVie().locator("#bt-prefixe");
  await clic(page, champ);
  await page.keyboard.press("ControlOrMeta+a");
  await tape(page, PREFIXE_NEUF.toLowerCase());
  await envoie(page, carteVie().getByRole("button", { name: "Changer le préfixe" }));
  const ok = await carteVie().getByRole("status").innerText();
  verifie(ok === `Les prochaines commandes seront numérotées ${PREFIXE_NEUF}-${annee}-…. Celles déjà passées gardent leur numéro.`, `« ${ok} »`);
  verifie((await carteVie().locator("#bt-prefixe").inputValue()) === PREFIXE_NEUF, `le champ le montre en capitales : ${PREFIXE_NEUF}`);
  verifie((await carteVie().locator("#bt-prefixe-aide").innerText()).includes(`${PREFIXE_NEUF}-${annee}-00001`), "l'aide suit");
  verifie((await reglagePrefixe()) === PREFIXE_NEUF, "enregistré pour la boutique");
  const commandes = await commandesDe();
  verifie(commandes.length === nbSimulees && commandes.every((k) => k.numero.startsWith(`${PREFIXE_DEFAUT}-`)),
    `les ${commandes.length} commandes déjà passées gardent leur numéro ${PREFIXE_DEFAUT}-…`);
  await capture(page, "cb-prefixe-change");
  // Le journal de la fiche : une ligne par geste, « ce qui · le détail ».
  const lignes = (await page.locator("section:has(#t-journal) .bt-journal-quoi").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
  // Nommés en mots, avec leurs accents, comme les autres lignes (« Préréglage du métier posé »…).
  const prefixe = `Préfixe des numéros de commande changé · ${PREFIXE_NEUF}`;
  const simulee = `Activité simulée · ${nbSimulees} commandes`;
  verifie(lignes.includes(prefixe), `le journal de la boutique trace le changement de préfixe : « ${prefixe} » (${lignes.slice(0, 3).join(" | ")})`);
  verifie(lignes.includes(simulee), `et la simulation : « ${simulee} »`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 8. Le propriétaire, au téléphone : une vente après le changement ==");

const ctxTel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
const tel = await ctxTel.newPage();
t.espion(tel, "propriétaire");
let secretProprio = "";

/* Après le code : le backoffice (son accueil, ou « Aujourd'hui »), ou « Mon compte » d'abord quand la
   double authentification vient d'être activée (noter ses codes de secours) ; on revient alors aux commandes. */
async function entreBackoffice(p) {
  await p.waitForURL(new RegExp(`/gestion/${SLUG}(/[a-z-]+)?([?#]|$)`), { timeout: 20_000 });
  await p.waitForLoadState("networkidle");
  if (new URL(p.url()).pathname.endsWith("/compte")) await p.goto(`${GESTION}/gestion/${SLUG}`, { waitUntil: "networkidle" });
}
async function connexionProprio(p) {
  await p.goto(GESTION + "/connexion", { waitUntil: "networkidle" });
  await touche(p, p.locator("#email"));
  await tape(p, PROPRIETAIRE.email);
  await touche(p, p.locator("#mot_de_passe"));
  await tape(p, PROPRIETAIRE.mdp);
  await p.keyboard.press("Enter");
  await p.waitForURL(/double-authentification/, { timeout: 20_000 });
  await p.waitForLoadState("networkidle");
  if (await p.locator("[data-secret-totp]").count()) secretProprio = (await p.locator("[data-secret-totp]").textContent()).trim();
  await touche(p, p.locator("#code"));
  await tape(p, await codeFrais(secretProprio));
  await p.keyboard.press("Enter");
  await entreBackoffice(p);
}

await etape("le propriétaire entre, sa double authentification enregistrée", async () => {
  await connexionProprio(tel);
  verifie(new URL(tel.url()).pathname.startsWith(`/gestion/${SLUG}`), `il arrive dans le backoffice de ${NOM}`);
  await tel.goto(`${GESTION}/gestion/${SLUG}`, { waitUntil: "networkidle" });
});

await etape("les commandes simulées et le catalogue rempli sont dans son backoffice", async () => {
  const corps = await tel.locator("main").innerText();
  verifie(corps.includes(`${PREFIXE_DEFAUT}-${annee}-`), `la liste des commandes montre les commandes simulées (${PREFIXE_DEFAUT}-${annee}-…)`);
  await capture(tel, "cb-tel-commandes");
  const premiere = numero(PREFIXE_DEFAUT, 1);
  await tel.goto(`${GESTION}/gestion/${SLUG}/commandes/${premiere}`, { waitUntil: "networkidle" });
  verifie((await tel.locator("main").innerText()).includes(premiere), `la fiche de la première, ${premiere}, s'ouvre`);
  const [produit] = await lit(`produits?select=nom_fr&boutique_id=eq.${boutiqueId}&publie=eq.true&order=nom_fr&limit=1`);
  await tel.goto(`${GESTION}/gestion/${SLUG}/produits`, { waitUntil: "networkidle" });
  verifie((await tel.locator("main").innerText()).includes(produit?.nom_fr ?? "?"), `le catalogue montre les articles copiés (« ${produit?.nom_fr} »)`);
  await capture(tel, "cb-tel-catalogue");
});

let numeroComptoir = "";
/* « Saisir une commande » → « Au magasin » : un client de passage, un article par sa référence, « Enregistrer ».
   Rend le numéro de la vente et l'article vendu (son stock d'avant), ou le refus que l'écran affiche. */
async function venteAuComptoir() {
  const [article] = await lit(`variantes?select=sku,stock&boutique_id=eq.${boutiqueId}&actif=eq.true&stock=gt.2&order=sku&limit=1`);
  if (!article) throw new Error("aucun article en stock dans la boutique remplie");
  await tel.goto(`${GESTION}/gestion/${SLUG}`, { waitUntil: "networkidle" });
  await touche(tel, tel.getByRole("link", { name: "Saisir une commande" }).first());
  await tel.getByRole("heading", { name: "Saisir une commande" }).waitFor();
  await touche(tel, tel.locator(".sc-canal", { hasText: "Au magasin" }));
  verifie(await tel.getByLabel("Remis sur place").isChecked(), "« Au magasin » : remis sur place, sans adresse");
  await touche(tel, tel.getByLabel("Numéro du client"));
  await tape(tel, lisible(CLIENT_COMPTOIR.telephone));
  await tel.locator(".sc-client", { hasText: "Nouveau client" }).waitFor();
  await touche(tel, tel.getByLabel("Nom", { exact: true }));
  await tape(tel, CLIENT_COMPTOIR.nom);
  await touche(tel, tel.getByRole("combobox", { name: "Chercher un article" }));
  await tape(tel, article.sku);
  // La ligne dont la référence est exactement celle tapée (une autre peut commencer par les mêmes chiffres).
  const motifSku = new RegExp(`^${article.sku.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&")}$`);
  const exacte = (loc) => loc.filter({ has: tel.locator(".sc-sku", { hasText: motifSku }) });
  await touche(tel, exacte(tel.locator(".sc-resultat")).first());
  const lignes = tel.locator(".sc-lignes .sc-ligne");
  verifie(await lignes.count() === 1 && await exacte(lignes).count() === 1, `la commande compte une ligne, l'article ${article.sku}`);
  const enregistrer = tel.locator(".sc-barre").getByRole("button", { name: "Enregistrer", exact: true });
  verifie(await attend(async () => !(await enregistrer.isDisabled()), 10_000), `le total chiffré : « Enregistrer », sous le pouce`);
  await capture(tel, "cb-tel-saisie");
  await envoie(tel, () => touche(tel, enregistrer));
  const u = new URL(tel.url());
  if (u.pathname.endsWith("/commandes/nouvelle")) {
    await tel.locator(".sc-erreur").first().scrollIntoViewIfNeeded().catch(() => {});
    await capture(tel, "cb-tel-saisie-refusee");
    const affiche = (await tel.locator(".sc-erreur").first().innerText().catch(() => "")).trim();
    return { erreur: affiche || u.searchParams.get("erreur") || "(aucun message)" };
  }
  await tel.getByText("Vente enregistrée : remise et payée au comptoir.").waitFor({ timeout: 15_000 });
  return { numero: decodeURIComponent(u.pathname.split("/").pop()), article };
}

/* Ce qu'un propriétaire contrôle après sa vente : le numéro, sa fiche, ce qui est enregistré, le stock,
   les anciennes commandes. */
async function controleVente(article) {
  verifie(numeroComptoir === numero(PREFIXE_NEUF, nbSimulees + 1),
    `la vente porte le nouveau préfixe, à la suite du compteur de l'année : ${numeroComptoir} (attendu ${numero(PREFIXE_NEUF, nbSimulees + 1)})`);
  verifie((await tel.locator(".bo-fiche-tete").innerText()).includes(numeroComptoir), "sa fiche l'affiche en tête");
  const corps = await tel.locator("main").innerText();
  verifie(corps.includes(CLIENT_COMPTOIR.nom) && corps.includes(article.sku), `sa fiche montre le client (${CLIENT_COMPTOIR.nom}) et la référence vendue (${article.sku})`);
  await capture(tel, "cb-tel-vente");
  const [k] = await lit(`commandes?select=canal,sur_place,statut,statut_paiement,contact_nom,contact_telephone,commande_lignes(sku,quantite)`
    + `&boutique_id=eq.${boutiqueId}&numero=eq.${encodeURIComponent(numeroComptoir)}`);
  verifie(k?.canal === "magasin" && k?.sur_place === true && k?.statut === "livree" && k?.statut_paiement === "paye",
    `en base : au magasin, remise sur place, livrée et payée (${k?.canal}, ${k?.sur_place}, ${k?.statut}, ${k?.statut_paiement})`);
  verifie(k?.contact_nom === CLIENT_COMPTOIR.nom && k?.contact_telephone === `+216${CLIENT_COMPTOIR.telephone}`,
    `au nom du client de passage : ${k?.contact_nom}, ${k?.contact_telephone}`);
  verifie(JSON.stringify(k?.commande_lignes) === JSON.stringify([{ sku: article.sku, quantite: 1 }]),
    `une ligne : l'article ${article.sku}, une fois (${JSON.stringify(k?.commande_lignes)})`);
  const [apres] = await lit(`variantes?select=stock&boutique_id=eq.${boutiqueId}&sku=eq.${encodeURIComponent(article.sku)}`);
  verifie(apres?.stock === article.stock - 1, `le stock de ${article.sku} baisse d'une unité : ${article.stock} → ${apres?.stock}`);
  const commandes = await commandesDe();
  verifie(commandes.filter((c) => c.numero.startsWith(`${PREFIXE_DEFAUT}-`)).length === nbSimulees
    && commandes.filter((c) => c.numero.startsWith(`${PREFIXE_NEUF}-`)).length === 1,
    `en base : ${nbSimulees} commandes ${PREFIXE_DEFAUT}-… gardées, 1 commande ${PREFIXE_NEUF}-…`);
  await tel.goto(`${GESTION}/gestion/${SLUG}/commandes/${numero(PREFIXE_DEFAUT, nbSimulees)}`, { waitUntil: "networkidle" });
  verifie((await tel.locator(".bo-fiche-tete").innerText()).includes(numero(PREFIXE_DEFAUT, nbSimulees)),
    `la dernière commande d'avant le changement s'ouvre toujours sous ${numero(PREFIXE_DEFAUT, nbSimulees)}`);
}

await etape("une vente au comptoir, la boutique encore en préparation : le nouveau préfixe, le compteur continue", async () => {
  verifie(sql(`select statut from plateforme.boutiques where id = '${boutiqueId}'`) === "en_preparation", "la démonstration est en préparation");
  const r = await venteAuComptoir();
  // En préparation, la saisie marche : seule la vitrine attend l'ouverture.
  verifie(Boolean(r.numero), r.numero ? `enregistrée pendant la préparation : ${r.numero}` : `la vente est refusée : « ${r.erreur} »`);
  if (!r.numero) return;
  numeroComptoir = r.numero;
  await controleVente(r.article);
  verifie(sql(`select statut from plateforme.boutiques where id = '${boutiqueId}'`) === "en_preparation", "la vente n'ouvre pas la boutique : toujours en préparation");
});

await etape("le préfixe vidé : les trois lettres de l'adresse reviennent", async () => {
  await fiche();
  const champ = carteVie().locator("#bt-prefixe");
  await clic(page, champ);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await envoie(page, carteVie().getByRole("button", { name: "Changer le préfixe" }));
  const ok = await carteVie().getByRole("status").innerText();
  verifie(ok.startsWith(`Les prochaines commandes seront numérotées ${PREFIXE_DEFAUT}-${annee}-…`), `« ${ok} »`);
  verifie((await reglagePrefixe()) === null && (await champ.inputValue()) === "", "le réglage est retiré, le champ vide");
  verifie((await lit(`commandes?select=numero&boutique_id=eq.${boutiqueId}&numero=eq.${numeroComptoir}`)).length === 1, `${numeroComptoir} garde son numéro`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 9. La recherche de la console (Ctrl+K) ==");

const palette = page.locator("dialog.palette");
const champPalette = palette.getByRole("combobox", { name: "Rechercher et aller" });
async function cherche(terme) {
  if (!(await palette.evaluate((d) => d.open).catch(() => false))) {
    await page.keyboard.press("Control+k");
    await palette.waitFor({ state: "visible" });
  }
  await champPalette.fill("");
  await tape(page, terme);
}

await etape("une lettre ne cherche rien ; la boutique se retrouve par son nom", async () => {
  await fiche();
  await page.goto(`${CONSOLE}/tableau`, { waitUntil: "networkidle" });
  const envois = [];
  const note_ = (r) => { if (new URL(r.url()).pathname === "/recherche") envois.push(r.url()); };
  page.on("request", note_);
  await cherche("K");
  await pause(600);
  verifie(envois.length === 0, "une seule lettre : la palette ne montre que ses pages, sans interroger la console");
  await champPalette.fill("");
  await tape(page, `Kerkennah ${SUFFIXE}`);
  // Comme une personne qui lit la liste avant Entrée : les lignes de la recherche finale, la sienne en tête.
  await page.waitForLoadState("networkidle");
  const option = palette.locator(".palette-option", { hasText: NOM });
  await option.waitFor({ timeout: 8000 });
  verifie(await attend(async () => (await palette.locator(".palette-option").first().innerText()).includes(NOM)),
    `la boutique cherchée vient en tête de la liste (${await palette.locator(".palette-option").count()} ligne(s))`);
  page.off("request", note_);
  verifie(envois.length > 0, `la recherche part vers /recherche (${envois.length} envoi(s))`);
  const detail = (await option.locator(".palette-detail").innerText()).trim();
  verifie(detail === `${HOTE} · En préparation · démonstration`, `sous « Boutiques » : ${NOM} — ${detail}`);
  await capture(page, "cb-recherche-boutique");
  await page.keyboard.press("Enter");
  await page.waitForURL(new RegExp(`/boutiques/${SLUG}$`));
  verifie(true, "Entrée : sa fiche s'ouvre");
});

await etape("son client par son téléphone, son propriétaire par son e-mail, Escale Bagages par son nom", async () => {
  await page.waitForLoadState("networkidle");
  await cherche(lisible(CONTACT.telephone));
  const client = palette.locator(".palette-groupe", { hasText: "Clients des boutiques" }).locator(".palette-option").first();
  await client.waitFor({ timeout: 8000 });
  const texteClient = (await client.innerText()).replace(/\s+/g, " ");
  verifie(texteClient.includes(CONTACT.nom) && texteClient.includes(NOM), `le client, par son numéro : « ${texteClient} »`);
  await cherche(PROPRIETAIRE.email);
  const membre = palette.locator(".palette-groupe", { hasText: "Équipes des boutiques" }).locator(".palette-option").first();
  await membre.waitFor({ timeout: 8000 });
  const texteMembre = (await membre.innerText()).replace(/\s+/g, " ");
  verifie(texteMembre.includes(PROPRIETAIRE.email) && texteMembre.includes("Propriétaire"), `le propriétaire, par son e-mail : « ${texteMembre} »`);
  await capture(page, "cb-recherche-membre");
  await cherche("Escale Bag");
  const escale = palette.getByRole("group", { name: "Boutiques", exact: true }).locator(".palette-option", { hasText: ESCALE.nom }).first();
  await escale.waitFor({ timeout: 8000 });
  const detailEscale = (await escale.locator(".palette-detail").innerText()).trim();
  const statutEscale = { en_preparation: "En préparation", active: "Ouverte", suspendue: "Suspendue", fermee: "Fermée" }[sql(`select statut from plateforme.boutiques where id = '${escaleId}'`)];
  verifie(detailEscale.endsWith(`${statutEscale} · démonstration`), `Escale Bagages se retrouve aussi, sous « Boutiques » : ${detailEscale}`);
  await page.keyboard.press("Escape");
  verifie(!(await palette.evaluate((d) => d.open)), "Échap referme la palette");
  const sans = await brut(CONSOLE, "GET", `/recherche?q=${encodeURIComponent("Kerkennah")}`);
  verifie(sans.status === 401 && JSON.parse(sans.texte || "{}").elements?.length === 0, `sans session : ${sans.status}, aucune ligne`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 10. Le tableau de bord exporté ==");

/* Le fichier que « Exporter (CSV) » télécharge, relu. */
async function exporte() {
  const lien = page.getByRole("link", { name: /Exporter \(CSV\)/ });
  const [telechargement] = await Promise.all([page.waitForEvent("download"), clic(page, lien)]);
  const texte = readFileSync(await telechargement.path(), "utf8");
  // Le même lien relu par la page (le téléchargement du navigateur n'apparaît pas dans ses requêtes). Seuls l'en-tête
  // et la ligne de la boutique du parcours sont comparés : d'autres boutiques peuvent recevoir des commandes entre-temps.
  const relu = await page.evaluate(async (h) => (await fetch(h)).text(), await lien.getAttribute("href"));
  const lignes = lignesCsv(texte).filter((l) => l.length > 1);
  const siennes = (ls) => JSON.stringify([ls[0], ls.find((l) => l[1] === SLUG) ?? null]);
  verifie(siennes(lignesCsv(relu).filter((l) => l.length > 1)) === siennes(lignes),
    `relu à la même adresse, l'en-tête et la ligne de ${NOM} sont identiques (${lignes.length - 1} ligne(s) dans le fichier)`);
  return { nom: telechargement.suggestedFilename(), lignes };
}

await etape("sur 90 jours, sans les démonstrations : la boutique n'est pas dans le fichier", async () => {
  await page.goto(`${CONSOLE}/tableau`, { waitUntil: "networkidle" });
  await clic(page, page.getByRole("link", { name: "90 jours" }));
  await page.waitForURL(/jours=90/);
  await page.waitForLoadState("networkidle");
  const { nom, lignes } = await exporte();
  verifie(/^skanecom-tableau-90-jours-\d{4}-\d{2}-\d{2}\.csv$/.test(nom), `le fichier : ${nom}`);
  verifie(lignes[0][0] === "Boutique" && lignes[0].includes("Démonstration") && lignes[0].includes("Reçues"), `ses colonnes : ${lignes[0].slice(0, 8).join(" · ")}…`);
  verifie(lignes.slice(1).every((l) => l[lignes[0].indexOf("Démonstration")] === "non") && !lignes.some((l) => l[1] === SLUG),
    `${lignes.length - 1} boutiques clientes, aucune démonstration (ni ${NOM})`);
});

await etape("avec les démonstrations : sa ligne, les mêmes chiffres qu'à l'écran", async () => {
  await clic(page, page.getByRole("link", { name: "Avec les démonstrations" }));
  await page.waitForURL(/demos=1/);
  await page.waitForLoadState("networkidle");
  const ligneEcran = page.locator("tr", { has: page.locator(`a[href="/boutiques/${SLUG}"]`) });
  const cellules = (await ligneEcran.locator("td").allInnerTexts()).map((x) => x.trim());
  const recuesEcran = Number(cellules[2]);
  verifie(recuesEcran > 0, `à l'écran : ${NOM}, ${recuesEcran} commandes reçues en 90 jours`);
  await capture(page, "cb-tableau-demos");
  const { lignes } = await exporte();
  const tete = lignes[0];
  const la = lignes.find((l) => l[1] === SLUG);
  verifie(Boolean(la), `sa ligne est dans le fichier : ${la?.slice(0, 9).join(" · ")}`);
  const statut = "En préparation";
  verifie(la?.[tete.indexOf("Démonstration")] === "oui" && la?.[tete.indexOf("Statut")] === statut && la?.[0] === NOM,
    `marquée démonstration, « ${statut} », sous son nom`);
  verifie(Number(la?.[tete.indexOf("Reçues")]) === recuesEcran, `les commandes reçues du fichier (${la?.[tete.indexOf("Reçues")]}) sont celles de l'écran (${recuesEcran})`);
  verifie(Number(la?.[tete.indexOf("Reçues")]) <= nbSimulees + 1, `et pas plus que les ${nbSimulees + 1} passées`);
  const escale = lignes.find((l) => l[1] === ESCALE.slug);
  verifie(escale?.[tete.indexOf("Démonstration")] === "oui", "Escale Bagages y est aussi, démonstration");
  verifie(/^\d{2}\/\d{2}\/\d{4}$/.test(la?.[tete.indexOf("Du")] ?? "") && /^\d{2}\/\d{2}\/\d{4}$/.test(la?.[tete.indexOf("Au")] ?? ""),
    `la période, en dates françaises : du ${la?.[tete.indexOf("Du")]} au ${la?.[tete.indexOf("Au")]}`);
  const sans = await brut(CONSOLE, "GET", "/tableau/export?jours=90&demos=1");
  verifie(sans.status === 303 && sans.location === "/connexion", `sans session, l'export mène à la connexion (${sans.status} → ${sans.location})`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 11. « Connecter SkanFact », au téléphone ==");

const retours = [];
tel.on("request", (r) => { if (/\/skanfact\/retour\?/.test(r.url())) retours.push(r.url()); });
const pageSkanFact = `${GESTION}/gestion/${SLUG}/skanfact`;
const clesAtelier = async () => (await (await fetch(`${SF}/commercant/cles?entreprise=${ATELIER.id}`)).json()).cles ?? [];
/* « Connecter SkanFact » : la page entière part chez SkanFact (simulé), qui reçoit l'état et l'adresse de retour. */
async function connecter() {
  if (!new URL(tel.url()).pathname.endsWith("/skanfact")) await tel.goto(pageSkanFact, { waitUntil: "networkidle" });
  await touche(tel, tel.getByRole("button", { name: "Connecter SkanFact" }));
  await tel.waitForURL(/skanfact-dev\/connecter\?/, { timeout: 15_000 });
  await tel.waitForLoadState("networkidle");
  return new URL(tel.url()).searchParams;
}
const alerte = () => tel.locator("main p.message-erreur[role=alert]").first().innerText();

await etape("par le menu : la page SkanFact, le module allumé par SkanEcom", async () => {
  await tel.goto(`${GESTION}/gestion/${SLUG}`, { waitUntil: "networkidle" });
  await touche(tel, tel.locator(".app-haut summary").first());
  await touche(tel, tel.locator(".app-menu-feuille").getByRole("link", { name: /SkanFact/ }).first());
  await tel.waitForURL(/\/skanfact$/);
  await tel.waitForLoadState("networkidle");
  verifie(await tel.getByRole("button", { name: "Connecter SkanFact" }).isVisible(), "« Connecter SkanFact » est proposé au propriétaire");
  await capture(tel, "cb-tel-skanfact");
});

await etape("refusé chez SkanFact : la page le dit, rien n'a changé", async () => {
  const q = await connecter();
  verifie(q.get("partenaire") === "skanecom" && q.get("retour") === `${GESTION}/skanfact/retour` && (q.get("etat") ?? "").length >= 40,
    "SkanFact reçoit le partenaire, l'adresse de retour exacte et un état tiré au hasard");
  await capture(tel, "cb-tel-skanfact-autoriser");
  await touche(tel, tel.getByRole("button", { name: "Refuser" }));
  await tel.waitForURL((u) => u.pathname.endsWith("/skanfact") && u.searchParams.has("erreur"), { timeout: 15_000 });
  await tel.waitForLoadState("networkidle");
  verifie((await alerte()) === "Vous avez refusé la connexion dans SkanFact : rien n'a changé.", `« ${await alerte()} »`);
  verifie(retours.some((u) => u.includes("erreur=refusee")), "SkanFact est revenu par /skanfact/retour, avec « erreur=refusee »");
  verifie(await tel.getByRole("button", { name: "Connecter SkanFact" }).isVisible(), "la boutique n'est pas connectée : on peut recommencer");
  await capture(tel, "cb-tel-skanfact-refuse");
});

await etape("le même retour rejoué : la page de refus, « Revenir au backoffice »", async () => {
  const deja = retours.find((u) => u.includes("erreur=refusee"));
  await tel.goto(deja, { waitUntil: "networkidle" });
  verifie(new URL(tel.url()).pathname === "/skanfact/refus" && new URL(tel.url()).searchParams.get("raison") === "etat",
    `l'état a déjà servi : ${new URL(tel.url()).pathname}${new URL(tel.url()).search}`);
  verifie((await tel.locator("h1").innerText()).includes("Cette demande de connexion n'est pas valable"), `« ${await tel.locator("h1").innerText()} »`);
  verifie((await tel.locator("body").innerText()).includes("rien n'a changé"), "elle dit que rien n'a changé");
  await capture(tel, "cb-tel-skanfact-refus-etat");
  await touche(tel, tel.getByRole("link", { name: "Revenir au backoffice" }));
  await tel.waitForURL(new RegExp(`/gestion/${SLUG}`), { timeout: 15_000 });
  verifie(true, "« Revenir au backoffice » y ramène");
});

await etape("SkanFact rend une autre erreur, puis un code illisible : dit, rien n'a changé", async () => {
  let q = await connecter();
  await tel.goto(`${GESTION}/skanfact/retour?${new URLSearchParams({ erreur: "acces_refuse", etat: q.get("etat") ?? "" })}`, { waitUntil: "networkidle" });
  verifie((await alerte()) === "SkanFact n'a pas autorisé la connexion : rien n'a changé.", `une autre erreur : « ${await alerte()} »`);
  q = await connecter();
  await tel.goto(`${GESTION}/skanfact/retour?${new URLSearchParams({ code: "court", etat: q.get("etat") ?? "" })}`, { waitUntil: "networkidle" });
  verifie((await alerte()) === "SkanFact n'a pas rendu de code valable : recommencez.", `un code illisible : « ${await alerte()} »`);
  verifie(await tel.getByRole("button", { name: "Connecter SkanFact" }).isVisible(), "toujours pas connectée");
});

await etape("la session fermée pendant le passage chez SkanFact : « Votre session est fermée »", async () => {
  await connecter();
  // Un autre onglet du même téléphone : « Se déconnecter », depuis le menu.
  const autre = await ctxTel.newPage();
  await autre.goto(`${GESTION}/gestion/${SLUG}`, { waitUntil: "networkidle" });
  await touche(autre, autre.locator(".app-haut summary").first());
  await envoie(autre, () => touche(autre, autre.locator(".app-menu-feuille").getByRole("button", { name: "Se déconnecter" })));
  verifie(new URL(autre.url()).pathname === "/connexion", "l'autre onglet est déconnecté");
  await autre.close();
  await touche(tel, tel.getByRole("button", { name: "Autoriser" }));
  await tel.waitForURL(/\/skanfact\/refus/, { timeout: 15_000 });
  await tel.waitForLoadState("networkidle");
  verifie(new URL(tel.url()).searchParams.get("raison") === "session" && (await tel.locator("h1").innerText()).includes("Votre session est fermée"),
    `« ${await tel.locator("h1").innerText()} »`);
  verifie((await tel.locator("body").innerText()).includes("Reconnectez-vous au backoffice"), "elle dit quoi faire : se reconnecter, puis recommencer");
  await capture(tel, "cb-tel-skanfact-refus-session");
  await connexionProprio(tel);
  verifie(true, "reconnecté, avec le code du moment");
});

await etape("autorisé chez SkanFact : « Connecté à Atelier des Sources SARL »", async () => {
  const avant = (await clesAtelier()).length;
  await connecter();
  await touche(tel, tel.locator("label", { hasText: ATELIER.nom }));
  verifie(await tel.locator(`input[name=entreprise][value="${ATELIER.id}"]`).isChecked(), `son entreprise choisie : ${ATELIER.nom}`);
  await touche(tel, tel.getByRole("button", { name: "Autoriser" }));
  await tel.waitForURL((u) => u.pathname.endsWith("/skanfact") && u.searchParams.has("ok"), { timeout: 20_000 });
  await tel.waitForLoadState("networkidle");
  const ok = await tel.locator("main p.message-succes[role=status]").first().innerText();
  verifie(ok === `Connecté à ${ATELIER.nom}.`, `« ${ok} »`);
  verifie((await tel.locator("#t-sf-connexion").innerText()).includes(`Connecté à ${ATELIER.nom}`), "la carte de la connexion le dit");
  verifie(retours.some((u) => /[?&]code=/.test(u)), "SkanFact est revenu avec un code, échangé par le serveur");
  verifie((await clesAtelier()).length === avant + 1, `SkanFact a remis une clé à SkanEcom pour ${ATELIER.nom}`);
  await capture(tel, "cb-tel-skanfact-connecte");
});

await etape("des retours falsifiés sont refusés sans rien changer", async () => {
  const cookies = await cookiesDe(ctxTel, GESTION);
  const code = "c".repeat(30);
  const faux = await brut(GESTION, "GET", `/skanfact/retour?code=${code}&etat=etat-invente`, { cookies: `${cookies}; skanecom_skanfact_etat=etat-invente` });
  verifie(faux.status === 303 && faux.location === "/skanfact/refus?raison=etat", `un état que la base ne connaît pas, cookie compris : ${faux.status} → ${faux.location}`);
  const sansCookie = await brut(GESTION, "GET", `/skanfact/retour?code=${code}&etat=etat-invente`, { cookies });
  verifie(sansCookie.status === 303 && sansCookie.location === "/skanfact/refus?raison=etat", `un état sans le cookie de ce navigateur : ${sansCookie.location}`);
  const sansSession = await brut(GESTION, "GET", `/skanfact/retour?code=${code}&etat=etat-invente`, { cookies: "skanecom_skanfact_etat=etat-invente" });
  verifie(sansSession.status === 303 && sansSession.location === "/skanfact/refus?raison=session", `le bon cookie, sans session : ${sansSession.location}`);
  await tel.goto(pageSkanFact, { waitUntil: "networkidle" });
  verifie((await tel.locator("#t-sf-connexion").innerText()).includes(`Connecté à ${ATELIER.nom}`), "la boutique reste connectée à son entreprise");
});

await etape("la page de refus, raison par raison", async () => {
  await tel.goto(`${GESTION}/skanfact/refus?raison=role`, { waitUntil: "networkidle" });
  verifie((await tel.locator("h1").innerText()).includes("Votre rôle ne connecte pas la boutique")
    && (await tel.locator("body").innerText()).includes("Seuls le propriétaire et un administrateur"), "un rôle qui ne connecte pas : dit, avec qui le peut");
  await capture(tel, "cb-tel-skanfact-refus-role");
  await tel.goto(`${GESTION}/skanfact/refus?raison=autre-chose`, { waitUntil: "networkidle" });
  verifie((await tel.locator("h1").innerText()).includes("Cette demande de connexion n'est pas valable"), "une raison inconnue : le refus le plus prudent (l'état)");
  verifie((await tel.title()).includes("Connexion à SkanFact refusée"), `le titre de l'onglet : « ${await tel.title()} »`);
  const largeur = await tel.evaluate(() => document.documentElement.scrollWidth);
  verifie(largeur <= 390, `au téléphone, la page tient dans la largeur (${largeur} px)`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 12. Une cliente sans matricule, et un fichier dans un ticket ==");

// La démonstration devient une cliente : la suite parle de contrat, de facture, d'e-mails.
sql(`update plateforme.boutiques set demonstration = false where id = '${boutiqueId}'`);
const CIN = "09481678";

await etape("le propriétaire donne sa CIN dans son Abonnement : il n'en relit que la fin", async () => {
  await tel.goto(`${GESTION}/gestion/${SLUG}/abonnement`, { waitUntil: "networkidle" });
  const carte = tel.locator("section:has(#t-ab-identite)");
  await touche(tel, carte.getByText("Je n'ai pas de matricule fiscal"));
  await tel.locator("#ab-nom").fill("Hela Ben Salah");
  await tel.locator("#ab-numero").fill("0948");
  await envoie(tel, () => touche(tel, carte.getByRole("button", { name: "Enregistrer" })));
  verifie((await carte.innerText()).includes("Une CIN compte 8 chiffres.") && !tel.url().includes("0948"), "quatre chiffres : refusé, et le numéro n'est pas dans l'adresse");
  await tel.locator("#ab-numero").fill(CIN);
  await envoie(tel, () => touche(tel, carte.getByRole("button", { name: "Enregistrer" })));
  verifie((await carte.innerText()).includes("CIN se terminant par 678") && !(await tel.content()).includes(CIN), "« CIN se terminant par 678 », jamais le numéro entier");
  await capture(tel, "cb-tel-identite");
  const range = sql(`select numero_chiffre from plateforme.identites_facturation where boutique_id = '${boutiqueId}'`);
  verifie(range.length > 20 && !range.includes(CIN), "en base, elle est chiffrée");
});

await etape("la console la lit d'un geste, et le propriétaire le voit", async () => {
  await fiche();
  const carte = page.locator("section#client");
  verifie((await carte.innerText()).includes("Hela Ben Salah, se terminant par 678"), "la fiche dit qu'elle est là");
  await clic(page, carte.getByRole("button", { name: "Lire" }));
  verifie(await attend(async () => (await carte.innerText()).includes(CIN)), "lue : le numéro s'affiche");
  await tel.goto(`${GESTION}/gestion/${SLUG}/abonnement`, { waitUntil: "networkidle" });
  verifie((await tel.locator("section:has(#t-ab-identite)").innerText()).includes("SkanEcom l'a lue le"), "le propriétaire voit que SkanEcom l'a lue");
});

// SkanFact ne donne le PDF d'une facture qu'à SkanEcom : le commerçant le demande d'un geste, son ticket est déjà écrit.
await etape("sa facture en PDF : elle se demande depuis son Abonnement (alpha, mourad N066)", async () => {
  const jour = (n) => sql(`select ((now() at time zone 'Africa/Tunis')::date + ${n})::text`);
  sql(`insert into plateforme.facturation_liens (boutique_id, client, raison_sociale) values ('${boutiqueId}', gen_random_uuid(), 'Hela Ben Salah')`);
  sql(`insert into plateforme.facturation_situations (boutique_id, situation, factures) values ('${boutiqueId}',
    jsonb_build_object('client', jsonb_build_object('id', 'c', 'raisonSociale', 'Hela Ben Salah', 'identifiant', null, 'ecran', null), 'au', '${jour(0)}', 'retard', null, 'dernierReglement', null,
      'soldes', '[{"devise":"TND","reste":"59.310","echu":"0.000","facturesAPayer":1,"facturesEchues":0}]'::jsonb),
    '[{"id":"f1","numero":"FAC-ESSAI-7","objet":"Abonnement SkanEcom","datePiece":"${jour(-3)}","echeance":"${jour(12)}","devise":"TND","netAPayer":"59.310","reste":"59.310","ecran":null}]')`);
  await tel.goto(`${GESTION}/gestion/${SLUG}/abonnement`, { waitUntil: "networkidle" });
  verifie((await tel.locator("main").innerText()).includes("Le PDF d'une facture n'arrive pas encore tout seul"), "la page le dit : le PDF n'arrive pas tout seul");
  await capture(tel, "cb-tel-facture-pdf");
  await touche(tel, tel.getByRole("link", { name: "Demander cette facture en PDF" }));
  await tel.waitForURL(/\/assistance\/nouveau/);
  verifie((await tel.locator("#tk-sujet").inputValue()) === "Ma facture FAC-ESSAI-7 en PDF" && (await tel.locator("#tk-texte").inputValue()).includes("FAC-ESSAI-7 en PDF pour ma comptabilité")
    && (await tel.locator('input[name="categorie"][value="abonnement"]').isChecked()), "le ticket est déjà écrit, avec son numéro : il n'a qu'à l'envoyer");
  await capture(tel, "cb-tel-facture-pdf-ticket");
  sql(`delete from plateforme.facturation_situations where boutique_id = '${boutiqueId}'; delete from plateforme.facturation_liens where boutique_id = '${boutiqueId}'`);
});

let numeroTicket = "";
await etape("un ticket avec son tarif en CSV ; un programme renommé est refusé", async () => {
  await tel.goto(`${GESTION}/gestion/${SLUG}/assistance/nouveau`, { waitUntil: "networkidle" });
  await tel.locator("#tk-sujet").fill("Mon tarif de janvier");
  await tel.locator("#tk-texte").fill("Voici les nouveaux prix du grossiste, à importer avec moi.");
  await tel.locator("#tk-capture").setInputFiles({ name: "tarif.csv", mimeType: "text/csv", buffer: Buffer.from([0x4d, 0x5a, 0, 1, 2]) });
  await envoie(tel, () => touche(tel, tel.getByRole("button", { name: "Envoyer à SkanEcom" })));
  verifie((await tel.locator("main").innerText()).includes("On joint une image"), "un programme nommé « tarif.csv » : refusé, avec ce qu'on peut joindre");
  await tel.locator("#tk-capture").setInputFiles({ name: "Tarif janvier.csv", mimeType: "text/csv", buffer: Buffer.from("réf;prix d'achat\nV-1;42,500\n") });
  await envoie(tel, () => touche(tel, tel.getByRole("button", { name: "Envoyer à SkanEcom" })));
  numeroTicket = new URL(tel.url()).pathname.split("/").pop();
  verifie(/^\d+$/.test(numeroTicket) && (await tel.locator(".tk-document").innerText()).includes("Tarif janvier.csv"), `le ticket n° ${numeroTicket} porte « Tarif janvier.csv »`);
  await capture(tel, "cb-tel-ticket-fichier");
});

await etape("la console le télécharge ; sans session, rien", async () => {
  await page.goto(`${CONSOLE}/assistance/${numeroTicket}`, { waitUntil: "networkidle" });
  const [recu] = await Promise.all([page.waitForEvent("download"), clic(page, page.locator(".tk-document"))]);
  const contenu = readFileSync(await recu.path(), "utf8");
  verifie(recu.suggestedFilename().normalize("NFC") === "Tarif janvier.csv" && contenu.includes("V-1;42,500"), `le même fichier, sous son nom : « ${recu.suggestedFilename()} »`);
  await capture(page, "cb-ticket-fichier");
  const chemin = new URL(await page.locator(".tk-document").getAttribute("href"), CONSOLE);
  const sans = await brut(CONSOLE, "GET", chemin.pathname + chemin.search);
  verifie(sans.status === 303 && sans.location === "/connexion", `sans session : ${sans.status} → ${sans.location}`);
});

/* ------------------------------------------------------------------ */
console.log("\n== 13. Le départ ==");

const depart = () => page.goto(`${CONSOLE}/boutiques/${SLUG}/depart`, { waitUntil: "networkidle" });
const formulaireEffacer = () => page.locator("form[action$='/depart/effacer']");
/* L'empreinte de tout ce qui n'est pas à cette boutique, table par table (sauf le relevé des envois : l'adieu y paraît). */
const empreinteAilleurs = () => sql(`select md5(string_agg(x, '|' order by x)) from (
  select t.tableau || (xpath('/row/n/text()', query_to_xml(format('select count(*) || md5(coalesce(string_agg(md5(x::text), '''' order by md5(x::text)), '''')) as n from %s x where x.boutique_id <> %L',
    t.tableau, '${boutiqueId}'), false, true, '')))[1]::text as x from private.effacement_tables() t) y`);

await etape("une date de fermeture notée : le commerçant la lit en tête de son backoffice, la boutique vend toujours ; puis annulée", async () => {
  const le = sql("select ((now() at time zone 'Africa/Tunis')::date + 10)::text");
  const statut = () => sql(`select statut from plateforme.boutiques where id = '${boutiqueId}'`), avant = statut();
  await depart();
  await page.locator("#dp-le").fill(le);
  await page.locator("#dp-mot-date").fill("Comme convenu au téléphone.");
  verifie(await page.locator("#a-date input[name=annoncer]").isChecked(), "le dire à ses clients, les sept derniers jours : proposé pour une date neuve");
  await envoie(page, page.locator("#a-date").getByRole("button", { name: "Noter la date" }));
  verifie(/dans 10 jours/.test(espaces(await page.locator("section[aria-labelledby=t-prevue]").innerText())), "la console compte : dans 10 jours");
  verifie(statut() === avant, `d'ici là, rien ne change pour la boutique (« ${avant} »)`);
  await capture(page, "cb-depart-date");
  await tel.goto(`${GESTION}/gestion/${SLUG}`, { waitUntil: "networkidle" });
  const bandeau = espaces(await tel.locator(".ann-fermeture").innerText());
  verifie(bandeau.includes("Votre boutique ferme") && bandeau.includes("Comme convenu au téléphone.") && bandeau.includes("vos clients peuvent commander"), `« ${bandeau} »`);
  verifie(await tel.evaluate(() => document.documentElement.scrollWidth) <= 390, "au téléphone, la page tient dans la largeur");
  await capture(tel, "cb-tel-fermeture-prevue");
  await clic(page, page.getByRole("button", { name: "Annuler la fermeture" }));
  await envoie(page, page.getByRole("button", { name: "Oui, elle reste ouverte" }));
  verifie(await page.locator("section[aria-labelledby=t-prevue]").count() === 0, "annulée : plus aucune date");
  await tel.goto(`${GESTION}/gestion/${SLUG}/abonnement`, { waitUntil: "networkidle" });
  verifie(await tel.locator(".ann-fermeture").count() === 0 && await tel.getByRole("link", { name: "Arrêter mon abonnement" }).isVisible(), "chez le commerçant non plus ; s'il veut s'arrêter, il sait où le demander");
});

await etape("avant de fermer, la console dit ce qui est en cours", async () => {
  await fiche();
  await clic(page, carteVie().getByRole("link", { name: "Fermer la boutique…" }));
  await page.waitForURL(/\/depart$/);
  await page.waitForLoadState("networkidle");
  const corps = await page.locator("main").innerText();
  verifie(/En ce moment : .*command/.test(corps), "les commandes en cours sont comptées avant le geste");
  verifie(corps.includes("Rien ne s'efface tout seul"), "et l'écran dit ce qui va se passer");
  await capture(page, "cb-depart-fermer");
});

await etape("fermée, avec un mot : l'e-mail part, avec la date", async () => {
  await page.locator("#dp-message").fill("Merci pour ce bout de chemin.");
  await page.locator(".dp-formulaire input[name=confirme]").check();
  await envoie(page, page.locator(".dp-formulaire button[value=fermee]"));
  const ok = await messageOk();
  verifie(ok.includes(`Un e-mail est parti à ${PROPRIETAIRE.email}.`), `« ${ok} »`);
  const lettre = await (await fetch(`${RELAIS}/email-dev/rendu/dernier?email=${encodeURIComponent(PROPRIETAIRE.email)}`)).json();
  verifie(lettre.sujet.startsWith(`${NOM} est fermée`) && lettre.texte.includes("Merci pour ce bout de chemin."), `l'e-mail : « ${lettre.sujet} »`);
  verifie(await formulaireEffacer().count() === 0 && (await page.locator("section#effacer").innerText()).includes("7 jours pour se raviser"), "rien ne s'efface avant sept jours");
  await capture(page, "cb-depart-fermee");
});

await etape("le propriétaire lit la fermeture en tête de son backoffice, et emporte tout", async () => {
  await tel.goto(`${GESTION}/gestion/${SLUG}/reglages/donnees`, { waitUntil: "networkidle" });
  const bandeau = await tel.locator(".ann-suspension").innerText();
  verifie(bandeau.includes("Votre boutique est fermée") && bandeau.includes("Vos données seront effacées au plus tard le"), "le bandeau dit la fermeture et la date");
  await capture(tel, "cb-tel-fermee");
  verifie(await tel.evaluate(() => document.documentElement.scrollWidth) <= 390, "au téléphone, la page tient dans la largeur");
  const [recu] = await Promise.all([tel.waitForEvent("download"), touche(tel, tel.getByRole("link", { name: "Tout télécharger (ZIP)" }))]);
  const z = unzipSync(new Uint8Array(readFileSync(await recu.path())));
  verifie(Boolean(z["LISEZ-MOI.txt"] && z["tout/commandes.csv"]) && strFromU8(z["Commandes.csv"]).includes(numeroComptoir), `${Object.keys(z).length} fichiers dans l'archive, dont la vente ${numeroComptoir}`);
  verifie(!Object.values(z).some((f) => strFromU8(f).includes(CIN)), "la CIN n'est dans aucun fichier");
  const [photos] = await Promise.all([tel.waitForEvent("download"), touche(tel, tel.getByRole("link", { name: /Télécharger \(ZIP\)|Partie 1 sur/ }).filter({ hasNotText: "Tout" }).first())]);
  const zp = unzipSync(new Uint8Array(readFileSync(await photos.path())));
  verifie(Object.keys(zp).some((n) => n.startsWith("produits/")), `${Object.keys(zp).length} photos, rangées par produit`);
});

await etape("SkanEcom peut les prendre aussi, par un accès support que l'équipe voit", async () => {
  await depart();
  verifie((await page.locator("section#rendre").innerText()).includes("Son équipe les a téléchargées"), "l'écran sait que c'est rendu");
  const [recu] = await Promise.all([page.waitForEvent("download"), clic(page, page.getByRole("link", { name: "Tout télécharger (ZIP)" }))]);
  verifie(recu.suggestedFilename().startsWith(`${SLUG}-donnees-`), recu.suggestedFilename());
  await recu.path();
  verifie(await attend(async () => sql(`select count(*) from plateforme.acces_support where boutique_id = '${boutiqueId}' and motif like 'Télécharger vos données%' and ferme_le is not null`) === "1"), "l'accès s'est refermé avec le téléchargement");
});

await etape("sept jours passés : la date approche, l'accueil le rappelle", async () => {
  sql(`update plateforme.departs set fermee_le = now() - interval '86 days', effacer_avant = current_date + 4 where boutique_id = '${boutiqueId}'`);
  await page.goto(CONSOLE, { waitUntil: "networkidle" });
  // Une boutique, une ligne : ses commandes à finir d'abord, puisqu'elles pèsent de l'argent ; la date promise dessous.
  const ligne = page.locator(".pl-vigilance-liste > li", { hasText: NOM });
  const pli = ligne.locator(".pl-autres > summary");
  if (await pli.count()) await clic(page, pli);
  verifie((await ligne.count()) === 1 && /artie : ses données sont à effacer au plus tard le/.test(await ligne.innerText()), "« À surveiller » le dit, avec le jour, sur la seule ligne de cette boutique");
  await capture(page, "cb-depart-a-surveiller");
});

await etape("un nom approchant n'efface rien ; ni une demande forgée", async () => {
  await depart();
  await formulaireEffacer().locator("input[name=compris]").check();
  await page.locator("#dp-nom").fill(NOM.toLowerCase());
  await envoie(page, formulaireEffacer().locator("button[type=submit]"));
  verifie((await messageErreur()).includes("Le nom tapé n'est pas celui de la boutique"), "le nom en minuscules : refusé, l'écran dit pourquoi");
  // La page d'une boutique ne peut pas en effacer une autre : ni par son identifiant, ni par son adresse.
  const forge = await posteFiche(ctx, "depart/effacer", { boutique_id: escaleId, nom: ESCALE.nom, compris: "1", sans_export: "1" });
  verifie(parametre(forge.location, "erreur").includes("n'est pas celui de cette boutique"), "l'identifiant d'Escale Bagages glissé dans le formulaire : refusé");
  verifie(sql(`select count(*) from public.produits where boutique_id = '${escaleId}'`) !== "0" && sql(`select count(*) from public.commandes where boutique_id = '${boutiqueId}'`) !== "0", "aucune des deux n'a perdu une ligne");
});

await etape("le nom juste : cette boutique est effacée, et elle seule", async () => {
  const avant = empreinteAilleurs();
  await depart();
  await formulaireEffacer().locator("input[name=compris]").check();
  await page.locator("#dp-nom").fill(NOM);
  await capture(page, "cb-depart-effacer");
  await envoie(page, formulaireEffacer().locator("button[type=submit]"));
  verifie((await messageOk()).includes("Les données de cette boutique sont effacées"), `« ${await messageOk()} »`);
  await capture(page, "cb-depart-effacee");
  verifie(empreinteAilleurs() === avant, "les autres boutiques n'ont pas changé d'une ligne");
  verifie(sql(`select (select count(*) from public.commandes where boutique_id = '${boutiqueId}') + (select count(*) from public.clients where boutique_id = '${boutiqueId}')
                    + (select count(*) from public.produits where boutique_id = '${boutiqueId}') + (select count(*) from plateforme.identites_facturation where boutique_id = '${boutiqueId}')
                    + (select count(*) from plateforme.ticket_fichiers where boutique_id = '${boutiqueId}')`) === "0", "ni commande, ni client, ni produit, ni CIN, ni fichier de ticket");
  verifie(sql(`select count(*) from auth.users where id = '${proprietaire.id}'`) === "0", "le compte du propriétaire, qui n'avait que cette boutique, est parti");
  verifie(Number(sql(`select count(*) from plateforme.pieces_conservees where boutique_id = '${boutiqueId}'`)) > 0, "ses ventes livrées restent, sans leurs acheteurs");
  verifie(sql(`select count(*) from plateforme.journal_audit where boutique_id = '${boutiqueId}' and action = 'boutique.effacee' and acteur = '${admin.id}'`) === "1", "le journal dit qui l'a fait");
});

await etape("après : sa fiche mène au départ, personne n'y entre plus", async () => {
  await fiche();
  verifie(new URL(page.url()).pathname === `/boutiques/${SLUG}/depart` && await page.getByRole("button", { name: "Rouvrir la boutique" }).count() === 0, "plus de vue d'ensemble, plus rien à rouvrir");
  const p = await ctxTel.newPage();
  await p.goto(`${GESTION}/gestion/${SLUG}`, { waitUntil: "networkidle" });
  verifie(!new URL(p.url()).pathname.startsWith(`/gestion/${SLUG}`), `la session du propriétaire ne mène plus nulle part (${new URL(p.url()).pathname})`);
  const encore = await posteFiche(ctx, "depart/fichiers", { boutique_id: boutiqueId });
  verifie(encore.status === 303, "« Terminer l'effacement des fichiers » se rejoue sans dommage");
});

/* ------------------------------------------------------------------ */
console.log("\n== 14. Rangement ==");

await ctxTel.close();
await ctx.close();
await navigateur.close();

await etape("l'administrateur du parcours quitte l'équipe SkanEcom", async () => {
  const restants = sql(`select count(*) from plateforme.administrateurs where user_id = '${admin.id}'`);
  sql(`delete from plateforme.administrateurs where user_id = '${admin.id}'`);
  verifie(restants === "1" && sql(`select count(*) from plateforme.administrateurs where user_id = '${admin.id}'`) === "0",
    "l'administrateur du parcours n'est plus dans l'équipe SkanEcom");
});
note("NOTE  ", `boutique de ce passage : ${SLUG} (${NOM}), effacée ; ${nbSimulees} commandes simulées, vente ${numeroComptoir}`);
process.exit(t.bilan());
