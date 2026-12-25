import { createHmac } from "node:crypto";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   PARCOURS DU BACKOFFICE — l'équipe de Maymar traite ses commandes.

   1. L'employé des appels (confirmateur, sans double authentification) :
      la liste par étape, un appel sans réponse, une confirmation par
      WhatsApp, la recherche, une boutique qui n'est pas la sienne, et deux
      écrans ouverts sur la même commande (le geste périmé est refusé).
   2. Le gérant (propriétaire, double authentification) : expédier, livrer,
      refuser à la livraison avec son origine, annuler, noter ; puis le
      catalogue : un arrivage, un inventaire, un prix, une couleur de plus,
      un produit neuf mis en vitrine, ses photos (réduites avant l'envoi,
      rangées, légendées, retirées), deux écrans sur la même fiche ; enfin
      les réglages : invités, confirmation d'office, frais par zone, une
      zone de plus, un moyen de paiement qu'on ne peut pas couper.
   3. Le même employé sur téléphone.
   4. Le préparateur d'une autre boutique : pas de bouton de confirmation ;
      au catalogue, le stock mais pas les fiches ni les photos ; une commande
      à retirer au magasin, prête puis retirée ; les réglages en lecture
      seule.
   4 ter. Le gérant de la quincaillerie ouvre un compte professionnel à un
      client du comptoir, lui écrit un devis à la main (il manque des pièces),
      l'envoie par e-mail ; le client l'accepte de son téléphone, sans compte ;
      un autre s'accepte au téléphone, se livre, et son chèque se note dans
      Encaissements ; un troisième se refuse, avec son motif.
   6. La gérante de Dar Alia règle l'apparence de sa vitrine : la vraie
      vitrine dans le cadre suit chaque geste (souris, clavier), le brouillon
      s'enregistre seul, défaire et refaire, une autre structure, le lien
      d'aperçu ouvert hors du backoffice, publier ; puis au téléphone.
   7. Le gérant de Maymar connecte son SkanFact (module skanfact) : une
      clé refusée, la bonne gardée chiffrée ; une commande livrée devient
      une facture dans son SkanFact ; SkanFact en panne, elle se renvoie.
   8. Une commande reçue sur WhatsApp, saisie par le gérant (le client
      retrouvé par son numéro, son adresse reprise, les articles au
      clavier, une remise, la livraison offerte) ; une vente au comptoir,
      remise et payée d'un geste ; le tableau de bord dit d'où viennent les
      commandes ; puis une commande Instagram saisie au téléphone par
      l'employé des appels, à confirmer.
   9. Les gestes groupés : le gérant remet tous les colis « À préparer »
      au livreur d'un geste (à la souris et au clavier), puis fait le
      point du livreur : livrés, payés, sauf celui qui revient refusé.
  10. Le paiement en ligne de Maymar (module paiement_en_ligne, Konnect
      simulé par le relais) : le gérant branche son compte (une clé
      refusée, puis la bonne), l'allume ; un acheteur au téléphone voit sa
      carte refusée, renonce, réessaie avec une autre, paie ; la fiche dit
      « Payée en ligne », le bordereau « Rien à encaisser » ; puis le
      compte se retire.
  11. Plusieurs magasins (la quincaillerie : Sfax et Gabès) : Gabès s'ouvre
      au retrait et dessert Gabès ; un acheteur au téléphone choisit son
      magasin ; une commande livrée à Gabès part de Gabès, l'équipe en
      change ; le propriétaire invite une comptable et un vendeur qui ne
      travaille qu'à Gabès : au téléphone, il ne voit que ses commandes,
      vend au comptoir, lit le stock de Sfax sans pouvoir y toucher ; la
      comptable lit et encaisse, magasin par magasin, et n'ouvre ni les
      réglages ni le stock ; puis tout revient à un seul stock.

     cd application && bun run parcours:gestion
     (base fraîche avec le jeu de démo : les onze commandes de Maymar ; API
     locale, qui crée les comptes de l'équipe ; vitrine lancée ; clés dans
     .outils/api-locale.env)
   ========================================================================== */

const t = creeTesteur();
const { pause, note, verifie, capture, clic, tape, etape } = t;
// La fiche produit est en onglets (OngletsFiche) : ouvrir le bon avant d'y agir.
async function onglet(p, nom) {
  const o = p.getByRole("tab", { name: new RegExp(`^${nom}`) });
  if ((await o.count()) && (await o.getAttribute("aria-selected")) !== "true") await o.click();
}
// Le backoffice a sa propre adresse (src/lib/console/portes.ts) : les commerçants n'entrent pas par la console.
const C = t.adresse("gestion.localhost");
const MDP = "equipe-locale-skanecom";
const FICHIERS = process.env.NEXT_PUBLIC_FICHIERS_URL ?? `${process.env.RELAIS ?? "http://127.0.0.1:54321"}/fichiers`;
const annee = new Date().getFullYear();
const num = (n) => `MAY-${annee}-${String(n).padStart(5, "0")}`;
// Les 404 voulues : le backoffice d'une autre boutique, un écran coupé, une adresse inconnue.
const attendue = (url) => /\/gestion\/(maison-selma|maymar\/(reassort|une-adresse-inconnue))/.test(url);
await sansDoubleAuthentification("gerant@maymar.test");
await sansDoubleAuthentification("gerant@quincaillerie.test");
await sansDoubleAuthentification("gerant@selma.test");
await sansDoubleAuthentification("gerant@dar-alia.test");
await sansDoubleAuthentification("gerant@atelier-ocre.test");
const navigateur = await t.navigateur();

/* TOTP (RFC 6238), le même calcul que parcours-console.mjs. */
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

/* Comme un téléphone neuf : le gérant n'a pas encore de double
   authentification (le parcours se rejoue sans perdre l'inscription par QR
   code). API d'administration de GoTrue, clé de .outils/api-locale.env. */
async function sansDoubleAuthentification(email) {
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const api = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`;
  const entetes = { apikey: cle, authorization: `Bearer ${cle}` };
  const { users } = await (await fetch(`${api}/admin/users?per_page=1000`, { headers: entetes })).json();
  const compte = users.find((u) => u.email === email);
  if (!compte) throw new Error(`${email} introuvable : lancer outils/api-locale.sh demarrer`);
  const facteurs = await (await fetch(`${api}/admin/users/${compte.id}/factors`, { headers: entetes })).json();
  for (const f of facteurs ?? []) await fetch(`${api}/admin/users/${compte.id}/factors/${f.id}`, { method: "DELETE", headers: entetes });
}

/** Après le code : le backoffice — ou « Mon compte » d'abord, quand la double
 *  authentification vient d'être activée (noter ses codes de secours) ; on
 *  revient alors au backoffice. */
async function entre(p, slug) {
  await p.waitForURL(new RegExp(`/gestion/${slug}(/compte)?([?#]|$)`), { timeout: 15000 });
  if (new URL(p.url()).pathname.endsWith("/compte")) await p.goto(`${C}/gestion/${slug}`, { waitUntil: "networkidle" });
}

async function connexion(page, email, mobile = false) {
  await page.goto(C + "/connexion", { waitUntil: "networkidle" });
  const champ = async (loc, texte) => {
    if (mobile) await loc.tap(); else await clic(page, loc);
    await tape(page, texte);
  };
  await champ(page.locator("#email"), email);
  await champ(page.locator("#mot_de_passe"), MDP);
  await page.keyboard.press("Enter");
}

/* Un formulaire posté « à la main » (hors navigateur), avec les cookies de
   la session : la console doit refuser d'elle-même, pas seulement l'écran. */
async function posteBrut(contexte, chemin, formulaire) {
  const { request } = await import("node:http");
  const cookies = (await contexte.cookies(C)).map((c) => `${c.name}=${c.value}`).join("; ");
  const corps = new URLSearchParams(formulaire).toString();
  return new Promise((ok, ko) => {
    const req = request({
      host: "127.0.0.1", port: Number(t.port), method: "POST", path: chemin,
      headers: { host: new URL(C).host, origin: C, cookie: cookies, "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(corps) },
    }, (r) => { r.resume(); r.on("end", () => ok({ status: r.statusCode, location: r.headers.location ?? "" })); });
    req.on("error", ko);
    req.end(corps);
  });
}

/* Une page lue à la main, avec la session du contexte, hors de la page (l'espion ne la voit pas) : son code HTTP. */
async function litBrut(contexte, chemin) {
  const { request } = await import("node:http");
  const cookies = (await contexte.cookies(C)).map((c) => `${c.name}=${c.value}`).join("; ");
  return new Promise((ok, ko) => {
    const req = request({ host: "127.0.0.1", port: Number(t.port), method: "GET", path: chemin, headers: { host: new URL(C).host, cookie: cookies } },
      (r) => { r.resume(); r.on("end", () => ok(r.statusCode)); });
    req.on("error", ko);
    req.end();
  });
}

/* Les frais de livraison qu'annonce la base à un acheteur (API publique). */
async function fraisPour(gouvernorat, sousTotal = 1000, poids = null) {
  const r = await fetch("http://127.0.0.1:54321/rest/v1/rpc/frais_livraison_millimes", {
    method: "POST",
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", "content-type": "application/json" },
    body: JSON.stringify({ p_boutique_id: "00000000-0000-4000-8000-000000000001", p_gouvernorat_code: gouvernorat, p_sous_total_millimes: sousTotal, p_poids_grammes: poids }),
  });
  return r.ok ? Number(await r.json()) : Number.NaN;
}

/* Un fichier servi par le relais local (qui tient lieu de R2). */
async function fichierLocal(chemin) {
  const r = await fetch(`http://127.0.0.1:54321/fichiers/${chemin}`);
  return { status: r.status, type: r.headers.get("content-type") ?? "", octets: r.ok ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array() };
}

/* Largeur et hauteur d'un WebP (VP8, VP8L ou VP8X). */
function tailleWebp(o) {
  const quatre = String.fromCharCode(...o.subarray(12, 16));
  if (quatre === "VP8X") return [1 + (o[24] | (o[25] << 8) | (o[26] << 16)), 1 + (o[27] | (o[28] << 8) | (o[29] << 16))];
  if (quatre === "VP8L") { const b = o[21] | (o[22] << 8) | (o[23] << 16) | (o[24] << 24); return [1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff)]; }
  return [(o[26] | (o[27] << 8)) & 0x3fff, (o[28] | (o[29] << 8)) & 0x3fff];
}

/* Le chemin R2 d'une vignette, lu dans l'adresse de l'optimiseur d'images. */
async function cheminDe(vignette) {
  const src = await vignette.locator("img").first().getAttribute("src");
  const brut = new URL(src, "http://x").searchParams.get("url") ?? src;
  return decodeURIComponent(brut).replace(/^.*\/fichiers\//, "");
}

async function ouvre(page, n) {
  await page.goto(`${C}/gestion/maymar/commandes/${num(n)}`, { waitUntil: "networkidle" });
}

const message = (page) => page.locator(".bo-message").innerText().catch(() => "");
const statut = (page) => page.locator(".bo-fiche-tete .bo-statut").innerText().catch(() => "");
/* Ce qu'une personne attend de voir à l'écran, dans un délai. */
const attend = async (fn, ms = 8000) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await fn().catch(() => false)) return true; await pause(150); } return false; };

/* ------------------------------------------------------------------ */
// SECTIONS=6, ou SECTIONS=4bis,6 : ces sections seules, pendant le
// développement (la séquence de la CI les passe toutes).
const SECTIONS = (process.env.SECTIONS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
function section(n) { return SECTIONS.length === 0 || SECTIONS.includes(n); }

console.log("\n== 1. L'employé des appels, grand écran ==");
if (section("1")) {
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "appels", attendue);

  await etape("connexion sans double authentification", async () => {
    await connexion(page, "appels@maymar.test");
    await entre(page, "maymar");
    verifie(true, "l'employé des appels entre directement dans le backoffice de Maymar");
    verifie((await page.locator(".app-cote .app-compte-role").innerText()).includes("Confirmation"), "son rôle est affiché");
    verifie(await page.locator(".app-cote").getByRole("link", { name: "Tableau de bord" }).count() === 0,
      "le chiffre d'affaires ne le regarde pas : pas de tableau de bord");
    verifie(await page.locator(".app-cote").getByRole("link", { name: "Encaissements" }).count() === 0, "ni les encaissements");
    await page.goto(`${C}/gestion/maymar/encaissements`, { waitUntil: "networkidle" });
    verifie(/\/gestion\/maymar$/.test(new URL(page.url()).pathname), "même par l'adresse : retour aux commandes");
  });

  await etape("la liste « à confirmer »", async () => {
    const lignes = page.locator(".bo-ligne");
    verifie(await lignes.count() === 3, `trois commandes à confirmer (${await lignes.count()})`);
    verifie((await lignes.first().innerText()).includes(num(9)), "la plus ancienne d'abord");
    const etapes = (await page.locator(".bo-etapes").innerText()).replace(/\s+/g, " ");
    verifie(/À confirmer 3/.test(etapes) && /À préparer 2/.test(etapes) && /Expédiées 1/.test(etapes) && /Clôturées 5/.test(etapes),
      `les compteurs de chaque étape (${etapes})`);
    const client = await page.locator(".bo-ligne", { hasText: num(10) }).innerText();
    verifie(client.includes("3 commandes") && client.includes("1 refus"), "le client qui a déjà refusé un colis est signalé avant l'appel");
    verifie((await page.locator(".bo-ligne", { hasText: num(9) }).innerText()).includes("Appelé 1×"), "l'appel resté sans réponse aussi");
    verifie(!(await page.locator(".bo-ligne", { hasText: num(11) }).innerText()).includes("Sousse, Sousse"), "la ville n'est pas répétée quand elle porte le nom du gouvernorat");
    await capture(page, "gestion-liste");
  });

  await etape("un deuxième appel sans réponse", async () => {
    await clic(page, page.locator(".bo-ligne-lien", { hasText: num(9) }));
    await page.waitForURL(new RegExp(`commandes/${num(9)}$`));
    verifie((await page.locator(".bo-journal").innerText()).includes("Appel · Injoignable"), "l'historique garde le premier appel");
    await capture(page, "gestion-fiche-a-confirmer");
    // Le gérant appelle (le lien tel: ouvre le téléphone), puis revient sur la fiche.
    await page.evaluate(() => {
      window.addEventListener("click", (e) => { if (e.target.closest('a[href^="tel:"]')) e.preventDefault(); }, { capture: true, once: true });
      document.querySelector('a[href^="tel:"]').click();
      window.dispatchEvent(new Event("focus"));
    });
    await page.locator("#resultat-appel[data-retour-appel]").waitFor({ timeout: 3000 });
    verifie((await page.locator("#resultat-appel .bo-retour-appel").innerText()).includes("Comment s'est passé l'appel"),
      "au retour de l'appel, la fiche demande comment il s'est passé");
    verifie((await page.evaluate(() => document.activeElement?.textContent?.trim())) === "Confirmée", "le focus attend sur « Confirmée »");
    await t.envoie(page, page.getByRole("button", { name: "Injoignable" }));
    await page.waitForURL(/fait=appel-injoignable/);
    verifie((await message(page)).includes("injoignable"), "« Injoignable » : l'appel est noté");
    verifie((await page.locator(".bo-action").innerText()).includes("Déjà 2 tentatives"), "la fiche compte les tentatives");
    verifie((await statut(page)) === "À confirmer", "la commande attend toujours");
  });

  await etape("une confirmation par WhatsApp", async () => {
    await ouvre(page, 11);
    const lien = await page.getByRole("link", { name: /WhatsApp/ }).getAttribute("href");
    verifie(lien.startsWith("https://wa.me/21655666777?text=") && decodeURIComponent(lien).includes(num(11)),
      "le message WhatsApp est prêt : bon numéro, numéro de commande, montant");
    note("INFO  ", `message : ${decodeURIComponent(lien.split("text=")[1]).slice(0, 120)}…`);
    await clic(page, page.getByLabel("WhatsApp", { exact: true }));
    await clic(page, page.locator("#note-appel"));
    await tape(page, "Livraison après 17 h");
    // Ce qu'il demande au téléphone part avec le colis (bêta, Slim S010).
    await clic(page, page.getByLabel("À dire au livreur"));
    await t.envoie(page, page.getByRole("button", { name: /Confirmée/ }));
    await page.waitForURL(/fait=appel-confirmee/);
    verifie((await message(page)).includes("Commande confirmée"), "« Confirmée » : la commande passe à la préparation");
    verifie((await statut(page)) === "Confirmée", "son statut suit");
    verifie((await page.locator(".bo-journal").innerText()).includes("WhatsApp · Confirmée — Livraison après 17 h"), "l'historique dit par où, et la note");
    verifie((await page.locator(".bo-consigne").innerText()).includes("Livraison après 17 h"), "cochée « À dire au livreur », la note l'attend sur son bordereau");
    verifie(await page.getByRole("button", { name: "Marquer expédiée" }).count() === 0, "l'employé des appels ne peut pas expédier : le bouton n'est pas proposé");
    await capture(page, "gestion-fiche-confirmee");
  });

  await etape("chercher un client par son téléphone", async () => {
    await page.goto(`${C}/gestion/maymar?etape=toutes`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#q"));
    await tape(page, "98 321");
    await page.keyboard.press("Enter");
    await page.waitForURL(/q=98/);
    const lignes = await page.locator(".bo-ligne").allInnerTexts();
    verifie(lignes.length === 3 && lignes.every((l) => l.includes("Mohamed Ali Trabelsi")), `ses trois commandes, et elles seules (${lignes.length})`);
  });

  await etape("la boutique d'un autre : introuvable", async () => {
    const r = await page.goto(`${C}/gestion/maison-selma`);
    verifie(r.status() === 404, `le backoffice de Maison Selma n'existe pas pour lui (HTTP ${r.status()})`);
    verifie((await page.locator("h1").innerText()) === "Page introuvable", "la page introuvable de la console, en français (pas celle du framework)");
  });

  await etape("un écran coupé, une adresse inconnue : en français, dans le backoffice", async () => {
    // Maymar n'a pas « Prévenir du retour » : l'écran Réassort dit quoi allumer, et où.
    const r = await page.goto(`${C}/gestion/maymar/reassort`, { waitUntil: "networkidle" });
    verifie(r.status() === 404 && (await page.locator("main h1").innerText()) === "Réassort : fonction coupée",
      `Réassort sans sa fonction : « ${await page.locator("main h1").innerText()} » (HTTP ${r.status()})`);
    const allumer = page.locator(".introuvable-bo a", { hasText: "Fonctions de la vitrine" });
    verifie((await allumer.getAttribute("href")) === "/gestion/maymar/reglages/vitrine", "le lien mène au réglage qui l'allume");
    verifie((await page.locator(".coquille-nav, nav").count()) > 0, "la coquille reste : le menu est là");
    await page.goto(`${C}/gestion/maymar/une-adresse-inconnue`, { waitUntil: "networkidle" });
    verifie((await page.locator("main h1").innerText()) === "Cet écran n'existe pas ici", "une adresse inconnue : la même page, dans le backoffice");
    await clic(page, page.getByRole("link", { name: "Revenir à Aujourd'hui" }));
    await page.waitForURL(/\/gestion\/maymar\/aujourdhui/);
    verifie(true, "« Revenir à Aujourd'hui » y ramène");
  });

  await etape("deux écrans, un seul geste", async () => {
    // Un deuxième poste (un autre navigateur, même compte) : deux personnes
    // qui ouvrent la même commande en même temps.
    const poste2 = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
    await poste2.addCookies(await ctx.cookies());
    const autre = await poste2.newPage();
    t.espion(autre, "appels-2", attendue);
    await ouvre(page, 10);
    await autre.goto(`${C}/gestion/maymar/commandes/${num(10)}`, { waitUntil: "networkidle" });
    await t.envoie(autre, autre.getByRole("button", { name: /Confirmée/ }));
    await autre.waitForURL(/fait=appel-confirmee/);
    await page.locator(".bo-refus > summary").click();
    await t.envoie(page, page.getByRole("button", { name: /Oui, le client refuse/ }));
    await page.waitForURL(/erreur=/);
    const texte = await page.locator(".message-erreur").innerText();
    verifie(texte.includes("entre-temps") || texte.includes("n'attend plus"), `le geste périmé est refusé : « ${texte.slice(0, 90)}… »`);
    verifie((await statut(page)) === "Confirmée", "la fiche montre l'état réel");
    await capture(page, "gestion-geste-perime");
    await poste2.close();
  });

  await etape("la veille : le compteur, et l'alerte d'une nouvelle commande", async () => {
    // Un poste où les notifications sont permises ; on garde trace de celles
    // que la page crée. L'API du navigateur est remplacée par un témoin : le
    // Chromium sans tête de la CI (headless shell) refuse toute notification,
    // permission accordée ou non. Ce qu'on vérifie, c'est ce que la page en
    // fait : l'état « Alertes activées », puis la bonne notification.
    const veille = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR", permissions: ["notifications"] });
    await veille.addCookies(await ctx.cookies());
    await veille.addInitScript(() => {
      window.__notifs = [];
      window.Notification = class {
        static get permission() { return "granted"; }
        static requestPermission() { return Promise.resolve("granted"); }
        constructor(titre, options) {
          this.onclick = null;
          window.__notifs.push(`${titre} — ${options?.body ?? ""}`);
        }
        close() {}
      };
    });
    const p = await veille.newPage();
    t.espion(p, "veille", attendue);
    await p.goto(`${C}/gestion/maymar`, { waitUntil: "networkidle" });
    const aConfirmer = Number((await p.locator(".bo-etapes a", { hasText: "À confirmer" }).innerText()).match(/\d+/)?.[0] ?? -1);
    await p.locator(".app-cote .app-nav-compte[aria-label$=\"à confirmer\"]").waitFor({ timeout: 5000 });
    verifie(Number(await p.locator(".app-cote .app-nav-compte[aria-label$=\"à confirmer\"]").innerText()) === aConfirmer, `le compteur de la navigation : ${aConfirmer} à confirmer`);
    verifie((await p.title()).startsWith(`(${aConfirmer}) `), `et le titre de l'onglet : « ${await p.title()} »`);
    verifie((await p.locator(".bo-alertes").innerText()).includes("Alertes activées"), "les alertes sont activées (permission donnée)");

    // Une commande arrive (écrite directement en base, comme la vitrine le ferait).
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const entetes = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=representation" };
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/commandes`, {
      method: "POST", headers: entetes,
      body: JSON.stringify({ boutique_id: "00000000-0000-4000-8000-000000000001", contact_nom: "Salma Ben Ali", contact_telephone: "+21622333444",
        livraison_ligne1: "5 rue de Carthage", livraison_ville: "Tunis", livraison_gouvernorat: "tunis", total_millimes: 189000 }),
    });
    const [nouvelle] = r.ok ? await r.json() : [];
    verifie(Boolean(nouvelle?.numero), `une nouvelle commande arrive : ${nouvelle?.numero ?? r.status}`);
    // (sans attendre les 45 s : on revient sur l'onglet — au moins 10 s après
    // la dernière question, la veille ne se répète pas plus souvent)
    await pause(10500);
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await p.waitForFunction((n) => Number(document.querySelector(".app-cote .app-nav-compte[aria-label$=\"à confirmer\"]")?.textContent) === n, aConfirmer + 1, { timeout: 5000 }).catch(() => {});
    verifie(Number(await p.locator(".app-cote .app-nav-compte[aria-label$=\"à confirmer\"]").innerText()) === aConfirmer + 1, "le compteur passe à un de plus, sans recharger la page");
    const notifs = await p.evaluate(() => window.__notifs);
    verifie(notifs.length === 1 && notifs[0].includes(nouvelle?.numero) && notifs[0].includes("Salma Ben Ali") && notifs[0].includes("189,000 TND"),
      `une notification : « ${notifs[0] ?? "aucune"} »`);
    await capture(p, "gestion-veille");
    if (nouvelle?.id) await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/commandes?id=eq.${nouvelle.id}`, { method: "DELETE", headers: entetes });
    await veille.close();
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
console.log("\n== 2. Le gérant, double authentification ==");
if (section("2")) {
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "gerant", attendue);
  /* Un formulaire posté : on attend la page qui revient (testeur.mjs). */
  const envoie = (bouton) => t.envoie(page, bouton);

  await etape("connexion, puis double authentification", async () => {
    await connexion(page, "gerant@maymar.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    verifie(true, "propriétaire : la double authentification lui est proposée, il l'enregistre");
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    // Une première activation mène à « Mon compte », sur les codes de secours ; puis le backoffice.
    await page.waitForURL(/\/gestion\/maymar\/compte/, { timeout: 15000 });
    verifie((await page.locator("#secours").innerText()).includes("Créez maintenant vos codes de secours"),
      "le code de l'application ouvre le backoffice, sur « Mon compte » : les codes de secours d'abord");
    await page.goto(`${C}/gestion/maymar`, { waitUntil: "networkidle" });
    verifie((await page.locator(".app-cote").getByRole("link", { name: "Visites" }).count()) === 0, "Maymar ne mesure pas son audience : pas d'écran Visites");
    verifie((await page.locator(".app-cote").getByRole("link", { name: "Lettre", exact: true }).count()) === 0, "ni de lettre : pas d'écran Lettre");
  });

  await etape("chaque écran tient sous la limite d'un Worker gratuit (50 appels par requête)", async () => {
    // L'aperçu cassait au-delà (« Too many subrequests ») : la coquille du
    // backoffice était lue deux fois, en seize appels. 40 au plus, pour la marge.
    const ecrans = ["", "/aujourdhui", "/produits", "/clients", "/reglages", "/sav", "/equipe", "/avis", "/encaissements"];
    const mesures = [];
    for (const e of ecrans) mesures.push([e || "/", await t.appelsServeur(page, `${C}/gestion/maymar${e}`)]);
    if (mesures[0][1] === null) return verifie(true, "(pas de journal du relais : mesure sautée)");
    const pire = mesures.reduce((a, b) => (b[1] > a[1] ? b : a));
    verifie(mesures.every(([, n]) => n <= 40), `appels du serveur par écran, 40 au plus : ${mesures.map(([e, n]) => `${e} ${n}`).join(", ")} (le plus lourd : ${pire[0]}, ${pire[1]})`);
  });

  await etape("« Aujourd'hui » : ce qui attend l'équipe, chaque carte vers sa liste", async () => {
    await clic(page, page.locator(".app-nav a", { hasText: "Aujourd'hui" }).first());
    await page.waitForURL(/\/aujourdhui$/);
    await page.waitForLoadState("networkidle");
    const aConfirmer = page.locator(".jd-carte", { hasText: /à confirmer/ }).first();
    const n = Number((await aConfirmer.locator(".jd-carte-nombre").innerText()).trim());
    await page.locator(".app-nav .app-nav-compte").first().waitFor({ timeout: 8000 });
    const pastille = Number((await page.locator(".app-nav .app-nav-compte").first().innerText()).trim());
    verifie(n > 0 && n === pastille, `les commandes à confirmer : ${n}, comme la pastille de « Commandes »`);
    const prochain = page.locator(".jd-prochain");
    const ditProchain = (await prochain.innerText().catch(() => "")).replace(/\s+/g, " ");
    verifie(/attend depuis|à rappeler/i.test(ditProchain) && /MAY-2026-\d{5}/.test(ditProchain) && /TND/.test(ditProchain),
      `en tête, le prochain appel : qui, depuis quand, quoi (« ${ditProchain.slice(0, 110)}… »)`);
    verifie((await prochain.locator("a[href^='tel:']").count()) === 1 && (await prochain.locator("a[href^='https://wa.me/']").count()) === 1,
      "l'appel et le message WhatsApp, à portée de pouce");
    verifie((await page.locator(".jd-journee").innerText()).includes("TND"), "la journée, avec ses montants : le gérant est la direction");
    const stock = page.locator(".jd-stock");
    verifie((await stock.innerText()).includes("VAL-ABS-75-BOR") && (await stock.innerText()).includes("Épuisé"),
      "le stock à réassortir : la valise bordeaux épuisée en tête");
    await capture(page, "gerant-aujourdhui", true);
    await clic(page, page.locator(".jd-carte", { hasText: "Colis à préparer" }).locator(".jd-carte-lien"));
    await page.waitForURL(/etape=a_preparer/);
    verifie(true, "« Colis à préparer » ouvre la liste des commandes à préparer");
  });

  await etape("les bordereaux des commandes à préparer", async () => {
    await page.goto(`${C}/gestion/maymar?etape=a_preparer`, { waitUntil: "networkidle" });
    const bouton = page.getByRole("link", { name: /^Bordereaux \(\d+\)$/ });
    const n = Number((await bouton.innerText()).match(/\d+/)?.[0] ?? 0);
    verifie(n >= 1, `un bouton pour les ${n} commandes à préparer`);
    await clic(page, bouton);
    await page.waitForURL(/\/bordereaux\?etape=a_preparer$/);
    await page.waitForLoadState("networkidle");
    verifie(await page.locator(".bdx").count() === n, `${n} bordereau(x), un par colis`);
    const premier = await page.locator(".bdx").first().innerText();
    verifie(/MAY-\d{4}-\d{5}/.test(premier) && /à encaisser/i.test(premier) && /\+216 \d{2} \d{3} \d{3}/.test(premier),
      "le numéro, le téléphone du client en grand, le montant à encaisser");
    // (le fond de l'onglet quitté s'efface en 0,15 s : on laisse la transition finir avant la capture)
    await pause(400);
    verifie(await page.locator(".app-cote [aria-current=page]").count() === 0, "aucun onglet ne se dit « la page » : les bordereaux sont une page à part");
    await capture(page, "gestion-bordereaux");
    await page.emulateMedia({ media: "print" });
    await capture(page, "gestion-bordereaux-impression", true);
    const pdf = await page.pdf({ format: "A4", printBackground: true });
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    verifie(pages === Math.ceil(n / 2), `imprimés deux par feuille A4 : ${pages} page(s) pour ${n}`);
    await page.emulateMedia({ media: "screen" });
  });

  await etape("expédier, puis livrée", async () => {
    // Commandée il y a quelques heures : le soir, c'est encore aujourd'hui. On la vieillit de deux jours, pour pouvoir la dire livrée avant.
    const service = { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}`, "content-type": "application/json" };
    const elle = `${process.env.RELAIS ?? "http://127.0.0.1:54321"}/rest/v1/commandes?boutique_id=eq.00000000-0000-4000-8000-000000000001&numero=eq.${num(8)}`;
    const [d] = await (await fetch(`${elle}&select=created_at,confirmee_at`, { headers: service })).json();
    const avant = (x) => x && new Date(Date.parse(x) - 2 * 86_400_000).toISOString();
    await fetch(elle, { method: "PATCH", headers: service, body: JSON.stringify({ created_at: avant(d.created_at), confirmee_at: avant(d.confirmee_at) }) });
    await ouvre(page, 8);
    await clic(page, page.locator("#suivi"));
    await tape(page, "TN77001");
    await envoie(page.getByRole("button", { name: "Marquer expédiée" }));
    await page.waitForURL(/fait=expedier/);
    verifie((await statut(page)) === "Expédiée", "la commande est expédiée");
    verifie((await page.locator(".bo-action").innerText()).includes("suivi TN77001"), "le numéro de suivi est gardé");
    const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date());
    const jour = page.locator(".bo-action input[name=livree_le]");
    verifie(await jour.inputValue() === aujourdhui && await jour.getAttribute("max") === aujourdhui,
      "« Livrée le » : aujourd'hui proposé, jamais demain (alpha, Mourad N088)");
    // Samedi, il a livré sans rien noter : lundi, « Expédiée » puis « Livrée ». Le départ recule avec la livraison, et l'écran le dit.
    const commandee = await jour.getAttribute("min");
    const dit = () => page.locator(".bo-action .jl-mois").innerText().catch(() => "");
    verifie(commandee < aujourdhui && await dit() === "", `elle peut avoir été livrée dès le ${commandee}, le jour de la commande`);
    await jour.fill(commandee);
    verifie(/Son départ est noté le \d.+ : il passera aussi au \d/.test(await dit()), "avant le départ noté : l'écran prévient que le départ recule aussi");
    await jour.fill(aujourdhui);
    await capture(page, "gestion-fiche-expediee");
    await envoie(page.getByRole("button", { name: /Livrée, le livreur a encaissé/ }));
    await page.waitForURL(/fait=livrer/);
    verifie((await statut(page)) === "Livrée", "livrée : le paiement est encaissé");
  });

  await etape("« Livrée » par erreur : défaire le dernier geste", async () => {
    const bandeau = page.locator(".bo-defaire");
    verifie(await bandeau.isVisible() && (await bandeau.innerText()).includes("« Livrée » par erreur ?")
      && (await bandeau.innerText()).includes("revenir à « Expédiée »"), "la fiche propose de défaire « Livrée », jusqu'à une heure dite");
    await capture(page, "gestion-defaire");
    await clic(page, bandeau.getByRole("button", { name: "Défaire" }));
    const demande = page.locator("#defaire-geste");
    verifie((await demande.innerText()).includes("l'argent redevient à encaisser"), "la demande dit ce que le retour en arrière remet en place");
    await envoie(demande.getByRole("button", { name: "Oui, revenir à « Expédiée »" }));
    await page.waitForURL(/fait=defaire/);
    verifie((await statut(page)) === "Expédiée", "la commande est revenue « Expédiée »");
    verifie((await page.locator(".bo-action").innerText()).includes("suivi TN77001"), "le numéro de suivi est toujours là");
    verifie((await page.locator("body").innerText()).includes("Geste défait : « Livrée » par erreur"), "l'historique garde le geste et son annulation");
    verifie(await page.locator(".bo-defaire").count() === 0, "pas de cascade : le geste défait était le dernier, rien d'autre ne se défait");
    await envoie(page.getByRole("button", { name: /Livrée, le livreur a encaissé/ }));
    await page.waitForURL(/fait=livrer/);
    verifie((await statut(page)) === "Livrée", "livrée de nouveau, comme il fallait");
  });

  await etape("notée livrée le mauvais jour : le patron le corrige, l'historique garde l'ancien (alpha, Mourad N088)", async () => {
    const ouvreLe = async () => {
      await ouvre(page, 1);
      await clic(page, page.locator("#jour-livraison > summary"));
      return page.locator("#jour-livraison input[name=livree_le]");
    };
    let champ = await ouvreLe();
    const avant = await champ.inputValue(), plusTot = await champ.getAttribute("min");
    verifie(plusTot < avant, `livrée le ${avant}, commandée le ${plusTot} : le jour peut reculer jusque-là`);
    await champ.fill(plusTot);
    await capture(page, "gestion-jour-livraison", true);
    const taille = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    verifie(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "au téléphone, rien ne déborde");
    await capture(page, "gestion-jour-livraison-mobile", true);
    await page.setViewportSize(taille);
    await envoie(page.getByRole("button", { name: "Corriger le jour" }));
    champ = await ouvreLe();
    verifie(await champ.inputValue() === plusTot && /Jour de la livraison corrigé.+Livrée le .+, et non le /.test(await page.locator("main").innerText()), "le jour est corrigé, et l'historique dit les deux");
    await champ.fill(avant);
    await envoie(page.getByRole("button", { name: "Corriger le jour" }));
  });

  await etape("refusée à la livraison, avec son origine", async () => {
    await ouvre(page, 6);
    await clic(page, page.locator("summary", { hasText: "Refusée à la livraison" }));
    await clic(page, page.getByLabel("Le client a refusé le colis"));
    await clic(page, page.locator("#commentaire"));
    await tape(page, "Ne voulait plus la valise");
    // Le jour du refus, comme celui de la livraison (alpha, mourad N103).
    const le = page.locator("input[name=refusee_le]");
    verifie(await le.isVisible() && await le.inputValue() === await le.getAttribute("max"), `le jour du refus se dit, aujourd'hui proposé (${await le.inputValue()})`);
    await capture(page, "gestion-refus");
    await envoie(page.getByRole("button", { name: "Enregistrer le refus" }));
    await page.waitForURL(/fait=refuser/);
    verifie((await message(page)).includes("Le stock est rendu"), "refus enregistré, stock rendu");
    verifie((await page.locator(".bo-fiche-cote").innerText()).includes("1 refus à la livraison"), "le refus compte sur la fiche du client");
    // Ce que le client en lit, sans compte : il l'a refusée, il le sait — sans « la reprendre » ni le commentaire de l'équipe.
    const vitrine = await page.context().newPage();
    await vitrine.goto(`${t.adresse("maymar.localhost")}/suivi`, { waitUntil: "networkidle" });
    await vitrine.locator("#suivi-numero").fill(num(6));
    await vitrine.locator("#suivi-telephone").fill("97 552 018");
    await vitrine.locator("#suivi-telephone").press("Enter");
    const carte = vitrine.locator(".suivi-resultat");
    await carte.waitFor({ timeout: 8000 });
    const lu = await carte.innerText();
    verifie(lu.includes("Refusée à la livraison") && lu.includes("Vous l'avez refusée à la remise. Le colis retourne à la boutique. Vous ne devez rien.")
      && !lu.includes("Ne voulait plus"), "le client suit sa commande : refusée par lui, le colis en chemin — le commentaire de l'équipe reste à l'équipe");
    await vitrine.close();
  });

  await etape("annuler, avec un motif", async () => {
    await ouvre(page, 7);
    await clic(page, page.locator("summary", { hasText: "Annuler la commande" }));
    await clic(page, page.locator("#motif"));
    await tape(page, "Rupture chez le fournisseur");
    await envoie(page.getByRole("button", { name: "Annuler la commande" }));
    await page.waitForURL(/fait=annuler/);
    verifie((await statut(page)) === "Annulée", "la commande est annulée");
    verifie((await page.locator(".bo-action").innerText()).includes("Rupture chez le fournisseur"), "le motif est affiché");
  });

  await etape("la note interne", async () => {
    await ouvre(page, 11);
    await clic(page, page.locator("#note-interne"));
    await tape(page, "Cliente de Sousse, livrer avant le week-end");
    await envoie(page.getByRole("button", { name: "Enregistrer la note" }));
    await page.waitForURL(/fait=note/);
    verifie((await page.locator("#note-interne").inputValue()) === "Cliente de Sousse, livrer avant le week-end", "la note est gardée");
    await capture(page, "gestion-fiche-note", true);
  });

  /* ---------------- Le catalogue ---------------- */
  const fiche = async (nom) => {
    await page.goto(`${C}/gestion/maymar/produits`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".cat-ligne-lien", { hasText: nom }));
    await page.waitForURL(/\/produits\/[0-9a-f-]{36}/);
    await page.waitForLoadState("networkidle");
  };
  const ok = () => page.getByRole("status").first().innerText().catch(() => "");
  await etape("le catalogue : ses produits, ses filtres", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Catalogue" }));
    await page.waitForURL(/\/gestion\/maymar\/produits$/);
    await page.waitForLoadState("networkidle");
    verifie(await page.locator(".cat-ligne").count() === 4, `les quatre valises de Maymar (${await page.locator(".cat-ligne").count()})`);
    verifie((await page.locator(".app-cote [aria-current=page]").innerText()).includes("Catalogue"), "la navigation dit où l'on est");
    await capture(page, "gestion-catalogue");
    await clic(page, page.locator("#q"));
    await tape(page, "cabine");
    await page.keyboard.press("Enter");
    await page.waitForURL(/q=cabine/);
    // La même recherche que dans une commande : le nom, ou une version (« Cabine 55 cm »). Le set de trois n'est ni l'un ni l'autre.
    const trouves = await page.locator(".cat-ligne").allInnerTexts();
    verifie(trouves.length === 3 && trouves.some((x) => x.includes("Valise cabine business")) && !trouves.some((x) => x.includes("Set de 3")),
      `la recherche trouve la valise cabine, et celles qui ont une version cabine (${trouves.length})`);
  });

  await etape("des gestes groupés au catalogue : cocher, retirer de la vitrine, annuler", async () => {
    await page.goto(`${C}/gestion/maymar/produits`, { waitUntil: "networkidle" });
    const cases = page.locator('input[form="lot-catalogue"][name="p"]');
    verifie(await page.locator(".cl-barre").isHidden(), "rien de coché : pas de barre de gestes");
    await clic(page, cases.nth(0));
    await page.keyboard.down("Shift"); await clic(page, cases.nth(1)); await page.keyboard.up("Shift");
    verifie((await page.locator(".cl-barre").innerText()).includes("2 produits cochés"), "deux cochés : la barre le dit");
    await capture(page, "gestion-catalogue-lot");
    await envoie(page.locator(".cl-barre").getByRole("button", { name: "Brouillon" }));
    await page.waitForURL(/ok=/);
    verifie((await page.locator(".cl-message").innerText()).includes("2 produits retirés de la vitrine"), "les deux sont retirés de la vitrine");
    verifie((await page.locator(".onglets").innerText()).includes("Brouillons\n2") || (await page.locator(".onglets a", { hasText: "Brouillons" }).innerText()).includes("2"), "l'onglet « Brouillons » en compte deux");
    await envoie(page.locator(".cl-message").getByRole("button", { name: "Annuler" }));
    await page.waitForURL(/ok=Annul/);
    verifie((await page.locator(".message-succes").innerText()).includes("Annulé : 2 produits revenus comme avant"), "le geste s'annule : ils reviennent en vitrine");
    // Les prix des produits cochés : « Prix en série » sur eux seuls.
    await clic(page, page.locator('input[form="lot-catalogue"][name="p"]').first());
    await clic(page, page.locator(".cl-barre").getByRole("button", { name: /^Plus/ }));
    await envoie(page.getByRole("menuitem", { name: /Changer les prix/ }));
    await page.waitForURL(/\/produits\/prix\?produits=/);
    verifie((await page.locator(".ps-choisis").innerText()).includes("1 produit choisi dans le catalogue"), "« Prix en série » ne prend que le produit coché");
  });

  let stockAvant = 0;
  await etape("recevoir un arrivage", async () => {
    await fiche("Valise rigide ABS 4 roues");
    await onglet(page, "Prix et stock");
    const premiere = page.locator(".var").first();
    stockAvant = Number((await premiere.locator(".var-tete").innerText()).match(/(\d+) en stock|Stock bas · (\d+)/)?.slice(1).find(Boolean) ?? 0);
    await capture(page, "gestion-produit", true);
    await clic(page, premiere.locator("summary", { hasText: "Mouvement de stock" }));
    await clic(page, premiere.locator("input[name=quantite]"));
    await tape(page, "5");
    await clic(page, premiere.locator("input[name=commentaire]"));
    await tape(page, "Arrivage fournisseur");
    await envoie(premiere.getByRole("button", { name: "Valider" }));
    verifie((await ok()).includes(`Réception de 5 pièces enregistrée : ${stockAvant + 5} en stock`), `« ${await ok()} »`);
    verifie((await page.locator(".mvt").first().innerText()).includes("+5") && (await page.locator(".mvt").first().innerText()).includes("Arrivage fournisseur"),
      "le mouvement entre à l'historique, avec son commentaire");
  });

  await etape("inventaire et casse", async () => {
    const premiere = page.locator(".var").first();
    await clic(page, premiere.locator("summary", { hasText: "Mouvement de stock" }));
    await clic(page, premiere.getByLabel("Casse"));
    await clic(page, premiere.locator("input[name=quantite]"));
    await tape(page, "999");
    await envoie(premiere.getByRole("button", { name: "Valider" }));
    verifie((await page.getByRole("alert").innerText()).includes("Il ne reste que"), "une casse plus grande que le stock est refusée");
    verifie(await page.locator(".var").first().locator(".var-pli").evaluate((d) => d.open), "le mouvement de stock reste ouvert, pour corriger");
    verifie(await page.locator(".var").first().locator("input[name=quantite]").inputValue() === "999", "la quantité refusée reste dans le champ, à corriger");
    await clic(page, page.locator(".var").first().getByLabel("Inventaire"));
    await clic(page, page.locator(".var").first().locator("input[name=quantite]"));
    await page.keyboard.press("Control+A");
    await tape(page, "4");
    await envoie(page.locator(".var").first().getByRole("button", { name: "Valider" }));
    // (on compte l'étagère : des pièces promises à une commande en cours y sont encore, plus à vendre)
    verifie(/Inventaire enregistré : 4 (en stock|sur l'étagère)/.test(await ok()), `l'inventaire ramène le stock au compté (« ${await ok()} »)`);
  });

  await etape("une perte, sous son nom au journal ; tout le stock en un écran", async () => {
    const fiche = page.url().split(/[?#]/)[0];
    const premiere = page.locator(".var").first();
    if (!(await premiere.locator(".var-pli").evaluate((d) => d.open))) await clic(page, premiere.locator("summary", { hasText: "Mouvement de stock" }));
    verifie(!(await premiere.locator(".var-autre").isVisible()), "le choix du mouvement reste caché tant qu'on n'a pas choisi « Autre… »");
    await clic(page, premiere.getByLabel("Autre…"));
    verifie((await premiere.locator(".var-autre option").count()) === 5, "« Autre… » : un retour de client, une perte, un défaut, un retour au fournisseur, un échantillon");
    await premiere.locator(".var-autre select").selectOption("perte");
    await clic(page, premiere.locator("input[name=quantite]"));
    await page.keyboard.press("Control+A");
    await tape(page, "1");
    await envoie(premiere.getByRole("button", { name: "Valider" }));
    verifie((await ok()).includes("Perte de 1 pièce enregistrée"), `la perte est enregistrée (« ${await ok()} »)`);
    await page.goto(`${C}/gestion/maymar/stock/journal?motif=perte`, { waitUntil: "networkidle" });
    verifie((await page.locator(".jr-ligne").first().innerText()).includes("Perte ou vol"), "le journal la nomme « Perte ou vol », pas « Casse »");
    verifie(/\d+ mouvements?/.test((await page.locator(".pagination-compte").innerText()).replace(/\s+/g, " ")), "et dit combien de mouvements il compte, comme les autres listes du backoffice");
    // Tout le stock : article par article, à vendre et promis ; la recherche et les filtres.
    await page.goto(`${C}/gestion/maymar/stock`, { waitUntil: "networkidle" });
    // Le chiffre de la carte sombre se lit (il a été noir sur noir : le lien éteignait la couleur de la carte).
    const lisible = await page.locator(".tb-chiffre-fort .tb-valeur").evaluate((e) => getComputedStyle(e).color !== getComputedStyle(e.closest(".tb-chiffre-fort")).backgroundColor);
    verifie(lisible && /^\d/.test(await page.locator(".tb-chiffre-fort .tb-valeur").innerText()), "le nombre de pièces en stock se lit sur sa carte sombre");
    verifie((await page.locator(".st-nav [aria-current]").innerText()).trim() === "Vue d'ensemble" && await page.locator(".st-nav a").count() >= 5,
      `les écrans du stock en onglets : ${(await page.locator(".st-nav").innerText()).replace(/\s+/g, " ")}`);
    await clic(page, page.getByRole("link", { name: /Tout le stock/ }).first());
    await page.waitForURL(/\/stock\/etat/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".es-article").count()) > 0 && /pièces? à vendre/.test(await page.locator(".jr-bilan").innerText()),
      `« Tout le stock » : ${(await page.locator(".jr-bilan").innerText()).replace(/\s+/g, " ")}`);
    await clic(page, page.getByRole("link", { name: "En rupture", exact: true }));
    // (la liste filtrée, pas l'écran d'avant : on attend l'adresse du filtre avant de lire)
    await page.waitForURL(/filtre=rupture/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".es-etat[aria-current]").innerText()) === "En rupture"
      && (await page.locator(".es-article").count()) === (await page.locator(".es-article:has(.es-case[data-etat=rupture]), .es-article:not(:has(.es-cases))").count()),
      "le filtre « En rupture » ne garde que les articles qui ont une rupture");
    await capture(page, "gestion-tout-le-stock");
    // La pièce est retrouvée : elle rentre comme le retour d'un client (le stock des étapes suivantes reste celui d'avant).
    await page.goto(fiche, { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    const encore = page.locator(".var").first();
    await clic(page, encore.locator("summary", { hasText: "Mouvement de stock" }));
    await clic(page, encore.getByLabel("Autre…"));
    await encore.locator(".var-autre select").selectOption("retour_client");
    await clic(page, encore.locator("input[name=quantite]"));
    await tape(page, "1");
    await envoie(encore.getByRole("button", { name: "Valider" }));
    verifie((await ok()).includes("Retour d'un client : 1 pièce remise en vente"), `un retour de client rentre la pièce (« ${await ok()} »)`);
  });

  await etape("plusieurs lieux de stock : le réglage, deux lieux, un transfert, le réassort en série — puis retour à un seul stock", async () => {
    const fiche = page.url().split(/[?#]/)[0];
    const commandes = page.locator("section:has(#t-stock)");
    // Coupé au départ : la page Stock ne parle pas de lieux, la fiche non plus.
    await page.goto(`${C}/gestion/maymar/stock`, { waitUntil: "networkidle" });
    verifie(await page.getByRole("link", { name: "Lieux", exact: true }).count() === 0, "réglage coupé : la page Stock ne parle pas de lieux");
    await page.goto(`${C}/gestion/maymar/stock/lieux`, { waitUntil: "networkidle" });
    verifie((await page.locator(".vide").innerText()).includes("Un seul stock aujourd'hui"), "la page des lieux dit « Un seul stock aujourd'hui » et mène au réglage");
    await clic(page, page.locator(".vide").getByRole("link", { name: "Ouvrir les réglages" }));
    await page.waitForURL(/\/reglages\/stock/);
    await page.waitForLoadState("networkidle");
    await clic(page, commandes.getByText("Plusieurs lieux (dépôt, magasin, réserve)"));
    await envoie(commandes.getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("Réglages enregistrés"), `le réglage s'allume (« ${await ok()} »)`);
    // Le premier lieu reçoit tout le stock présent ; il sert les commandes et reçoit les arrivages.
    await page.goto(`${C}/gestion/maymar/stock`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("link", { name: "Lieux", exact: true }));
    await page.waitForURL(/\/stock\/lieux/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator("main").innerText()).includes("toutes vos pièces y seront rangées"), "aucun lieu encore : la page dit que le premier reçoit tout le stock");
    for (const nom of ["Magasin", "Dépôt"]) {
      await clic(page, page.locator(".lx-nouveau input[name=nom]"));
      await tape(page, nom);
      await envoie(page.locator(".lx-nouveau").getByRole("button", { name: /Ajouter le lieu|Créer le lieu/ }));
      verifie((await ok()).includes(`« ${nom} » est créé`), `« ${nom} » est créé (« ${await ok()} »)`);
    }
    const lignes = (await page.locator(".lx-lieu").allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
    verifie(lignes.length === 2 && /Sert les commandes/.test(lignes[0]) && /Reçoit les arrivages/.test(lignes[0]) && !/^Magasin 0 pièce/.test(lignes[0]) && /0 pièce à vendre/.test(lignes[1]),
      `le premier lieu a tout le stock et les deux rôles, le second est vide (${lignes.map((x) => x.slice(0, 60)).join(" | ")})`);
    await capture(page, "gestion-lieux-de-stock");
    // Sur la fiche : où sont les pièces, et le transfert.
    await page.goto(fiche, { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    const premiere = page.locator(".var").first();
    const repartition = async () => (await page.locator(".var").first().locator(".var-lieux").innerText()).replace(/\s+/g, " ");
    // (3 à vendre : la quatrième pièce de l'étagère est promise à une commande en cours)
    verifie(/Magasin 3 Dépôt 0/.test(await repartition()), `la fiche dit où sont les pièces à vendre (${await repartition()})`);
    verifie((await premiere.getByRole("link", { name: "Gérer les lieux" }).getAttribute("href"))?.endsWith("/stock/lieux"),
      "à côté des lieux, « Gérer les lieux » mène à l'écran où on les règle");
    // Choisir le type d'un mouvement n'est pas encore une saisie : pas de rappel « pas encore enregistré ».
    await clic(page, premiere.locator("summary", { hasText: "Mouvement de stock" }));
    await clic(page, premiere.locator(".var-stock .segments label", { hasText: "Inventaire" }));
    verifie(await premiere.locator(".var-stock").getByLabel("Lieu").isVisible() && await page.locator(".fo-rappel").count() === 0,
      "le mouvement nomme ses champs (Lieu, Quantité) ; choisir « Inventaire » ne dit pas « modifié »");
    await clic(page, premiere.locator("summary", { hasText: "Mouvement de stock" }));
    await clic(page, premiere.locator("summary", { hasText: "Transférer" }));
    await clic(page, premiere.locator(".var-transfert input[name=quantite]"));
    await tape(page, "2");
    await envoie(premiere.locator(".var-transfert").getByRole("button", { name: "Transférer" }));
    verifie((await ok()).includes("2 pièces transférées : il en reste 1 à « Magasin », 2 à « Dépôt »"), `le transfert est fait, et dit (« ${await ok()} »)`);
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    verifie(/Magasin 1 Dépôt 2/.test(await repartition()) && (await page.locator(".var").first().locator(".var-qte b").first().innerText()) === "3",
      `la fiche montre la nouvelle répartition, le stock à vendre n'a pas bougé (${await repartition()})`);
    // On ne transfère pas ce qu'un lieu n'a pas.
    await clic(page, page.locator(".var").first().locator("summary", { hasText: "Transférer" }));
    await page.locator(".var").first().locator(".var-transfert select[name=de]").selectOption({ index: 0 });
    await page.locator(".var").first().locator(".var-transfert select[name=vers]").selectOption({ index: 1 });
    await clic(page, page.locator(".var").first().locator(".var-transfert input[name=quantite]"));
    await tape(page, "5");
    await envoie(page.locator(".var").first().locator(".var-transfert").getByRole("button", { name: "Transférer" }));
    const refus = await page.getByRole("alert").first().innerText().catch(() => "");
    verifie(/« Magasin » n'a qu'une pièce à vendre de cet article/.test(refus), `cinq pièces d'un lieu qui n'en a qu'une : refusé, avec le nombre (« ${refus.slice(0, 90)} »)`);
    // Le journal nomme le lieu ; un transfert n'est ni une entrée ni une sortie.
    await page.goto(`${C}/gestion/maymar/stock/journal?motif=transfert`, { waitUntil: "networkidle" });
    const journalLieux = (await page.locator(".jr-ligne").allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
    verifie(journalLieux.length === 2 && journalLieux.some((x) => /^\+2 Transfert entre lieux · Depuis Magasin/.test(x) && x.includes("Dépôt"))
      && journalLieux.some((x) => /^[−-]2 Transfert entre lieux · Vers Dépôt/.test(x)),
      `le journal garde le transfert en deux lignes, chacune dans son lieu (${journalLieux.map((x) => x.slice(0, 50)).join(" | ")})`);
    // Le réassort en série : « Transférer des pièces » part du dépôt, liste ce qu'il contient, et tout revient au magasin en un envoi.
    await page.goto(`${C}/gestion/maymar/stock/lieux`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("link", { name: "Transférer des pièces" }));
    await page.waitForURL(/\/stock\/transfert/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".tr-de [aria-current]").innerText()).replace(/\s+/g, " ") === "Dépôt 2" && await page.locator(".tr-case").count() === 1,
      `le transfert en série part du dépôt, et ne liste que ce qu'il contient (${(await page.locator(".tr-de").innerText()).replace(/\s+/g, " ")})`);
    await clic(page, page.locator(".tr-case input").first());
    await tape(page, "5");
    verifie(await page.getByRole("button", { name: /^Transférer/ }).isDisabled() && /dépasse ce que « Dépôt » contient/.test(await page.locator(".tr-bas").innerText()),
      "plus que le dépôt ne contient : le bouton s'éteint, le pied dit pourquoi");
    await clic(page, page.locator(".inv-groupe").first().getByRole("button", { name: "Tout", exact: true }));
    verifie((await page.locator(".tr-case input").first().inputValue()) === "2" && (await page.getByRole("button", { name: /^Transférer/ }).innerText()).includes("Transférer 2 pièces"),
      "« Tout » prend ce que le lieu a du modèle ; le bouton dit le nombre");
    await capture(page, "gestion-transfert-en-serie");
    await envoie(page.getByRole("button", { name: /^Transférer 2 pièces/ }));
    verifie((await ok()).includes("2 pièces (1 version) transférées de « Dépôt » vers « Magasin »"), `le lot est transféré (« ${await ok()} »)`);
    verifie((await page.locator(".vide").innerText().catch(() => "")).includes("« Dépôt » est vide") && (await page.locator(".tr-de").innerText()).replace(/\s+/g, " ").includes("Dépôt 0"),
      "le dépôt est vide : la page le dit, et propose un autre lieu de départ");
    await page.goto(`${C}/gestion/maymar/reglages/stock`, { waitUntil: "networkidle" });
    await clic(page, commandes.getByText("Un seul stock", { exact: true }));
    await envoie(commandes.getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("Réglages enregistrés"), "le réglage se coupe");
    await page.goto(fiche, { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    verifie(await page.locator(".var-lieux").count() === 0 && await page.locator(".var summary", { hasText: "Transférer" }).count() === 0,
      "réglage coupé : la fiche ne parle plus de lieux, rien n'a changé pour le stock");
  });

  await etape("changer un prix", async () => {
    const champ = page.locator(".var").first().locator("input[name=prix]");
    await champ.fill("");
    await clic(page, champ);
    await tape(page, "199,000");
    await envoie(page.locator(".var").first().getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("199,000 TND"), "le nouveau prix est enregistré");
    verifie((await page.locator(".var").first().locator("input[name=prix]").inputValue()) === "199,000", "et affiché");
  });

  await etape("un prix barré que la vitrine ne montre pas ; un prix barré trop bas pour toutes", async () => {
    // Maymar n'affiche pas les prix barrés (réglage coupé par défaut) : la fiche le dit dès qu'on en saisit un.
    const barre = page.locator(".var").first().locator("input[name=prix_barre]");
    await barre.fill("");
    await clic(page, barre);
    await tape(page, "249,000");
    await envoie(page.locator(".var").first().getByRole("button", { name: "Enregistrer" }));
    const avis = page.locator("#barres-masques");
    verifie(await avis.count() === 1 && (await avis.innerText()).includes("le client voit le nouveau prix seul")
      && await avis.getByRole("button", { name: "Les afficher sur la vitrine" }).count() === 1,
      "le prix barré saisi, la fiche dit que la vitrine ne l'affiche pas — et propose de l'afficher");
    // Pour toutes : un prix barré plus bas que le prix est refusé avant d'en toucher aucune, sans nommer une déclinaison.
    if (await page.locator(".var-toutes").count()) {
      await clic(page, page.locator(".var-toutes > summary"));
      await page.locator("#var-toutes input[name=prix]").fill("189,000");
      await page.locator("#barre-toutes").fill("179,000");
      await envoie(page.locator("#var-toutes").getByRole("button", { name: /Appliquer/ }));
      const refus = await page.getByRole("alert").first().innerText().catch(() => "");
      verifie(refus.startsWith("Le prix barré (179,000 TND) doit être supérieur au prix (189,000 TND)"), `pour toutes, le refus dit les deux prix (« ${refus.slice(0, 80)} »)`);
      verifie((await page.locator(".var").first().locator("input[name=prix]").inputValue()) === "199,000", "et rien n'a changé");
    }
    // Retiré : l'avertissement reste tant qu'une autre déclinaison garde un prix barré (la 65 cm noire en a un, de départ).
    await page.locator(".var").first().locator("input[name=prix_barre]").fill("");
    await envoie(page.locator(".var").first().getByRole("button", { name: "Enregistrer" }));
    const encore = await page.locator(".var input[name=prix_barre]").evaluateAll((l) => l.some((i) => i.value.trim() !== ""));
    verifie((await page.locator(".var").first().locator("input[name=prix_barre]").inputValue()) === ""
      && await page.locator("#barres-masques").count() === (encore ? 1 : 0),
      `le prix barré retiré ; l'avertissement ${encore ? "reste pour l'autre déclinaison qui en a un" : "aussi"}`);
  });

  await etape("ajouter une couleur, dans une seule taille", async () => {
    await onglet(page, "Prix et stock");
    await clic(page, page.locator("summary:has(#t-ajouter)"));
    const bloc = page.locator("details:has(#t-ajouter)");
    // Les valeurs du produit sont déjà cochées ; on décoche les tailles qu'on ne veut pas, on tape la nouvelle couleur.
    const tailles = bloc.locator("fieldset.ad-axe", { has: page.locator("legend", { hasText: "Taille" }) });
    verifie(await tailles.locator("[aria-pressed=true]").count() >= 2, "les tailles du produit sont déjà cochées");
    for (const t of await tailles.locator("[aria-pressed=true]").allInnerTexts()) {
      if (!t.includes("Cabine")) await clic(page, tailles.getByRole("button", { name: t.trim(), exact: true }));
    }
    const couleurs = bloc.locator("fieldset.ad-axe", { has: page.locator("legend", { hasText: "Couleur" }) });
    await clic(page, couleurs.locator(".decl-saisie"));
    await tape(page, "Vert sauge");
    await page.keyboard.press("Enter");
    verifie((await bloc.locator(".ad-apercu").innerText()).includes("1 version à créer"), `l'aperçu : « ${(await bloc.locator(".ad-apercu").innerText()).replace(/\s+/g, " ")} »`);
    await envoie(bloc.getByRole("button", { name: "Ajouter cette version" }));
    verifie((await ok()).includes("Version ajoutée"), `« ${await ok()} »`);
    verifie((await page.locator(".var", { hasText: "Vert sauge" }).innerText()).includes("Épuisée"), "la nouvelle couleur arrive sans stock");
  });

  let nouveau = "";
  await etape("tout un arrivage en une fois : Catalogue → Réception", async () => {
    await page.goto(`${C}/gestion/maymar/produits`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("link", { name: "Réception" }));
    await page.waitForURL(/produits\/reception$/);
    await page.waitForLoadState("networkidle");
    verifie(await page.locator(".rc-produit").count() === 4, `les quatre valises, leurs déclinaisons en vente (${await page.locator(".rc-quantite").count()})`);
    await clic(page, page.locator(".rc-filtre input"));
    await tape(page, "business");
    const visibles = page.locator(".rc-produit:not([hidden])");
    verifie(await visibles.count() === 1, "le filtre va droit à la valise cabine business");
    const lignes = visibles.locator(".rc-ligne");
    const avant = await Promise.all([0, 1].map(async (i) => Number((await lignes.nth(i).locator(".rc-stock").innerText()).match(/(\d+) en stock/)[1])));
    await clic(page, lignes.nth(0).locator(".rc-quantite"));
    await tape(page, "10");
    await page.keyboard.press("Enter");
    verifie((await page.evaluate(() => document.activeElement?.id)) === (await lignes.nth(1).locator(".rc-quantite").getAttribute("id")),
      "Entrée passe à la déclinaison suivante (sans envoyer)");
    await tape(page, "6");
    verifie((await lignes.nth(0).locator(".rc-stock").innerText()).includes(`→ ${avant[0] + 10}`), "le nouveau stock s'affiche avant l'envoi");
    verifie((await page.locator(".rc-total").innerText()).includes("16 pièces sur 2 versions"), "le total de l'arrivage suit la saisie");
    await clic(page, page.locator(".rc-note"));
    await tape(page, "BL 2026-114");
    await capture(page, "gestion-reception");
    await envoie(page.getByRole("button", { name: "Enregistrer la réception" }));
    verifie((await ok()).includes("16 pièces sur 2 versions"), `« ${await ok()} »`);
    // Sans rechargement : le filtre reste posé, sur la valise qu'on vient de recevoir.
    verifie(await page.locator(".rc-filtre input").inputValue() === "business" && await visibles.count() === 1, "le filtre reste : la valise business, toujours sous les yeux");
    const apres = await Promise.all([0, 1].map(async (i) => Number((await lignes.nth(i).locator(".rc-stock").innerText()).match(/(\d+) en stock/)[1])));
    verifie(apres[0] === avant[0] + 10 && apres[1] === avant[1] + 6, `les deux stocks ont monté (${avant.join(", ")} → ${apres.join(", ")})`);
    const restes = await page.locator(".rc-quantite").evaluateAll((champs) => champs.filter((c) => c.value !== "").length);
    verifie(restes === 0 && (await page.locator(".rc-total").innerText()).includes("Tapez les quantités reçues")
      && await page.getByRole("button", { name: "Enregistrer la réception" }).isDisabled(),
      `les quantités se vident : rien ne peut partir deux fois (${restes} champ(s) rempli(s))`);
    verifie(await page.locator(".rc-note").inputValue() === "", "la note du bon de livraison aussi");
    await capture(page, "gestion-reception-enregistree");
  });

  await etape("un code-barres inconnu, rattaché pendant l'arrivage", async () => {
    await page.goto(`${C}/gestion/maymar/produits?q=3219110456789`, { waitUntil: "networkidle" });
    verifie((await page.locator(".message", { hasText: "aucune fiche" }).count()) === 1, "la recherche du catalogue dit qu'aucune fiche ne porte ce code, et propose de le rattacher");
    await clic(page, page.getByRole("link", { name: "Le rattacher à un article" }));
    await page.waitForURL(/produits\/reception\?code=3219110456789/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".rc-inconnu").innerText()).includes("n'est encore sur aucune fiche"), "la réception s'ouvre sur ce code à rattacher");
    await clic(page, page.getByRole("button", { name: "Ne pas le rattacher" }));
    // La douchette : le code tapé, puis Entrée.
    const champ = page.locator(".rc-filtre input");
    await clic(page, champ);
    await tape(page, "3219110456789");
    await page.keyboard.press("Enter");
    verifie((await page.locator(".rc-inconnu").innerText()).includes("et la pièce comptée"), "lu pendant l'arrivage : le bandeau propose de le rattacher, et de compter la pièce");
    await clic(page, champ);
    await tape(page, "business");
    // La ligne est tenue par sa déclinaison : le filtre vidé, « la première ligne visible » en est une autre.
    const premiere = page.locator(".rc-produit:not([hidden]) .rc-ligne").first();
    const idQuantite = await premiere.locator(".rc-quantite").getAttribute("id");
    const ligne = page.locator(".rc-ligne").filter({ has: page.locator(`[id="${idQuantite}"]`) });
    await clic(page, ligne.getByRole("button", { name: /C'est lui/ }));
    verifie(await attend(async () => (await ligne.locator(".rc-quantite").inputValue()) === "1", 8000), "« C'est lui » : la pièce est comptée sur sa ligne");
    verifie(await attend(async () => (await page.locator(".rc-lu").innerText().catch(() => "")).includes("1 reçue"), 4000), "et le message le dit (1 reçue)");
    await clic(page, champ);
    await page.keyboard.press("Control+a");
    await tape(page, "3219110456789");
    await page.keyboard.press("Enter");
    verifie(await attend(async () => (await ligne.locator(".rc-quantite").inputValue()) === "2", 5000), "relu : une pièce de plus, le code est désormais connu");
    await capture(page, "gestion-reception-code-rattache");
    // Rien n'est reçu pour de bon (les stocks des étapes suivantes restent ceux du jeu de démo) : la ligne est vidée.
    await clic(page, ligne.locator(".rc-quantite"));
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
    await page.goto(`${C}/gestion/maymar/produits?q=3219110456789`, { waitUntil: "networkidle" });
    verifie(/\/produits\/[0-9a-f-]{36}#var-/.test(page.url()), `le code est sur la fiche : la recherche y mène droit (${page.url().split("/gestion/maymar")[1]})`);
    // Sur la fiche, onglet « Prix et stock » : le champ de la déclinaison et son bouton « Scanner ».
    // Le navigateur d'essai n'a pas de caméra : le code se tape dans la feuille, comme le ferait une douchette.
    const declinaison = page.locator(`[id="${page.url().split("#")[1]}"]`);
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    verifie(await attend(async () => (await declinaison.locator(".var-code input").inputValue().catch(() => "")) === "3219110456789", 5000), "la déclinaison montre son code, dans l'onglet « Prix et stock »");
    await clic(page, declinaison.getByRole("button", { name: "Scanner" }));
    await clic(page, page.locator("dialog.sc-scan[open]").getByPlaceholder("Ou tapez le code"));
    await tape(page, "3700000000017");
    await page.keyboard.press("Enter");
    await page.waitForURL(/[?&]ok=/, { timeout: 15000 });
    await page.waitForLoadState("networkidle");
    verifie((await declinaison.locator(".var-code input").inputValue()) === "3700000000017", "« Scanner » sur la fiche : le code lu remplace l'ancien et s'enregistre seul");
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    await capture(page, "gestion-fiche-code-scanne");
  });

  await etape("un produit créé avec son code-barres scanné, puis supprimé", async () => {
    await page.goto(`${C}/gestion/maymar/produits/nouveau`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#nom"));
    await tape(page, "Cadenas d'essai");
    await clic(page, page.locator("#prix"));
    await tape(page, "9");
    await clic(page, page.locator(".np-plus > summary"));
    // Le navigateur d'essai n'a pas de caméra : le code se tape dans la feuille, comme le ferait une douchette.
    await clic(page, page.locator(".var-code").getByRole("button", { name: "Scanner" }));
    await clic(page, page.locator("dialog.sc-scan[open]").getByPlaceholder("Ou tapez le code"));
    await tape(page, "6191234500016");
    await page.keyboard.press("Enter");
    verifie(await attend(async () => (await page.locator("#code_barres").inputValue()) === "6191234500016", 5000) && /produits\/nouveau$/.test(page.url()),
      "nouveau produit : le code scanné se pose dans le champ, rien n'est envoyé");
    await clic(page, page.getByRole("button", { name: "Créer le produit" }));
    await page.waitForURL(/produits\/[0-9a-f-]{36}/, { timeout: 20000 });
    await page.waitForLoadState("networkidle");
    const fiche = page.url().split(/[?#]/)[0];
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    verifie(await attend(async () => (await page.locator(".var-code input[name=code_barres]").first().inputValue().catch(() => "")) === "6191234500016", 5000),
      "le produit naît avec son code-barres");
    // Supprimer : la carte dit ce qui part, la confirmation nomme le produit, « Annuler » ne fait rien.
    const carte = page.locator(".fo-supprimer");
    verifie((await carte.innerText()).includes("Il quitte le catalogue pour de bon"), `la carte « Supprimer ce produit » dit ce qui part (« ${(await carte.innerText()).replace(/\s+/g, " ").slice(0, 90)} »)`);
    await clic(page, carte.getByRole("button", { name: /Supprimer le produit/ }));
    const confirmation = page.locator("#supprimer-produit");
    verifie((await confirmation.innerText()).includes("Cadenas d'essai"), "la confirmation nomme le produit");
    await capture(page, "gestion-supprimer-produit");
    await clic(page, confirmation.getByRole("button", { name: "Annuler" }));
    verifie(!(await confirmation.isVisible()) && page.url().startsWith(fiche), "« Annuler » referme sans rien supprimer");
    await clic(page, carte.getByRole("button", { name: /Supprimer le produit/ }));
    await clic(page, confirmation.getByRole("button", { name: "Supprimer définitivement" }));
    await page.waitForURL(/\/produits\?ok=/, { timeout: 20000 });
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".message-succes").innerText()).includes("« Cadenas d'essai » est supprimé"), "supprimé : retour au catalogue, le message le dit");
    // (demandée hors de la page : un 404 voulu n'est pas un défaut du parcours)
    verifie((await litBrut(page.context(), new URL(fiche).pathname)) === 404, "sa fiche n'existe plus");
  });

  // Demandé par Skander (04/12) : un produit à déclinaison unique en reçoit d'autres, sur la même fiche — en
  // touchant dans la bibliothèque ; puis on corrige, on change l'ordre, on renomme.
  await etape("une déclinaison unique en reçoit d'autres ; corriger, monter, renommer", async () => {
    await page.goto(`${C}/gestion/maymar/produits/nouveau`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#nom"));
    await tape(page, "Sangle d'essai");
    await clic(page, page.locator("#prix"));
    await tape(page, "15");
    await clic(page, page.getByRole("button", { name: "Créer le produit" }));
    await page.waitForURL(/produits\/[0-9a-f-]{36}/, { timeout: 20000 });
    await page.waitForLoadState("networkidle");
    await onglet(page, "Prix et stock");
    verifie(await page.locator(".var").count() === 1 && (await page.locator(".var-nom").first().innerText()).includes("Taille ou modèle unique"), "le produit naît seul de son genre");
    await clic(page, page.locator("summary:has(#t-ajouter)"));
    const bloc = page.locator("details:has(#t-ajouter)");
    verifie((await bloc.locator(".ad-apercu").innerText()).includes("Touchez ce qui change"), "d'abord : « Qu'est-ce qui change ? »");
    await clic(page, bloc.getByRole("button", { name: /^\s*Couleur$/ }));
    await clic(page, bloc.getByRole("radio", { name: "Noir" }));
    await clic(page, bloc.locator(".ad-nouvel").getByRole("button", { name: "Rouge", exact: true }));
    await clic(page, bloc.locator(".ad-nouvel").getByRole("button", { name: "Bleu", exact: true }));
    verifie((await bloc.locator(".ad-apercu").innerText()).includes("2 versions à créer"), `trois touches : « ${(await bloc.locator(".ad-apercu").innerText()).replace(/\s+/g, " ")} »`);
    await capture(page, "gestion-premiere-declinaison", true);
    await envoie(bloc.getByRole("button", { name: "Ajouter les 2 versions" }));
    verifie((await ok()).includes("2 versions ajoutées"), `« ${await ok()} »`);
    const noms = (await page.locator(".var-nom").allInnerTexts()).map((x) => x.trim());
    verifie(noms.join(",") === "Noir,Rouge,Bleu", `trois déclinaisons nommées : ${noms.join(", ")}`);

    // Corriger une valeur et sa référence.
    const rouge = page.locator(".var", { hasText: "Rouge" });
    await clic(page, rouge.locator("summary", { hasText: "Corriger" }));
    await rouge.locator("input[name='axe.couleur']").fill("Rouge vif");
    await rouge.locator("input[name=sku]").fill("sangle-rouge");
    await envoie(rouge.getByRole("button", { name: "Enregistrer" }).last());
    verifie((await ok()).includes("Corrigé") && (await page.locator(".var", { hasText: "Rouge vif" }).innerText()).includes("SANGLE-ROUGE"),
      "corrigée : « Rouge vif », référence SANGLE-ROUGE");

    // L'ordre : Bleu monte d'une place.
    await envoie(page.getByRole("button", { name: "Monter Bleu" }));
    verifie((await page.locator(".var-nom").allInnerTexts()).map((x) => x.trim()).join(",") === "Noir,Bleu,Rouge vif", "Bleu monte d'une place");

    // Renommer l'axe et une valeur, partout.
    await clic(page, page.locator("#t-noms > summary"));
    const noms2 = page.locator("#t-noms form").first();
    await noms2.locator("input[name=label]").fill("Coloris");
    await noms2.locator("input[name='val.Noir']").fill("Noir mat");
    await envoie(noms2.getByRole("button", { name: "Renommer" }));
    verifie((await ok()).includes("« Coloris »") && (await page.locator(".var-nom").first().innerText()).includes("Noir mat"), "« Coloris », et « Noir mat » partout");

    // Rendu au catalogue tel qu'il était : le produit d'essai s'en va.
    await clic(page, page.locator(".fo-supprimer").getByRole("button", { name: /Supprimer le produit/ }));
    await clic(page, page.locator("#supprimer-produit").getByRole("button", { name: "Supprimer définitivement" }));
    await page.waitForURL(/\/produits\?ok=/, { timeout: 20000 });
  });

  await etape("une taille créée par erreur se supprime ; jamais la dernière", async () => {
    await page.goto(`${C}/gestion/maymar/produits/nouveau`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#nom"));
    await tape(page, "Gourde d'essai");
    await clic(page, page.locator("#prix"));
    await tape(page, "25");
    await clic(page, page.locator("fieldset.decl").getByRole("button", { name: "Taille", exact: true }));
    await clic(page, page.locator("#axe-val-0"));
    await tape(page, "S, M, XXL");
    await envoie(page.getByRole("button", { name: "Créer le produit" }));
    await page.waitForURL(/\/produits\/[0-9a-f-]{36}\?ok=/);
    const fiche = page.url().split(/[?#]/)[0];
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    // Deux tailles modifiées : un seul « Enregistrer » pour les deux, sans que le navigateur demande s'il faut perdre l'autre.
    let fenetre = null;
    const ecoute = (d) => { fenetre = d.message() || d.type(); d.accept(); };
    page.on("dialog", ecoute);
    const alerte = (i) => page.locator(".var").nth(i).locator("input[name=seuil]");
    await alerte(0).fill("4");
    verifie(await page.locator(".var-tout[data-visible]").count() === 0, "une seule déclinaison modifiée : son bouton suffit, pas de bandeau");
    await alerte(1).fill("5");
    verifie(await attend(async () => (await page.locator(".var-tout").innerText()).includes("2 versions modifiées")) && !(await page.locator(".fo-rappel").isVisible()),
      "deux modifiées : le bandeau « Enregistrer les 2 » paraît, le rappel flottant se tait");
    await envoie(page.locator(".var-tout").getByRole("button", { name: /Enregistrer les 2/ }));
    page.off("dialog", ecoute);
    verifie((await ok()).includes("2 versions enregistrées") && fenetre === null, `les deux sont enregistrées d'un geste (« ${await ok()} »${fenetre ? `, fenêtre : ${fenetre}` : ""})`);
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    verifie((await alerte(0).inputValue()) === "4" && (await alerte(1).inputValue()) === "5", "leurs deux alertes de stock sont gardées");
    const xxl = page.locator(".var", { has: page.locator(".var-nom", { hasText: /^XXL$/ }) });
    await clic(page, xxl.getByRole("button", { name: "Supprimer", exact: true }));
    const demande = xxl.getByRole("dialog");
    const dit = (await demande.innerText()).replace(/\s+/g, " ");
    verifie(await demande.isVisible() && dit.includes("Supprimer « XXL » ?") && dit.includes("décochez « En vente »"),
      "supprimer une déclinaison demande d'abord, et rappelle qu'on peut seulement ne plus la vendre");
    await capture(page, "gestion-supprimer-declinaison");
    await envoie(demande.getByRole("button", { name: "Oui, la supprimer" }));
    verifie((await ok()).includes("« XXL » est supprimée"), `la taille en trop est supprimée (« ${await ok()} »)`);
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    verifie((await page.locator(".var-nom").allInnerTexts()).join(" ") === "S M", `il reste S et M (${(await page.locator(".var-nom").allInnerTexts()).join(", ")})`);
    // La dernière déclinaison d'un produit ne se supprime pas : la base le refuse, même postée à la main.
    const m = await page.locator(".var", { has: page.locator(".var-nom", { hasText: /^M$/ }) }).getAttribute("id");
    await clic(page, page.locator(".var", { has: page.locator(".var-nom", { hasText: /^S$/ }) }).getByRole("button", { name: "Supprimer", exact: true }));
    await envoie(page.locator(".var", { has: page.locator(".var-nom", { hasText: /^S$/ }) }).getByRole("button", { name: "Oui, la supprimer" }));
    await page.getByRole("tab", { name: /Prix et stock/ }).click();
    verifie(await page.locator(".var").count() === 1 && await page.locator(".var-supprimer").count() === 0, "une seule déclinaison : plus de « Supprimer » sur elle");
    const r = await posteBrut(ctx, `${new URL(fiche).pathname}/action`, { action: "supprimer-declinaison", variante_id: (m ?? "").replace("var-", "") });
    verifie(r.status === 303 && decodeURIComponent(r.location.replace(/\+/g, " ")).includes("seule version de ce produit"),
      `postée à la main, la suppression de la dernière est refusée (${r.status})`);
    // Le produit d'essai quitte le catalogue.
    await page.goto(fiche, { waitUntil: "networkidle" });
    await clic(page, page.locator(".fo-supprimer").getByRole("button", { name: /Supprimer le produit/ }));
    await clic(page, page.locator("#supprimer-produit").getByRole("button", { name: "Supprimer définitivement" }));
    await page.waitForURL(/\/produits\?ok=/, { timeout: 20000 });
  });

  await etape("un produit neuf, puis en vitrine", async () => {
    await page.goto(`${C}/gestion/maymar/produits`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("link", { name: "Nouveau produit" }));
    await page.waitForURL(/produits\/nouveau$/);
    await clic(page, page.locator("#nom"));
    await tape(page, "Housse de protection");
    // La photo, le nom, le prix et le rayon ; le reste attend sous « Plus de détails ». Le rayon était replié avec
    // lui : cinquante articles sont partis en vitrine sans rayon, introuvables par le menu (alpha, 28/12).
    verifie(await page.locator("#photo").isVisible() && await page.locator("#categorie").isVisible() && !(await page.locator("#marque").isVisible()), "la photo en premier, le rayon sous les yeux ; la marque, la référence repliées");
    await clic(page, page.locator(".np-plus > summary"));
    await page.locator("#categorie").selectOption({ label: "Valises" }).catch(() => {});
    await clic(page, page.locator("#prix"));
    await tape(page, "39");
    // Les déclinaisons : on touche ce qui change (« Taille »), une série toute prête pose ses pastilles,
    // une pastille se retire d'un geste ; on peut aussi taper ses valeurs (la virgule ferme chacune).
    const declinaisons = page.locator("fieldset.decl");
    await clic(page, declinaisons.getByRole("button", { name: "Taille", exact: true }));
    verifie((await page.locator("#axe-nom-0").inputValue()) === "Taille" && (await page.evaluate(() => document.activeElement?.id)) === "axe-val-0",
      "« Taille » touchée : l'axe est posé, le curseur attend ses valeurs");
    await clic(page, declinaisons.getByRole("button", { name: "XS → XL" }));
    verifie((await declinaisons.locator(".decl-valeur").count()) === 5, "« XS → XL » : cinq pastilles d'un geste");
    for (const v of ["XS", "XL", "S", "M", "L"]) await clic(page, declinaisons.getByRole("button", { name: `Retirer ${v}`, exact: true }));
    verifie((await declinaisons.locator(".decl-valeur").count()) === 0, "toucher une pastille la retire");
    await clic(page, page.locator("#axe-val-0"));
    await tape(page, "S, M, L");
    verifie((await declinaisons.locator(".decl-valeur").count()) === 2 && (await page.locator("#axe-val-0").inputValue()).trim() === "L",
      "tapées : la virgule ferme chaque valeur en pastille, la dernière attend");
    await capture(page, "gestion-nouveau-declinaisons");
    // Une case de stock par taille, celle qu'on tape encore comprise ; « le même partout » les remplit.
    const cases = page.locator(".st-case");
    verifie((await cases.allInnerTexts()).map((x) => x.trim()).join(" ") === "S M L", `une case par taille (${(await cases.allInnerTexts()).join(", ")})`);
    await page.locator("#stock").fill("4");
    await page.locator('[name="stock:S"]').fill("2");
    verifie((await cases.locator("input").evaluateAll((l) => l.map((i) => i.value))).join(" ") === "2 4 4" && (await page.locator(".st").innerText()).includes("10 pièces en tout"),
      "« le même partout » pose 4, le S se corrige à 2 : dix pièces en tout");
    await page.locator("#stock").fill("");
    await capture(page, "gestion-nouveau-produit");
    await envoie(page.getByRole("button", { name: "Créer le produit" }));
    await page.waitForURL(/\/produits\/[0-9a-f-]{36}\?ok=/);
    nouveau = page.url();
    verifie((await ok()).includes("3 tailles"), "créé en brouillon, avec ses trois tailles");
    verifie((await page.locator(".var-sku").allInnerTexts()).join(" ") === "HOUSSE-DE-PROTECTION-S HOUSSE-DE-PROTECTION-M HOUSSE-DE-PROTECTION-L",
      `références proposées : ${(await page.locator(".var-sku").allInnerTexts()).join(", ")}`);
    // Un brouillon n'a rien « en vente » ni rien d'« épuisé » : ses tailles attendent leur réception.
    const resume = (await page.locator(".page-description").first().innerText()).replace(/\s+/g, " ");
    verifie(/3 tailles(?! en vente)/.test(resume), `le brouillon : « 3 tailles », pas « en vente » (${resume})`);
    const pastilles = await page.locator(".var .ui-etat").allInnerTexts();
    verifie(pastilles.length === 3 && pastilles.every((x) => x.includes("À recevoir")), `chaque taille « À recevoir », pas « Épuisée » (${pastilles.join(", ")})`);
    verifie(await page.getByRole("button", { name: "Mettre en vitrine" }).count() === 0, "sans stock, pas de « Mettre en vitrine » en tête");
    // Son premier stock se tape d'un coup, dans les cases de la fiche : l'inventaire fait le mouvement.
    const dire = page.locator(".message-succes").getByRole("link", { name: "Dire combien vous en avez" });
    verifie(await dire.count() === 1, "le message propose de dire combien on en a");
    await clic(page, dire);
    const compte = page.locator("#stock-fiche");
    verifie(await attend(() => compte.isVisible()), "il ouvre l'onglet « Prix et stock », sur les cases du stock");
    for (const [i, q] of ["2", "4", "3"].entries()) await compte.locator(".st-case input:not([type=hidden])").nth(i).fill(q);
    await capture(page, "gestion-stock-fiche");
    await envoie(compte.getByRole("button", { name: "Enregistrer le stock" }));
    verifie((await ok()).includes("9 pièces à vendre"), `2 S, 4 M, 3 L, d'un seul bouton (« ${await ok()} »)`);
    await compte.locator(".st-case input:not([type=hidden])").first().fill("1");
    await envoie(compte.getByRole("button", { name: "Enregistrer le stock" }));
    verifie((await ok()).includes("8 pièces à vendre") && (await page.locator(".var-qte").first().innerText()).startsWith("1"), "le S corrigé à 1 : le chiffre est posé, pas ajouté");
    // Dupliquer, avec le même stock si on le veut.
    await clic(page, page.getByRole("button", { name: "Dupliquer" }));
    await clic(page, page.locator("#dupliquer").getByText(/Avec le même stock/));
    await envoie(page.locator("#dupliquer").getByRole("button", { name: "Créer la copie" }));
    await page.waitForURL((u) => /ok=Copie/.test(u.search), { timeout: 20000 });
    verifie((await ok()).includes("avec 8 pièces en stock"), `la copie naît avec le même stock (« ${await ok()} »)`);
    await clic(page, page.locator(".fo-supprimer").getByRole("button", { name: /Supprimer le produit/ }));
    await clic(page, page.locator("#supprimer-produit").getByRole("button", { name: "Supprimer définitivement" }));
    await page.waitForURL(/\/produits\?ok=/, { timeout: 20000 });
    await page.goto(nouveau, { waitUntil: "networkidle" });
    await onglet(page, "Général");
    await clic(page, page.locator(".choix-carte", { hasText: "En vitrine" }));
    await envoie(page.getByRole("button", { name: "Enregistrer la fiche" }));
    verifie((await ok()).includes("en vitrine"), "puis mis en vitrine");
    verifie((await page.locator("h1").innerText()).includes("En vitrine"), "la fiche le montre");
  });

  /* ---------------- Les photos ---------------- */
  const vignettes = () => page.locator(".ph:not(.ph-ajout)");
  const photoDePhone = (texte, couleur) => page.evaluate(([t, c]) => {
    // Une « photo de téléphone » : 3 000 × 2 250, en JPEG.
    const canvas = document.createElement("canvas");
    canvas.width = 3000; canvas.height = 2250;
    const g = canvas.getContext("2d");
    const d = g.createLinearGradient(0, 0, 3000, 2250);
    d.addColorStop(0, c); d.addColorStop(1, "#1f1f23");
    g.fillStyle = d; g.fillRect(0, 0, 3000, 2250);
    g.fillStyle = "rgba(255,255,255,.85)"; g.font = "bold 260px sans-serif"; g.fillText(t, 220, 1250);
    return canvas.toDataURL("image/jpeg", 0.95).split(",")[1];
  }, [texte, couleur]).then((b64) => Buffer.from(b64, "base64"));

  const cheminsRetires = [];
  await etape("des photos de téléphone, réduites avant l'envoi", async () => {
    await onglet(page, "Photos");
    verifie((await page.locator("#t-photos").locator("xpath=ancestor::section").innerText()).includes("photo à venir"),
      "sans photo, la fiche dit ce que montre la vitrine");
    const face = await photoDePhone("FACE", "#8a6f4d");
    const dos = await photoDePhone("DOS", "#3d5a6c");
    note("INFO  ", `deux photos de 3 000 × 2 250 px : ${Math.round(face.length / 1024)} Ko et ${Math.round(dos.length / 1024)} Ko`);
    await page.locator("#t-photos").scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -96));
    await capture(page, "gestion-photos-vide");
    await Promise.all([
      page.waitForEvent("load", { timeout: 30000 }),
      page.locator(".depot-entree").setInputFiles([
        { name: "IMG_2041.jpg", mimeType: "image/jpeg", buffer: face },
        { name: "IMG_2042.jpg", mimeType: "image/jpeg", buffer: dos },
      ]),
    ]);
    await page.waitForLoadState("networkidle");
    verifie((await ok()).includes("2 photos ajoutées"), `« ${await ok()} »`);
    verifie(await vignettes().count() === 2, "deux vignettes");
    verifie((await vignettes().first().innerText()).includes("Principale"), "la première est la photo principale");
    const chemin = await cheminDe(vignettes().first());
    verifie(/^maymar\/produits\/[0-9a-f-]{36}\/[0-9a-f]{12}-2000\.webp$/.test(chemin), `rangée dans le dossier de la boutique, nommée par sa largeur : ${chemin}`);
    const f = await fichierLocal(chemin);
    const [l, h] = f.status === 200 ? tailleWebp(f.octets) : [0, 0];
    verifie(f.status === 200 && f.type === "image/webp", `déposée, en WebP (${f.status}, ${f.type})`);
    verifie(l === 2000 && h === 1500 && f.octets.length < face.length / 3,
      `réduite dans le navigateur : ${l} × ${h}, ${Math.round(f.octets.length / 1024)} Ko au lieu de ${Math.round(face.length / 1024)}`);
    // Sa sœur à mi-largeur, que la vitrine sert aux téléphones (srcset).
    const demi = await fichierLocal(chemin.replace(/-2000\.webp$/, "-1000.webp"));
    const [ld, hd] = demi.status === 200 ? tailleWebp(demi.octets) : [0, 0];
    verifie(demi.status === 200 && ld === 1000 && hd === 750 && demi.octets.length < f.octets.length,
      `et sa copie à mi-largeur, à côté : ${ld} × ${hd}, ${Math.round(demi.octets.length / 1024)} Ko`);
    const jeu = await page.locator(".ph-image img, img").evaluateAll((imgs, c) => imgs.map((i) => i.getAttribute("srcset") ?? "").find((s) => s.includes(c.split("/").pop())) ?? "", chemin);
    verifie(jeu.includes("-1000.webp 1000w") && jeu.includes("-2000.webp 2000w"), `les vignettes du backoffice prennent la petite (srcset « ${jeu.replace(/https?:\/\/[^ ]+\//g, "")} »)`);
    await page.evaluate(() => window.scrollBy(0, -96));
    await capture(page, "gestion-photos");
  });

  await etape("ranger les photos", async () => {
    const [a, b] = [await cheminDe(vignettes().nth(0)), await cheminDe(vignettes().nth(1))];
    await envoie(vignettes().first().getByRole("button", { name: /reculer d'un cran/ }));
    verifie((await ok()).includes("Ordre des photos enregistré"), `« ${await ok()} »`);
    verifie(await cheminDe(vignettes().nth(0)) === b && await cheminDe(vignettes().nth(1)) === a, "les deux photos ont changé de place");
    await clic(page, vignettes().nth(1).locator(".ph-image"));
    const feuille = page.locator(".ph-feuille:popover-open");
    await feuille.waitFor();
    verifie((await feuille.locator("h3").innerText()).includes("Photo 2 sur 2"), "une photo touchée ouvre sa feuille");
    await envoie(feuille.getByRole("button", { name: "Mettre en premier" }));
    verifie((await ok()).includes("Photo mise en premier"), `« ${await ok()} »`);
    verifie(await cheminDe(vignettes().nth(0)) === a, "la face revient en première");
  });

  await etape("légender une photo, l'attitrer à une taille", async () => {
    await clic(page, vignettes().nth(1).locator(".ph-image"));
    const feuille = page.locator(".ph-feuille:popover-open");
    await feuille.waitFor();
    await clic(page, feuille.locator("input[name=alt]"));
    await tape(page, "Housse, vue de dos");
    await feuille.locator("select[name=variante_id]").selectOption({ label: "M" });
    await capture(page, "gestion-photo-feuille");
    await envoie(feuille.getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("Photo enregistrée"), `« ${await ok()} »`);
    verifie((await vignettes().nth(1).locator(".ph-var").innerText()) === "M", "la vignette dit pour quelle taille elle est montrée");
    verifie((await vignettes().nth(1).locator("img").first().getAttribute("alt")) === "Housse, vue de dos", "avec sa légende");
  });

  await etape("les photos sur téléphone", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#t-photos").scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -72));
    const depot = await page.evaluate(() => {
      const z = document.querySelector("label.depot-zone")?.getBoundingClientRect();
      const c = document.querySelector("label.depot-zone")?.closest(".carte")?.getBoundingClientRect();
      return z && c ? { dedans: z.right <= c.right + 0.5, page: document.documentElement.scrollWidth } : null;
    });
    verifie(depot !== null && depot.dedans && depot.page <= 390, `la zone « Ajouter » reste dans sa carte, la page dans l'écran (${JSON.stringify(depot)})`);
    await capture(page, "gestion-photos-telephone");
    await clic(page, vignettes().first().locator(".ph-image"));
    const feuille = page.locator(".ph-feuille:popover-open");
    await feuille.waitFor();
    const boite = await feuille.boundingBox();
    verifie(boite && boite.width <= 390 && boite.y + boite.height <= 845, `la feuille tient dans l'écran (${Math.round(boite?.width ?? 0)} × ${Math.round(boite?.height ?? 0)})`);
    await capture(page, "gestion-photo-feuille-telephone");
    await page.keyboard.press("Escape");
    verifie(await page.locator(".ph-feuille:popover-open").count() === 0, "Échap la referme");
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await etape("un fichier qui n'est pas une photo", async () => {
    await Promise.all([
      page.waitForEvent("load", { timeout: 30000 }),
      page.locator(".depot-entree").setInputFiles([{ name: "facture.jpg", mimeType: "image/jpeg", buffer: Buffer.from("Ceci n'est pas une photo.") }]),
    ]);
    await page.waitForLoadState("networkidle");
    verifie((await page.getByRole("alert").innerText()).includes("n'est pas une photo JPEG, PNG ou WebP"), "refusé, d'après son contenu (pas son nom)");
    verifie(await vignettes().count() === 2, "rien n'est ajouté");
  });

  await etape("retirer une photo", async () => {
    const chemin = await cheminDe(vignettes().nth(1));
    await clic(page, vignettes().nth(1).locator(".ph-image"));
    const feuille = page.locator(".ph-feuille:popover-open");
    await feuille.waitFor();
    // Retirer une photo demande confirmation (elle ne revient pas) : d'abord « Annuler », rien ne part ;
    // puis « OK », comme une vraie personne.
    let question = null;
    page.once("dialog", (d) => { question = d.message(); d.dismiss(); });
    await clic(page, feuille.getByRole("button", { name: "Retirer la photo" }));
    await pause(600);
    verifie(/Retirer cette photo \?/.test(question ?? "") && await vignettes().count() === 2, `retirer demande d'abord (« ${question} ») ; « Annuler » la garde`);
    page.once("dialog", (d) => d.accept());
    await envoie(feuille.getByRole("button", { name: "Retirer la photo" }));
    verifie((await ok()).includes("Photo retirée"), `« ${await ok()} »`);
    verifie(await vignettes().count() === 1, "il en reste une");
    verifie((await fichierLocal(chemin)).status === 404, "le fichier a quitté le dépôt");
    verifie((await fichierLocal(chemin.replace(/-2000\.webp$/, "-1000.webp"))).status === 404, "sa copie à mi-largeur aussi");
    cheminsRetires.push(chemin);
  });

  // Le studio photo (module studio_photo, allumé sur Maymar par les données de
  // démonstration). En local, Cloudflare Images est simulé : le détourage n'y
  // est pas, la mise au format et le fond, si.
  await etape("passer une photo au studio", async () => {
    const originale = await cheminDe(vignettes().first());
    await clic(page, vignettes().first().locator(".ph-image"));
    const feuille = page.locator(".ph-feuille:popover-open");
    await feuille.waitFor();
    verifie((await feuille.innerText()).includes("L'objet est détouré"), "la feuille dit ce que fait le studio, et que l'originale reste");
    await envoie(feuille.getByRole("button", { name: "Passer au studio" }));
    verifie((await ok()).includes("Photo studio ajoutée"), `« ${await ok()} »`);
    verifie(await vignettes().count() === 2 && await cheminDe(vignettes().first()) === originale,
      "une photo de plus, à la fin : l'originale reste la principale");
    const studio = await cheminDe(vignettes().nth(1));
    const f = await fichierLocal(studio);
    const [l, h] = f.status === 200 ? tailleWebp(f.octets) : [0, 0];
    verifie(f.status === 200 && f.type === "image/webp" && l === 1200 && h === 1500, `au format des cartes, en WebP : ${l} × ${h}`);
    await page.evaluate(() => window.scrollBy(0, -96));
    await capture(page, "gestion-photo-studio");
    // La fiche revient à une photo, pour la suite du parcours.
    await clic(page, vignettes().nth(1).locator(".ph-image"));
    const deuxieme = page.locator(".ph-feuille:popover-open");
    await deuxieme.waitFor();
    page.once("dialog", (d) => d.accept());
    await envoie(deuxieme.getByRole("button", { name: "Retirer la photo" }));
    verifie(await vignettes().count() === 1, "retirée, il reste l'originale");
  });

  // La rédaction par l'IA (module redaction, allumée sur Maymar par les données de
  // démonstration). En local et dans la CI, le relais tient lieu de l'API Claude
  // (outils/claude-dev.mjs, désigné par ANTHROPIC_ADRESSE) : une proposition tirée
  // des seules données de la fiche — le geste entier se vérifie, pas le modèle.
  const proposeIA = async (ia) => {
    await clic(page, ia.getByRole("button", { name: /Proposer avec l'IA|Une autre proposition/ }));
    await ia.locator(".ia-panneau").waitFor({ timeout: 30000 });
  };
  await etape("proposer avec l'IA la description : à côté de ce qui est écrit, écartée, retouchée, acceptée, puis la vitrine", async () => {
    await onglet(page, "Général");
    const champ = page.locator("#description");
    const ia = page.locator(".champ:has(#description) .ia");
    const avant = await champ.inputValue();
    const notes = "Coque rigide, fermeture à code.";
    const nom = await page.locator("#nom").inputValue();
    await champ.fill(notes);
    await proposeIA(ia);
    const proposee = await ia.locator(".ia-proposee .ia-texte").innerText();
    verifie(proposee.includes(nom) && proposee.includes(notes), `la proposition reprend la fiche et les mots du commerçant : « ${proposee.replace(/\s+/g, " ").slice(0, 110)}… »`);
    verifie((await ia.locator(".ia-colonne").first().innerText()).includes(notes), "à côté d'elle, ce qui est écrit aujourd'hui");
    verifie(await champ.inputValue() === notes, "rien n'a changé dans le champ tant qu'on n'a rien choisi");
    verifie(/Il en reste \d+ aujourd'hui|C'était la dernière/.test(await ia.locator("[role=status]").innerText()), "il dit ce qu'il reste de propositions aujourd'hui");
    await capture(page, "gestion-ia-description");
    // Écarter : rien ne change.
    await clic(page, ia.getByRole("button", { name: "Écarter" }));
    verifie(await ia.locator(".ia-panneau").count() === 0 && await champ.inputValue() === notes, "« Écarter » : la proposition part, le champ n'a pas bougé");
    // Reprise pour la retoucher, puis « Revenir à mon texte ».
    await proposeIA(ia);
    await clic(page, ia.getByRole("button", { name: "Reprendre pour retoucher" }));
    verifie((await champ.inputValue()).includes(nom), "« Reprendre pour retoucher » : la proposition est dans le champ, rien n'est enregistré");
    await clic(page, ia.getByRole("button", { name: "Revenir à mon texte" }));
    verifie(await champ.inputValue() === notes, "« Revenir à mon texte » remet ce qu'il y avait");
    // Une fiche qui fait inventer (le simulateur invente sur le mot INVENTE) : la vérification écarte la proposition.
    await champ.fill(`${notes} INVENTE`);
    await clic(page, ia.getByRole("button", { name: /Proposer avec l'IA|Une autre proposition/ }));
    await page.waitForFunction(() => /rien ne doit être inventé/.test(document.querySelector(".champ:has(#description) .ia [role=status]")?.textContent ?? ""), null, { timeout: 30000 });
    const refus = await ia.locator("[role=status]").innerText();
    verifie(refus.includes("« fabriqué »") && await ia.locator(".ia-panneau").count() === 0 && (await champ.inputValue()).endsWith("INVENTE"),
      `une proposition qui invente est écartée, et l'on dit quoi (« ${refus.slice(0, 120)}… »)`);
    // Acceptée : la fiche part par son propre enregistrement ; la vitrine en montre les paragraphes et la liste.
    await champ.fill(notes);
    await proposeIA(ia);
    await envoie(ia.getByRole("button", { name: "Accepter et enregistrer" }));
    verifie((await ok()).includes("Fiche enregistrée"), `accepter enregistre la fiche, comme son bouton (« ${await ok()} »)`);
    verifie((await page.locator("#description").inputValue()).includes(nom), "la description enregistrée est la proposition acceptée");
    const lien = await page.getByRole("link", { name: /Voir sur la vitrine/ }).getAttribute("href").catch(() => null);
    if (lien) {
      const v = await ctx.newPage();
      // Le lien passe par /voir, qui mène à la page de la vitrine (ouverte : telle que les visiteurs la voient).
      await v.goto(new URL(lien, page.url()).href, { waitUntil: "networkidle" });
      verifie(/\/produit\//.test(new URL(v.url()).pathname) && !v.url().includes("apercu="), `« Voir sur la vitrine » mène à la fiche (${new URL(v.url()).pathname})`);
      const description = v.locator(".texte-description").first();
      verifie((await description.locator("p").count()) >= 2 && (await description.locator("li").count()) >= 1,
        `sur la vitrine : ${await description.locator("p").count()} paragraphe(s), ${await description.locator("li").count()} ligne(s) de liste`);
      await v.close();
    }
    // La fiche reprend sa description d'avant, pour la suite du parcours.
    await page.locator("#description").fill(avant);
    await envoie(page.getByRole("button", { name: "Enregistrer la fiche" }));
    verifie(await page.locator("#description").inputValue() === avant, "la description d'avant est remise");
  });

  await etape("proposer avec l'IA le titre et la description pour Google : à côté de l'aperçu, puis accepter", async () => {
    await onglet(page, "Général");
    const carte = page.locator("section:has(#t-google)");
    const ia = carte.locator(".ia");
    const titreAvant = await page.locator("#meta-titre").inputValue();
    const descriptionAvant = await page.locator("#meta-description").inputValue();
    await proposeIA(ia);
    const titre = await ia.locator(".ia-proposee .pf-google-titre").innerText();
    const description = await ia.locator(".ia-proposee .pf-google-texte").innerText();
    verifie(titre.length >= 15 && titre.length <= 65 && description.length >= 70 && description.length <= 165,
      `dans les longueurs que Google affiche : un titre de ${titre.length} caractères, une description de ${description.length}`);
    verifie((await ia.locator(".ia-etiquette").first().textContent()).includes("Aujourd'hui"), "à côté de ce que Google montre aujourd'hui");
    verifie((await ia.locator(".ia-compte").count()) === 2, "les deux longueurs, comptées sous la proposition");
    verifie(await page.locator("#meta-titre").inputValue() === titreAvant, "rien n'est écrit dans les champs avant un choix");
    await capture(page, "gestion-ia-google");
    await envoie(ia.getByRole("button", { name: "Accepter et enregistrer" }));
    verifie((await ok()).includes("Enregistré : Google le lira"), `accepter passe par l'enregistrement de « Dans Google » (« ${await ok()} »)`);
    verifie(await page.locator("#meta-titre").inputValue() === titre && await page.locator("#meta-description").inputValue() === description,
      "le titre et la description pour Google sont ceux de la proposition");
    verifie((await carte.locator(".pf-google .pf-google-titre").first().innerText()) === titre, "l'aperçu du résultat Google les montre");
    // La fiche reprend ce qu'elle avait, pour la suite du parcours.
    await page.locator("#meta-titre").fill(titreAvant);
    await page.locator("#meta-description").fill(descriptionAvant);
    await envoie(carte.getByRole("button", { name: "Enregistrer", exact: true }));
    verifie(await page.locator("#meta-titre").inputValue() === titreAvant, "le titre pour Google d'avant est remis");
  });

  /* ---------------- Les fiches techniques (B9) ---------------- */
  const nouvelleCaracteristique = async ({ nom, unite = "", type, rayon }) => {
    const form = page.locator("section:has(#t-nouvel-attribut) form");
    await form.locator("#label-nouveau").fill(nom);
    await form.locator("#unite-nouveau").fill(unite);
    await clic(page, form.locator(".choix-carte", { hasText: type === "nombre" ? "Un nombre" : "Un texte" }));
    if (rayon) await clic(page, form.locator(".opt", { hasText: rayon }).first());
    await envoie(form.getByRole("button", { name: "Ajouter la caractéristique" }));
  };

  await etape("les caractéristiques de la boutique", async () => {
    await page.goto(`${C}/gestion/maymar/produits`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".cat-outils > summary"));
    await clic(page, page.getByRole("link", { name: "Caractéristiques" }));
    await page.waitForURL(/produits\/caracteristiques$/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator("section:has(#t-attributs)").innerText()).includes("Pas encore de fiche technique"), "aucune caractéristique au départ");
    await nouvelleCaracteristique({ nom: "Matière", type: "texte", rayon: "Valises" });
    verifie((await ok()).includes("« Matière » ajoutée"), `« ${await ok()} »`);
    await nouvelleCaracteristique({ nom: "Volume", unite: "L", type: "nombre", rayon: "Valises" });
    const ligne = (await page.locator(".ft-attribut", { hasText: "Volume" }).innerText()).replace(/\s+/g, " ");
    verifie(ligne.includes("L") && ligne.includes("Nombre") && ligne.includes("Filtrable") && ligne.includes("Valises"),
      `chacune avec son unité, son type, filtrable, ses rayons : « ${ligne} »`);
    await nouvelleCaracteristique({ nom: "matière", type: "texte" });
    verifie((await page.getByRole("alert").innerText()).includes("porte déjà ce nom"), "deux caractéristiques ne portent pas le même nom");
    await capture(page, "gestion-caracteristiques", true);
  });

  await etape("la fiche technique d'un produit", async () => {
    await page.goto(nouveau.split("?")[0], { waitUntil: "networkidle" });
    await onglet(page, "Fiche technique");
    const section = page.locator("section:has(#t-technique)");
    verifie(await section.locator("#car-matiere").count() === 1 && await section.locator("#car-volume").count() === 1,
      "la fiche propose les caractéristiques de son rayon");
    await section.locator("#car-volume").fill("grand");
    await envoie(section.getByRole("button", { name: "Enregistrer les caractéristiques" }));
    verifie((await page.getByRole("alert").innerText()).includes("attend un nombre"), `refusé : « ${await page.getByRole("alert").innerText()} »`);
    await section.locator("#car-matiere").fill("Polyester recyclé");
    await section.locator("#car-volume").fill("12,5 L");
    await envoie(section.getByRole("button", { name: "Enregistrer les caractéristiques" }));
    verifie((await ok()).includes("Fiche technique enregistrée"), `« ${await ok()} »`);
    verifie(await section.locator("#car-volume").inputValue() === "12,5", "le nombre relu à la française, l'unité ôtée");
    await section.scrollIntoViewIfNeeded();
    await capture(page, "gestion-fiche-technique");
  });

  await etape("la vitrine montre la photo, et la fiche technique", async () => {
    const chemin = await cheminDe(vignettes().first());
    const vitrine = await ctx.newPage();
    await vitrine.goto(`${t.adresse("maymar.localhost")}/produit/housse-de-protection`, { waitUntil: "networkidle" });
    const srcs = await vitrine.locator("main img").evaluateAll((imgs) => imgs.map((i) => i.getAttribute("src") ?? ""));
    verifie(srcs.some((s) => decodeURIComponent(s).includes(chemin)), "la fiche de la vitrine affiche la photo déposée");
    const specs = (await vitrine.locator("dl.caracteristiques").first().textContent()) ?? "";
    verifie(specs.includes("Matière") && specs.includes("Polyester recyclé") && /12,5\sL/.test(specs),
      "et sa fiche technique : matière, volume en litres");
    await vitrine.goto(`${t.adresse("maymar.localhost")}/catalogue/matiere=${encodeURIComponent("Polyester recyclé")}`, { waitUntil: "networkidle" });
    const liste = await vitrine.locator("main").innerText();
    verifie(liste.includes("Housse de protection") && /\b1\s+(produit|modèle|article)/i.test(liste),
      "la liste filtrée sur la matière ne montre qu'elle");
    await vitrine.close();
  });

  await etape("deux écrans sur la même fiche : pas d'écrasement", async () => {
    const autre = await navigateur.newContext({ viewport: { width: 1280, height: 860 }, locale: "fr-FR" });
    await autre.addCookies(await ctx.cookies());
    const p2 = await autre.newPage();
    await p2.goto(nouveau.split("?")[0], { waitUntil: "networkidle" });
    await page.goto(nouveau.split("?")[0], { waitUntil: "networkidle" });
    await onglet(page, "Général");
    await page.locator("#marque").fill("Maymar");
    await envoie(page.getByRole("button", { name: "Enregistrer la fiche" }));
    await page.waitForURL(/ok=/);
    await p2.locator("#nom").fill("Housse (écrasée)");
    await t.envoie(p2, () => p2.getByRole("button", { name: "Enregistrer la fiche" }).click());
    await p2.waitForURL(/erreur=/);
    verifie((await p2.getByRole("alert").innerText()).includes("modifiée entre-temps"), "l'écran resté ouvert est prévenu, rien n'est écrasé");
    await autre.close();
  });

  await etape("les rayons : créer, un sous-rayon, changer l'adresse, ranger, masquer, retirer", async () => {
    const V = t.adresse("maymar.localhost");
    const ligne = (nom) => page.locator("li.ry-rayon", { has: page.locator(".ft-attribut-nom", { hasText: nom }) });
    const statut = (cle) => page.locator(`#${cle} [role=status]`).first().innerText();
    await page.goto(`${C}/gestion/maymar/produits`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".cat-outils > summary"));
    await clic(page, page.getByRole("link", { name: /^Rayons/ }));
    await page.waitForURL(/produits\/rayons$/);
    await page.waitForLoadState("networkidle");
    // Un rayon à la racine, son adresse tirée du nom.
    await page.locator("#nouveau-nom").fill("Sacs de voyage");
    await envoie(page.getByRole("button", { name: "Créer le rayon" }));
    verifie((await ligne("Sacs de voyage").innerText()).includes("/categorie/sacs-de-voyage"), "l'adresse est tirée du nom");
    verifie((await ligne("Sacs de voyage").getByRole("status").innerText()).includes("créé"), "le message paraît dans la ligne du rayon créé");
    // Un sous-rayon, depuis la ligne de son parent : le parent est déjà choisi.
    await clic(page, ligne("Valises").getByRole("link", { name: "Sous-rayon" }));
    await page.waitForURL(/parent=/);
    verifie(await page.locator("#nouveau-parent option:checked").innerText() === "Valises", "« Sous-rayon » choisit le rayon parent");
    await page.locator("#nouveau-nom").fill("Cabine");
    await envoie(page.getByRole("button", { name: "Créer le rayon" }));
    verifie(await ligne("Cabine").getAttribute("data-niveau") === "2", "Cabine est rangé sous Valises");
    // Une adresse changée : l'ancienne mène toujours au rayon.
    const cabine = ligne("Cabine");
    await clic(page, cabine.locator("summary", { hasText: "Modifier" }));
    await cabine.locator("input[name=slug]").fill("petites-valises");
    await envoie(cabine.getByRole("button", { name: "Enregistrer", exact: true }));
    verifie((await ligne("Cabine").innerText()).includes("/categorie/petites-valises"), "la nouvelle adresse est enregistrée");
    const vitrine = await ctx.newPage();
    await vitrine.goto(`${V}/categorie/cabine`, { waitUntil: "networkidle" });
    verifie(new URL(vitrine.url()).pathname === "/categorie/petites-valises", `l'ancienne adresse redirige (${vitrine.url()})`);
    // Un rayon vide n'est ni dans le menu ni dans les puces du rayon parent.
    await vitrine.goto(`${V}/categorie/valises`, { waitUntil: "networkidle" });
    const liens = await vitrine.locator("a[href^='/categorie/']").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    verifie(!liens.includes("/categorie/sacs-de-voyage") && !liens.includes("/categorie/petites-valises"), "un rayon encore vide n'est pas proposé au client");
    // Ranger : monter Sacs de voyage devant Valises (le menu suit).
    await envoie(ligne("Sacs de voyage").getByRole("button", { name: "Sacs de voyage : monter" }));
    const ordre = await page.locator("li.ry-rayon[data-niveau='1'] .ft-attribut-nom").allInnerTexts();
    verifie(ordre[0].startsWith("Sacs de voyage"), `l'ordre est changé : ${ordre.join(", ")}`);
    verifie(await ligne("Sacs de voyage").getByRole("button", { name: "Sacs de voyage : monter" }).isDisabled(), "le premier ne monte plus");
    await envoie(ligne("Sacs de voyage").getByRole("button", { name: "Sacs de voyage : descendre" }));
    // Masquer Valises : il quitte le menu, son sous-rayon avec lui ; on le remet.
    const valises = ligne("Valises");
    await clic(page, valises.locator("summary", { hasText: "Modifier" }));
    await clic(page, valises.locator("input[name=actif]"));
    await envoie(valises.getByRole("button", { name: "Enregistrer", exact: true }));
    verifie((await ligne("Valises").innerText()).includes("Masqué") && (await ligne("Cabine").innerText()).includes("Masqué avec son rayon"),
      "masqué, et son sous-rayon avec lui");
    await vitrine.goto(`${V}/`, { waitUntil: "networkidle" });
    // (les sections de l'accueil gardent leurs liens écrits à la main : c'est la navigation qui compte)
    verifie(await vitrine.locator("header a[href='/categorie/valises']").count() === 0, "Valises masqué quitte la navigation");
    await clic(page, ligne("Valises").locator("summary", { hasText: "Modifier" }));
    await clic(page, ligne("Valises").locator("input[name=actif]"));
    await envoie(ligne("Valises").getByRole("button", { name: "Enregistrer", exact: true }));
    await vitrine.goto(`${V}/`, { waitUntil: "networkidle" });
    verifie(await vitrine.locator("header a[href='/categorie/valises']").count() > 0, "rendu visible, il revient");
    // Retirer : « Annuler » referme sans rien faire ; puis les deux rayons d'essai partent.
    await clic(page, ligne("Cabine").locator("summary", { hasText: "Retirer" }));
    await clic(page, ligne("Cabine").locator("summary", { hasText: "Annuler" }));
    verifie(!(await ligne("Cabine").locator(".ft-retirer").evaluate((d) => d.open)), "« Annuler » referme le retrait");
    for (const nom of ["Cabine", "Sacs de voyage"]) {
      await clic(page, ligne(nom).locator("summary", { hasText: "Retirer" }));
      await envoie(ligne(nom).getByRole("button", { name: `Oui, retirer « ${nom} »` }));
      verifie((await statut("rayons")).includes(`« ${nom} » retiré`), `« ${nom} » retiré`);
    }
    verifie(await ligne("Cabine").count() === 0 && await ligne("Sacs de voyage").count() === 0, "la liste revient comme au départ");
    await capture(page, "gestion-rayons");
    await vitrine.close();
  });

  /* ---------------- Les réglages ---------------- */
  const section = (id) => page.locator(`section:has(#t-${id})`);
  const journal = () => page.locator("section:has(#t-journal)").innerText();

  // Une page par thème : on y va comme l'équipe, par la liste des thèmes.
  const theme = async (nom, chemin) => {
    await clic(page, page.locator(".rg-nav").getByRole("link", { name: nom }));
    await page.waitForURL(new RegExp(`/reglages/${chemin}(\\?|#|$)`));
    await page.waitForLoadState("networkidle");
  };

  await etape("les réglages : une tuile par thème, ce qui est réglé, ce qui manque", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Réglages" }));
    await page.waitForURL(/\/gestion\/maymar\/reglages$/);
    await page.waitForLoadState("networkidle");
    const tuiles = await page.locator(".rg-tuile b").allInnerTexts();
    for (const nom of ["Commandes", "Livraison", "Paiement", "Fonctions de la vitrine", "Contact et réseaux", "Informations légales", "Vos données"]) {
      verifie(tuiles.includes(nom), `la tuile « ${nom} »`);
    }
    // Par son titre : « À la livraison » (la tuile Paiement) contient aussi le mot.
    const tuile = (nom) => page.locator(".rg-tuile").filter({ has: page.locator("b", { hasText: new RegExp(`^${nom}$`) }) });
    const livraison = await tuile("Livraison").innerText();
    verifie(livraison.includes("7,000 TND partout"), `chaque tuile dit ce qui est réglé (« ${livraison.split("\n").at(-1)} »)`);
    verifie((await page.locator(".rg-attention").innerText()).includes("Informations légales"), "« À régler avant d'ouvrir » : les informations légales manquent");
    verifie(await page.locator("#t-journal").count() === 1, "et les derniers changements, au journal");
    const hauteur = await page.evaluate(() => document.documentElement.scrollHeight);
    verifie(hauteur < 2000, `l'accueil des réglages tient en un écran ou deux (${hauteur} px, contre 9 000 avant)`);
    await capture(page, "gestion-reglages", true);
    await clic(page, tuile("Commandes"));
    await page.waitForURL(/\/reglages\/commandes$/);
    await page.waitForLoadState("networkidle");
    verifie(await section("commandes").getByLabel("Compte obligatoire").isChecked(), "au départ : compte obligatoire");
    verifie((await section("commandes").innerText()).includes("MAY-"), "le préfixe des numéros est affiché, réglé par SkanEcom");
    verifie((await page.locator(".rg-nav [aria-current=page]").innerText()).includes("Commandes"), "la liste des thèmes, à gauche, dit où l'on est");
  });

  await etape("l'abonnement : sa formule, ses factures SkanEcom, ses envois du mois", async () => {
    await page.goto(`${C}/gestion/maymar/reglages`, { waitUntil: "networkidle" });
    const tuile = page.locator(".rg-tuile").filter({ has: page.locator("b", { hasText: /^Abonnement$/ }) });
    verifie(await tuile.count() === 1 && (await tuile.innerText()).includes("Sur mesure"), "une tuile « Abonnement », à côté des réglages : « Sur mesure »");
    await clic(page, tuile);
    await page.waitForURL(/\/gestion\/maymar\/abonnement$/);
    await page.waitForLoadState("networkidle");
    const texte = await page.locator("main").innerText();
    verifie(texte.includes("Votre formule") && (await page.locator(".ab-formule-nom b").innerText()) === "Sur mesure", "sa formule : sur mesure");
    verifie(await page.locator(".ab-droit:not([data-ouvert])").count() === 0, "sur mesure : toutes les fonctions sont ouvertes, cochées");
    verifie(texte.includes("Aucune carte bancaire n'est demandée sur SkanEcom"), "aucune carte n'est demandée ici : c'est dit");
    verifie(texte.includes("Vos factures SkanEcom paraîtront ici"), "pas encore reliée à la facturation de SkanEcom : dit tel quel, rien d'inventé");
    verifie(await page.locator(".ab-envoi").count() === 2, "ses e-mails et ses SMS du mois");
    await capture(page, "gestion-abonnement", true);
    // L'étape suivante reprend sur les réglages des commandes.
    await page.goto(`${C}/gestion/maymar/reglages/commandes`, { waitUntil: "networkidle" });
  });

  await etape("ouvrir aux invités, confirmer d'office, le code par e-mail", async () => {
    verifie(await section("commandes").getByLabel("SMS ou e-mail, au choix").isChecked(), "au départ : le code par SMS ou par e-mail, au choix");
    await clic(page, section("commandes").getByText("Commande en invité"));
    await clic(page, section("commandes").getByText("Par e-mail seulement"));
    await clic(page, section("commandes").getByText("Confirmée d'office"));
    // Un choix changé, pas enregistré : le pied le dit, collé en bas de l'écran ; partir demande d'abord.
    const pied = section("commandes").locator("form[data-modifie] .carte-pied");
    verifie(await attend(async () => /Pas encore enregistré/.test(await pied.innerText())), "un choix changé : le pied dit « Pas encore enregistré »");
    verifie(await pied.evaluate((e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).position === "sticky" && r.bottom <= innerHeight + 1 && r.top >= 0; }),
      "et reste à l'écran, collé en bas");
    let question = null;
    page.once("dialog", (d) => { question = d.message(); d.dismiss(); });
    await clic(page, page.locator(".rg-nav").getByRole("link", { name: "Livraison" }));
    await pause(600);
    verifie(/pas enregistrée/.test(question ?? "") && /\/reglages\/commandes/.test(page.url()), `partir sans enregistrer demande d'abord (« ${question} ») ; « Annuler » reste`);
    await envoie(section("commandes").getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("Réglages enregistrés"), `« ${await ok()} »`);
    verifie(await section("commandes").locator("form[data-modifie]").count() === 0, "enregistré : le pied redevient lui-même");
    verifie(await section("commandes").getByLabel("Commande en invité").isChecked(), "le choix est gardé");
    const j = await journal();
    verifie(j.includes("Compte client : obligatoire → invité possible") && j.includes("Confirmation : par téléphone → automatique")
      && j.includes("Code de connexion : SMS ou e-mail, au choix → par e-mail"),
      "le journal dit ce qui a changé, et qui l'a fait");
    verifie(j.includes("gerant@maymar.test"), "avec son auteur");
  });

  await etape("les commandes qui attendent : un rappel par jour à l'équipe, réglé par la boutique (alpha, console N121)", async () => {
    const rappel = section("commandes").locator("#rappel_equipe_jours");
    verifie((await rappel.inputValue()) === "jamais", "une boutique d'avant : éteint d'office");
    await rappel.selectOption("2");
    await envoie(section("commandes").getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("Réglages enregistrés") && (await journal()).includes("Rappel des commandes qui attendent : jamais → après 2 jours ouvrés"), "allumé, et le journal le dit");
    await rappel.scrollIntoViewIfNeeded();
    await capture(page, "gestion-reglage-rappel");
    await rappel.selectOption("jamais");
    await envoie(section("commandes").getByRole("button", { name: "Enregistrer" }));
    verifie((await journal()).includes("Rappel des commandes qui attendent : après 2 jours ouvrés → jamais"), "et éteint de nouveau");
  });

  await etape("tout le journal : ce que chacun a fait, vue par vue, et ce que SkanEcom a touché", async () => {
    await page.goto(`${C}/gestion/maymar/reglages/journal`, { waitUntil: "networkidle" });
    verifie((await journal()).includes("Compte client : obligatoire → invité possible"), "le changement d'à l'instant y est");
    const vues = page.locator(".rg-vues a");
    verifie(await vues.count() >= 3, `des vues pour s'y retrouver (${(await vues.allInnerTexts()).join(", ")})`);
    await clic(page, vues.filter({ hasText: "SkanEcom" }).first());
    await page.waitForURL(/vue=skanecom/);
    await page.waitForLoadState("networkidle");
    verifie(!(await journal()).includes("Compte client : obligatoire → invité possible"), "« SkanEcom » : seulement ses gestes à lui, pas ceux de l'équipe");
    await capture(page, "gestion-journal-skanecom");
    await page.goto(`${C}/gestion/maymar/reglages/commandes`, { waitUntil: "networkidle" });
  });

  await etape("la loupe trouve une fonction par le mot de tous les jours", async () => {
    await page.keyboard.press("Control+k");
    const loupe = page.locator("dialog.palette");
    await loupe.waitFor({ state: "visible" });
    await loupe.getByRole("combobox").pressSequentially("solde", { delay: 40 });
    verifie(await attend(async () => /Prix barrés/.test((await loupe.locator(".palette-option").allInnerTexts()).join(" | "))), "« solde » : les prix barrés sont proposés");
    await page.keyboard.press("Escape");
    await loupe.waitFor({ state: "hidden" });
  });

  await etape("les frais par zone, et une zone de plus", async () => {
    await theme("Livraison", "livraison");
    verifie((await section("zones").innerText()).includes("Non appliquées"), "les zones de Maymar existent, mais le tarif est le même partout");
    verifie(await page.locator(".rg-pli:not([open]) #g-tunis").count() === 1, "tarif unique : les 24 gouvernorats restent repliés");
    verifie(await fraisPour("sfax") === 7000, `avant : Sfax paie le tarif fixe (${await fraisPour("sfax")})`);
    await clic(page, section("livraison").getByText("Tarif par zone"));
    verifie((await section("livraison").locator("#frais_fixes").locator("..").locator(".aide").innerText()).includes("dans aucune zone"),
      "choisi, pas encore enregistré : le tarif fixe se dit déjà « pour un gouvernorat qui n'est dans aucune zone »");
    await section("livraison").locator("#seuil").fill("300");
    await envoie(section("livraison").getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("Réglages enregistrés"), `« ${await ok()} »`);
    verifie((await section("zones").innerText()).includes("Appliquées"), "les zones s'appliquent");
    verifie(await fraisPour("sfax") === 10000, `Sfax paie le tarif de la zone « Centre et Sud » (${await fraisPour("sfax")})`);
    verifie(await fraisPour("tunis", 320000) === 0, "la livraison est offerte dès 300 TND");
    // La fiche produit annonce la fourchette réelle (zones, et tarif fixe hors zone), plus « calculés au moment de la commande ».
    const vitrine = await page.context().newPage();
    await vitrine.goto(`${t.adresse("maymar.localhost")}/produit/valise-rigide-abs-4-roues`, { waitUntil: "networkidle" });
    const fiche = await vitrine.locator("body").innerText();
    await vitrine.close();
    verifie(fiche.includes("Toute la Tunisie — frais de 6,000 TND à 10,000 TND selon votre région, offerts dès 300,000 TND d'achat."),
      `la fiche annonce les frais de 6 à 10 TND selon la région (${(fiche.match(/Toute la Tunisie[^\n]*|Les frais dépendent[^\n]*/) ?? ["rien"])[0]})`);

    await clic(page, page.locator("#zn-neuve"));
    await tape(page, "Grand Sud");
    await clic(page, page.locator("#zf-neuve"));
    await tape(page, "12,500");
    await page.locator(".rg-zone-ajout input[name=delai_min]").fill("3");
    await page.locator(".rg-zone-ajout input[name=delai_max]").fill("6");
    await envoie(page.getByRole("button", { name: "Ajouter la zone" }));
    verifie((await ok()).includes("Zone « Grand Sud » ajoutée"), `« ${await ok()} »`);
    await page.locator("#g-tataouine").selectOption({ label: "Grand Sud" });
    await page.locator("#g-kebili").selectOption({ label: "Grand Sud" });
    await envoie(page.getByRole("button", { name: "Enregistrer les gouvernorats" }));
    verifie((await ok()).includes("2 gouvernorats rattachés"), `« ${await ok()} »`);
    verifie(await fraisPour("tataouine") === 12500, `Tataouine paie 12,500 (${await fraisPour("tataouine")})`);
    await pause(800); // (la page défile en douceur jusqu'à la section)
    await capture(page, "gestion-reglages-zones");
    // Une zone changée plus bas dans la liste : le message de la section, en tête, sort de l'écran — il est redit sous elle.
    const sud = page.locator("li.rg-zone").filter({ has: page.locator("input[name=nom][value='Grand Sud']") });
    await sud.getByLabel(/au plus tard/).fill("7");
    await sud.getByRole("button", { name: "Enregistrer" }).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 200));
    await envoie(sud.getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("Zone « Grand Sud » enregistrée"), `« ${await ok()} »`);
    const rappel = sud.locator(".geste-reussite");
    const horsEcran = await page.locator(".rg-retour.message-succes").first()
      .evaluate((m) => { const r = m.getBoundingClientRect(); return r.bottom < 0 || r.top > window.innerHeight; });
    verifie(horsEcran
      ? await rappel.count() === 1 && await rappel.isVisible() && (await rappel.innerText()).includes("Zone « Grand Sud » enregistrée")
      : await rappel.count() === 0,
    horsEcran ? "le message, hors de l'écran en tête de section, est redit sous la zone enregistrée"
      : "le message de la section est en vue : rien n'est redit");
  });

  await etape("supprimer une zone : retour au tarif fixe", async () => {
    await clic(page, page.getByRole("button", { name: "Supprimer la zone Grand Sud" }));
    verifie((await page.locator(".confirmation:popover-open").innerText()).includes("tarif fixe"), "supprimer une zone demande d'abord, et dit où vont ses gouvernorats");
    await envoie(page.getByRole("button", { name: "Oui, supprimer la zone" }));
    verifie((await ok()).includes("2 gouvernorats au tarif fixe"), `« ${await ok()} »`);
    verifie(await fraisPour("tataouine") === 7000, "Tataouine retombe sur le tarif fixe, jamais sur zéro");
    verifie((await section("gouvernorats").innerText()).includes("2 au tarif fixe"), "l'écran le signale");
  });

  await etape("le supplément au poids, par tranches", async () => {
    verifie((await section("poids").innerText()).includes("Non appliqué"), "au départ : le tarif seul, quel que soit le poids");
    const large = page.viewportSize();
    for (const l of [1024, 1280]) {
      await page.setViewportSize({ width: l, height: 900 });
      const [bouton, carte] = [await page.getByRole("button", { name: "Ajouter la tranche" }).boundingBox(), await section("poids").boundingBox()];
      verifie(bouton && carte && bouton.x + bouton.width <= carte.x + carte.width, `à ${l}, « Ajouter la tranche » reste dans sa carte (${Math.round(bouton.x + bouton.width)} sur ${Math.round(carte.x + carte.width)})`);
    }
    await page.setViewportSize(large);
    const ajoute = async (kg, tnd) => {
      await page.locator("#tj-neuve").fill(kg);
      await page.locator("#ts-neuve").fill(tnd);
      await envoie(page.getByRole("button", { name: "Ajouter la tranche" }));
    };
    await ajoute("5", "0");
    verifie((await ok()).includes("Tranche « jusqu'à 5 kg » ajoutée"), `« ${await ok()} »`);
    await ajoute("20", "3,000");
    await ajoute("", "8");
    verifie((await ok()).includes("Tranche « au-delà » ajoutée"), `« ${await ok()} »`);
    await ajoute("5", "1");
    verifie((await page.getByRole("alert").innerText()).includes("déjà une tranche à ce poids"), "deux tranches au même poids : refusé");
    const tranches = await section("poids").locator(".rg-tranche:not(.rg-tranche-ajout) .rg-tranche-plage").allInnerTexts();
    verifie(tranches.length === 3 && tranches[1].includes("Plus de 5 kg, jusqu'à 20 kg") && tranches[2].includes("Plus de 20 kg"),
      `chaque tranche dit sa plage de poids (${tranches.map((x) => x.replace(/\s*\n\s*/, " · ")).join(" | ")})`);
    verifie(await fraisPour("sfax", 1000, 30000) === 10000, "préparées, les tranches ne comptent pas encore");

    await clic(page, section("livraison").getByText("Supplément selon le poids du colis"));
    await envoie(section("livraison").getByRole("button", { name: "Enregistrer" }));
    verifie((await section("poids").innerText()).includes("Appliqué"), "le supplément s'applique");
    verifie(await fraisPour("sfax", 1000, 4000) === 10000, "un colis de 4 kg : le tarif de la zone");
    verifie(await fraisPour("sfax", 1000, 12000) === 13000, `12 kg : + 3,000 TND (${await fraisPour("sfax", 1000, 12000)})`);
    verifie(await fraisPour("sfax", 1000, 30000) === 18000, "30 kg : la tranche « au-delà »");
    verifie(await fraisPour("tunis", 320000, 30000) === 0, "offerte dès 300 TND : supplément compris");

    await section("poids").locator("input[name=supplement]").nth(1).fill("4,000");
    await envoie(section("poids").getByRole("button", { name: "Enregistrer" }).nth(1));
    verifie((await ok()).includes("Tranche « jusqu'à 20 kg » enregistrée"), `« ${await ok()} »`);
    verifie(await fraisPour("sfax", 1000, 12000) === 14000, "le nouveau supplément compte aussitôt");
    const j = await journal();
    verifie(j.includes("Tranche ajoutée : jusqu'à 20 kg, + 3,000 TND") && j.includes("Tranche modifiée : jusqu'à 20 kg, + 4,000 TND"),
      "chaque tranche passe au journal");
    verifie(j.includes("Supplément au poids : non → oui"), "et le réglage aussi");
    await pause(800);
    await capture(page, "gestion-reglages-poids");
  });

  await etape("un moyen de paiement qu'on ne coupe pas, un WhatsApp", async () => {
    await theme("Paiement", "paiement");
    await clic(page, section("paiement").getByText("Paiement à la livraison"));
    await envoie(section("paiement").getByRole("button", { name: "Enregistrer" }));
    verifie((await page.getByRole("alert").innerText()).includes("au moins un moyen de paiement"), "le seul moyen de paiement ne se coupe pas");
    // Refusé, le geste laisse la case comme on l'a mise (pour corriger) ; la boutique, elle, n'a rien changé.
    verifie(!(await section("paiement").getByLabel("Paiement à la livraison").isChecked()), "la case reste comme on l'a mise, sous le refus");
    await page.reload({ waitUntil: "networkidle" });
    verifie(await section("paiement").getByLabel("Paiement à la livraison").isChecked(), "rechargée, la page le confirme : il reste coché");
    verifie((await section("paiement").innerText()).includes("Sur demande"), "Konnect : sur demande, SkanEcom l’allume");
    await theme("Contact et réseaux", "contact");
    await section("contact").locator("#whatsapp").fill("20 123 456");
    await envoie(section("contact").getByRole("button", { name: "Enregistrer" }));
    verifie(await section("contact").locator("#whatsapp").inputValue() === "21620123456", "le numéro est mis au format international");
  });

  await etape("les réglages sur téléphone", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${C}/gestion/maymar/reglages/livraison#t-zones`, { waitUntil: "networkidle" });
    const deborde = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    verifie(!deborde, "rien ne déborde en largeur");
    await pause(800);
    await capture(page, "gestion-reglages-telephone");
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await etape("remettre Maymar comme au départ", async () => {
    await page.goto(`${C}/gestion/maymar/reglages/commandes`, { waitUntil: "networkidle" });
    await clic(page, section("commandes").getByText("Compte obligatoire"));
    await clic(page, section("commandes").getByText("SMS ou e-mail, au choix"));
    await clic(page, section("commandes").getByText("Confirmée par téléphone"));
    await envoie(section("commandes").getByRole("button", { name: "Enregistrer" }));
    await theme("Livraison", "livraison");
    await clic(page, section("livraison").getByText("Même tarif partout"));
    await section("livraison").locator("#seuil").fill("");
    await envoie(section("livraison").getByRole("button", { name: "Enregistrer" }));
    verifie(await fraisPour("sfax") === 7000 && await fraisPour("tunis", 320000) === 7000, "de nouveau le même tarif partout, jamais offert");
  });

  await etape("les informations légales, jusqu'aux pages de la vitrine", async () => {
    await theme("Informations légales", "legal");
    const legal = section("legal");
    verifie((await legal.innerText()).includes("À compléter avant d'ouvrir"), "ce qui manque est signalé");
    await legal.locator("#retractation").fill("5");
    const avant = page.url();
    await clic(page, legal.getByRole("button", { name: "Enregistrer" }));
    await pause(500);
    verifie(await legal.locator("#retractation").evaluate((e) => e.validity.rangeUnderflow) && page.url() === avant,
      "moins de 10 jours de rétractation : le formulaire ne part pas (et la base refuserait : 17_legal.sql)");
    await section("legal").locator("#raison_sociale").fill("Maymar SARL");
    await section("legal").locator("#adresse_legale").fill("Avenue Habib Bourguiba, 1000 Tunis");
    await section("legal").locator("#email_legal").fill("contact@maymar.test");
    await section("legal").locator("#retractation").fill("14");
    await section("legal").locator("#retour_frais").selectOption("boutique");
    await envoie(section("legal").getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("Réglages enregistrés"), `« ${await ok()} »`);
    verifie((await section("legal").innerText()).includes("identifiant RNE, matricule fiscal"), "il reste l'identifiant RNE et le matricule fiscal");
    const vitrine = await ctx.newPage();
    await vitrine.goto(`${t.adresse("maymar.localhost")}/mentions-legales`, { waitUntil: "networkidle" });
    const mentions = await vitrine.locator("main").innerText();
    verifie(mentions.includes("Maymar SARL") && mentions.includes("Avenue Habib Bourguiba"), "les mentions légales de la vitrine les reprennent");
    await vitrine.goto(`${t.adresse("maymar.localhost")}/conditions-de-vente`, { waitUntil: "networkidle" });
    const cgv = await vitrine.locator("main").innerText();
    verifie(cgv.includes("14 jours ouvrables") && cgv.includes("pris en charge par la boutique") && cgv.includes("contact@maymar.test"),
      "les conditions de vente aussi : 14 jours, retour offert, le courriel");
    verifie(cgv.includes("Supplément selon le poids du colis") && cgv.includes("Plus de 5 kg, jusqu'à 20 kg"),
      "et le barème du supplément au poids");
    await vitrine.close();
  });

  await etape("couper le supplément au poids", async () => {
    await page.goto(`${C}/gestion/maymar/reglages/livraison#t-poids`, { waitUntil: "networkidle" });
    await clic(page, section("livraison").getByText("Supplément selon le poids du colis"));
    await envoie(section("livraison").getByRole("button", { name: "Enregistrer" }));
    verifie((await section("poids").innerText()).includes("Non appliqué"), "de nouveau le tarif seul");
    for (const nom of ["jusqu'à 5 kg", "jusqu'à 20 kg", "au-delà"]) {
      // Une tranche ne revient pas : l'écran demande d'abord, comme pour une zone.
      const tranche = section("poids").locator(".rg-tranche").filter({ has: page.getByRole("button", { name: `Supprimer la tranche ${nom}` }) });
      await clic(page, tranche.getByRole("button", { name: `Supprimer la tranche ${nom}` }));
      await envoie(tranche.getByRole("dialog").getByRole("button", { name: "Oui, supprimer la tranche" }));
    }
    verifie((await ok()).includes("Tranche supprimée") && await section("poids").locator(".rg-tranche:not(.rg-tranche-ajout)").count() === 0, "les tranches sont retirées");
    verifie(await fraisPour("sfax", 1000, 30000) === 7000, "30 kg : le tarif fixe, sans supplément");
  });

  await etape("le service après-vente : rappeler, prendre en charge, clore", async () => {
    await page.goto(`${C}/gestion/maymar`, { waitUntil: "networkidle" });
    const lienSav = page.locator(".app-cote").getByRole("link", { name: /SAV/ });
    verifie((await lienSav.innerText()).includes("1"), "la navigation compte la demande à rappeler");
    await clic(page, lienSav);
    await page.waitForURL(/\/gestion\/maymar\/sav$/);
    await page.waitForLoadState("networkidle");
    const ligne = page.locator(".sav-ligne").first();
    const texteLigne = await ligne.innerText();
    verifie(texteLigne.includes("SAV-00002") && texteLigne.includes("Sous garantie") && texteLigne.includes("ABS55-BL-0921"),
      "la nouvelle demande : sous garantie (24 mois), avec son numéro de série");
    verifie((await page.locator(".bo-etapes").innerText()).replace(/\s+/g, " ").includes("En cours 1"), "et celle déjà en cours, dans son onglet");
    await capture(page, "gestion-sav");
    await clic(page, ligne.locator(".bo-ligne-lien"));
    await page.waitForURL(/\/sav\/SAV-00002$/);
    verifie((await page.locator(".sav-description").innerText()).includes("fermeture éclair"), "la fiche dit ce que le client a écrit");
    const wa = decodeURIComponent((await page.locator("a.bo-whatsapp").getAttribute("href")) ?? "");
    verifie(wa.includes("SAV-00002") && wa.includes("Amira"), "le message WhatsApp est prêt : le prénom, la demande");
    await page.locator("#note-prise").fill("Elle passe au magasin jeudi avec la valise");
    await envoie(page.getByRole("button", { name: "Prendre en charge" }));
    verifie((await ok()).includes("prise en charge"), `« ${await ok()} »`);
    verifie((await page.locator(".bo-convenu").innerText()).includes("Elle passe au magasin jeudi avec la valise"),
      "en cours : ce qui a été convenu se lit en tête de « Clore la demande », sans descendre à l'historique");
    const perime = await posteBrut(ctx, "/gestion/maymar/sav/SAV-00002/action", { geste: "refuser", statut: "nouvelle", issue: "hors_garantie" });
    verifie(perime.status === 303 && (new URLSearchParams(new URL(perime.location, C).search).get("erreur") ?? "").includes("changé entre-temps"),
      "un second écran resté sur « nouvelle » : le geste est refusé, pas rejoué");
    await clic(page, page.locator("summary", { hasText: "Résolue" }));
    await clic(page, page.getByText("Échangé", { exact: true }));
    await page.locator("#note-resolue").fill("Fermeture remplacée par le fournisseur");
    await envoie(page.getByRole("button", { name: "Enregistrer : résolue" }));
    verifie((await ok()).includes("résolue"), `« ${await ok()} »`);
    const historique = await page.locator("section:has(#historique-titre)").innerText();
    verifie(historique.includes("Prise en charge") && historique.includes("Résolue — échangé") && historique.includes("gerant@maymar.test"),
      "l'historique : chaque geste, avec son auteur");
    verifie(!(await page.locator(".app-cote").getByRole("link", { name: /SAV/ }).innerText()).match(/\d/), "plus rien à rappeler");
    await capture(page, "gestion-sav-fiche", true);
  });

  await etape("un SAV « remboursé » : l'argent rendu s'inscrit sur la commande du même geste, une seule fois", async () => {
    const fiche = `${C}/gestion/maymar/sav/SAV-00001`;
    await page.goto(fiche, { waitUntil: "networkidle" });
    const commande = (await page.locator(".sav-faits a[href*='/commandes/']").innerText()).trim();
    const clore = page.locator(".sav-resolue");
    await clic(page, page.locator("summary", { hasText: "Résolue" }));
    verifie(!(await clore.locator(".sav-argent").isVisible()), "réparé, échangé, conseil : la fiche ne parle pas d'argent");
    await clic(page, clore.getByText("Remboursé", { exact: true }));
    verifie(await clore.locator(".sav-argent").isVisible(), "« Remboursé » : elle demande combien et comment");
    const propose = await clore.locator("input[name=montant_rendu]").inputValue();
    verifie(propose === "189,000", `le prix payé est proposé (${propose})`);
    await capture(page, "gestion-sav-remboursement", true);
    // Plus que la commande : refusé, le formulaire se rouvre avec le message, la demande reste en cours.
    await clore.locator("input[name=montant_rendu]").fill("900");
    await envoie(page.getByRole("button", { name: "Enregistrer : résolue" }));
    const refus = await page.locator(".sav-resolue [role=alert]").innerText();
    verifie(refus.includes("plus que la commande") && await page.locator(".sav-resolue .sav-argent").isVisible(), `un montant de trop : « ${refus} », le formulaire rouvert`);
    await page.locator(".sav-resolue select[name=mode_remboursement]").selectOption("avoir");
    await page.locator(".sav-resolue input[name=montant_rendu]").fill("189");
    await envoie(page.getByRole("button", { name: "Enregistrer : résolue" }));
    const faits = (await page.locator(".bo-cloture .bo-retours").innerText()).replace(/\s+/g, " ");
    verifie(faits.includes("189,000 TND rendus en avoir") && /AVOIR-[0-9A-F]{6,}/.test(faits), `close : la fiche dit ce qui a été rendu, et le code à donner (« ${faits} »)`);
    verifie(await page.locator(".sav-suite").count() === 0, "rien à aller noter ailleurs");
    await capture(page, "gestion-sav-rembourse", true);
    // La commande le sait : la pièce, l'argent, d'où cela vient.
    await page.goto(`${C}/gestion/maymar/commandes/${commande}`, { waitUntil: "networkidle" });
    const retours = (await page.locator(".bo-retour-client").innerText()).replace(/\s+/g, " ");
    verifie(retours.includes("SAV-00001") && retours.includes("189,000 TND rendus en avoir"), "sur la commande : le retour, avec le numéro de la demande");
    // Enregistré par erreur : le retour s'annule sur la commande, et la fiche du SAV réclame ce qui manque.
    await clic(page, page.getByRole("button", { name: "Annuler ce retour" }));
    await envoie(page.getByRole("button", { name: "Oui, annuler le retour" }));
    await page.goto(fiche, { waitUntil: "networkidle" });
    const manque = await page.locator(".sav-suite").innerText();
    verifie(manque.includes("Aucun argent rendu") && await page.locator(".sav-suite a[href$='#retour']").count() === 1, `annulé : la fiche le dit et y mène (« ${manque} »)`);
  });

  await etape("le tableau de bord : ce que la période a donné", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Tableau de bord" }));
    await page.waitForURL(/\/gestion\/maymar\/tableau/);
    await page.locator(".tb-chiffres").waitFor();
    const chiffres = await page.locator(".tb-chiffres").innerText();
    // « Livré » depuis la vérité de l'argent (revue de Luna n° 2, P2) : le livré, ventilé en reçu, chez les livreurs, retenu.
    verifie(["Livré", "Commandes reçues", "Taux de confirmation", "Refus à la livraison"].every((x) => chiffres.includes(x)),
      `quatre chiffres : le livré, les commandes, la confirmation, les refus (${chiffres.replace(/\s+/g, " ").slice(0, 160)})`);
    verifie(await page.locator(".tb-barres li").count() === 30, "sur 30 jours, un point par jour");
    verifie((await page.locator("section:has(#tb-refus)").innerText()).includes("Le client"), "les refus disent d'où ils viennent");
    await capture(page, "gestion-tableau-de-bord", true);
    await clic(page, page.getByRole("link", { name: "7 jours" }));
    await page.waitForURL(/jours=7/);
    await page.waitForLoadState("networkidle");
    verifie(await page.locator(".tb-barres li").count() === 7, "sur 7 jours : sept points");
  });

  await etape("la palette (Ctrl+K) : on tape, on arrive", async () => {
    await page.goto(`${C}/gestion/maymar`, { waitUntil: "networkidle" });
    await page.keyboard.press("Control+k");
    const palette = page.locator("dialog.palette[open]");
    await palette.waitFor({ timeout: 5000 });
    verifie((await page.evaluate(() => document.activeElement?.closest("dialog.palette") !== null)), "Ctrl+K ouvre la palette, le curseur dans son champ");
    verifie((await palette.locator(".palette-option").allInnerTexts()).some((x) => x.includes("Encaissements")), "sans rien taper : les pages du backoffice");
    await tape(page, "amira");
    await palette.locator(".palette-option", { hasText: "MAY-" }).first().waitFor({ timeout: 8000 });
    const trouves = (await palette.locator(".palette-option").allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
    verifie(trouves.some((x) => x.includes("Amira Chaabane") && x.includes("MAY-")) && trouves.some((x) => x.includes("+216 21 778 804")),
      `« amira » : sa commande et sa fiche client (${trouves.length} résultats)`);
    await capture(page, "gestion-palette");
    await page.keyboard.press("ArrowDown");
    verifie((await palette.locator(".palette-option[aria-selected=true]").innerText()).includes("+216 21 778 804"), "↓ passe au résultat suivant, le focus reste dans le champ");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/gestion\/maymar\/clients\/[0-9a-f-]{36}$/);
    verifie((await page.locator("dialog.palette[open]").count()) === 0, "Entrée ouvre la fiche client, la palette se referme");
    await page.getByRole("button", { name: /Rechercher/ }).first().click();
    await palette.waitFor();
    await tape(page, "reglages");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/gestion\/maymar\/reglages$/);
    verifie(true, "« reglages » (sans accent) : Entrée mène aux réglages — le bouton Rechercher ouvre la même palette");
    await page.keyboard.press("Control+k");
    await palette.waitFor();
    await page.keyboard.press("Escape");
    verifie((await page.locator("dialog.palette[open]").count()) === 0, "Échap la referme");
  });

  await etape("les encaissements : l'argent resté chez les livreurs", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Encaissements" }));
    await page.waitForURL(/\/gestion\/maymar\/encaissements/);
    const chiffres = await page.locator(".tb-chiffres").innerText();
    verifie(["Chez les livreurs", "Reçu sur 30 jours", "Écart sur 30 jours"].every((x) => chiffres.includes(x)), "l'argent en un coup d'œil : chez les livreurs, reçu, écart");
    const demo = page.locator(".ec-versement", { hasText: "VIR ARAMEX 0915" });
    verifie((await demo.count()) === 1 && (await demo.innerText()).includes("6,000 TND retenus"), "le journal garde le versement d'Aramex du jeu de démo, 6 TND retenus");
    const groupe = page.locator(".ec-groupe").first();
    const livreur = (await groupe.locator("h2").innerText()).trim();
    const colis = await groupe.locator(".ec-colis-ligne").count();
    const total = (await groupe.locator(".ec-groupe-total").innerText()).replace(/[^\d,]/g, "");
    verifie(colis >= 1, `${livreur} : ${colis} colis livré(s), ${total} TND pas encore reversés`);
    verifie((await groupe.locator(".ec-bilan").innerText()).includes("Cochez les colis du bordereau")
      && await groupe.getByRole("button", { name: /Enregistrer le versement/ }).isDisabled(),
      "rien de coché ni de montant d'avance : le contrôle se fait, rien ne se valide tout seul");
    await clic(page, groupe.locator(".ec-tout"));
    verifie((await groupe.locator(".ec-bilan").innerText()).includes("Tapez le montant reçu"), "« Tout cocher » : l'attendu se lit, le montant reste à taper");
    const moins5 = (Number(total.replace(",", ".")) - 5).toFixed(3).replace(".", ",");
    await groupe.locator("input[name=recu]").fill(moins5);
    verifie((await groupe.locator(".ec-bilan").innerText()).includes("Écart −5,000 TND"), `${moins5} TND reçus : l'écart s'affiche pendant la saisie (−5,000)`);
    await groupe.locator("input[name=reference]").fill("VIR-PARCOURS");
    await capture(page, "gestion-encaissements");
    await envoie(groupe.getByRole("button", { name: /Enregistrer le versement/ }));
    await page.waitForURL(/fait=verse/);
    verifie((await page.locator(".message-succes").innerText()).includes("écart de −5,000 TND"), "le versement est enregistré, son écart annoncé");
    const saisi = page.locator(".ec-versement", { hasText: "VIR-PARCOURS" });
    verifie((await saisi.innerText()).includes("5,000 TND retenus") && (await saisi.innerText()).includes("gerant@maymar.test"), "il entre au journal, avec son auteur");
    await clic(page, saisi.locator("summary", { hasText: "attendu" }));
    // Un geste lourd : il demande d'abord (la même confirmation que tous les retraits).
    await clic(page, saisi.getByRole("button", { name: "Annuler ce versement" }));
    verifie(await saisi.getByRole("dialog").isVisible() && (await saisi.getByRole("dialog").innerText()).includes("Annuler ce versement ?"), "annuler un versement demande d'abord");
    await envoie(saisi.getByRole("button", { name: "Oui, annuler le versement" }));
    await page.waitForURL(/fait=annule/);
    verifie((await page.locator(".ec-versement", { hasText: "VIR-PARCOURS" }).innerText()).includes("Annulé"), "une saisie erronée s'annule : elle reste au journal, barrée");
    verifie((await page.locator(".ec-groupe").first().locator(".ec-colis-ligne").count()) === colis, "ses colis redeviennent à recevoir");
  });

  await etape("ce que garde le livreur, ce qui manque, et le mois en argent (bêta, Slim S013, S025, S035)", async () => {
    await page.goto(`${C}/gestion/maymar/encaissements`, { waitUntil: "networkidle" });
    const groupe = page.locator(".ec-groupe").first();
    // Les colis portés sans rien à encaisser sont dessous : « Tout cocher » ne les prend pas, il faut le vouloir.
    const colis = await groupe.locator(".ec-semaine:not(.ec-sans-rien) .ec-colis-ligne").count();
    const total = Number((await groupe.locator(".ec-groupe-total").innerText()).replace(/[^\d,]/g, "").replace(",", "."));
    const dinars = (n) => n.toFixed(3).replace(".", ",");
    await clic(page, groupe.locator(".ec-tout"));
    await groupe.locator("input[name=frais_colis]").fill("7");
    await clic(page, groupe.getByRole("button", { name: /Il garde autre chose/ }));
    await groupe.locator("input[name=autres_frais]").fill("3");
    await groupe.locator("input[name=autres_raison]").fill("retour d'un colis refusé");
    await groupe.locator("input[name=recu]").fill(dinars(total - 7 * colis - 3 - 11));
    verifie((await groupe.locator(".ec-bilan").innerText()).includes("Il manque 11,000 TND"), "ses 7 dinars par colis et 3 pour un retour, dits : il ne reste que l'argent qui manque (alpha, Nadia N109)");
    await groupe.locator("input[name=reference]").fill("VIR-INCOMPLET");
    await capture(page, "gestion-encaissements-frais", true);
    await envoie(groupe.getByRole("button", { name: /Enregistrer le versement/ }));
    await page.waitForURL(/fait=verse/);
    const saisi = page.locator(".ec-versement", { hasText: "VIR-INCOMPLET" });
    verifie((await saisi.innerText()).includes("Il manque 11,000 TND") && (await saisi.innerText()).includes("dont 3,000 : retour d'un colis refusé"), "au journal, le versement dit ce qui manque, et pour quoi il garde 3 dinars de plus");
    await capture(page, "gestion-versement-incomplet", true);
    await clic(page, saisi.locator("summary", { hasText: "C'étaient des frais ?" }));
    await saisi.locator(".ec-en-frais input[name=montant]").fill("2");
    await saisi.locator(".ec-en-frais input[name=raison]").fill("péage");
    await envoie(saisi.getByRole("button", { name: "Compter en frais" }));
    await page.waitForURL(/fait=en_frais/);
    verifie((await saisi.innerText()).includes("Il manque 9,000 TND"), "2 dinars étaient ses frais, dit après coup : il n'en manque plus que 9 (alpha, Mourad N096)");
    await page.goto(`${C}/gestion/maymar/aujourdhui`, { waitUntil: "networkidle" });
    verifie((await page.locator("main").innerText()).includes("Versement incomplet"), "et Aujourd'hui le rappelle");
    await page.goto(`${C}/gestion/maymar/encaissements`, { waitUntil: "networkidle" });
    await envoie(saisi.getByRole("button", { name: "Ajouter au versement" }));
    await page.waitForURL(/fait=complete/);
    verifie(/Le compte est bon/.test(await saisi.innerText()) && /dont\s9,000\sTND/.test(await saisi.innerText()), "les 9 dinars arrivent : ils s'ajoutent au même versement, rien ne manque plus");
    await clic(page, page.getByRole("link", { name: "Le mois en argent" }));
    await page.waitForURL(/encaissements\/mois/);
    const valeurs = (await page.locator(".bm-table tbody td").allInnerTexts()).map((x) => Number(x.replace(/[\s\u202f\u00a0]/g, "").replace("−", "-").replace(",", ".")));
    const reste = Number((await page.locator(".bm-table tfoot td").innerText()).replace(/[^\d,−]/g, "").replace("−", "-").replace(",", "."));
    verifie(valeurs.length >= 2 && Math.abs(valeurs.reduce((n, x) => n + x, 0) - reste) < 0.001, `le mois, ligne par ligne : la somme fait ce qu'il reste (${reste} TND)`);
    verifie((await page.locator(".bm-table").innerText()).includes("Ce que les livreurs ont gardé"), "ce que les livreurs ont gardé en est déduit");
    verifie(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "rien ne déborde en largeur");
    await capture(page, "gestion-mois-en-argent", true);
    // Tout remettre comme avant : la suite compte ces colis.
    await page.goto(`${C}/gestion/maymar/encaissements`, { waitUntil: "networkidle" });
    await clic(page, saisi.locator("summary", { hasText: "attendu" }));
    await clic(page, saisi.getByRole("button", { name: "Annuler ce versement" }));
    await envoie(saisi.getByRole("button", { name: "Oui, annuler le versement" }));
    await page.waitForURL(/fait=annule/);
    verifie((await page.locator(".ec-groupe").first().locator(".ec-semaine:not(.ec-sans-rien) .ec-colis-ligne").count()) === colis, "annulé, ses colis redeviennent à recevoir");
  });

  await etape("les données de la boutique, dans un tableur", async () => {
    await page.goto(`${C}/gestion/maymar/reglages/donnees`, { waitUntil: "networkidle" });
    const donnees = page.locator("section:has(#t-donnees)");
    // D'abord « Tout, en un seul fichier » (le ZIP) ; dessous, un tableau à la fois.
    const [tout] = await Promise.all([page.waitForEvent("download"), clic(page, donnees.getByRole("link", { name: "Tout télécharger (ZIP)" }))]);
    verifie(/^maymar-donnees-\d{4}-\d{2}-\d{2}\.zip$/.test(tout.suggestedFilename()), `tout d'un coup : ${tout.suggestedFilename()}`);
    const tableaux = await donnees.getByRole("link", { name: "Télécharger (CSV)" }).count();
    verifie(tableaux >= 7, `un tableau à la fois : commandes, articles, clients, catalogue, stock, le SAV (module), les versements des livreurs (${tableaux})`);
    const [telechargement] = await Promise.all([
      page.waitForEvent("download"),
      clic(page, donnees.locator("ul.rg-exports:not(.rg-exports-entier) > li", { hasText: "Commandes" }).first().getByRole("link")),
    ]);
    verifie(/^maymar-commandes-\d{4}-\d{2}-\d{2}\.csv$/.test(telechargement.suggestedFilename()), `un fichier nommé ${telechargement.suggestedFilename()}`);
    const { readFile } = await import("node:fs/promises");
    const texte = await readFile(await telechargement.path(), "utf8");
    const lignes = texte.replace(/^﻿/, "").trim().split("\r\n");
    verifie(texte.startsWith("﻿") && lignes[0].startsWith("Numéro;Date;Statut;"), "UTF-8 avec BOM, point-virgule : Excel l'ouvre tel quel, accents compris");
    verifie(lignes.length === 12 && lignes.slice(1).every((l) => l.startsWith("MAY-")), `les onze commandes de Maymar, une par ligne (${lignes.length - 1})`);
    verifie(/;\d+,\d{3};/.test(lignes[1]), "les montants en « 189,000 »");
    await capture(page, "gestion-donnees");
  });

  /* ---------------- Les clients ---------------- */
  await etape("les clients : qui soigner, de qui se méfier", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Clients" }));
    await page.waitForURL(/\/gestion\/maymar\/clients$/);
    await page.waitForLoadState("networkidle");
    const n = await page.locator(".cat-ligne").count();
    verifie(n >= 5, `les clients de Maymar, ceux qui ont commandé récemment d'abord (${n})`);
    const refus = Number((await page.locator(".onglets a", { hasText: "Avec refus" }).innerText()).match(/\d+/)?.[0] ?? 0);
    await page.goto(`${C}/gestion/maymar/clients?filtre=refus`, { waitUntil: "networkidle" });
    const lignes = await page.locator(".cat-ligne").count();
    verifie(refus >= 1 && lignes === refus && (await page.locator(".cl-liste").innerText()).includes("refus"),
      `l'onglet « Avec refus » : ${refus} client(s), dont celui du colis refusé tout à l'heure, chacun avec son compte de refus`);
    await capture(page, "gestion-clients");
  });

  await etape("un client rencontré au magasin : sa fiche avant sa première commande, ses coordonnées corrigées", async () => {
    await page.goto(`${C}/gestion/maymar/clients`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("link", { name: "Nouveau client" }));
    await page.waitForURL(/\/clients\/nouveau$/);
    await clic(page, page.locator("#nom"));
    await tape(page, "Lina Mejri");
    await clic(page, page.locator("#telephone"));
    await tape(page, "20 999 001");
    await envoie(page.getByRole("button", { name: "Créer le client" }));
    await page.waitForURL(/\/clients\/[0-9a-f-]{36}\?ok=/);
    const tete = (await page.locator(".page-tete").innerText()).replace(/\s+/g, " ");
    verifie((await ok()).includes("« Lina Mejri » est créé") && tete.includes("Lina Mejri") && tete.includes("+216 20 999 001"),
      `le client est créé, sa fiche s'ouvre (« ${await ok()} »)`);
    // Un numéro ne sert qu'à un client.
    const double = await posteBrut(ctx, "/gestion/maymar/clients/nouveau/action", { nom: "Une autre", telephone: "+216 20 999 001", email: "" });
    verifie(double.status === 303 && decodeURIComponent(double.location.replace(/\+/g, " ")).includes("déjà celui d'un client de la boutique : Lina Mejri"),
      `le même numéro une seconde fois : refusé, en nommant le client (${double.status})`);
    // Son nom mal orthographié, son numéro qui change.
    const coordonnees = page.locator("details:has(#t-coordonnees)");
    await clic(page, coordonnees.locator("summary"));
    await coordonnees.locator("#cl-nom").fill("");
    await clic(page, coordonnees.locator("#cl-nom"));
    await tape(page, "Lina Mejri-Ayari");
    await coordonnees.locator("#cl-telephone").fill("");
    await clic(page, coordonnees.locator("#cl-telephone"));
    await tape(page, "20 999 002");
    await envoie(coordonnees.getByRole("button", { name: "Enregistrer" }));
    const apres = (await page.locator(".page-tete").innerText()).replace(/\s+/g, " ");
    verifie((await ok()).includes("Coordonnées enregistrées") && apres.includes("Lina Mejri-Ayari") && apres.includes("+216 20 999 002"),
      `ses coordonnées sont corrigées (${apres.slice(0, 90)})`);
    await capture(page, "gestion-client-coordonnees");
  });

  let ficheClient = "";
  await etape("depuis une commande, la fiche du client", async () => {
    await ouvre(page, 6);
    await clic(page, page.getByRole("link", { name: /Voir sa fiche/ }));
    await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
    await page.waitForLoadState("networkidle");
    ficheClient = page.url();
    verifie(true, "le lien par numéro mène à la fiche (adresse canonique)");
    const verdict = await page.locator(".cl-verdict").innerText();
    verifie(/1 refus sur \d+ livraisons? tentées? \(\d+ %\)/.test(verdict) && (await page.locator(".cl-verdict-chiffres").innerText()).includes("1 refus"),
      `un refus, compté par la base, dit en tête de fiche (« ${verdict.split("\n")[0]} »)`);
    verifie((await page.locator(".cl-commande", { hasText: num(6) }).innerText()).includes("Refusée"), "la commande refusée est dans son historique");
    await capture(page, "gestion-client", true);
  });

  await etape("bloquer un client, motif à l'appui", async () => {
    const confiance = page.locator("section:has(#t-confiance)");
    // Un client « normal » : la confiance est repliée derrière son état, on l'ouvre.
    await clic(page, confiance.locator("summary"));
    await clic(page, confiance.getByText("Bloqué", { exact: true }));
    await envoie(confiance.getByRole("button", { name: "Enregistrer" }));
    verifie((await page.getByRole("alert").innerText()).includes("Dites pourquoi"), "sans motif, pas de blocage");
    await clic(page, page.locator("section:has(#t-confiance)").getByText("Bloqué", { exact: true }));
    await clic(page, page.locator("#motif"));
    await tape(page, "Colis refusé à la porte, ne répond plus");
    await envoie(page.locator("section:has(#t-confiance)").getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("Client bloqué"), `« ${await ok()} »`);
    verifie((await page.locator("h1").innerText()).includes("Bloqué"), "la fiche le dit en tête");
    verifie((await page.locator("section:has(#t-journal)").innerText()).includes("Colis refusé à la porte"), "le motif reste au journal");
    await page.goto(`${C}/gestion/maymar/clients?filtre=bloques`, { waitUntil: "networkidle" });
    verifie(await page.locator(".cat-ligne").count() === 1, "il est dans l'onglet des bloqués");
  });

  await etape("la note de l'équipe, puis rétablir", async () => {
    await page.goto(ficheClient, { waitUntil: "networkidle" });
    await clic(page, page.locator("#note"));
    await tape(page, "Rappeler avant toute nouvelle commande");
    await envoie(page.getByRole("button", { name: "Enregistrer la note" }));
    verifie((await page.locator("#note").inputValue()) === "Rappeler avant toute nouvelle commande", "la note est gardée");
    // Sur sa commande, ce que l'équipe sait de lui : qui appelle, prépare ou livre le lit sans ouvrir sa fiche.
    await ouvre(page, 6);
    const aSavoir = await page.locator(".bo-fiche-cote .bo-a-savoir").innerText();
    verifie(aSavoir.includes("Bloqué pour la vitrine : Colis refusé à la porte") && aSavoir.includes("Rappeler avant toute nouvelle commande"),
      "sur sa commande, la carte du client dit pourquoi il est bloqué, et la note de l'équipe");
    // Il rappelle la boutique : sa commande saisie au téléphone, la même chose sous les yeux pendant l'appel.
    const numeroClient = (await page.locator(".bo-client-texte a").first().innerText()).replace(/\D/g, "").slice(-8);
    await page.goto(`${C}/gestion/maymar/commandes/nouvelle`, { waitUntil: "networkidle" });
    await clic(page, page.getByLabel("Numéro du client"));
    await tape(page, numeroClient);
    const saisie = await page.locator(".sc-client", { hasText: "Bloqué pour la vitrine" }).innerText();
    verifie(saisie.includes("Colis refusé à la porte") && saisie.includes("Rappeler avant toute nouvelle commande"),
      "à la saisie de sa commande aussi : pourquoi il est bloqué, et la note de l'équipe");
    await page.goto(ficheClient, { waitUntil: "networkidle" });
    await clic(page, page.locator("section:has(#t-confiance)").getByText("Normal", { exact: true }));
    await envoie(page.locator("section:has(#t-confiance)").getByRole("button", { name: "Enregistrer" }));
    verifie(!(await page.locator("h1").innerText()).includes("Bloqué"), "rétabli, sans motif à donner");
    await ouvre(page, 6);
    const apres = await page.locator(".bo-fiche-cote .bo-a-savoir").innerText();
    verifie(!apres.includes("Bloqué") && apres.includes("Rappeler avant toute nouvelle commande"), "rétabli : la note reste, la vigilance s'efface");
  });

  /* ---------------- L'équipe (B7) ---------------- */
  const vendeur = `vendeur-${Date.now().toString(36)}@maymar.test`;
  let lienVendeur = "";
  await etape("le propriétaire invite un employé, sans passer par SkanEcom", async () => {
    await page.goto(`${C}/gestion/maymar`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Équipe" }));
    await page.waitForURL(/\/gestion\/maymar\/equipe$/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".membre", { hasText: "gerant@maymar.test" }).innerText()).includes("Vous"), "le propriétaire se voit dans son équipe");
    verifie(await page.locator(".membre", { hasText: "gerant@maymar.test" }).getByRole("button", { name: "Retirer l'accès" }).count() === 0,
      "il ne peut pas se retirer lui-même l'accès");
    await clic(page, page.locator("#email"));
    await tape(page, vendeur);
    await clic(page, page.locator(".role-choix", { hasText: "Préparation" }));
    await envoie(page.getByRole("button", { name: "Inviter" }));
    verifie((await ok()).includes("(Préparation) : envoyez-lui le lien"), `« ${await ok()} »`);
    lienVendeur = (await page.locator("#lien-acces").inputValue()).trim();
    verifie(new URL(lienVendeur).pathname === "/bienvenue" && (new URL(lienVendeur).searchParams.get("jeton") ?? "").length > 40,
      "un lien d'invitation, à transmettre par WhatsApp");
    verifie((await page.locator(".membre", { hasText: vendeur }).innerText()).includes("Invitation en attente"), "l'employé est en attente");
    await capture(page, "gestion-equipe");
    // Le même lien, envoyé aussi par e-mail : au nom de Maymar, pas de SkanEcom.
    await envoie(page.getByRole("button", { name: "Envoyer par e-mail" }));
    verifie((await ok()).includes(`Lien envoyé par e-mail à ${vendeur}`), `« ${await ok()} »`);
    const rendu = await (await fetch(`${process.env.RELAIS ?? "http://127.0.0.1:54321"}/email-dev/rendu/dernier?email=${encodeURIComponent(vendeur)}`)).json();
    verifie(rendu.nom === "Maymar" && rendu.sujet.includes("Maymar") && rendu.texte.includes(lienVendeur),
      `l'e-mail part au nom de la boutique (« ${rendu.nom} », « ${rendu.sujet} »), avec le lien`);
  });

  // Le téléphone de l'employé reste ouvert, connecté : son accès retiré plus bas doit s'y voir aussitôt.
  let telVendeur = null, pageVendeur = null;
  await etape("l'employé ouvre son lien et arrive dans le backoffice", async () => {
    const tel = telVendeur = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const p = pageVendeur = await tel.newPage();
    t.espion(p, "vendeur", attendue);
    await p.goto(lienVendeur, { waitUntil: "networkidle" });
    await p.locator("#mot_de_passe").fill("le colis part demain");
    await p.locator("#confirmation").fill("le colis part demain");
    await p.getByRole("button", { name: "Enregistrer et entrer" }).tap();
    await entre(p, "maymar");
    verifie(true, "son mot de passe choisi, il entre dans le backoffice de Maymar");
    await p.goto(`${C}/gestion/maymar/equipe`, { waitUntil: "networkidle" });
    const reserve = (await p.locator(".avis-reserve").innerText().catch(() => "")).replace(/\s+/g, " ");
    verifie(/\/gestion\/maymar\?reserve=equipe$/.test(p.url()) && reserve.includes("« Équipe » n'est pas ouvert à votre rôle"),
      `la page de l'équipe n'est pas pour ce rôle : le renvoi le dit (« ${reserve.slice(0, 90)} »)`);
    await page.reload({ waitUntil: "networkidle" });
    verifie((await page.locator(".membre", { hasText: vendeur }).innerText()).includes("Actif"), "chez le propriétaire, l'invitation est acceptée");
    verifie(await page.locator("#lien-acces").count() === 0, "le lien qui a servi n'est plus affiché");
  });

  await etape("changer son rôle, puis lui retirer l'accès", async () => {
    await page.locator(".membre", { hasText: vendeur }).locator("select[name=role]").selectOption("confirmateur");
    await envoie(page.locator(".membre", { hasText: vendeur }).getByRole("button", { name: "Changer" }));
    verifie((await ok()).includes("passe en « Confirmation »"), `« ${await ok()} »`);
    await clic(page, page.locator(".membre", { hasText: vendeur }).getByRole("button", { name: "Retirer l'accès", exact: true }));
    const demande = page.locator(".membre", { hasText: vendeur }).getByRole("dialog");
    verifie(await demande.isVisible() && (await demande.innerText()).includes(`Retirer l'accès de ${vendeur} ?`), "retirer l'accès demande d'abord, en nommant la personne");
    await envoie(demande.getByRole("button", { name: "Oui, retirer l'accès" }));
    verifie((await ok()).includes("n'a plus accès"), `« ${await ok()} »`);
    // Sur son téléphone, toujours connecté : la page suivante ne s'ouvre plus.
    if (pageVendeur) {
      await pageVendeur.goto(`${C}/gestion/maymar`, { waitUntil: "networkidle" });
      const ecran = (await pageVendeur.locator("main, body").first().innerText()).replace(/\s+/g, " ");
      verifie(ecran.includes("L'équipe de Maymar a retiré l'accès"), "et la porte dit qui le lui a retiré, et comment le retrouver");
      verifie(!/\/gestion\/maymar$/.test(new URL(pageVendeur.url()).pathname), `l'employé, encore connecté, perd l'accès aussitôt : ${new URL(pageVendeur.url()).pathname} — « ${ecran.slice(0, 120)} »`);
      await capture(pageVendeur, "equipe-acces-retire-telephone");
      await telVendeur.close();
    }
    await page.locator(".membre", { hasText: "gerant@maymar.test" }).locator("select[name=role]").selectOption("admin");
    await envoie(page.locator(".membre", { hasText: "gerant@maymar.test" }).getByRole("button", { name: "Changer" }));
    verifie((await page.getByRole("alert").innerText()).includes("au moins un propriétaire actif"), "le seul propriétaire ne se rétrograde pas");
  });

  await etape("la comptable, en lecture seule : elle consulte, rien ne l'appelle à agir", async () => {
    const comptable = `comptable-${Date.now()}@maymar.test`;
    await page.goto(`${C}/gestion/maymar/equipe`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#email"));
    await tape(page, comptable);
    await clic(page, page.locator("#nom-membre"));
    await tape(page, "Sonia Mejri");
    await clic(page, page.locator(".role-choix", { hasText: "Lecture seule" }));
    await envoie(page.getByRole("button", { name: "Inviter" }));
    const lien = (await page.locator("#lien-acces").inputValue()).trim();
    // Son nom signe ses gestes, pas son adresse (alpha, mourad N012) : donné à l'invitation, changé dans la liste.
    const elle = page.locator(".membre", { hasText: comptable });
    verifie((await elle.locator(".membre-nom").innerText()).trim() === "Sonia Mejri", "la liste montre son nom, l'adresse dessous");
    await clic(page, elle.getByRole("button", { name: "Changer le nom de Sonia Mejri" }));
    await elle.getByLabel("Son nom").fill("Sonia Mejri Ben Amor");
    await capture(page, "gestion-equipe-nom");
    await envoie(elle.getByRole("dialog").getByRole("button", { name: "Enregistrer" }));
    verifie((await ok()).includes("« Sonia Mejri Ben Amor »") && (await elle.locator(".membre-nom").innerText()).trim() === "Sonia Mejri Ben Amor", `« ${await ok()} »`);
    const bureau = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
    const p = await bureau.newPage();
    t.espion(p, "comptable", attendue);
    await p.goto(lien, { waitUntil: "networkidle" });
    await p.locator("#mot_de_passe").fill("les comptes du mois");
    await p.locator("#confirmation").fill("les comptes du mois");
    await clic(p, p.getByRole("button", { name: "Enregistrer et entrer" }));
    await entre(p, "maymar");
    await p.goto(`${C}/gestion/maymar?etape=a_confirmer`, { waitUntil: "networkidle" });
    verifie(await p.locator(".bo-ligne").count() > 0 && await p.locator(".bo-appel").count() === 0 && await p.locator(".bo-premier").count() === 0,
      "la liste à confirmer : les commandes, sans bouton d'appel ni « à appeler en premier »");
    verifie(await p.locator(".app-cote .app-nav-compte").count() === 0, "ni « à confirmer » ni SAV à rappeler en pastille dans le menu");
    await p.goto(`${C}/gestion/maymar/aujourdhui`, { waitUntil: "networkidle" });
    const jour = await p.locator("main").innerText();
    verifie(/Commandes? à confirmer/.test(jour) && !jour.includes("Imprimer les bordereaux") && !jour.includes("Réceptionner une livraison"),
      "« Aujourd'hui » : ce qui attend l'équipe, sans les gestes de la préparation");
    await capture(p, "gestion-lecture-aujourdhui");
    await bureau.close();
  });

  await etape("la fiche client sur téléphone", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(ficheClient, { waitUntil: "networkidle" });
    const deborde = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    verifie(!deborde, "rien ne déborde en largeur");
    await capture(page, "gestion-client-telephone");
    await page.setViewportSize({ width: 1440, height: 900 });
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
console.log("\n== 3. L'employé des appels, sur téléphone ==");
if (section("3")) {
  const ctx = await navigateur.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR",
  });
  const page = await ctx.newPage();
  // La connexion coupée exprès (plus bas) : ses erreurs de réseau sont attendues.
  let horsLigne = false;
  t.espion(page, "appels-telephone", (u, x) => horsLigne || attendue(u, x));

  await etape("la liste au doigt, l'appel en un geste", async () => {
    await connexion(page, "appels@maymar.test", true);
    await entre(page, "maymar");
    const deborde = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    verifie(!deborde, "pas de défilement horizontal");
    const appel = await page.locator(".bo-ligne", { hasText: num(9) }).locator(".bo-appel").getAttribute("href");
    verifie(appel === "tel:+21622487190", `le bouton d'appel compose le numéro (${appel})`);
    await capture(page, "gestion-telephone-liste");
  });

  await etape("le backoffice s'installe sur le téléphone : manifeste au nom de la boutique, icônes, écran hors connexion", async () => {
    const lien = await page.locator('link[rel="manifest"]').first().getAttribute("href");
    verifie(lien === "/gestion/application.webmanifest?b=maymar" && (await page.locator('head link[rel="manifest"]').count()) === 1,
      `la page déclare son manifeste, dans son en-tête (${lien})`);
    const m = await page.evaluate(async (u) => (await fetch(u, { credentials: "include" })).json(), lien);
    verifie(m.name === "Maymar — gestion" && m.short_name === "Maymar" && m.display === "standalone" && m.start_url === "/gestion/maymar/entree" && m.scope === "/",
      `le manifeste porte le nom de la boutique et ouvre son backoffice (${m.name}, ${m.start_url})`);
    verifie(["192x192", "512x512"].every((x) => m.icons.some((i) => i.sizes === x && i.purpose === "any" && i.type === "image/png")) && m.icons.some((i) => i.purpose === "maskable"),
      "il déclare les icônes qu'Android exige (192 et 512 px) et celle à bords rognés");
    const anonyme = await page.evaluate(async (u) => (await fetch(u, { credentials: "omit" })).json(), lien);
    verifie(anonyme.name === "Backoffice SkanEcom" && anonyme.start_url === "/gestion", `sans session, le manifeste ne dit pas le nom de la boutique (${anonyme.name})`);
    const icones = await page.evaluate(async () => {
      const r = {};
      for (const t of ["192", "512", "masque", "apple"]) {
        const b = await (await fetch(`/gestion/icone.png?t=${t}`)).blob();
        const i = await createImageBitmap(b);
        r[t] = `${b.type} ${i.width}x${i.height}`;
      }
      return r;
    });
    verifie(icones["192"] === "image/png 192x192" && icones["512"] === "image/png 512x512" && icones.masque === "image/png 512x512" && icones.apple === "image/png 180x180",
      `les icônes ont la taille qu'elles déclarent (${Object.values(icones).join(", ")})`);
    // La mesure de couverture (COUVERTURE) coupe les service workers pour voir chaque envoi de
    // formulaire : ces contrôles-là se font dans les passages ordinaires.
    if (process.env.COUVERTURE) console.log("  (mesure de couverture : service worker coupé, contrôles hors connexion sautés)");
    else {
      const sw = await page.evaluate(async () => {
        const r = await navigator.serviceWorker.ready;
        return { portee: new URL(r.scope).pathname, garde: Boolean(await caches.match("/gestion/hors-ligne.html")), tout: (await caches.keys()).length };
      });
      verifie(sw.portee === "/gestion/" && sw.garde && sw.tout === 1, `le service worker tient /gestion/ et ne garde que l'écran hors connexion (${sw.tout} cache)`);
      // Une page demandée sans réseau : l'écran « Pas de connexion », pas une page d'erreur du navigateur.
      // Dans un navigateur à part : couper le réseau d'une page (setOffline) ne coupe pas celui de son
      // service worker, qui irait chercher la page quand même. On coupe donc SA demande à lui — ce que
      // Playwright ne sait faire que pour un service worker né avec ce réglage.
      process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
      const coupe = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" });
      try {
        const q = await coupe.newPage();
        // La page de connexion l'installe déjà : l'écran hors connexion vaut avant même d'être entré.
        await q.goto(`${C}/connexion`, { waitUntil: "networkidle" });
        await q.waitForFunction(async () => Boolean((await navigator.serviceWorker.getRegistration("/gestion/"))?.active), null, { timeout: 15000 });
        await coupe.route("**/gestion/maymar/produits", (r) => r.abort("internetdisconnected"));
        await q.goto(`${C}/gestion/maymar/produits`, { waitUntil: "domcontentloaded" }).catch(() => {});
        verifie((await q.locator("h1").innerText().catch(() => "")) === "Pas de connexion" && (await q.getByRole("button", { name: "Réessayer" }).count()) === 1,
          "sans réseau, une page demandée montre « Pas de connexion » et de quoi réessayer");
        await capture(q, "gestion-telephone-application-hors-ligne");
      } finally {
        delete process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS;
        await coupe.close();
      }
    }
    await page.goto(`${C}/gestion/maymar/compte`, { waitUntil: "networkidle" });
    const carte = page.locator("#application");
    verifie((await carte.innerText()).includes("Sur votre téléphone") && (await carte.innerText()).includes("Maymar"), "« Mon compte » propose d'installer le backoffice sur le téléphone");
    await carte.scrollIntoViewIfNeeded();
    await capture(page, "gestion-telephone-application");
    await entre(page, "maymar");
  });

  await etape("« à rappeler », depuis la fiche", async () => {
    await page.locator(".bo-ligne-lien", { hasText: num(9) }).tap();
    await page.waitForURL(new RegExp(`commandes/${num(9)}$`));
    await capture(page, "gestion-telephone-fiche");
    await page.locator("#note-appel").tap();
    await tape(page, "Rappeler à 18 h");
    await t.envoie(page, () => page.getByRole("button", { name: "À rappeler" }).tap());
    await page.waitForURL(/fait=appel-rappeler/);
    verifie((await message(page)).includes("à rappeler"), "noté : à rappeler");
    await capture(page, "gestion-telephone-rappeler");
  });

  await etape("la connexion coupe au moment de confirmer : c'est dit, et la page se recharge d'un toucher", async () => {
    horsLigne = true;
    await ctx.setOffline(true);
    const bouton = page.getByRole("button", { name: "Confirmée" });
    await bouton.scrollIntoViewIfNeeded();
    await bouton.tap();
    const avis = page.locator(".geste-coupure");
    await avis.waitFor({ timeout: 15000 });
    verifie((await avis.innerText()).includes("c'est peut-être enregistré"), `« ${(await avis.innerText()).replace(/\s+/g, " ")} »`);
    await capture(page, "gestion-telephone-hors-ligne");
    await ctx.setOffline(false);
    await avis.getByRole("button", { name: "Recharger la page" }).tap();
    await page.waitForLoadState("networkidle");
    horsLigne = false;
    verifie((await page.locator("h1").innerText()).includes("À confirmer"), "rechargée : la commande dit où elle en est (rien n'était parti)");
  });

  await etape("au rappel, la cliente change d'avis : une autre couleur, deux au lieu d'une", async () => {
    const bouton = page.getByRole("button", { name: "Modifier les articles" });
    await bouton.scrollIntoViewIfNeeded();
    await bouton.tap();
    const sel = page.locator(".bo-modif-ligne select").first();
    const options = await sel.locator("option").allInnerTexts();
    verifie(options.every((o) => /en stock|épuisé/.test(o)), `chaque déclinaison dit son stock (${options.length})`);
    await sel.selectOption({ label: options.find((o) => o.includes("Gris")) });
    const q = page.locator(".bo-modif-qte input").first();
    await q.tap();
    await q.fill("2");
    const avant = (await page.locator(".bo-totaux .bo-total dd").innerText()).replace(/\s+/g, " ");
    await page.getByRole("button", { name: "Voir le nouveau total" }).tap();
    const total = page.locator(".bo-modif-total .bo-total dd");
    await total.waitFor();
    verifie(/→/.test(await total.innerText()), `le nouveau total, avant d'enregistrer : ${(await total.innerText()).replace(/\s+/g, " ")}`);
    verifie((await page.locator(".bo-totaux .bo-total dd").innerText()).replace(/\s+/g, " ") === avant, "rien n'est encore enregistré");
    verifie(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde au téléphone");
    await capture(page, "gestion-telephone-modifier");
    await page.getByRole("button", { name: "Enregistrer la modification" }).tap();
    await page.waitForURL(/fait=modifiee/);
    verifie((await message(page)).includes("Commande modifiée"), `« ${await message(page)} »`);
    const ligne = (await page.locator(".bo-article").first().innerText()).replace(/\s+/g, " ");
    verifie(/Gris/.test(ligne) && /^2 /.test(ligne), `la fiche suit : ${ligne.slice(0, 80)}`);
    verifie((await page.locator(".bo-journal").innerText()).includes("Modifiée — 1 × Valise cabine business"), "le journal garde avant → après");
    verifie(await page.locator(".bo-modif").count() === 0, "l'éditeur s'est refermé");
  });

  // « Je vous offre la livraison » : sur la même commande, sans l'annuler (alpha, Nadia N099). La remise est à la direction.
  await etape("et la livraison, offerte après coup, avec une remise", async () => {
    verifie(await page.getByRole("button", { name: "Modifier les articles", exact: true }).count() === 1, "l'employé des appels change les articles, pas le prix");
    const ctxD = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const d = await ctxD.newPage();
    t.espion(d, "prix-telephone", attendue);
    // La double authentification enregistrée en section 2 se retire : elle est de nouveau proposée, et cette scène n'en parle pas.
    await sansDoubleAuthentification("gerant@maymar.test");
    await connexion(d, "gerant@maymar.test", true);
    await d.waitForURL(/double-authentification/, { timeout: 15000 });
    await d.getByRole("button", { name: "Plus tard" }).tap();
    await entre(d, "maymar");
    await d.goto(new URL(page.url()).origin + new URL(page.url()).pathname, { waitUntil: "networkidle" });
    const total = () => d.locator(".bo-totaux .bo-total dd").innerText().then((x) => x.replace(/\s+/g, " "));
    const depart = await total();
    const voir = d.getByRole("button", { name: "Voir le nouveau total" });
    const change = async (offerte, remise) => {
      await d.getByLabel("Livraison offerte").setChecked(offerte);
      await d.getByLabel(/^Remise accordée/).fill(remise);
      await voir.tap();
      await d.locator(".bo-modif-total").waitFor();
    };
    // L'éditeur se ferme avant que la fiche se relise : c'est son total qui dit qu'elle est à jour, la deuxième fois aussi
    // (l'adresse porte déjà « modifiée »).
    const enregistre = async (attendu) => {
      await d.getByRole("button", { name: "Enregistrer la modification" }).tap();
      await d.locator(".bo-totaux .bo-total dd", { hasText: attendu }).waitFor({ timeout: 15000 });
    };
    await d.getByRole("button", { name: "Modifier les articles ou le prix" }).tap();
    verifie(await voir.isDisabled(), "rien de changé : rien à chiffrer");
    await d.getByLabel(/^Remise accordée/).fill("dix");
    verifie(await voir.isDisabled() && (await d.locator(".bo-modif .sc-erreur-champ").innerText()).includes("Un montant en dinars"), "une remise illisible : dite sous le champ");
    await change(true, "5");
    const vu = (await d.locator(".bo-modif-total").innerText()).replace(/\s+/g, " ");
    verifie(/Livraison.*Offerte/i.test(vu) && /Remise.*−5,000/.test(vu), `le chiffrage : ${vu}`);
    verifie(await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde au téléphone");
    await d.getByLabel(/^Remise accordée/).scrollIntoViewIfNeeded();
    await capture(d, "gestion-telephone-ajuster");
    await enregistre(vu.match(/→ (\S+)/)[1]);
    const journal = (await d.locator(".bo-journal").innerText()).replace(/\s+/g, " ");
    verifie(/livraison offerte, remise de 5,000/.test(journal), "l'historique le dit, avant et après");
    await d.getByRole("button", { name: "Modifier les articles ou le prix" }).tap();
    await change(false, "");
    await enregistre(depart.split(" ")[0]);
    verifie(await total() === depart, `les deux retirées, le prix revient : ${await total()}`);
    await ctxD.close();
    await page.reload({ waitUntil: "networkidle" });
  });

  await etape("et une autre adresse : chez sa sœur, à Sfax", async () => {
    const bouton = page.getByRole("button", { name: "Changer l'adresse" });
    await bouton.scrollIntoViewIfNeeded();
    await bouton.tap();
    // (la carte « Facture » a aussi sa ville, repliée)
    const champ = async (libelle, v) => { const c = page.locator(".bo-modif").getByLabel(libelle, { exact: true }); await c.tap(); await c.fill(""); await tape(page, v); };
    await champ("Adresse", "12 rue Habib Thameur");
    await champ("Ville", "Sfax");
    await champ("Code postal", "3000");
    await page.getByLabel("Gouvernorat").selectOption("sfax");
    await page.getByRole("button", { name: "Voir les frais" }).tap();
    const frais = page.locator(".bo-modif-total");
    await frais.waitFor();
    verifie(/Livraison/.test(await frais.innerText()), `les frais du nouveau gouvernorat, avant d'enregistrer : ${(await frais.innerText()).replace(/\s+/g, " ")}`);
    verifie(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde au téléphone");
    await capture(page, "gestion-telephone-adresse");
    await page.getByRole("button", { name: "Enregistrer l'adresse" }).tap();
    await page.waitForURL(/fait=adresse/);
    verifie((await message(page)).includes("Adresse changée"), `« ${await message(page)} »`);
    verifie((await page.locator(".bo-adresse").innerText()).includes("12 rue Habib Thameur"), "la fiche montre la nouvelle adresse");
    verifie((await page.locator(".bo-journal").innerText()).includes("Adresse changée"), "le journal garde l'ancienne et la nouvelle");
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
console.log("\n== 4. Le gérant de la quincaillerie : un devis chiffré et envoyé ==");
if (section("4")) {
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "gerant-quincaillerie");

  await etape("connexion, double authentification", async () => {
    await connexion(page, "gerant@quincaillerie.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/gestion\/quincaillerie-demo\/compte/, { timeout: 15000 });
    verifie(true, "le propriétaire de la quincaillerie entre dans son backoffice (ses codes de secours d'abord)");
    await page.goto(`${C}/gestion/quincaillerie-demo`, { waitUntil: "networkidle" });
  });

  await etape("les devis : la demande du plombier, chiffrée et envoyée", async () => {
    const nav = page.getByRole("navigation").getByRole("link", { name: /^Devis/ }).first();
    verifie((await nav.innerText()).includes("1"), "« Devis » porte la pastille de la demande à chiffrer");
    await clic(page, nav);
    await page.waitForURL(/\/devis$/);
    await page.waitForLoadState("networkidle");
    await capture(page, "gestion-devis-liste");
    await clic(page, page.locator(".dv-ligne-lien", { hasText: "DEV-00001" }));
    await page.waitForURL(/\/devis\/DEV-00001$/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".dv-demande").innerText()).includes("salles de bains"), "la fiche : ce que le client a écrit");
    verifie((await page.locator(".dv-ligne").count()) === 3, "trois lignes, chacune avec son stock et son prix catalogue");
    const premier = page.locator(".dv-ligne input[name^='prix:']").first();
    verifie((await premier.inputValue()) === "19,000", "le prix pro est proposé d'emblée (la boîte de 200 vis : 19,000)");
    await clic(page, page.locator("#dv-remise"));
    await tape(page, "10");
    await clic(page, page.getByRole("button", { name: "Appliquer à toutes les lignes" }));
    // Sur le prix proposé, pro compris (revue de Luna) : une « remise » ne fait plus payer un pro plus cher.
    verifie((await premier.inputValue()) === "17,100", "10 % sous le prix proposé, le prix pro ici (19,000 → 17,100)");
    await clic(page, page.locator("input[name=frais_mode][value=offerte]"));
    verifie((await page.locator(".dv-ecart dd").innerText()).startsWith("−"), "l'écart au catalogue se lit pendant la saisie");
    await capture(page, "gestion-devis-chiffrage");
    await t.envoie(page, page.getByRole("button", { name: "Envoyer le devis" }));
    await page.waitForURL(/ok=/, { timeout: 15000 });
    verifie((await page.locator(".message-succes").first().innerText()).includes("Devis prêt"), "prêt : le client le voit dans son compte ; sans adresse, son lien part par WhatsApp");
    const wa = decodeURIComponent((await page.locator("a[href^='https://wa.me/']").first().getAttribute("href")) ?? "");
    verifie(wa.includes("Votre devis DEV-00001 est prêt") && /\/devis\/[0-9a-f]{64}/.test(wa), "le message WhatsApp est prêt, avec le total, la validité et le lien pour répondre");
    verifie((await page.locator(".ui-etat", { hasText: "Envoyé" }).count()) >= 1, "la fiche dit « Envoyé »");
    await capture(page, "gestion-devis-envoye");
  });

  // Les pages s'écrivent dans l'éditeur de la vitrine (panneau Pages), à
  // côté de la vraie vitrine, et partent en ligne avec le reste à « Publier ».
  const VQ = t.adresse("quincaillerie.localhost");
  const cadreQ = () => page.frames().find((f) => f.url().startsWith(VQ));
  const etatPage = () => page.locator(".pp-etat-envoi").innerText().catch(() => "");

  await etape("les pages de la boutique, dans l'éditeur : les siennes, les modèles, celles d'office", async () => {
    verifie(await page.locator(".app-cote a[href$='/pages']").count() === 0, "plus d'écran « Pages » à part : elles sont dans l'éditeur");
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Éditeur de la vitrine" }));
    await page.waitForURL(/\/apparence/);
    await page.waitForLoadState("networkidle");
    await clic(page, page.getByRole("tab", { name: "Pages" }));
    const titres = await page.locator(".pp-ligne-texte b").allInnerTexts();
    verifie(titres.join(" · ") === "Questions fréquentes · Le magasin", `ses deux pages, dans l'ordre du pied de page (${titres.join(" · ")})`);
    verifie(await page.locator(".pp-modeles .ac-modele", { hasText: "Livraison et retours" }).count() === 1, "le modèle qu'elle n'a pas encore écrit lui est proposé");
    await clic(page, page.locator(".pp-office summary"));
    verifie((await page.locator(".pp-office").innerText()).includes("Garantie et SAV"), "les pages d'office, dont la garantie (module SAV), avec leurs réglages");
    await capture(page, "gestion-pages", true);
  });

  await etape("une page d'après un modèle : créée, écrite à côté de la vitrine, publiée", async () => {
    await clic(page, page.locator(".pp-modeles .ac-modele", { hasText: "Livraison et retours" }));
    verifie(await page.locator("#pp-nouveau-slug").inputValue() === "livraison-et-retours", "l'adresse est posée");
    await page.locator("#pp-nouveau-slug").fill("contact");
    await clic(page, page.getByRole("button", { name: "Créer la page" }));
    verifie((await page.locator(".pp-ecriture .pg-erreur").first().innerText().catch(() => "")).includes("déjà une page"),
      "« /contact » : refusée sous le champ, avant tout envoi");
    await page.locator("#pp-nouveau-slug").fill("livraison-et-retours");
    await clic(page, page.getByRole("button", { name: "Créer la page" }));
    const corps = page.locator("#pp-corps");
    await corps.waitFor({ timeout: 10000 });
    verifie(await attend(() => page.evaluate(() => document.activeElement?.id === "pp-t-page"), 3000),
      "créée : le curseur est sur le titre de la page (le bouton disparu, il tombait sur la page entière)");
    verifie((await corps.inputValue()).includes("au magasin de Sfax"), "le texte vient des réglages : le retrait au magasin de Sfax");
    verifie(((await corps.inputValue()).split("## Retrait")[0].match(/dès \S+\sTND/g) ?? []).length === 1, "le seuil de la livraison offerte n'y est dit qu'une fois");
    await page.locator("#pp-titre").press("Enter");
    await pause(600);
    verifie(!(await page.locator(".ap-retour").first().innerText().catch(() => "")).includes("publiée") && await page.locator("#pp-titre").count() === 1,
      "Entrée dans le titre : rien n'est publié, l'écriture reste ouverte");
    verifie(await attend(async () => (cadreQ()?.url() ?? "").includes("/livraison-et-retours"), 12000), "la vitrine du cadre ouvre la page neuve, encore hors ligne");
    verifie(await attend(async () => ((await cadreQ()?.locator("h1").first().innerText().catch(() => "")) ?? "").includes("Livraison"), 12000),
      "et la montre telle qu'elle sera");
    await clic(page, corps);
    await page.keyboard.press("Control+End");
    await tape(page, "\n\nUne question ? Appelez le magasin.");
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("Control+b");
    await pause(300);
    verifie((await corps.inputValue()).endsWith("**Une question ? Appelez le magasin.**"), "Ctrl+B met la ligne choisie en gras");
    verifie(await attend(async () => (await etatPage()).includes("Dans le brouillon"), 12000), "une seconde plus tard : dans le brouillon");
    verifie(await attend(async () => ((await cadreQ()?.locator("main strong", { hasText: "Appelez le magasin" }).count().catch(() => 0)) ?? 0) === 1, 12000),
      "la vitrine du cadre suit la frappe");
    // Par le navigateur : lui seul résout les domaines *.localhost des boutiques.
    const visiteur = await ctx.newPage();
    const avant = await visiteur.goto(`${VQ}/livraison-et-retours?apercu=fin`, { waitUntil: "domcontentloaded" });
    verifie(avant?.status() === 404, `hors ligne tant que ce n'est pas publié (HTTP ${avant?.status()})`);
    await visiteur.close();
    await capture(page, "gestion-page-brouillon", true);
    await clic(page, page.getByRole("button", { name: "Publier" }));
    verifie(await attend(async () => (await page.locator(".ap-retour").first().innerText().catch(() => "")).includes("publiée"), 10000), "« Publier » : la page part avec le reste");
    const vitrine = await ctx.newPage();
    const r = await vitrine.goto(`${VQ}/livraison-et-retours?apercu=fin`, { waitUntil: "domcontentloaded" });
    verifie(r?.status() === 200 && (await vitrine.locator("main").innerText()).includes("Appelez le magasin"), `la vitrine la sert à son adresse, aussitôt (HTTP ${r?.status()})`);
    verifie((await vitrine.locator("footer[data-zone=pied]").innerText()).includes("Livraison et retours"), "et son lien est au pied de page");
    await vitrine.close();
  });

  await etape("deux écrans sur la même page : pas d'écrasement", async () => {
    const autre = await ctx.newPage();
    t.espion(autre, "gerant-quincaillerie-2");
    await autre.goto(page.url().replace(/\?.*$/, "") + "?panneau=pages", { waitUntil: "networkidle" });
    await autre.locator(".pp-ligne", { hasText: "Livraison et retours" }).click();
    await autre.locator("#pp-titre").fill("Livraison, retrait et retours");
    await autre.locator(".pp-etat-envoi", { hasText: "Dans le brouillon" }).waitFor({ timeout: 12000 });
    await autre.getByRole("button", { name: "Publier" }).click();
    await autre.locator(".ap-retour", { hasText: "publiée" }).waitFor({ timeout: 12000 });
    await autre.close();
    await page.locator("#pp-titre").fill("Livraison et retours, en bref");
    verifie(await attend(async () => (await etatPage()).includes("modifiée entre-temps"), 12000), "l'écran périmé est refusé, avec la marche à suivre");
    verifie(await page.locator("#pp-titre").inputValue() === "Livraison et retours, en bref", "et rien de ce qui a été tapé n'est perdu");
  });

  await etape("ranger, puis retirer une page", async () => {
    // Des changements non partis : le navigateur demande avant de partir.
    page.once("dialog", (d) => d.accept());
    await page.goto(page.url().replace(/\?.*$/, "") + "?panneau=pages", { waitUntil: "networkidle" });
    await t.envoie(page, page.getByRole("button", { name: "Monter « Livraison, retrait et retours »" }));
    verifie(await attend(async () => (await page.locator(".pp-ligne-texte b").allInnerTexts())[1] === "Livraison, retrait et retours", 8000),
      `montée d'un cran (${(await page.locator(".pp-ligne-texte b").allInnerTexts()).join(" · ")})`);
    verifie(await attend(async () => (await page.evaluate(() => document.activeElement?.getAttribute("data-geste"))) !== null, 3000), "le focus reste sur les flèches");
    await clic(page, page.locator(".pp-ligne", { hasText: "Livraison, retrait et retours" }));
    await clic(page, page.getByRole("button", { name: /^Retirer « Livraison, retrait et retours »/ }));
    await clic(page, page.getByRole("button", { name: "Retirer la page" }));
    verifie(await attend(async () => (await page.locator(".pp-ligne").count()) === 2, 10000), "retirée : la liste revient à deux pages");
    const visiteur = await ctx.newPage();
    const r = await visiteur.goto(`${VQ}/livraison-et-retours?apercu=fin`, { waitUntil: "domcontentloaded" });
    verifie(r?.status() === 404, `et la boutique ne la sert plus (HTTP ${r?.status()})`);
    await visiteur.close();
  });
  await ctx.close();
}

console.log("\n== 4 bis. La gérante de Maison Selma : codes promo, prix barrés, réassort ==");
if (section("4bis")) {
  // Selma a le module promotions (supabase/seed-promotions.sql). En CI, le
  // parcours de commande a pu se servir de BIENVENUE10 avant : rien ici ne
  // compte sur ses chiffres, seulement sur ceux des soldes de l'été (finis).
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "gerante-selma");
  const carte = (code) => page.locator(".pm-carte", { has: page.locator(".pm-ticket", { hasText: new RegExp(`^${code}$`) }) });
  const nouveau = () => page.locator("#nouveau form");

  await etape("connexion, double authentification", async () => {
    await connexion(page, "gerant@selma.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    await entre(page, "maison-selma");
    verifie(true, "la gérante de Maison Selma entre dans son backoffice");
  });

  await etape("ses codes, et ce qu'ils ont rapporté", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Promotions" }));
    await page.waitForURL(/\/promotions$/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".pm-section").first().locator(".pm-carte").count()) >= 4, "les codes en cours d'abord (quatre au jeu de démo)");
    verifie((await carte("VENTE-PRIVEE").locator(".ui-etat").innerText()).includes("Programmé"), "la vente privée attend son premier jour : programmée");
    const ete = (await carte("ETE25").innerText()).replace(/\s+/g, " ");
    verifie(ete.includes("Terminé") && ete.includes("3 commandes") && ete.includes("184,250"), `les soldes de l'été : finis, trois commandes, la remise accordée (${ete.slice(0, 140)})`);
    verifie((await carte("ETE25").getByRole("button", { name: "Couper" }).count()) === 0 && (await carte("ETE25").getByRole("button", { name: "Retirer" }).count()) === 0,
      "un code fini par ses dates se règle (pour le prolonger) ; il a servi : il ne se retire pas");
    const partage = decodeURIComponent((await carte("LIVRAISON").locator("a[href^='https://wa.me/']").getAttribute("href")) ?? "");
    verifie(partage.includes("code LIVRAISON") && partage.includes("la livraison offerte"), "« Partager » : le message WhatsApp prêt, avec le code et ce qu'il offre");
    await capture(page, "gestion-codes-promo", true);
  });

  await etape("un code créé au clavier, coupé, refusé en double, retiré", async () => {
    verifie(!(await page.locator("details#nouveau").evaluate((d) => d.open)), "le formulaire d'un nouveau code attend, replié, en tête de la liste");
    await clic(page, page.locator(".page-actions").getByRole("button", { name: "Nouveau code" }));
    verifie(await page.locator("details#nouveau").evaluate((d) => d.open) && await page.evaluate(() => document.activeElement?.getAttribute("name") === "code"),
      "« Nouveau code » l'ouvre, le curseur dans le code");
    await clic(page, nouveau().getByLabel("Le code"));
    await tape(page, "rentree 15");
    verifie((await nouveau().getByLabel("Le code").inputValue()) === "RENTREE15", "tapé « rentree 15 » : écrit RENTREE15, en capitales, sans espace");
    await clic(page, nouveau().getByLabel(/^Un montant/));
    await clic(page, nouveau().getByLabel("Le montant"));
    await tape(page, "15");
    await clic(page, nouveau().getByLabel(/^Dès/));
    await tape(page, "120");
    await t.envoie(page, nouveau().getByRole("button", { name: "Créer le code" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("Code RENTREE15 créé"), "créé : la page le dit");
    // Le défilement vers le code est doux (sauf « réduire les animations ») :
    // on le laisse arriver, comme l'œil qui le suit.
    const vu = await page.waitForFunction(() => {
      const c = document.activeElement?.closest(".pm-carte");
      const r = c?.getBoundingClientRect();
      return Boolean(c?.textContent?.includes("RENTREE15") && r && r.top >= 0 && r.bottom <= innerHeight);
    }, null, { timeout: 3000, polling: 100 }).then(() => true, () => false);
    verifie(vu, "l'écran va au code créé, en haut de la liste, et le focus aussi");
    verifie((await carte("RENTREE15").innerText()).includes("−15,000 TND") && (await carte("RENTREE15").innerText()).includes("dès 120,000 TND"), "ce qu'il offre, à quelle condition");
    await t.envoie(page, carte("RENTREE15").getByRole("button", { name: "Couper" }));
    verifie((await carte("RENTREE15").locator(".ui-etat").innerText()).includes("Coupé"), "coupé : il passe avec les codes finis, « Réactiver » à la place");
    // Créé, le formulaire s'est replié : « Nouveau code » le rouvre, comme on le ferait.
    verifie(!(await page.locator("details#nouveau").evaluate((d) => d.open)), "le code créé, le formulaire se replie : la liste reprend la place");
    await clic(page, page.locator(".page-actions").getByRole("button", { name: "Nouveau code" }));
    await tape(page, "rentree15");
    await clic(page, nouveau().getByLabel(/^Un pourcentage/));
    await clic(page, nouveau().getByLabel("La remise"));
    await tape(page, "5");
    await t.envoie(page, nouveau().getByRole("button", { name: "Créer le code" }));
    verifie((await page.getByRole("alert").first().innerText()).includes("existe déjà"), "le même code deux fois : refusé");
    const rappel = await page.evaluate(() => {
      const e = document.querySelector("#nouveau .geste-refus");
      const r = e?.getBoundingClientRect();
      return Boolean(e?.textContent?.includes("existe déjà") && r && r.top >= 0 && r.bottom <= innerHeight);
    });
    verifie(rappel, "le refus, affiché en tête de page hors de l'écran, est redit près du bouton");
    // Retirer ne se défait pas (le code peut circuler) : la page demande ; « Annuler » le garde, « Oui, retirer le code » le retire.
    await clic(page, carte("RENTREE15").getByRole("button", { name: "Retirer", exact: true }));
    const question = await carte("RENTREE15").getByRole("dialog").innerText().catch(() => "");
    await clic(page, carte("RENTREE15").getByRole("dialog").getByRole("button", { name: "Annuler" }));
    await pause(300);
    verifie(/Retirer le code RENTREE15 \?/.test(question) && (await carte("RENTREE15").count()) === 1 && !(await carte("RENTREE15").getByRole("dialog").isVisible()),
      `retirer demande d'abord (« ${question.replace(/\s+/g, " ").slice(0, 60)} ») ; « Annuler » le garde`);
    await clic(page, carte("RENTREE15").getByRole("button", { name: "Retirer", exact: true }));
    await t.envoie(page, carte("RENTREE15").getByRole("button", { name: "Oui, retirer le code" }));
    verifie((await carte("RENTREE15").count()) === 0 && (await page.locator(".message-succes").first().innerText()).includes("retiré"), "jamais servi : il se retire");
    const r = await posteBrut(ctx, "/gestion/maison-selma/promotions/action", { geste: "enregistrer", code: "ENORME", type: "pourcentage", valeur: "95" });
    verifie(r.status === 303 && decodeURIComponent(r.location.replace(/\+/g, " ")).includes("1 à 90"), `95 % posté à la main : la base refuse (${r.status})`);
  });

  await etape("les prix barrés d'un rayon : l'aperçu, le lancement, la vitrine, la fin", async () => {
    await clic(page, page.locator("nav.onglets").getByRole("link", { name: "Prix barrés" }));
    await page.waitForURL(/\/prix-barres$/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".pb-reglage").innerText()).includes("n'affiche pas les prix barrés"), "la vitrine de Selma cache les prix barrés : l'écran le dit d'emblée");
    const form = page.locator("#nouvelle form").first();
    await clic(page, form.getByLabel("Le nom de l'opération"));
    await tape(page, "Promo de la rentrée");
    const maille = await form.locator("select[name=rayon] option", { hasText: /^Maille/ }).getAttribute("value");
    await form.locator("select[name=rayon]").selectOption(maille);
    await clic(page, form.getByLabel("La remise"));
    await tape(page, "20");
    // Une date de fin : les prix se rendent seuls, ce soir-là à minuit.
    const dans8 = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Tunis" }).format(new Date(Date.now() + 8 * 86_400_000));
    await form.locator("input[name=jour]").fill(dans8);
    await t.envoie(page, form.getByRole("button", { name: "Voir ce que ça change" }));
    const apercu = page.locator("#apercu");
    await apercu.waitFor({ timeout: 8000 }).catch(() => {});
    const texteApercu = (await apercu.innerText().catch(() => "")).replace(/\s+/g, " ");
    verifie(texteApercu.includes("8 versions") && texteApercu.includes("199,000") && texteApercu.includes("159,000"),
      `« Voir ce que ça change » : huit déclinaisons, chaque prix avant et après (${texteApercu.slice(0, 110)})`);
    verifie(await page.evaluate(() => document.activeElement?.id === "apercu"), "l'écran va à l'aperçu, le focus aussi");
    verifie((await page.locator("#t-en-cours .compte-onglet").innerText()).trim() === "0", "rien n'est encore lancé");
    verifie(await apercu.getByLabel("Afficher les prix barrés sur la vitrine").isChecked(), "« afficher les prix barrés » proposé, déjà coché");
    await capture(page, "gestion-prix-barres-apercu");
    await t.envoie(page, apercu.getByRole("button", { name: /Lancer à −20\s%/ }));
    const lancee = (await page.locator(".message-succes").first().innerText()).replace(/\s+/g, " ");
    verifie(lancee.includes("« Promo de la rentrée » lancée : 8 versions à −20 %") && lancee.includes("affiche maintenant les prix barrés"),
      `lancée : la page le dit (${lancee.slice(0, 90)}…)`);
    const operation = page.locator(".pm-carte", { hasText: "Promo de la rentrée" });
    const vue = await page.waitForFunction(() => {
      const c = document.activeElement?.closest(".pm-carte");
      const r = c?.getBoundingClientRect();
      return Boolean(c?.textContent?.includes("Promo de la rentrée") && r && r.top >= 0 && r.bottom <= innerHeight);
    }, null, { timeout: 3000, polling: 100 }).then(() => true, () => false);
    verifie(vue && (await operation.innerText()).includes("En cours"), "l'écran va à l'opération, en cours, le focus aussi");
    const jourFin = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Tunis", day: "numeric", month: "long" }).format(new Date(Date.now() + 8 * 86_400_000)).replace(/\b1 /, "1er ");
    verifie((await operation.innerText()).replace(/[\u00a0\u202f]/g, " ").toLowerCase().includes(jourFin), `et elle dit son dernier jour (${jourFin})`);
    verifie((await page.locator(".pb-reglage").count()) === 0, "le réglage des prix barrés s'est allumé du même geste");

    // La vitrine. En CI, le parcours humain a vu ce rayon bien avant : une
    // page vue il y a plus de cinq minutes (revalidate = 300) sert encore
    // l'ancienne version une fois, le temps de se refaire.
    const vitrine = await ctx.newPage();
    t.espion(vitrine, "vitrine-prix-barres");
    const SE = t.adresse("mode.localhost");
    let rayon = "";
    for (let i = 0; i < 3 && !/−20\s%/.test(rayon); i++) {
      if (i) await pause(1500);
      await vitrine.goto(SE + "/categorie/maille", { waitUntil: "networkidle" });
      rayon = await vitrine.locator("main").innerText();
    }
    verifie(/−20\s%/.test(rayon), "la vitrine : les pièces de la maille marquées −20 %");
    await clic(vitrine, vitrine.locator(".ed-carte").first());
    await vitrine.waitForURL(/\/produit\//);
    await vitrine.waitForLoadState("networkidle");
    const barre = await vitrine.locator(".prix-barre").first().innerText().catch(() => "");
    verifie(/\d/.test(barre), `la fiche : l'ancien prix barré à côté du nouveau (${barre})`);
    await capture(vitrine, "vitrine-prix-barres-fiche");
    await vitrine.close();

    await clic(page, operation.locator("summary", { hasText: "Terminer" }));
    await t.envoie(page, operation.getByRole("button", { name: "Terminer et rendre les prix" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("« Promo de la rentrée » terminée : 8 prix rendus"), "terminée : les huit prix rendus");
    verifie((await operation.innerText()).includes("Terminée") && (await operation.getByRole("button").count()) === 0,
      "elle passe avec les terminées, sans geste");
  });
  await etape("le réassort : qui prévenir, le message prêt, le retour d'une pièce", async () => {
    const lien = page.locator(".app-cote").getByRole("link", { name: /^Réassort/ });
    const nav = (await lien.innerText()).replace(/\s+/g, " ");
    verifie(/Réassort\s*2/.test(nav), `la navigation : « Réassort », deux personnes à prévenir (${nav})`);
    await clic(page, lien);
    await page.waitForURL(/\/reassort$/);
    await page.waitForLoadState("networkidle");
    const chemise = page.locator(".ra-piece", { hasText: "Chemise en popeline de coton" }).filter({ hasText: "Bleu ciel · M" });
    const whatsapp = decodeURIComponent((await chemise.locator("a[href^='https://wa.me/']").first().getAttribute("href")) ?? "");
    verifie(whatsapp.includes("wa.me/21620400104") && whatsapp.includes("est de retour chez Maison Selma") && whatsapp.includes("/produit/chemise-popeline"),
      "de retour : le message WhatsApp prêt — la pièce, la boutique, le lien de sa fiche");
    verifie(((await chemise.locator("a[href^='mailto:']").getAttribute("href")) ?? "").startsWith("mailto:yasmine.demo@exemple.tn"), "et l'e-mail, pour qui l'a laissé");
    await capture(page, "gestion-reassort", true);
    await t.envoie(page, chemise.locator(".ra-contact").first().getByRole("button", { name: "Prévenue" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("Prévenue : son contact est effacé"), "« Prévenue » : son contact s'efface");
    verifie((await chemise.locator(".ra-contact").count()) === 1, "il reste une personne à prévenir");

    const robe = page.locator(".ra-piece", { hasText: "Robe midi en jersey" });
    verifie((await robe.innerText()).replace(/\s+/g, " ").includes("3 personnes l'attendent"), "attendue : la robe midi en XL, trois personnes");
    await clic(page, robe.getByRole("link", { name: "Réceptionner un arrivage" }));
    await page.waitForURL(/\/produits\/[0-9a-f-]{36}/);
    await page.waitForLoadState("networkidle");
    const xl = page.locator(".var", { hasText: "SEL03-GRI-XL" });
    // Le lien promet une réception : elle est ouverte, le curseur dans sa quantité.
    verifie(await xl.locator("details.var-pli").evaluate((d) => d.open), "« Réceptionner un arrivage » : la réception de la robe en XL est déjà ouverte");
    verifie(await xl.locator("input[name=quantite]").evaluate((e) => e === document.activeElement), "… le curseur dans sa quantité");
    await tape(page, "4");
    await t.envoie(page, xl.getByRole("button", { name: "Valider" }));
    const recue = (await page.locator(".message-succes").first().innerText()).replace(/\s+/g, " ");
    verifie(recue.includes("Réception de 4 pièces") && recue.includes("3 personnes l'attendaient : les prévenir"),
      `un arrivage de quatre robes en XL, et la suite proposée (« ${recue} »)`);
    await clic(page, page.locator(".message-succes a", { hasText: "les prévenir" }));
    await page.waitForURL(/\/reassort$/);
    await page.waitForLoadState("networkidle");
    const revenue = page.locator(".ra-piece[data-revenue]", { hasText: "Robe midi en jersey" });
    verifie((await revenue.locator(".ra-contact").count()) === 3, "l'arrivage : les trois personnes passent « à prévenir »");
    await t.envoie(page, revenue.getByRole("button", { name: "Toutes prévenues" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("3 personnes prévenues"), "« Toutes prévenues » : trois contacts effacés d'un geste");
  });

  await etape("les paniers abandonnés : qui relancer, le message prêt, une fois", async () => {
    const lien = page.locator(".app-cote").getByRole("link", { name: /^Paniers/ });
    const nav = (await lien.innerText()).replace(/\s+/g, " ");
    const compte = Number(/Paniers\s*(\d+)/.exec(nav)?.[1] ?? 0);
    await clic(page, lien);
    await page.waitForURL(/\/paniers$/);
    await page.waitForLoadState("networkidle");
    const aRelancer = page.locator("section[aria-labelledby='t-a-relancer'] .pn-panier");
    verifie(compte >= 2 && (await aRelancer.count()) === compte, `la navigation compte les paniers à relancer, l'écran les montre (${nav})`);
    const premier = aRelancer.filter({ hasText: "20 700 101" });
    const texte = (await premier.innerText()).replace(/\s+/g, " ");
    verifie(texte.includes("Robe à bretelles en lin") && texte.includes("Pull col rond en laine mérinos") && texte.includes("418,000 TND") && /Laissé il y a \d+ h/.test(texte),
      `le panier : ce qu'il contient, son montant, depuis quand (${texte.slice(0, 140)})`);
    const whatsapp = decodeURIComponent((await premier.locator("a[href^='https://wa.me/']").getAttribute("href")) ?? "");
    verifie(whatsapp.includes("wa.me/21620700101") && whatsapp.includes("vous aviez laissé un panier chez Maison Selma") && /\/panier\/[0-9a-f-]{36}/.test(whatsapp),
      "le message WhatsApp prêt : le panier, la boutique, le lien qui le remet dans le navigateur");
    await capture(page, "gestion-paniers", true);
    await t.envoie(page, premier.getByRole("button", { name: "Relancé" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("Relancé"), "« Relancé » : la page le dit");
    const relance = page.locator("section[aria-labelledby='t-relances'] .pn-panier", { hasText: "20 700 101" });
    verifie((await relance.count()) === 1 && (await relance.getByRole("button").count()) === 0 && (await relance.innerText()).includes("Pas de commande depuis la relance"),
      "il passe avec les paniers relancés, sans plus de bouton : une fois pour toutes");
    const r = await posteBrut(ctx, "/gestion/maison-selma/paniers/action", { geste: "relance", panier: (await relance.getAttribute("id")).replace("panier-", "") });
    verifie(r.status === 303 && decodeURIComponent(r.location.replace(/\+/g, " ")).includes("déjà été traité"), `relancer deux fois, posté à la main : la base refuse (${r.status})`);
    // Le lien du message, ouvert sur un autre téléphone : le panier revient.
    const adresse = /https?:\/\/\S+\/panier\/[0-9a-f-]{36}/.exec(whatsapp)?.[0] ?? "";
    verifie(adresse !== "", `le message porte le lien du panier (${adresse || "absent"})`);
    const autre = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const tel = await autre.newPage();
    t.espion(tel, "selma-reprise");
    await tel.goto(adresse, { waitUntil: "networkidle" });
    const repris = (await tel.locator(".reprise .tunnel-ligne").allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
    verifie(repris.length === 2 && repris[0].includes("Robe à bretelles en lin") && repris[1].includes("Pull col rond"),
      `sur un autre téléphone, le lien montre le panier (${repris.join(" | ").slice(0, 120)})`);
    await capture(tel, "gestion-paniers-lien");
    await tel.getByRole("button", { name: "Reprendre ma commande" }).tap();
    await tel.waitForURL(/\/commande$/);
    await tel.locator(".tunnel-ligne").first().waitFor({ state: "attached" });
    verifie((await tel.locator(".tunnel-ligne").count()) === 2, "« Reprendre ma commande » : le tunnel s'ouvre, le panier dedans");
    await autre.close();
    // « Ignorer » cliqué par erreur : le message propose d'y revenir.
    const autrePanier = aRelancer.first();
    const idAutre = await autrePanier.getAttribute("id");
    await t.envoie(page, autrePanier.getByRole("button", { name: "Ignorer" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("Panier ignoré") && await page.locator(`#${idAutre}`).count() === 0,
      "« Ignorer » : le panier quitte la liste");
    await t.envoie(page, page.locator(".pn-fait").getByRole("button", { name: "Annuler" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("de retour dans la liste") && await page.locator(`#${idAutre}`).count() === 1,
      "« Annuler » : il revient parmi ceux à relancer");
  });

  await etape("le tableau de bord, une période précise : du… au…, ses chiffres et son export", async () => {
    const jour = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    await page.goto(`${C}/gestion/maison-selma/tableau`, { waitUntil: "networkidle" });
    await page.locator(".tb-periode-form input[name=du]").fill(jour(30));
    await page.locator(".tb-periode-form input[name=au]").fill(jour(0));
    await clic(page, page.locator(".tb-periode-form").getByRole("button", { name: "Voir ces chiffres" }));
    await page.waitForURL(/[?&]du=\d{4}-\d{2}-\d{2}/);
    await page.waitForLoadState("networkidle");
    const chiffres = (await page.locator(".tb-periode-resultat").innerText()).replace(/\s+/g, " ");
    verifie(/^Du \d+ \S+ \d{4} au \d+ \S+ \d{4} · 31 jours/.test(chiffres) && /Livré [\d  ]+,\d{3} TND/.test(chiffres) && /Commandes passées \d+/.test(chiffres),
      `la période choisie donne ses chiffres (${chiffres.slice(0, 150)})`);
    const lien = (await page.getByRole("link", { name: /Exporter ces commandes/ }).getAttribute("href")) ?? "";
    verifie(new RegExp(`/export/commandes\\?du=${jour(30)}&au=${jour(0)}$`).test(lien), `l'export des commandes porte la période (${lien})`);
    await capture(page, "gestion-tableau-periode");
    await page.goto(`${C}/gestion/maison-selma/tableau?du=${jour(0)}&au=${jour(30)}`, { waitUntil: "networkidle" });
    verifie((await page.locator("#periode .message-erreur").innerText().catch(() => "")).includes("finit avant de commencer"),
      "deux dates inversées : refusé, avec la raison");
  });

  await etape("les visites de la vitrine : combien, d'où, sur quoi, et la conversion", async () => {
    const lien = page.locator(".app-cote").getByRole("link", { name: "Visites" });
    verifie((await lien.count()) === 1, "Selma mesure son audience : « Visites » dans la navigation");
    await clic(page, lien);
    await page.waitForURL(/\/visites$/);
    await page.waitForLoadState("networkidle");
    const chiffres = (await page.locator(".tb-chiffre .tb-libelle").allInnerTexts()).join(" · ");
    verifie(chiffres === "Visiteurs · Pages vues · Commandes · Conversion", `les quatre chiffres (${chiffres})`);
    // Le compteur monte de zéro : on le lit une fois arrêté.
    const valeur = page.locator(".tb-chiffre").first().locator(".tb-valeur");
    let visiteurs = -1;
    for (let i = 0; i < 20; i++) {
      const lu = Number((await valeur.innerText()).replace(/\D/g, ""));
      if (lu === visiteurs) break;
      visiteurs = lu;
      await pause(250);
    }
    verifie(visiteurs > 500, `les visiteurs des trente derniers jours (${visiteurs})`);
    verifie((await page.locator(".tb-barres li").count()) === 30, "trente jours, jour par jour");
    const jours = (await page.locator(".vi-barres li").evaluateAll((l) => l.map((x) => x.getAttribute("aria-label")))).join(" | ");
    verifie(/\b\d+ visiteurs?\b/.test(jours) && !/\b1 (commandes|visiteurs|pages)\b/.test(jours),
      "chaque jour se lit au bon nombre (« 1 commande »)");
    const sources = await page.locator(".vi-sources .tb-origine-nom").allInnerTexts();
    verifie(sources.includes("Instagram") && sources.includes("Direct ou lien partagé") && new Set(sources).size === sources.length,
      `les sources, chacune une fois (${sources.join(", ")})`);
    verifie((await page.locator(".vi-pages .tb-produit-nom").allInnerTexts()).includes("Robe à bretelles en lin"), "les pages, sous le nom du produit qu'elles montrent");
    await capture(page, "gestion-visites", true);
    // Jusqu'où vont les visiteurs, et les campagnes (supabase/seed-entonnoir.sql).
    const etapes = await page.locator(".vi-entonnoir .vi-etape-nom").allInnerTexts();
    verifie(etapes.join(" · ") === "Visiteurs · Ont vu une fiche · Ont ajouté au panier · Ont ouvert la commande · Ont commandé",
      `le chemin vers la commande, en cinq étapes (${etapes.length})`);
    const n = (await page.locator(".vi-entonnoir .vi-etape-n").allInnerTexts()).map((x) => Number(x.replace(/\D/g, "")));
    verifie(n.length === 5 && n.every((x, i) => i === 0 || x <= n[i - 1]), `chaque étape, au plus l'étape d'avant (${n.join(" → ")})`);
    verifie((await page.locator(".vi-perte").innerText().catch(() => "")).includes("qu'on perd le plus de monde"), "et où l'on perd le plus de monde");
    const campagnes = await page.locator(".vi-campagnes .vi-campagne-nom").allInnerTexts();
    verifie(campagnes.includes("lin-d-ete") && campagnes.includes("vente-privee"), `les campagnes de la période (${campagnes.join(", ")})`);
    await clic(page, page.locator(".vi-composer > summary"));
    await page.getByLabel("Où vous le publiez").selectOption("facebook");
    await clic(page, page.getByLabel("Le nom de la campagne"));
    await tape(page, "Soldes d'Été");
    const lienCampagne = await page.locator(".vi-lien-adresse").innerText();
    verifie(/\?utm_source=facebook&utm_campaign=soldes-d-ete$/.test(lienCampagne), `le lien de campagne s'écrit à mesure (${lienCampagne})`);
    await clic(page, page.getByRole("link", { name: "7 jours" }));
    await page.waitForURL(/jours=7/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator(".tb-barres li").count()) === 7, "sept jours : sept barres");
  });

  await etape("l'objectif du mois : la jauge, le rythme, le changer au clavier", async () => {
    // Selma vise un chiffre chaque mois (supabase/seed-objectif.sql).
    const lisible = (x) => x.replace(/\s+/g, " ");
    await page.goto(`${C}/gestion/maison-selma/tableau`, { waitUntil: "networkidle" });
    const carte = page.locator("#objectif");
    verifie(/^Objectif d/.test(await carte.locator("#ob-titre").innerText()) && (await carte.locator(".ob-jauge").count()) === 1,
      "en tête du tableau de bord, l'objectif du mois et sa jauge");
    verifie((await carte.locator(".ob-histoire li").count()) === 6, "les six mois d'avant, visés et livrés");
    await clic(page, carte.getByText("Changer…"));
    const champ = carte.locator('input[name="montant"]').first();
    await champ.fill("");
    await clic(page, champ);
    await tape(page, "4800");
    await t.envoie(page, () => page.keyboard.press("Enter"));
    verifie(lisible(await page.locator(".message-succes").first().innerText()).includes("4 800 TND"), "Entrée : l'objectif est changé, la page le dit");
    verifie(lisible(await page.locator(".ob-chiffres").innerText()).includes("sur 4 800 TND"), "la jauge se mesure au nouveau chiffre");
    await capture(page, "gestion-objectif");
  });

  // L'accueil se compose dans l'éditeur de la vitrine, la vraie vitrine à côté.
  const VS = t.adresse("mode.localhost");
  const cadreSelma = () => page.frames().find((f) => f.url().startsWith(VS));
  const statutEditeur = () => page.locator(".ap-statut").innerText().catch(() => "");
  const attendre = async (fn, ms = 8000) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await fn().catch(() => false)) return true; await pause(150); } return false; };
  const plan = () => page.locator(".pa-liste .ac-section-texte > b").evaluateAll((l) => l.map((b) => b.firstChild?.textContent?.trim() ?? ""));
  const titresCadre = async () => (await cadreSelma()?.evaluate(() => [...document.querySelectorAll("main h2")].map((h) => h.textContent.replace(/\s+/g, " ").trim())).catch(() => null)) ?? [];
  const avantRecit = async () => {
    const h = await titresCadre();
    const avis = h.findIndex((x) => x.startsWith("Ce qu'en disent"));
    const recit = h.findIndex((x) => x.startsWith("Moins de pièces"));
    return avis >= 0 && recit >= 0 ? avis < recit : null;
  };
  const brouillonEnregistre = () => attendre(async () => (await statutEditeur()).includes("Brouillon enregistré"), 10000);

  await etape("l'accueil, dans l'éditeur de la vitrine : le composer au clavier", async () => {
    // Selma montre ses avis et ses questions (supabase/seed-accueil.sql).
    // L'ancienne adresse de l'écran « Page d'accueil » mène à l'éditeur, sur l'accueil.
    await page.goto(`${C}/gestion/maison-selma/accueil`, { waitUntil: "networkidle" });
    await page.waitForURL(/\/apparence\?panneau=accueil$/);
    verifie(await page.getByRole("tab", { name: "Accueil" }).getAttribute("aria-selected") === "true", "« Page d'accueil » mène à l'éditeur de la vitrine, sur l'accueil");
    verifie(await attendre(async () => (await avantRecit()) === false, 15000), "à côté, la vitrine de Selma : le récit, puis les avis");
    const avant = await plan();
    verifie(avant.includes("Avis clients") && avant.includes("Questions fréquentes"), `l'accueil de haut en bas (${avant.join(" > ")})`);
    await clic(page, page.getByRole("button", { name: "Ajouter une section" }));
    verifie((await page.locator(".pa-modeles .ac-modele").count()) === 17, "« Ajouter une section » : la bibliothèque, dix-sept sections (entrées, bannières, lookbook, pièce de la saison, services, méthode, contact et partenaires compris)");
    verifie(await page.locator(".pa-modeles .ac-modele", { hasText: "Avis clients" }).isDisabled(), "une section déjà posée ne s'ajoute pas deux fois");
    await clic(page, page.getByRole("button", { name: "Ajouter une section" }));
    await page.getByRole("button", { name: "Monter « Avis clients »" }).focus();
    await page.keyboard.press("Enter");
    const apres = await plan();
    verifie(apres.indexOf("Avis clients") === avant.indexOf("Avis clients") - 1, "Entrée : la section monte d'un cran");
    verifie(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Monter « Avis clients »", "le focus la suit");
    await cadreSelma().evaluate(() => { window.__sansRecharger = true; });
    verifie(await brouillonEnregistre(), "le brouillon s'enregistre de lui-même");
    verifie(await attendre(async () => (await avantRecit()) === true, 12000), "l'aperçu se rend de nouveau : les avis passent avant le récit");
    verifie(await cadreSelma().evaluate(() => window.__sansRecharger === true), "rafraîchi sur place, sans recharger la page du cadre");
    await page.reload({ waitUntil: "networkidle" });
    await clic(page, page.getByRole("tab", { name: "Accueil" }));
    verifie(JSON.stringify(await plan()) === JSON.stringify(apres), "la page rechargée : la composition est dans le brouillon");
    await capture(page, "editeur-accueil", true);
    // Retirer, rétablir ; puis l'ordre d'avant.
    await clic(page, page.getByRole("button", { name: "Retirer « Questions fréquentes »" }));
    verifie(!(await plan()).includes("Questions fréquentes"), "retirée de l'accueil");
    await clic(page, page.locator(".pa-retour").getByRole("button", { name: "Rétablir" }));
    verifie(JSON.stringify(await plan()) === JSON.stringify(apres), "rétablie à sa place");
    await clic(page, page.getByRole("button", { name: "Descendre « Avis clients »" }));
    verifie(JSON.stringify(await plan()) === JSON.stringify(avant), "l'ordre d'avant");
    verifie(await attendre(async () => (await avantRecit()) === false, 12000), "et l'aperçu le suit");
  });

  await etape("cliquer une section sur l'aperçu la règle ; le titre tapé y paraît", async () => {
    const f = cadreSelma();
    const section = f.locator("[data-section]", { has: f.locator("h2", { hasText: /^Ce qu'en disent/ }) }).first();
    await section.scrollIntoViewIfNeeded();
    await section.hover({ position: { x: 60, y: 30 } });
    verifie(await attendre(async () => (await f.locator("#ap-nom-section").innerText()) === "Avis clients", 4000), "au survol, la section se signale par son nom");
    await capture(page, "editeur-accueil-survol");
    const url = f.url();
    await section.click({ position: { x: 60, y: 30 } });
    verifie(await attendre(async () => (await page.locator(".pa-liste .ac-section[data-ouverte] .ac-section-texte > b").innerText()).startsWith("Avis clients"), 4000),
      "un clic sur l'aperçu : ses réglages s'ouvrent dans le panneau");
    verifie(cadreSelma().url() === url, "et l'aperçu ne suit pas ses liens");
    const champ = page.locator(".pa-liste .ac-section[data-ouverte]").getByLabel("Titre", { exact: true });
    await clic(page, champ);
    await tape(page, "Elles l'ont portée");
    verifie(await attendre(async () => (await titresCadre()).includes("Elles l'ont portée"), 12000), "le titre tapé paraît dans l'aperçu, une seconde plus tard");
    await capture(page, "editeur-accueil-titre");
    await clic(page, page.getByRole("button", { name: "Défaire" }));
    verifie(await attendre(async () => !(await titresCadre()).includes("Elles l'ont portée") && (await titresCadre()).some((x) => x.startsWith("Ce qu'en disent")), 12000),
      "« Défaire » : toute la frappe d'un coup, le titre d'avant revient");
  });

  await etape("le lookbook, dans l'éditeur : un point déplacé au clavier, l'aperçu le suit", async () => {
    // Selma est en Immersif, avec un lookbook d'un point (supabase/seed-immersif.sql).
    const b = page.locator(".pa-liste [data-geste='ouvrir']", { hasText: "Lookbook" });
    if ((await b.getAttribute("aria-expanded")) !== "true") await clic(page, b);
    const point = page.locator(".pa-liste .ac-section[data-ouverte] .pl-point").first();
    verifie(/Combishort.*46 %.*32 %/.test(await point.getAttribute("aria-label")), "le point du combishort, à sa place (46 %, 32 %)");
    const cadreLeft = () => cadreSelma().evaluate(() => document.querySelector(".lk-point")?.style.left ?? "");
    verifie(await attendre(async () => (await cadreLeft()) === "46%", 8000), "le même point sur la photo de l'aperçu");
    await point.focus();
    await page.keyboard.press("Shift+ArrowRight");
    verifie(/51 %/.test(await point.getAttribute("aria-label")), "Maj+→ : le point avance de 5 %, et le dit");
    verifie(await brouillonEnregistre(), "le brouillon le garde");
    verifie(await attendre(async () => (await cadreLeft()) === "51%", 12000), "l'aperçu le suit, sans recharger");
    await capture(page, "editeur-lookbook-point");
    await clic(page, page.getByRole("button", { name: "Défaire" }));
    verifie(await attendre(async () => (await cadreLeft()) === "46%", 12000), "« Défaire » : le point revient sur la pièce");
  });

  await etape("les bannières, dans l'éditeur : ajoutées, une photo, deux bannières, l'aperçu les fait défiler", async () => {
    const photo = (l, h, c) => page.evaluate(([l, h, c]) => {
      const canvas = document.createElement("canvas");
      canvas.width = l; canvas.height = h;
      const g = canvas.getContext("2d");
      const d = g.createLinearGradient(0, 0, l, h);
      d.addColorStop(0, c); d.addColorStop(1, "#1f1f23");
      g.fillStyle = d; g.fillRect(0, 0, l, h);
      return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
    }, [l, h, c]).then((b64) => Buffer.from(b64, "base64"));
    const diaposCadre = async () => (await cadreSelma()?.evaluate(() => [...document.querySelectorAll(".bnr .bnr-diapo")].map((d) => d.querySelector(".bnr-titre")?.textContent ?? "")).catch(() => null)) ?? [];
    await clic(page, page.getByRole("button", { name: "Ajouter une section" }));
    await clic(page, page.locator(".pa-modeles .ac-modele", { hasText: "Bannières" }));
    verifie((await plan()).at(-1) === "Bannières", "« Bannières » : ajoutée en bas de l'accueil, ouverte");
    const section = page.locator(".pa-liste .ac-section[data-ouverte]");
    const b1 = section.locator(".bd-diapo[data-diapo='0']");
    verifie((await section.locator(".bd-diapo").count()) === 1, "une première bannière, à régler");
    await b1.getByLabel("Choisir une photo").setInputFiles({ name: "IMG_4001.jpg", mimeType: "image/jpeg", buffer: await photo(3000, 1500, "#8a6d4a") });
    await b1.locator(".ac-photo > img").waitFor({ timeout: 20000 });
    const chemin = (await b1.locator(".ac-photo > img").getAttribute("src")).replace(/^.*\/fichiers\//, "");
    verifie(/^maison-selma\/accueil\/photo-[0-9a-f]{12}\.webp$/.test(chemin), `la photo de la bannière, déposée dans le dossier de la boutique : ${chemin}`);
    await clic(page, b1.getByLabel("Titre", { exact: true }));
    await tape(page, "La saison du lin");
    await b1.getByLabel("Le bouton mène à").selectOption("/catalogue");
    await clic(page, b1.getByLabel("Texte du bouton"));
    await tape(page, "Voir tout");
    await clic(page, section.getByRole("button", { name: "Ajouter une bannière" }));
    verifie(await page.evaluate(() => document.activeElement?.closest(".bd-diapo")?.getAttribute("data-diapo")) === "1", "« Ajouter une bannière » : la deuxième, le curseur dans son titre");
    await tape(page, "Payé à la livraison");
    verifie(await brouillonEnregistre(), "le brouillon les garde");
    verifie(await attendre(async () => JSON.stringify(await diaposCadre()) === JSON.stringify(["La saison du lin", "Payé à la livraison"]), 15000),
      `l'aperçu montre les deux bannières (${JSON.stringify(await diaposCadre())})`);
    verifie((await fichierLocal(chemin)).status === 200, "la photo de la bannière, employée par le brouillon, reste au dépôt");
    await cadreSelma().locator(".bnr").scrollIntoViewIfNeeded();
    await capture(page, "editeur-bannieres", true);
    await clic(page, section.getByRole("button", { name: "Monter la bannière 2" }));
    verifie(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Descendre la bannière 1", "montée en tête : le focus la suit");
    verifie(await attendre(async () => (await diaposCadre())[0] === "Payé à la livraison", 15000), "l'aperçu suit le nouvel ordre");
    await clic(page, page.getByRole("button", { name: "Retirer « Bannières »" }));
    verifie(!(await plan()).includes("Bannières"), "les bannières retirées de l'accueil");
    verifie(await attendre(async () => (await diaposCadre()).length === 0, 15000), "et de l'aperçu");
  });

  await etape("nos partenaires, dans l'éditeur : deux logos, leur nom, l'aperçu les montre", async () => {
    // Un logo « de marque » fait dans la page (PNG, fond transparent autour d'un pavé).
    const logo = (texte, c) => page.evaluate(([texte, c]) => {
      const canvas = document.createElement("canvas");
      canvas.width = 420; canvas.height = 140;
      const g = canvas.getContext("2d");
      g.fillStyle = c; g.fillRect(20, 20, 380, 100);
      g.fillStyle = "#111"; g.font = "bold 56px sans-serif"; g.fillText(texte, 40, 92);
      return canvas.toDataURL("image/png").split(",")[1];
    }, [texte, c]).then((b64) => Buffer.from(b64, "base64"));
    const logosCadre = async () => (await cadreSelma()?.evaluate(() => [...document.querySelectorAll(".bi-partenaires img")].map((i) => i.alt)).catch(() => null)) ?? [];
    await clic(page, page.getByRole("button", { name: "Ajouter une section" }));
    await clic(page, page.locator(".pa-modeles .ac-modele", { hasText: "Partenaires" }));
    verifie((await plan()).at(-1) === "Partenaires", "« Partenaires » : ajoutée en bas de l'accueil, ouverte");
    const section = page.locator(".pa-liste .ac-section[data-ouverte]");
    const p1 = section.locator(".pt-ligne[data-diapo='0']");
    await p1.getByLabel("Choisir le logo").setInputFiles({ name: "logo-atelier-lin-2025.png", mimeType: "image/png", buffer: await logo("LIN", "#d8c9a7") });
    await p1.locator(".pt-logo img").waitFor({ timeout: 20000 });
    verifie((await p1.getByLabel("Nom").inputValue()) === "Atelier lin", `le nom proposé d'après le fichier, sans « logo » ni chiffres (« ${await p1.getByLabel("Nom").inputValue()} »)`);
    await clic(page, section.getByRole("button", { name: "Ajouter un partenaire" }));
    const p2 = section.locator(".pt-ligne[data-diapo='1']");
    await p2.getByLabel("Choisir le logo").setInputFiles({ name: "tissage.png", mimeType: "image/png", buffer: await logo("TISSAGE", "#b9c4c9") });
    await p2.locator(".pt-logo img").waitFor({ timeout: 20000 });
    await p2.getByLabel("Le logo mène à").selectOption("/catalogue");
    verifie(await brouillonEnregistre(), "le brouillon les garde");
    verifie(await attendre(async () => JSON.stringify(await logosCadre()) === JSON.stringify(["Atelier lin", "Tissage"]), 15000),
      `l'aperçu montre les deux logos, leur nom pour les lecteurs d'écran (${JSON.stringify(await logosCadre())})`);
    await cadreSelma().locator(".bi-partenaires").scrollIntoViewIfNeeded();
    await capture(page, "editeur-partenaires", true);
    await clic(page, page.getByRole("button", { name: "Retirer « Partenaires »" }));
    verifie(await attendre(async () => (await logosCadre()).length === 0, 15000), "retirée : plus de logos dans l'aperçu");
  });

  await etape("la photo d'ouverture, depuis l'éditeur : réduite, posée, publiée, puis retirée du dépôt", async () => {
    // Une « photo de téléphone » faite dans la page (JPEG).
    const photo = (l, h, c) => page.evaluate(([l, h, c]) => {
      const canvas = document.createElement("canvas");
      canvas.width = l; canvas.height = h;
      const g = canvas.getContext("2d");
      const d = g.createLinearGradient(0, 0, l, h);
      d.addColorStop(0, c); d.addColorStop(1, "#1f1f23");
      g.fillStyle = d; g.fillRect(0, 0, l, h);
      return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
    }, [l, h, c]).then((b64) => Buffer.from(b64, "base64"));
    const vignette = () => page.locator(".pa-liste .ac-section[data-ouverte] .ac-photo > img");
    // Ouvrir l'ouverture (si elle ne l'est pas déjà : un clic de plus la refermerait).
    const ouvrirOuverture = async () => {
      const b = page.locator(".pa-liste [data-geste='ouvrir']", { hasText: "Ouverture" });
      if ((await b.getAttribute("aria-expanded")) !== "true") await clic(page, b);
    };
    // Le message « publiée » peut rester d'une publication d'avant : on attend la réponse de celle-ci.
    const publier = async () => {
      const reponse = page.waitForResponse((r) => r.request().method() === "POST" && /\/apparence\/action/.test(r.url())
        && (r.request().postData() ?? "").includes("publier"), { timeout: 15000 }).catch(() => null);
      await clic(page, page.getByRole("button", { name: "Publier" }));
      return !!(await reponse) && attendre(async () => (await page.locator(".ap-retour").first().innerText()).includes("publiée"), 12000);
    };
    await ouvrirOuverture();
    const demo = (await vignette().getAttribute("src")).replace(/^.*\/fichiers\//, "");
    await page.getByLabel("Changer la photo").setInputFiles({ name: "IMG_3001.jpg", mimeType: "image/jpeg", buffer: await photo(800, 500, "#a07050") });
    await page.locator(".ac-photo-erreur").waitFor({ timeout: 10000 });
    verifie((await page.locator(".ac-photo-erreur").innerText()).includes("trop petite"), "une photo trop petite : refusée avant l'envoi, la raison dite");
    await page.getByLabel("Changer la photo").setInputFiles({ name: "IMG_3002.jpg", mimeType: "image/jpeg", buffer: await photo(3000, 2000, "#6d8a9c") });
    await page.waitForFunction((d) => !document.querySelector(".pa-liste .ac-section[data-ouverte] .ac-photo > img")?.getAttribute("src")?.endsWith(d), demo, { timeout: 20000 });
    const chemin = (await vignette().getAttribute("src")).replace(/^.*\/fichiers\//, "");
    verifie(/^maison-selma\/accueil\/photo-[0-9a-f]{12}\.webp$/.test(chemin), `déposée dans le dossier de la boutique : ${chemin}`);
    const f = await fichierLocal(chemin);
    verifie(f.status === 200 && tailleWebp(f.octets)[0] === 2400, `réduite dans le navigateur, en WebP (${tailleWebp(f.octets).join(" × ")})`);
    verifie((await page.getByLabel("Choisir un cadrage").count()) === 1, "une autre photo, un autre sujet : son cadrage pour téléphone est à refaire");
    await page.getByLabel("Description de la photo").fill("Un dégradé bleu nuit");
    verifie(await attendre(async () => (await cadreSelma().evaluate((c) => [...document.querySelectorAll(".ed-ouverture img")].some((i) => (i.currentSrc || i.src).includes(c.split("/").pop())), chemin)), 15000),
      "l'aperçu montre la nouvelle photo, avant toute publication");
    verifie(await publier(), "« Publier » : la vitrine et son accueil, d'un coup");
    verifie((await fichierLocal(demo)).status === 200, "la photo de démonstration d'avant reste au dépôt (l'éditeur ne retire que les siennes)");
    await ouvrirOuverture();
    await clic(page, page.getByRole("button", { name: "Retirer la photo" }));
    verifie(await brouillonEnregistre(), "retirée : le brouillon le garde");
    verifie((await fichierLocal(chemin)).status === 200, "tant que ce n'est pas publié, la photo reste au dépôt (Ctrl+Z la retrouverait)");
    verifie(await publier(), "publié sans photo");
    verifie((await fichierLocal(chemin)).status === 404, "retirée et publiée : la photo quitte le dépôt");
    await capture(page, "editeur-accueil-photo");
    // « ← Backoffice » : le menu revient.
    await clic(page, page.locator(".ap-quitter"));
    await page.waitForURL(/\/gestion\/maison-selma$/);
    verifie(await page.locator(".app-cote").isVisible(), "« Backoffice » : retour au backoffice, le menu revient");
  });

  await etape("la lettre : les inscrits, une recherche, une adresse retirée à la demande", async () => {
    // Selma a une lettre (supabase/seed-lettre.sql) : 38 inscrits, plus ceux des parcours.
    const lien = page.locator(".app-cote").getByRole("link", { name: "Lettre" });
    verifie((await lien.count()) === 1, "Selma a une lettre : « Lettre » dans la navigation");
    await clic(page, lien);
    await page.waitForURL(/\/lettre$/);
    await page.waitForLoadState("networkidle");
    const libelles = (await page.locator(".tb-chiffre .tb-libelle").allInnerTexts()).join(" · ");
    verifie(libelles === "Inscrits · Nouveaux · À confirmer · Désinscrits", `les quatre chiffres (${libelles})`);
    verifie((await page.locator(".lt-barres li").count()) === 12, "douze semaines, semaine par semaine");
    const semaines = (await page.locator(".lt-barres .sr-only").allTextContents()).join(" | ");
    verifie(!/\b1 (inscriptions|départs)\b/.test(semaines) && /\b\d+ inscriptions?\b/.test(semaines),
      "chaque semaine se lit au bon nombre (« 1 inscription », « 1 départ »)");
    verifie((await page.locator("section[aria-labelledby=lt-liste] .carte-tete").innerText()).includes("collez les adresses en « Cci »"),
      "« Copier les adresses » : à coller en copie cachée, que personne ne voie celle des autres");
    const lignes = await page.locator(".lt-ligne").count();
    verifie(lignes >= 38, `les inscrits, les plus récents d'abord (${lignes})`);
    verifie((await page.getByRole("link", { name: "Exporter (CSV)" }).count()) === 1, "l'export, pour la propriétaire");
    await capture(page, "gestion-lettre", true);
    await clic(page, page.locator("#q"));
    await tape(page, "amira");
    await page.keyboard.press("Enter");
    await page.waitForURL(/q=amira/);
    await page.waitForLoadState("networkidle");
    const trouvee = page.locator(".lt-ligne");
    verifie((await trouvee.count()) === 1 && (await trouvee.first().innerText()).includes("amira.117@exemple.tn"), "« amira » : une adresse, et elle seule");
    await clic(page, trouvee.first().locator("summary"));
    verifie((await trouvee.first().innerText()).includes("Son adresse sera effacée"), "« Retirer… » demande d'abord : l'adresse sera effacée");
    await t.envoie(page, page.getByRole("button", { name: "Oui, retirer" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("Adresse retirée et effacée"), "retirée : la page le dit");
    verifie((await page.locator(".lt-ligne").count()) === 0, "et elle n'est plus dans la liste");
  });

  await etape("les photos d'un avis : les voir, en retirer une, l'avis reste", async () => {
    // Selma recueille des photos avec les avis (supabase/seed-avis-photos.sql) : l'avis du sac en a deux.
    await page.goto(`${C}/gestion/maison-selma/avis?filtre=publies`, { waitUntil: "networkidle" });
    const avis = page.locator(".av-carte", { hasText: "Le cuir est épais" });
    verifie((await avis.locator(".av-photo").count()) === 2, "l'avis du sac montre ses deux photos");
    await capture(page, "gestion-avis-photos");
    // Retirer une photo se confirme (revue de Luna, doc. 2) : « Retirer la photo », puis « Oui, retirer la photo ».
    const deuxieme = avis.locator(".av-photo").nth(1);
    await clic(page, deuxieme.getByRole("button", { name: "Retirer la photo" }));
    await t.envoie(page, deuxieme.getByRole("button", { name: "Oui, retirer la photo" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("Photo retirée"), "« Photo retirée » : la page le dit");
    verifie((await page.locator(".av-carte", { hasText: "Le cuir est épais" }).locator(".av-photo").count()) === 1, "l'avis reste, avec une photo");
    const fichier = await fetch(`${FICHIERS}/maison-selma/avis/sac-poche.webp`);
    verifie(fichier.status === 200, `une photo du jeu de démo n'est jamais effacée du dépôt (HTTP ${fichier.status})`);
  });

  await etape("répondre à un avis encore à relire : la réponse attend sa publication, puis s'efface", async () => {
    await page.goto(`${C}/gestion/maison-selma/avis`, { waitUntil: "networkidle" });
    const avis = () => page.locator(".av-carte", { hasText: "le L taille petit" });
    await clic(page, avis().locator("summary", { hasText: "Répondre" }));
    await clic(page, avis().locator("textarea"));
    await tape(page, "Merci Yosra, nous l'ajoutons au guide des tailles.");
    await t.envoie(page, avis().getByRole("button", { name: "Enregistrer la réponse" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("dès que vous le publierez"),
      "sous un avis à relire, la réponse attendra sa publication — la page le dit (plus « d'ici cinq minutes »)");
    await clic(page, avis().locator("summary", { hasText: "Modifier la réponse" }));
    await clic(page, avis().locator("textarea"));
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    await t.envoie(page, avis().getByRole("button", { name: "Enregistrer la réponse" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("Réponse retirée"), "vidée : « Réponse retirée »");
    // Une réponse écrite, pas enregistrée, puis « Publier » : elle part avec l'avis (alpha, mourad N057).
    await clic(page, avis().locator("summary", { hasText: "Répondre" }));
    await clic(page, avis().locator("textarea"));
    await tape(page, "Merci Yosra !");
    await t.envoie(page, avis().getByRole("button", { name: "Publier" }));
    verifie((await page.locator(".message-succes").first().innerText()).includes("avec votre réponse"), "« Publier » emporte la réponse qu'on vient d'écrire");
  });

  await etape("les prix par quantité d'un pull : posés au clavier, vus sur la fiche, retirés", async () => {
    // Le pull en mérinos : 189,000 l'unité.
    await page.goto(`${C}/gestion/maison-selma/produits/00000000-0000-4000-8003-000000000109#paliers`, { waitUntil: "networkidle" });
    const bloc = page.locator("#paliers");
    verifie(!(await bloc.locator("details").evaluate((d) => d.open)), "sans prix par quantité, le bloc reste replié");
    await clic(page, bloc.getByRole("button", { name: "Poser des prix par quantité" }).or(bloc.locator("summary")).first());
    await clic(page, bloc.getByLabel("Pièces").first());
    await tape(page, "2");
    await clic(page, bloc.getByLabel(/Prix total/).first());
    await tape(page, "340,000");
    await clic(page, bloc.getByLabel("Pièces").nth(1));
    await tape(page, "3");
    await clic(page, bloc.getByLabel(/Prix total/).nth(1));
    await tape(page, "520,000");
    await t.envoie(page, bloc.getByRole("button", { name: "Enregistrer les prix par quantité" }));
    verifie((await page.locator(".message-erreur").first().innerText().catch(() => "")).includes("l'unité doit coûter moins"),
      "à 3 pièces, l'unité plus chère qu'à 2 : refusé, la raison dite");
    await bloc.getByLabel(/Prix total/).nth(1).fill("");
    await bloc.getByLabel("Pièces").nth(1).fill("");
    await clic(page, bloc.getByLabel(/Prix total/).first());
    await page.keyboard.press("Control+A");
    await tape(page, "340,000");
    await t.envoie(page, bloc.getByRole("button", { name: "Enregistrer les prix par quantité" }));
    verifie((await page.locator(".message-succes").first().innerText().catch(() => "")).includes("Prix par quantité enregistrés"), "2 pour 340,000 : enregistré");
    verifie((await bloc.innerText()).includes("170,000 TND l'unité"), "l'écran dit le prix à l'unité");
    await capture(page, "gestion-prix-quantite");
    // La fiche de la vitrine le propose, aussitôt.
    const v = await navigateur.newPage();
    await v.goto(`${VS}/produit/pull-merinos`, { waitUntil: "networkidle" });
    const offres = (await v.locator(".offres .offre").allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
    verifie(offres.length === 2 && offres[1].includes("2 pièces") && offres[1].includes("340,000"), `la fiche propose « 2 pièces : 340,000 » (${offres.join(" | ")})`);
    await v.close();
    // Tout vider : plus de prix par quantité.
    await page.goto(`${C}/gestion/maison-selma/produits/00000000-0000-4000-8003-000000000109#paliers`, { waitUntil: "networkidle" });
    await bloc.getByLabel("Pièces").first().fill("");
    await bloc.getByLabel(/Prix total/).first().fill("");
    await t.envoie(page, bloc.getByRole("button", { name: "Enregistrer les prix par quantité" }));
    verifie((await page.locator(".message-succes").first().innerText().catch(() => "")).includes("Plus de prix par quantité"), "vidé : plus de prix par quantité");
  });

  await etape("la publicité : ses pixels, un identifiant illisible refusé sur place, un autre collé avec ses espaces", async () => {
    // Les pixels de Selma (supabase/seed-pixels.sql).
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const entetes = { apikey: cle, authorization: `Bearer ${cle}` };
    const lu = async (c) => (await (await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/reglages?boutique_id=eq.00000000-0000-4000-8000-000000000003&cle=eq.${c}&select=valeur`, { headers: entetes })).json())[0]?.valeur;
    await page.goto(`${C}/gestion/maison-selma/reglages/publicite`, { waitUntil: "networkidle" });
    verifie((await page.locator("#pixel-meta").inputValue()) === "1000000000000003" && (await page.locator("#pixel-tiktok").inputValue()) === "CSELMA0000000000DEMO",
      "la section Publicité montre les deux pixels");
    const section = page.locator("section", { has: page.locator("#t-publicite") });
    await page.locator("#pixel-meta").focus();
    await page.keyboard.press("Control+a");
    await tape(page, "12345abc");
    await page.keyboard.press("Enter");
    await section.locator("[role=alert]:visible").waitFor({ timeout: 8000 });
    // (la page se réécrit une fois encore en revenant : on attend que la phrase soit posée)
    let y = -1;
    for (let i = 0; i < 30 && y < 0; i++) {
      y = (await section.locator("[role=alert]:visible").boundingBox().catch(() => null))?.y ?? -1;
      if (y < 0) await page.waitForTimeout(100);
    }
    verifie((await section.locator("[role=alert]:visible").innerText()).includes("pixel Meta illisible") && y > 0 && y < 860 && (await lu("pub.pixel_meta")) === "1000000000000003",
      `Entrée : refusé, et le refus se lit dans la section, à l'écran (${Math.round(y)} px) ; le pixel d'avant reste`);
    await capture(page, "gestion-publicite-refus");
    await page.locator("#pixel-meta").focus();
    await page.keyboard.press("Control+a");
    await tape(page, "1234 5678 9012 3456");
    await page.keyboard.press("Enter");
    await section.locator("[role=status]").waitFor({ timeout: 8000 });
    verifie((await lu("pub.pixel_meta")) === "1234567890123456", "collé avec ses espaces : enregistré en chiffres seuls");
    // Le jeu de démo d'avant, pour la suite — tapé dès que le message paraît,
    // pendant l'animation : la saisie n'est ni effacée ni tenue pour un double envoi.
    await page.locator("#pixel-meta").focus();
    await page.keyboard.press("Control+a");
    await tape(page, "1000000000000003");
    await page.waitForFunction(() => !document.querySelector("form[data-envoi]") && !document.documentElement.hasAttribute("data-vt-geste"), null, { timeout: 5000 });
    verifie((await page.locator("#pixel-meta").inputValue()) === "1000000000000003", "la nouvelle saisie reste dans le champ, l'animation finie");
    await page.keyboard.press("Enter");
    // Le message d'avant est encore là : c'est la base qui dit quand c'est fait.
    for (let i = 0; i < 40 && (await lu("pub.pixel_meta")) !== "1000000000000003"; i++) await pause(250);
    verifie((await lu("pub.pixel_meta")) === "1000000000000003", "et remis comme avant");
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
/* Bâtiplus passe au comptoir : le gérant lui ouvre un compte professionnel, écrit son devis à la main, l'envoie par
   e-mail ; il l'accepte du téléphone, sans compte, alors qu'il manque des pièces ; il règle par chèque à trente jours.
   (testeurs du 23/12 : Mourad N029, N030, N038, N039, N056 ; les clients N043, N044.) */
console.log("\n== 4 ter. Un devis à la main, accepté par son lien, réglé par chèque à trente jours ==");
if (section("4ter")) {
  await sansDoubleAuthentification("gerant@quincaillerie.test");
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "gerant-quincaillerie-pro");
  const Q = `${C}/gestion/quincaillerie-demo`;
  // Un client par passage : le parcours se rejoue sur une base déjà utilisée.
  const id = new Date().toISOString().replace(/\D/g, "").slice(6, 14);
  const SOCIETE = `Bâtiplus ${id}`;
  const TELEPHONE = `22${id.slice(2)}`;
  const EMAIL = `achats.${id}@batiplus.test`;
  const plat = (s) => s.replace(/\s+/g, " ").trim();
  const lire = async (loc) => plat(await loc.innerText());
  const succes = () => page.locator(".message-succes, .bo-message").first().innerText().then(plat).catch(() => "");
  const envoie = async (loc) => { await t.envoie(page, loc); await page.waitForLoadState("networkidle"); };
  /** Un article au clavier : cherché, Entrée, sa quantité. */
  const ajoute = async (sku, n) => {
    await clic(page, page.getByLabel("Chercher un article"));
    await tape(page, sku);
    await page.waitForTimeout(400);
    await page.keyboard.press("Enter");
    const ligne = page.locator(".dv-ligne").last();
    await ligne.locator("input[name^='l:']").fill(String(n));
    return ligne;
  };
  /** Le dernier e-mail reçu à cette adresse (relais local). */
  const courriel = async (adresse, mot) => {
    let lu = null;
    await attend(async () => {
      const r = await fetch(`${process.env.RELAIS ?? "http://127.0.0.1:54321"}/email-dev/rendu/dernier?email=${encodeURIComponent(adresse)}`);
      const e = r.ok ? await r.json() : null;
      if (!e || !JSON.stringify(e).includes(mot)) return false;
      lu = e;
      return true;
    }, 10000);
    return lu;
  };
  let lien = "", numero = "", commande = "", manque = 0;
  /** Le taux de TVA de la boutique (Réglages → Informations légales), posé et retiré par l'API : le jeu de démo n'en a pas. */
  const cleService = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const QUINCAILLERIE = "00000000-0000-4000-8000-000000000002";
  const reglage = (methode, cle, valeur) => fetch(`${process.env.RELAIS ?? "http://127.0.0.1:54321"}/rest/v1/reglages${methode === "DELETE" ? `?boutique_id=eq.${QUINCAILLERIE}&cle=eq.${cle}` : ""}`, {
    method: methode,
    headers: { apikey: cleService, authorization: `Bearer ${cleService}`, "content-type": "application/json", prefer: "return=minimal,resolution=merge-duplicates" },
    ...(methode === "DELETE" ? {} : { body: JSON.stringify({ boutique_id: QUINCAILLERIE, cle, valeur }) }),
  });

  await etape("connexion ; le règlement à échéance s'allume dans les réglages", async () => {
    await connexion(page, "gerant@quincaillerie.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    await clic(page, page.locator("#code"));
    await tape(page, totp((await page.locator("[data-secret-totp]").textContent()).trim()));
    await page.keyboard.press("Enter");
    await entre(page, "quincaillerie-demo");
    await page.goto(`${Q}/reglages/paiement`, { waitUntil: "networkidle" });
    const bascule = page.getByLabel(/Chèque, virement ou traite, à échéance/);
    if (!(await bascule.isChecked())) {
      await clic(page, page.getByText("Chèque, virement ou traite, à échéance (professionnels)"));
      await envoie(page.locator("section:has(#t-paiement)").getByRole("button", { name: "Enregistrer" }));
    }
    verifie(await page.getByLabel(/Chèque, virement ou traite, à échéance/).isChecked(), "allumé d'un geste, éteint au départ");
    await capture(page, "gestion-reglage-echeance");
  });

  await etape("un compte professionnel ouvert par la boutique, sans attendre la demande", async () => {
    await page.goto(`${Q}/clients/pros`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("link", { name: "Ouvrir un compte" }));
    await page.waitForURL(/\/clients\/pros\/ouvrir/);
    await clic(page, page.getByRole("button", { name: "Nouveau client" }));
    await page.getByLabel("Raison sociale").fill(SOCIETE);
    await page.getByLabel("Numéro", { exact: true }).fill(TELEPHONE);
    await page.getByLabel(/^E-mail/).fill(EMAIL);
    await page.getByLabel(/Matricule fiscal/).fill("1234567/A/M/000");
    await envoie(page.getByRole("button", { name: "Ouvrir le compte" }));
    verifie((await lire(page.locator("h1"))).includes(SOCIETE), `sa fiche porte sa raison sociale, pas « Sans nom » (${await lire(page.locator("h1"))})`);
    verifie(Boolean(await courriel(EMAIL, "compte professionnel")), "il l'apprend par e-mail");
    await page.getByLabel("Moyen").selectOption("cheque");
    await page.getByLabel("Échéance").selectOption("30");
    await envoie(page.getByRole("button", { name: "Enregistrer ses conditions" }));
    verifie((await lire(page.locator("main"))).includes("par chèque, 30 jours après la livraison"), "ses conditions : par chèque, 30 jours après la livraison");
    await capture(page, "gestion-compte-pro-ouvert");
  });

  await etape("nouveau devis : le client du fichier, soixante casques pour neuf en stock, le total en HT, TVA et TTC", async () => {
    verifie((await reglage("POST", "catalogue.tva_defaut", "19")).ok, "la boutique vend à 19 % de TVA");
    await page.goto(`${Q}/devis`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("link", { name: "Nouveau devis" }));
    await page.waitForURL(/\/devis\/nouveau/);
    await clic(page, page.getByLabel("Chercher un client"));
    await tape(page, SOCIETE);
    await page.waitForTimeout(600);
    await page.keyboard.press("Enter");
    verifie((await lire(page.locator("main"))).includes(SOCIETE), "le client se retrouve par sa raison sociale");
    const casques = await ajoute("CAS-BLA", 60);
    // (neuf au départ ; un autre parcours a pu en vendre)
    const [, reste] = (await lire(casques)).match(/Il manque (\d+) pièces?/) ?? [];
    manque = Number(reste ?? 0);
    const enStock = Number((await lire(casques)).match(/(\d+) en stock/)?.[1] ?? 0);
    verifie(manque > 0 && manque + enStock === 60, `la ligne dit ce qui manque (${(await lire(casques)).slice(0, 160)})`);
    const forets = await ajoute("FC-4", 57);
    // Une remise qui tombe entre deux dixièmes : l'arrondi se dit (N038 : 55,575 devenu 55,600 sans un mot).
    await page.locator("#dv-remise").fill("2,5");
    await clic(page, page.getByRole("button", { name: "Appliquer à toutes les lignes" }));
    verifie(/3,861 arrondi à 3,900/.test(await lire(forets)), `la ligne dit l'arrondi (${(await lire(forets)).match(/\d+,\d+ arrondi à \d+,\d+/)?.[0] ?? "rien"})`);
    await page.locator("input[name=frais_mode][value=montant]").check();
    await page.getByLabel("Transport du devis, en dinars").fill("60");
    await page.waitForTimeout(600);
    const totaux = await lire(page.locator(".dv-barre"));
    verifie(/Total HT \d/.test(totaux) && /TVA 19 % \d/.test(totaux) && /Total TTC \d/.test(totaux), `les totaux : hors taxe, TVA, TTC (${totaux.slice(0, 140)})`);
    verifie(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde");
    await capture(page, "gestion-devis-nouveau");
    await envoie(page.getByRole("button", { name: "Envoyer le devis" }));
    numero = (await lire(page.locator("h1"))).match(/DEV-\d+/)?.[0] ?? "";
    verifie((await succes()).includes(`Devis envoyé par e-mail à ${EMAIL}`), `« ${await succes()} »`);
    lien = await page.locator(".dv-lien").inputValue();
    verifie(/\/devis\/[0-9a-f]{64}$/.test(lien), "le lien du devis, imprévisible, prêt à copier");
    const recu = await courriel(EMAIL, numero);
    verifie(Boolean(recu) && JSON.stringify(recu).includes(lien) && /valent jusqu.{1,3}au/.test(recu.texte ?? JSON.stringify(recu)), `l'e-mail porte le lien et la date de fin (« ${recu?.sujet} »)`);
    const wa = decodeURIComponent((await page.locator("a[href^='https://wa.me/']").first().getAttribute("href")) ?? "");
    verifie(wa.includes(lien) && wa.includes(numero), "le message WhatsApp aussi");
    await capture(page, "gestion-devis-a-la-main");
  });

  await etape("le client l'ouvre au téléphone, sans compte, et l'accepte malgré les pièces à recevoir", async () => {
    const tel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const p = await tel.newPage();
    t.espion(p, "client-devis");
    const r = await p.goto(lien, { waitUntil: "networkidle" });
    const entetes = r.headers();
    verifie(r.status() === 200 && /no-store/.test(entetes["cache-control"] ?? "") && /noindex/.test(entetes["x-robots-tag"] ?? ""), "le lien s'ouvre ; ni gardé en cache, ni référencé");
    const texte = await lire(p.locator("main"));
    verifie(/valables jusqu'au/.test(texte), "la date de fin, en toutes lettres");
    verifie(/à recevoir/.test(texte), "il sait qu'une partie est à recevoir");
    verifie(/par chèque, 30 jours après la livraison/.test(texte), "et comment il règle : par chèque, 30 jours après la livraison");
    verifie(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "rien ne déborde au téléphone");
    await capture(p, "devis-lien-telephone");
    await p.getByRole("button", { name: "Accepter ce devis" }).tap();
    await p.getByLabel(/^Votre nom/).fill("Karim Jaziri").catch(() => {});
    await p.getByLabel("Adresse", { exact: true }).fill("Zone industrielle Poudrière, lot 12");
    await p.getByLabel("Ville ou délégation").fill("Sfax");
    await p.getByLabel("Gouvernorat").selectOption({ label: "Sfax" });
    await p.getByRole("checkbox").check();
    await p.getByRole("button", { name: "Accepter et commander" }).tap();
    await p.waitForURL(/\/commande\/merci/, { timeout: 15000 });
    await p.waitForLoadState("networkidle");
    const merci = await lire(p.locator(".merci"));
    commande = merci.match(/QDS-\d{4}-\d{5}/)?.[0] ?? "";
    verifie(Boolean(commande), `accepté : c'est la commande ${commande}`);
    verifie(/Vous réglez .* à la boutique, par chèque, 30 jours après la livraison/.test(merci) && !/au livreur\. Vous pouvez refuser/.test(merci), "la suite : il règle la boutique, rien au livreur");
    await capture(p, "devis-lien-merci");
    await p.goto(lien, { waitUntil: "networkidle" });
    verifie((await lire(p.locator("main"))).includes(commande), "le lien rouvert dit la commande, il ne s'accepte pas deux fois");
    await tel.close();
  });

  await etape("la commande sait ce qui manque ; le stock de la vitrine ne passe pas sous zéro", async () => {
    await page.goto(`${Q}/commandes/${commande}`, { waitUntil: "networkidle" });
    const fiche = await lire(page.locator("main"));
    verifie(fiche.includes(`Il manque ${manque} pièces`), `« Il manque ${manque} pièces » : ce qu'il y a est mis de côté, le reste attendu`);
    verifie(fiche.includes("par chèque, 30 jours après la livraison"), "et elle se règle par chèque, à trente jours");
    await capture(page, "gestion-commande-attend-pieces");
    await page.goto(`${Q}?etape=precommandes`, { waitUntil: "networkidle" });
    verifie((await lire(page.locator(".bo-liste"))).includes(commande), "elle est rangée dans « Attendent des pièces », pas « À préparer »");
    // Rien ne reste derrière ce passage : elle s'annule, les pièces mises de côté reviennent.
    await page.goto(`${Q}/commandes/${commande}`, { waitUntil: "networkidle" });
    await clic(page, page.locator("summary", { hasText: "Annuler la commande" }));
    const motif = page.locator("form:has(input[value='annuler']) [name=motif]");
    if (await motif.count()) await motif.fill("Essai du parcours");
    await envoie(page.getByRole("button", { name: /^(Oui, )?[Aa]nnuler la commande/ }).last());
    verifie(/annulée/i.test(await lire(page.locator("main"))), "annulée : les pièces reviennent");
  });

  await etape("un second devis, accepté au téléphone ; livré, il reste dû ; le chèque se note", async () => {
    await page.goto(`${Q}/devis/nouveau`, { waitUntil: "networkidle" });
    await clic(page, page.getByLabel("Chercher un client"));
    await tape(page, SOCIETE);
    await page.waitForTimeout(600);
    await page.keyboard.press("Enter");
    await ajoute("VBF-4X40-U", 40);
    await page.locator("input[name=frais_mode][value=offerte]").check();
    await page.waitForTimeout(500);
    await envoie(page.getByRole("button", { name: "Envoyer le devis" }));
    await clic(page, page.locator(".dv-accord-carte > summary"));
    await page.getByLabel("Au nom de").fill("Karim Jaziri");
    await page.locator(".dv-accord-carte").getByLabel(/^Adresse/).fill("Zone industrielle Poudrière, lot 12");
    await page.locator(".dv-accord-carte").getByLabel(/^Ville/).fill("Sfax");
    await page.locator(".dv-accord-carte").getByLabel("Gouvernorat").selectOption({ label: "Sfax" });
    await capture(page, "gestion-devis-accord");
    await envoie(page.getByRole("button", { name: "Il accepte : créer la commande" }));
    const n = (await lire(page.locator("main"))).match(/QDS-\d{4}-\d{5}/)?.[0] ?? "";
    verifie(Boolean(n), `son accord noté crée la commande ${n}`);
    await page.goto(`${Q}/bordereaux?n=${n}`, { waitUntil: "networkidle" });
    verifie(/Rien à encaisser/.test(await lire(page.locator(".bdx"))) && /Règlement par chèque, à la boutique/.test(await lire(page.locator(".bdx"))), "le bordereau : rien à encaisser au livreur");
    await page.goto(`${Q}/commandes/${n}`, { waitUntil: "networkidle" });
    await envoie(page.getByRole("button", { name: "Marquer expédiée" }));
    await envoie(page.getByRole("button", { name: /^Livrée/ }).first());
    await page.goto(`${Q}/encaissements`, { waitUntil: "networkidle" });
    const groupe = page.locator(".ec-groupe:not([aria-labelledby=t-banque])", { hasText: SOCIETE });
    verifie((await lire(groupe)).includes(n), "Encaissements : ce qu'il doit, à son nom, commande par commande");
    await capture(page, "gestion-encaissements-dus");

    // Livrée hier, et non aujourd'hui : l'échéance recule d'un jour, la fiche propose de le lui dire (alpha, clients N080).
    const due = async () => (await (await fetch(`${process.env.RELAIS ?? "http://127.0.0.1:54321"}/rest/v1/commandes?boutique_id=eq.${QUINCAILLERIE}&numero=eq.${n}&select=echeance_le`, {
      headers: { apikey: cleService, authorization: `Bearer ${cleService}` } })).json())[0].echeance_le;
    const avantLe = await due();
    const taille = page.viewportSize();
    const auTelephone = async (nom, dit) => {
      await page.setViewportSize({ width: 390, height: 844 });
      verifie(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${dit} : au téléphone, rien ne déborde`);
      await capture(page, nom, true);
      await page.setViewportSize(taille);
    };
    // La commande n'est née qu'aujourd'hui : on la vieillit de deux jours, pour pouvoir la dire livrée hier.
    await fetch(`${process.env.RELAIS ?? "http://127.0.0.1:54321"}/rest/v1/commandes?boutique_id=eq.${QUINCAILLERIE}&numero=eq.${n}`, {
      method: "PATCH", headers: { apikey: cleService, authorization: `Bearer ${cleService}`, "content-type": "application/json" },
      body: JSON.stringify(Object.fromEntries(["created_at", "confirmee_at", "expediee_at"].map((k) => [k, new Date(Date.now() - 2 * 86_400_000).toISOString()]))) });
    await page.goto(`${Q}/commandes/${n}`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#jour-livraison > summary"));
    const champ = page.locator("#jour-livraison input[name=livree_le]");
    const hier = new Date(Date.parse(`${await champ.inputValue()}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    await champ.fill(hier);
    await envoie(page.getByRole("button", { name: "Corriger le jour" }));
    const apresLe = await due();
    verifie(Date.parse(avantLe) - Date.parse(apresLe) === 86_400_000, `son échéance recule d'un jour (${avantLe} → ${apresLe})`);
    verifie(/la date de son règlement a changé/.test(await lire(page.locator("main"))), "la fiche propose de le prévenir de sa nouvelle date");
    await auTelephone("gestion-echeance-deplacee-mobile", "l'échéance déplacée");

    // Et cette date tombe un jour où la boutique ferme : la liste, la fiche et les horaires le disent (alpha, Mourad N106).
    await reglage("POST", "livraison.jours_fermes", `${apresLe}/${apresLe} Aïd el-Fitr`);
    await page.reload({ waitUntil: "networkidle" });
    verifie(/est un de vos jours sans livraison \(Aïd el-Fitr\)/.test(await lire(page.locator(".rg-panneau"))), "la fiche dit que l'échéance tombe un jour sans livraison");
    await auTelephone("gestion-echeance-fermee-fiche-mobile", "l'échéance un jour fermé");
    await page.goto(`${Q}/reglages/contact`, { waitUntil: "networkidle" });
    verifie(/Aïd el-Fitr/.test(await lire(page.locator("#horaires-fermetures"))), "Contact : ces horaires ne disent rien de ce jour-là");
    await page.goto(`${Q}/encaissements`, { waitUntil: "networkidle" });
    verifie(/Jour sans livraison : Aïd el-Fitr/.test(await lire(groupe)), "« Ce que doivent » le dit aussi");
    await auTelephone("gestion-echeance-fermee-mobile", "la liste");
    await reglage("DELETE", "livraison.jours_fermes");

    await groupe.getByRole("checkbox").first().check();
    await groupe.getByLabel("N° du chèque").fill("0012345, BIAT");
    await envoie(groupe.getByRole("button", { name: "Noter le règlement" }));
    verifie(/Règlement noté/.test(await succes()), `« ${await succes()} »`);
    verifie(await page.locator(".ec-groupe:not([aria-labelledby=t-banque])", { hasText: SOCIETE }).count() === 0, "il ne doit plus rien");
    // Le chèque est dans le tiroir : il reste à le porter à la banque (alpha, Mourad N073).
    const banque = page.locator("section[aria-labelledby=t-banque]");
    verifie(/0012345, BIAT/.test(await lire(banque)), "« À porter à la banque » : son chèque attend, avec son numéro");
    await capture(page, "gestion-encaissements-banque");
    await envoie(banque.getByRole("button", { name: "Porté" }).first());
    verifie(await page.locator("section[aria-labelledby=t-banque]", { hasText: "0012345" }).count() === 0, `porté : il quitte la liste (« ${await succes()} »)`);
    await page.goto(`${Q}/commandes/${n}`, { waitUntil: "networkidle" });
    verifie(/Réglée/.test(await lire(page.locator(".rg-panneau"))) && /0012345, BIAT/.test(await lire(page.locator(".rg-panneau"))), "la commande dit « Réglée », avec le numéro du chèque");
    await capture(page, "gestion-commande-reglee");
  });

  await etape("un troisième devis, refusé par son lien : la boutique lit pourquoi ; puis tout s'éteint", async () => {
    await page.goto(`${Q}/devis/nouveau`, { waitUntil: "networkidle" });
    await clic(page, page.getByLabel("Chercher un client"));
    await tape(page, SOCIETE);
    await page.waitForTimeout(600);
    await page.keyboard.press("Enter");
    await ajoute("VPP-25", 2);
    await page.locator("input[name=frais_mode][value=offerte]").check();
    await page.waitForTimeout(500);
    await envoie(page.getByRole("button", { name: "Envoyer le devis" }));
    const adresse = page.url();
    const visiteur = await (await navigateur.newContext({ viewport: { width: 1280, height: 800 }, locale: "fr-FR" })).newPage();
    await visiteur.goto(await page.locator(".dv-lien").inputValue(), { waitUntil: "networkidle" });
    await clic(visiteur, visiteur.getByRole("button", { name: /^(Refuser|Non)/ }).first());
    await visiteur.locator("textarea").first().fill("Trouvé moins cher à Sakiet Ezzit");
    await capture(visiteur, "devis-lien-refus");
    await clic(visiteur, visiteur.getByRole("button", { name: /^(Refuser|Confirmer)/ }).last());
    verifie(await attend(async () => /refus/i.test(await lire(visiteur.locator("main")))), "le client refuse, avec son motif");
    await visiteur.context().close();
    await page.goto(adresse, { waitUntil: "networkidle" });
    verifie((await lire(page.locator("main"))).includes("Trouvé moins cher à Sakiet Ezzit"), "la fiche du devis dit pourquoi");
    await page.goto(`${Q}/reglages/paiement`, { waitUntil: "networkidle" });
    await clic(page, page.getByText("Chèque, virement ou traite, à échéance (professionnels)"));
    await envoie(page.locator("section:has(#t-paiement)").getByRole("button", { name: "Enregistrer" }));
    verifie(!(await page.getByLabel(/Chèque, virement ou traite, à échéance/).isChecked()), "le réglage revient éteint");
    await reglage("DELETE", "catalogue.tva_defaut");
  });

  await etape("un retrait au magasin, finalement à livrer", async () => {
    // Le client ne pourra pas venir (bêta, Slim S033) : la même commande part à domicile, frais et total refaits.
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const entetes = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=representation" };
    const rest = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/commandes`;
    const autre = await fetch(rest, {
      method: "POST", headers: entetes,
      body: JSON.stringify({ boutique_id: "00000000-0000-4000-8000-000000000002", contact_nom: "Zohra Mbarek", contact_telephone: "+21620444555",
        mode_livraison: "retrait", sous_total_millimes: 13800, total_millimes: 13800 }),
    });
    const [zohra] = autre.ok ? await autre.json() : [];
    await page.goto(`${C}/gestion/quincaillerie-demo/commandes/${encodeURIComponent(zohra?.numero ?? "")}`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("button", { name: "Finalement, à livrer" }));
    const modif = page.locator(".bo-modif");
    await modif.getByLabel("Adresse", { exact: true }).fill("8 rue Ibn Khaldoun");
    await modif.getByLabel("Ville").fill("Hammam-Lif");
    await modif.getByLabel("Gouvernorat").selectOption({ label: "Ben Arous" });
    await clic(page, modif.getByRole("button", { name: "Voir les frais" }));
    await modif.locator(".bo-modif-total").waitFor({ timeout: 8000 });
    verifie((await modif.locator(".bo-modif-total").innerText()).includes("Retrait gratuit"), `finalement à livrer : « ${(await modif.locator(".bo-modif-total").innerText()).replace(/\s+/g, " ")} »`);
    await capture(page, "gestion-retrait-a-livrer");
    await clic(page, modif.getByRole("button", { name: "La faire livrer" }));
    await page.waitForURL(/fait=a-livrer/);
    const livree = (await (await fetch(`${rest}?id=eq.${zohra?.id}&select=mode_livraison,livraison_ville,frais_livraison_millimes,total_millimes`, { headers: entetes })).json())[0];
    verifie(livree?.mode_livraison === "domicile" && livree.livraison_ville === "Hammam-Lif" && livree.total_millimes === 13800 + livree.frais_livraison_millimes
      && (await page.locator(".bo-fiche-cote").innerText()).includes("8 rue Ibn Khaldoun"),
      `elle part à Hammam-Lif, le total a suivi (${livree?.total_millimes})`);
  });
  await ctx.close();
}

/* ------------------------------------------------------------------ */
console.log("\n== 5. Le préparateur d'une autre boutique ==");
if (section("5")) {
  const ctx = await navigateur.newContext({ viewport: { width: 1280, height: 860 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "prepa", attendue);

  await etape("sa boutique, et ce que son rôle permet", async () => {
    await connexion(page, "prepa@quincaillerie.test");
    await entre(page, "quincaillerie-demo");
    verifie(true, "le préparateur entre dans le backoffice de la quincaillerie");
    verifie((await page.locator(".bo-etapes [aria-current=page]").innerText()).includes("À préparer"),
      "il arrive sur « À préparer » : son travail d'abord");
    await page.goto(`${C}/gestion/quincaillerie-demo?etape=a_confirmer`, { waitUntil: "networkidle" });
    const premiere = page.locator(".bo-ligne-lien").first();
    if (await premiere.count()) {
      await clic(page, premiere);
      await page.waitForURL(/commandes\//);
      verifie(await page.getByRole("button", { name: /Confirmée/ }).count() === 0, "à confirmer : le préparateur ne voit pas les boutons de confirmation");
      verifie((await page.locator(".bo-action").innerText()).includes("revient"), "la fiche dit à qui revient la confirmation");
    } else {
      verifie((await page.locator(".bo-vide").innerText()).includes("Aucune commande"), "aucune commande : la liste le dit");
    }
    await capture(page, "gestion-preparateur");
    // « Aujourd'hui » et la navigation ne lui demandent pas un geste qu'il n'a pas.
    await page.goto(`${C}/gestion/quincaillerie-demo/aujourdhui`, { waitUntil: "networkidle" });
    const cartes = await page.locator(".jd-carte-titre").allInnerTexts();
    verifie(cartes.length > 0 && !cartes.some((c) => /Devis à chiffrer|Comptes pro à valider|Avis à relire/.test(c)),
      `« Aujourd'hui » : ni devis à chiffrer, ni compte pro à valider, ni avis à relire (${cartes.join(" · ")})`);
    verifie(await page.locator(".app-nav a[href$='/clients'] .app-nav-compte").count() === 0, "pas de pastille sur « Clients » : il ne valide pas les comptes pro");
  });

  await etape("un client a écrit : il le lit, et sait qui lui répond (alpha, Mourad N105)", async () => {
    const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const entetes = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=representation" };
    const pose = async (table, corps) => (await (await fetch(`${SUPA}/rest/v1/${table}`, { method: "POST", headers: entetes, body: JSON.stringify(corps) })).json())[0];
    const QUINC = "00000000-0000-4000-8000-000000000002";
    const [v] = await (await fetch(`${SUPA}/rest/v1/variantes?boutique_id=eq.${QUINC}&sku=eq.FHSS-19&select=id,prix_millimes`, { headers: entetes })).json();
    const c = await pose("commandes", { boutique_id: QUINC, origine: "vitrine", statut: "confirmee", confirmee_at: new Date().toISOString(), contact_nom: "Slim Gargouri", contact_telephone: "+21698412733",
      livraison_ligne1: "14 rue de Kerkennah", livraison_ville: "Sfax", livraison_gouvernorat: "sfax", sous_total_millimes: v.prix_millimes, total_millimes: v.prix_millimes });
    await pose("commande_lignes", { boutique_id: QUINC, commande_id: c.id, variante_id: v.id, produit_nom: "Coffret de forets", sku: "FHSS-19", prix_unitaire_millimes: v.prix_millimes, quantite: 1, total_ligne_millimes: v.prix_millimes });
    await pose("commande_demandes", { boutique_id: QUINC, commande_id: c.id, genre: "message", voie: "suivi", message: "Dites au livreur d'appeler avant, le portail est bleu." });
    await page.goto(`${C}/gestion/quincaillerie-demo/commandes/${c.numero}`, { waitUntil: "networkidle" });
    const avant = (await page.locator(".bo-avant").innerText()).replace(/\s+/g, " ");
    verifie(/Au suivi, sans se connecter, on vous a écrit, .+ appelez Slim avant/.test(avant) && /Lui répondre revient à qui confirme les commandes/.test(avant) && await page.locator(".bo-avant a").count() === 0, `au-dessus du bouton : « ${avant} »`);
    verifie(await page.getByText("C'est vu", { exact: false }).count() === 0, "et aucun lien vers une réponse qu'il ne peut pas donner");
    await capture(page, "gestion-preparateur-message", true);
  });

  await etape("au catalogue : il tient le stock, pas les fiches", async () => {
    await page.goto(`${C}/gestion/quincaillerie-demo/produits`, { waitUntil: "networkidle" });
    verifie(await page.getByRole("link", { name: "Nouveau produit" }).count() === 0, "pas de bouton « Nouveau produit »");
    verifie(await page.getByRole("link", { name: "Réception" }).count() === 1, "mais la réception d'un arrivage, oui : c'est lui qui déballe");
    verifie(await page.locator(".cat-coche").count() === 0, "ni case à cocher pour les gestes groupés");
    const lot = await posteBrut(ctx, `/gestion/quincaillerie-demo/produits/lot`, { geste: "brouillon", tous: "1" });
    verifie(lot.status === 303 && decodeURIComponent(lot.location.replace(/\+/g, " ")).includes("Seuls le propriétaire et les administrateurs"),
      `un geste groupé posté à la main : refusé (${lot.status})`);
    await clic(page, page.locator(".cat-ligne-lien").first());
    await page.waitForURL(/\/produits\/[0-9a-f-]{36}/);
    await page.waitForLoadState("networkidle");
    verifie(await page.locator(".var-stock").count() > 0 && await page.locator(".var-prix").count() === 0,
      "les mouvements de stock, sans les prix");
    verifie(await page.getByRole("button", { name: "Enregistrer la fiche" }).count() === 0, "la fiche en lecture seule");
    verifie(await page.locator(".depot, .ph-barre, .ph-feuille").count() === 0, "ni dépôt ni rangement des photos");
    const photo = await posteBrut(ctx, `${new URL(page.url()).pathname}/photos`, { action: "retirer", image_id: "00000000-0000-0000-0000-000000000000" });
    verifie(photo.status === 303 && decodeURIComponent(photo.location.replace(/\+/g, " ")).includes("rôle"),
      `retirer une photo à la main : refusé aussi (${photo.status})`);
    const fiche = await posteBrut(ctx, `${new URL(page.url()).pathname}/action`, { action: "fiche", nom: "Pirate", version: "" });
    verifie(fiche.status === 303 && decodeURIComponent(fiche.location.replace(/\+/g, " ")).includes("rôle"),
      `même en postant le formulaire à la main, la base refuse (${fiche.status})`);
  });

  await etape("une commande à retirer au magasin : prête, puis retirée", async () => {
    // Une commande en retrait, confirmée par le propriétaire (écrite en base,
    // comme la vitrine et l'appel de confirmation l'auraient fait).
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const entetes = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=representation" };
    const rest = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/commandes`;
    const r = await fetch(rest, {
      method: "POST", headers: entetes,
      body: JSON.stringify({ boutique_id: "00000000-0000-4000-8000-000000000002", contact_nom: "Anis Kammoun", contact_telephone: "+21624681357",
        mode_livraison: "retrait", sous_total_millimes: 89000, total_millimes: 89000 }),
    });
    const [cmd] = r.ok ? await r.json() : [];
    const confirme = cmd ? await fetch(`${rest}?id=eq.${cmd.id}`, { method: "PATCH", headers: entetes, body: JSON.stringify({ statut: "confirmee" }) }) : null;
    verifie(Boolean(cmd?.numero) && confirme?.ok === true, `une commande à retirer, confirmée : ${cmd?.numero ?? r.status}`);

    await page.goto(`${C}/gestion/quincaillerie-demo?etape=a_preparer`, { waitUntil: "networkidle" });
    const ligne = page.locator(".bo-ligne", { hasText: cmd?.numero ?? "—" });
    verifie((await ligne.innerText()).includes("À retirer") && (await ligne.innerText()).includes("retrait en magasin"), "la liste la dit « à retirer »");
    await clic(page, ligne.locator(".bo-ligne-lien"));
    await page.waitForURL(/commandes\//);
    const action = page.locator(".bo-action");
    verifie((await action.innerText()).includes("Préparer la commande") && (await page.locator("#transporteur").count()) === 0
      && (await page.getByRole("link", { name: "Bordereau" }).count()) === 0,
      "préparer, sans transporteur ni bordereau");
    verifie((await page.locator(".bo-fiche-cote").innerText()).includes("Route de Tunis, km 3"), "la fiche dit à quel magasin elle attend");
    await t.envoie(page, page.getByRole("button", { name: "Prête au retrait" }));
    await page.waitForURL(/fait=expedier/);
    verifie((await page.getByRole("status").innerText()).includes("prête au retrait"), `« ${await page.getByRole("status").innerText()} »`);
    const prevenir = page.locator(".bo-prevenir").getByRole("link", { name: "Lui écrire sur WhatsApp" });
    const message = decodeURIComponent((await prevenir.getAttribute("href"))?.split("text=")[1] ?? "");
    verifie(message.includes(cmd?.numero ?? "—") && message.includes("Route de Tunis, km 3") && message.includes("89,000 TND"),
      "le message WhatsApp « c'est prêt » : le numéro, le magasin, le montant");
    verifie((await page.locator(".bo-progression").innerText()).includes("Prête"), "la frise dit « prête »");
    await capture(page, "gestion-retrait-prete");
    await t.envoie(page, page.getByRole("button", { name: "Retirée et payée au comptoir" }));
    await page.waitForURL(/fait=livrer/);
    verifie((await page.getByRole("status").innerText()).includes("Retrait enregistré") && (await page.locator(".bo-fiche-tete").innerText()).includes("Retirée"),
      "retirée : le paiement est encaissé");
    await capture(page, "gestion-retrait-retiree");
  });

  await etape("les réglages, en lecture seule", async () => {
    await page.goto(`${C}/gestion/quincaillerie-demo/reglages`, { waitUntil: "networkidle" });
    verifie((await page.locator("main").innerText()).includes("Lecture seule"), "l'écran le dit");
    await page.goto(`${C}/gestion/quincaillerie-demo/reglages/livraison`, { waitUntil: "networkidle" });
    verifie((await page.locator("main").innerText()).includes("Lecture seule"), "chaque thème aussi");
    verifie(await page.getByRole("button", { name: /^Enregistrer/ }).count() === 0, "aucun bouton « Enregistrer »");
    verifie(await page.locator("fieldset:disabled").count() >= 3, "les champs sont grisés");
    const r = await posteBrut(ctx, "/gestion/quincaillerie-demo/reglages/enregistrer", { section: "commandes", "compte.obligatoire": "0" });
    verifie(r.status === 303 && decodeURIComponent(r.location.replace(/\+/g, " ")).includes("propriétaire"),
      `même en postant le formulaire à la main, la base refuse (${r.status})`);
  });

  await etape("l'abonnement, pas pour lui", async () => {
    await page.goto(`${C}/gestion/quincaillerie-demo/reglages`, { waitUntil: "networkidle" });
    verifie(await page.locator(".rg-tuile", { hasText: "Abonnement" }).count() === 0, "pas de tuile « Abonnement »");
    // L'adresse tapée à la main : renvoyé aux Réglages, avec l'avis « réservé » (jamais une page « introuvable » muette).
    await page.goto(`${C}/gestion/quincaillerie-demo/abonnement`, { waitUntil: "networkidle" });
    const arrivee = new URL(page.url());
    verifie(arrivee.pathname === "/gestion/quincaillerie-demo/reglages" && arrivee.searchParams.get("reserve") === "abonnement"
      && (await page.locator(".avis-reserve").count()) === 1,
      `l'adresse tapée à la main : renvoyé aux Réglages, et l'écran dit pourquoi (${arrivee.pathname}${arrivee.search})`);
  });

  await etape("l'export des données, pas pour lui", async () => {
    await page.goto(`${C}/gestion/quincaillerie-demo/reglages`, { waitUntil: "networkidle" });
    verifie(await page.locator(".rg-tuile", { hasText: "Vos données" }).count() === 0, "pas de tuile « Vos données »");
    await page.goto(`${C}/gestion/quincaillerie-demo/export/clients`, { waitUntil: "networkidle" });
    verifie(decodeURIComponent(page.url().replace(/\+/g, " ")).includes("Seuls le propriétaire et l'administrateur exportent"),
      "l'adresse de l'export, tapée à la main : la base refuse");
  });

  await etape("les pages de la boutique : ni le lien, ni l'écriture", async () => {
    verifie(await page.locator(".app-cote a[href$='/apparence']").count() === 0, "pas d'« Éditeur de la vitrine » pour le préparateur");
    verifie(await page.locator(".app-cote a[href$='/accueil']").count() === 0, "ni « Page d'accueil »");
    // Comme l'éditeur l'enverrait : la base refuse.
    const r = await page.evaluate(async () => {
      const d = new FormData();
      d.set("geste", "page");
      d.set("slug", "essai");
      d.set("contenu", JSON.stringify({ titre_fr: "Essai", corps_fr: "Un essai", genre: "texte", publie: true, dans_pied: true }));
      const x = await fetch("/gestion/quincaillerie-demo/apparence/action", { method: "POST", body: d, headers: { accept: "application/json" } });
      return x.json();
    });
    verifie(r.ok === false && String(r.message).includes("Seuls le propriétaire et l'administrateur écrivent"), `écrire une page à la main : la base refuse (${r.message})`);
    const a = await posteBrut(ctx, "/gestion/quincaillerie-demo/apparence/action", {
      geste: "brouillon", version_brouillon: "",
      contenu: JSON.stringify({ code: "technique", couleurs: {}, polices: {}, style: {}, sections: [{ type: "hero" }] }),
    });
    verifie(a.status === 303 && decodeURIComponent(a.location.replace(/\+/g, " ")).includes("Seuls le propriétaire et l'administrateur règlent"),
      `composer l'accueil à la main : la base refuse (${a.status})`);
  });

  await etape("les devis : il lit, il ne chiffre pas", async () => {
    await page.goto(`${C}/gestion/quincaillerie-demo/devis/DEV-00002`, { waitUntil: "networkidle" });
    verifie(await page.locator(".dv-form").count() === 0, "la fiche d'un devis, sans le chiffrage");
    const r = await posteBrut(ctx, "/gestion/quincaillerie-demo/devis/DEV-00002/action", { action: "annuler", motif: "Essai" });
    verifie(r.status === 303 && decodeURIComponent(r.location.replace(/\+/g, " ")).includes("revient à la direction"),
      `annuler à la main : la base refuse (${r.status})`);
  });

  await etape("les clients : il voit, il ne juge pas", async () => {
    await page.goto(`${C}/gestion/quincaillerie-demo/clients`, { waitUntil: "networkidle" });
    verifie((await page.locator("h1").innerText()).includes("Clients"), "la liste des clients s'ouvre");
    const premier = page.locator(".cl-ligne-lien").first();
    if (await premier.count()) {
      await clic(page, premier);
      await page.waitForURL(/\/clients\/[0-9a-f-]{36}$/);
      await page.waitForLoadState("networkidle");
      verifie(await page.locator("input[name=niveau]").count() === 0 && await page.locator("#note").count() === 0,
        "la fiche, sans le réglage de confiance ni la note");
      const id = new URL(page.url()).pathname.split("/").pop();
      const r = await posteBrut(ctx, `/gestion/quincaillerie-demo/clients/${id}/action`, { action: "confiance", niveau: "bloque", motif: "Essai" });
      verifie(r.status === 303 && decodeURIComponent(r.location.replace(/\+/g, " ")).includes("relation client"),
        `bloquer à la main : la base refuse (${r.status})`);
    } else {
      verifie((await page.locator(".vide").innerText()).includes("Personne"), "aucun client : la liste le dit");
    }
  });
  await ctx.close();

  // Un site vitrine (Atelier Ocre) ne vend pas : son backoffice ouvre sur ses Demandes, pas sur « Commandes ».
  const ctxOcre = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" });
  const ocre = await ctxOcre.newPage();
  t.espion(ocre, "atelier-ocre");
  await etape("un site vitrine : l'artisan arrive sur ses demandes", async () => {
    await connexion(ocre, "gerant@atelier-ocre.test", true);
    await ocre.waitForURL(/\/(double-authentification|gestion\/)/, { timeout: 15000 });
    if (/double-authentification/.test(ocre.url())) await ocre.getByRole("button", { name: "Plus tard" }).tap();
    await ocre.waitForURL(/\/gestion\/atelier-ocre\/demandes/, { timeout: 15000 });
    verifie((await ocre.locator("h1").first().innerText()).includes("Demandes"), "après la connexion : « Demandes », pas « Commandes : aucune commande à confirmer »");
    await capture(ocre, "gestion-site-vitrine-entree");
  });
  await ctxOcre.close();
}

/* ------------------------------------------------------------------ */
console.log("\n== 6. L'apparence de la vitrine (Dar Alia) ==");
if (section("6")) {
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "apparence");
  const V = t.adresse("maison.localhost");
  const cadre = () => page.frames().find((f) => f.url().startsWith(V));
  const html = async (nom) => (await cadre()?.evaluate((n) => document.documentElement.getAttribute(n), nom).catch(() => null)) ?? null;
  const titre = async () => (await cadre()?.evaluate(() => getComputedStyle(document.querySelector("h1, h2")).fontFamily).catch(() => "")) ?? "";
  const attend = async (fn, ms = 6000) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await fn()) return true; await pause(120); } return false; };
  const statut = () => page.locator(".ap-statut").innerText().catch(() => "");

  await etape("connexion, double authentification", async () => {
    await connexion(page, "gerant@dar-alia.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    await entre(page, "dar-alia");
    verifie(true, "la gérante de Dar Alia entre dans son backoffice");
  });

  await etape("l'éditeur de la vitrine : la vraie vitrine à côté", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Éditeur de la vitrine" }));
    await page.waitForURL(/\/apparence$/);
    await page.waitForLoadState("networkidle");
    verifie(await attend(async () => (await html("data-gabarit")) === "editorial", 10000), "le cadre montre la vitrine de Dar Alia, telle que publiée");
    verifie(await page.locator(".app-cote").isHidden() && await page.locator(".ap-quitter").isVisible(), "plein écran : le menu du backoffice se retire, « Backoffice » pour revenir");
    verifie((await statut()).includes("version publiée"), "rien à publier encore : « C'est la version publiée »");
    await capture(page, "apparence-ouverture");
  });

  await etape("une autre structure : le cadre rend le brouillon", async () => {
    verifie((await html("data-structure")) === "bento", "Dar Alia est en Bento");
    await clic(page, page.locator(".ap-option-large", { hasText: "Technique" }));
    verifie(await attend(async () => (await html("data-gabarit")) === "technique", 15000), "« Technique » : le cadre se recharge sur l'aperçu du brouillon, d'autres composants");
    await clic(page, page.locator(".ap-appareils button", { hasText: "Téléphone" }));
    await pause(1500);
    await capture(page, "apparence-technique-telephone");
    await clic(page, page.locator(".ap-option-large", { hasText: "Bento" }));
    verifie(await attend(async () => (await html("data-structure")) === "bento", 15000), "et revient au Bento");
    verifie((await html("data-coins")) === "ronds" && (await html("data-boutons")) === "pilule", "avec les coins ronds et les boutons en pilule qu'il conseille");
    await clic(page, page.locator(".ap-appareils button", { hasText: "Ordinateur" }));
  });

  await etape("le Monoproduit : la page de vente se pose en tête de l'accueil, puis « Défaire »", async () => {
    await clic(page, page.locator(".ap-option-large", { hasText: "Monoproduit" }));
    verifie(await attend(async () => (await html("data-structure")) === "monoproduit", 15000), "« Monoproduit » : le cadre rend le brouillon");
    verifie(await attend(async () => Boolean(await cadre()?.evaluate(() => Boolean(document.querySelector(".pv-vente .offres, .pv-vente .pv-commander") && document.getElementById("commande"))).catch(() => false)), 10000),
      "la page de vente en tête (le premier produit mis en avant), le formulaire de commande dessous");
    await clic(page, page.getByRole("tab", { name: /Accueil/ }));
    const premiere = await page.locator(".pa-liste .ac-section-texte > b").first().innerText().catch(() => "");
    verifie(premiere.startsWith("Le produit en vente"), `l'accueil reçoit sa section « Le produit en vente » en tête (${premiere})`);
    const ligne = (await page.locator(".pa-liste .ac-section").first().innerText()).replace(/\s+/g, " ");
    verifie(!ligne.includes("Masquée") && ligne.includes("premier produit mis en avant"), "sans produit choisi, elle n'est pas « masquée » : le premier mis en avant");
    await capture(page, "apparence-monoproduit");
    await clic(page, page.getByRole("button", { name: "Défaire" }));
    verifie(await attend(async () => (await html("data-structure")) === "bento", 15000), "« Défaire » : le Bento et ses sections reviennent");
    verifie(!(await page.locator(".pa-liste .ac-section-texte > b").first().innerText().catch(() => "")).startsWith("Le produit en vente"), "sans la section ajoutée");
    await clic(page, page.getByRole("tab", { name: /Style/ }));
  });

  await etape("les coins à la souris, les boutons au clavier", async () => {
    const angle = () => cadre().evaluate(() => getComputedStyle(document.querySelector(".ed-carte .cadre-image")).borderTopLeftRadius);
    const avant = await angle();
    await clic(page, page.locator(".ap-pli > summary", { hasText: "Formes" }));
    await clic(page, page.locator(".ap-option", { hasText: "Arrondis" }));
    verifie(await attend(async () => (await html("data-coins")) === "arrondis"), "« Arrondis » : la vitrine du cadre change aussitôt, sans recharger");
    const apres = await angle();
    verifie(apres !== avant && apres === "16px", `les photos des cartes suivent (${avant} → ${apres})`);
    await clic(page, page.locator(".ap-option:has(input[name='style.boutons'][value='contour'])"));
    verifie(await attend(async () => (await html("data-boutons")) === "contour"), "« Contour » à la souris");
    await page.locator("input[name='style.boutons'][value='contour']").focus();
    await page.keyboard.press("ArrowRight");
    verifie(await attend(async () => (await html("data-boutons")) === "pilule"), "la flèche du clavier passe à la forme suivante : « Pilule »");
  });

  await etape("une ambiance sombre, le brouillon s'enregistre seul", async () => {
    await clic(page, page.locator(".ap-ambiance", { has: page.locator(".ap-ambiance-nom", { hasText: /^Nuit$/ }) }));
    verifie(await attend(async () => (await html("data-mode")) === "sombre"), "« Nuit » : la vitrine passe en mode sombre");
    const fond = await cadre().evaluate(() => getComputedStyle(document.body).backgroundColor);
    verifie(fond === "rgb(18, 18, 18)", `son fond (${fond})`);
    const surPhoto = await cadre().evaluate(() => getComputedStyle(document.querySelector(".bn-une h1")).color);
    verifie(surPhoto === "rgb(255, 255, 255)", `le titre posé sur la photo d'ouverture reste blanc (${surPhoto})`);
    verifie((await page.locator(".ap-contrastes li[data-ok]").count()) === 3, "les trois contrastes se lisent (texte, texte secondaire, accent)");
    verifie(await attend(async () => (await statut()).includes("Brouillon enregistré"), 8000), "le brouillon s'enregistre de lui-même, une seconde plus tard");
    await capture(page, "apparence-nuit");
  });

  await etape("une police, défaite puis refaite", async () => {
    await clic(page, page.locator(".ap-pli > summary", { hasText: "Écriture" }));
    await clic(page, page.locator(".ap-police", { hasText: "Bodoni Moda" }));
    verifie(await attend(async () => (await titre()).includes("Bodoni")), "les titres de la vitrine en Bodoni Moda");
    await page.keyboard.press("Control+z");
    verifie(await attend(async () => !(await titre()).includes("Bodoni")), "Ctrl+Z : la police d'avant");
    await page.keyboard.press("Control+Shift+z");
    verifie(await attend(async () => (await titre()).includes("Bodoni")), "Ctrl+Maj+Z : Bodoni revient");
    await pause(1200);
    await capture(page, "apparence-bodoni");
  });

  await etape("le lien d'aperçu, hors du backoffice", async () => {
    await attend(async () => (await statut()).includes("Brouillon enregistré"), 8000);
    const lien = (await page.locator(".ap-lien code").innerText()).trim();
    verifie(/\?apercu=[0-9a-f-]{36}\.\d+$/.test(lien), "« Sur votre téléphone » : le lien du brouillon");
    const autre = await ctx.newPage();
    await autre.goto(lien, { waitUntil: "networkidle" });
    verifie(await autre.locator(".bandeau-apercu").isVisible(), "ouvert seul : le bandeau dit que c'est un aperçu");
    verifie((await autre.evaluate(() => document.documentElement.dataset.mode)) === "sombre", "et la vitrine montre le brouillon (sombre)");
    await capture(autre, "apparence-lien-apercu");
    await clic(autre, autre.getByRole("link", { name: "Quitter l'aperçu" }));
    await autre.waitForLoadState("networkidle");
    verifie((await autre.evaluate(() => document.documentElement.dataset.mode)) === "clair" && !(await autre.locator(".bandeau-apercu").count()),
      "« Quitter l'aperçu » : la version publiée, claire");
    await autre.close();
  });

  await etape("publier", async () => {
    await clic(page, page.getByRole("button", { name: "Publier" }));
    verifie(await attend(async () => (await page.locator(".ap-retour").first().innerText().catch(() => "")).includes("publiée"), 10000), "« Apparence publiée » : la page le dit");
    verifie((await statut()).includes("version publiée") && (await page.getByRole("button", { name: "Publier" }).isDisabled()), "plus rien à publier");
    // Ce que la base sert désormais à la vitrine (l'accueil, lui, reste cinq minutes en cache).
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/boutique_publique`, {
      method: "POST",
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", "content-type": "application/json" },
      body: JSON.stringify({ p_slug: "dar-alia" }),
    });
    const style = (await r.json())?.theme?.style ?? {};
    verifie(style.mode === "sombre" && style.boutons === "pilule" && style.coins === "arrondis", `publiée : la vitrine reçoit sombre, pilules, coins arrondis (${JSON.stringify(style)})`);
    // Une page jamais gardée en cache (la recherche) la montre aussitôt.
    const vitrine = await ctx.newPage();
    await vitrine.goto(`${V}/recherche?q=lin`, { waitUntil: "networkidle" });
    const a = await vitrine.evaluate(() => ({ ...document.documentElement.dataset }));
    verifie(a.mode === "sombre" && a.boutons === "pilule" && a.coins === "arrondis", `la recherche de la vitrine, aussitôt : sombre, pilules, coins arrondis (${a.mode}, ${a.boutons}, ${a.coins})`);
    await vitrine.close();
  });

  await etape("l'en-tête et le pied de page : l'annonce tapée, un compte refusé puis corrigé, publiés", async () => {
    const entete = async () => (await cadre()?.evaluate(() => [...document.querySelectorAll("[data-zone='entete']")].map((e) => e.textContent).join(" ")).catch(() => "")) ?? "";
    await clic(page, page.getByRole("tab", { name: "En-tête et pied" }));
    // Dar Alia a déjà son annonce et son compte (seed-maison.sql) : tout sélectionner, puis taper.
    await clic(page, page.getByLabel("Annonce en tête du site"));
    await page.keyboard.press("Control+a");
    await tape(page, "Les soldes d'hiver commencent");
    verifie((await page.locator(".pc-compte").innerText()).startsWith("29/"), "le compteur suit la frappe (29/140)");
    verifie(await attend(async () => (await entete()).includes("Les soldes d'hiver commencent"), 12000), "l'annonce paraît en tête de la vitrine du cadre, une seconde plus tard");
    await capture(page, "editeur-annonce");
    await clic(page, page.getByLabel("Instagram"));
    await page.keyboard.press("Control+a");
    await tape(page, "pas un compte");
    verifie((await page.locator("#pc-contact-instagram-aide").innerText()).startsWith("Le compte"), "un compte illisible : dit sous le champ");
    verifie(await attend(async () => (await statut()).includes("à revoir"), 4000), "et il ne part pas (l'état le dit)");
    await page.keyboard.press("Control+a");
    await tape(page, "@atelier.alia");
    verifie(await attend(async () => (await statut()).includes("Brouillon enregistré"), 10000), "corrigé : le brouillon s'enregistre");
    // Le pied de page de l'aperçu, cliqué depuis l'accueil : son panneau s'ouvre.
    await clic(page, page.getByRole("tab", { name: "Accueil" }));
    const pied = cadre().locator("[data-zone='pied']").first();
    await pied.scrollIntoViewIfNeeded();
    await pied.click({ position: { x: 40, y: 40 } });
    verifie(await attend(async () => (await page.getByRole("tab", { name: "En-tête et pied" }).getAttribute("aria-selected")) === "true", 4000),
      "un clic sur le pied de page de l'aperçu : le panneau de l'en-tête et du pied s'ouvre");
    verifie(await attend(async () => (await cadre().locator("footer a[href*='instagram.com/atelier.alia']").count()) === 1, 12000), "le nouveau compte Instagram est au pied de la vitrine du cadre");
    // Le nom en grand au bas de la page : éteint par défaut, il se coche et l'aperçu le montre.
    const geant = () => cadre().locator(".ed-pied-marque").count();
    verifie((await geant()) === 0, "le pied de page finit sans le nom en grand (éteint par défaut)");
    await clic(page, page.getByLabel("Nom en grand au bas de la page"));
    verifie(await attend(async () => (await geant()) === 1, 12000), "coché : le nom en grand paraît au bas de la vitrine du cadre");
    await capture(page, "editeur-nom-en-grand");
    await clic(page, page.getByLabel("Nom en grand au bas de la page"));
    verifie(await attend(async () => (await geant()) === 0, 12000), "décoché : il disparaît");
    await clic(page, page.getByRole("button", { name: "Publier" }));
    verifie(await attend(async () => (await page.locator(".ap-retour").first().innerText().catch(() => "")).includes("publiée"), 10000), "publiés avec le reste de la vitrine");
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/boutique_publique`, {
      method: "POST",
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "", "content-type": "application/json" },
      body: JSON.stringify({ p_slug: "dar-alia" }),
    });
    const reglages = (await r.json())?.configuration?.reglages ?? {};
    verifie(reglages["vitrine.annonce"] === "Les soldes d'hiver commencent" && reglages["contact.instagram"] === "@atelier.alia",
      `la vitrine reçoit l'annonce et Instagram (${reglages["vitrine.annonce"]}, ${reglages["contact.instagram"]})`);
    const vitrine = await ctx.newPage();
    await vitrine.goto(`${V}/recherche?q=lin`, { waitUntil: "networkidle" });
    verifie((await vitrine.locator(".ed-annonce").innerText()).includes("Les soldes d'hiver commencent"), "la recherche de la vitrine, aussitôt : l'annonce en tête");
    await vitrine.close();
  });

  await etape("écrire sur place, dans l'aperçu : le titre, puis un bouton annulé", async () => {
    await clic(page, page.getByRole("tab", { name: "Accueil" }));
    const titreCadre = cadre().locator("[data-section] h1[data-texte='titre']").first();
    await titreCadre.scrollIntoViewIfNeeded();
    const avant = (await titreCadre.innerText()).replace(/\s+/g, " ").trim();
    await titreCadre.click();
    verifie(await attend(async () => (await page.locator(".champ[data-lie] textarea, .champ[data-lie] input").count()) === 1, 4000),
      "un clic sur le titre de l'aperçu : sa section s'ouvre, son champ marqué « dans l'aperçu »");
    verifie(await cadre().evaluate(() => document.activeElement?.getAttribute("data-texte")) === "titre", "et l'on écrit dans l'aperçu (le focus y reste)");
    await page.keyboard.press("Control+End");
    await tape(page, " ici");
    const champTitre = page.locator(".champ[data-lie] textarea");
    verifie(await attend(async () => (await champTitre.inputValue()).endsWith(" ici"), 4000), "chaque frappe dans l'aperçu remplit le champ du panneau");
    verifie(await attend(async () => (await statut()).includes("Brouillon enregistré"), 10000), "et le brouillon s'enregistre, la page du cadre pas rendue sous les doigts");
    verifie((await titreCadre.innerText()).toLowerCase().replace(/\s+/g, " ").includes("ici"), "le texte tapé est toujours là, dans le titre");
    await capture(page, "editeur-ecrire-sur-place");
    await page.keyboard.press("Enter");
    verifie(await attend(async () => (await page.locator(".champ[data-lie]").count()) === 0, 4000), "Entrée : c'est écrit (le champ n'est plus marqué)");
    verifie(await attend(async () => {
      const h = cadre().locator("[data-section] h1[data-texte='titre']").first();
      return (await h.getAttribute("contenteditable").catch(() => "x")) === null && (await h.innerText().catch(() => "")).toLowerCase().includes("ici");
    }, 12000), `le cadre se rend de nouveau : le titre est celui du brouillon (« ${avant} » → « … ici »)`);

    // Cliqué là où on le voit : le centre du bouton affiché, rapporté à l'écran
    // (le cadre est réduit, et le texte de l'ouverture glisse au défilement).
    await cadre().evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    await pause(500);
    // Le cadre vient de se rendre de nouveau : on attend que le bouton y soit
    // (sous la charge de la CI, il arrive après la pause).
    const bouton = cadre().locator("[data-section] [data-texte='cta']").first();
    await bouton.waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
    const libelle = (await bouton.innerText({ timeout: 10_000 })).trim();
    // Le centre du bouton une fois posé : deux relevés égaux à 150 ms d'écart
    // (sous la charge, le texte de l'ouverture glisse encore après la pause).
    const centre = () => bouton.evaluate((el) => { const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, l: innerWidth }; });
    // Cliquer là où on le voit ; si le cadre a bougé entre le relevé et le clic
    // (le champ du panneau ne se marque pas), on relève et on reclique — comme
    // quelqu'un qui a cliqué à côté.
    for (let essai = 0; essai < 3; essai++) {
      let ici = await centre();
      for (let i = 0; i < 20; i++) {
        await pause(150);
        const encore = await centre();
        const pose = Math.abs(encore.x - ici.x) < 0.5 && Math.abs(encore.y - ici.y) < 0.5;
        ici = encore;
        if (pose) break;
      }
      const boite = await page.locator(".ap-scene iframe").boundingBox();
      const echelle = boite.width / ici.l;
      await page.mouse.click(boite.x + ici.x * echelle, boite.y + ici.y * echelle);
      if (await attend(async () => (await page.locator(".champ[data-lie] input").count()) > 0, 2500)) break;
      note("INFO  ", `clic à côté du bouton (essai ${essai + 1}) : on relève sa place et on reclique`);
    }
    await page.keyboard.press("Control+End");
    await tape(page, " vite");
    const champBouton = page.locator(".champ[data-lie] input");
    verifie(await attend(async () => (await champBouton.inputValue().catch(() => "")).endsWith(" vite"), 4000), "le bouton aussi s'écrit sur place");
    await page.keyboard.press("Escape");
    verifie(await attend(async () => (await bouton.innerText()).trim() === libelle, 4000), `Échap : le bouton redit « ${libelle} »`);
    verifie(await attend(async () => !(await page.locator(`.pa-liste input[id$='-cta']`).first().inputValue().catch(() => "")).includes("vite"), 4000), "et le champ du panneau revient à l'avant");
  });

  await etape("au téléphone : les réglages, puis l'aperçu", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "networkidle" });
    verifie(await page.locator(".ap-onglets").isVisible() && !(await page.locator(".ap-apercu").isVisible()), "au téléphone : deux onglets, les réglages d'abord");
    await clic(page, page.locator(".ap-pli > summary", { hasText: "Formes" }));
    await clic(page, page.locator(".ap-option:has(input[name='style.coins'][value='ronds'])"));
    await capture(page, "apparence-tel-reglages");
    await clic(page, page.locator(".ap-onglets button", { hasText: "Aperçu" }));
    verifie(await attend(async () => (await html("data-coins")) === "ronds", 8000), "l'onglet Aperçu : la vitrine, en téléphone, coins ronds");
    verifie((await page.locator(".ap-appareils button[aria-pressed='true']").innerText()).includes("Téléphone"), "l'aperçu se met d'office en téléphone");
    await pause(1200);
    await capture(page, "apparence-tel-apercu");
    const scene = await page.locator(".ap-scene").boundingBox();
    verifie(scene && scene.y < 80 && scene.height > 740, `l'aperçu prend tout l'écran (il commence à ${Math.round(scene?.y ?? 0)} px, haut de ${Math.round(scene?.height ?? 0)})`);
    await clic(page, page.locator(".ap-revenir"));
    verifie(await page.locator(".ap-reglages").isVisible(), "« Réglages » en revient d'un geste");
    const abandon = page.getByRole("button", { name: "Revenir à la version publiée" });
    verifie((await abandon.innerText()).trim() === "Tout annuler", "au téléphone, il se lit « Tout annuler » (une flèche seule s'y prenait pour « retour »)");
    await clic(page, abandon);
    verifie(await attend(async () => (await html("data-coins")) === "arrondis", 8000), "« Revenir à la version publiée » : l'essai abandonné");
    // Au doigt, ⌘Z n'existe pas : le message propose de reprendre l'essai.
    const reprendre = page.locator(".ap-retour").getByRole("button", { name: "Reprendre l'essai" });
    verifie(await reprendre.isVisible(), "le message propose « Reprendre l'essai »");
    await clic(page, reprendre);
    verifie(await attend(async () => (await html("data-coins")) === "ronds", 8000), "repris : l'essai revient (coins ronds)");
    await clic(page, page.getByRole("button", { name: "Revenir à la version publiée" }));
    verifie(await attend(async () => (await html("data-coins")) === "arrondis", 8000), "puis abandonné pour de bon");
  });

  await etape("le site vitrine : réglé au backoffice, la fiche propose d'écrire ou d'appeler, puis retour à la boutique", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${C}/gestion/dar-alia/reglages/commandes`, { waitUntil: "networkidle" });
    const commandes = page.locator("section:has(#t-commandes)");
    const statut = () => page.getByRole("status").filter({ hasText: /\S/ }).first().innerText().catch(() => "");
    verifie(await commandes.getByLabel("Une boutique en ligne").isChecked(), "au départ : une boutique en ligne");
    // Un réglage rare : sous « Le site et l'achat », qui dit déjà où il en est.
    await clic(page, commandes.locator(".rg-rare > summary", { hasText: "Le site et l'achat" }));
    await clic(page, commandes.getByText("Un site vitrine", { exact: true }));
    await t.envoie(page, commandes.getByRole("button", { name: "Enregistrer" }));
    verifie((await statut()).includes("Réglages enregistrés"), `« ${await statut()} »`);
    const v = await ctx.newPage();
    t.espion(v, "site-vitrine");
    await v.goto(V + "/produit/mug-gres-emaille", { waitUntil: "networkidle" });
    verifie((await v.locator(".btn-ajout").count()) === 0 && (await v.locator("header .bouton-panier-compte").count()) === 0,
      "aussitôt sur la vitrine : ni « Ajouter au panier » ni panier dans l'en-tête");
    const contact = (await v.locator(".fiche-contact").innerText()).replace(/\s+/g, " ");
    verifie(contact.includes("Cette pièce vous intéresse") && contact.includes("Écrire sur WhatsApp") && contact.includes("+216 70 000 005"),
      "« Cette pièce vous intéresse ? » : WhatsApp, l'appel, l'e-mail");
    const lien = decodeURIComponent((await v.locator(".fiche-contact-whatsapp").getAttribute("href")) ?? "");
    verifie(lien.includes("Mug en grès émaillé (réf. DAR-MUG-GR)"), "le message WhatsApp nomme la pièce et sa référence");
    await capture(v, "site-vitrine-fiche");
    await v.goto(V + "/commande", { waitUntil: "networkidle" });
    verifie((await v.locator("main h1").innerText()).includes("ne prend pas de commande en ligne"), "/commande : la boutique dit comment la joindre");
    await v.close();
    await clic(page, commandes.getByText("Une boutique en ligne"));
    await t.envoie(page, commandes.getByRole("button", { name: "Enregistrer" }));
    verifie((await statut()).includes("Réglages enregistrés"), "retour à la boutique, enregistré");
    const w = await ctx.newPage();
    await w.goto(V + "/produit/mug-gres-emaille", { waitUntil: "networkidle" });
    verifie((await w.locator(".btn-ajout").count()) === 1 && (await w.locator(".fiche-contact").count()) === 0, "« Ajouter au panier » revient aussitôt");
    await w.close();
  });

  await etape("le « + » des cartes : coupé puis rallumé au backoffice, la vitrine suit aussitôt", async () => {
    await page.goto(`${C}/gestion/dar-alia/reglages/vitrine`, { waitUntil: "networkidle" });
    const vitrine = page.locator("section:has(#t-vitrine)");
    const statut = () => page.getByRole("status").filter({ hasText: /\S/ }).first().innerText().catch(() => "");
    const caseAjout = vitrine.getByRole("checkbox", { name: /Ajouter au panier depuis la carte/ });
    verifie(await caseAjout.isChecked(), "« Ajouter au panier depuis la carte » : allumé chez Dar Alia");
    const plusDeLaVitrine = async () => {
      const v = await ctx.newPage();
      await v.goto(V + "/catalogue", { waitUntil: "networkidle" });
      const n = await v.locator(".ajc-plus").count();
      await v.close();
      return n;
    };
    verifie((await plusDeLaVitrine()) === 18, "sur la vitrine, un « + » sur chacune des 18 cartes");
    await clic(page, vitrine.getByText("Ajouter au panier depuis la carte"));
    await t.envoie(page, vitrine.getByRole("button", { name: "Enregistrer" }));
    verifie((await statut()).includes("Réglages enregistrés"), `coupé : « ${await statut()} »`);
    verifie((await plusDeLaVitrine()) === 0, "aussitôt, plus aucun « + » : les cartes mènent à leur fiche");
    await clic(page, page.locator("section:has(#t-vitrine)").getByText("Ajouter au panier depuis la carte"));
    await t.envoie(page, page.locator("section:has(#t-vitrine)").getByRole("button", { name: "Enregistrer" }));
    verifie((await plusDeLaVitrine()) === 18, "rallumé : les « + » reviennent");
  });

  await etape("la recherche en phrase : allumée puis coupée au backoffice, la vitrine suit aussitôt", async () => {
    await page.goto(`${C}/gestion/dar-alia/reglages/vitrine`, { waitUntil: "networkidle" });
    const vitrine = page.locator("section:has(#t-vitrine)");
    const statut = () => page.getByRole("status").filter({ hasText: /\S/ }).first().innerText().catch(() => "");
    const casePhrase = vitrine.getByRole("checkbox", { name: /Recherche en phrase/ });
    verifie(!(await casePhrase.isChecked()), "« Recherche en phrase » : coupée par défaut chez Dar Alia");
    const compris = async () => {
      const v = await ctx.newPage();
      await v.goto(V + "/recherche?q=" + encodeURIComponent("luminaires en stock"), { waitUntil: "networkidle" });
      const morceaux = await v.locator(".recherche-comprise li").allInnerTexts();
      await v.close();
      return morceaux.join(" · ");
    };
    verifie((await compris()) === "", "coupée : « luminaires en stock » est cherché mot pour mot");
    await clic(page, vitrine.getByText("Recherche en phrase"));
    await t.envoie(page, vitrine.getByRole("button", { name: "Enregistrer" }));
    verifie((await statut()).includes("Réglages enregistrés"), `allumée : « ${await statut()} »`);
    const allumee = await compris();
    verifie(allumee === "Luminaires · En stock", `aussitôt, la vitrine comprend : ${allumee}`);
    await clic(page, page.locator("section:has(#t-vitrine)").getByText("Recherche en phrase"));
    await t.envoie(page, page.locator("section:has(#t-vitrine)").getByRole("button", { name: "Enregistrer" }));
    verifie((await compris()) === "", "recoupée : mot pour mot, comme avant");
  });
  await ctx.close();
}

console.log("\n== 7. La facturation SkanFact du gérant de Maymar (module skanfact) ==");
if (section("7")) {
  // SkanFact simulé par le relais (outils/skanfact-dev.mjs) : la page « Relier SkanEcom à SkanFact », l'entreprise du commerçant.
  const SF = `${process.env.RELAIS ?? "http://127.0.0.1:54321"}/skanfact-dev`;
  const E = "00000000-0000-4000-8888-00000000e001";
  const facturesSF = async () => (await (await fetch(`${SF}/commercant/factures?entreprise=${E}`)).json()).factures;
  const clesSF = async () => (await (await fetch(`${SF}/commercant/cles?entreprise=${E}`)).json()).cles;
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const rpc = async (nom, corps) => {
    const texte = await (await fetch(`${SUPA}/rest/v1/rpc/${nom}`, {
      method: "POST", headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" }, body: JSON.stringify(corps) })).text();
    return texte ? JSON.parse(texte) : null;
  };
  const aLivrer = async (id) => (await fetch(`${SUPA}/rest/v1/commandes?select=numero,statut&boutique_id=eq.${id}&statut=in.(confirmee,expediee)&mode_livraison=eq.domicile&order=numero`, {
    headers: { apikey: cle, authorization: `Bearer ${cle}` } })).json();
  await fetch(`${SF}/reinitialiser`, { method: "POST", body: "{}" });
  // La console allume le module pour Maymar (le geste de son administrateur).
  const { users } = await (await fetch(`${SUPA}/auth/v1/admin/users?per_page=1000`, { headers: { apikey: cle, authorization: `Bearer ${cle}` } })).json();
  const admin = users.find((u) => u.email === "admin@skanecom.test");
  const maymar = (await rpc("console_boutique", { p_slug: "maymar" })).boutique;
  await rpc("console_changer_module", { p_acteur: admin.id, p_boutique_id: maymar.id, p_module: "skanfact", p_actif: true });
  await sansDoubleAuthentification("gerant@maymar.test");
  const ctx = await navigateur.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "skanfact");
  // Expédier (si besoin) puis livrer une commande, depuis sa fiche.
  const livrer = async (k) => {
    await page.goto(`${C}/gestion/maymar/commandes/${k.numero}`, { waitUntil: "networkidle" });
    if (k.statut === "confirmee") {
      await clic(page, page.getByRole("button", { name: /Marquer expédiée/ }));
      await page.getByRole("button", { name: /Livrée, le livreur a encaissé/ }).waitFor();
    }
    await clic(page, page.getByRole("button", { name: /Livrée, le livreur a encaissé/ }));
    await page.getByText("Livraison enregistrée", { exact: false }).first().waitFor();
    await page.locator("#t-skanfact").waitFor();
  };
  // Une commande livrée sans facture SkanFact (livrée avant la connexion).
  const livreeSansFacture = async (id) => {
    const lire = async (chemin) => (await fetch(`${SUPA}/rest/v1/${chemin}`, { headers: { apikey: cle, authorization: `Bearer ${cle}` } })).json();
    const faites = new Set((await lire(`skanfact_envois?select=commande_id&boutique_id=eq.${id}&genre=eq.facture`)).map((x) => x.commande_id));
    return (await lire(`commandes?select=id,numero&boutique_id=eq.${id}&statut=eq.livree&order=numero`)).find((k) => !faites.has(k.id));
  };

  await etape("connexion du gérant de Maymar", async () => {
    await connexion(page, "gerant@maymar.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    await entre(page, "maymar");
    verifie(true, "le gérant entre dans son backoffice");
  });

  await etape("« Connecter SkanFact » : refusé, puis autorisé chez SkanFact", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "SkanFact" }));
    await page.waitForURL(/\/gestion\/maymar\/skanfact$/);
    // La page entière part chez SkanFact (l'envoi ordinaire) : SkanFact simulé,
    // comme le vrai, ne répond pas aux fetch d'un autre site (pas de CORS).
    verifie(await page.getByRole("button", { name: "Connecter SkanFact" }).evaluate((b) => b.form?.dataset.rechargement !== undefined),
      "« Connecter SkanFact » n'est pas envoyé en place : la page entière part chez SkanFact");
    await clic(page, page.getByRole("button", { name: "Connecter SkanFact" }));
    await page.waitForURL(/skanfact-dev\/connecter\?partenaire=skanecom/);
    verifie(new URL(page.url()).searchParams.get("retour") === `${C}/skanfact/retour`, "SkanFact reçoit l'adresse de retour exacte, sans paramètres");
    await clic(page, page.getByRole("button", { name: "Refuser" }));
    await page.getByText("Vous avez refusé la connexion", { exact: false }).first().waitFor();
    verifie(true, "refusé chez SkanFact : la page le dit, rien n'a changé");
    await clic(page, page.getByRole("button", { name: "Connecter SkanFact" }));
    await page.waitForURL(/skanfact-dev\/connecter/);
    await clic(page, page.getByRole("button", { name: "Autoriser" }));
    await page.getByText("Connecté à Comptoir du Lac SARL.", { exact: false }).first().waitFor();
    verifie(true, "autorisé : « Connecté à Comptoir du Lac SARL. »");
    await page.locator("#sf-tva-produits").selectOption("19");
    await page.locator("#sf-tva-livraison").selectOption("7");
    await clic(page, page.getByRole("button", { name: "Enregistrer les réglages" }));
    await page.getByText("Réglages enregistrés", { exact: false }).first().waitFor();
    verifie(true, "les taux de TVA choisis : 19 % et 7 %");
    await capture(page, "gestion-skanfact-connectee");
  });

  let livreeFacturee = null;
  await etape("une commande livrée : sa facture naît dans le SkanFact du gérant", async () => {
    const [k] = await aLivrer(maymar.id);
    livreeFacturee = k;
    verifie(!!k, `une commande à livrer : ${k?.numero} (${k?.statut})`);
    await livrer(k);
    const f = (await facturesSF()).find((x) => x.reference === k.numero);
    verifie(!!f && f.paiements[0]?.mode === "especes" && f.lignes.some((l) => l.designation === "Livraison" && l.tauxTva === "7"),
      `SkanFact a reçu ${f?.numero} (${f?.net} DT) : la livraison à 7 %, encaissée en espèces`);
    verifie((await page.locator("#t-skanfact").innerText()).includes(f?.numero ?? "?"), "la fiche de la commande dit sa facture, « Voir la facture dans SkanFact »");
    await capture(page, "gestion-skanfact-commande");
  });

  // Revue de Luna, doc. 6, S2 : une pièce rapportée et remboursée part en avoir chez SkanFact.
  await etape("le client rapporte une pièce, remboursée en espèces : l'avoir part chez SkanFact", async () => {
    const k = livreeFacturee;
    if (!k) { verifie(false, "pas de commande livrée et facturée pour le retour"); return; }
    await page.goto(`${C}/gestion/maymar/commandes/${k.numero}`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#retour summary"));
    const qtes = page.locator("#retour .bo-retour-lignes input[type=number]");
    for (let i = 0; i < await qtes.count(); i++) await qtes.nth(i).fill(i === 0 ? "1" : "0");
    const nom = (await qtes.first().getAttribute("aria-label")).replace("Pièces qui reviennent : ", "");
    const avant = (await facturesSF()).find((x) => x.reference === k.numero);
    const ligne = avant?.lignes.find((l) => l.designation.startsWith(nom));
    verifie(!!ligne, `la pièce rapportée est sur la facture ${avant?.numero} : ${ligne?.designation} à ${ligne?.prixUnitaireTTC}`);
    await page.locator("#retour .bo-retour-form select[name=raison]").selectOption("taille");
    await page.locator("#retour .bo-retour-form select[name=mode_remboursement]").selectOption("especes");
    await page.locator("#retour .bo-retour-form input[name=montant_rendu]").fill(String(ligne?.prixUnitaireTTC ?? "").replace(".", ","));
    await clic(page, page.getByRole("button", { name: "Enregistrer le retour" }));
    await page.waitForURL(/fait=/);
    let f = null;
    for (let i = 0; i < 20 && !f?.retours?.length; i++) {
      f = (await facturesSF()).find((x) => x.reference === k.numero);
      if (!f?.retours?.length) await pause(250);
    }
    const r = f?.retours?.[0];
    verifie(!!r && /^AVO/.test(r.numero) && r.net === ligne?.prixUnitaireTTC && r.lignes?.[0]?.quantite === "1",
      `SkanFact a reçu l'avoir ${r?.numero} de ${r?.net} DT (la pièce rapportée, à son prix facturé)`);
    verifie(f?.paiements?.some((p) => p.id === `remb-${r?.id}` && p.montant === `-${ligne?.prixUnitaireTTC}` && p.mode === "especes") && f?.reste === "0.000",
      `l'argent rendu en espèces y est noté ; la facture reste soldée (reste ${f?.reste})`);
    await capture(page, "gestion-skanfact-avoir-retour");
    verifie((await page.locator(".bo-retour-annuler").innerText()).includes("ne s'annule plus : son avoir est déjà parti chez SkanFact"),
      "l'avoir parti : le retour ne s'annule plus, la fiche dit pourquoi");
  });

  // Payer avec un avoir, c'est payer (…_skanfact_avoir_paiement) : la facture est entière, l'avoir du retour la règle.
  await etape("un avoir dépensé sur une autre commande : la facture est entière, l'argent vient du retour", async () => {
    const lire = async (chemin, options = {}) => {
      const r = await (await fetch(`${SUPA}/rest/v1/${chemin}`, { ...options, headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "resolution=merge-duplicates", ...options.headers } })).text();
      return r ? JSON.parse(r) : null;
    };
    const [v] = await lire(`variantes?select=id,prix_millimes&boutique_id=eq.${maymar.id}&stock=gte.4&order=prix_millimes&limit=1`);
    // Une cliente qui commande sans compte (Maymar le demande d'habitude), le temps de cet essai.
    await lire("reglages?on_conflict=boutique_id,cle", { method: "POST", body: JSON.stringify({ boutique_id: maymar.id, cle: "compte.obligatoire", valeur: false }) });
    const commande = async (quantite, code) => {
      const passage = await rpc("commande_passage", { p_boutique_id: maymar.id, p_empreinte: "a".repeat(64) });
      const demande = (total) => rpc("passer_commande", {
        p_boutique_id: maymar.id, p_cle_idempotence: `essai-avoir-${quantite}-${Date.now()}-000000`, p_lignes: [{ variante_id: v.id, quantite }],
        p_contact: { nom: "Sonia Trabelsi", telephone: "+21622340118", accepte_conditions: true },
        p_livraison: { ligne1: "3 rue du Lac", ville: "Tunis", gouvernorat: "tunis" }, p_total_attendu_millimes: total, ...(code ? { p_code: code } : {}),
        p_passage: passage,
      });
      const r = await demande(0);
      const total = Number(/(\d+) millimes/.exec(r?.message ?? "")?.[1]);
      return r?.numero ?? (await demande(total))?.numero;
    };
    const confirmer = async (numero) => {
      await page.goto(`${C}/gestion/maymar/commandes/${numero}`, { waitUntil: "networkidle" });
      await t.envoie(page, page.getByRole("button", { name: /Confirmée/ }));
      await page.getByRole("button", { name: /Marquer expédiée/ }).waitFor();
    };
    const a = await commande(1);
    verifie(!!a, `la première commande : ${a}`);
    await confirmer(a);
    await livrer({ numero: a, statut: "confirmee" });
    await page.goto(`${C}/gestion/maymar/commandes/${a}`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#retour summary"));
    await page.locator("#retour .bo-retour-form select[name=raison]").selectOption("taille");
    await page.locator("#retour .bo-retour-form select[name=mode_remboursement]").selectOption("avoir");
    await page.locator("#retour .bo-retour-form input[name=montant_rendu]").fill(String(v.prix_millimes / 1000).replace(".", ","));
    await clic(page, page.getByRole("button", { name: "Enregistrer le retour" }));
    await page.waitForURL(/fait=/);
    const code = (await page.locator(".bo-avoir-code").first().innerText()).trim();
    const b = await commande(2, code);
    verifie(!!b, `la seconde, deux pièces, une payée avec ${code} : ${b}`);
    await confirmer(b);
    await livrer({ numero: b, statut: "confirmee" });
    let fa = null, fb = null;
    for (let i = 0; i < 40 && !fb?.paiements.some((p) => p.id === "avoir"); i++) {
      const f = await facturesSF();
      fa = f.find((x) => x.reference === a);
      fb = f.find((x) => x.reference === b);
      await pause(250);
    }
    const prix = (v.prix_millimes / 1000).toFixed(3);
    verifie(Number(fb?.net) > 2 * Number(prix) && fb?.reste === "0.000", `la facture porte les deux pièces à leur prix (${fb?.net} DT) et elle est soldée (reste ${fb?.reste})`);
    verifie(fb?.paiements.some((p) => p.id === "avoir" && p.montant === prix && p.mode === "autre"), `dont ${prix} DT avec l'avoir`);
    verifie(fa?.paiements.some((p) => p.montant === `-${prix}` && p.mode === "autre") && fa?.reste === "0.000", `sortis du retour de ${a}, dont la facture reste soldée (reste ${fa?.reste})`);
    await page.goto(`${C}/gestion/maymar/commandes/${b}`, { waitUntil: "networkidle" });
    verifie((await page.locator("#t-skanfact").innerText()).includes(`avec ${code}, repris du retour dont il vient`), "la fiche de la commande le dit");
    await capture(page, "gestion-skanfact-avoir-depense");
    await clic(page, page.locator("#retour summary"));
    verifie((await page.locator("#bo-retour-montant-aide").innerText()).includes("avec un avoir : rendez plutôt cette part en avoir"), "rapportée à son tour, on propose de rendre cette part en avoir");
    await lire(`reglages?boutique_id=eq.${maymar.id}&cle=eq.compte.obligatoire`, { method: "DELETE" });
  });

  await etape("un retour enregistré par erreur : l'annuler", async () => {
    const k = await livreeSansFacture(maymar.id);
    if (!k) { verifie(false, "pas de commande livrée sans facture pour le retour"); return; }
    await page.goto(`${C}/gestion/maymar/commandes/${k.numero}`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#retour summary"));
    const qtes = page.locator("#retour .bo-retour-lignes input[type=number]");
    for (let i = 0; i < await qtes.count(); i++) await qtes.nth(i).fill(i === 0 ? "1" : "0");
    await page.locator("#retour .bo-retour-form select[name=raison]").selectOption("avis");
    await page.locator("#retour .bo-retour-form select[name=mode_remboursement]").selectOption("especes");
    await page.locator("#retour .bo-retour-form input[name=montant_rendu]").fill("10");
    await clic(page, page.getByRole("button", { name: "Enregistrer le retour" }));
    await page.waitForURL(/fait=/);
    const ligne = page.locator(".bo-retour-annuler");
    verifie((await ligne.innerText()).includes("Enregistré par erreur ? Le dernier retour s'annule jusqu'à"), "le retour s'annule encore, jusqu'à une heure dite");
    await clic(page, ligne.getByRole("button", { name: "Annuler ce retour" }));
    const demande = page.locator("#annuler-retour");
    verifie((await demande.innerText()).includes("les 10,000 TND rendus reviennent dans le livré"), "la demande dit ce qui revient comme avant");
    await capture(page, "gestion-annuler-retour");
    await t.envoie(page, demande.getByRole("button", { name: "Oui, annuler le retour" }));
    await page.waitForURL(/fait=annuler-retour/);
    verifie((await page.locator(".bo-message").innerText()).includes("Retour annulé"), "le retour est annulé");
    verifie(await page.locator(".bo-retours").count() === 0 && await page.locator(".bo-rendu-total").count() === 0, "plus de pièce revenue ni d'argent rendu sur la fiche");
    verifie((await page.locator("body").innerText()).includes("Retour annulé (enregistré par erreur) : 1 ×"), "l'historique de la commande le garde");
  });

  await etape("SkanFact en panne : la livraison se fait, la facture repart à l'identique", async () => {
    const [k] = await aLivrer(maymar.id);
    if (!k) { verifie(true, "plus de commande à livrer : l'essai de panne est sauté"); return; }
    await fetch(`${SF}/panne`, { method: "POST", body: JSON.stringify({ active: true }) });
    await livrer(k);
    verifie(/En attente : SkanFact ne répond pas/.test(await page.locator("#t-skanfact").innerText()), "en panne : livrée quand même, la facture « En attente »");
    await fetch(`${SF}/panne`, { method: "POST", body: JSON.stringify({ active: false }) });
    await page.goto(`${C}/gestion/maymar/skanfact`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("button", { name: "Renvoyer maintenant" }));
    await page.waitForURL(/\/skanfact\?/);
    await page.waitForLoadState("networkidle");
    const f = (await facturesSF()).filter((x) => x.reference === k.numero);
    verifie(f.length === 1, `revenu : la facture ${f[0]?.numero} est faite, une seule fois`);
  });

  await etape("l'accès retiré dans SkanFact (401) : coupée, puis reconnectée", async () => {
    await fetch(`${SF}/commercant/revoquer`, { method: "POST", body: JSON.stringify({ entreprise: E }) });
    const k = await livreeSansFacture(maymar.id);
    verifie(!!k, `une commande livrée avant la connexion : ${k?.numero}`);
    await page.goto(`${C}/gestion/maymar/commandes/${k.numero}`, { waitUntil: "networkidle" });
    await clic(page, page.getByRole("button", { name: "Facturer dans SkanFact" }));
    await page.waitForURL(/erreur=/);
    await page.goto(`${C}/gestion/maymar/skanfact`, { waitUntil: "networkidle" });
    verifie(/La connexion à SkanFact est coupée/.test(await page.locator("body").innerText()), "401 : « La connexion à SkanFact est coupée »");
    await clic(page, page.getByRole("button", { name: "Reconnecter SkanFact" }));
    await page.waitForURL(/skanfact-dev\/connecter/);
    await clic(page, page.getByRole("button", { name: "Autoriser" }));
    await page.getByText("Connecté à Comptoir du Lac SARL.", { exact: false }).first().waitFor();
    let faite = false;
    for (let i = 0; i < 20 && !faite; i++) {
      faite = (await facturesSF()).some((x) => x.reference === k.numero);
      if (!faite) await pause(250);
    }
    verifie(faite, "reconnectée : la facture qui attendait est partie");
    verifie((await clesSF()).length === 1, "une seule clé valable chez SkanFact (un seul « SkanEcom (connexion) »)");
  });

  await etape("Déconnecter : la clé oubliée ici, et coupée dans SkanFact", async () => {
    const [ancienne] = await clesSF();
    verifie(!!ancienne, "la boutique a sa clé chez SkanFact");
    await page.goto(`${C}/gestion/maymar/skanfact`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".fa-delier summary"));
    await clic(page, page.getByRole("button", { name: "Déconnecter la boutique" }));
    await page.getByText("coupée dans SkanFact", { exact: false }).first().waitFor();
    const r = await fetch(`${SF}/v1/entreprises/${E}/ventes?type=facture&limite=1`, { headers: { authorization: `Bearer ${ancienne}` } });
    verifie(r.status === 401, `l'ancienne clé reçoit ${r.status} de SkanFact (401 attendu) : l'accès est coupé des deux côtés`);
    verifie((await clesSF()).length === 0, "SkanFact ne garde aucune clé valable pour la boutique");
  });
  await ctx.close();
}

if (section("8")) {
  console.log("\n== 8. Une commande reçue hors de la vitrine, saisie par l'équipe ==");
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const lit = async (chemin) => (await fetch(`${SUPA}/rest/v1/${chemin}`, { headers: { apikey: cle, authorization: `Bearer ${cle}` } })).json();
  const MAYMAR = "00000000-0000-4000-8000-000000000001";
  const stockDe = async (sku) => (await lit(`variantes?select=stock&boutique_id=eq.${MAYMAR}&sku=eq.${sku}`))[0]?.stock;
  await sansDoubleAuthentification("gerant@maymar.test");
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "saisie");
  const recap = () => page.locator(".sc-recap").innerText();

  await etape("le gérant saisit une commande WhatsApp, à la souris et au clavier", async () => {
    await connexion(page, "gerant@maymar.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    await clic(page, page.locator("#code"));
    await tape(page, totp((await page.locator("[data-secret-totp]").textContent()).trim()));
    await page.keyboard.press("Enter");
    await entre(page, "maymar");
    await clic(page, page.getByRole("link", { name: "Saisir une commande" }));
    await page.getByRole("heading", { name: "Saisir une commande" }).waitFor();
    verifie(/Il manque d'où vient la commande/.test(await recap()) && await page.locator(".sc-recap .sc-envoyer").isDisabled(),
      "écran vide : le récapitulatif dit ce qui manque, le bouton attend");

    await clic(page, page.locator(".sc-canal", { hasText: "Téléphone" }));
    await page.keyboard.press("ArrowRight");
    verifie(await page.locator("input[name=canal][value=whatsapp]").isChecked(), "le canal : à la souris, puis aux flèches (WhatsApp)");
    await clic(page, page.getByLabel("Numéro du client"));
    await tape(page, "23 119 065");
    verifie(await attend(async () => (await page.getByLabel("Nom", { exact: true }).inputValue()) === "Nadia Belhaj"), "un numéro connu : le nom de la cliente s'écrit seul");
    await clic(page, page.getByRole("button", { name: /Livrer à sa dernière adresse/ }));
    verifie(await page.getByLabel("Gouvernorat").inputValue() === "ben-arous", "« Livrer à sa dernière adresse » reprend son adresse et son gouvernorat");

    const recherche = page.getByRole("combobox", { name: "Chercher un article" });
    await clic(page, recherche);
    await tape(page, "souple 55 noir");
    await page.locator(".sc-resultat").first().waitFor();
    await page.keyboard.press("Enter");
    verifie(await page.locator(".sc-ligne").count() === 1 && (await recherche.inputValue()) === "", "Entrée ajoute l'article ; la recherche se vide pour le suivant");
    await clic(page, page.getByRole("button", { name: /Une de plus : Valise souple extensible/ }));
    const chiffre = () => attend(async () => (await page.locator(".sc-montants").getAttribute("aria-busy")) === "false");
    verifie(await chiffre() && /Articles \(2\)/.test(await recap()) && /Livraison · Grand Tunis/.test(await recap()), "deux pièces, la livraison chiffrée par la base (Grand Tunis)");
    const avant = (await page.locator(".sc-total dd").innerText()).trim();
    await clic(page, page.getByLabel(/Remise accordée/));
    await tape(page, "10");
    await clic(page, page.getByLabel("Livraison offerte"));
    verifie(await attend(async () => /Remise\s*− 10,000/.test(await recap()) && /Offerte/.test(await recap())) && await chiffre(),
      `la direction : 10 TND de remise, la livraison offerte (${avant} → ${(await page.locator(".sc-total dd").innerText()).trim()})`);
    await capture(page, "gestion-saisie-prete", true);

    const stockAvant = await stockDe("VAL-SPL-55-NOI");
    await t.envoie(page, page.locator(".sc-recap .sc-envoyer"));
    await page.getByText("Commande enregistrée.").waitFor({ timeout: 15000 });
    const numero = new URL(page.url()).pathname.split("/").pop();
    verifie(/Reçue sur WhatsApp, saisie par gerant@maymar\.test/.test(await page.locator("main").innerText()), `la fiche ${numero} dit d'où elle vient et qui l'a saisie`);
    verifie(/Confirmée/.test(await statut(page)), "confirmée avec la cliente : elle est à préparer");
    const [c] = await lit(`commandes?select=origine,canal,remise_millimes,frais_livraison_millimes&boutique_id=eq.${MAYMAR}&numero=eq.${numero}`);
    verifie(c?.origine === "manuelle" && c?.canal === "whatsapp" && c?.remise_millimes === 10000 && c?.frais_livraison_millimes === 0,
      "en base : origine manuelle, WhatsApp, la remise et la livraison offerte");
    verifie(await stockDe("VAL-SPL-55-NOI") === stockAvant - 2, "le stock est réservé (2 pièces)");
    await capture(page, "gestion-saisie-fiche");
  });

  await etape("« E-mails au client » allumé : la commande saisie avec son adresse la lui envoie, aux couleurs de Maymar", async () => {
    await page.goto(`${C}/gestion/maymar/reglages/commandes`, { waitUntil: "networkidle" });
    const reglage = page.locator("section:has(#t-commandes)");
    verifie(await reglage.getByLabel(/Pas d'e-mail/).isChecked(), "par défaut : pas d'e-mail au client");
    await clic(page, reglage.getByText("Un e-mail à chaque étape"));
    await t.envoie(page, reglage.getByRole("button", { name: "Enregistrer" }));
    verifie(await reglage.getByLabel(/Un e-mail à chaque étape/).isChecked(), "enregistré : un e-mail à chaque étape");

    const adresse = `sami.${Date.now().toString(36)}@exemple.tn`;
    await page.goto(`${C}/gestion/maymar/commandes/nouvelle`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".sc-canal", { hasText: "Téléphone" }));
    await clic(page, page.getByLabel("Numéro du client"));
    await tape(page, "50 600 700");
    await page.locator(".sc-client", { hasText: "Nouveau client" }).waitFor();
    await clic(page, page.getByLabel("Nom", { exact: true })); await tape(page, "Sami Trabelsi");
    await clic(page, page.getByLabel(/^E-mail/)); await tape(page, adresse);
    await clic(page, page.getByRole("combobox", { name: "Chercher un article" }));
    await tape(page, "cabine business");
    await page.locator(".sc-resultat").first().waitFor();
    await page.keyboard.press("Enter");
    await clic(page, page.getByLabel("Adresse", { exact: true })); await tape(page, "8 rue d'Alger");
    await clic(page, page.getByLabel("Ville ou délégation")); await tape(page, "Tunis");
    await page.getByLabel("Gouvernorat").selectOption("tunis");
    const confirme = page.getByLabel(/Le client a confirmé sa commande/);
    if (!(await confirme.isChecked())) await clic(page, confirme);
    await t.envoie(page, page.locator(".sc-recap .sc-envoyer"));
    await page.getByText("Commande enregistrée.").waitFor({ timeout: 15000 });
    const numero = new URL(page.url()).pathname.split("/").pop();
    const lu = async () => (await fetch(`${process.env.RELAIS ?? "http://127.0.0.1:54321"}/email-dev/rendu/dernier?email=${encodeURIComponent(adresse)}`)).json().catch(() => null);
    let courriel = null;
    verifie(await attend(async () => { courriel = await lu(); return Boolean(courriel?.sujet?.includes(numero)); }, 15000),
      `l'e-mail part : « ${courriel?.sujet} »`);
    verifie(courriel?.nom === "Maymar" && /confirmée/.test(courriel?.sujet ?? ""), "au nom de Maymar : « confirmée »");
    verifie(/Business/i.test(courriel?.texte ?? "") && /Total : /.test(courriel?.texte ?? "") && /À la livraison, en espèces/.test(courriel?.texte ?? ""),
      "avec ses lignes, son total et le paiement à la livraison");
    verifie(/Pour la suivre, gardez son numéro/.test(courriel?.texte ?? ""), "saisie par l'équipe : le suivi par numéro (pas de compte)");
  });

  await etape("une vente au comptoir, remise et payée d'un geste ; d'où viennent les commandes", async () => {
    await page.goto(`${C}/gestion/maymar/commandes/nouvelle`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".sc-canal", { hasText: "Au magasin" }));
    verifie(await page.getByLabel("Remis sur place").isChecked() && await page.getByLabel("Adresse", { exact: true }).count() === 0,
      "« Au magasin » : remis sur place d'emblée, sans adresse");
    await clic(page, page.getByLabel("Numéro du client"));
    await tape(page, "97 111 222");
    await page.locator(".sc-client", { hasText: "Nouveau client" }).waitFor();
    await clic(page, page.getByLabel("Nom", { exact: true }));
    await tape(page, "Hédi Mansour");
    await clic(page, page.getByRole("combobox", { name: "Chercher un article" }));
    await tape(page, "business noir");
    await page.locator(".sc-resultat").first().waitFor();
    await page.keyboard.press("Enter");
    const caisse = page.locator(".sc-recap .sc-envoyer");
    verifie(await attend(async () => /^Encaisser · /.test((await caisse.innerText()).trim()) && !(await caisse.isDisabled())), "le bouton dit « Encaisser » et le total, sans livraison");
    await t.envoie(page, caisse);
    await page.getByText("Vente enregistrée : remise et payée au comptoir.").waitFor({ timeout: 15000 });
    verifie(/Vendue au comptoir/.test(await page.locator(".bo-fiche-tete").innerText()) && /Retirée/.test(await statut(page)), "la vente est remise, payée, close");
    verifie(/Remise au client, payée au comptoir/.test(await page.locator("main").innerText()), "l'historique le dit");
    await capture(page, "gestion-saisie-comptoir");
    // Le client attend son papier : « Imprimer le reçu » a le focus, Entrée l'ouvre.
    const recu = page.locator(".bo-message").getByRole("link", { name: "Imprimer le reçu" });
    verifie(await recu.evaluate((e) => e === document.activeElement).catch(() => false), "après la vente, le focus est sur « Imprimer le reçu »");
    await page.keyboard.press("Enter");
    await page.locator(".rcu").waitFor({ timeout: 15000 });
    const papier = await page.locator(".rcu").innerText();
    verifie(/Reçu/i.test(papier) && /Hédi Mansour/.test(papier) && /Business/i.test(papier) && /Total\s/.test(papier) && /Payé au comptoir en espèces le/.test(papier) && /ne vaut pas facture/.test(papier),
      "le reçu : le client, l'article, le total, payé au comptoir — et qu'il ne vaut pas facture");
    verifie(await page.locator(".rcu-logo").evaluate((i) => i.getBoundingClientRect().height > 10).catch(() => false), "le logo de la boutique, à sa taille");
    verifie(await page.getByRole("button", { name: "Imprimer le reçu" }).isVisible(), "un bouton l'imprime");
    await capture(page, "gestion-recu-comptoir");
    await page.goto(`${C}/gestion/maymar/tableau`, { waitUntil: "networkidle" });
    const canaux = page.locator("section", { has: page.getByRole("heading", { name: "D'où viennent les commandes" }) });
    const texte = await canaux.innerText().catch(() => "");
    verifie(/La vitrine/.test(texte) && /WhatsApp/.test(texte) && /Au magasin/.test(texte), "le tableau de bord dit d'où viennent les commandes : la vitrine, WhatsApp, le comptoir");
  });

  await etape("la caisse du soir : une vente par carte n'y est pas, un remboursement en espèces en sort", async () => {
    const [vendue] = await lit(`commandes?select=numero,paye_par,total_millimes&boutique_id=eq.${MAYMAR}&contact_telephone=eq.%2B21697111222&order=created_at.desc&limit=1`);
    verifie(vendue.paye_par === "especes", "sans rien choisir, la vente est notée en espèces");
    const caisse = async () => {
      await page.goto(`${C}/gestion/maymar/encaissements`, { waitUntil: "networkidle" });
      const dit = (await page.locator(".ec-caisses").innerText()).replace(/\s+/g, " ");
      return { dit, soir: Number((/À trouver en espèces ce soir (−? ?[\d ]+,\d{3})/.exec(dit)?.[1] ?? "x").replace(/ /g, "").replace("−", "-").replace(",", "")) };
    };
    const avant = await caisse();
    verifie(Number.isFinite(avant.soir) && avant.soir >= vendue.total_millimes, `elle est dans la caisse du soir (${avant.dit.slice(0, 90)})`);
    // Il avait payé par carte : le moyen se corrige sur la fiche, la caisse suit.
    await page.goto(`${C}/gestion/maymar/commandes/${vendue.numero}`, { waitUntil: "networkidle" });
    await clic(page, page.locator("summary", { hasText: "Changer le moyen de paiement" }));
    const pli = page.locator(".bo-pli-paye");
    verifie(!(await pli.locator("[name=paye_reference]").isVisible()), "en espèces, aucune référence n'est demandée");
    await clic(page, pli.locator(".pp-choix label", { hasText: "Par carte" }));
    await pli.locator("[name=paye_reference]").fill("ticket 0412");
    await capture(page, "gestion-moyen-paiement");
    await t.envoie(page, pli.getByRole("button", { name: "Enregistrer" }));
    verifie(/Payé au comptoir, par carte/.test(await page.locator("main").innerText()), "la fiche dit « Payé au comptoir, par carte »");
    const apres = await caisse();
    verifie(apres.soir === avant.soir - vendue.total_millimes && /Pas dans la caisse :.* par carte/.test(apres.dit), "la caisse du soir baisse d'autant, et dit ce qui est payé par carte");
    await capture(page, "gestion-caisse-du-soir");
  });

  await etape("un avoir rendu au magasin, dépensé au magasin : le client reconnu, la remise au jugé écartée, le reçu", async () => {
    // Hédi rapporte sa valise : tout en avoir.
    const [vendue] = await lit(`commandes?select=numero,total_millimes&boutique_id=eq.${MAYMAR}&contact_telephone=eq.%2B21697111222&order=created_at.desc&limit=1`);
    const prix = vendue.total_millimes;
    const tnd = (m) => `${Math.floor(m / 1000).toLocaleString("fr-FR").replace(/\s/g, " ")},${String(m % 1000).padStart(3, "0")} TND`;
    await page.goto(`${C}/gestion/maymar/commandes/${vendue.numero}`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#retour summary"));
    await page.locator("#retour .bo-retour-form select[name=raison]").selectOption("taille");
    await page.locator("#retour .bo-retour-form select[name=mode_remboursement]").selectOption("avoir");
    await page.locator("#retour .bo-retour-form input[name=montant_rendu]").fill(String(prix / 1000).replace(".", ","));
    await clic(page, page.getByRole("button", { name: "Enregistrer le retour" }));
    await page.waitForURL(/fait=/);
    const code = (await page.locator(".bo-avoir-code").first().innerText()).trim();

    // Il revient : son numéro suffit, personne ne retient ce code.
    await page.goto(`${C}/gestion/maymar/commandes/nouvelle`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".sc-canal", { hasText: "Au magasin" }));
    await clic(page, page.getByLabel("Numéro du client"));
    await tape(page, "97 111 222");
    const avoir = page.locator(".sc-client-avoir");
    await avoir.waitFor();
    verifie((await avoir.innerText()).includes(code) && (await avoir.innerText()).includes(vendue.numero), `son numéro tapé, son avoir s'affiche (${code}), et d'où il vient`);
    await clic(page, page.getByRole("combobox", { name: "Chercher un article" }));
    await tape(page, "business noir");
    await page.locator(".sc-resultat").first().waitFor();
    await page.keyboard.press("Enter");
    await clic(page, page.getByRole("button", { name: /Une de plus : / }));
    await clic(page, page.getByLabel(/Remise accordée/));
    await tape(page, "5");
    await clic(page, avoir.getByRole("button", { name: "L'utiliser" }));
    verifie(await attend(async () => (await recap()).includes("Réglé avec son avoir")) && await page.getByLabel(/Remise accordée/).isDisabled() && !/Remise\s*−/.test(await recap()),
      "« L'utiliser » : l'avoir est pris, la remise tapée avant ne s'y ajoute pas");
    verifie((await page.locator(".sc-code-pris").innerText()).includes("Il est dépensé en entier"), "l'écran dit ce qu'il en reste : rien");

    // Mal recopié : dit sous le champ, et la vente attend.
    const champ = page.getByLabel(/^Avoir/);
    const caisse = page.locator(".sc-recap .sc-envoyer");
    await clic(page, page.getByRole("button", { name: "Retirer", exact: true }));
    await tape(page, `${code.slice(0, -1).toLowerCase()}`);
    await clic(page, page.getByRole("button", { name: "Appliquer" }));
    verifie(await attend(async () => /Aucun avoir ni code de ce nom/.test(await page.locator(".sc-code").innerText())) && await caisse.isDisabled(), "un code mal recopié : dit sous le champ, la vente ne part pas sans");
    await champ.fill(` ${code.toLowerCase()} `);
    await page.keyboard.press("Enter");
    verifie(await attend(async () => (await recap()).includes("Réglé avec son avoir") && !(await caisse.isDisabled())) && (await champ.inputValue()) === code, "recopié en minuscules, avec des espaces : pris quand même");
    await capture(page, "gestion-saisie-avoir", true);
    await t.envoie(page, caisse);
    await page.getByText("Vente enregistrée : remise et payée au comptoir.").waitFor({ timeout: 15000 });
    const numero = new URL(page.url()).pathname.split("/").pop();
    const [c] = await lit(`commandes?select=sous_total_millimes,remise_millimes,total_millimes,code_promo&boutique_id=eq.${MAYMAR}&numero=eq.${numero}`);
    verifie(c?.sous_total_millimes === 2 * prix && c.remise_millimes === prix && c.total_millimes === prix && c.code_promo === code, `en base : deux pièces, une réglée avec l'avoir (${numero})`);
    verifie((await page.locator("main").innerText()).includes("Réglé avec un avoir"), "la fiche dit « Réglé avec un avoir », pas « remise »");
    await page.goto(`${C}/gestion/maymar/commandes/${numero}/recu`, { waitUntil: "networkidle" });
    const papier = (await page.locator(".rcu-totaux").innerText()).replace(/\s+/g, " ");
    verifie(papier.replace("Total TTC", "Total").includes(`Total ${tnd(2 * prix)}`) && papier.includes(`Réglé avec un avoir (${code})`) && papier.includes(`Payé ${tnd(prix)}`),
      `le reçu : le vrai total, la part de l'avoir, l'argent reçu (${papier})`);
    await capture(page, "gestion-recu-avoir");
  });
  await ctx.close();

  await etape("l'employé des appels, au téléphone : sans remise, à confirmer", async () => {
    const tel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const m = await tel.newPage();
    t.espion(m, "saisie-telephone");
    await connexion(m, "appels@maymar.test", true);
    await entre(m, "maymar");
    await m.goto(`${C}/gestion/maymar/commandes/nouvelle`, { waitUntil: "networkidle" });
    verifie(await m.getByLabel(/Remise accordée/).count() === 0, "l'employé des appels ne voit ni remise ni livraison offerte");
    await m.locator(".sc-canal", { hasText: "Instagram" }).tap();
    await m.getByLabel("Numéro du client").tap();
    await tape(m, "51 234 567");
    await m.locator(".sc-client", { hasText: "Nouveau client" }).waitFor();
    await m.getByLabel("Nom", { exact: true }).tap();
    await tape(m, "Rania Ben Amor");
    await m.getByRole("combobox", { name: "Chercher un article" }).tap();
    await tape(m, "cabine business");
    await m.locator(".sc-resultat").first().tap();
    await m.getByLabel("Adresse", { exact: true }).tap();
    await tape(m, "5 rue de Carthage");
    await m.getByLabel("Ville ou délégation").tap();
    await tape(m, "La Marsa");
    await m.getByLabel("Gouvernorat").selectOption("tunis");
    await m.getByText("Le client a confirmé sa commande").tap();
    const barre = m.locator(".sc-barre");
    verifie(await attend(async () => !(await barre.getByRole("button", { name: "Enregistrer", exact: true }).isDisabled())), "le total et « Enregistrer » restent sous le pouce, en bas de l'écran");
    const b = await barre.boundingBox();
    verifie(b && b.y + b.height <= 844 && b.height < 100, "la barre tient sur une ligne, au-dessus de la barre d'onglets");
    await capture(m, "gestion-saisie-telephone");
    await t.envoie(m, barre.getByRole("button", { name: "Enregistrer", exact: true }));
    await m.getByText("Commande enregistrée.").waitFor({ timeout: 15000 });
    verifie(/Reçue sur Instagram, saisie par appels@maymar\.test/.test(await m.locator("main").innerText()) && /confirmer/i.test(await statut(m)),
      "la commande Instagram attend sa confirmation, saisie par l'employé");
    await tel.close();
  });
}

if (section("9")) {
  console.log("\n== 9. Les gestes groupés : remettre au livreur, le point du livreur ==");
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const lit = async (chemin) => (await fetch(`${SUPA}/rest/v1/${chemin}`, { headers: { apikey: cle, authorization: `Bearer ${cle}` } })).json();
  const MAYMAR = "00000000-0000-4000-8000-000000000001";
  const statutDe = async (numero) => (await lit(`commandes?select=statut,transporteur,statut_paiement&boutique_id=eq.${MAYMAR}&numero=eq.${numero}`))[0];
  await sansDoubleAuthentification("gerant@maymar.test");
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "lot");

  await etape("remettre au livreur d'un geste, puis le point du livreur", async () => {
    await connexion(page, "gerant@maymar.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    await clic(page, page.locator("#code"));
    await tape(page, totp((await page.locator("[data-secret-totp]").textContent()).trim()));
    await page.keyboard.press("Enter");
    await entre(page, "maymar");
    // Deux colis au moins à remettre (les sections d'avant en ont expédié) : des commandes reçues, confirmées.
    const aPreparer = await lit(`commandes?select=numero&boutique_id=eq.${MAYMAR}&statut=eq.confirmee&mode_livraison=eq.domicile`);
    if (aPreparer.length < 2) {
      const recues = await lit(`commandes?select=numero&boutique_id=eq.${MAYMAR}&statut=eq.recue&mode_livraison=eq.domicile&order=numero&limit=${2 - aPreparer.length}`);
      for (const r of recues) {
        await fetch(`${SUPA}/rest/v1/commandes?boutique_id=eq.${MAYMAR}&numero=eq.${r.numero}`, {
          method: "PATCH", body: JSON.stringify({ statut: "confirmee" }),
          headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=minimal" } });
      }
    }
    await page.goto(`${C}/gestion/maymar?etape=a_preparer`, { waitUntil: "networkidle" });
    const cases = page.locator(".bo-coche input");
    const n = await cases.count();
    const remettre = page.getByRole("button", { name: /Remettre au livreur/ });
    verifie(n >= 2 && await remettre.isDisabled(), `« À préparer » : une case par colis (${n}), le bouton attend`);
    await clic(page, page.getByLabel("Tout cocher"));
    await clic(page, cases.nth(0));            // la souris en décoche un
    await cases.nth(0).focus();
    await page.keyboard.press("Space");        // le clavier le recoche
    verifie((await remettre.innerText()).includes(`(${n})`), `« Tout cocher », puis souris et clavier : « ${(await remettre.innerText()).trim()} »`);
    const numeros = await cases.evaluateAll((l) => l.map((c) => c.value));
    await clic(page, page.getByLabel("Transporteur"));
    await tape(page, "Aramex");
    await capture(page, "gestion-lot-remettre");
    await t.envoie(page, remettre);
    verifie(await attend(async () => (await message(page)).includes(`${n} commande${n > 1 ? "s" : ""} remise${n > 1 ? "s" : ""} au livreur.`)), "le bilan : les colis remis au livreur");
    const apres = await Promise.all(numeros.map(statutDe));
    verifie(apres.every((c) => c?.statut === "expediee" && c?.transporteur === "Aramex"), "en base : expédiées, avec Aramex");
    verifie(await page.locator(".bo-coche input").count() === 0, "« À préparer » est vide");

    // Sans imprimante : la tournée part en message, avec l'adresse et la somme de chaque colis.
    await clic(page, page.locator(".bo-message").getByRole("link", { name: "Envoyer la tournée au livreur" }));
    await page.waitForURL(/\/bordereaux\?.*vue=tournee/);
    await page.waitForLoadState("networkidle");
    const tournee = (await page.locator(".bdx-message-texte").allInnerTexts()).join("\n").replace(/[\u00a0\u202f]/g, " ");
    const colis = await lit(`commandes?select=numero,contact_nom,total_millimes,statut_paiement&boutique_id=eq.${MAYMAR}&numero=in.(${numeros.join(",")})`);
    const somme = colis.reduce((s, c) => s + (c.statut_paiement === "paye" ? 0 : c.total_millimes), 0);
    verifie(colis.length === n && colis.every((c) => tournee.includes(c.numero) && tournee.includes(c.contact_nom)), `la tournée : les ${n} colis remis, pas un de plus (${(tournee.match(/^Commande /gm) ?? []).length})`);
    verifie(Number(/Total à rapporter : ([\d ]+,\d{3}) TND/.exec(tournee)?.[1].replace(/\D/g, "")) === somme, "et le total que le livreur rapporte");
    const lienWa = await page.getByRole("link", { name: /Envoyer (sur WhatsApp|le message 1)/ }).getAttribute("href");
    verifie(lienWa.startsWith("https://wa.me/?text=") && decodeURIComponent(lienWa).includes("tournée du"), "un geste l'ouvre dans WhatsApp, qui demande à qui l'envoyer");
    await capture(page, "gestion-tournee", true);
    const petit = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    await pause(300);
    verifie(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "au téléphone, elle tient dans l'écran");
    await capture(page, "gestion-tournee-telephone", true);
    await page.setViewportSize(petit);

    await page.goto(`${C}/gestion/maymar?etape=expediees`, { waitUntil: "networkidle" });
    const exp = page.locator(".bo-coche input");
    const m = await exp.count();
    await clic(page, page.getByLabel("Tout cocher"));
    const garde = await exp.nth(m - 1).getAttribute("value");
    await clic(page, exp.nth(m - 1));           // celui qui est revenu refusé reste à part
    // Ce que le livreur doit pour les colis cochés : leurs totaux, sauf ceux déjà payés en ligne.
    const coches = await exp.evaluateAll((l) => l.filter((c) => c.checked).map((c) => c.value));
    const dus = await lit(`commandes?select=numero,total_millimes,mode_paiement,statut_paiement&boutique_id=eq.${MAYMAR}&numero=in.(${coches.join(",")})`);
    const attendu = dus.reduce((s, l) => s + (l.mode_paiement === "konnect" && l.statut_paiement === "paye" ? 0 : l.total_millimes), 0);
    const du = await page.locator(".bo-lot-du").innerText().catch(() => "");
    verifie(du.includes("à encaisser") && Number(du.replace(/\D/g, "")) === attendu,
      `la barre dit ce que le livreur doit pour ${coches.length > 1 ? `les ${coches.length} colis cochés` : "le colis coché"} (${du.trim() || "rien"})`);
    verifie(await page.locator(".bo-lot input[name=livree_le]").inputValue() === new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date()), "« Livrées le » : aujourd'hui, à changer si Sami les a remises samedi (alpha, Mourad N088)");
    const livrer = page.getByRole("button", { name: /Marquer livrées, payées/ });
    // Parties aujourd'hui : hier ne va à aucune. Elles restent en route, et la liste les nomme.
    await page.locator(".bo-lot input[name=livree_le]").fill(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date(Date.now() - 86_400_000)));
    await t.envoie(page, livrer);
    verifie(await attend(async () => /Aucun colis marqué livré\. Toujours en route, partie.+après le jour choisi : .+Un départ noté en retard se corrige depuis/.test(await message(page))), "le jour d'avant leur départ : aucune livrée, chacune nommée, et comment faire");
    for (const x of coches) await page.locator(`.bo-coche input[value="${x}"]`).check();
    await page.locator(".bo-lot input[name=livree_le]").fill(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date()));
    await t.envoie(page, livrer);
    verifie(await attend(async () => (await message(page)).includes(`${m - 1} colis livré`)), `le point du livreur : ${m - 1} colis livrés d'un geste`);
    verifie(await page.locator(".geste-reussite").count() === 0, "le bilan se lit une fois, pas deux");
    verifie((await statutDe(numeros[0]))?.statut_paiement === "paye" && (await statutDe(garde))?.statut === "expediee",
      "livrés et payés ; le décoché reste chez le livreur, pour son refus");
  });
  await ctx.close();
}

if (section("10")) {
  console.log("\n== 10. Le paiement en ligne de Maymar (Konnect, sur le compte de la boutique) ==");
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const RELAIS = process.env.RELAIS ?? "http://127.0.0.1:54321";
  const V = t.adresse("maymar.localhost");
  const rpc = async (nom, corps) => {
    const texte = await (await fetch(`${SUPA}/rest/v1/rpc/${nom}`, {
      method: "POST", headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" }, body: JSON.stringify(corps) })).text();
    return texte ? JSON.parse(texte) : null;
  };
  const lit = async (chemin) => (await fetch(`${SUPA}/rest/v1/${chemin}`, { headers: { apikey: cle, authorization: `Bearer ${cle}` } })).json();
  const codeRecu = async (numero) => {
    for (let i = 0; i < 40; i++) {
      const r = await fetch(`${RELAIS}/sms-dev/dernier?telephone=216${numero}`).catch(() => null);
      if (r?.ok) return (await r.json()).code;
      await pause(250);
    }
    throw new Error(`aucun SMS pour le ${numero}`);
  };
  // La console allume le module pour Maymar (le geste de son administrateur).
  const { users } = await (await fetch(`${SUPA}/auth/v1/admin/users?per_page=1000`, { headers: { apikey: cle, authorization: `Bearer ${cle}` } })).json();
  const admin = users.find((u) => u.email === "admin@skanecom.test");
  const maymar = (await rpc("console_boutique", { p_slug: "maymar" })).boutique;
  await rpc("console_changer_module", { p_acteur: admin.id, p_boutique_id: maymar.id, p_module: "paiement_en_ligne", p_actif: true });
  await sansDoubleAuthentification("gerant@maymar.test");
  const ctx = await navigateur.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "konnect");
  const carte = page.locator("section:has(#t-konnect)");
  const moyens = page.locator("section:has(#t-paiement)");
  let numero = "";

  await etape("connexion du gérant de Maymar", async () => {
    await connexion(page, "gerant@maymar.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    await entre(page, "maymar");
    verifie(true, "le gérant entre dans son backoffice");
  });

  await etape("Réglages → Paiement : le compte Konnect, une clé refusée puis la bonne", async () => {
    await page.goto(`${C}/gestion/maymar/reglages/paiement`, { waitUntil: "networkidle" });
    verifie(await moyens.getByLabel("Paiement en ligne (Konnect), compte à brancher").isDisabled(),
      "sans compte, l'interrupteur du paiement en ligne reste grisé");
    await clic(page, carte.getByLabel("Identifiant du portefeuille"));
    await tape(page, "5f7a209aeb3f76490ac4a3d1");
    await clic(page, carte.getByLabel("Clé d'API"));
    await tape(page, "sk_cle_refusee_par_konnect");
    await t.envoie(page, carte.getByRole("button", { name: "Brancher mon compte Konnect" }));
    verifie(await attend(async () => (await carte.innerText()).includes("Konnect refuse cette clé en mode essai")),
      "une clé que Konnect refuse : la carte le dit, rien n'est gardé");
    verifie(await carte.getByLabel("Identifiant du portefeuille").inputValue() === "5f7a209aeb3f76490ac4a3d1", "le portefeuille tapé reste là, pour corriger la clé");
    await clic(page, carte.getByLabel("Clé d'API"));
    await page.keyboard.press("ControlOrMeta+A");   // la clé refusée est restée dans le champ : on la remplace
    await tape(page, "sk_essai_maymar_0001");
    await t.envoie(page, carte.getByRole("button", { name: "Brancher mon compte Konnect" }));
    verifie(await attend(async () => (await carte.innerText()).includes("Compte Konnect branché, en mode essai")), "la bonne clé : le compte est branché, en essai");
    verifie((await carte.innerText()).includes("…0001") && !(await page.content()).includes("sk_essai_maymar_0001"),
      "la clé ne revient jamais à l'écran : ses quatre derniers caractères");
    await capture(page, "gestion-konnect-branche");
  });

  await etape("le paiement en ligne s'allume", async () => {
    const inter = moyens.getByRole("checkbox", { name: /Paiement en ligne \(Konnect\)/ });
    verifie(!(await inter.isDisabled()) && !(await inter.isChecked()), "branché : l'interrupteur se libère, encore éteint");
    await clic(page, inter);
    await t.envoie(page, moyens.getByRole("button", { name: "Enregistrer" }));
    await page.reload({ waitUntil: "networkidle" });
    verifie(await moyens.getByRole("checkbox", { name: /Paiement en ligne \(Konnect\)/ }).isChecked(), "enregistré : le paiement en ligne est allumé");
  });

  await etape("l'acheteur, au téléphone : carte refusée chez Konnect, réessayé, payé", async () => {
    const tel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const p = await tel.newPage();
    t.espion(p, "konnect-acheteur");
    await p.goto(V + "/produit/valise-cabine-business", { waitUntil: "networkidle" });
    verifie((await p.locator("main").innerText()).includes("Ou en ligne, par carte"), "la fiche dit les deux moyens de payer");
    await p.locator(".achat .btn-ajout").tap();
    await p.goto(V + "/commande", { waitUntil: "networkidle" });
    verifie((await p.locator(".tunnel-tete").innerText()).includes("Payez en ligne par carte ou e-dinar, ou au livreur"), "le chapeau de la commande le dit aussi");
    // Un numéro neuf à chaque passage : un même numéro n'a qu'un SMS par minute.
    const telephone = `29${String(Date.now() % 1_000_000).padStart(6, "0")}`;
    await p.getByLabel("Téléphone").fill(telephone);
    await p.getByRole("button", { name: "Recevoir le code" }).tap();
    await p.getByLabel("Code reçu par SMS").fill(await codeRecu(telephone));
    await p.locator(".tunnel-identite").waitFor({ timeout: 8000 });
    await p.getByLabel("Nom et prénom").fill("Ines Gharbi");
    await p.getByLabel(/^Adresse/).fill("8 rue d'Alger");
    await p.getByLabel("Ville ou délégation").fill("Sousse");
    await p.getByLabel("Gouvernorat", { exact: true }).selectOption({ label: "Sousse" });
    await p.locator(".tunnel-livraison").waitFor({ timeout: 8000 });
    await p.getByText("Payer en ligne", { exact: true }).tap();
    verifie((await p.locator(".tunnel-mode:has(input:checked)").innerText()).includes("Payer en ligne"), "la carte choisie se voit : « Payer en ligne »");
    await p.locator("input[type=checkbox]").last().tap();
    const bouton = p.locator("button.tunnel-bouton");
    verifie((await bouton.innerText()).includes("Confirmer et payer en ligne"), "le bouton dit ce qui va se passer");
    await bouton.tap();
    await p.waitForURL(/\/konnect-dev\/payer\//, { timeout: 15000 });
    verifie((await p.locator("body").innerText()).includes("Maymar"), "la page de paiement de Konnect (simulée) : la commande de Maymar");
    // La carte se saisit chez Konnect, jamais chez SkanEcom : une carte que la banque refuse, puis on renonce.
    const carte = async (numero) => {
      await p.getByLabel("Nom sur la carte").fill("INES GHARBI");
      await p.getByLabel("Numéro de carte").fill(numero);
      await p.getByLabel("Expiration").fill("12/29");
      await p.getByLabel("Code de sécurité").fill("123");
      await p.getByRole("button", { name: /^Payer \d/ }).tap();
    };
    await carte("4000 0000 0000 0002");
    await p.locator(".refus").waitFor({ timeout: 8000 });
    verifie((await p.locator(".refus").innerText()).includes("refusé par votre banque"), "une carte refusée : la page de paiement le dit, rien n'est prélevé");
    await p.getByRole("button", { name: "Annuler et revenir à la boutique" }).tap();
    await p.waitForURL(/\/commande\/merci\?paiement=retour/, { timeout: 15000 });
    const bloc = p.locator(".merci-paiement");
    verifie((await bloc.innerText()).includes("aucun montant n'a été prélevé"), "refusé : rien n'est prélevé, la page le dit");
    await capture(p, "vitrine-konnect-refuse");
    numero = (await p.locator(".merci-tete .chapo").innerText()).match(/MAY-\d{4}-\d{5}/)?.[0] ?? "";
    await bloc.getByRole("button", { name: "Réessayer le paiement" }).tap();
    await p.waitForURL(/\/konnect-dev\/payer\//, { timeout: 15000 });
    await carte("4242 4242 4242 4242");
    await p.waitForURL(/\/commande\/merci\?paiement=retour/, { timeout: 15000 });
    verifie((await p.locator(".merci-paiement").innerText()).includes("est reçu"), "réessayé, payé : « Votre paiement … est reçu »");
    verifie((await p.locator(".merci-suite").innerText()).includes("réglés en ligne, par Konnect"), "la suite : l'étape payée est cochée, rien à régler au livreur");
    await capture(p, "vitrine-konnect-paye");
    const [c] = await lit(`commandes?select=mode_paiement,statut_paiement&boutique_id=eq.${maymar.id}&numero=eq.${numero}`);
    verifie(c?.mode_paiement === "konnect" && c?.statut_paiement === "paye", `en base : ${numero} payée en ligne`);
    await tel.close();
  });

  await etape("la fiche : « Payée en ligne » ; le bordereau : rien à encaisser", async () => {
    await page.goto(`${C}/gestion/maymar/commandes/${numero}`, { waitUntil: "networkidle" });
    verifie((await page.locator(".bo-fiche-tete").innerText()).includes("Payée en ligne"), "la fiche porte « Payée en ligne »");
    verifie((await page.locator("main").innerText()).includes("payés en ligne"), "et la somme est dite payée en ligne, pas « à la livraison »");
    await clic(page, page.getByRole("button", { name: "Confirmée", exact: true }));
    await page.getByText("Commande confirmée", { exact: false }).first().waitFor();
    await page.goto(`${C}/gestion/maymar/bordereaux?n=${encodeURIComponent(numero)}`, { waitUntil: "networkidle" });
    const montant = page.locator(".bdx-montant");
    verifie((await montant.innerText()).includes("Rien à encaisser"), "le bordereau du livreur : « Rien à encaisser »");
    await capture(page, "gestion-konnect-bordereau");
  });

  await etape("retirer le compte : le paiement à la livraison revient", async () => {
    await page.goto(`${C}/gestion/maymar/reglages/paiement`, { waitUntil: "networkidle" });
    verifie(/[1-9]\d* paiements? reçus?/.test(await carte.innerText()), "le mois : le paiement reçu est compté");
    await clic(page, carte.getByRole("button", { name: "Retirer le compte" }));
    await t.envoie(page, page.getByRole("button", { name: "Oui, retirer le compte" }));
    verifie(await attend(async () => (await carte.innerText()).includes("Compte Konnect retiré")), "retiré : la carte le dit");
    await page.reload({ waitUntil: "networkidle" });
    verifie(await moyens.getByLabel("Paiement à la livraison").isChecked()
      && await moyens.getByLabel("Paiement en ligne (Konnect), compte à brancher").isDisabled(),
      "le paiement à la livraison est allumé, le paiement en ligne éteint");
  });
  await ctx.close();
}

// ---------------------------------------------------------------------
// L'assistance SkanEcom (les tickets) et le nom que chacun se donne
// ---------------------------------------------------------------------
{
  await sansDoubleAuthentification("gerant@maymar.test");
  const ctx = await navigateur.newContext({ viewport: { width: 1366, height: 860 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "assistance");
  const A = `${C}/gestion/maymar/assistance`;
  let numero = "";

  await etape("connexion du gérant de Maymar", async () => {
    await connexion(page, "gerant@maymar.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    await entre(page, "maymar");
    verifie(true, "le gérant entre dans son backoffice");
  });

  await etape("l'assistance : le gérant ouvre un ticket ; un message trop court est refusé sans rien perdre", async () => {
    await page.goto(A, { waitUntil: "networkidle" });
    verifie(await page.locator(".app-nav a", { hasText: "Assistance" }).count() > 0, "« Assistance » est au menu du backoffice");
    await clic(page, page.getByRole("link", { name: /Nouveau ticket|Ouvrir mon premier ticket/ }).first());
    await page.waitForURL(/assistance\/nouveau/);
    verifie(await page.locator(".tk-choix .choix-carte").count() === 4, "le gérant choisit parmi quatre catégories, dont son abonnement");
    await clic(page, page.getByLabel("Le sujet, en une ligne")); await tape(page, "L'export des commandes s'ouvre mal dans Excel");
    await clic(page, page.getByLabel("Ce qui se passe")); await tape(page, "Bof");
    await page.evaluate(() => document.querySelector("#tk-texte").removeAttribute("minlength"));
    await clic(page, page.getByRole("button", { name: "Envoyer à SkanEcom" }));
    await page.waitForURL(/erreur=/);
    verifie((await page.getByRole("alert").first().innerText()).includes("Décrivez ce qui se passe"), "trois lettres : refusé, la raison dite");
    verifie(await page.getByLabel("Le sujet, en une ligne").inputValue() === "L'export des commandes s'ouvre mal dans Excel", "le sujet saisi est gardé");
    await clic(page, page.getByLabel("Ce qui se passe")); await page.keyboard.press("ControlOrMeta+a");
    await tape(page, "Depuis hier, les accents de l'export des commandes sortent en signes bizarres dans Excel.");
    await clic(page, page.getByText("Ça m'empêche de travailler"));
    await clic(page, page.getByRole("button", { name: "Envoyer à SkanEcom" }));
    await page.waitForURL(/assistance\/\d+\?ok/);
    numero = page.url().match(/assistance\/(\d+)/)[1];
    verifie((await page.getByRole("status").first().innerText()).includes(`Ticket n° ${numero} envoyé`), `le ticket part, son numéro est dit (n° ${numero})`);
    verifie((await page.locator(".tk-meta").innerText()).includes("Envoyé") && (await page.locator(".tk-meta").innerText()).includes("Bloquant"), "il est « Envoyé », « Bloquant »");
    verifie(await page.locator(".tk-msg[data-notre]").count() === 1, "son message ouvre le fil");
    await capture(page, "gestion-assistance-ticket");
  });

  await etape("il ajoute une précision, le clôt (« C'est réglé »), puis le rouvre en répondant", async () => {
    await clic(page, page.getByLabel("Votre message")); await tape(page, "C'est avec Excel 2016, sur Windows.");
    await clic(page, page.getByRole("button", { name: "Envoyer", exact: true }));
    await page.waitForURL(/ok=Message/);
    verifie(await attend(async () => await page.locator(".tk-msg[data-notre]").count() === 2), "la précision s'ajoute au fil");
    await clic(page, page.getByRole("button", { name: /C'est réglé/ }));
    await page.waitForURL(/ok=Ticket/);
    verifie(await attend(async () => (await page.locator(".tk-meta").innerText()).includes("Résolu")
      && (await page.locator(".tk-fil").innerText()).includes("a marqué le ticket résolu")), "résolu : l'état le dit, et le fil garde l'étape");
    await page.goto(`${A}?vue=resolus`, { waitUntil: "networkidle" });
    verifie((await page.locator(".tk-liste").innerText()).includes(`n° ${numero}`), "il est rangé parmi les résolus");
    await clic(page, page.locator(".tk-carte", { hasText: `n° ${numero}` }));
    await page.waitForURL(new RegExp(`assistance/${numero}`));
    // Résolu : plus de formulaire à l'écran, un état clos ; on le rouvre en disant ce qui se passe.
    verifie(await page.locator(".tk-clos").isVisible() && !(await page.locator("#tk-texte").isVisible()), "résolu : un état clos, pas de formulaire de réponse");
    await clic(page, page.locator(".tk-clos summary", { hasText: "Répondre" }));
    await clic(page, page.getByLabel("Votre réponse")); await tape(page, "Ça recommence avec l'export des clients.");
    await clic(page, page.getByRole("button", { name: "Envoyer", exact: true }));
    await page.waitForURL(/ok=Ticket\+rouvert|ok=Ticket%20rouvert/);
    verifie(await attend(async () => (await page.locator(".tk-meta").innerText()).includes("Envoyé") && (await page.locator(".tk-fil").innerText()).includes("a rouvert le ticket")),
      "répondre à un ticket résolu le rouvre, et le fil le dit");
  });

  await etape("son nom, dit dans « Mon compte », se lit dans l'équipe et dans l'assistance ; effacé, l'adresse revient", async () => {
    await page.goto(`${C}/gestion/maymar/compte`, { waitUntil: "networkidle" });
    await clic(page, page.getByLabel("Prénom et nom")); await tape(page, "Sami Maymar");
    await page.keyboard.press("Enter");
    await page.waitForURL(/carte=nom/);
    verifie((await page.locator("#nom").innerText()).includes("vous apparaissez maintenant comme « Sami Maymar »"), "le nom est enregistré, dit sur sa carte");
    verifie((await page.locator(".app-cote .app-compte-email").innerText()) === "Sami Maymar", "la pastille du compte porte son nom");
    await page.goto(`${C}/gestion/maymar/equipe`, { waitUntil: "networkidle" });
    const moi = page.locator(".membre", { has: page.locator(".eq-vous") });
    verifie((await moi.locator(".membre-nom").innerText()).includes("Sami Maymar") && (await moi.innerText()).includes("gerant@maymar.test"), "l'équipe le lit par son nom, l'adresse dessous");
    await page.goto(`${A}/${numero}`, { waitUntil: "networkidle" });
    verifie((await page.locator(".tk-meta").innerText()).includes("par Sami Maymar"), "le ticket dit qui l'a ouvert, par son nom");
    await page.goto(`${C}/gestion/maymar/compte`, { waitUntil: "networkidle" });
    await clic(page, page.getByLabel("Prénom et nom")); await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Backspace");
    await page.keyboard.press("Enter");
    await page.waitForURL(/carte=nom/);
    verifie((await page.locator(".app-cote .app-compte-email").innerText()) === "gerant@maymar.test", "effacé : l'adresse revient");
  });
  await ctx.close();
}

// ---------------------------------------------------------------------
// Écrire à ses inscrits (Maison Selma a une lettre et des inscrits)
// ---------------------------------------------------------------------
{
  await sansDoubleAuthentification("gerant@selma.test");
  const ctx = await navigateur.newContext({ viewport: { width: 1366, height: 860 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "lettre-envoi");
  const L = `${C}/gestion/maison-selma/lettre`;
  const carte = page.locator("#ecrire");
  const relais = process.env.RELAIS ?? "http://127.0.0.1:54321";
  const recu = async (adresse) => (await fetch(`${relais}/email-dev/rendu/dernier?email=${encodeURIComponent(adresse)}`)).json().catch(() => null);
  let inscrits = 0;
  let abonne = "";

  await etape("connexion de la gérante de Maison Selma", async () => {
    await connexion(page, "gerant@selma.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    await entre(page, "maison-selma");
    verifie(true, "la gérante entre dans son backoffice");
  });

  await etape("la lettre s'écrit : un bouton vers un autre site est refusé, le brouillon s'enregistre, l'aperçu est l'e-mail lui-même", async () => {
    await page.goto(L, { waitUntil: "networkidle" });
    inscrits = Number((await carte.locator(".carte-tete p").innerText()).match(/partira à (\d+) inscrits?/)?.[1] ?? 0);
    verifie(inscrits > 1, `la carte dit à combien d'inscrits la lettre partira (${inscrits})`);
    abonne = (await page.locator("main").innerText()).match(/[a-z]+\.\d+@exemple\.tn/)?.[0] ?? "";
    verifie(Boolean(abonne), `un inscrit de la liste servira de témoin (${abonne})`);
    await clic(page, carte.getByLabel("Sujet")); await tape(page, "Les nouveautés de la semaine");
    await clic(page, carte.getByLabel("Votre lettre")); await tape(page, "Bonjour,");
    await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
    await tape(page, "Trois nouvelles robes sont arrivées à l'atelier, en petites séries.");
    await clic(page, carte.getByLabel(/Un bouton/)); await tape(page, "Voir les nouveautés");
    await clic(page, carte.getByLabel("La page de votre vitrine où il mène")); await tape(page, "https://ailleurs.example/promo");
    await clic(page, carte.getByRole("button", { name: "Enregistrer le brouillon" }));
    await page.waitForURL(/erreur=/);
    verifie((await carte.getByRole("alert").innerText()).includes("page de votre vitrine"), "un bouton vers un autre site : refusé, la raison dite");
    verifie(await carte.getByLabel("Sujet").inputValue() === "Les nouveautés de la semaine" && (await carte.getByLabel("Votre lettre").inputValue()).includes("Trois nouvelles robes"),
      "ce qui était écrit est gardé");
    await clic(page, carte.getByLabel("La page de votre vitrine où il mène")); await page.keyboard.press("ControlOrMeta+a"); await tape(page, "/catalogue");
    await clic(page, carte.getByRole("button", { name: "Enregistrer le brouillon" }));
    await page.waitForURL(/ok=Brouillon/);
    verifie(await attend(async () => (await carte.locator(".message-succes").innerText()).includes("Brouillon enregistré")), "le brouillon est enregistré");
    const apercu = await carte.locator("iframe.lt-apercu-cadre").getAttribute("srcdoc");
    verifie(Boolean(apercu?.includes("Les nouveautés de la semaine") && apercu.includes("Trois nouvelles robes") && apercu.includes("Voir les nouveautés")
      && apercu.includes("Ne plus recevoir cette lettre") && apercu.includes("/catalogue")),
      "l'aperçu porte le sujet, le texte, le bouton vers la vitrine et le lien de désinscription");
    verifie((await carte.locator("iframe.lt-apercu-cadre").getAttribute("sandbox")) === "", "l'aperçu est dans un cadre fermé (rien ne s'y exécute)");
    verifie(!(await carte.locator(".lt-a-enregistrer").isVisible()) && await carte.locator(".lt-envoyer").isVisible(), "enregistrée : l'envoi est proposé, sans avertissement");
    // Changée sans être enregistrée : on n'envoie pas l'ancienne version.
    await clic(page, carte.getByLabel("Sujet")); await tape(page, " !");
    verifie(await attend(async () => await carte.locator(".lt-a-enregistrer").isVisible() && !(await carte.locator(".lt-envoyer").isVisible())),
      "la lettre changée : « enregistrez d'abord », l'envoi se cache");
    await capture(page, "gestion-lettre-ecrire", true);
  });

  await etape("un essai part à soi ; l'envoi part à tous, chacun avec son lien ; une lettre par jour", async () => {
    await clic(page, carte.getByRole("button", { name: /m'envoyer un essai/ }));
    await page.waitForURL(/ok=Brouillon/, { timeout: 20000 });
    verifie(await attend(async () => (await carte.locator(".message-succes").innerText()).includes("un essai est parti à gerant@selma.test"), 15000), "l'essai part à celle qui écrit");
    let essai = null;
    verifie(await attend(async () => { essai = await recu("gerant@selma.test"); return Boolean(essai?.sujet?.startsWith("[Essai] Les nouveautés de la semaine !")); }, 15000),
      `elle le reçoit : « ${essai?.sujet} »`);
    await clic(page, carte.getByRole("button", { name: new RegExp(`Envoyer à ${inscrits} inscrits`) }));
    await clic(page, page.locator("#envoyer-lettre").getByRole("button", { name: /Oui, envoyer à/ }));
    await page.waitForURL(/ok=C/, { timeout: 20000 });
    verifie(await attend(async () => (await carte.locator(".message-succes").innerText()).includes(`s'envoie à ${inscrits} inscrits`), 15000), "« C'est parti », le nombre d'inscrits dit");
    let lettre = null;
    verifie(await attend(async () => { lettre = await recu(abonne); return lettre?.sujet === "Les nouveautés de la semaine !"; }, 30000),
      `l'inscrit témoin la reçoit : « ${lettre?.sujet} »`);
    verifie(lettre?.nom === "Maison Selma" && /Ne plus recevoir cette lettre[^:]*: http\S+\/lettre\?j=[0-9a-f]{64}&a=desinscrire/.test(lettre?.texte ?? ""),
      "au nom de Maison Selma, avec son lien de désinscription");
    verifie(await attend(async () => {
      await page.goto(L, { waitUntil: "networkidle" });
      return (await page.locator(".lt-parties").innerText().catch(() => "")).includes(`${inscrits} sur ${inscrits} partis`);
    }, 45000), `la lettre est rangée parmi les parties : ${inscrits} sur ${inscrits} partis`);
    // Le lien de la lettre désinscrit, et efface l'adresse.
    const lien = (lettre?.texte ?? "").match(/http\S+\/lettre\?j=[0-9a-f]{64}&a=desinscrire/)?.[0];
    const visiteur = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const v = await visiteur.newPage();
    await v.goto(lien, { waitUntil: "networkidle" });
    await v.getByRole("button", { name: "Me désinscrire" }).tap();
    verifie(await attend(async () => (await v.locator("main").innerText()).includes("Vous êtes désinscrit")), "le lien reçu désinscrit, d'un geste");
    await visiteur.close();
    await page.goto(L, { waitUntil: "networkidle" });
    verifie(!(await page.locator("main").innerText()).includes(abonne), "son adresse a quitté la liste");
    // Une deuxième lettre le même jour : le brouillon s'écrit, l'envoi attend demain.
    await clic(page, carte.getByLabel("Sujet")); await tape(page, "Une deuxième lettre");
    await clic(page, carte.getByLabel("Votre lettre")); await tape(page, "Bonjour, encore des nouvelles de l'atelier.");
    await clic(page, carte.getByRole("button", { name: "Enregistrer le brouillon" }));
    await page.waitForURL(/ok=Brouillon/);
    verifie((await carte.locator(".lt-envoyer").innerText()).includes("Une lettre par jour au plus"), "une lettre par jour au plus : la suivante attend, et le dit");
    verifie(await carte.getByRole("button", { name: /Envoyer à \d+ inscrit/ }).count() === 0, "pas de bouton d'envoi d'ici là");
  });
  await ctx.close();
}

/* Ce que la boutique promet (testeurs du 23/12 : N034, N039, N044, N046) : au bureau, puis au téléphone.
   Tout est remis comme avant. */
if (section("11")) {
  console.log("\n== 11. Ce que Maison Selma promet : délais, échanges, adresse ==");
  const S = t.adresse("mode.localhost");
  const R = `${C}/gestion/maison-selma/reglages`;
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "promesses");
  const tel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
  const v = await tel.newPage();
  t.espion(v, "promesses-vitrine");
  const plat = async (l) => (await l.innerText()).replace(/\s+/g, " ").trim();
  const bloc = (n) => page.locator(`section[aria-labelledby="t-${n}"]`);
  const enregistre = (n) => t.envoie(page, bloc(n).locator("form").first().getByRole("button", { name: "Enregistrer" }));
  const zoneReste = () => page.locator("li.rg-zone").filter({ has: page.locator("input[name=nom][value='Reste de la Tunisie']") });
  const delaiReste = async (min, max) => {
    if (!(await zoneReste().isVisible())) await clic(page, bloc("zones").locator("summary").first());
    await zoneReste().getByLabel(/au plus tôt/).fill(min);
    await zoneReste().getByLabel(/au plus tard/).fill(max);
    await t.envoie(page, zoneReste().getByRole("button", { name: "Enregistrer" }));
  };
  const ailleurs = async (min, max) => {
    await page.getByLabel("Au plus tôt, en jours ouvrés").fill(min);
    await page.getByLabel("Au plus tard, en jours ouvrés").fill(max);
    await enregistre("livraison");
  };
  const fiche = async () => { await v.goto(`${S}/produit/robe-longue-boheme`, { waitUntil: "networkidle" }); return plat(v.locator("body")); };

  await etape("connexion de la gérante", async () => {
    await sansDoubleAuthentification("gerant@selma.test");
    await connexion(page, "gerant@selma.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    await entre(page, "maison-selma");
    verifie(true, "la gérante entre dans son backoffice");
  });

  await etape("un délai qui manque : la vitrine ne promet plus pour toute la Tunisie", async () => {
    verifie((await fiche()).includes("Livré en 1 à 4 jours ouvrés"), "au départ, chaque gouvernorat a son délai : « Livré en 1 à 4 jours ouvrés »");
    await page.goto(`${R}/livraison`, { waitUntil: "networkidle" });
    await delaiReste("", "");
    const aide = await plat(page.locator(".rg-delai-ailleurs"));
    verifie(aide.includes("Il manque un délai pour 20 gouvernorats"), `l'écran le dit, et pour qui (« ${aide.slice(-190)} »)`);
    await capture(page, "gestion-delai-manque");
    const dit = await fiche();
    verifie(dit.includes("Tunis, Ariana, Ben Arous, Manouba : livré en 1 à 2 jours ouvrés") && !dit.includes("Livré en 1 à"), "la fiche ne dit que ce qu'elle sait : le Grand Tunis");
    verifie(await v.locator(".fiche-livraison").count() === 0 && !(await v.content()).includes("transitTime"), "ni date annoncée à tous, ni délai pour Google");
    await capture(v, "gestion-delai-manque-fiche", true);
  });

  await etape("« Partout ailleurs » : deux nombres, à côté du tarif", async () => {
    await ailleurs("4", "2");
    verifie((await plat(bloc("livraison"))).includes("le plus tôt d'abord"), "à l'envers : refusé, dit en clair");
    await ailleurs("2", "5");
    verifie((await plat(page.locator(".rg-delai-ailleurs"))).includes("Chaque gouvernorat a son délai"), "réglé : chaque gouvernorat a son délai");
    verifie((await fiche()).includes("Livré en 1 à 5 jours ouvrés"), "la vitrine l'annonce pour toute la Tunisie");
    await ailleurs("", "");
    await delaiReste("2", "4");
    verifie((await fiche()).includes("Livré en 1 à 4 jours ouvrés"), "remis comme avant");
  });

  await etape("les échanges, avec ses mots ; l'adresse dit où elle est publiée", async () => {
    await page.goto(`${R}/legal`, { waitUntil: "networkidle" });
    const champ = page.getByLabel(/^Échanges et retours/);
    verifie((await champ.inputValue()).includes("sous 14 jours") && (await plat(page.locator("#echanges-aide"))).includes("vient du modèle de départ"), "le champ montre la phrase du modèle, et dit d'où elle vient");
    // Le réglage de l'échange en ligne vit dans une autre page : on y va d'ici (alpha, Nadia N085).
    const enLigne = page.locator("#echanges-aide").getByRole("link", { name: "l'allumer" });
    verifie(await enLigne.getAttribute("href") === "/gestion/maison-selma/reglages/commandes#echange-en-ligne", "éteint, l'échange demandé en ligne est à un lien d'ici");
    await champ.fill("Échange sous 3 jours, article non porté");
    await page.locator("#adresse_legale").fill("14 rue de l'Olivier, 4011 Hammam Sousse");
    await enregistre("legal");
    verifie((await plat(page.locator("#adresse-publique"))).includes("Tout le monde peut la lire"), "sous l'adresse : où elle est publiée");
    await capture(page, "gestion-legal-echanges", true);
    const dit = await fiche();
    verifie(dit.includes("Échange sous 3 jours, article non porté.") && !dit.includes("sous 14 jours"), "le pied de page de la vitrine dit la nouvelle phrase, plus l'ancienne");
    const plis = await v.locator("details.pli", { hasText: "Retour et refus" }).textContent();
    verifie(plis.includes("Échange sous 3 jours") && plis.includes("10 jours ouvrables"), "la fiche aussi, à côté de la rétractation");
    await v.goto(`${S}/conditions-de-vente`, { waitUntil: "networkidle" });
    const cgv = await plat(v.locator("#echanges"));
    verifie(cgv.includes("Échange sous 3 jours") && cgv.includes("ne le remplace pas"), `les conditions de vente aussi (« ${cgv.slice(0, 120)} »)`);
    await champ.fill("");
    await enregistre("legal");
    verifie(!/Échange (possible )?sous/.test(await fiche()), "vidé : la vitrine ne promet rien");
  });

  await etape("« On peut venir me voir à cette adresse »", async () => {
    await v.goto(`${S}/contact`, { waitUntil: "networkidle" });
    verifie((await plat(v.locator("main"))).includes("Voir l'itinéraire"), "allumé au départ : l'adresse et l'itinéraire sur la page Contact");
    await page.goto(`${R}/contact`, { waitUntil: "networkidle" });
    await clic(page, bloc("contact").getByText("On peut venir me voir à cette adresse"));
    await enregistre("contact");
    await v.goto(`${S}/contact`, { waitUntil: "networkidle" });
    const contact = await plat(v.locator("main"));
    verifie(!contact.includes("Olivier") && !contact.includes("itinéraire") && !contact.includes("dans la journée"), "éteint : ni l'adresse, ni l'itinéraire, ni une réponse promise « dans la journée »");
    await capture(v, "gestion-contact-sans-adresse", true);
    await v.goto(`${S}/mentions-legales`, { waitUntil: "networkidle" });
    verifie((await plat(v.locator("main"))).includes("14 rue de l'Olivier"), "les mentions légales la gardent");
  });

  await etape("les mêmes réglages, au téléphone", async () => {
    const poche = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR", storageState: await ctx.storageState() });
    const m = await poche.newPage();
    t.espion(m, "promesses-telephone");
    for (const [ecran, champ] of [["livraison", ".rg-delai-ailleurs"], ["legal", "#echanges"], ["contact", 'input[type=checkbox][name="contact.adresse_visite"]']]) {
      await m.goto(`${R}/${ecran}`, { waitUntil: "networkidle" });
      await m.locator(champ).evaluate((e) => e.scrollIntoView({ block: "center" }));
      verifie(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${ecran} : rien ne déborde à 390 px`);
      await capture(m, `gestion-promesses-${ecran}-telephone`);
    }
    await poche.close();
  });

  await etape("une correction demandée au suivi, sans compte : l'employé des appels la lit, rappelle, puis l'applique (alpha, clients N062)", async () => {
    const MAYMAR = "00000000-0000-4000-8000-000000000001";
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const H = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" };
    const rest = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1`;
    const [c] = await (await fetch(`${rest}/commandes?boutique_id=eq.${MAYMAR}&statut=eq.recue&mode_livraison=eq.domicile&order=created_at.asc&limit=1&select=numero,contact_nom,contact_telephone`, { headers: H })).json();
    const demande = (nom, suite) => fetch(`${rest}/rpc/corriger_commande_suivie`, { method: "POST", headers: H, body: JSON.stringify({
      p_boutique_id: MAYMAR, p_numero: c.numero, p_telephone: c.contact_telephone, p_champs: { nom }, ...suite }) }).then((r) => r.json());
    // Comme la vitrine : elle demande le nouveau total, puis enregistre celui-là et pas un autre.
    const corrige = async (nom) => demande(nom, { p_simuler: false, p_total_attendu: (await demande(nom, { p_simuler: true })).total_millimes });
    verifie((await corrige("Emna Ben Trabelsi")).enregistree === true, `${c.numero} : la cliente demande à corriger son nom (« ${c.contact_nom} »)`);
    const nomEnBase = async () => (await (await fetch(`${rest}/commandes?boutique_id=eq.${MAYMAR}&numero=eq.${c.numero}&select=contact_nom`, { headers: H })).json())[0].contact_nom;
    verifie(await nomEnBase() === c.contact_nom, "un numéro et un téléphone ne suffisent pas : la commande n'a pas bougé");
    const poste = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
    const a = await poste.newPage();
    t.espion(a, "appels-correction");
    await connexion(a, "appels@maymar.test");
    await entre(a, "maymar");
    await a.goto(`${C}/gestion/maymar/commandes/${c.numero}`, { waitUntil: "networkidle" });
    const lue = a.locator(".bo-demande", { hasText: "Une correction est demandée au suivi" });
    verifie((await plat(lue)).includes("Emna Ben Trabelsi") && await lue.getByRole("link", { name: /^Appeler / }).count() === 1, `l'écran de la commande la montre, et de quoi rappeler (« ${(await plat(lue)).slice(0, 150)}… »)`);
    await capture(a, "gestion-correction-demandee");
    const applique = async () => {
      await t.envoie(a, a.locator(".bo-demande-appliquer").getByRole("button", { name: "Vérifié : appliquer la correction" }));
      await a.waitForURL(/fait=demande-corrigee/);
    };
    await applique();
    verifie(await nomEnBase() === "Emna Ben Trabelsi", "vérifiée avec elle, puis appliquée d'un geste");
    // Son vrai nom revient, comme au jeu de démo.
    await corrige(c.contact_nom);
    await a.goto(`${C}/gestion/maymar/commandes/${c.numero}`, { waitUntil: "networkidle" });
    await applique();
    await poste.close();
  });
  // Les trois réglages reviennent à leur départ (absents), comme au jeu de démo.
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/reglages?boutique_id=eq.00000000-0000-4000-8000-000000000003&cle=in.(legal.echanges,legal.adresse,contact.adresse_visite,livraison.delai_ailleurs)`,
    { method: "DELETE", headers: { apikey: cle, authorization: `Bearer ${cle}` } });
  await tel.close();
  await ctx.close();
}

/* ===========================================================================
   12. Plusieurs magasins (…_magasins_retrait à …_voir_par_magasin)
   =========================================================================== */
if (section("12")) {
  console.log("\n== 12. Plusieurs magasins : Sfax et Gabès ==");
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const entetes = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" };
  const lit = async (chemin) => (await fetch(`${SUPA}/rest/v1/${chemin}`, { headers: entetes })).json();
  const change = (chemin, corps) => fetch(`${SUPA}/rest/v1/${chemin}`, { method: "PATCH", headers: entetes, body: JSON.stringify(corps) });
  const G = `${C}/gestion/quincaillerie-demo`;
  const V = t.adresse("quincaillerie.localhost");
  const SUD = "00000000-0000-4000-8000-000000000002";
  const marque = new Date().toISOString().slice(5, 19).replace(/\D/g, "");
  const qui = { vendeur: `vendeur-${marque}@quincaillerie.test`, comptable: `compta-${marque}@quincaillerie.test` };
  // Des personnes qui ont déjà un compte (sur une vitrine, par exemple) : invitées, elles entrent avec leur mot de passe.
  for (const email of Object.values(qui)) {
    await fetch(`${SUPA}/auth/v1/admin/users`, { method: "POST", headers: entetes, body: JSON.stringify({ email, password: MDP, email_confirm: true }) });
  }
  // Ce que la boutique avait réglé : remis à la fin.
  const REGLAGES = { "stock.lieux": true, "compte.obligatoire": false, "commande.max_en_attente": 0, "commande.max_par_visiteur": 0 };
  const avant = await lit(`reglages?select=cle,valeur&boutique_id=eq.${SUD}&cle=in.(${Object.keys(REGLAGES).map((x) => `"${x}"`).join(",")})`);
  const regle = (cle, valeur) => fetch(`${SUPA}/rest/v1/reglages?on_conflict=boutique_id,cle`, { method: "POST", headers: { ...entetes, prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ boutique_id: SUD, cle, valeur }) });

  await sansDoubleAuthentification("gerant@quincaillerie.test");
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "patron-magasins");
  const envoie = (bouton) => t.envoie(page, bouton);
  const ok = async (p = page) => (await p.locator(".message-succes").first().innerText().catch(() => "")).replace(/\s+/g, " ");
  const texte = async (loc) => (await loc.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
  const mobile = async (nom) => {
    const c = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
    const p = await c.newPage();
    t.espion(p, nom, (url) => /\/reglages|\/clients/.test(url));
    return [c, p];
  };
  // Des taux pour la TVA du mois : les gants à 7 %, le reste à 19 % (remis à la fin).
  const tauxAvant = await lit(`produits?select=id,tva,slug&boutique_id=eq.${SUD}`);
  await change(`produits?boutique_id=eq.${SUD}`, { tva: 19 });
  await change(`produits?boutique_id=eq.${SUD}&slug=like.gants*`, { tva: 7 });
  // Un lieu par son nom exact (celui des autres se lit aussi dans sa liste de gouvernorats).
  const lieuNomme = (nom) => page.locator(".lx-lieu").filter({ has: page.locator(`.lx-quoi b:text-is("${nom}")`) });
  let retrait = "", colis = "", promise = "", servie = "";

  await etape("un seul stock : aucun lieu à l'écran ; les rôles de magasin, eux, se donnent déjà", async () => {
    await regle("stock.lieux", false);
    for (const c of ["compte.obligatoire", "commande.max_en_attente", "commande.max_par_visiteur"]) await regle(c, REGLAGES[c]);
    await connexion(page, "gerant@quincaillerie.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    await clic(page, page.locator("#code"));
    await tape(page, totp((await page.locator("[data-secret-totp]").textContent()).trim()));
    await page.keyboard.press("Enter");
    await entre(page, "quincaillerie-demo");
    await page.goto(`${G}/equipe`, { waitUntil: "networkidle" });
    verifie(await page.locator('.role-choix input[value="vendeur"], .role-choix input[value="comptable"]').count() === 2 && await page.locator(".eq-lieu").count() === 0,
      "l'écran Équipe propose Magasin et Comptabilité dès le premier stock, sans lieu de travail");
    await page.goto(`${G}/tableau`, { waitUntil: "networkidle" });
    verifie(!/Par lieu|Tous les lieux/.test(await page.locator("main").innerText()), "le tableau de bord ne parle d'aucun lieu");
    await page.goto(`${G}/encaissements`, { waitUntil: "networkidle" });
    verifie(!/Les caisses des magasins|Tous les lieux/.test(await page.locator("main").innerText()), "les encaissements non plus");
  });

  await etape("deux magasins ouverts au retrait, Gabès dessert Gabès", async () => {
    await regle("stock.lieux", true);
    await page.goto(`${G}/stock/lieux`, { waitUntil: "networkidle" });
    for (const nom of ["Magasin Sfax", "Magasin Gabès"]) {
      if (await lieuNomme(nom).count()) continue;
      await clic(page, page.locator(".lx-nouveau input[name=nom]"));
      await tape(page, nom);
      await envoie(page.locator(".lx-nouveau").getByRole("button", { name: /Ajouter le lieu|Créer le lieu/ }));
    }
    // Gabès d'abord : l'adresse des réglages est celle de Sfax, elle ne se propose pas à Gabès, et Sfax reste ouvert (alpha, Mourad N045).
    for (const [nom, adresse, ville] of [["Magasin Gabès", "Avenue Farhat Hached, n° 12", "Gabès"], ["Magasin Sfax", "Route de Tunis, km 3", "Sfax"]]) {
      const l = lieuNomme(nom);
      await clic(page, l.locator(".lx-pli > summary"));
      const f = l.locator('form:has(input[name="action"][value="retrait"])');
      const deja = await f.locator('input[name="ouvert"]').isChecked();
      if (!deja) await clic(page, f.locator('input[name="ouvert"]'));
      const garder = f.locator('select[name="garder"]');
      if (await garder.count()) {
        verifie(await f.locator('input[name="adresse"]').inputValue() === "" && (await garder.evaluate((x) => x.selectedOptions[0]?.textContent)).startsWith("Magasin Sfax"),
          "ouvrir Gabès : pas l'adresse de Sfax, et Sfax gardé d'office");
        await f.locator('input[name="adresse"]').fill(adresse);
        await f.locator('input[name="ville"]').fill(ville);
        await envoie(f.getByRole("button", { name: /Enregistrer/ }));
        verifie(/« Magasin Gabès » et à « Magasin Sfax »/.test(await ok()) && (await lit(`lieux_stock?select=nom&boutique_id=eq.${SUD}&retrait=is.true`)).length === 2, `les deux sont ouverts (« ${(await ok()).slice(0, 90)} »)`);
        continue;
      }
      await f.locator('input[name="adresse"]').fill(adresse);
      await f.locator('input[name="ville"]').fill(ville);
      await envoie(f.getByRole("button", { name: /Enregistrer/ }));
      verifie((await ok()).includes(`retirer leurs commandes à « ${nom} »`), `« ${nom} » reçoit les clients qui retirent (« ${(await ok()).slice(0, 90)} »)`);
    }
    const gabes = lieuNomme("Magasin Gabès");
    await clic(page, gabes.locator(".lx-pli > summary"));
    const d = gabes.locator('form:has(input[name="action"][value="desserte"])');
    if (!(await d.locator('input[value="gabes"]').isChecked())) await clic(page, d.locator('label:has(input[value="gabes"])'));
    await envoie(d.getByRole("button", { name: /Enregistrer/ }));
    verifie(/^1 gouvernorat/.test(await ok()), `Gabès sert d'abord son gouvernorat (« ${(await ok()).slice(0, 90)} »)`);
    await capture(page, "gestion-magasins-lieux");
    await page.goto(`${G}/reglages/livraison`, { waitUntil: "networkidle" });
    verifie(/Magasin Sfax \(Sfax\)/.test(await texte(page.locator("#retrait, main").first())) && await page.getByRole("link", { name: "Régler les magasins" }).count() === 1, "Réglages, Livraison : le retrait renvoie aux magasins");
  });

  await etape("l'équipe : une comptable, et un vendeur qui ne travaille qu'à Gabès", async () => {
    // (vingt casques bleus à Gabès : de quoi vendre et servir)
    const [lieuSfax, lieuGabes] = await Promise.all(["Magasin Sfax", "Magasin Gabès"].map(async (n) => (await lit(`lieux_stock?select=id&boutique_id=eq.${SUD}&nom=eq.${encodeURIComponent(n)}`))[0].id));
    const [v] = await lit(`variantes?select=id&boutique_id=eq.${SUD}&sku=eq.FC-4`);
    const [{ quantite } = { quantite: 0 }] = await lit(`stock_lieux?select=quantite&boutique_id=eq.${SUD}&lieu_id=eq.${lieuGabes}&variante_id=eq.${v.id}`);
    if (quantite < 10) {
      await page.goto(`${G}/stock/transfert?de=${lieuSfax}`, { waitUntil: "networkidle" });
      const produit = page.locator(".inv-groupe", { hasText: "Forets métal au cobalt" }).first();
      await clic(page, produit.locator(".tr-case input").first());
      await tape(page, "15");
      await page.locator('select[name="vers"]').selectOption({ label: "Magasin Gabès" });
      await envoie(page.getByRole("button", { name: /^Transférer 15 pièces/ }));
      verifie((await ok()).includes("vers « Magasin Gabès »"), `quinze forets partent à Gabès (« ${(await ok()).slice(0, 90)} »)`);
    }
    await page.goto(`${G}/equipe`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#email"));
    await tape(page, qui.comptable);
    await clic(page, page.locator('.role-choix:has(input[value="comptable"])'));
    verifie(!(await page.locator(".eq-lieu").isVisible()), "la comptabilité suit toute la boutique : pas de lieu à choisir");
    await envoie(page.getByRole("button", { name: "Inviter", exact: true }));
    verifie(/Comptabilité/.test(await ok()), `la comptable est de l'équipe (« ${(await ok()).slice(0, 100)} »)`);
    await clic(page, page.locator("#email"));
    await tape(page, qui.vendeur);
    await clic(page, page.locator('.role-choix:has(input[value="vendeur"])'));
    verifie(await page.locator(".eq-lieu").isVisible(), "pour le magasin, « Où travaille cette personne ? » se montre");
    await page.locator("#lieu").selectOption({ label: "Magasin Gabès seulement" });
    await capture(page, "gestion-magasins-equipe");
    await envoie(page.getByRole("button", { name: "Inviter", exact: true }));
    verifie(/Magasin/.test(await ok()), `le vendeur aussi (« ${(await ok()).slice(0, 100)} »)`);
    verifie(await page.locator('.membre select[name="lieu"]').evaluateAll((l) => l.some((s) => s.selectedOptions[0]?.textContent === "Magasin Gabès seulement")), "la liste dit où il travaille");
  });

  await etape("un acheteur au téléphone : il choisit son magasin, et sait ce qu'il a", async () => {
    const [c, p] = await mobile("acheteur-magasins");
    const [v] = await lit(`variantes?select=id&boutique_id=eq.${SUD}&sku=eq.FC-4`);
    await p.goto(V, { waitUntil: "networkidle" });
    await p.evaluate((l) => {
      localStorage.setItem("skanecom.consentement-pub.quincaillerie-demo.v1", JSON.stringify({ choix: "refuse", le: "x" }));
      localStorage.setItem("skanecom.panier.quincaillerie-demo.v1", JSON.stringify({ version: 1, lignes: [l] }));
    }, { varianteId: v.id, produitSlug: "forets-metal-cobalt", sku: "FC-4", libelle: "4 mm", quantite: 2, prixMillimesAjout: 4500, ajouteLe: new Date().toISOString() });
    await p.goto(`${V}/commande`, { waitUntil: "networkidle" });
    await p.locator('label:has(input[name="mode-livraison"][value="retrait"])').tap();
    verifie(await attend(async () => await p.locator('input[name="magasin"]').count() === 2), "deux magasins à choisir");
    verifie(await p.locator('input[name="magasin"]:checked').count() === 0, "aucun n'est choisi à sa place");
    const choix = (await p.locator('label:has(input[name="magasin"])').allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
    verifie(choix.some((x) => /Gabès/.test(x) && /Prêt|heures|h\b/i.test(x)), `chacun dit quand ce sera prêt (${choix.map((x) => x.slice(0, 90)).join(" | ")})`);
    await capture(p, "vitrine-magasins-choix", true);
    await p.locator("input[type=tel]").fill("20 777 888");
    await p.locator('input[autocomplete="name"]').fill("Nadia Ferjani");
    await p.locator('label:has(input[name="magasin"])', { hasText: "Gabès" }).tap();
    await p.locator(".tunnel-conditions input").check();
    await p.locator(".tunnel-bouton").tap();
    await p.waitForURL(/merci/, { timeout: 20000 });
    await p.waitForLoadState("networkidle");
    verifie(/Magasin Gabès/.test(await texte(p.locator("main"))), "la page de fin dit où venir : Magasin Gabès");
    [{ numero: retrait }] = await lit(`commandes?select=numero&boutique_id=eq.${SUD}&contact_nom=eq.Nadia Ferjani&order=created_at.desc&limit=1`);
    await capture(p, "vitrine-magasins-merci", true);
    await c.close();
  });

  await etape("livrée à Gabès, elle part de Gabès ; l'équipe change de lieu, les pièces suivent", async () => {
    await page.goto(`${G}/commandes/nouvelle`, { waitUntil: "networkidle" });
    await clic(page, page.locator('label:has(input[name="canal"][value="telephone"])'));
    await clic(page, page.locator('input[type="search"].entree').first());
    await tape(page, "FC-4");
    await pause(400);
    await page.keyboard.press("Enter");
    await clic(page, page.locator('input[type="tel"]').first());
    await tape(page, "20 111 333");
    await pause(700);
    await page.locator('input[name="nom"]').fill("Bâtiplus SARL");
    await page.locator('input[name="ligne1"]').fill("Route de Matmata, km 2");
    await page.locator('input[name="ville"]').fill("Gabès");
    await page.locator('select[name="gouvernorat"]').selectOption("gabes");
    await attend(async () => /TND/.test(await texte(page.locator(".sc-total"))) && !/—/.test(await texte(page.locator(".sc-total"))));
    await envoie(page.getByRole("button", { name: /^\s*Enregistrer/ }).last());
    colis = decodeURIComponent(/commandes\/([^/?]+)/.exec(page.url())?.[1] ?? "");
    const bloc = page.locator(".bo-lieu");
    verifie(/Part de/.test(await texte(bloc)) && (await bloc.locator("select").evaluate((x) => x.selectedOptions[0]?.textContent ?? "")).startsWith("Magasin Gabès"),
      `${colis} part de Gabès, qui dessert Gabès`);
    verifie(/À prendre : Magasin Gabès/.test(await texte(page.locator(".bo-articles"))), "la fiche dit où prendre la pièce");
    await bloc.locator("select").selectOption({ index: 0 });
    await envoie(page.getByRole("button", { name: "Changer le lieu" }));
    verifie(/À prendre : Magasin Sfax/.test(await texte(page.locator(".bo-articles"))), `le lieu change, la pièce aussi (« ${(await ok()).slice(0, 80)} »)`);
    await page.locator(".bo-lieu select").selectOption({ index: 1 });
    await envoie(page.getByRole("button", { name: "Changer le lieu" }));
    verifie(/À prendre : Magasin Gabès/.test(await texte(page.locator(".bo-articles"))), "et revient à Gabès");
    await capture(page, "gestion-magasins-fiche", true);
  });

  await etape("le vendeur de Gabès, au téléphone : ses commandes, le comptoir, son stock", async () => {
    // Une commande de Sfax, pour vérifier qu'elle ne lui parvient pas.
    const [sfax] = await lit(`commandes?select=numero&boutique_id=eq.${SUD}&numero=neq.${encodeURIComponent(colis)}&lieu_id=eq.${(await lit(`lieux_stock?select=id&boutique_id=eq.${SUD}&nom=eq.${encodeURIComponent("Magasin Sfax")}`))[0].id}&limit=1`);
    const [c, p] = await mobile("vendeur-gabes");
    await connexion(p, qui.vendeur, true);
    await entre(p, "quincaillerie-demo");
    const onglets = (await p.locator(".app-onglets").innerText()).replace(/\s+/g, " ");
    verifie(/Commandes/.test(onglets) && /Vendre/.test(onglets) && /Stock/.test(onglets) && !/Réglages|Clients/.test(onglets), `ses onglets : ${onglets}`);
    await p.goto(`${G}?etape=toutes`, { waitUntil: "networkidle" });
    const numeros = await p.locator(".bo-numero").allInnerTexts();
    verifie(Boolean(retrait && colis) && numeros.includes(retrait) && numeros.includes(colis) && (!sfax || !numeros.includes(sfax.numero)), `il voit les commandes de Gabès, pas celles de Sfax (${numeros.join(", ")})`);
    verifie(await p.locator('nav[aria-label="Par lieu"]').count() === 0, "sans filtre de lieu : il n'en a qu'un");
    if (sfax) {
      await p.goto(`${G}/commandes/${encodeURIComponent(sfax.numero)}`, { waitUntil: "networkidle" });
      verifie(/n'est pas dans « Magasin Gabès »/.test(await texte(p.locator(".message-erreur"))), "l'adresse d'une commande de Sfax : renvoyé, en disant pourquoi");
    }
    await capture(p, "gestion-magasins-vendeur");
    await p.goto(`${G}/clients`, { waitUntil: "networkidle" });
    verifie(/« Clients » n'est pas ouvert à votre rôle \(Magasin\)/.test(await texte(p.locator(".avis-reserve"))), "le fichier clients ne lui est pas ouvert, l'écran le dit");
    // Le comptoir : l'écran s'ouvre dessus, dans son magasin.
    await p.goto(`${G}/commandes/nouvelle`, { waitUntil: "networkidle" });
    verifie(await p.locator('input[name="canal"][value="magasin"]').isChecked() && (await p.locator('select[name="lieu"]').evaluate((x) => x.selectedOptions[0]?.textContent)) === "Magasin Gabès",
      "la saisie s'ouvre au magasin, « Vendue à Magasin Gabès »");
    const cherche = p.locator('input[type="search"].entree').first();
    await cherche.fill("GNT-9");
    await pause(400);
    verifie(/à Magasin Sfax/.test(await texte(p.locator(".sc-resultat").first())), `des gants qui ne sont qu'à Sfax : la recherche le dit (${(await texte(p.locator(".sc-resultat").first())).slice(0, 120)})`);
    await p.keyboard.press("Enter");
    verifie(await attend(async () => /n'est pas à Magasin Gabès/.test(await texte(p.locator(".sc-pas-ici")))) && await p.getByRole("button", { name: /^\s*(Encaisser|Enregistrer)/ }).last().isDisabled(),
      "au comptoir de Gabès, ils ne se vendent pas (alpha, Mourad N049)");
    await capture(p, "gestion-magasins-pas-ici", true);
    await p.locator(".sc-ligne .sc-retirer").first().click();
    await cherche.fill("FC-4");
    await pause(400);
    await p.keyboard.press("Enter");
    await attend(async () => !(await p.getByRole("button", { name: /^\s*(Encaisser|Enregistrer)/ }).last().isDisabled()));
    await capture(p, "gestion-magasins-comptoir", true);
    await t.envoie(p, p.getByRole("button", { name: /^\s*(Encaisser|Enregistrer)/ }).last());
    verifie(/fait=comptoir/.test(p.url()) && /Magasin Gabès/.test(await texte(p.locator(".bo-lieu"))), "la vente est enregistrée, partie de Gabès");
    const vente = decodeURIComponent(/commandes\/([^/?]+)/.exec(p.url())?.[1] ?? "");
    const [passage] = await lit(`commandes?select=contact_nom,contact_telephone,client_id&boutique_id=eq.${SUD}&numero=eq.${encodeURIComponent(vente)}`);
    verifie(passage?.contact_nom === "Client comptoir" && !passage.contact_telephone && passage.client_id === null, "sans nom ni numéro : « Client comptoir », aucune fiche client (N048)");
    await p.goto(`${G}/commandes/${encodeURIComponent(vente)}/recu`, { waitUntil: "networkidle" });
    verifie(/Payé au comptoir en espèces le/.test(await texte(p.locator(".rcu-paiement"))), "son reçu : payé au comptoir");
    verifie(/Magasin Gabès : Avenue Farhat Hached, n° 12, Gabès/.test(await texte(p.locator(".rcu-vendeur"))), "et il porte l'adresse de Gabès, là où la vente s'est faite (alpha, Mourad N074)");
    // Il revient : sa pièce se change, mais il faut l'attendre. Un numéro, ou « il n'en donne pas » (alpha, Mourad N104).
    await p.goto(`${G}/commandes/${encodeURIComponent(vente)}#echange`, { waitUntil: "networkidle" });
    const ech = p.locator("#echange");
    await ech.getByLabel("Pourquoi").selectOption("erreur");
    await ech.getByRole("button", { name: /^La même, neuve/ }).first().click();
    await ech.locator("label", { hasText: "À retirer au magasin" }).click();
    await pause(900);
    await ech.getByRole("button", { name: "Enregistrer l'échange" }).click();
    verifie(/Dites à quel nom garder la pièce/.test(await texte(ech.locator("[role=alert]"))) && /Il n'a laissé aucun numéro/.test(await texte(ech)), "un échange à retirer, pour un client sans nom ni numéro : l'écran les demande");
    await ech.locator(".bo-echange-qui").scrollIntoViewIfNeeded();
    await capture(p, "gestion-magasins-echange-numero");
    await ech.getByLabel(/Il n'en donne pas/).check();
    await ech.getByRole("button", { name: "Enregistrer l'échange" }).click();
    await p.waitForURL(/fait=echange/, { timeout: 15000 });
    await p.waitForLoadState("networkidle");
    const garde = decodeURIComponent(/commandes\/([^/?]+)/.exec(p.url())?.[1] ?? "");
    await t.envoie(p, p.getByRole("button", { name: "Prête au retrait" }));
    await p.goto(`${G}/commandes/${encodeURIComponent(garde)}`, { waitUntil: "networkidle" });
    const personne = p.locator(".bo-prevenir");
    verifie(/Personne à prévenir : il n'a pas laissé de numéro/.test(await texte(personne)) && await p.locator('a[href="tel:"]').count() === 0, "prête : personne à prévenir, et plus de bouton « Appeler » qui n'appelle personne");
    await capture(p, "gestion-magasins-sans-numero", true);
    await personne.getByRole("link", { name: "ajoutez-le" }).click();
    const son = p.locator("form#contact");
    await son.getByLabel("Nom du client").fill("Sana Mrad");
    await son.getByLabel("Son téléphone").fill("22 333 444");
    await son.getByRole("button", { name: "Enregistrer" }).click();
    await p.waitForURL(/fait=numero/, { timeout: 10000 });
    await p.waitForLoadState("networkidle");
    verifie(/Prévenir Sana : sa commande est prête/.test(await texte(p.locator(".bo-prevenir"))) && await p.locator('a[href="tel:+21622333444"]').count() >= 1, "il repasse et le laisse : le vendeur l'ajoute, et peut l'appeler");
    await p.goto(`${G}/stock`, { waitUntil: "networkidle" });
    verifie(/Stock de Magasin Gabès/.test(await texte(p.locator("h1"))) && /En stock à Magasin Gabès/.test(await texte(p.locator("main"))), "le stock qu'il lit est celui de Gabès (N047)");
    // Il lit le stock de Sfax ; il ne bouge que le sien.
    const [v] = await lit(`variantes?select=id,produit_id&boutique_id=eq.${SUD}&sku=eq.FC-4`);
    await p.goto(`${G}/produits/${v.produit_id}`, { waitUntil: "networkidle" });
    await onglet(p, "Prix et stock");
    const premiere = p.locator(`#var-${v.id}, .var`).first();
    verifie(/Magasin Sfax \d+/.test(await texte(premiere.locator(".var-lieux"))), `« on l'a à Sfax » : ${await texte(premiere.locator(".var-lieux"))}`);
    verifie(JSON.stringify(await premiere.locator('select[name="lieu"] option').allTextContents()) === JSON.stringify(["Magasin Gabès"]), "un mouvement de stock : son magasin, et lui seul");
    // Le retrait : prêt, puis remis.
    await p.goto(`${G}/commandes/${encodeURIComponent(retrait)}`, { waitUntil: "networkidle" });
    verifie(/Magasin Gabès/.test(await texte(p.locator("main"))) && await p.getByRole("button", { name: /^\s*Confirmée/ }).count() === 0, "la commande à retirer chez lui ; il ne la confirme pas à la place des appels");
    await change(`commandes?boutique_id=eq.${SUD}&numero=eq.${encodeURIComponent(retrait)}`, { statut: "confirmee" }); // (l'appel a confirmé)
    await p.reload({ waitUntil: "networkidle" });
    await t.envoie(p, p.getByRole("button", { name: "Prête au retrait" }));
    await t.envoie(p, p.getByRole("button", { name: "Retirée et payée au comptoir" }));
    await p.goto(`${G}/commandes/${encodeURIComponent(retrait)}/recu`, { waitUntil: "networkidle" });
    verifie(/Payé au retrait en espèces le/.test(await texte(p.locator(".rcu-paiement"))), "le reçu d'un retrait : « Payé au retrait », pas « en ligne » (N054)");
    verifie((await lit(`commandes?select=statut&boutique_id=eq.${SUD}&numero=eq.${encodeURIComponent(retrait)}`))[0].statut === "livree", "confirmée, il la prépare, puis la remet au client");
    await c.close();
  });

  await etape("des gants promis à Gabès, rangés à Sfax : envoyés, reçus, puis prête", async () => {
    const [v] = await lit(`variantes?select=id,stock&boutique_id=eq.${SUD}&sku=eq.GNT-9`);
    const surEtagere = async () => (await lit(`stock_lieux?select=quantite&boutique_id=eq.${SUD}&variante_id=eq.${v.id}`)).reduce((s, x) => s + x.quantite, 0);
    const depart = await surEtagere();
    await page.goto(`${G}/commandes/nouvelle`, { waitUntil: "networkidle" });
    await clic(page, page.locator('label:has(input[name="canal"][value="telephone"])'));
    await clic(page, page.locator('input[type="search"].entree').first());
    await tape(page, "GNT-9");
    await pause(400);
    await page.keyboard.press("Enter");
    await clic(page, page.locator('input[type="tel"]').first());
    await tape(page, "20 555 777");
    await pause(700);
    await page.locator('input[name="nom"]').fill("Karim Trabelsi");
    await clic(page, page.locator('label', { hasText: "Retrait plus tard" }));
    await clic(page, page.locator('label:has(input[name="magasin"])', { hasText: "Gabès" }));
    await attend(async () => !(await page.getByRole("button", { name: /^\s*Enregistrer/ }).last().isDisabled()));
    await envoie(page.getByRole("button", { name: /^\s*Enregistrer/ }).last());
    promise = decodeURIComponent(/commandes\/([^/?]+)/.exec(page.url())?.[1] ?? "");
    verifie(/Tout n.est pas encore là : 1 pièce à Magasin Sfax/.test(await texte(page.locator(".bo-attend"))) && await page.getByRole("button", { name: "Prête au retrait" }).isDisabled(), `${promise} : « Prête » attend, et dit pourquoi (alpha, Mourad N051)`);
    await capture(page, "gestion-magasins-attend", true);
    await page.goto(`${G}?etape=a_preparer`, { waitUntil: "networkidle" });
    verifie(/pièces? à envoyer à Magasin Gabès/.test(await texte(page.locator(".bo-envois"))) && /Attend 1 pièce à Magasin Sfax/.test(await texte(page.locator("main"))), "la liste des commandes le rappelle");
    await clic(page, page.getByRole("link", { name: "Ouvrir « Entre magasins »" }));
    await page.waitForURL(/stock\/envois/);
    await page.waitForLoadState("networkidle");
    await capture(page, "gestion-magasins-envois", true);
    await envoie(page.getByRole("button", { name: "C'est envoyé à Magasin Gabès" }));
    verifie(/en route vers Magasin Gabès/.test(await ok()), `à Sfax : « ${await ok()} »`);
    // À Gabès, au téléphone : le vendeur reçoit.
    const [c, p] = await mobile("vendeur-reception");
    await connexion(p, qui.vendeur, true);
    await entre(p, "quincaillerie-demo");
    await p.goto(`${G}/aujourdhui`, { waitUntil: "networkidle" });
    verifie(/Pièces? en route entre magasins/.test(await texte(p.locator("main"))), "« Aujourd'hui » lui dit ce qui arrive");
    await p.goto(`${G}/stock/envois`, { waitUntil: "networkidle" });
    await capture(p, "gestion-magasins-envois-mobile", true);
    verifie(await p.getByRole("button", { name: /C'est envoyé/ }).count() === 0, "il n'envoie pas à la place de Sfax");
    await t.envoie(p, p.getByRole("button", { name: "C'est arrivé à Magasin Gabès" }));
    verifie((await ok(p)).includes(promise), `à Gabès : « ${await ok(p)} »`);
    await p.goto(`${G}/commandes/${encodeURIComponent(promise)}`, { waitUntil: "networkidle" });
    verifie(await p.locator(".bo-attend").count() === 0 && await p.getByRole("button", { name: "Prête au retrait" }).isEnabled(), "tout est là : elle peut être prête");
    verifie(await surEtagere() === depart - 1, `au total, une pièce de moins à vendre, celle de la commande (${depart} → ${await surEtagere()})`);
    await t.envoie(p, p.getByRole("button", { name: "Prête au retrait" }));
    await t.envoie(p, p.getByRole("button", { name: "Retirée et payée au comptoir" }));
    verifie(await surEtagere() === depart - 1, "retirée : plus rien ne bouge");
    await c.close();
  });

  await etape("la comptable : les commandes et l'argent de chaque magasin, rien d'autre", async () => {
    const c = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
    const p = await c.newPage();
    t.espion(p, "comptable-magasins", (url) => /\/reglages/.test(url));
    await connexion(p, qui.comptable);
    await entre(p, "quincaillerie-demo");
    const menu = (await p.locator(".app-cote .app-nav a").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
    verifie(["Commandes", "Tableau de bord", "Encaissements"].every((x) => menu.some((m) => m.startsWith(x))) && !menu.some((m) => /Catalogue|Stock|Clients|Réglages|Éditeur|Équipe/.test(m)), `son menu : ${menu.join(", ")}`);
    await p.goto(`${G}/reglages`, { waitUntil: "networkidle" });
    verifie(/« Réglages » n'est pas ouvert à votre rôle \(Comptabilité\)/.test(await texte(p.locator(".avis-reserve"))), "les réglages : réservés, l'écran le dit");
    await p.goto(`${G}/tableau`, { waitUntil: "networkidle" });
    verifie(/Magasin Gabès \d+ \d+ [1-9]/.test(await texte(p.locator(".tb-lieux").first())), `les magasins côte à côte (${(await texte(p.locator(".tb-lieux").first())).slice(0, 160)})`);
    await capture(p, "gestion-magasins-tableau");
    await clic(p, p.locator('nav[aria-label="Par lieu"] a', { hasText: "Magasin Gabès" }));
    await p.waitForURL(/lieu=/);
    await p.waitForLoadState("networkidle");
    verifie(await p.locator('nav[aria-label="Par lieu"] a[aria-pressed="true"]').innerText().then((x) => x.includes("Magasin Gabès")) && await p.locator("#tb-lieux").count() === 0, "un seul magasin : ses chiffres");
    await p.goto(`${G}/encaissements`, { waitUntil: "networkidle" });
    const gabes = await texte(p.locator(".ec-caisse", { hasText: "Magasin Gabès" }));
    verifie(/Les caisses des magasins/.test(await p.locator("main").innerText()) && /À trouver en espèces ce soir [1-9]/.test(gabes), `une caisse par magasin, ce qu'on doit y trouver ce soir (${gabes.slice(0, 160)})`);
    await capture(p, "gestion-magasins-encaissements", true);
    const csv = await p.evaluate(async (u) => (await fetch(u)).text(), `${G}/export/commandes`);
    verifie(csv.split("\r\n")[0].endsWith(";Lieu") && csv.includes(";Magasin Gabès"), "elle exporte les commandes, avec leur lieu");
    verifie(csv.includes(";HT à 7 %;TVA 7 %;") && csv.includes(";Payée au comptoir;") && csv.includes(";Vendue au comptoir;"), "avec la TVA de chaque taux, et les mots du comptoir (N053)");
    // La TVA du mois : l'écran et le fichier disent le même total.
    await clic(p, p.getByRole("link", { name: "TVA du mois" }));
    await p.waitForURL(/encaissements\/tva/);
    await p.waitForLoadState("networkidle");
    const enMillimes = (x) => Number(x.replace(/[^\d,-]/g, "").replace(",", ""));
    const total = (await p.locator(".tva-table tfoot td").allInnerTexts()).map(enMillimes);
    const detail = (await p.evaluate(async (u) => (await fetch(u)).text(), await p.getByRole("link", { name: /Le détail/ }).getAttribute("href"))).replace(/^\uFEFF/, "").trim().split("\r\n").map((l) => l.split(";"));
    const colonne = (titre) => { const i = detail[0].indexOf(titre); return detail.slice(1).reduce((s, l) => s + (l[i] ? enMillimes(l[i]) : 0), 0); };
    verifie(total.length === 3 && total[2] > 0 && total[0] + total[1] === total[2] && colonne("HT") === total[0] && colonne("Montant de TVA") === total[1],
      `à déclarer : ${total.join(" + ")} millimes (HT, TVA, TTC), la somme du fichier au millime`);
    await clic(p, p.locator(".tva-calcul > summary"));
    await capture(p, "gestion-magasins-tva", true);
    const [cm, pm] = await mobile("comptable-tva");
    await connexion(pm, qui.comptable, true);
    await entre(pm, "quincaillerie-demo");
    await pm.goto(`${G}/encaissements/tva`, { waitUntil: "networkidle" });
    verifie(await pm.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "au téléphone, le tableau tient dans la largeur");
    await capture(pm, "gestion-magasins-tva-mobile", true);
    // La caisse du mois, magasin par magasin, jour par jour : l'écran et le fichier disent la même chose (alpha, Mourad N093).
    await p.goto(`${G}/encaissements`, { waitUntil: "networkidle" });
    await clic(p, p.getByRole("link", { name: "Le mois, jour par jour" }));
    await p.waitForURL(/encaissements\/caisse/);
    await p.waitForLoadState("networkidle");
    const deGabes = p.locator("section", { has: p.locator("h2", { hasText: "Magasin Gabès" }) });
    const mois = enMillimes(await deGabes.locator(".cm-table tfoot td").first().innerText());
    const jours = (await deGabes.locator(".cm-table tbody tr td:first-of-type").allInnerTexts()).map(enMillimes);
    const caisse = (await p.evaluate(async (u) => (await fetch(u)).text(), await p.getByRole("link", { name: "Dans un tableur" }).getAttribute("href"))).replace(/^\uFEFF/, "").trim().split("\r\n").map((l) => l.split(";"));
    const [ou, dedans] = [caisse[0].indexOf("Magasin"), caisse[0].indexOf("Espèces dans la caisse")];
    verifie(jours.length > 0 && jours.reduce((a, b) => a + b, 0) === mois && caisse.slice(1).filter((l) => l[ou] === "Magasin Gabès").reduce((a, l) => a + enMillimes(l[dedans]), 0) === mois,
      `la caisse de Gabès ce mois-ci : ${mois} millimes en espèces, la somme de ses jours et celle du fichier`);
    await capture(p, "gestion-caisse-du-mois", true);
    await pm.goto(p.url(), { waitUntil: "networkidle" });
    verifie(await pm.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "au téléphone, la caisse du mois tient dans la largeur");
    await capture(pm, "gestion-caisse-du-mois-mobile", true);
    await cm.close();
    verifie((await litBrut(c, "/gestion/quincaillerie-demo/export/clients")) !== 200, "pas le fichier clients");
    await c.close();
  });

  await etape("une commande de Gabès servie par Sfax ; la marchandise arrive à Gabès : « Tout prendre ici »", async () => {
    await page.goto(`${G}/commandes/nouvelle`, { waitUntil: "networkidle" });
    await clic(page, page.locator('label:has(input[name="canal"][value="telephone"])'));
    await clic(page, page.locator('input[type="search"].entree').first());
    await tape(page, "GNT-9");
    await pause(400);
    await page.keyboard.press("Enter");
    await clic(page, page.locator('input[type="tel"]').first());
    await tape(page, "20 111 444");
    await pause(700);
    await page.locator('input[name="nom"]').fill("Walid Ben Salem");
    await page.locator('input[name="ligne1"]').fill("Rue de Sfax, n° 8");
    await page.locator('input[name="ville"]').fill("Gabès");
    await page.locator('select[name="gouvernorat"]').selectOption("gabes");
    await attend(async () => /TND/.test(await texte(page.locator(".sc-total"))) && !/—/.test(await texte(page.locator(".sc-total"))));
    await envoie(page.getByRole("button", { name: /^\s*Enregistrer/ }).last());
    servie = decodeURIComponent(/commandes\/([^/?]+)/.exec(page.url())?.[1] ?? "");
    if (!(await page.locator(".bo-lieu select").first().evaluate((x) => x.selectedOptions[0]?.textContent ?? "")).startsWith("Magasin Gabès")) {
      await page.locator(".bo-lieu select").selectOption({ index: 1 });
      await envoie(page.getByRole("button", { name: "Changer le lieu" }));
    }
    verifie(/À prendre : Magasin Sfax/.test(await texte(page.locator(".bo-articles"))) && await page.getByRole("button", { name: "Tout prendre ici" }).count() === 0,
      `${servie} part de Gabès, ses gants se prennent à Sfax : rien à prendre ici`);
    const lieuSfax = (await lit(`lieux_stock?select=id&boutique_id=eq.${SUD}&nom=eq.${encodeURIComponent("Magasin Sfax")}`))[0].id;
    await page.goto(`${G}/stock/transfert?de=${lieuSfax}`, { waitUntil: "networkidle" });
    await clic(page, page.locator('.tr-case[title="GNT-9"] input'));
    await tape(page, "5");
    await page.locator('select[name="vers"]').selectOption({ label: "Magasin Gabès" });
    await envoie(page.getByRole("button", { name: /^Transférer 5 pièces/ }));
    await page.goto(`${G}/commandes/${servie}`, { waitUntil: "networkidle" });
    verifie(/devait venir d'ailleurs : elle est maintenant ici aussi/.test(await texte(page.locator(".bo-lieu"))), "des gants arrivent à Gabès : la fiche le dit");
    await capture(page, "gestion-magasins-tout-prendre");
    await envoie(page.getByRole("button", { name: "Tout prendre ici" }));
    verifie(/À prendre : Magasin Gabès/.test(await texte(page.locator(".bo-articles"))) && /Tout pris à Magasin Gabès/.test(await texte(page.locator("main"))), `d'un geste, tout se prend à Gabès (« ${(await ok()).slice(0, 80)} »)`);
  });

  await etape("le journal du stock dit le lieu ; retour à un seul stock : plus rien n'en parle", async () => {
    await page.goto(`${G}/stock/journal`, { waitUntil: "networkidle" });
    verifie((await page.locator(".jr-lieu").allInnerTexts()).some((x) => x.includes("Magasin Gabès")), "une colonne pour le lieu de chaque mouvement");
    await capture(page, "gestion-magasins-journal");
    // Une facture faite avant la livraison : la TVA du mois la nomme, sans la compter (alpha, Nadia N110).
    const identite = { "legal.raison_sociale": "Quincaillerie d'essai SARL", "legal.adresse": "Route de Gabès, Sfax", "legal.matricule_fiscal": "0000000A/A/M/000", "catalogue.tva_defaut": "19" };
    const deja = await lit(`reglages?select=cle,valeur&boutique_id=eq.${SUD}&cle=in.(${Object.keys(identite).map((x) => `"${x}"`).join(",")})`);
    for (const [c, v] of Object.entries(identite)) await regle(c, v);
    await page.goto(`${G}/commandes/${encodeURIComponent(colis)}`, { waitUntil: "networkidle" });
    await clic(page, page.locator("#facture").getByRole("button", { name: "Faire la facture" }).first());
    await envoie(page.locator("#facture-faire").getByRole("button", { name: "Faire la facture" }));
    const faite = new URL(page.url()).pathname.split("/").pop();
    await page.goto(`${G}/encaissements/tva`, { waitUntil: "networkidle" });
    const hors = await texte(page.locator("#hors-du-mois"));
    verifie(hors.includes(`Facture ${faite}`) && hors.includes("de TVA") && /pas encore livré/.test(hors) && /votre comptable/.test(hors), `la TVA du mois dit ce qui est facturé et pas compté (${hors.slice(0, 200)})`);
    await capture(page, "gestion-tva-facture-pas-comptee", true);
    for (const c of Object.keys(identite)) {
      const ancien = deja.find((x) => x.cle === c);
      if (ancien) await regle(c, ancien.valeur);
      else await fetch(`${SUPA}/rest/v1/reglages?boutique_id=eq.${SUD}&cle=eq.${c}`, { method: "DELETE", headers: entetes });
    }
    // Les commandes de ce passage sont rangées (annulées à l'écran par l'équipe, d'ordinaire), et les deux personnes s'en vont.
    for (const n of [colis, servie]) if (n) await change(`commandes?boutique_id=eq.${SUD}&numero=eq.${encodeURIComponent(n)}`, { statut: "annulee", motif_annulation: "Fin du parcours" });
    await page.goto(`${G}/equipe`, { waitUntil: "networkidle" });
    for (const libelle of ["Magasin", "Comptabilité"]) {
      const m = page.locator(".membre:not(.membre-inactif)").filter({ has: page.locator('select[name="role"]') });
      const n = await m.evaluateAll((l, nom) => l.findIndex((x) => x.querySelector('select[name="role"]').selectedOptions[0]?.textContent === nom), libelle);
      if (n < 0) continue;
      await clic(page, m.nth(n).getByRole("button", { name: "Retirer l'accès" }));
      await envoie(page.getByRole("button", { name: "Oui, retirer l'accès" }).locator("visible=true").first());
      verifie(/n'a plus accès/.test(await ok()), `« ${libelle} » : l'accès est retiré`);
    }
    for (const c of Object.keys(REGLAGES)) {
      const ancien = avant.find((x) => x.cle === c);
      if (ancien) await regle(c, ancien.valeur);
      else await fetch(`${SUPA}/rest/v1/reglages?boutique_id=eq.${SUD}&cle=eq.${c}`, { method: "DELETE", headers: entetes });
    }
    await regle("stock.lieux", false);
    for (const x of tauxAvant) await change(`produits?id=eq.${x.id}`, { tva: x.tva });
    await page.goto(`${G}/stock`, { waitUntil: "networkidle" });
    verifie(!/Entre magasins/.test(await texte(page.locator("main"))), "un seul stock : plus d'onglet « Entre magasins »");
    await page.goto(`${G}?etape=toutes`, { waitUntil: "networkidle" });
    verifie(await page.locator('nav[aria-label="Par lieu"]').count() === 0, "un seul stock : la liste ne parle plus de lieux");
  });
  await ctx.close();
}

/* ===========================================================================
   13. Être prévenu sur son téléphone, l'application fermée (…_notifications)
   =========================================================================== */
if (section("13")) {
  console.log("\n== 13. Le téléphone de la gérante sonne ==");
  const { appareilDEssai } = await import("./appareil.mjs");
  const telephone = appareilDEssai(process.env.NEXT_PUBLIC_SUPABASE_URL);
  // (« allow » : la mesure de couverture coupe les service workers, et sans eux rien ne sonne)
  const ctx = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR", serviceWorkers: "allow" });
  await telephone.prete(ctx);
  const page = await ctx.newPage();
  t.espion(page, "prevenue");
  const carte = page.locator("#prevenir");
  const dit = async () => (await carte.innerText()).replace(/\s+/g, " ");
  const recues = async (n) => { for (let i = 0; i < 40; i++) { const l = await telephone.recues(); if (l.length >= n) return l; await pause(250); } return telephone.recues(); };
  const V = t.adresse("studio.localhost");
  // Une visiteuse écrit à l'atelier, par le formulaire de sa vitrine.
  const ecrit = async (message) => {
    const c = await navigateur.newContext({ viewport: { width: 1280, height: 900 }, locale: "fr-FR" });
    const v = await c.newPage();
    t.espion(v, "visiteuse-contact");
    await v.goto(`${V}/contact`, { waitUntil: "networkidle" });
    const f = v.locator(".fc-formulaire").first();
    await f.locator("[name=nom]").fill("Leïla Trabelsi");
    await f.locator("[name=telephone]").fill("20111222");
    await f.locator("[name=message]").fill(message);
    await pause(2200);
    await f.locator("button[type=submit]").click();
    await v.locator(".fc-merci").waitFor({ timeout: 10000 });
    await c.close();
  };

  await etape("« Mon compte » : l'allumer d'un appui, s'envoyer un essai", async () => {
    await sansDoubleAuthentification("gerant@atelier-ocre.test");
    await connexion(page, "gerant@atelier-ocre.test", true);
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    await page.locator("#code").tap();
    await tape(page, totp((await page.locator("[data-secret-totp]").textContent()).trim()));
    await page.keyboard.press("Enter");
    await entre(page, "atelier-ocre");
    await page.goto(`${C}/gestion/atelier-ocre/compte`, { waitUntil: "networkidle" });
    verifie((await dit()).includes("un message de la vitrine"), `la carte dit de quoi l'on sera prévenu (« ${(await dit()).slice(0, 150)} »)`);
    await carte.getByRole("button", { name: "Me prévenir ici" }).tap();
    await carte.locator(".message-succes").waitFor({ timeout: 10000 });
    verifie((await dit()).includes("Allumé ici"), "un appui : allumé sur cet appareil");
    await capture(page, "gestion-prevenir-allume");
    await carte.getByRole("button", { name: "M'envoyer un essai" }).tap();
    const [essai] = await recues(1);
    verifie(essai?.titre === "C'est branché" && essai.signee, `l'essai arrive, chiffré et signé (« ${essai?.titre} · ${essai?.texte} »)`);
    verifie(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "rien ne déborde à 390 px");
  });

  await etape("un message sur la vitrine : le téléphone sonne, sans rien de personnel", async () => {
    await ecrit("Faites-vous des cuisines sur mesure ?");
    const l = await recues(2);
    const n = l[l.length - 1];
    verifie(l.length === 2 && n.titre === "Un message sur la vitrine" && n.chemin === "/gestion/atelier-ocre/demandes", `la notification mène à la demande (« ${n.titre} · ${n.texte} » → ${n.chemin})`);
    verifie(!/Leïla|20111222|cuisines/.test(JSON.stringify(n)), "ni nom, ni numéro, ni message : l'écran verrouillé se lit par-dessus l'épaule");
  });

  await etape("éteint : plus rien n'arrive", async () => {
    await page.goto(`${C}/gestion/atelier-ocre/compte`, { waitUntil: "networkidle" });
    // L'abonnement prêté ne survit pas au rechargement : la carte montre l'appareil dans « vos autres appareils ».
    await carte.getByRole("button", { name: /^(Retirer|Éteindre)/ }).first().tap();
    await carte.locator(".message-succes").waitFor({ timeout: 10000 });
    verifie((await dit()).includes("Me prévenir ici"), "retiré : la carte propose de nouveau de l'allumer");
    await ecrit("Et des bibliothèques ?");
    await pause(1500);
    verifie((await telephone.recues()).length === 2, "un autre message : le téléphone ne sonne plus");
  });
  await ctx.close();
}

/* ===========================================================================
   14. Le client joignable par téléphone seulement, et le colis qui tarde
       (…_messages_en_plus, …_au_moment_d_appeler ; alpha, clients N063, N071, N078)
   =========================================================================== */
if (section("14")) {
  console.log("\n== 14. Sans e-mail ni SMS : le message tout prêt, au moment du geste ==");
  const SELMA = "00000000-0000-4000-8000-000000000003";
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const entetes = { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json", prefer: "return=representation" };
  const rest = async (chemin, method = "GET", corps) => {
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${chemin}`, { method, headers: entetes, body: corps ? JSON.stringify(corps) : undefined });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${method} ${chemin} : ${JSON.stringify(j)}`);
    return j;
  };
  const jours = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
  const plat = async (l) => (await l.innerText()).replace(/\s+/g, " ").trim();
  const ctx = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  t.espion(page, "message-pret");
  const tel = await navigateur.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
  const debut = Date.now().toString().slice(-5);
  const N = { appel: `SEL-T${debut}-1`, parti: `SEL-T${debut}-2`, tarde: `SEL-T${debut}-3` };
  const va = (n) => page.goto(`${C}/gestion/maison-selma/commandes/${n}`, { waitUntil: "networkidle" });
  const pret = () => page.locator(".bo-prevenir").first();
  const regardeAuTelephone = async (chemin, nom, ancre) => {
    await tel.clearCookies(); await tel.addCookies(await ctx.cookies());
    const m = await tel.newPage();
    await m.goto(`${C}${chemin}`, { waitUntil: "networkidle" });
    await m.locator(ancre).first().scrollIntoViewIfNeeded();
    verifie(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${nom} : rien ne déborde à 390 px`);
    await capture(m, `gestion-${nom}-tel`);
    const vu = await plat(m.locator(ancre).first());
    await m.close();
    return vu;
  };

  await etape("trois commandes d'une cliente sans e-mail, et la gérante entre", async () => {
    const [v] = await rest(`variantes?select=id,prix_millimes,produits!inner(nom_fr,slug)&boutique_id=eq.${SELMA}&produits.slug=eq.robe-longue-boheme&limit=1`);
    const prix = v.prix_millimes;
    await rest(`reglages?on_conflict=boutique_id,cle`, "POST", [{ boutique_id: SELMA, cle: "livraison.delai_ailleurs", valeur: "2-4" }]);
    for (const [numero, x] of [[N.appel, { statut: "recue", created_at: jours(1) }], [N.parti, { statut: "expediee", created_at: jours(2), expediee_at: jours(0) }],
      [N.tarde, { statut: "expediee", created_at: jours(21), expediee_at: jours(20) }]]) {
      const [c] = await rest("commandes", "POST", { boutique_id: SELMA, numero, contact_nom: "Moncef Ayari", contact_telephone: "+21620318745", livraison_ligne1: "27 rue Ibn El Jazzar", livraison_ville: "Sousse",
        livraison_gouvernorat: "sousse", sous_total_millimes: prix + 10000, frais_livraison_millimes: 7000, total_millimes: prix + 17000, transporteur: x.statut === "expediee" ? "Aramex" : null, ...x });
      await rest("commande_lignes", "POST", { boutique_id: SELMA, commande_id: c.id, variante_id: x.statut === "recue" ? v.id : null, produit_nom: v.produits.nom_fr, prix_unitaire_millimes: prix + 10000, quantite: 1, total_ligne_millimes: prix + 10000 });
    }
    await sansDoubleAuthentification("gerant@selma.test");
    await connexion(page, "gerant@selma.test");
    await page.waitForURL(/double-authentification/, { timeout: 15000 });
    const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
    await clic(page, page.locator("#code"));
    await tape(page, totp(secret));
    await page.keyboard.press("Enter");
    await entre(page, "maison-selma");
  });

  await etape("avant d'appeler : l'article a baissé depuis la commande", async () => {
    await va(N.appel);
    const note = await plat(page.locator("#prix-du-jour"));
    verifie(/Moins cher aujourd'hui/.test(note) && /sur le site, .+ dans cette commande/.test(note) && note.includes("La commande garde son prix"), `« ${note} »`);
    await capture(page, "gestion-prix-du-jour");
    await regardeAuTelephone(`/gestion/maison-selma/commandes/${N.appel}`, "prix-du-jour", "#prix-du-jour");
  });

  await etape("il ne décroche pas : un mot écrit, tout prêt, au téléphone par SMS", async () => {
    await t.envoie(page, page.getByRole("button", { name: "Injoignable" }));
    await page.waitForURL(/fait=appel-injoignable/);
    const dit = await plat(pret());
    verifie(dit.includes("vous l'avez appelé sans le joindre"), `« ${dit.slice(0, 220)}… »`);
    verifie(await pret().locator(".bo-sms").count() === 1 && !(await pret().locator(".bo-sms").isVisible()), "« Par SMS » : à la souris, le bouton s'efface");
    await capture(page, "gestion-appel-manque");
    const m = await regardeAuTelephone(`/gestion/maison-selma/commandes/${N.appel}`, "appel-manque", ".bo-prevenir");
    verifie(m.includes("Par SMS"), "au téléphone, « Par SMS » ouvre le message écrit");
  });

  await etape("le colis parti : quand il arrive, et ce qu'il doit", async () => {
    await va(N.parti);
    verifie((await plat(pret())).includes("son colis est parti"), `« ${(await plat(pret())).slice(0, 260)}… »`);
    await capture(page, "gestion-parti");
    await regardeAuTelephone(`/gestion/maison-selma/commandes/${N.parti}`, "parti", ".bo-prevenir");
    await t.envoie(page, pret().getByRole("button", { name: "prévenu sur WhatsApp" }));
    verifie(/client prévenu sur WhatsApp/.test(await plat(pret())), "prévenu : c'est retenu, avec qui et quand");
  });

  await etape("le colis qui tarde, puis revenu : ce qu'il faut lui dire", async () => {
    await va(N.tarde);
    const dit = await plat(pret());
    verifie(dit.includes("son colis est en retard"), `« ${dit.slice(0, 260)}… »`);
    await capture(page, "gestion-retard");
    await regardeAuTelephone(`/gestion/maison-selma/commandes/${N.tarde}`, "retard", ".bo-prevenir");
    await clic(page, page.locator("summary", { hasText: "Refusée à la livraison" }));
    await clic(page, page.getByLabel("Client injoignable à la livraison"));
    await t.envoie(page, page.getByRole("button", { name: "Enregistrer le refus" }));
    await page.waitForURL(/fait=refuser/);
    verifie((await plat(pret())).includes("son colis n'a pas été livré"), `« ${(await plat(pret())).slice(0, 260)}… »`);
    await capture(page, "gestion-non-livree");
  });

  await etape("ce que le client en lit : pourquoi, et à qui parler", async () => {
    const vitrine = await ctx.newPage();
    await vitrine.goto(`${t.adresse("mode.localhost")}/suivi`, { waitUntil: "networkidle" });
    await vitrine.locator("#suivi-numero").fill(N.tarde);
    await vitrine.locator("#suivi-telephone").fill("20 318 745");
    await vitrine.locator("#suivi-telephone").press("Enter");
    const carte = vitrine.locator(".suivi-resultat");
    await carte.waitFor({ timeout: 8000 });
    const lu = await plat(carte);
    verifie(lu.includes("Le livreur n'a pas pu vous joindre") && lu.includes("Laisser un message à la boutique"), `« ${lu.slice(0, 260)}… »`);
    await capture(vitrine, "gestion-non-livree-client");
    await vitrine.close();
  });

  await etape("le client n'en veut plus : l'équipe le lit dès le matin, la commande attend son geste", async () => {
    const [c] = await rest(`commandes?boutique_id=eq.${SELMA}&numero=eq.${N.parti}&select=id`);
    await rest("commande_demandes", "POST", { boutique_id: SELMA, commande_id: c.id, genre: "plus_voulue", voie: "suivi", message: "J'ai trop attendu." });
    await page.goto(`${C}/gestion/maison-selma/aujourdhui`, { waitUntil: "networkidle" });
    verifie(/ne veut plus de son colis/.test(await plat(page.locator("main"))), "« Aujourd'hui » : le client n'en veut plus");
    await capture(page, "gestion-plus-voulue-aujourd-hui");
    await va(N.parti);
    const fiche = await plat(page.locator("main"));
    verifie(fiche.includes("« Je n'en veux plus », dit au suivi, sans se connecter") && fiche.includes("J'ai trop attendu."), "sa commande le dit, avec son mot");
    // Il a prévenu : le conseil mène à « Annuler la commande », pas à un refus porté à sa fiche.
    verifie(/puis « Annuler la commande », plus bas : ce n'est pas un refus/.test(fiche) && !/notez-le « Refusée/.test(fiche), "le conseil : arrêter le colis, puis annuler ; pas noter un refus");
    await capture(page, "gestion-plus-voulue");
    await regardeAuTelephone(`/gestion/maison-selma/commandes/${N.parti}`, "plus-voulue", ".bo-demande-form");
  });

  await etape("les réglages : combien de SMS, à quel prix, et trois messages éteints", async () => {
    await page.goto(`${C}/gestion/maison-selma/reglages/commandes`, { waitUntil: "networkidle" });
    const compte = await plat(page.locator("#compte-sms"));
    verifie(/SMS parti/.test(compte) && /Une commande livrée en envoie quatre/.test(compte), `« ${compte} »`);
    const inters = page.locator("#messages-en-plus");
    verifie((await inters.locator("[aria-checked=true], input:checked").count()) === 0 && /Prévenir d'un retard/.test(await plat(inters)), "retard, colis non livré, réponse par SMS : proposés, éteints");
    await inters.scrollIntoViewIfNeeded();
    await capture(page, "gestion-messages-en-plus");
    await regardeAuTelephone("/gestion/maison-selma/reglages/commandes", "messages-en-plus", "#messages-en-plus");
  });

  // Annulée d'abord : la robe retenue revient au stock.
  await rest(`commandes?boutique_id=eq.${SELMA}&numero=eq.${N.appel}`, "PATCH", { statut: "annulee", motif_annulation: "Fin de l'essai" });
  await rest(`commandes?boutique_id=eq.${SELMA}&numero=like.SEL-T${debut}-*`, "DELETE");
  await rest(`reglages?boutique_id=eq.${SELMA}&cle=eq.livraison.delai_ailleurs`, "DELETE");
  await tel.close();
  await ctx.close();
}

await navigateur.close();
await pause(10);
process.exit(t.bilan());
