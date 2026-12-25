import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   PARCOURS DES AJOUTS RÉCENTS — ce que l'alpha et la bêta ont fait naître, et
   qu'aucun autre parcours n'ouvrait (mesure de couverture du 24/12) :

   1. Le site de SkanEcom : les adresses tapées de tête, l'inconnue, l'icône.
   2. La vitrine : un e-mail laissé sur « Merci » par une cliente connectée par
      SMS ; une page qui casse au navigateur, lue ensuite dans la console.
   3. Un devis : l'article ajouté à un devis déjà envoyé ; la livraison dite
      tout de suite au tarif unique, du premier écran au client.
   4. Les prix pro posés d'un coup sur une liste, puis repris ; « Relever
      maintenant » chez Google.
   5. Une adresse de connexion changée par ses deux boîtes ; une demande
      annulée ; une boîte perdue, changée par la console.
   6. La console : un import annulé, un message de ticket effacé, les prix
      des formules montrés puis recachés.
   7. La facture simple, dans toutes les formules : ce qui manque, la faire,
      l'envoyer ; la cliente l'ouvre par son lien et depuis son compte ; un
      remboursement, son avoir, le registre et son tableur ; annulée, refaite.

     cd application && set -a; . ../.outils/api-locale.env; set +a
     node essais/parcours-complements-recents.mjs
     (base locale avec le jeu de démo, API locale, application lancée sur le
     port 4200 ; psql pour relire ce qui est enregistré. Tout ce que le
     parcours crée porte un nom horodaté : il se rejoue sans réinitialiser.
     Il remet en place ce qu'il change : les e-mails au client d'Escale
     Bagages et son identité, les prix pro, les prix du site, le relevé de Google, l'import ; l'employé d'essai est effacé. Restent,
     horodatés : une commande et ses factures, un devis refusé et son client, un ticket.)
   ========================================================================== */

const t = creeTesteur();
const { pause, note, verifie, capture, clic, tape, etape } = t;
const C = t.adresse("gestion.localhost");
const K = t.adresse("console.localhost");
const SITE = t.adresse("skanecom.localhost");
const VALISES = t.adresse("valises.localhost"); // la vitrine d'Escale Bagages
const RELAIS = process.env.RELAIS ?? "http://127.0.0.1:54321";
const MDP = "equipe-locale-skanecom";
const ADMIN = { email: "admin@skanecom.test", mdp: "console-locale-skanecom" };
const DAR = { slug: "dar-alia" };
const MAYMAR = { slug: "maymar", email: "gerant@maymar.test" };
const QUINCA = { slug: "quincaillerie-demo", email: "gerant@quincaillerie.test" };
const ESCALE = { slug: "escale-bagages", email: "gerant@escale.test" };

// Un nom par passage : le parcours se rejoue sur une base déjà utilisée.
const ID = Date.now().toString(36).slice(-6);
const horloge = String(Date.now() % 1_000_000).padStart(6, "0");
// Des numéros neufs à chaque passage (un même numéro n'a qu'un SMS par minute).
const TEL_CLIENTE = `24${horloge}`;
const TEL_SOCIETE = `74${horloge}`;
const EMAIL_CLIENTE = `ines-${ID}@exemple.tn`;
const EMPLOYE = { email: `sami-${ID}@dar-alia.test`, mdp: `essai-${ID}-Sami` };
const NOUVELLE = `sami.nouveau-${ID}@dar-alia.test`;
const TROISIEME = `sami.mobile-${ID}@dar-alia.test`;

/* ------------------------------------------------------------------ */
/* Les outils.                                                          */

const sql = (requete) => execFileSync("psql", ["-X", "-q", "-At", "-h", "127.0.0.1", "-p", process.env.BASE_LOCALE_PORT ?? "54322",
  "-U", "postgres", "-d", process.env.BASE_LOCALE_NOM ?? "skanecom", "-v", "ON_ERROR_STOP=1", "-c", requete],
{ encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env } }).trim();
const idDe = (slug) => sql(`select id from plateforme.boutiques where slug = '${slug}'`);
DAR.id = idDe(DAR.slug);
MAYMAR.id = idDe(MAYMAR.slug);
QUINCA.id = idDe(QUINCA.slug);
ESCALE.id = idDe(ESCALE.slug);
/* Un réglage posé en base ; rend de quoi le remettre comme il était. */
function regle(boutique, cle, valeur) {
  const avant = sql(`select valeur from public.reglages where boutique_id = '${boutique}' and cle = '${cle}'`);
  const pose = (v) => sql(v === "" ? `delete from public.reglages where boutique_id = '${boutique}' and cle = '${cle}'`
    : `insert into public.reglages (boutique_id, cle, valeur) values ('${boutique}', '${cle}', '${v}') on conflict (boutique_id, cle) do update set valeur = excluded.valeur`);
  pose(valeur);
  return () => pose(avant);
}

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

/* L'API d'administration de GoTrue (clé de .outils/api-locale.env). */
const AUTH = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`;
const AUTH_ENTETES = { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` };

/* Comme un téléphone neuf : pas encore de double authentification. */
async function sansDoubleAuthentification(email) {
  const { users } = await (await fetch(`${AUTH}/admin/users?per_page=1000`, { headers: AUTH_ENTETES })).json();
  const compte = users.find((u) => u.email === email);
  if (!compte) throw new Error(`${email} introuvable : lancer outils/api-locale.sh demarrer`);
  const facteurs = await (await fetch(`${AUTH}/admin/users/${compte.id}/factors`, { headers: AUTH_ENTETES })).json();
  for (const f of facteurs ?? []) await fetch(`${AUTH}/admin/users/${compte.id}/factors/${f.id}`, { method: "DELETE", headers: AUTH_ENTETES });
}

/* Un compte d'essai effacé (son appartenance à l'équipe part avec lui). */
async function effaceCompte(id) {
  const r = await fetch(`${AUTH}/admin/users/${id}`, { method: "DELETE", headers: AUTH_ENTETES });
  if (!r.ok) throw new Error(`le compte ${id} n'a pas pu être effacé (HTTP ${r.status})`);
}

/** Le mot de passe, puis la double authentification proposée : « Plus tard »
 *  (la boutique ne l'exige pas), ou, si elle l'exige, le code calculé. */
async function seConnecte(page, base, email, mdp, mobile = false) {
  await page.goto(base + "/connexion", { waitUntil: "networkidle" });
  const champ = async (loc, texte) => {
    if (mobile) await loc.tap(); else await clic(page, loc);
    await tape(page, texte);
  };
  await champ(page.locator("#email"), email);
  await champ(page.locator("#mot_de_passe"), mdp);
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !u.pathname.endsWith("/connexion"), { timeout: 20000 });
  if (!/double-authentification/.test(page.url())) return "sans";
  const plusTard = page.getByRole("button", { name: "Plus tard" });
  if (await plusTard.count()) {
    await t.envoie(page, plusTard);
    return "plus-tard";
  }
  const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
  await champ(page.locator("#code"), totp(secret));
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !/double-authentification/.test(u.pathname), { timeout: 20000 });
  return "code";
}

/* Une requête « à la main », hors du navigateur, avec les cookies de la
   session : son code, sa redirection, son type et son corps. */
async function brut(contexte, base, methode, chemin, { formulaire, origine } = {}) {
  const cookies = contexte ? (await contexte.cookies(base)).map((c) => `${c.name}=${c.value}`).join("; ") : "";
  const corps = formulaire ? new URLSearchParams(formulaire).toString() : undefined;
  return new Promise((ok, ko) => {
    const req = request({
      host: "127.0.0.1", port: Number(t.port), method: methode, path: chemin,
      headers: {
        host: new URL(base).host, origin: origine ?? base, ...(cookies ? { cookie: cookies } : {}),
        ...(corps ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(corps) } : {}),
      },
    }, (r) => {
      const morceaux = [];
      r.on("data", (m) => morceaux.push(m));
      r.on("end", () => ok({
        status: r.statusCode, location: decodeURIComponent((r.headers.location ?? "").replace(/\+/g, " ")),
        type: r.headers["content-type"] ?? "", corps: Buffer.concat(morceaux).toString("utf8"),
      }));
    });
    req.on("error", ko);
    req.end(corps);
  });
}

async function codeRecu(numero) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${RELAIS}/sms-dev/dernier?telephone=216${numero}`).catch(() => null);
    if (r?.ok) return (await r.json()).code;
    await pause(250);
  }
  throw new Error(`aucun SMS pour le ${numero}`);
}

const espaces = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const message = (page) => page.locator(".message-succes, [role=status].message").first().innerText().catch(() => "");
const erreur = (page) => page.locator(".message-erreur").first().innerText().catch(() => "");
/* Ce qu'une personne attend de voir à l'écran, dans un délai. */
const attend = async (fn, ms = 8000) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await fn().catch(() => false)) return true; await pause(150); } return false; };
/* Un doigt sur l'écran : l'élément amené à l'écran, puis touché. */
async function touche(page, loc) {
  await loc.scrollIntoViewIfNeeded();
  await pause(200);
  await loc.tap();
  await pause(150);
}
/* Rien ne dépasse de l'écran du téléphone. */
const tientDansLEcran = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const TELEPHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" };
const BUREAU = { viewport: { width: 1440, height: 900 }, locale: "fr-FR" };


/* Un envoi JSON « à la main », d'une autre origine que la page. */
const brutJson = (base, chemin, corps, origine) => new Promise((ok, ko) => {
  const texte = JSON.stringify(corps);
  const req = request({ host: "127.0.0.1", port: Number(t.port), method: "POST", path: chemin,
    headers: { host: new URL(base).host, origin: origine, "content-type": "application/json", "content-length": Buffer.byteLength(texte) } }, (r) => { r.resume(); r.on("end", () => ok(r.statusCode)); });
  req.on("error", ko);
  req.end(texte);
});

/** Le dernier e-mail reçu à cette adresse dont le sujet ou le texte contient ce mot (dix secondes au plus). */
async function courriel(adresse, mot) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${RELAIS}/email-dev/rendu/dernier?email=${encodeURIComponent(adresse)}`).catch(() => null);
    const e = r?.ok ? await r.json() : null;
    if (e && JSON.stringify(e).includes(mot)) return e;
    await pause(250);
  }
  return null;
}
const lienDe = (lettre, chemin) => new RegExp(`https?://\\S+${chemin}\\S*`).exec(lettre?.texte ?? "")?.[0] ?? "";

await sansDoubleAuthentification(ADMIN.email);
await sansDoubleAuthentification(QUINCA.email);
await sansDoubleAuthentification(MAYMAR.email);
await sansDoubleAuthentification(ESCALE.email);
const navigateur = await t.navigateur();
const tel = await navigateur.newContext(TELEPHONE);
const ctxConsole = await navigateur.newContext(BUREAU);
const konsole = await ctxConsole.newPage();
t.espion(konsole, "console");

/* ================================================================== */
console.log("\n== 1. Le site de SkanEcom ==");

await etape("« /tarifs », « /contact » : tapées de tête, elles mènent au bon endroit ; l'inconnue a ses sorties", async () => {
  const p = await tel.newPage();
  t.espion(p, "site", (url, texte) => /nimporte-quoi/.test(url) || /404/.test(texte));
  await p.goto(`${SITE}/tarifs`, { waitUntil: "networkidle" });
  verifie(new URL(p.url()).pathname === "/" && new URL(p.url()).hash === "#formules" && await p.locator("#formules").count() === 1, `« /tarifs » mène aux formules (${p.url().replace(SITE, "")})`);
  await p.goto(`${SITE}/contact`, { waitUntil: "networkidle" });
  verifie(new URL(p.url()).hash === "#demander" && await p.locator("#demander").count() === 1, `« /contact » mène au formulaire (${p.url().replace(SITE, "")})`);
  const r = await p.goto(`${SITE}/nimporte-quoi`, { waitUntil: "networkidle" });
  const texte = espaces(await p.locator("main").innerText());
  verifie(r.status() === 404 && (await p.title()).startsWith("Page introuvable") && await p.locator("main a[href='/']").count() > 0, `une adresse inconnue : 404, et une sortie vers l'accueil (« ${texte.slice(0, 90)} »)`);
  verifie(await tientDansLEcran(p), "elle tient dans un téléphone");
  await capture(p, "rc-site-introuvable");
  await p.close();
  const icone = await brut(null, SITE, "GET", "/favicon.ico");
  verifie(icone.status === 200 && icone.type.includes("svg") && icone.corps.includes("<svg"), `l'icône d'onglet du site (${icone.type})`);
});

/* ================================================================== */
console.log("\n== 2. La vitrine : « Merci », et une page qui casse ==");

let commande = "";
await etape("commandée avec le téléphone seul : « Merci » propose un e-mail, la confirmation y arrive", async () => {
  // Les e-mails au client sont éteints d'office (réglage) : allumés le temps de cette commande.
  const remets = regle(ESCALE.id, "commande.courriels_client", "true");
  const p = await tel.newPage();
  t.espion(p, "cliente", (url, texte) => /commande\/email/.test(url) || /422/.test(texte));
  await p.goto(`${VALISES}/produit/trousse-de-toilette-maubert-2-0`, { waitUntil: "networkidle" });
  await touche(p, p.locator(".achat .btn-ajout"));
  await p.locator(".confirmation-ajout").waitFor({ timeout: 5000 });
  await p.goto(`${VALISES}/commande`, { waitUntil: "networkidle" });
  await p.getByLabel("Téléphone").tap();
  await tape(p, TEL_CLIENTE);
  await touche(p, p.getByRole("button", { name: "Recevoir le code" }));
  await p.getByLabel("Code reçu par SMS").waitFor();
  await p.getByLabel("Code reçu par SMS").tap();
  await tape(p, await codeRecu(TEL_CLIENTE));
  await p.locator(".tunnel-identite").waitFor({ timeout: 8000 });
  await p.getByLabel("Nom et prénom").fill("Inès Trabelsi");
  await p.getByLabel(/^Adresse/).fill("14 rue de Marseille");
  await p.getByLabel("Ville ou délégation").fill("Tunis");
  await p.getByLabel("Gouvernorat", { exact: true }).selectOption({ label: "Tunis" });
  await p.locator(".tunnel-livraison").waitFor({ timeout: 8000 });
  await p.locator(".tunnel-conditions input[type=checkbox]").check();
  await touche(p, p.locator(".tunnel-bouton"));
  await p.waitForURL(/\/commande\/merci/, { timeout: 15000 });
  await p.waitForLoadState("networkidle");
  const garder = p.locator(".garder");
  commande = (await garder.locator(".garder-numero bdi").innerText()).trim();
  const f = garder.locator(".garder-email");
  verifie(/^[A-Z]+-\d{4}-\d{5}$/.test(commande) && await f.count() === 1, `la commande ${commande} : « Recevoir la confirmation par e-mail » est proposé`);
  await f.locator("input[type=email]").tap();
  await tape(p, "ines@");
  await touche(p, f.getByRole("button", { name: "L'envoyer" }));
  verifie((await f.getByRole("alert").innerText()).length > 5, `une adresse incomplète : dit sur place (« ${await f.getByRole("alert").innerText()} »)`);
  await f.locator("input[type=email]").fill(EMAIL_CLIENTE);
  await touche(p, f.getByRole("button", { name: "L'envoyer" }));
  verifie(await attend(async () => (await garder.innerText()).includes(`La confirmation part à ${EMAIL_CLIENTE}`)), "« La confirmation part à… » remplace le champ");
  await capture(p, "rc-merci-email");
  const lettre = await courriel(EMAIL_CLIENTE, commande);
  verifie(Boolean(lettre), `elle arrive : « ${lettre?.sujet ?? "rien"} »`);
  // Une seule fois : la page rechargée ne redemande plus rien, et l'adresse ne se remplace pas par la porte de derrière.
  await p.reload({ waitUntil: "networkidle" });
  verifie(await p.locator(".garder-email").count() === 0, "rechargée, la page ne redemande pas d'e-mail");
  const bis = await p.evaluate(async () => { const r = await fetch("/commande/email", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "autre@exemple.tn" }) }); return [r.status, (await r.json()).raison]; });
  verifie(bis[0] === 422 && bis[1] === "deja", `une autre adresse glissée après coup : refusée (${bis.join(", ")})`);
  await p.close();
  remets();
});

await etape("une adresse inconnue d'une boutique : son onglet le dit", async () => {
  const r = await brut(null, VALISES, "GET", "/produit/valise-disparue");
  verifie(r.status === 404 && r.corps.includes("<title>Page introuvable | Escale Bagages</title>"), `une fiche disparue : « ${/<title>([^<]*)/.exec(r.corps)?.[1]} » (HTTP ${r.status})`);
});

const CASSE = `Essai du parcours ${ID}`;
await etape("une page qui casse au navigateur : l'écran de panne, à ses couleurs, et ses deux sorties", async () => {
  const p = await tel.newPage();
  t.espion(p, "panne", (url, texte) => texte.includes(CASSE) || /Minified React|error boundary|error occurred in a React/i.test(texte));
  p.removeAllListeners("pageerror");
  await p.goto(`${VALISES}/produit/valise-rigide-turenne-2-0`, { waitUntil: "networkidle" });
  // Un navigateur où l'écriture des prix se met à lever (lib/prix.ts) : la fiche, en changeant de format, ne peut plus se dessiner.
  await p.evaluate((mot) => { String.prototype.padStart = () => { throw new Error(mot); }; }, CASSE);
  const signalee = p.waitForRequest((r) => new URL(r.url()).pathname === "/erreur" && r.method() === "POST", { timeout: 10000 }).then((r) => r.postData(), () => "");
  await touche(p, p.locator(".valeur", { hasText: "Soute XL" }));
  await p.locator(".panne-page").waitFor({ timeout: 8000 });
  verifie(await p.getByRole("button", { name: "Réessayer" }).count() === 1 && await p.locator(".panne-actions a[href='/']").count() === 1, `l'écran de panne : « ${espaces(await p.locator(".panne-titre").innerText())} », réessayer ou l'accueil`);
  verifie((await signalee).includes(CASSE), "la panne est signalée à SkanEcom, d'elle-même");
  await capture(p, "rc-vitrine-panne");
  await p.reload({ waitUntil: "networkidle" });
  verifie(await p.locator(".panne-page").count() === 0 && await p.locator(".achat").count() === 1, "rechargée, la fiche est revenue");
  await p.close();
  // Une page d'un autre site ne remplit pas la liste des pannes.
  await brutJson(VALISES, "/erreur", { message: `Forgé ${ID}`, chemin: "/" }, "https://ailleurs.example");
  verifie(sql(`select count(*) from plateforme.erreurs where message like '%Forgé ${ID}%'`) === "0", "une panne envoyée d'un autre site : ignorée");
});

await etape("l'administrateur entre dans la console et lit la panne, à la boutique", async () => {
  const mode = await seConnecte(konsole, K, ADMIN.email, ADMIN.mdp);
  await konsole.goto(`${K}/etat`, { waitUntil: "networkidle" });
  const texte = espaces(await konsole.locator("main").innerText());
  verifie(texte.includes(CASSE), `État technique : « ${CASSE} » y est (double authentification : ${mode})`);
  await capture(konsole, "rc-console-panne", true);
});

/* ================================================================== */
console.log("\n== 3. Un devis repris, et ses frais de livraison ==");

const Q = `${C}/gestion/${QUINCA.slug}`;
const ctxQ = await navigateur.newContext(BUREAU);
const quinca = await ctxQ.newPage();
t.espion(quinca, "quincaillerie");
let lienDevis = "", numeroDevis = "";
const TARIF = Number(sql(`select private.reglage('${QUINCA.id}', 'livraison.frais_fixes_millimes') #>> '{}'`));
const dt = (m) => `${Math.floor(m / 1000)},${String(m % 1000).padStart(3, "0")}`;
/** Un article au clavier : cherché, Entrée. */
const ajoute = async (sku) => {
  await clic(quinca, quinca.getByLabel("Chercher un article"));
  await tape(quinca, sku);
  await pause(500);
  await quinca.keyboard.press("Enter");
  await pause(200);
};

await etape("un devis envoyé, repris le lendemain : on y ajoute un article sans tout refaire", async () => {
  await seConnecte(quinca, C, QUINCA.email, MDP);
  // Le client, au fichier : une entreprise du parcours (ni compte, ni commande).
  sql(`insert into public.clients (boutique_id, nom, telephone, email) values ('${QUINCA.id}', 'Bâti Sud ${ID}', '+216${TEL_SOCIETE}', 'achats-${ID}@batisud.test')`);
  await quinca.goto(`${Q}/devis/nouveau`, { waitUntil: "networkidle" });
  await clic(quinca, quinca.getByLabel("Chercher un client"));
  await tape(quinca, `Bâti Sud ${ID}`);
  await pause(700);
  await quinca.keyboard.press("Enter");
  await ajoute("FC-4");
  verifie(await quinca.locator("input[name=frais_mode][value=boutique]").isChecked(), "le transport, d'office : les frais habituels de la boutique");
  // La Quincaillerie a le même tarif partout : le total le compte dès le premier article (constat du 24/12 : « selon la zone »).
  const chiffres = espaces(await quinca.locator(".dv-totaux").innerText());
  verifie(chiffres.includes(`Transport ${dt(TARIF)} TND`), `le total compte déjà la livraison (« ${chiffres.slice(0, 80)} »)`);
  await t.envoie(quinca, quinca.getByRole("button", { name: "Envoyer le devis" }));
  numeroDevis = espaces(await quinca.locator("h1").innerText()).match(/DEV-\d+/)?.[0] ?? "";
  verifie(Boolean(numeroDevis) && await quinca.locator(".dv-ligne").count() === 1, `le devis ${numeroDevis} est parti, un article`);
  // Le client rappelle : il lui faut aussi un casque.
  await clic(quinca, quinca.getByRole("button", { name: "Ajouter un article" }));
  await quinca.getByLabel("Chercher un article").waitFor({ timeout: 8000 });
  await ajoute("CAS-BLA");
  verifie(await quinca.locator(".dv-ligne").count() === 2, "le catalogue s'ouvre dans la fiche, le casque s'ajoute à la liste");
  await capture(quinca, "rc-devis-repris", true);
  await t.envoie(quinca, quinca.locator(".dv-barre button[type=submit]").last());
  lienDevis = await quinca.locator(".dv-lien").inputValue();
  verifie(await quinca.locator(".dv-ligne").count() === 2 && /\/devis\/[0-9a-f]{64}$/.test(lienDevis), `renvoyé avec ses deux articles (« ${await message(quinca)} »)`);
});

await etape("le client lit le vrai total, livraison comprise, avant même son gouvernorat ; puis il refuse", async () => {
  const articles = Number(sql(`select private.total_devis(d.boutique_id, d.id) from public.devis d where d.boutique_id = '${QUINCA.id}' and d.numero = '${numeroDevis}'`));
  const lettre = await courriel(`achats-${ID}@batisud.test`, numeroDevis);
  verifie(espaces(lettre?.texte).includes(dt(articles + TARIF)), `l'e-mail dit ${dt(articles + TARIF)} TND, livraison comprise`);
  const p = await tel.newPage();
  t.espion(p, "client-devis");
  await p.goto(lienDevis, { waitUntil: "networkidle" });
  const feuille = espaces(await p.locator("main").innerText());
  verifie(feuille.includes(`${dt(TARIF)} TND`) && feuille.includes(`${dt(articles + TARIF)} TND`) && !/hors transport|Selon le gouvernorat/i.test(feuille), `la feuille : livraison ${dt(TARIF)}, total ${dt(articles + TARIF)} TND`);
  await capture(p, "rc-devis-feuille", true);
  await touche(p, p.getByRole("button", { name: "Accepter ce devis" }));
  const total = () => p.locator(".dl-reponse").innerText().then(espaces);
  const attendu = `Livraison ${dt(TARIF)} TND`;
  verifie((await total()).includes(attendu) && (await total()).includes(dt(articles + TARIF)), "accepter : les mêmes montants, avant le gouvernorat");
  const chiffre = p.waitForResponse((r) => r.url().endsWith("/chiffrer"), { timeout: 8000 }).then((r) => r.json(), () => null);
  await p.getByLabel("Gouvernorat").selectOption({ label: "Sfax" });
  verifie((await chiffre)?.frais_livraison_millimes === TARIF && await attend(async () => (await total()).includes(attendu)), "Sfax choisi : la boutique confirme le même tarif");
  verifie(await tientDansLEcran(p), "l'écran tient dans un téléphone");
  await capture(p, "rc-devis-frais", true);
  await touche(p, p.getByRole("button", { name: "Revenir au devis" }));
  await touche(p, p.getByRole("button", { name: "Refuser", exact: true }));
  await p.getByLabel(/^Pourquoi/).fill("Le chantier est reporté.");
  await touche(p, p.getByRole("button", { name: "Refuser le devis" }));
  verifie(await attend(async () => (await p.locator("main").innerText()).includes("Vous avez refusé ce devis")), "refusé, avec sa raison");
  await p.close();
  await quinca.goto(`${Q}/devis/${numeroDevis}`, { waitUntil: "networkidle" });
  verifie(espaces(await quinca.locator("main").innerText()).includes("Le chantier est reporté."), "la boutique lit pourquoi");
});

/* ================================================================== */
console.log("\n== 4. Les prix pro d'un coup, et Google ==");

await etape("8 % sous le prix public pour tout un rayon : l'aperçu d'abord, puis posés, puis repris", async () => {
  const releve = () => sql(`select md5(coalesce(string_agg(variante_id::text || prix_millimes::text, ',' order by variante_id), '')) || '|' || count(*) from public.prix_pro where boutique_id = '${QUINCA.id}'`);
  const avant = releve();
  await quinca.goto(`${Q}/produits/saisie`, { waitUntil: "networkidle" });
  const bloc = quinca.locator("details.gr-pro");
  await clic(quinca, bloc.locator("summary"));
  await clic(quinca, bloc.getByLabel("Remise"));
  await tape(quinca, "8");
  await bloc.locator("[name=tous]").selectOption("1");
  await Promise.all([quinca.waitForURL(/remise=8/), clic(quinca, bloc.getByRole("button", { name: "Voir l'aperçu" }))]);
  await quinca.waitForLoadState("networkidle");
  const poser = quinca.getByRole("button", { name: /^Poser [\d\s]+prix pro$/ });
  const combien = Number((await poser.innerText()).replace(/\D/g, ""));
  verifie(combien > 0 && releve() === avant, `l'aperçu : ${combien} prix pro à poser, et rien n'a encore bougé`);
  await capture(quinca, "rc-prix-pro-apercu", true);
  await t.envoie(quinca, poser);
  verifie(espaces(await message(quinca)).includes(`${combien} prix pro posé`) && releve() !== avant, `« ${espaces(await message(quinca))} »`);
  const faux = sql(`select count(*) from public.prix_pro x join public.variantes v on v.id = x.variante_id where x.boutique_id = '${QUINCA.id}' and x.prix_millimes >= v.prix_millimes`);
  verifie(faux === "0", "aucun prix pro n'est au-dessus du prix public");
  await quinca.goto(`${Q}/produits/prix`, { waitUntil: "networkidle" });
  await clic(quinca, quinca.getByRole("button", { name: /^Annuler/ }).first());
  const oui = quinca.locator("[popover]:popover-open button[type=submit], dialog[open] button[type=submit]");
  if (await oui.count()) await t.envoie(quinca, oui.first());
  await quinca.waitForLoadState("networkidle");
  verifie(await attend(async () => releve() === avant), `annulés d'un geste : les prix pro sont ceux d'avant (« ${espaces(await message(quinca))} »)`);
});

await etape("« Relever maintenant » : la gérante de Maymar demande ses chiffres à Google", async () => {
  const etat = sql(`select coalesce((select row_to_json(e)::text from public.search_console_etats e where boutique_id = '${MAYMAR.id}'), '')`);
  await fetch(`${RELAIS}/google-dev/essai/proprietes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ siteUrl: "sc-domain:maymar.localhost", permissionLevel: "siteOwner" }) });
  if (etat) sql(`update public.search_console_etats set essai_le = null, pris_le = null where boutique_id = '${MAYMAR.id}'`);
  const ctx = await navigateur.newContext(TELEPHONE);
  const p = await ctx.newPage();
  t.espion(p, "gerante-maymar");
  await seConnecte(p, C, MAYMAR.email, MDP, true);
  await p.goto(`${C}/gestion/${MAYMAR.slug}/google`, { waitUntil: "networkidle" });
  const relever = () => p.getByRole("button", { name: /^(Relever maintenant|C'est fait : vérifier)$/ }).first();
  await t.envoie(p, () => touche(p, relever()));
  verifie(espaces(await message(p)).includes("Relevé fait") && await p.locator("#gg-jours").count() === 1, `« ${espaces(await message(p))} », et les chiffres sont là`);
  verifie(await tientDansLEcran(p), "l'écran tient dans un téléphone");
  await capture(p, "rc-google-releve", true);
  await t.envoie(p, () => touche(p, relever()));
  verifie(/dans \d+ min/.test(espaces(await erreur(p))), `aussitôt redemandé : « ${espaces(await erreur(p))} »`);
  // Le modèle du catalogue, depuis « Importer un fichier ».
  await p.goto(`${C}/gestion/${MAYMAR.slug}/produits/importer`, { waitUntil: "networkidle" });
  const [dl] = await Promise.all([p.waitForEvent("download"), touche(p, p.locator("a[href$='/modele.csv']").first())]);
  const csv = readFileSync(await dl.path(), "utf8");
  verifie(csv.startsWith("\uFEFF") && csv.split("\r\n").length > 2, `le modèle du catalogue se télécharge (${dl.suggestedFilename()})`);
  await ctx.close();
});

/* ================================================================== */
console.log("\n== 5. Changer d'adresse de connexion ==");

const creerEmploye = async () => {
  const r = await fetch(`${AUTH}/admin/users`, { method: "POST", headers: { ...AUTH_ENTETES, "content-type": "application/json" }, body: JSON.stringify({ email: EMPLOYE.email, password: EMPLOYE.mdp, email_confirm: true }) });
  if (!r.ok) throw new Error(`l'employé d'essai n'a pas pu être créé (HTTP ${r.status})`);
  EMPLOYE.id = (await r.json()).id;
  sql(`insert into plateforme.membres (boutique_id, user_id, role) values ('${DAR.id}', '${EMPLOYE.id}', 'confirmateur')`);
};
const adresseEnBase = () => sql(`select email from auth.users where id = '${EMPLOYE.id}'`);
const COMPTE = `${C}/gestion/${DAR.slug}/compte`;
const ctxEmploye = await navigateur.newContext(TELEPHONE);
const employe = await ctxEmploye.newPage();
t.espion(employe, "employe");

await etape("un mauvais mot de passe : refusé, l'adresse tapée reste ; puis deux e-mails partent", async () => {
  await creerEmploye();
  await seConnecte(employe, C, EMPLOYE.email, EMPLOYE.mdp, true);
  await employe.goto(COMPTE, { waitUntil: "networkidle" });
  const carte = employe.locator("section#adresse");
  await touche(employe, carte.locator("summary"));
  await carte.locator("#cp-nouvelle").tap();
  await tape(employe, NOUVELLE);
  await carte.locator("#cp-adresse-actuel").fill("pas-le-bon-mot");
  await t.envoie(employe, () => touche(employe, carte.getByRole("button", { name: "Envoyer les deux e-mails" })));
  verifie((await carte.innerText()).includes("Le mot de passe n'est pas le bon.") && await carte.locator("#cp-nouvelle").inputValue() === NOUVELLE, "un mauvais mot de passe : dit, et la nouvelle adresse n'est pas à retaper");
  await carte.locator("#cp-adresse-actuel").fill(EMPLOYE.mdp);
  await t.envoie(employe, () => touche(employe, carte.getByRole("button", { name: "Envoyer les deux e-mails" })));
  const texte = espaces(await carte.innerText());
  verifie(texte.includes("Deux e-mails viennent de partir") && (texte.match(/En attente/g) ?? []).length === 2, "deux e-mails partis : les deux boîtes sont « En attente »");
  verifie(await tientDansLEcran(employe), "la carte tient dans un téléphone");
  await capture(employe, "rc-adresse-attente");
});

await etape("il s'est trompé : la demande annulée, son lien ne vaut plus rien", async () => {
  const lien = lienDe(await courriel(NOUVELLE, "changer-adresse"), "changer-adresse");
  const carte = employe.locator("section#adresse");
  await t.envoie(employe, () => touche(employe, carte.getByRole("button", { name: "Annuler la demande" })));
  verifie((await carte.innerText()).includes("Demande annulée"), "« Demande annulée »");
  const p = await tel.newPage();
  t.espion(p, "boite");
  await p.goto(lien, { waitUntil: "networkidle" });
  verifie((await p.locator("h1").innerText()).includes("Ce lien ne marche plus") && await p.getByRole("button", { name: "Confirmer" }).count() === 0, "le lien de l'e-mail : « Ce lien ne marche plus »");
  await p.goto(`${C}/changer-adresse?jeton=nimporte`, { waitUntil: "networkidle" });
  verifie((await p.locator("main, body").first().innerText()).includes("Il est incomplet"), "un lien coupé par la messagerie : « Il est incomplet »");
  await p.close();
  verifie(adresseEnBase() === EMPLOYE.email, "son adresse n'a pas changé");
});

await etape("refaite, confirmée dans les deux boîtes : il se connecte avec la nouvelle, plus avec l'ancienne", async () => {
  const carte = employe.locator("section#adresse");
  await touche(employe, carte.locator("summary"));
  await carte.locator("#cp-nouvelle").fill(NOUVELLE);
  await carte.locator("#cp-adresse-actuel").fill(EMPLOYE.mdp);
  const deja = lienDe(await courriel(NOUVELLE, "changer-adresse"), "changer-adresse");
  await t.envoie(employe, () => touche(employe, carte.getByRole("button", { name: "Envoyer les deux e-mails" })));
  verifie(espaces(await carte.innerText()).includes("Deux e-mails viennent de partir"), "la demande repart");
  let neuf = "";
  await attend(async () => { neuf = lienDe(await courriel(NOUVELLE, "changer-adresse"), "changer-adresse"); return neuf && neuf !== deja; });
  const ancien = lienDe(await courriel(EMPLOYE.email, NOUVELLE), "changer-adresse");
  verifie(Boolean(ancien) && Boolean(neuf) && ancien !== neuf, "un lien dans chaque boîte, pas le même");
  const p = await tel.newPage();
  t.espion(p, "boites");
  await p.goto(ancien, { waitUntil: "networkidle" });
  verifie((await p.locator("h1").innerText()).includes("Changer d'adresse ?") && adresseEnBase() === EMPLOYE.email, "ouvrir le lien ne confirme rien");
  verifie(await tientDansLEcran(p), "la page tient dans un téléphone");
  await capture(p, "rc-adresse-confirmer");
  await t.envoie(p, () => touche(p, p.getByRole("button", { name: "Confirmer" })));
  verifie((await p.locator("h1").innerText()).includes("Encore une confirmation") && adresseEnBase() === EMPLOYE.email, "la première boîte confirme : « Encore une confirmation », rien n'a changé");
  await employe.goto(COMPTE, { waitUntil: "networkidle" });
  verifie(/Confirmé.*En attente/.test(espaces(await employe.locator("section#adresse").innerText())), "« Mon compte » dit laquelle a confirmé");
  await p.goto(neuf, { waitUntil: "networkidle" });
  await t.envoie(p, () => touche(p, p.getByRole("button", { name: "Confirmer" })));
  verifie((await p.locator("h1").innerText()).includes("C'est fait") && adresseEnBase() === NOUVELLE, "la seconde : « C'est fait », l'adresse a changé");
  await capture(p, "rc-adresse-faite");
  verifie(Boolean(await courriel(EMPLOYE.email, NOUVELLE)), "l'ancienne boîte reçoit un dernier mot");
  await p.close();
  const c = await navigateur.newContext(TELEPHONE);
  const q = await c.newPage();
  t.espion(q, "retour", (url, texte) => /erreur=/.test(url) || /400/.test(texte));
  await q.goto(`${C}/connexion`, { waitUntil: "networkidle" });
  await q.locator("#email").fill(EMPLOYE.email);
  await q.locator("#mot_de_passe").fill(EMPLOYE.mdp);
  await q.keyboard.press("Enter");
  await q.waitForURL(/erreur=/, { timeout: 15000 });
  verifie(new URL(q.url()).pathname === "/connexion", "l'ancienne adresse n'ouvre plus rien");
  await seConnecte(q, C, NOUVELLE, EMPLOYE.mdp, true);
  verifie(!/connexion/.test(new URL(q.url()).pathname), `la nouvelle ouvre son backoffice, avec le même mot de passe (${new URL(q.url()).pathname})`);
  await c.close();
});

await etape("il a perdu sa boîte : la console le rappelle, coche, envoie ; seule la nouvelle confirme", async () => {
  await konsole.goto(`${K}/boutiques/${DAR.slug}/equipe`, { waitUntil: "networkidle" });
  const ligne = konsole.locator("li, tr", { hasText: NOUVELLE }).last();
  await clic(konsole, ligne.getByRole("button", { name: "Boîte e-mail perdue" }));
  const boite = konsole.locator(`#adresse-${EMPLOYE.id}`);
  await boite.waitFor();
  await boite.locator("input[name=nouvelle]").fill(TROISIEME);
  await capture(konsole, "rc-console-boite-perdue");
  const force = await brut(ctxConsole, K, "POST", `/boutiques/${DAR.slug}/equipe/adresse`, { formulaire: { user_id: EMPLOYE.id, nouvelle: TROISIEME } });
  verifie(force.status === 303 && /erreur=/.test(force.location), `sans l'avoir rappelé : refusé (« ${force.location.split("erreur=")[1]?.slice(0, 80)} »)`);
  await boite.locator("input[name=rappelee]").check();
  await t.envoie(konsole, boite.getByRole("button", { name: "Envoyer le lien" }));
  verifie((await message(konsole)).includes(`Un lien vient de partir à ${TROISIEME}`) && adresseEnBase() === NOUVELLE, "le lien part, et rien ne change encore");
  verifie(Boolean(await courriel(NOUVELLE, TROISIEME)), "l'ancienne boîte est prévenue, au cas où elle ne serait pas perdue");
  const p = await tel.newPage();
  t.espion(p, "troisieme-boite");
  await p.goto(lienDe(await courriel(TROISIEME, "changer-adresse"), "changer-adresse"), { waitUntil: "networkidle" });
  await t.envoie(p, () => touche(p, p.getByRole("button", { name: "Confirmer" })));
  verifie((await p.locator("h1").innerText()).includes("C'est fait") && adresseEnBase() === TROISIEME, "la nouvelle boîte confirme seule : c'est fait");
  await p.close();
});
await ctxEmploye.close();

/* ================================================================== */
console.log("\n== 6. La console : import annulé, message effacé, prix du site ==");

await etape("un catalogue importé pour Dar Alia par erreur, puis annulé : elle retrouve le sien", async () => {
  const articles = () => sql(`select count(*) from public.produits where boutique_id = '${DAR.id}'`);
  const avant = articles();
  await konsole.goto(`${K}/boutiques/${DAR.slug}/import`, { waitUntil: "networkidle" });
  const csv = "\uFEFF" + ["Référence;Article;Rayon;Prix;Quantité", `RC-${ID}-1;Plateau en olivier ${ID};Essai ${ID};49,000;4`, `RC-${ID}-2;Bougeoir ${ID};Essai ${ID};25,000;6`].join("\r\n");
  await konsole.locator("#fichier").setInputFiles({ name: "mauvaise-boutique.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await clic(konsole, konsole.getByRole("button", { name: "Continuer" }));
  await konsole.waitForURL(/\/import\/[0-9a-f-]{36}/);
  await konsole.waitForLoadState("networkidle");
  await t.envoie(konsole, konsole.getByRole("button", { name: "Vérifier les lignes" }));
  await t.envoie(konsole, konsole.getByRole("button", { name: /Importer les 2\s*lignes/ }));
  verifie(Number(articles()) === Number(avant) + 2, "deux articles importés, dans la mauvaise boutique");
  await clic(konsole, konsole.getByRole("link", { name: "Annuler cet import" }));
  await konsole.waitForSelector("#t-annulation");
  verifie(/2 articles créés/.test(espaces(await konsole.locator(".imp-annulation").innerText())), "l'écran dit d'abord ce qui repart");
  await capture(konsole, "rc-console-import-annuler", true);
  await t.envoie(konsole, konsole.getByRole("button", { name: "Oui, annuler l'import" }));
  verifie(/Import annulé/.test(espaces(await konsole.locator("main").innerText())) && articles() === avant, `annulé : Dar Alia a de nouveau ses ${avant} articles`);
});

await etape("un mot de passe collé dans un ticket : la console l'efface, texte et fichier", async () => {
  const sujet = `Accès du grossiste ${ID}`;
  await quinca.goto(`${Q}/assistance/nouveau`, { waitUntil: "networkidle" });
  await quinca.locator("#tk-sujet").fill(sujet);
  await quinca.locator("#tk-texte").fill(`Le mot de passe du grossiste est olivier-${ID}, faites l'import vous-même.`);
  await quinca.locator("#tk-capture").setInputFiles({ name: "acces.csv", mimeType: "text/csv", buffer: Buffer.from(`site;mot de passe\ngrossiste;olivier-${ID}\n`) });
  await t.envoie(quinca, quinca.getByRole("button", { name: "Envoyer à SkanEcom" }));
  const numero = new URL(quinca.url()).pathname.split("/").pop();
  const [dl] = await Promise.all([quinca.waitForEvent("download"), clic(quinca, quinca.locator(".tk-document"))]);
  verifie(readFileSync(await dl.path(), "utf8").includes(`olivier-${ID}`), `la gérante relit le fichier qu'elle a joint (${dl.suggestedFilename()})`);
  const fichier = new URL(await quinca.locator(".tk-document").getAttribute("href"), C);
  await konsole.goto(`${K}/assistance/${numero}`, { waitUntil: "networkidle" });
  const msg = konsole.locator(".tk-msg", { hasText: `olivier-${ID}` });
  await clic(konsole, msg.getByRole("button", { name: "Effacer" }));
  const boite = konsole.locator(".confirmation:popover-open");
  verifie((await boite.innerText()).includes("disparaissent pour tout le monde"), "la boîte dit ce qui disparaît");
  await capture(konsole, "rc-ticket-effacer");
  await t.envoie(konsole, boite.getByRole("button", { name: "Effacer" }));
  verifie((await message(konsole)).includes("Message effacé") && !(await konsole.content()).includes(`olivier-${ID}`), "effacé : la console ne le lit plus");
  await quinca.goto(`${Q}/assistance/${numero}`, { waitUntil: "networkidle" });
  verifie(!(await quinca.content()).includes(`olivier-${ID}`) && /effacé/i.test(await quinca.locator("main").innerText()), "la boutique non plus : « message effacé »");
  const apres = await brut(ctxQ, C, "GET", fichier.pathname + fichier.search);
  verifie(apres.status >= 400 && !apres.corps.includes(`olivier-${ID}`), `le fichier, par son ancienne adresse : HTTP ${apres.status}`);
});

await etape("les prix des formules montrés sur le site, puis recachés", async () => {
  await konsole.goto(`${K}/formules`, { waitUntil: "networkidle" });
  const carte = () => konsole.locator("form[action='/formules/site']");
  const montres = (await carte().innerText()).includes("montrés");
  const prixAuSite = async () => { const p = await tel.newPage(); await p.goto(`${SITE}/`, { waitUntil: "networkidle" }); const x = espaces(await p.locator("#formules").innerText()); await p.close(); return x; };
  const change = async (oui) => { await t.envoie(konsole, carte().getByRole("button", { name: oui ? "Les montrer sur le site" : "Les cacher" })); return message(konsole); };
  // (le jeu de démonstration n'a fixé aucun prix : la première formule en reçoit un, le temps de l'essai)
  const [code, prix] = sql("select code || '|' || coalesce(prix_mensuel_millimes::text, '') from plateforme.formules order by position limit 1").split("|");
  sql(`update plateforme.formules set prix_mensuel_millimes = 59000 where code = '${code}'`);
  if (montres) await change(false);
  verifie((await prixAuSite()).includes("Prix donné au premier appel") && !/\d TND/.test(await prixAuSite()), "cachés : « Prix donné au premier appel », aucun chiffre");
  const dit = await change(true);
  verifie(dit.includes("paraissent sur le site"), `« ${dit} »`);
  const avec = await prixAuSite();
  verifie(/\b59\b/.test(avec), `montrés : le site dit le prix fixé (« ${avec.match(/.{0,30}\b59\b.{0,30}/)?.[0] ?? "aucun"} »)`);
  sql(`update plateforme.formules set prix_mensuel_millimes = ${prix || "null"} where code = '${code}'`);
  if (!montres) await change(false);
  verifie((await carte().innerText()).includes(montres ? "montrés" : "cachés"), `le réglage est revenu : ${montres ? "montrés" : "cachés"}`);
});

/* ================================================================== */
console.log("\n== 7. La facture simple, dans toutes les formules ==");

// L'identité de la boutique, écrite par la gérante pendant l'essai, puis remise comme elle était.
const CLES_FACTURE = ["legal.raison_sociale", "legal.adresse", "legal.matricule_fiscal", "facture.timbre_millimes", "facture.mention"];
const identiteAvant = CLES_FACTURE.map((cle) => [cle, sql(`select valeur from public.reglages where boutique_id = '${ESCALE.id}' and cle = '${cle}'`)]);
sql(`delete from public.reglages where boutique_id = '${ESCALE.id}' and cle in ('${CLES_FACTURE.join("','")}')`);
const ctxEscale = await navigateur.newContext(BUREAU);
const escale = await ctxEscale.newPage();
t.espion(escale, "escale");
const E = `${C}/gestion/${ESCALE.slug}`;
const carte = () => escale.locator("#facture");
const boite = () => escale.locator("form.confirmation:popover-open");
const texteDe = async (loc) => espaces(await loc.innerText());
const versFiche = () => escale.goto(`${E}/commandes/${commande}`, { waitUntil: "networkidle" });
const total = Number(sql(`select total_millimes from public.commandes where boutique_id = '${ESCALE.id}' and numero = '${commande}'`));
let facture = "";
let lienClient = "";

await etape("avant : pas confirmée, puis l'identité manque ; la carte dit quoi, et y mène", async () => {
  verifie(sql(`select private.skanfact_actif('${ESCALE.id}')`) === "f", "Escale n'a pas SkanFact : la facture simple est pour elle");
  await seConnecte(escale, C, ESCALE.email, MDP);
  await versFiche();
  verifie((await texteDe(carte())).includes("une fois la commande confirmée") && await carte().getByRole("button", { name: "Faire la facture" }).count() === 0, "commande reçue : elle se fera une fois confirmée");
  await t.envoie(escale, escale.getByRole("button", { name: /Confirmée/ }));
  verifie((await texteDe(carte())).includes("Il manque votre raison sociale, votre adresse et votre matricule fiscal"), `« ${(await texteDe(carte())).slice(0, 150)}… »`);
  await capture(escale, "rc-facture-manque", true);
  await clic(escale, carte().getByRole("link", { name: "Les écrire" }));
  await escale.waitForURL(/\/reglages\/legal/);
  await escale.waitForLoadState("networkidle");
  await escale.locator("#raison_sociale").fill("Escale Bagages SUARL");
  await escale.locator("#adresse_legale").fill("8 rue d'Espagne, 1000 Tunis");
  await escale.locator("#matricule").fill("0000000A/A/M/000");
  await t.envoie(escale, escale.locator("form:has(#raison_sociale) button.btn-primaire"));
  await escale.locator("#timbre").fill("1");
  await escale.locator("#mention-facture").fill(`Merci de votre visite (${ID}).`);
  await t.envoie(escale, escale.locator("form:has(#timbre) button.btn-primaire"));
  verifie(sql(`select string_agg(valeur #>> '{}', ' | ' order by cle) from public.reglages where boutique_id = '${ESCALE.id}' and cle like 'facture.%'`) === `Merci de votre visite (${ID}). | 1000`, "l'identité, le timbre d'un dinar et la phrase du bas sont enregistrés");
});

await etape("« Faire la facture » : un numéro, le timbre à la charge de la boutique, une feuille à imprimer", async () => {
  await versFiche();
  await clic(escale, carte().getByRole("button", { name: "Faire la facture" }));
  verifie(/ne se modifie plus/.test(await texteDe(boite())) && (await texteDe(boite())).includes("timbre (1,000 TND) s'écrit en bas, à votre charge") && await boite().locator("#fa-nom").inputValue() === "Inès Trabelsi", "la boîte prévient : définitive, le timbre à la charge de la boutique, et le nom à relire");
  await capture(escale, "rc-facture-confirmer");
  await t.envoie(escale, boite().getByRole("button", { name: "Faire la facture" }));
  facture = new URL(escale.url()).pathname.split("/").pop();
  const feuille = await texteDe(escale.locator(".fd"));
  verifie(/^FA-\d{4}-\d{4,}$/.test(facture) && feuille.includes(facture) && feuille.includes("Escale Bagages SUARL") && feuille.includes("Matricule fiscal : 0000000A/A/M/000"), `${facture} : son numéro et l'identité de la boutique`);
  verifie(feuille.includes("Inès Trabelsi") && feuille.includes("14 rue de Marseille") && feuille.includes("Livraison"), "la cliente, son adresse, les articles et la livraison");
  verifie(feuille.includes(`Net à payer ${dt(total)} TND`) && !/TVA/.test(feuille), `sans TVA réglée, aucun taux inventé ; ${dt(total)} TND à payer, le timbre compris`);
  verifie(/Arrêtée la présente facture à la somme de : .+ dinars/.test(feuille) && feuille.includes(`Merci de votre visite (${ID})`), "la somme en toutes lettres, et la phrase du bas");
  await capture(escale, "rc-facture-feuille", true);
  await escale.emulateMedia({ media: "print" });
  verifie(!await escale.locator(".ff-envoi").isVisible() && !await escale.locator(".ann-pile").first().isVisible().catch(() => false) && await escale.locator(".ff-cachet").isVisible(), "sur le papier : la feuille seule, avec la place du cachet");
  await escale.emulateMedia({ media: null });
});

await etape("envoyée par e-mail : la cliente l'ouvre au téléphone, sans compte", async () => {
  verifie(await escale.locator("#ff-email").inputValue() === EMAIL_CLIENTE, "son adresse e-mail est déjà là");
  await t.envoie(escale, escale.locator(".ff-envoi").getByRole("button", { name: "Envoyer" }));
  verifie((await texteDe(escale.locator(".ff-envoi"))).includes(`Envoyée à ${EMAIL_CLIENTE}`), "envoyée : la page le retient");
  const whatsapp = decodeURIComponent(await escale.getByRole("link", { name: "Sur WhatsApp" }).getAttribute("href"));
  const lettre = await courriel(EMAIL_CLIENTE, facture);
  lienClient = lienDe(lettre, "/facture/");
  verifie(Boolean(lienClient) && whatsapp.includes(lienClient), `« ${lettre?.sujet ?? "rien"} » : le même lien que par WhatsApp`);
  const ctx = await navigateur.newContext(TELEPHONE);
  const p = await ctx.newPage();
  t.espion(p, "facture-client", (url, texte) => /404/.test(texte));
  const reponse = await p.goto(lienClient, { waitUntil: "networkidle" });
  verifie(reponse.status() === 200 && (await texteDe(p.locator(".fd"))).includes(facture) && /noindex/.test(reponse.headers()["x-robots-tag"] ?? "") && /no-store/.test(reponse.headers()["cache-control"] ?? ""), "la même feuille, jamais référencée ni gardée");
  verifie(await tientDansLEcran(p), "elle tient dans un téléphone");
  await capture(p, "rc-facture-lien", true);
  const faux = await p.goto(lienClient.replace(/.$/, (c) => (c === "0" ? "1" : "0")), { waitUntil: "networkidle" });
  verifie(faux.status() === 404, `un lien faux d'une lettre : HTTP ${faux.status()}`);
  await ctx.close();
});

await etape("dans son compte, elle s'ouvre ; au suivi sans compte, son numéro seulement", async () => {
  const p = await tel.newPage();
  t.espion(p, "cliente-compte");
  await p.goto(`${VALISES}/compte#commandes`, { waitUntil: "networkidle" });
  const lien = p.locator(`a[href^="/facture/"]`).first();
  verifie(await attend(async () => await lien.count() > 0) && lienClient.endsWith(await lien.getAttribute("href")), "« Mes commandes » : « Ouvrir la facture »");
  await capture(p, "rc-facture-compte", true);
  await p.close();
  const ctx = await navigateur.newContext(TELEPHONE);
  const q = await ctx.newPage();
  t.espion(q, "suivi-facture");
  await q.goto(`${VALISES}/suivi`, { waitUntil: "networkidle" });
  await q.locator("#suivi-numero").fill(commande);
  await q.locator("#suivi-telephone").fill(TEL_CLIENTE);
  await q.keyboard.press("Enter");
  const suivi = q.locator(".suivi-resultat");
  await suivi.waitFor({ timeout: 8000 });
  verifie((await texteDe(suivi)).includes(facture) && !(await q.content()).includes(lienClient.split("/").pop()), "au suivi : le numéro, jamais le lien (elle porte une adresse)");
  await ctx.close();
});

await etape("livrée, puis une pièce rendue : l'avoir se propose, le registre et le tableur le comptent", async () => {
  // Livrée d'un trait : le chemin du colis est joué ailleurs (parcours-gestion).
  sql(`update public.commandes set statut = 'expediee', expediee_at = now() where boutique_id = '${ESCALE.id}' and numero = '${commande}'`);
  await versFiche();
  await t.envoie(escale, escale.getByRole("button", { name: /Livrée, le livreur a encaissé/ }));
  await clic(escale, escale.locator("#retour summary"));
  const retour = escale.locator("#retour");
  await retour.locator("select[name=raison]").selectOption({ index: 1 });
  await retour.getByLabel(/^Montant rendu/).fill("10");
  await t.envoie(escale, retour.getByRole("button", { name: "Enregistrer le retour" }));
  verifie(await attend(async () => (await texteDe(carte())).includes("10,000 TND rendus au client")), `la carte le dit : « ${(await texteDe(carte())).slice(0, 170)}… »`);
  await escale.goto(`${E}/encaissements`, { waitUntil: "networkidle" });
  await clic(escale, escale.getByRole("link", { name: "Factures", exact: true }));
  await escale.waitForURL(/\/encaissements\/factures/);
  await escale.waitForLoadState("networkidle");
  const aFaire = escale.locator("section", { has: escale.locator("#t-avoirs") });
  verifie((await texteDe(aFaire)).includes(commande) && (await texteDe(aFaire)).includes(facture), "le registre : un avoir à faire, sur quelle facture");
  await capture(escale, "rc-factures-registre", true);
  await clic(escale, aFaire.getByRole("link", { name: commande }));
  await escale.waitForURL(new RegExp(`/commandes/${commande}`));
  await escale.waitForLoadState("networkidle");
  await clic(escale, carte().getByRole("button", { name: "Faire l'avoir" }));
  await t.envoie(escale, boite().getByRole("button", { name: "Faire l'avoir" }));
  const avoir = new URL(escale.url()).pathname.split("/").pop();
  const feuille = await texteDe(escale.locator(".fd"));
  verifie(/^AV-\d{4}-\d{4,}$/.test(avoir) && feuille.includes(`Sur la facture ${facture}`) && feuille.includes("Total de l'avoir 10,000 TND"), `${avoir} : dix dinars, sur la facture ${facture}`);
  await escale.goto(`${E}/encaissements/factures`, { waitUntil: "networkidle" });
  verifie(!(await texteDe(escale.locator("main"))).includes(`${commande} 10,000`) && (await texteDe(escale.locator("main"))).includes(avoir), "le registre ne le réclame plus, et le compte");
  const [dl] = await Promise.all([escale.waitForEvent("download"), clic(escale, escale.getByRole("link", { name: "Le mois, dans un tableur" }))]);
  const lignes = readFileSync(await dl.path(), "utf8").split("\r\n").filter((l) => l.includes(commande));
  verifie(lignes.some((l) => l.includes(`Facture;${facture};`)) && lignes.some((l) => l.includes(`Avoir;${avoir};`) && l.includes("-10,000")), `le tableur : ${lignes.length} lignes pour cette commande, l'avoir en moins`);
  await escale.locator("#fc-q").fill("Inès Trabelsi");
  await Promise.all([escale.waitForURL(/q=/), clic(escale, escale.locator(".fc-recherche button"))]);
  await escale.waitForLoadState("networkidle");
  verifie((await texteDe(escale.locator("main"))).includes(facture), "cherchée par le nom de la cliente : trouvée");
});

await etape("une erreur sur le nom : un avoir l'annule, elle se refait au nom de la société", async () => {
  await versFiche();
  await clic(escale, carte().getByRole("button", { name: /L'annuler/ }));
  await boite().locator("#fa-motif").fill("Erreur sur le nom");
  await capture(escale, "rc-facture-annuler");
  await t.envoie(escale, boite().getByRole("button", { name: "Faire l'avoir" }));
  verifie((await texteDe(escale.locator(".fd"))).includes("Motif : Erreur sur le nom."), `« ${espaces(await message(escale))} », le motif est sur l'avoir`);
  await versFiche();
  await clic(escale, carte().getByText("Au nom d'une société"));
  await carte().locator("#fa-raison").fill(`Voyages ${ID} SARL`);
  await carte().locator("#fa-matricule").fill("7654321B/M/000");
  await t.envoie(escale, carte().getByRole("button", { name: "Noter la société" }));
  await clic(escale, carte().getByRole("button", { name: "Faire la facture" }));
  await t.envoie(escale, boite().getByRole("button", { name: "Faire la facture" }));
  const seconde = new URL(escale.url()).pathname.split("/").pop();
  const feuille = await texteDe(escale.locator(".fd"));
  verifie(Number(seconde.split("-")[2]) > Number(facture.split("-")[2]) && feuille.includes(`Voyages ${ID} SARL`) && feuille.includes("Matricule fiscal : 7654321B/M/000"), `${seconde}, au nom de la société, avec son matricule`);
  await escale.goto(`${E}/commandes/${commande}/facture/${facture}`, { waitUntil: "networkidle" });
  verifie(/Annulée par l'avoir AV-/.test(await texteDe(escale.locator("main"))), "la première reste lisible, annulée");
  // Le reçu dit où elle est.
  await escale.goto(`${E}/commandes/${commande}/recu`, { waitUntil: "networkidle" });
  verifie((await texteDe(escale.locator(".rcu-facture"))).includes(seconde), "le reçu mène à la bonne facture");
  await escale.setViewportSize({ width: 390, height: 844 });
  await versFiche();
  verifie(await tientDansLEcran(escale), "la fiche et ses documents tiennent dans un téléphone");
  await capture(escale, "rc-facture-fiche-telephone", true);
});

for (const [cle, valeur] of identiteAvant) {
  sql(`delete from public.reglages where boutique_id = '${ESCALE.id}' and cle = '${cle}'`);
  if (valeur) regle(ESCALE.id, cle, valeur);
}

/* ================================================================== */
if (EMPLOYE.id) await effaceCompte(EMPLOYE.id).catch((e) => note("DÉFAUT", String(e.message)));
await navigateur.close();
process.exit(t.bilan());
