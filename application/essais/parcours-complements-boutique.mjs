import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { request } from "node:http";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   PARCOURS DES COMPLÉMENTS DU BACKOFFICE — ce qui entoure le travail du
   jour : ce que SkanEcom dit et demande aux boutiques, les vieilles adresses,
   le logo, l'équipe, les packs, les comptes pro, le transporteur connecté.

   1. La console (admin@skanecom.test) prépare : les modules Promotions et
      Comptes professionnels ouverts à Dar Alia, une annonce pour Atelier
      Ocre seule, une version des conditions de service à accepter (publiée
      si Atelier Ocre a déjà accepté celle en vigueur).
   2. L'artisan d'Atelier Ocre (site vitrine), au téléphone : il arrive sur
      ses demandes (/entree) ; l'annonce se ferme pour lui ; il lit et
      accepte les conditions au nom de son entreprise ; une demande écrite
      sur la vitrine est prise, notée, traitée, rouverte, puis effacée.
   3. Au bureau : les anciennes adresses des pages mènent à l'éditeur de la
      vitrine ; le logo posé avec ses couleurs, vu sur la vitrine, mis en
      monochrome, puis retiré ; une invitée dans l'équipe, une nouvelle invitation (l'ancien
      lien ne vaut plus), puis l'accès retiré.
   4. La gérante de Dar Alia : un pack composé, changé, coupé, remis en
      vente, retiré ; une cliente demande un compte pro sur la vitrine, la
      gérante le valide ; le transporteur « Simulation » branché ; au
      téléphone, une commande saisie, un article ajouté avant le départ, le
      colis créé chez le transporteur (son suivi noté, gardé à l'historique,
      « Confirmée » ne se défait plus), puis la commande annulée et le
      transporteur retiré.
   5. La console range : l'annonce supprimée, les modules recoupés.
   6. La gérante d'Escale Bagages, au bureau — ce que la boutique dit à
      Google et ses conseils (chantier du référencement, lot « le
      contenu ») : « Vos fiches, vues par Google » signale les rayons à
      décrire ; un rayon reçoit son titre et sa description pour Google
      (l'aperçu suit la frappe ; la vitrine les sert), puis les reperd ;
      une page les reçoit dans l'éditeur de la vitrine (l'aperçu les sert),
      brouillon abandonné ; un conseil écrit (titre, adresse, chapô, texte,
      couverture déposée, un produit, un rayon, sa description pour
      Google), « Conseils » au menu, publié, vu sur la vitrine ; puis le
      menu recoupé et le conseil retiré (son adresse ne répond plus, sa
      couverture quitte le dépôt, le journal le garde).

     cd application && set -a; . ../.outils/api-locale.env; set +a
     node essais/parcours-complements-boutique.mjs
     (base locale avec le jeu de démo, API locale, application lancée sur le
     port 4200 ; psql pour relire ce qui est enregistré. Tout ce que le
     parcours crée porte un nom horodaté : il se rejoue sans réinitialiser.
     Il remet en place ce qu'il change : modules, logo et son mode,
     transporteur, stock, le rayon et le menu d'Escale Bagages, son conseil
     d'essai ; l'invitée et les invitées laissées par un passage
     interrompu sont effacées. Restent, horodatés : une version des
     conditions de service publiée (aucune console ne la dépublie), un
     compte pro validé avec sa cliente, une commande annulée.
     Publier des conditions touche toutes les boutiques : ne pas le lancer
     en même temps que parcours-complements-console-plateforme.mjs, qui en
     publie aussi.)
   ========================================================================== */

const t = creeTesteur();
const { pause, note, verifie, capture, clic, tape, etape } = t;
const C = t.adresse("gestion.localhost");
const K = t.adresse("console.localhost");
const STUDIO = t.adresse("studio.localhost"); // la vitrine d'Atelier Ocre
const MAISON = t.adresse("maison.localhost"); // la vitrine de Dar Alia
const RELAIS = process.env.RELAIS ?? "http://127.0.0.1:54321";
const FICHIERS = process.env.NEXT_PUBLIC_FICHIERS_URL ?? `${RELAIS}/fichiers`;
const MDP = "equipe-locale-skanecom";
const ADMIN = { email: "admin@skanecom.test", mdp: "console-locale-skanecom" };
const OCRE = { slug: "atelier-ocre", email: "gerant@atelier-ocre.test", nom: "Atelier Ocre" };
const DAR = { slug: "dar-alia", email: "gerant@dar-alia.test", nom: "Dar Alia" };
const BO = `${C}/gestion/${OCRE.slug}`;
const BD = `${C}/gestion/${DAR.slug}`;

// Un nom par passage : le parcours se rejoue sur une base déjà utilisée.
const ID = Date.now().toString(36).slice(-6);
const horloge = String(Date.now() % 1_000_000).padStart(6, "0");
const TITRE_ANNONCE = `Votre logo sur la vitrine (${ID})`;
const PACK = `Le coin bougies ${ID}`;
const RAISON_PRO = `Maison d'hôtes Yasmina ${ID}`;
const INVITEE = `atelier-${ID}@atelier-ocre.test`;
// Des numéros neufs à chaque passage (un même numéro n'a qu'un SMS par minute).
const TEL_VISITEUR = `22${horloge}`;
const EMAIL_VISITEUR = `nour-${ID}@exemple.tn`;
const TEL_PRO = `52${horloge}`;
const TEL_COMMANDE = `98${horloge}`;

/* ------------------------------------------------------------------ */
/* Les outils.                                                          */

const sql = (requete) => execFileSync("psql", ["-X", "-q", "-At", "-h", "127.0.0.1", "-p", process.env.BASE_LOCALE_PORT ?? "54322",
  "-U", "postgres", "-d", process.env.BASE_LOCALE_NOM ?? "skanecom", "-v", "ON_ERROR_STOP=1", "-c", requete],
{ encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env } }).trim();
const idDe = (slug) => sql(`select id from plateforme.boutiques where slug = '${slug}'`);
OCRE.id = idDe(OCRE.slug);
DAR.id = idDe(DAR.slug);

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

await sansDoubleAuthentification(ADMIN.email);
await sansDoubleAuthentification(OCRE.email);
await sansDoubleAuthentification(DAR.email);
const navigateur = await t.navigateur();

/* ================================================================== */
console.log("\n== 1. La console prépare : modules, annonce, conditions de service ==");

const ctxConsole = await navigateur.newContext({ viewport: { width: 1366, height: 860 }, locale: "fr-FR" });
const konsole = await ctxConsole.newPage();
t.espion(konsole, "console");
const allumes = []; // les modules ouverts par ce parcours, recoupés à la fin
let annonceId = null;
let version = null; // la version des conditions en vigueur, à accepter par Atelier Ocre

await etape("l'administrateur de SkanEcom entre dans la console", async () => {
  const mode = await seConnecte(konsole, K, ADMIN.email, ADMIN.mdp);
  await konsole.waitForLoadState("networkidle");
  verifie(new URL(konsole.url()).host === new URL(K).host && !/connexion|double-authentification/.test(konsole.url()),
    `l'administrateur est dans la console (double authentification : ${mode})`);
});

await etape("Dar Alia : les modules Promotions et Comptes professionnels ouverts", async () => {
  for (const [code, nom] of [["promotions", "Promotions"], ["comptes_pro", "Comptes professionnels"]]) {
    await konsole.goto(`${K}/boutiques/${DAR.slug}/modules`, { waitUntil: "networkidle" });
    const ligne = konsole.locator(`.md-module[data-module="${code}"]`);
    if ((await ligne.getAttribute("data-actif")) !== null) {
      note("INFO  ", `« ${nom} » était déjà ouvert à Dar Alia : il le reste à la fin`);
      continue;
    }
    await t.envoie(konsole, konsole.getByRole("button", { name: `Activer : ${nom}` }));
    const statut = espaces(await konsole.getByRole("status").first().innerText());
    const relue = konsole.locator(`.md-module[data-module="${code}"]`);
    verifie(statut.includes("activé") && (await relue.getAttribute("data-actif")) !== null && (await relue.innerText()).includes(ADMIN.email),
      `« ${nom} » s'ouvre pour Dar Alia, avec qui l'a activé (« ${statut} »)`);
    const actif = sql(`select actif from plateforme.modules_actifs where boutique_id = '${DAR.id}' and module = '${code}'`);
    verifie(actif === "t", `en base : ${code} actif pour Dar Alia`);
    allumes.push([code, nom]);
  }
  await capture(konsole, "cb-console-modules-dar-alia", true);
});

await etape("une annonce pour Atelier Ocre seule", async () => {
  await konsole.goto(`${K}/annonces`, { waitUntil: "networkidle" });
  const f = konsole.locator("form[action='/annonces/publier']");
  await clic(konsole, f.locator("label", { hasText: "Nouveauté" }).first());
  await clic(konsole, f.locator("#an-titre"));
  await tape(konsole, TITRE_ANNONCE);
  await clic(konsole, f.locator("#an-texte"));
  await tape(konsole, "Posez-le dans l'éditeur de la vitrine, onglet « En-tête et pied » : il paraît aussitôt.");
  await clic(konsole, f.locator("#an-lien"));
  await tape(konsole, `/gestion/${OCRE.slug}/apparence`);
  await clic(konsole, f.locator("label.opt", { hasText: "Seulement ces boutiques" }));
  await clic(konsole, f.locator(`input[name=boutique][value="${OCRE.id}"]`));
  await capture(konsole, "cb-console-annonce-avant");
  await t.envoie(konsole, f.getByRole("button", { name: "Publier" }));
  verifie((await message(konsole)).includes("Annonce publiée : les équipes la voient en haut de leur back-office."), `elle est publiée (« ${espaces(await message(konsole))} »)`);
  const li = konsole.locator(".an-liste > li", { hasText: TITRE_ANNONCE });
  const meta = espaces(await li.locator(".an-meta").innerText());
  verifie(meta.includes(OCRE.nom) && !meta.includes("toutes les boutiques") && meta.includes("personne ne l'a encore fermée"),
    `en cours, pour Atelier Ocre seule, fermée par personne (« ${meta} »)`);
  annonceId = await li.locator("input[name=annonce_id]").inputValue();
  const cible = sql(`select array_to_string(cible, ',') from plateforme.annonces where id = ${Number(annonceId)}`);
  verifie(cible === OCRE.id, `en base : l'annonce ${annonceId} vise Atelier Ocre seule`);
});

/* Les champs entre crochets du premier brouillon, complétés comme le ferait SkanEcom. */
const COMPLEMENTS = {
  "Raison sociale de SkanEcom": "SkanEcom SARL",
  "forme juridique": "société à responsabilité limitée",
  "matricule fiscal de SkanEcom": "1234567A/M/000",
  "adresse du siège de SkanEcom": "12 rue du Lac Turkana, Les Berges du Lac, 1053 Tunis",
  "moyens de contact du support": "l'assistance du backoffice et support@skanecom.tn",
  "délai de paiement": "15 jours",
  "nombre de jours avant l'effacement": "90",
  "fournisseur d'e-mails": "Brevo",
  "fournisseur de SMS": "un opérateur tunisien agréé",
  "délai de notification": "72 heures",
  "durée du préavis": "30 jours",
  "nombre de mois retenus": "12",
  "ville du tribunal compétent": "Tunis",
  "courriel de contact de SkanEcom": "contact@skanecom.tn",
};

/* La version des conditions en vigueur (la plus récente publiée), et si Atelier Ocre l'a acceptée. */
const enVigueur = () => Number(sql("select coalesce(max(version), 0) from plateforme.conditions_service where publie_le is not null")) || null;
const accepteePar = (v) => sql(`select count(*) from plateforme.conditions_acceptations where boutique_id = '${OCRE.id}' and version = ${v}`) === "1";

await etape("les conditions de service : une version en vigueur, à accepter par Atelier Ocre", async () => {
  const v0 = enVigueur();
  const aPublier = !v0 || accepteePar(v0);
  await konsole.goto(`${K}/conditions`, { waitUntil: "networkidle" });
  // Le brouillon : celui qui attend, ou la version suivante écrite à partir de celle en vigueur
  // (l'ouvrir n'enregistre rien : seul « Enregistrer le brouillon » le fait).
  if (await konsole.locator("#cdt-brouillon").count() === 0) {
    await clic(konsole, konsole.getByRole("link", { name: /^Écrire la version \d+$/ }));
    await konsole.waitForURL(/nouvelle=1/);
    await konsole.waitForLoadState("networkidle");
    verifie(new URL(konsole.url()).hash === "#cdt-brouillon", `« Écrire la version … » mène au brouillon (${new URL(konsole.url()).hash})`);
  }
  // L'ancre désigne la section ; son titre seul porte « t-cdt-brouillon », et la nomme (aria-labelledby).
  const porteurs = await konsole.locator("#t-cdt-brouillon").evaluateAll((els) => els.map((e) => e.tagName.toLowerCase()));
  verifie(porteurs.join(",") === "h2", `un seul élément porte l'identifiant « t-cdt-brouillon », le titre (${porteurs.join(", ")})`);
  const titreBrouillon = espaces(await konsole.locator("#t-cdt-brouillon").first().innerText());
  const n = Number(titreBrouillon.match(/version (\d+)/)?.[1]);
  verifie(await konsole.getByRole("region", { name: `Brouillon de la version ${n}`, exact: true }).count() === 1
    && await konsole.locator("section#cdt-brouillon[aria-labelledby=t-cdt-brouillon]").count() === 1,
  `la section du brouillon se nomme par son titre, « Brouillon de la version ${n} »`);
  if (!aPublier) {
    version = v0;
    note("INFO  ", `la version ${v0} est en vigueur, pas encore acceptée par Atelier Ocre : rien à publier`);
    return;
  }
  const champ = konsole.locator("#cdt-texte");
  const texte = await champ.inputValue();
  const crochets = texte.match(/\[[^\]\n]+\]/g) ?? [];
  note("INFO  ", `brouillon de la version ${n} : ${crochets.length} champ(s) entre crochets`);
  if (crochets.length) {
    const publierGrise = konsole.getByRole("button", { name: `Publier la version ${n}` });
    verifie(await publierGrise.count() === 1 && await publierGrise.isDisabled(), "tant qu'un champ entre crochets reste, « Publier » est grisé");
    await champ.fill(texte.replace(/\[([^\]\n]+)\]/g, (_, x) => COMPLEMENTS[x] ?? x));
  }
  if (n > 1) {
    const changements = konsole.locator("#cdt-changements");
    await changements.fill("");
    await clic(konsole, changements);
    await tape(konsole, `Le délai de préavis est précisé (essai ${ID}).`);
  }
  await capture(konsole, "cb-console-conditions-brouillon");
  await t.envoie(konsole, konsole.getByRole("button", { name: "Enregistrer le brouillon" }));
  verifie((await message(konsole)).includes(`Brouillon de la version ${n} enregistré`), `le brouillon est enregistré (« ${espaces(await message(konsole))} »)`);
  verifie(await konsole.locator(".cdt-brouillon .cdt-a-completer").count() === 0, "plus rien à compléter entre crochets");
  const publier = konsole.getByRole("button", { name: `Publier la version ${n}` });
  verifie(!(await publier.isDisabled()), "« Publier » s'allume");
  await clic(konsole, publier);
  verifie(/C'est définitif/.test(await konsole.locator("#cdt-confirmer").innerText()) && enVigueur() !== n, "un premier appui demande confirmation : rien n'est publié");
  await t.envoie(konsole, konsole.getByRole("button", { name: "Publier définitivement" }));
  verifie((await message(konsole)).includes(`Version ${n} publiée : chaque propriétaire la trouve dans son backoffice, à accepter`),
    `la version ${n} est publiée (« ${espaces(await message(konsole))} »)`);
  verifie(enVigueur() === n, `en base : la version ${n} est en vigueur`);
  version = n;
  await capture(konsole, "cb-console-conditions-publiees", true);
});

/* ================================================================== */
console.log("\n== 2. L'artisan d'Atelier Ocre, au téléphone ==");

const ctxOcre = await navigateur.newContext(TELEPHONE);
const ocre = await ctxOcre.newPage();
t.espion(ocre, "atelier-ocre");

await etape("connexion : un site vitrine ouvre sur ses demandes (l'entrée du backoffice)", async () => {
  const mode = await seConnecte(ocre, C, OCRE.email, MDP, true);
  await ocre.waitForURL(new RegExp(`/gestion/${OCRE.slug}/demandes`), { timeout: 15000 });
  verifie((await ocre.locator("h1").first().innerText()).includes("Demandes"), `après la connexion (double authentification : ${mode}), « Demandes », pas « Commandes »`);
  // L'adresse d'entrée elle-même (l'icône installée sur le téléphone y mène) : chacun arrive sur son travail.
  const r = await brut(ctxOcre, C, "GET", `/gestion/${OCRE.slug}/entree`);
  verifie(r.status === 303 && r.location.endsWith(`/gestion/${OCRE.slug}/demandes`), `/entree renvoie vers les demandes (HTTP ${r.status} → ${r.location.replace(/^https?:\/\/[^/]+/, "")})`);
  await ocre.goto(`${BO}/entree`, { waitUntil: "networkidle" });
  verifie(new URL(ocre.url()).pathname === `/gestion/${OCRE.slug}/demandes`, "ouverte dans le navigateur, l'entrée mène aux demandes");
  const sans = await brut(null, C, "GET", `/gestion/${OCRE.slug}/entree`);
  verifie(sans.status === 303 && sans.location.includes("/connexion"), `sans session, l'entrée mène à la connexion (${sans.location.replace(/^https?:\/\/[^/]+/, "")})`);
  verifie(await tientDansLEcran(ocre), "au téléphone, l'écran tient dans la largeur");
  await capture(ocre, "cb-ocre-entree-demandes");
});

await etape("l'annonce de SkanEcom en tête, fermée pour lui seul", async () => {
  const ann = ocre.locator(".ann", { hasText: TITRE_ANNONCE });
  verifie(await attend(() => ann.isVisible()), "l'annonce paraît en tête du backoffice");
  const texte = espaces(await ann.innerText());
  verifie(texte.startsWith(`Nouveauté · ${TITRE_ANNONCE}`) && texte.includes("Posez-le dans l'éditeur de la vitrine"),
    `son genre, son titre et son message (« ${texte.slice(0, 110)} »)`);
  verifie((await ann.getByRole("link", { name: "En savoir plus" }).getAttribute("href")) === `/gestion/${OCRE.slug}/apparence`, "« En savoir plus » mène à l'éditeur de la vitrine");
  await capture(ocre, "cb-ocre-annonce");
  await t.envoie(ocre, ann.getByRole("button", { name: `Fermer l'annonce : ${TITRE_ANNONCE}` }));
  verifie(new URL(ocre.url()).pathname === `/gestion/${OCRE.slug}/demandes`, "fermée, on reste sur la page où on la lisait");
  verifie(await ocre.locator(".ann", { hasText: TITRE_ANNONCE }).count() === 0, "l'annonce a quitté l'écran");
  await ocre.goto(`${BO}/aujourdhui`, { waitUntil: "networkidle" });
  verifie(await ocre.locator(".ann", { hasText: TITRE_ANNONCE }).count() === 0, "sur une autre page aussi : elle ne revient pas");
  const fermee = sql(`select count(*) from plateforme.annonces_fermees f join auth.users u on u.id = f.user_id
                      where f.annonce_id = ${Number(annonceId)} and u.email = '${OCRE.email}'`);
  verifie(fermee === "1", "en base : fermée pour lui");
  const r = await brut(ctxOcre, C, "POST", `/gestion/${OCRE.slug}/annonces/fermer`, { formulaire: { annonce_id: annonceId }, origine: "https://ailleurs.example" });
  verifie(r.status === 403, `fermer depuis un autre site : refusé (HTTP ${r.status})`);
});

await etape("les conditions de service : le bandeau, la lecture, l'accord au nom de l'entreprise", async () => {
  // Relue juste avant : une console a pu publier une version entre-temps (elles valent pour toutes les boutiques).
  version = enVigueur();
  if (!version) return verifie(false, "aucune version en vigueur : rien à accepter");
  if (accepteePar(version)) return verifie(false, `la version ${version} est déjà acceptée par Atelier Ocre : rien à accepter`);
  const bandeau = ocre.locator(".ann-conditions");
  verifie(await bandeau.isVisible() && (await bandeau.innerText()).includes("attendent votre accord"), "un bandeau dit que les conditions attendent son accord");
  await touche(ocre, bandeau.getByRole("link", { name: "Les lire et les accepter" }));
  await ocre.waitForURL(/\/conditions$/);
  await ocre.waitForLoadState("networkidle");
  const accord = ocre.locator(".cdt-accord-carte");
  verifie((await accord.locator("h2").innerText()).includes("À accepter"), "la carte de l'accord : « À accepter »");
  const doc = espaces(await ocre.locator(".cdt-document").innerText());
  verifie(doc.includes(`Version ${version}, publiée`) && (await ocre.locator(".cdt-document h3").count()) >= 3,
    `le texte de la version ${version}, en titres (${await ocre.locator(".cdt-document h3").count()} parties)`);
  const auNomDe = espaces(await accord.locator(".case b").innerText());
  verifie(auNomDe.length > 1, `la case dit au nom de qui il accepte (« ${auNomDe} »)`);
  await capture(ocre, "cb-ocre-conditions-a-accepter");
  // Sans la case : le navigateur ne laisse pas partir, et la route refuse d'elle-même.
  verifie(!(await accord.locator("form").evaluate((f) => f.checkValidity())), "sans la case cochée, le formulaire ne part pas");
  const sans = await brut(ctxOcre, C, "POST", `/gestion/${OCRE.slug}/conditions/accepter`, { formulaire: { version: String(version) } });
  verifie(sans.status === 303 && sans.location.includes("erreur=Cochez la case pour dire que vous avez lu les conditions"), "posté sans la case : refusé, avec la marche à suivre");
  const vieille = await brut(ctxOcre, C, "POST", `/gestion/${OCRE.slug}/conditions/accepter`, { formulaire: { version: String(version - 1), lu: "oui" } });
  verifie(vieille.status === 303 && vieille.location.includes("Ces conditions ne sont plus celles en vigueur"), "une version qui n'est plus en vigueur : refusée");
  await touche(ocre, accord.locator("label.case"));
  await t.envoie(ocre, accord.getByRole("button", { name: `Accepter la version ${version}` }));
  verifie((await message(ocre)).includes("Merci : les conditions de service sont acceptées au nom de l'entreprise."), `acceptées (« ${espaces(await message(ocre))} »)`);
  const fait = espaces(await ocre.locator(".cdt-accord-carte").innerText());
  verifie(fait.startsWith("Acceptées") && fait.includes(`Version ${version} acceptée par ${OCRE.email}`) && fait.includes(`au nom de ${auNomDe}`),
    `la carte le garde : version, qui, quand, au nom de qui (« ${fait.slice(0, 140)} »)`);
  verifie(await ocre.locator(".ann-conditions").count() === 0, "le bandeau s'en va");
  const ligne = sql(`select qui || '|' || au_nom_de from plateforme.conditions_acceptations where boutique_id = '${OCRE.id}' and version = ${version}`);
  verifie(ligne === `${OCRE.email}|${auNomDe}`, `en base : l'accord daté, avec l'adresse et la raison sociale (${ligne})`);
  verifie(await tientDansLEcran(ocre), "au téléphone, la page tient dans la largeur");
  await capture(ocre, "cb-ocre-conditions-acceptees", true);
});

let demande = null;
await etape("une visiteuse écrit à l'atelier depuis la vitrine", async () => {
  const ctxVisiteuse = await navigateur.newContext(TELEPHONE);
  const v = await ctxVisiteuse.newPage();
  t.espion(v, "visiteuse");
  await v.goto(`${STUDIO}/contact`, { waitUntil: "networkidle" });
  const f = v.locator("form.fc-formulaire");
  await touche(v, f.getByLabel("Votre nom"));
  await tape(v, "Nour Ben Ali");
  await touche(v, f.getByLabel("Téléphone"));
  await tape(v, `${TEL_VISITEUR.slice(0, 2)} ${TEL_VISITEUR.slice(2, 5)} ${TEL_VISITEUR.slice(5)}`);
  await touche(v, f.getByLabel(/E-mail/));
  await tape(v, EMAIL_VISITEUR);
  await f.getByLabel("Votre demande concerne").selectOption({ label: "Café, restaurant ou hôtel" });
  await touche(v, f.getByLabel("Votre message"));
  await tape(v, `Nous ouvrons un café à La Marsa, 80 m², pour le printemps (réf. ${ID}).`);
  await capture(v, "cb-vitrine-contact");
  await touche(v, f.getByRole("button", { name: /Envoyer/ }));
  const merci = v.locator(".fc-merci");
  await merci.waitFor({ timeout: 10000 });
  demande = (await merci.innerText()).match(/DEM-\d+/)?.[0] ?? null;
  verifie(Boolean(demande), `la vitrine remercie et donne le numéro de la demande (${demande})`);
  await capture(v, "cb-vitrine-contact-merci");
  await ctxVisiteuse.close();
});

await etape("la demande, prise en main, notée, traitée, rouverte, puis effacée", async () => {
  if (!demande) return verifie(false, "pas de demande à traiter");
  await ocre.goto(`${BO}/demandes`, { waitUntil: "networkidle" });
  const carte = () => ocre.locator(`#demande-${demande}`);
  const texte = espaces(await carte().innerText());
  verifie(texte.includes("Nour Ben Ali") && texte.includes(`(réf. ${ID})`) && texte.includes("Café, restaurant ou hôtel") && (await carte().getAttribute("data-statut")) === "nouvelle",
    "parmi les nouvelles : son nom, son sujet, son message");
  verifie((await carte().locator("a[href^='tel:']").getAttribute("href")).endsWith(TEL_VISITEUR) && (await carte().getByRole("link", { name: "WhatsApp" }).count()) === 1,
    "l'appeler ou lui écrire sur WhatsApp : d'un geste");
  await capture(ocre, "cb-ocre-demande-nouvelle");
  await t.envoie(ocre, carte().getByRole("button", { name: "Je m'en occupe" }));
  verifie((await message(ocre)).includes(`${demande} · Vous vous en occupez : la demande passe en cours.`), `prise en main (« ${espaces(await message(ocre))} »)`);
  verifie(await carte().count() === 0, "elle quitte la liste des nouvelles");
  // Un second écran resté sur « Nouvelles » : le même geste, périmé, est refusé.
  const perime = await brut(ctxOcre, C, "POST", `/gestion/${OCRE.slug}/demandes/action`, { formulaire: { numero: demande, statut: "nouvelle", geste: "prendre", etape: "nouvelles" } });
  verifie(perime.status === 303 && /erreur=(Cette demande a changé|La demande a changé)/.test(perime.location), `le même geste depuis un écran périmé : refusé (« ${perime.location.match(/erreur=([^&#]+)/)?.[1]} »)`);
  await ocre.goto(`${BO}/demandes?etape=en_cours`, { waitUntil: "networkidle" });
  verifie((await carte().getAttribute("data-statut")) === "en_cours", "elle est « en cours »");
  // Lui répondre d'ici (bêta, Slim S028) : l'e-mail part, la réponse reste sur la carte, la demande reste ouverte.
  await touche(ocre, carte().locator("summary", { hasText: "Répondre" }));
  await touche(ocre, carte().getByLabel("Votre réponse à Nour"));
  await tape(ocre, `Bienvenue. Nous passons mesurer le café jeudi (${ID}).`);
  await t.envoie(ocre, carte().getByRole("button", { name: "Envoyer", exact: true }));
  verifie((await carte().locator(".message-succes").innerText().catch(() => "")).includes(`${demande} · Votre réponse est partie à ${EMAIL_VISITEUR}.`), "répondre : l'e-mail est parti, dit sur la carte");
  verifie((await carte().locator(".dm-reponse").innerText()).includes(`Nous passons mesurer le café jeudi (${ID}).`) && (await carte().getAttribute("data-statut")) === "en_cours", "la réponse reste sur la carte, et la demande reste en cours");
  const recu = await (await fetch(`${RELAIS}/email-dev/rendu/dernier?email=${encodeURIComponent(EMAIL_VISITEUR)}`)).json().catch(() => null);
  verifie(recu?.sujet === `Atelier Ocre vous répond (${demande})` && recu.texte.includes("Bonjour Nour,") && recu.texte.includes(`(${ID}).`) && recu.texte.includes("80 m²") && recu.texte.includes("L'équipe d'Atelier Ocre"),
    `Nour la reçoit, avec son message rappelé (« ${recu?.sujet} »)`);
  await capture(ocre, "cb-ocre-demande-repondue");
  await touche(ocre, carte().locator("summary", { hasText: /note/ }));
  await touche(ocre, carte().getByLabel("Note de l'équipe"));
  await tape(ocre, "Rappelée : visite du local jeudi à 10 h.");
  await t.envoie(ocre, carte().getByRole("button", { name: "Enregistrer la note" }));
  verifie((await carte().locator(".message-succes").innerText().catch(() => "")).includes(`${demande} · Note enregistrée.`), "la note est enregistrée, dit sur la carte même");
  verifie((await carte().locator(".dm-note").innerText()).includes("visite du local jeudi"), "la note se lit sur la carte");
  await t.envoie(ocre, carte().getByRole("button", { name: "Traitée" }));
  verifie((await message(ocre)).includes(`${demande} · Demande traitée.`), "traitée");
  await ocre.goto(`${BO}/demandes?etape=traitees`, { waitUntil: "networkidle" });
  verifie((await carte().getAttribute("data-statut")) === "traitee", "elle est parmi les traitées");
  await t.envoie(ocre, carte().getByRole("button", { name: "Rouvrir" }));
  verifie((await message(ocre)).includes(`${demande} · Demande rouverte : elle reprend en cours.`), "rouverte");
  verifie(sql(`select statut || '|' || coalesce(note, '') from public.demandes_contact where boutique_id = '${OCRE.id}' and numero = '${demande}'`)
    === "en_cours|Rappelée : visite du local jeudi à 10 h.", "en base : en cours, avec sa note");
  await ocre.goto(`${BO}/demandes?etape=en_cours`, { waitUntil: "networkidle" });
  await touche(ocre, carte().locator("summary", { hasText: "Effacer" }));
  verifie((await carte().locator(".ft-confirmer").innerText()).includes("Effacer la demande de Nour Ben Ali ?"), "effacer demande d'abord");
  await t.envoie(ocre, carte().getByRole("button", { name: "Effacer la demande" }));
  verifie((await message(ocre)).includes(`Demande ${demande} effacée.`), `effacée (« ${espaces(await message(ocre))} »)`);
  verifie(sql(`select count(*) from public.demandes_contact where boutique_id = '${OCRE.id}' and numero = '${demande}'`) === "0", "en base : ses coordonnées et son message ont disparu");
  const inconnu = await brut(ctxOcre, C, "POST", `/gestion/${OCRE.slug}/demandes/action`, { formulaire: { numero: demande, statut: "en_cours", geste: "envoler" } });
  verifie(inconnu.status === 303 && inconnu.location.includes("erreur=Geste inconnu."), "un geste inconnu : refusé");
  await capture(ocre, "cb-ocre-demandes-apres");
});

/* ================================================================== */
console.log("\n== 3. Atelier Ocre au bureau : les pages, le logo, l'équipe ==");

const ctxBureau = await navigateur.newContext(BUREAU);
await ctxBureau.addCookies(await ctxOcre.cookies());
const bureau = await ctxBureau.newPage();
t.espion(bureau, "atelier-ocre-bureau");

await etape("les anciennes adresses des pages mènent à l'éditeur de la vitrine", async () => {
  await bureau.goto(`${BO}/pages`, { waitUntil: "networkidle" });
  let u = new URL(bureau.url());
  verifie(u.pathname === `/gestion/${OCRE.slug}/apparence` && u.searchParams.get("panneau") === "pages", `/pages → l'éditeur, panneau Pages (${u.pathname}${u.search})`);
  verifie((await bureau.locator("#ap-onglet-pages").getAttribute("aria-selected")) === "true", "l'onglet « Pages » est ouvert");
  const lignes = (await bureau.locator(".pp-ligne .pp-ligne-texte b").allInnerTexts()).map(espaces);
  const enBase = sql(`select string_agg(titre_fr, '|' order by position, created_at) from public.pages_boutique where boutique_id = '${OCRE.id}'`);
  verifie(lignes.length >= 1 && lignes.join("|") === enBase, `les pages de la boutique sont listées, dans leur ordre (${lignes.join(", ")} ; en base : ${enBase.replace(/\|/g, ", ")})`);
  await capture(bureau, "cb-ocre-pages-panneau");

  await bureau.goto(`${BO}/pages/nouvelle`, { waitUntil: "networkidle" });
  u = new URL(bureau.url());
  verifie(u.searchParams.get("panneau") === "pages" && u.searchParams.get("page") === "nouvelle", `/pages/nouvelle → l'éditeur, une page neuve (${u.search})`);
  verifie(await bureau.getByRole("button", { name: "Créer la page" }).isVisible() && (await bureau.getByLabel("Titre", { exact: true }).inputValue()) === "",
    "le formulaire d'une page neuve, vide, attend son titre");

  const [id, titre] = sql(`select id || '|' || titre_fr from public.pages_boutique where boutique_id = '${OCRE.id}' order by position, created_at limit 1`).split("|");
  if (!id) return note("INFO  ", "Atelier Ocre n'a aucune page : l'adresse d'une page n'est pas rejouable");
  await bureau.goto(`${BO}/pages/${id}`, { waitUntil: "networkidle" });
  u = new URL(bureau.url());
  verifie(u.searchParams.get("panneau") === "pages" && u.searchParams.get("page") === id, "/pages/<id> → l'éditeur, sur cette page");
  verifie(await attend(async () => (await bureau.locator("#pp-titre").inputValue()) === titre), `la page « ${titre} » est ouverte, son titre dans le champ`);
  await capture(bureau, "cb-ocre-pages-une-page");
});

const ligneImage = (e) => bureau.locator(`.im-ligne[data-emplacement="${e}"]`);
/* Un geste sur une image de la marque, puis la réponse de sa ligne (comme parcours-console.mjs). */
async function gesteImage(e, faire) {
  const l = ligneImage(e);
  const avant = (await l.locator(".im-message").count()) ? await l.locator(".im-message").innerText() : "";
  await faire(l);
  await bureau.waitForFunction(([sel, av]) => {
    const el = document.querySelector(sel);
    const m = el?.querySelector(".im-message");
    return el && !el.hasAttribute("data-occupe") && m && m.textContent.trim() !== av.trim();
  }, [`.im-ligne[data-emplacement="${e}"]`, avant], { timeout: 20_000 });
  return espaces(await l.locator(".im-message").innerText());
}
/* Un logo vectoriel avec des marges vides (rognées par le navigateur) : un cercle, deux barres. */
const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 160"><g fill="#a0522d"><circle cx="90" cy="80" r="46"/><rect x="160" y="52" width="380" height="22" rx="4"/><rect x="160" y="90" width="260" height="16" rx="4"/></g></svg>';
const theme = () => sql(`select coalesce(logo_chemin, '') || '|' || logo_mode || '|' || version from public.themes where boutique_id = '${OCRE.id}'`).split("|");
const vitrineDit = async (chemin) => {
  const p = await ctxBureau.newPage();
  t.espion(p, "vitrine-studio");
  await p.goto(`${STUDIO}/`, { waitUntil: "domcontentloaded" });
  const html = await p.content();
  const r = { html: html.includes(chemin), texte: await p.locator(".marque-texte").count(), image: await p.locator("img.marque-image").count(), masque: await p.locator(".marque[role=img]").count() };
  await p.close();
  return r;
};
/** La vitrine relue (comme une personne qui recharge) jusqu'à ce qu'elle dise ce qu'on attend, dix secondes au plus. */
const vitrineSuit = async (chemin, attendu) => {
  let r = null;
  const fin = Date.now() + 10_000;
  do { r = await vitrineDit(chemin); if (attendu(r)) break; await pause(1000); } while (Date.now() < fin);
  return r;
};

/** Un fichier déposé par la route du logo, depuis la page de l'éditeur (comme l'éditeur l'envoie). */
const envoiLogo = (champs, fichier) => bureau.evaluate(async ([action, ch, f]) => {
  const d = new FormData();
  for (const [k, v] of Object.entries(ch)) d.set(k, v);
  if (f) d.set(f.champ, new Blob([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], { type: f.type }), f.nom);
  const r = await fetch(action, { method: "POST", body: d, headers: { accept: "application/json" } });
  return (await r.json()).message;
}, [`/gestion/${OCRE.slug}/apparence/logo`, champs, fichier]);

await etape("le logo de l'atelier, posé dans l'éditeur, vu sur la vitrine, puis retiré", async () => {
  // Un logo déjà posé (un passage interrompu, un essai à la main) est gardé de côté, puis reposé à la fin.
  const [cheminAvant, modeAvant] = theme();
  let logoAvant = null;
  if (cheminAvant) {
    const r = await fetch(`${FICHIERS}/${cheminAvant}`);
    if (!r.ok) throw new Error(`le logo déjà posé (${cheminAvant}) est illisible (HTTP ${r.status}) : l'essai le détruirait`);
    logoAvant = { champ: "fichier.logo", base64: Buffer.from(await r.arrayBuffer()).toString("base64"), type: r.headers.get("content-type") ?? "image/png", nom: cheminAvant.split("/").pop() };
    note("INFO  ", `Atelier Ocre avait déjà un logo (${cheminAvant}, ${modeAvant}) : gardé de côté, il est reposé à la fin`);
  }
  await bureau.goto(`${BO}/apparence`, { waitUntil: "networkidle" });
  await clic(bureau, bureau.locator("#ap-onglet-cadre"));
  await ligneImage("logo").waitFor({ timeout: 10000 });
  // Un logo jaune pâle, que la page claire avale : l'éditeur le dit, et se tait une fois en monochrome.
  await gesteImage("logo", (l) => l.locator('input[type="file"]').setInputFiles({ name: "logo-pale.svg", mimeType: "image/svg+xml", buffer: Buffer.from(LOGO_SVG.replace("#a0522d", "#ffe9b0")) }));
  await ligneImage("logo").locator(".im-avis").waitFor({ timeout: 10_000 });
  verifie(/ne s'y voit presque pas\. Choisissez « Monochrome »/.test(espaces(await ligneImage("logo").locator(".im-avis").innerText())), `un logo trop pâle : « ${espaces(await ligneImage("logo").locator(".im-avis").innerText())} »`);
  await capture(bureau, "cb-ocre-logo-pale");
  await gesteImage("logo", (l) => clic(bureau, l.getByLabel(/^Monochrome/)));
  verifie(await ligneImage("logo").locator(".im-avis").count() === 0, "en monochrome, plus rien à en dire");
  // Le cadre se recharge après chaque geste : remplacer le logo pendant qu'il charge encore le premier donnait un 404 au hasard.
  await attend(async () => (await bureau.frames().find((f) => f.url().startsWith(STUDIO))?.locator(".marque[role=img]").count()) >= 1, 10000);
  await bureau.frames().find((f) => f.url().startsWith(STUDIO))?.waitForLoadState("networkidle");
  const m = await gesteImage("logo", (l) => l.locator('input[type="file"]').setInputFiles({ name: "logo-atelier-ocre.svg", mimeType: "image/svg+xml", buffer: Buffer.from(LOGO_SVG) }));
  verifie(m === "Logo enregistré.", `l'éditeur répond « ${m} »`);
  const [chemin, mode] = theme();
  verifie(new RegExp(`^${OCRE.slug}/marque/logo-[0-9a-f]{12}\\.png$`).test(chemin) && mode === "image", `en base : le logo du thème, en PNG, avec ses couleurs puisqu'il en a (${chemin}, ${mode})`);
  const fichier = await fetch(`${FICHIERS}/${chemin}`);
  verifie(fichier.ok && (fichier.headers.get("content-type") ?? "").startsWith("image/png"), `le fichier est déposé et servi (HTTP ${fichier.status})`);
  verifie((await ligneImage("logo").locator(".ui-etat", { hasText: "Aucun" }).count()) === 0 && await ligneImage("logo").getByRole("button", { name: "Retirer : logo" }).isVisible(),
    "la ligne du logo le montre, avec « Retirer »");
  // La vraie vitrine, dans le cadre de l'éditeur, suit le geste.
  const cadre = () => bureau.frames().find((f) => f.url().startsWith(STUDIO));
  verifie(await attend(async () => (await cadre()?.locator("img.marque-image").count()) >= 1, 10000), "la vitrine dans le cadre de l'éditeur montre le logo");
  await capture(bureau, "cb-ocre-logo-pose");
  verifie(await ligneImage("logo").locator(".im-avis").count() === 0, "un brun sur une page claire se lit bien : aucun avis");
  const vu = await vitrineSuit(chemin, (x) => x.html && x.image >= 1);
  verifie(vu.html && vu.image >= 1 && vu.masque === 0 && vu.texte === 0, `la vitrine le montre en tête et au pied, à la place du nom écrit (${JSON.stringify(vu)})`);

  const mono = await gesteImage("logo", (l) => clic(bureau, l.getByLabel(/^Monochrome/)));
  verifie(mono === "Logo affiché en monochrome." && theme()[1] === "masque", `« Monochrome » : « ${mono} », en base « masque »`);
  const vuMono = await vitrineSuit(chemin, (x) => x.masque >= 1);
  verifie(vuMono.masque >= 1 && vuMono.image === 0, `la vitrine le montre d'une seule teinte (${JSON.stringify(vuMono)})`);

  // Ce que la route refuse d'elle-même (l'éditeur ne l'enverrait pas).
  const versionLue = theme()[2];
  const pasUneImage = { champ: "fichier.logo", base64: Buffer.from("Ceci n'est pas une image.").toString("base64"), type: "image/png", nom: "logo.png" };
  const refus = {
    texte: await envoiLogo({ geste: "deposer:logo", version: versionLue }, pasUneImage),
    perime: await envoiLogo({ geste: "mode:logo", version: String(Number(versionLue) - 1), logo_mode: "masque" }),
    inconnu: await envoiLogo({ geste: "deposer:banniere", version: versionLue }),
  };
  verifie(refus.texte === "« logo.png » n'est pas une image PNG, JPEG ou WebP.", `un faux PNG : refusé (« ${refus.texte} »)`);
  verifie(refus.perime.startsWith("L'apparence a changé entre-temps"), `un écran périmé : refusé (« ${refus.perime} »)`);
  verifie(refus.inconnu === "Emplacement d'image inconnu.", `un emplacement inconnu : refusé (« ${refus.inconnu} »)`);

  // Le mode revient à celui d'avant l'essai : sans logo au départ, « masque », la valeur par défaut.
  const modeFinal = cheminAvant ? modeAvant : "masque";
  if (modeFinal === "masque") {
    // Le cadre se recharge après chaque geste : retirer le logo pendant qu'il le charge encore donnait un 404 au hasard.
    verifie(await attend(async () => (await cadre()?.locator(".marque[role=img]").count()) >= 1, 10000), "le cadre de l'éditeur le montre en monochrome");
    await cadre()?.waitForLoadState("networkidle");
  } else {
    const couleurs = await gesteImage("logo", (l) => clic(bureau, l.getByLabel("Avec ses propres couleurs")));
    verifie(couleurs === "Logo affiché avec ses couleurs." && theme()[1] === "image", `« Avec ses propres couleurs » : « ${couleurs} »`);
  }

  const retire = await gesteImage("logo", (l) => clic(bureau, l.getByRole("button", { name: "Retirer : logo" })));
  verifie(retire === "Logo retiré.", `retiré : « ${retire} »`);
  verifie(theme()[0] === "", "en base : plus de logo au thème");
  const parti = await fetch(`${FICHIERS}/${chemin}`);
  verifie(parti.status === 404, `le fichier qui ne sert plus quitte le dépôt (HTTP ${parti.status})`);
  const sansLogo = await vitrineSuit(chemin, (x) => !x.html);
  verifie(!sansLogo.html && sansLogo.texte >= 1, "la vitrine écrit de nouveau le nom de l'atelier");
  await capture(bureau, "cb-ocre-logo-retire");

  if (logoAvant) {
    const repose = await envoiLogo({ geste: "deposer:logo", version: theme()[2], logo_mode: modeAvant }, logoAvant);
    const [cheminRepose, modeRepose] = theme();
    verifie(repose === "Logo enregistré." && cheminRepose !== "" && modeRepose === modeAvant,
      `le logo d'avant l'essai est reposé, dans son mode (« ${repose} », ${cheminRepose}, ${modeRepose})`);
  } else {
    const [cheminFin, modeFin] = theme();
    verifie(cheminFin === "" && modeFin === "masque", `en base : le thème revient comme avant l'essai, sans logo, mode « masque » (${cheminFin || "∅"}, ${modeFin})`);
  }
});

/* Les invitées d'essai de ce parcours : « atelier-<6 caractères>@atelier-ocre.test ». */
const INVITEES_ESSAI = String.raw`^atelier-[a-z0-9]{6}@atelier-ocre\.test$`;

await etape("l'équipe : une invitée, une nouvelle invitation, puis l'accès retiré", async () => {
  // Celles qu'un passage interrompu a laissées (parfois encore actives) sont effacées d'abord.
  const restes = sql(`select id from auth.users where email ~ '${INVITEES_ESSAI}'`).split("\n").filter(Boolean);
  for (const id of restes) await effaceCompte(id);
  if (restes.length) note("INFO  ", `${restes.length} invitée(s) d'un passage précédent effacée(s) de l'équipe`);
  verifie(sql(`select count(*) from plateforme.membres m join auth.users u on u.id = m.user_id
               where m.boutique_id = '${OCRE.id}' and u.email ~ '${INVITEES_ESSAI}'`) === "0", "en base : aucune invitée d'essai ne reste dans l'équipe");
  await bureau.goto(`${BO}/equipe`, { waitUntil: "networkidle" });
  await clic(bureau, bureau.locator("#email"));
  await tape(bureau, INVITEE);
  await clic(bureau, bureau.locator("label.role-choix", { hasText: "Lecture seule" }));
  await t.envoie(bureau, bureau.getByRole("button", { name: "Inviter", exact: true }));
  verifie((await message(bureau)).includes(`Invitation prête pour ${INVITEE}`), `l'invitation est prête (« ${espaces(await message(bureau))} »)`);
  const lien1 = await bureau.locator("#lien-acces").inputValue();
  verifie((await bureau.locator("#t-lien").innerText()).includes(`Le lien d'invitation de ${INVITEE}`) && /^http/.test(lien1), "le lien d'invitation s'affiche, à copier ou à envoyer");
  const uid = sql(`select id from auth.users where email = '${INVITEE}'`);
  const membre = () => bureau.locator("li.membre", { has: bureau.locator(`input[name=user_id][value="${uid}"]`) });
  const masquee = `${INVITEE[0]}•••@${INVITEE.split("@")[1]}`;
  const ligne = espaces(await membre().innerText());
  verifie(ligne.includes(masquee) && !ligne.includes(INVITEE) && ligne.includes("Invitation en attente"),
    `l'invitée est dans la liste, en attente ; boutique de démonstration : son adresse masquée (« ${ligne.slice(0, 60)} »)`);
  await t.envoie(bureau, membre().getByRole("button", { name: "Nouvelle invitation" }));
  verifie(/^Nouvelle invitation pour \S+ : l'ancien lien ne marche plus\.$/.test(espaces(await message(bureau))), `un nouveau lien (« ${espaces(await message(bureau))} »)`);
  const lien2 = await bureau.locator("#lien-acces").inputValue();
  verifie(/^http/.test(lien2) && lien2 !== lien1, "le lien affiché a changé");
  await capture(bureau, "cb-ocre-equipe-nouveau-lien");
  // L'ancien lien, ouvert par l'invitée sur un autre appareil : le formulaire s'affiche (l'ouvrir ne
  // consomme rien), mais son envoi est refusé, et aucune session ne s'ouvre.
  const ctxInvitee = await navigateur.newContext(BUREAU);
  const inv = await ctxInvitee.newPage();
  t.espion(inv, "invitee-ancien-lien");
  await inv.goto(lien1, { waitUntil: "networkidle" });
  const mdpInvitee = `une phrase pour entrer ${ID}`;
  await clic(inv, inv.locator("#mot_de_passe"));
  await tape(inv, mdpInvitee);
  await clic(inv, inv.locator("#confirmation"));
  await tape(inv, mdpInvitee);
  await t.envoie(inv, inv.getByRole("button", { name: "Enregistrer et entrer" }));
  const refuse = new URL(inv.url());
  verifie(refuse.pathname === "/bienvenue" && refuse.searchParams.get("perime") === "1" && (await inv.locator("main, body").first().innerText()).includes("Ce lien ne marche plus"),
    `l'ancien lien envoyé : « Ce lien ne marche plus » (${refuse.pathname}${refuse.search})`);
  await inv.goto(`${BO}/demandes`, { waitUntil: "networkidle" });
  verifie(new URL(inv.url()).pathname.endsWith("/connexion"), `l'invitée n'est pas entrée dans le backoffice (${new URL(inv.url()).pathname})`);
  await ctxInvitee.close();
  // Un compte qui n'est pas de l'équipe : la base refuse, aucun lien n'est fabriqué.
  const r = await brut(ctxBureau, C, "POST", `/gestion/${OCRE.slug}/equipe/lien`, { formulaire: { user_id: "00000000-0000-4000-8000-0000000000ff" } });
  verifie(r.status === 303 && r.location.includes("erreur=Ce compte ne fait pas partie de l'équipe active"),
    `un lien pour un compte hors de l'équipe, posté à la main : refusé (« ${r.location.match(/erreur=([^&#]+)/)?.[1]} »)`);
  await clic(bureau, membre().getByRole("button", { name: /Retirer l'accès/ }));
  const boite = bureau.getByRole("dialog", { name: /^Retirer l'accès de/ });
  await boite.waitFor({ timeout: 5000 });
  await t.envoie(bureau, boite.getByRole("button", { name: "Oui, retirer l'accès" }));
  verifie(await membre().getByRole("button", { name: "Rendre l'accès" }).count() === 1 && (await membre().getAttribute("class")).includes("membre-inactif"),
    "l'accès est retiré : « Rendre l'accès » le lui rouvrirait");
  verifie(await bureau.locator("#lien-acces").count() === 0, "son lien n'est plus affiché");
  await capture(bureau, "cb-ocre-equipe-acces-retire");
  verifie(sql(`select m.actif from plateforme.membres m join auth.users u on u.id = m.user_id where m.boutique_id = '${OCRE.id}' and u.email = '${INVITEE}'`) === "f",
    "en base : l'invitée n'a plus accès");
  // L'équipe revient comme avant l'essai : le compte d'essai est effacé.
  await effaceCompte(uid);
  verifie(sql(`select count(*) from auth.users where email = '${INVITEE}'`) === "0"
    && sql(`select count(*) from plateforme.membres where boutique_id = '${OCRE.id}' and user_id = '${uid}'`) === "0", "le compte d'essai de l'invitée est effacé");
});
await ctxBureau.close();
await ctxOcre.close();

/* ================================================================== */
console.log("\n== 4. Dar Alia : packs, compte pro, transporteur, colis ==");

const ctxDar = await navigateur.newContext(BUREAU);
const dar = await ctxDar.newPage();
t.espion(dar, "dar-alia");

await etape("la gérante de Dar Alia entre dans son backoffice", async () => {
  const mode = await seConnecte(dar, C, DAR.email, MDP);
  await dar.waitForURL(new RegExp(`/gestion/${DAR.slug}`), { timeout: 15000 });
  verifie(new URL(dar.url()).pathname.startsWith(`/gestion/${DAR.slug}`), `la gérante est dans le backoffice de Dar Alia (double authentification : ${mode})`);
});

/** La valeur d'un produit choisi dans un formulaire de pack : l'option dont le libellé commence par son nom. */
async function choisitProduit(form, place, nom) {
  const select = form.locator("select[name=produit]").nth(place);
  const valeur = await select.locator("option").evaluateAll((os, n) => os.find((o) => o.textContent.startsWith(`${n} — `))?.value ?? null, nom);
  if (!valeur) throw new Error(`« ${nom} » n'est pas proposé dans le pack`);
  await select.selectOption(valeur);
}
const millimes = (texte) => Number(String(texte).replace(/[^\d]/g, ""));
const carteLot = () => dar.locator(".lot-carte-bo", { has: dar.locator(".lot-nom", { hasText: PACK }) });

await etape("un pack composé : deux bougies et leurs photophores, moins cher qu'à l'unité", async () => {
  await dar.goto(`${BD}/promotions/packs`, { waitUntil: "networkidle" });
  verifie((await dar.locator("h1").innerText()).includes("Promotions") && (await dar.locator(".onglets [aria-current=page]").innerText()).includes("Packs"),
    "l'écran des packs s'ouvre (module ouvert), dans les onglets des promotions");
  const f = dar.locator("#nouveau form");
  await clic(dar, f.getByLabel("Le nom du pack"));
  await tape(dar, PACK);
  await clic(dar, f.getByLabel(/Sa phrase sur la vitrine/));
  await tape(dar, "Pour les soirées d'hiver");
  await choisitProduit(f, 0, "Bougie parfumée en pot");
  await choisitProduit(f, 1, "Photophores en verre, lot de trois");
  const bilan = espaces(await f.locator(".lot-bilan").innerText());
  const valeur = millimes(bilan.match(/Achetés un à un : ([\d\s,]+) TND/)?.[1] ?? "");
  verifie(valeur > 0, `le formulaire dit ce que valent les deux, achetés un à un (« ${bilan} »)`);
  // Trop cher : le formulaire le dit, la base le refuse.
  await clic(dar, f.getByLabel("Le prix du pack"));
  await tape(dar, String(Math.ceil(valeur / 1000) + 5));
  verifie((await f.locator(".lot-bilan-refus").innerText().catch(() => "")).includes("Le pack doit coûter moins que"), "un prix au-dessus de leur valeur : le formulaire le dit");
  await t.envoie(dar, f.getByRole("button", { name: "Mettre le pack en vente" }));
  const refusPack = espaces(await erreur(dar));
  const packsEnBase = () => sql(`select count(*) from public.lots where boutique_id = '${DAR.id}' and nom = '${PACK.replace(/'/g, "''")}'`);
  verifie(refusPack.includes("Le pack doit coûter moins que ses produits achetés un à un") && await carteLot().count() === 0 && packsEnBase() === "0",
    `envoyé quand même : refusé par la base, aucun pack créé, ni à l'écran ni en base (« ${refusPack} »)`);
  // Le bon prix : ce qui reste tapé est repris, le prix corrigé.
  const f2 = dar.locator("#nouveau form");
  const nom = f2.getByLabel("Le nom du pack");
  if ((await nom.inputValue()) !== PACK) {
    await nom.fill("");
    await clic(dar, nom);
    await tape(dar, PACK);
  } else note("INFO  ", "refusé, le formulaire garde le nom tapé");
  await choisitProduit(f2, 0, "Bougie parfumée en pot");
  await choisitProduit(f2, 1, "Photophores en verre, lot de trois");
  const prix = Math.floor(valeur / 1000) - 10;
  const champPrix = f2.getByLabel("Le prix du pack");
  await champPrix.fill("");
  await clic(dar, champPrix);
  await tape(dar, String(prix));
  verifie((await f2.locator(".lot-bilan-gain").innerText()).includes("Le client économise"), `le formulaire dit ce que le client économise (« ${espaces(await f2.locator(".lot-bilan-gain").innerText())} »)`);
  await capture(dar, "cb-dar-pack-compose");
  await t.envoie(dar, f2.getByRole("button", { name: "Mettre le pack en vente" }));
  verifie((await message(dar)).includes(`« ${PACK} » est en vente : le panier l'applique déjà`), `il est en vente (« ${espaces(await message(dar))} »)`);
  const c = carteLot();
  verifie((await c.getAttribute("data-etat")) === "actif" && (await c.locator(".lot-vignette").count()) === 2, "sa carte, parmi « En vente », avec ses deux produits");
  const offre = espaces(await c.locator(".pm-offre").innerText());
  verifie(millimes(offre.split("au lieu de")[0]) === prix * 1000 && millimes(offre.split("au lieu de")[1]?.split("−")[0] ?? "") === valeur,
    `son prix face à leur valeur (« ${offre} »)`);
  verifie((await c.locator(".pm-chiffres").innerText()).includes("Pas encore vendu."), "pas encore vendu");
  const enBase = sql(`select actif || '|' || prix_millimes from public.lots where boutique_id = '${DAR.id}' and nom = '${PACK.replace(/'/g, "''")}'`);
  verifie(enBase === `true|${prix * 1000}`, `en base : en vente, à ${prix} TND (${enBase})`);
  await capture(dar, "cb-dar-pack-en-vente", true);
});

await etape("le pack changé, coupé, remis en vente, puis retiré", async () => {
  let c = carteLot();
  await clic(dar, c.locator("summary", { hasText: "Changer" }));
  const f = c.locator("form.lot-form");
  const champ = f.getByLabel("Le prix du pack");
  const ancien = millimes(await champ.inputValue());
  await champ.fill("");
  await clic(dar, champ);
  const nouveau = ancien / 1000 - 5;
  await tape(dar, String(nouveau));
  await t.envoie(dar, f.getByRole("button", { name: "Enregistrer le pack" }));
  verifie((await message(dar)).includes(`« ${PACK} » enregistré.`), `changé (« ${espaces(await message(dar))} »)`);
  c = carteLot();
  verifie(millimes((await c.locator(".pm-offre").innerText()).split("au lieu de")[0]) === nouveau * 1000, `la carte dit le nouveau prix (${nouveau} TND)`);
  await t.envoie(dar, c.getByRole("button", { name: "Couper" }));
  verifie((await message(dar)).includes(`« ${PACK} » coupé : le panier ne l'applique plus.`), "coupé");
  verifie((await carteLot().getAttribute("data-etat")) === "coupe" && (await dar.locator("section[aria-labelledby=t-coupes] .lot-nom", { hasText: PACK }).count()) === 1,
    "il passe parmi les « Coupés »");
  await t.envoie(dar, carteLot().getByRole("button", { name: "Remettre en vente" }));
  verifie((await message(dar)).includes(`« ${PACK} » est de nouveau en vente.`) && (await carteLot().getAttribute("data-etat")) === "actif", "remis en vente");
  const lotId = sql(`select id from public.lots where boutique_id = '${DAR.id}' and nom = '${PACK.replace(/'/g, "''")}'`);
  await clic(dar, carteLot().getByRole("button", { name: "Retirer" }));
  const boite = dar.getByRole("dialog", { name: `Retirer le pack « ${PACK} » ?` });
  await boite.waitFor({ timeout: 5000 });
  verifie((await boite.innerText()).includes("« Couper » le retire de la vente sans le perdre"), "retirer demande d'abord, et propose « Couper »");
  await t.envoie(dar, boite.getByRole("button", { name: "Oui, retirer le pack" }));
  verifie((await message(dar)).includes(`« ${PACK} » retiré. Les commandes passées gardent son nom.`), "retiré");
  verifie(await carteLot().count() === 0, "il quitte l'écran");
  verifie(/^[0-9a-f-]{36}$/.test(lotId) && sql(`select count(*) from public.lots where boutique_id = '${DAR.id}' and id = '${lotId}'`) === "0", "en base : le pack n'existe plus");
  // Ce que la route refuse d'elle-même.
  const g = await brut(ctxDar, C, "POST", `/gestion/${DAR.slug}/promotions/packs/action`, { formulaire: { geste: "envoler", lot_id: "00000000-0000-4000-8000-000000000000" } });
  verifie(g.status === 303 && g.location.includes("erreur=Geste inconnu."), "un geste inconnu : refusé");
  const i = await brut(ctxDar, C, "POST", `/gestion/${DAR.slug}/promotions/packs/action`, { formulaire: { geste: "couper", lot_id: "pas-un-pack" } });
  verifie(i.status === 303 && i.location.includes("erreur=Pack inconnu."), "un pack illisible : refusé");
  const o = await brut(ctxDar, C, "POST", `/gestion/${DAR.slug}/promotions/packs/action`, { formulaire: { geste: "couper" }, origine: "https://ailleurs.example" });
  verifie(o.status === 403, `un envoi venu d'un autre site : refusé (HTTP ${o.status})`);
});

await etape("une cliente demande un compte professionnel sur la vitrine", async () => {
  const ctxCliente = await navigateur.newContext(TELEPHONE);
  const v = await ctxCliente.newPage();
  t.espion(v, "cliente-pro");
  await v.goto(`${MAISON}/compte`, { waitUntil: "networkidle" });
  await touche(v, v.getByLabel("Téléphone"));
  await tape(v, `${TEL_PRO.slice(0, 2)} ${TEL_PRO.slice(2, 5)} ${TEL_PRO.slice(5)}`);
  await touche(v, v.getByRole("button", { name: "Recevoir le code" }));
  await v.getByLabel("Code reçu par SMS").waitFor({ timeout: 10000 });
  await tape(v, await codeRecu(TEL_PRO));
  await v.locator(".compte-menu").waitFor({ timeout: 15000 });
  await touche(v, v.locator(".compte-nav a", { hasText: "Mes commandes" }));
  const espace = v.locator(".pro-espace");
  await espace.waitFor({ timeout: 15000 });
  verifie((await espace.innerText()).includes("Vous êtes un professionnel"), "connectée, son compte l'invite à demander un compte pro");
  await touche(v, espace.getByRole("button", { name: "Demander un compte pro" }));
  await touche(v, v.getByLabel("Raison sociale"));
  await tape(v, RAISON_PRO);
  await touche(v, v.getByLabel("Matricule fiscal"));
  await tape(v, "1234567A/M/000");
  await touche(v, v.getByLabel("Métier"));
  await tape(v, "Maison d'hôtes");
  await touche(v, v.getByLabel("Un mot pour la boutique"));
  await tape(v, "Pour équiper nos six chambres à Sidi Bou Saïd.");
  await capture(v, "cb-vitrine-demande-pro");
  await touche(v, espace.getByRole("button", { name: "Envoyer la demande" }));
  await v.locator(".pro-espace[data-statut=demande]").waitFor({ timeout: 10000 });
  verifie((await v.locator(".pro-espace").innerText()).includes("Demande envoyée"), "la demande part, la page le dit");
  // Deux semaines sans réponse : elle relance d'un geste, une fois par 48 heures (alpha, clients N033).
  await v.reload({ waitUntil: "networkidle" });
  await espace.waitFor({ timeout: 15000 });
  verifie(await espace.getByRole("button", { name: "Relancer la boutique" }).count() === 0, "envoyée à l'instant : rien à relancer");
  sql(`update public.comptes_pro set demande_le = now() - interval '14 days', prevenue_le = now() - interval '14 days' where boutique_id = '${DAR.id}' and raison_sociale = '${RAISON_PRO.replace(/'/g, "''")}'`);
  await v.reload({ waitUntil: "networkidle" });
  await espace.waitFor({ timeout: 15000 });
  // Au milieu de l'écran : en haut, l'en-tête de la vitrine le couvrirait.
  await espace.getByRole("button", { name: "Relancer la boutique" }).evaluate((b) => b.scrollIntoView({ block: "center" }));
  await capture(v, "cb-vitrine-pro-relancer");
  await touche(v, espace.getByRole("button", { name: "Relancer la boutique" }));
  await v.getByText("la boutique est prévenue de nouveau").waitFor({ timeout: 10000 });
  verifie(await espace.getByRole("button", { name: "Relancer la boutique" }).count() === 0, "relancée : une fois suffit pour deux jours");
  await capture(v, "cb-vitrine-pro-relancee");
  await ctxCliente.close();
});

await etape("la gérante valide le compte professionnel", async () => {
  await dar.goto(`${BD}/clients`, { waitUntil: "networkidle" });
  await dar.goto(`${BD}/clients/pros`, { waitUntil: "networkidle" });
  verifie((await dar.locator("h1").innerText()).includes("Comptes professionnels"), "l'écran des comptes pro s'ouvre (module ouvert)");
  verifie((await dar.locator(".onglets [aria-current=page]").innerText()).includes("Demandes"), "les demandes d'abord");
  const ligne = dar.locator("li.pro-ligne", { hasText: RAISON_PRO });
  const texte = espaces(await ligne.innerText());
  verifie(texte.includes("1234567A/M/000") && texte.includes("Maison d'hôtes") && texte.includes("six chambres") && texte.includes(TEL_PRO.slice(-3)),
    `ce qu'elle a écrit : matricule, métier, son mot, son téléphone (« ${texte.slice(0, 150)} »)`);
  verifie((await ligne.getAttribute("data-statut")) === "demande" && /Relancé/.test(texte), "en attente de décision, et la liste dit qu'elle a relancé");
  await capture(dar, "cb-dar-pros-demande", true);
  await t.envoie(dar, ligne.getByRole("button", { name: "Valider" }));
  verifie((await message(dar)).includes("Compte professionnel ouvert : ses prix pro s'affichent dès sa prochaine visite."), `validé (« ${espaces(await message(dar))} »)`);
  // La réponse part au client si la boutique lui écrit ; sinon l'écran dit à l'équipe de le prévenir (testeurs du 23/12, N033).
  verifie(/Le client est prévenu par|Aucun message n'est parti/.test(espaces(await message(dar))), "et l'écran dit si le client l'apprend par un message");
  // Rien n'a pu partir : le message WhatsApp est là, déjà écrit (alpha, clients N033).
  if (/Aucun message n'est parti/.test(espaces(await message(dar)))) {
    const lien = decodeURIComponent(await dar.locator("a.pro-a-dire").getAttribute("href"));
    verifie(/Votre compte professionnel est ouvert/.test(lien) && lien.includes(TEL_PRO), `à lui envoyer sur WhatsApp : « ${lien.split("text=")[1]?.slice(0, 110)}… »`);
    await capture(dar, "cb-dar-pro-a-dire", true);
  } else note("un message est parti tout seul : pas de WhatsApp à proposer");
  verifie(await dar.locator("li.pro-ligne", { hasText: RAISON_PRO }).count() === 0, "il quitte les demandes");
  await clic(dar, dar.locator(".onglets a", { hasText: "Comptes ouverts" }));
  await dar.waitForURL(/filtre=valides/);
  await dar.waitForLoadState("networkidle");
  verifie((await dar.locator("li.pro-ligne", { hasText: RAISON_PRO }).getAttribute("data-statut")) === "valide", "il est parmi les comptes ouverts");
  verifie(sql(`select statut from public.comptes_pro where boutique_id = '${DAR.id}' and raison_sociale = '${RAISON_PRO.replace(/'/g, "''")}'`) === "valide", "en base : validé");
  await capture(dar, "cb-dar-pros-valides");
});

/* Le compte transporteur de Dar Alia tel qu'il était avant l'essai (sa ligne entière, clé chiffrée
   comprise), rebranché tel quel à la fin ; null s'il n'y en avait pas. */
const compteTransporteur = () => sql(`select row_to_json(t)::text from plateforme.transporteurs_comptes t where boutique_id = '${DAR.id}'`) || null;
let transporteurAvant = null;

await etape("le transporteur connecté : une clé manquante refusée, la simulation branchée", async () => {
  await dar.goto(`${BD}/reglages/livraison`, { waitUntil: "networkidle" });
  const s = () => dar.locator("section:has(#t-transporteur)");
  transporteurAvant = compteTransporteur();
  if (transporteurAvant) {
    note("INFO  ", `un transporteur était déjà branché (${JSON.parse(transporteurAvant).transporteur}) : retiré le temps de l'essai, rebranché à la fin`);
    await t.clic(dar, s().getByRole("button", { name: "Retirer le transporteur" }));
    await t.envoie(dar, dar.getByRole("button", { name: "Oui, retirer", exact: true }));
  }
  await s().locator("#tr-transporteur").selectOption("intigo");
  await t.envoie(dar, s().getByRole("button", { name: "Brancher" }));
  verifie((await s().innerText()).includes("La clé d'API Intigo est illisible : copiez-la entière depuis votre espace Intigo."), "Intigo sans clé : refusé, dans la carte du transporteur");
  await s().locator("#tr-transporteur").selectOption("simulation");
  await clic(dar, s().locator("label.opt", { hasText: "Essai" }));
  await t.envoie(dar, s().getByRole("button", { name: "Brancher" }));
  const texte = espaces(await s().innerText());
  verifie(texte.includes("Simulation (essai, sans transporteur) branché : sur une commande à préparer, « Créer le colis » relève le numéro de suivi."),
    "la simulation est branchée, et l'écran dit ce que ça change");
  verifie(texte.includes("Mode Essai") && (await s().getByRole("button", { name: "Retirer le transporteur" }).count()) === 1, "la carte montre le transporteur, son mode, et « Retirer »");
  const compte = sql(`select transporteur || '|' || mode || '|' || (cle_chiffree is null) from plateforme.transporteurs_comptes where boutique_id = '${DAR.id}'`);
  verifie(compte === "simulation|essai|true", `en base : le compte transporteur de Dar Alia, sans clé (${compte})`);
  await capture(dar, "cb-dar-transporteur-branche");
});

let numero = null;
let colisHistorique = null; // la ligne d'historique du colis, relue après l'annulation
const stockDe = () => Number(sql(`select coalesce(sum(v.stock), 0) from public.variantes v join public.produits p on p.id = v.produit_id
  where p.boutique_id = '${DAR.id}' and p.nom_fr in ('Bougie parfumée en pot', 'Mug en grès émaillé')`));
let stockAvant = null;
const ctxTel = await navigateur.newContext(TELEPHONE);
await ctxTel.addCookies(await ctxDar.cookies());
const tel = await ctxTel.newPage();
t.espion(tel, "dar-alia-telephone");

await etape("au téléphone : une commande prise par appel, confirmée", async () => {
  stockAvant = stockDe();
  await tel.goto(`${BD}/commandes/nouvelle`, { waitUntil: "networkidle" });
  await touche(tel, tel.locator(".sc-canal", { hasText: "Téléphone" }));
  await touche(tel, tel.getByLabel("Numéro du client"));
  await tape(tel, `${TEL_COMMANDE.slice(0, 2)} ${TEL_COMMANDE.slice(2, 5)} ${TEL_COMMANDE.slice(5)}`);
  await tel.locator(".sc-client", { hasText: "Nouveau client" }).waitFor({ timeout: 10000 });
  await touche(tel, tel.getByLabel("Nom", { exact: true }));
  await tape(tel, "Amira Gharbi");
  await touche(tel, tel.getByRole("combobox", { name: "Chercher un article" }));
  await tape(tel, "bougie parfumée");
  await tel.locator(".sc-resultat").first().waitFor({ timeout: 10000 });
  await touche(tel, tel.locator(".sc-resultat").first());
  await touche(tel, tel.getByLabel("Adresse", { exact: true }));
  await tape(tel, "7 rue de Marseille");
  await touche(tel, tel.getByLabel("Ville ou délégation"));
  await tape(tel, "Tunis");
  await tel.getByLabel("Gouvernorat").selectOption("tunis");
  const confirme = tel.getByLabel(/Le client a confirmé sa commande/);
  if (!(await confirme.isChecked())) await touche(tel, tel.getByText("Le client a confirmé sa commande"));
  const barre = tel.locator(".sc-barre");
  verifie(await attend(async () => !(await barre.getByRole("button", { name: "Enregistrer", exact: true }).isDisabled())), "le total et « Enregistrer » sous le pouce");
  await capture(tel, "cb-dar-saisie-telephone");
  await t.envoie(tel, barre.getByRole("button", { name: "Enregistrer", exact: true }));
  await tel.getByText("Commande enregistrée.").waitFor({ timeout: 15000 });
  numero = decodeURIComponent(new URL(tel.url()).pathname.split("/").pop());
  verifie(/^DAR-/.test(numero) && (await tel.locator("#action-titre").innerText()).includes("Préparer et expédier"), `la commande ${numero} est enregistrée, confirmée : à préparer`);
  verifie(stockDe() === stockAvant - 1, "en base : une bougie réservée");
});

await etape("au rappel, la cliente ajoute un mug : l'article cherché dans le catalogue", async () => {
  if (!numero) return verifie(false, "pas de commande");
  const bouton = tel.getByRole("button", { name: "Modifier les articles" });
  await touche(tel, bouton);
  const catalogue = tel.waitForResponse((r) => r.url().endsWith(`/gestion/${DAR.slug}/commandes/nouvelle/catalogue`));
  await touche(tel, tel.getByRole("button", { name: "Ajouter un article" }));
  const reponse = await catalogue;
  const produits = (await reponse.json()).produits ?? [];
  const mug = produits.find((p) => p.nom === "Mug en grès émaillé");
  verifie(reponse.status() === 200 && produits.length >= 10 && mug?.variantes?.length === 1,
    `le catalogue arrive à la demande (${produits.length} produits, le mug parmi eux, en une déclinaison)`);
  const prixMug = Number(mug?.variantes?.[0]?.prix_millimes ?? NaN);
  const [sousTotalAvant, totalAvant] = sql(`select sous_total_millimes || '|' || total_millimes from public.commandes
                                            where boutique_id = '${DAR.id}' and numero = '${numero}'`).split("|").map(Number);
  verifie((reponse.headers()["cache-control"] ?? "").includes("no-store"), "jamais gardé en cache (le stock change)");
  await tape(tel, "mug");
  const trouve = tel.locator(".bo-modif-trouves button", { hasText: "Mug en grès émaillé" });
  await trouve.waitFor({ timeout: 5000 });
  await touche(tel, trouve);
  verifie(await tel.locator(".bo-modif-ajout", { hasText: "Mug en grès émaillé" }).count() === 1, "le mug s'ajoute, marqué « ajouté »");
  await touche(tel, tel.getByRole("button", { name: "Voir le nouveau total" }));
  const total = tel.locator(".bo-modif-total .bo-total dd");
  await total.waitFor({ timeout: 10000 });
  // Le chiffrage, ligne par ligne : le sous-total gagne le prix du mug, le total en découle, l'ancien est barré.
  const chiffrage = Object.fromEntries(await tel.locator(".bo-modif-total > div").evaluateAll((ds) =>
    ds.map((d) => [d.querySelector("dt")?.textContent.trim(), d.querySelector("dd")?.textContent.trim()])));
  const sousTotal = millimes(chiffrage["Sous-total"]);
  const livraison = chiffrage.Livraison === "Offerte" ? 0 : millimes(chiffrage.Livraison);
  const remise = chiffrage.Remise ? millimes(chiffrage.Remise) : 0;
  const ancienTotal = millimes(await total.locator("s").innerText());
  const nouveauTotal = millimes(await total.locator("b").innerText());
  verifie(sousTotal === sousTotalAvant + prixMug && nouveauTotal === sousTotal + livraison - remise && ancienTotal === totalAvant,
    `le nouveau total, avant d'enregistrer : sous-total ${sousTotalAvant} + ${prixMug} (le mug) = ${sousTotal} millimes, total ${ancienTotal} → ${nouveauTotal} (${espaces(await total.innerText())})`);
  verifie(await tientDansLEcran(tel), "rien ne déborde au téléphone");
  await capture(tel, "cb-dar-modifier-articles");
  await touche(tel, tel.getByRole("button", { name: "Enregistrer la modification" }));
  await tel.waitForURL(/fait=modifiee/, { timeout: 15000 });
  await tel.waitForLoadState("networkidle");
  verifie((await tel.locator(".bo-article").allInnerTexts()).some((x) => x.includes("Mug en grès émaillé")), "la fiche liste maintenant le mug");
  verifie(stockDe() === stockAvant - 2, "en base : le mug réservé aussi");
  const totalEnregistre = Number(sql(`select total_millimes from public.commandes where boutique_id = '${DAR.id}' and numero = '${numero}'`));
  verifie(totalEnregistre === nouveauTotal, `en base : le total annoncé avant d'enregistrer est celui de la commande (${totalEnregistre} millimes)`);
  // La route elle-même : sans session, rien ; avec, le catalogue de la boutique seulement.
  const sans = await brut(null, C, "GET", `/gestion/${DAR.slug}/commandes/nouvelle/catalogue`);
  verifie(sans.status === 401 && JSON.parse(sans.corps).produits.length === 0, `sans session : 401, aucun produit (HTTP ${sans.status})`);
  const ailleurs = await brut(ctxTel, C, "GET", `/gestion/${OCRE.slug}/commandes/nouvelle/catalogue`);
  verifie(ailleurs.status === 404, `le catalogue d'une autre boutique : 404 (HTTP ${ailleurs.status})`);
});

await etape("le colis créé chez le transporteur, son suivi noté sur la commande", async () => {
  if (!numero) return verifie(false, "pas de commande");
  const bouton = tel.getByRole("button", { name: /^Créer le colis chez Simulation/ });
  verifie(await bouton.isVisible(), "un transporteur branché : « Créer le colis chez Simulation… » sur la commande à préparer");
  // Avant le colis, rien n'est engagé après la confirmation : elle se défait encore.
  const defaire = tel.locator("section.bo-defaire");
  verifie(await defaire.count() === 1 && (await defaire.getAttribute("data-possible")) !== null
    && espaces(await defaire.locator("h2").innerText()) === "« Confirmée » par erreur ?" && await defaire.getByRole("button", { name: "Défaire" }).count() === 1,
  "avant le colis, « Confirmée » se défait encore");
  await bouton.scrollIntoViewIfNeeded();
  await t.envoie(tel, () => bouton.tap());
  await tel.waitForLoadState("networkidle");
  verifie(new URL(tel.url()).searchParams.get("fait") === "colis", `la fiche revient avec « fait=colis » (${new URL(tel.url()).search})`);
  verifie((await tel.locator("main").innerText()).includes("Colis créé chez le transporteur : son numéro de suivi est noté ci-dessous."), "la fiche dit que le colis est créé");
  const suivi = await tel.locator("#suivi").inputValue();
  verifie(/^SIM-\d{8}$/.test(suivi), `le numéro de suivi est noté dans le formulaire d'expédition (${suivi})`);
  verifie(await tel.getByRole("button", { name: /^Créer le colis chez/ }).count() === 0, "le bouton s'en va : un seul colis par commande");
  const enBase = sql(`select coalesce(numero_suivi, '') || '|' || coalesce(transporteur, '') || '|' || statut from public.commandes where boutique_id = '${DAR.id}' and numero = '${numero}'`);
  verifie(enBase === `${suivi}|Simulation|confirmee`, `en base : le suivi et le transporteur, la commande toujours à préparer (${enBase})`);
  // L'historique le garde, avec son auteur : celle qui a aussi modifié les articles.
  colisHistorique = `Colis créé chez Simulation : suivi ${suivi}`;
  const lignes = tel.locator(".bo-journal > li");
  const colis = lignes.filter({ hasText: colisHistorique.replace(" : ", " — ") });
  const modifiee = lignes.filter({ hasText: "Modifiée — " });
  const auteurColis = espaces(await colis.locator(".bo-journal-auteur").innerText().catch(() => ""));
  verifie(await colis.count() === 1 && auteurColis !== "" && auteurColis !== "système" && auteurColis === espaces(await modifiee.locator(".bo-journal-auteur").innerText().catch(() => "")),
    `l'historique de la fiche garde le colis, avec son auteur (« ${espaces(await colis.innerText().catch(() => ""))} »)`);
  const evenement = sql(`select e.statut_avant || '>' || e.statut_apres || '|' || u.email from public.commande_evenements e
                           join public.commandes c on c.id = e.commande_id left join auth.users u on u.id = e.auteur_id
                          where c.boutique_id = '${DAR.id}' and c.numero = '${numero}' and e.commentaire = '${colisHistorique}'`);
  verifie(evenement === `confirmee>confirmee|${DAR.email}`, `en base : une ligne d'historique pour le colis, sans changer le statut, avec son auteur (${evenement})`);
  // Le colis existe chez le transporteur : la confirmation ne se défait plus, et la fiche dit pourquoi.
  verifie(await defaire.count() === 1 && (await defaire.getAttribute("data-possible")) === null
    && espaces(await defaire.locator("h2").innerText()) === "« Confirmée » ne se défait plus"
    && espaces(await defaire.locator(".aide").innerText()) === "Son colis est déjà créé chez le transporteur."
    && await defaire.getByRole("button", { name: "Défaire" }).count() === 0,
  `après le colis, « Confirmée » ne se défait plus (« ${espaces(await defaire.innerText().catch(() => ""))} »)`);
  const deux = await brut(ctxTel, C, "POST", `/gestion/${DAR.slug}/commandes/${encodeURIComponent(numero)}/colis`, {});
  verifie(deux.status === 303 && deux.location.includes("erreur=Cette commande a déjà son colis."), "un second colis pour la même commande : refusé");
  const o = await brut(ctxTel, C, "POST", `/gestion/${DAR.slug}/commandes/${encodeURIComponent(numero)}/colis`, { origine: "https://ailleurs.example" });
  verifie(o.status === 403, `un envoi venu d'un autre site : refusé (HTTP ${o.status})`);
  await capture(tel, "cb-dar-colis-cree", true);
});

await etape("la commande annulée : le stock revient", async () => {
  if (!numero) return verifie(false, "pas de commande");
  await touche(tel, tel.locator("details.bo-annuler > summary"));
  await touche(tel, tel.getByLabel("Motif de l'annulation"));
  await tape(tel, `Essai du transporteur (${ID})`);
  await t.envoie(tel, () => tel.locator("details.bo-annuler").getByRole("button", { name: "Annuler la commande" }).tap());
  await tel.waitForLoadState("networkidle");
  verifie((await tel.locator("main").innerText()).includes("Commande annulée. Le stock est rendu."), "annulée, la fiche le dit");
  const statut = sql(`select statut from public.commandes where boutique_id = '${DAR.id}' and numero = '${numero}'`);
  verifie(statut === "annulee", `en base : la commande est annulée (${statut})`);
  verifie(stockDe() === stockAvant, `en base : le stock est revenu (${stockAvant})`);
  if (colisHistorique) {
    verifie(await tel.locator(".bo-journal > li", { hasText: colisHistorique.replace(" : ", " — ") }).count() === 1, "annulée, la fiche rappelle encore le colis créé chez le transporteur");
  }
});
await ctxTel.close();

await etape("le transporteur retiré : le suivi s'écrit de nouveau à la main", async () => {
  await dar.goto(`${BD}/reglages/livraison`, { waitUntil: "networkidle" });
  const s = dar.locator("section:has(#t-transporteur)");
  await t.clic(dar, s.getByRole("button", { name: "Retirer le transporteur" }));
  await t.envoie(dar, dar.getByRole("button", { name: "Oui, retirer", exact: true }));
  const texte = espaces(await dar.locator("section:has(#t-transporteur)").innerText());
  verifie(texte.includes("Transporteur retiré : le transporteur et le suivi s'écrivent de nouveau à la main."), "retiré, l'écran le dit");
  verifie(await dar.locator("section:has(#t-transporteur)").getByRole("button", { name: "Brancher" }).count() === 1, "le formulaire pour brancher revient");
  verifie(sql(`select count(*) from plateforme.transporteurs_comptes where boutique_id = '${DAR.id}'`) === "0", "en base : plus de compte transporteur");
  const encore = await brut(ctxDar, C, "POST", `/gestion/${DAR.slug}/reglages/transporteur`, { formulaire: { geste: "retirer" } });
  verifie(encore.status === 303 && encore.location.includes("ok=Aucun transporteur à retirer."), "retirer une seconde fois : « Aucun transporteur à retirer. »");
  await capture(dar, "cb-dar-transporteur-retire");
  if (transporteurAvant) {
    sql(`insert into plateforme.transporteurs_comptes
         select * from json_populate_record(null::plateforme.transporteurs_comptes, $essai$${transporteurAvant}$essai$)`);
    verifie(compteTransporteur() === transporteurAvant, "le transporteur d'avant l'essai est rebranché tel quel");
  }
});
await ctxDar.close();

/* ================================================================== */
console.log("\n== 5. La console range : l'annonce, les modules ==");

await etape("l'annonce : fermée par l'artisan, puis supprimée", async () => {
  if (!annonceId) return verifie(false, "pas d'annonce publiée");
  await konsole.goto(`${K}/annonces`, { waitUntil: "networkidle" });
  const li = konsole.locator(".an-liste > li", { hasText: TITRE_ANNONCE });
  verifie(espaces(await li.locator(".an-meta").innerText()).includes("fermée par 1 personne"), "la console sait qu'une personne l'a fermée");
  await t.envoie(konsole, li.getByRole("button", { name: `Supprimer l'annonce ${TITRE_ANNONCE}` }));
  verifie((await message(konsole)).includes("Annonce supprimée."), "supprimée");
  verifie(sql(`select count(*) from plateforme.annonces where id = ${Number(annonceId)}`) === "0", "en base : l'annonce n'existe plus");
});

await etape("les modules recoupés comme au départ", async () => {
  for (const [code, nom] of allumes) {
    await konsole.goto(`${K}/boutiques/${DAR.slug}/modules`, { waitUntil: "networkidle" });
    await t.envoie(konsole, konsole.getByRole("button", { name: `Couper : ${nom}` }));
    verifie((await konsole.getByRole("status").first().innerText()).includes("coupé") && (await konsole.locator(`.md-module[data-module="${code}"]`).getAttribute("data-actif")) === null,
      `« ${nom} » recoupé pour Dar Alia`);
  }
  await capture(konsole, "cb-console-modules-recoupes", true);
});
await ctxConsole.close();

const ctxFin = await navigateur.newContext(BUREAU);
const fin = await ctxFin.newPage();
t.espion(fin, "dar-alia-fin");
await etape("Dar Alia, modules recoupés : plus de packs, les comptes pro gardés", async () => {
  await seConnecte(fin, C, DAR.email, MDP);
  if (allumes.some(([c]) => c === "promotions")) {
    const r = await brut(ctxFin, C, "GET", `/gestion/${DAR.slug}/promotions/packs`);
    verifie(r.status === 404 || (r.status === 200 && r.corps.includes("Le module est coupé")), `les packs : module coupé (HTTP ${r.status})`);
  }
  if (allumes.some(([c]) => c === "comptes_pro")) {
    await fin.goto(`${BD}/clients/pros?filtre=valides`, { waitUntil: "networkidle" });
    verifie((await fin.locator("main").innerText()).includes("Le module est coupé : aucun prix pro ne s'applique.")
      && (await fin.locator("li.pro-ligne", { hasText: RAISON_PRO }).count()) === 1, "les comptes pro restent lisibles, le module coupé le dit");
    await capture(fin, "cb-dar-pros-module-coupe");
  }
});
await ctxFin.close();

/* ================================================================== */
console.log("\n== 6. Escale Bagages : ce que la boutique dit à Google, et ses conseils ==");

const ESCALE = { slug: "escale-bagages", email: "gerant@escale.test", nom: "Escale Bagages" };
ESCALE.id = idDe(ESCALE.slug);
const BE = `${C}/gestion/${ESCALE.slug}`;
const VALISES = t.adresse("valises.localhost");
const RIGIDES = sql(`select id from public.categories where boutique_id = '${ESCALE.id}' and slug = 'valises-rigides'`);
const TITRE_RAYON = `Valises rigides — essai ${ID}`;
const DESCRIPTION_RAYON = `Essai du parcours ${ID} : la description du rayon des valises rigides, écrite pour Google au backoffice.`;
const TITRE_CONSEIL = `Comment ranger sa valise (${ID})`;
const SLUG_CONSEIL = `comment-ranger-sa-valise-${ID}`;
// Le journal d'avant ce passage : ce que la section y ajoute se lit au-delà.
const journalAvant = sql(`select coalesce(max(id), 0) from plateforme.journal_audit where boutique_id = '${ESCALE.id}'`);
const lisTitre = (html) => (/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "").replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
const lisDescription = (html) => (/<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "").replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
const reglageMenu = () => sql(`select coalesce((select valeur::text from public.reglages where boutique_id = '${ESCALE.id}' and cle = 'vitrine.conseils_menu'), 'false')`);

await sansDoubleAuthentification(ESCALE.email);
const ctxEscale = await navigateur.newContext(BUREAU);
const escale = await ctxEscale.newPage();
t.espion(escale, "escale-bagages");
const apercu = () => escale.frames().find((f) => f.url().startsWith(VALISES));
const statutEditeur = () => escale.locator(".ap-statut").innerText().catch(() => "");

await etape("la gérante d'Escale Bagages entre dans son backoffice", async () => {
  const mode = await seConnecte(escale, C, ESCALE.email, MDP);
  await escale.waitForURL(new RegExp(`/gestion/${ESCALE.slug}`), { timeout: 15000 });
  verifie(new URL(escale.url()).pathname.startsWith(`/gestion/${ESCALE.slug}`), `la gérante est dans le backoffice d'Escale Bagages (double authentification : ${mode})`);
});

await etape("« Vos fiches, vues par Google » : les rayons dont la description manque, ou est trop courte", async () => {
  await escale.goto(`${BE}/produits/referencement`, { waitUntil: "networkidle" });
  const section = escale.locator("section[aria-labelledby='seo-rayons-titre']");
  const texte = espaces(await section.innerText());
  const liens = section.locator("a.seo-fiche");
  const n = await liens.count();
  // Les rayons de la démo ont des descriptions de 29 à 65 caractères : tous sous les 80 conseillés.
  verifie(/\d+ rayons? sur \d+ en vitrine/.test(texte) && n > 0 && texte.includes("moins de 80 caractères"),
    `la section « Les rayons » : ${n} rayon(s) à compléter (« ${texte.slice(0, 120)}… »)`);
  const rigides = section.locator(`a.seo-fiche[href$="#rayon-${RIGIDES}"]`);
  verifie(await rigides.count() === 1 && /Description de \d+ caractères/.test(await rigides.innerText()), "« Valises rigides » y est, avec la longueur de sa description");
  await capture(escale, "cb-escale-referencement-rayons");
  await clic(escale, rigides);
  await escale.waitForURL((u) => u.pathname === `/gestion/${ESCALE.slug}/produits/rayons` && u.hash === `#rayon-${RIGIDES}`, { timeout: 10000 });
  verifie(await escale.locator(`#rayon-${RIGIDES}`).isVisible(), "un clic mène à la ligne du rayon, dans Rayons");
});

let rayonAvant = null;
await etape("un rayon dit à Google : l'aperçu suit la frappe ; enregistré, la vitrine le sert", async () => {
  rayonAvant = sql(`select coalesce(meta_titre_fr, '') || '|' || coalesce(meta_description_fr, '') from public.categories where id = '${RIGIDES}'`);
  if (rayonAvant !== "|") note("INFO  ", `« Valises rigides » avait déjà un titre ou une description pour Google (${rayonAvant}) : ils sont remis à la fin`);
  const ligne = escale.locator(`#rayon-${RIGIDES}`);
  await clic(escale, ligne.locator("details.ft-modifier > summary").first());
  const google = ligne.locator(`form#google-${RIGIDES}`);
  await google.waitFor({ timeout: 5000 });
  const titreApercu = google.locator(".pf-google-titre");
  verifie((await titreApercu.innerText()).trim() === "Valises rigides | Escale Bagages" || rayonAvant !== "|",
    `vide, l'aperçu montre le titre que la vitrine compose (« ${(await titreApercu.innerText()).trim()} »)`);
  const champTitre = google.locator(`#google-${RIGIDES}-titre`);
  const champDescription = google.locator(`#google-${RIGIDES}-description`);
  await champTitre.fill("");
  await clic(escale, champTitre);
  await tape(escale, TITRE_RAYON);
  await champDescription.fill(DESCRIPTION_RAYON);
  verifie((await titreApercu.innerText()).trim() === TITRE_RAYON && (await google.locator(".pf-google-texte").innerText()).trim() === DESCRIPTION_RAYON,
    "l'aperçu du résultat suit la frappe");
  const compte = espaces(await google.locator(`#google-${RIGIDES}-description-compte`).innerText());
  verifie(compte.startsWith(`${[...DESCRIPTION_RAYON].length} / 150`), `le compteur : « ${compte} »`);
  await capture(escale, "cb-escale-rayon-google");
  await t.envoie(escale, google.getByRole("button", { name: "Enregistrer pour Google" }));
  const dit = espaces(await escale.locator(`#rayon-${RIGIDES} .message-succes`).innerText().catch(() => ""));
  verifie(dit.includes("Google le lira"), `« ${dit} »`);
  verifie(sql(`select meta_titre_fr || '|' || meta_description_fr from public.categories where id = '${RIGIDES}'`) === `${TITRE_RAYON}|${DESCRIPTION_RAYON}`,
    "en base : le titre et la description du rayon pour Google");
  const rayon = await brut(null, VALISES, "GET", "/categorie/valises-rigides");
  verifie(rayon.status === 200 && lisTitre(rayon.corps) === TITRE_RAYON && lisDescription(rayon.corps) === DESCRIPTION_RAYON,
    `la vitrine les sert aussitôt : <title> « ${lisTitre(rayon.corps)} », sans le nom de la boutique ajouté une seconde fois`);
});

await etape("le rayon les reperd : la vitrine recompose son titre et sa description", async () => {
  const [titre, description] = rayonAvant === null ? ["", ""] : rayonAvant.split("|");
  await escale.goto(`${BE}/produits/rayons#rayon-${RIGIDES}`, { waitUntil: "networkidle" });
  const ligne = escale.locator(`#rayon-${RIGIDES}`);
  await clic(escale, ligne.locator("details.ft-modifier > summary").first());
  const google = ligne.locator(`form#google-${RIGIDES}`);
  await google.locator(`#google-${RIGIDES}-titre`).fill(titre);
  await google.locator(`#google-${RIGIDES}-description`).fill(description);
  await t.envoie(escale, google.getByRole("button", { name: "Enregistrer pour Google" }));
  verifie(sql(`select coalesce(meta_titre_fr, '') || '|' || coalesce(meta_description_fr, '') from public.categories where id = '${RIGIDES}'`) === `${titre}|${description}`,
    "en base : comme avant le passage");
  const rayon = await brut(null, VALISES, "GET", "/categorie/valises-rigides");
  verifie(rayon.status === 200 && (titre ? lisTitre(rayon.corps) === titre : lisTitre(rayon.corps).includes("Escale Bagages")) && lisDescription(rayon.corps).length >= 50,
    `la vitrine recompose : « ${lisTitre(rayon.corps)} »`);
});

await etape("l'éditeur de la vitrine : une page dite à Google, l'aperçu la sert ; le brouillon abandonné", async () => {
  await escale.goto(`${BE}/apparence?panneau=pages`, { waitUntil: "networkidle" });
  if (!(await statutEditeur()).includes("version publiée")) {
    note("INFO  ", `l'éditeur d'Escale Bagages avait un brouillon (« ${espaces(await statutEditeur())} ») : il est abandonné d'abord`);
    await clic(escale, escale.locator(".ap-abandon"));
    await attend(async () => (await statutEditeur()).includes("version publiée"), 10000);
  }
  await clic(escale, escale.locator('#ap-panneau-pages .pp-item[data-page="bagage-cabine"] .pp-ligne'));
  const google = escale.locator("#ap-panneau-pages fieldset.pp-google");
  await google.waitFor({ timeout: 8000 });
  const description = `Essai du parcours ${ID} : la page « Bagage cabine » décrite pour Google dans l'éditeur.`;
  await google.locator("#pp-google-description").fill(description);
  verifie((await google.locator(".pf-google-texte").innerText()).trim() === description, "« Dans Google » : l'aperçu du résultat suit la frappe");
  verifie(await attend(async () => (await escale.locator("#ap-panneau-pages .pp-etat-envoi").innerText().catch(() => "")).includes("Dans le brouillon"), 12000),
    "la page s'enregistre d'elle-même dans le brouillon");
  verifie(await attend(async () => (await apercu()?.evaluate(() => document.querySelector('meta[name="description"]')?.getAttribute("content")).catch(() => null)) === description, 15000),
    "l'aperçu de la vitrine sert la description du brouillon");
  await capture(escale, "cb-escale-page-google");
  await clic(escale, escale.locator(".ap-abandon"));
  verifie(await attend(async () => (await statutEditeur()).includes("version publiée"), 10000), "« Revenir à la version publiée » : rien n'est publié");
  verifie(sql(`select coalesce(meta_description_fr, '') from public.pages_boutique where boutique_id = '${ESCALE.id}' and slug = 'bagage-cabine'`) !== description,
    "en base, la page en ligne n'a pas changé");
});

let couverture = null;
await etape("un conseil écrit dans l'éditeur : titre, adresse, chapô, texte, couverture, produit, rayon, Google", async () => {
  await clic(escale, escale.locator("#ap-onglet-conseils"));
  const panneau = escale.locator("#ap-panneau-conseils");
  verifie(await panneau.locator('.pp-item[data-conseil="choisir-sa-valise-cabine"] .pp-etat[data-etat="en-ligne"]').count() === 1,
    "le panneau « Conseils » liste celui de la démo, en ligne");
  await capture(escale, "cb-escale-conseils-liste");
  await clic(escale, panneau.locator(".ac-modele", { hasText: "Écrire un conseil" }));
  await clic(escale, escale.locator("#pk-nouveau-titre"));
  await tape(escale, TITRE_CONSEIL);
  verifie(await escale.locator("#pk-nouveau-slug").inputValue() === SLUG_CONSEIL, `l'adresse suit le titre : /conseils/${SLUG_CONSEIL}`);
  await clic(escale, escale.getByRole("button", { name: "Créer le conseil" }));
  await escale.locator("#pk-titre").waitFor({ timeout: 10000 });
  verifie(sql(`select count(*) from public.conseils where boutique_id = '${ESCALE.id}' and slug = '${SLUG_CONSEIL}' and not publie`) === "1",
    "créé en base, hors ligne jusqu'à « Publier »");
  verifie(await attend(async () => (await apercu()?.locator("h1").innerText().catch(() => ""))?.trim() === TITRE_CONSEIL, 15000),
    "l'aperçu de la vitrine s'ouvre sur le conseil");

  await escale.locator("#pk-chapo").fill("Trois gestes pour que tout tienne, sans rien froisser : les chaussures au fond, les vêtements roulés, les liquides à portée de main.");
  await escale.locator("#pk-corps").fill([
    "## Les chaussures au fond",
    "Du côté des roues : le poids reste bas et la valise tient debout.",
    "",
    "## Les vêtements roulés",
    "Roulés plutôt que pliés, ils se froissent moins et laissent de la place.",
    "",
    "## Les liquides à portée de main",
    "Dans une pochette transparente, sur le dessus : on la sort sans tout défaire.",
  ].join("\n"));

  // La couverture : une photo de téléphone (2 000 × 1 250), préparée dans le navigateur, déposée aussitôt.
  const photo = await escale.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 2000; c.height = 1250;
    const g = c.getContext("2d");
    for (let i = 0; i < 2000; i += 4) { g.fillStyle = `hsl(${20 + (i % 31)}, 50%, ${42 + (i % 15)}%)`; g.fillRect(i, 0, 4, 1250); }
    const b = await new Promise((r) => c.toBlob(r, "image/png"));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  await escale.locator(".pk-ecriture input[type=file]").setInputFiles({ name: "IMG_7731.png", mimeType: "image/png", buffer: Buffer.from(photo) });
  verifie(await attend(async () => (await escale.locator("#pk-photo-etat").innerText()).includes("Image posée dans le brouillon"), 20000),
    `la couverture est déposée (« ${espaces(await escale.locator("#pk-photo-etat").innerText().catch(() => ""))} »)`);
  await escale.locator("#pk-alt").fill("Une valise ouverte, ses affaires rangées");

  await clic(escale, escale.locator("#pk-chercher"));
  await tape(escale, "Turenne");
  await clic(escale, escale.locator("#pk-proposes .pk-propose").first());
  verifie(await escale.locator(".pk-lies .pk-lie").count() === 1, `un produit lié : « ${espaces(await escale.locator(".pk-lies .pk-lie-nom").first().innerText())} »`);
  await clic(escale, escale.locator(".pk-rayon", { hasText: "Valises rigides" }));
  verifie(await escale.locator(".pk-rayon", { hasText: "Valises rigides" }).locator("input").isChecked(), "un rayon lié : « Valises rigides »");
  await escale.locator("#pk-google-description").fill(`Essai du parcours ${ID} : trois gestes pour ranger sa valise, la description écrite pour Google.`);
  verifie(await attend(async () => (await escale.locator(".pk-ecriture .pp-etat-envoi").innerText()).includes("Dans le brouillon"), 10000),
    "« Dans le brouillon : « Publier » le met en ligne. »");
  couverture = sql(`select coalesce(brouillon->>'couverture', '') from public.conseils where boutique_id = '${ESCALE.id}' and slug = '${SLUG_CONSEIL}'`);
  verifie(new RegExp(`^${ESCALE.slug}/conseils/`).test(couverture), `la couverture est rangée avec les conseils de la boutique (${couverture})`);
  verifie(await attend(async () => (await apercu()?.locator(".conseil-sommaire li").count().catch(() => 0)) === 3
    && (await apercu()?.locator(".conseil-produits a[href^='/produit/']").count().catch(() => 0)) > 0, 15000),
    "l'aperçu montre le sommaire (trois parties) et le produit lié, à son prix");
  await capture(escale, "cb-escale-conseil-ecrit");
});

await etape("« Conseils » au menu, puis « Publier » : le conseil en ligne, au menu de la vitrine", async () => {
  await clic(escale, escale.locator(".pk-ecriture .pp-retour"));
  const menu = escale.locator("#ap-panneau-conseils label.pc-bascule", { hasText: "au menu" }).locator("input");
  verifie(!(await menu.isChecked()), "« Conseils » au menu : éteint (le réglage par défaut)");
  await clic(escale, menu);
  verifie(await menu.isChecked(), "allumé");
  await clic(escale, escale.getByRole("button", { name: "Publier" }));
  verifie(await attend(async () => (await escale.locator(".ap-retour").first().innerText().catch(() => "")).includes("publiée"), 15000), "« Vitrine publiée »");
  verifie(sql(`select publie and publie_le is not null and brouillon is null from public.conseils where boutique_id = '${ESCALE.id}' and slug = '${SLUG_CONSEIL}'`) === "t",
    "en base : le conseil en ligne, daté du jour de sa mise en ligne");
  verifie(reglageMenu() === "true", "en base : « Conseils » au menu");
  const ctxV = await navigateur.newContext(BUREAU);
  const v = await ctxV.newPage();
  t.espion(v, "escale-vitrine-conseils");
  const r = await v.goto(`${VALISES}/conseils/${SLUG_CONSEIL}`, { waitUntil: "networkidle" });
  verifie(r.status() === 200 && (await v.locator("h1").innerText()).trim() === TITRE_CONSEIL && await v.locator(".conseil-couverture img").evaluate((i) => i.complete && i.naturalWidth > 0),
    "la vitrine montre le conseil, sa couverture chargée");
  await v.goto(`${VALISES}/`, { waitUntil: "networkidle" });
  // Présent dans la barre (une barre trop étroite replie ses derniers liens sous « Plus » : il y est encore).
  verifie(await v.locator('nav[aria-label="Principale"] a[href="/conseils"]').count() === 1, "l'en-tête de la vitrine mène aux conseils, après les rayons");
  await capture(v, "cb-escale-vitrine-menu-conseils");
  await v.goto(`${VALISES}/categorie/valises-rigides`, { waitUntil: "networkidle" });
  verifie(await v.locator(`.conseils-lies a[href="/conseils/${SLUG_CONSEIL}"]`).count() === 1, "le rayon « Valises rigides » le montre");
  await ctxV.close();
});

await etape("le menu recoupé, le conseil retiré : son adresse ne répond plus, sa couverture quitte le dépôt", async () => {
  const menu = escale.locator("#ap-panneau-conseils label.pc-bascule", { hasText: "au menu" }).locator("input");
  await clic(escale, menu);
  await clic(escale, escale.getByRole("button", { name: "Publier" }));
  verifie(await attend(async () => reglageMenu() === "false", 15000), "« Conseils » quitte le menu (publié)");
  await clic(escale, escale.locator(`.pp-item[data-conseil="${SLUG_CONSEIL}"] .pp-ligne`));
  await clic(escale, escale.locator(".pk-ecriture .pp-retirer"));
  await clic(escale, escale.getByRole("button", { name: "Retirer le conseil" }));
  verifie(await attend(async () => (await escale.locator(`.pp-item[data-conseil="${SLUG_CONSEIL}"]`).count()) === 0, 10000), "il quitte la liste du panneau");
  verifie(sql(`select count(*) from public.conseils where boutique_id = '${ESCALE.id}' and slug = '${SLUG_CONSEIL}'`) === "0", "et la base");
  if (couverture) {
    const f = await fetch(`${FICHIERS}/${couverture}`);
    verifie(f.status === 400 || f.status === 404, `sa couverture n'est plus servie (HTTP ${f.status})`);
  }
  const page = await brut(null, VALISES, "GET", `/conseils/${SLUG_CONSEIL}`);
  verifie(page.status === 404, `/conseils/${SLUG_CONSEIL} : introuvable (HTTP ${page.status})`);
  const actions = sql(`select string_agg(action, ',' order by id) from plateforme.journal_audit
                        where boutique_id = '${ESCALE.id}' and id > ${journalAvant} and action in ('rayon.referencement', 'conseil.creer', 'conseil.retirer')`);
  verifie(actions === "rayon.referencement,rayon.referencement,conseil.creer,conseil.retirer", `le journal garde chaque geste (${actions})`);
  await capture(escale, "cb-escale-conseil-retire");
});
await ctxEscale.close();

await navigateur.close();
process.exit(t.bilan());
