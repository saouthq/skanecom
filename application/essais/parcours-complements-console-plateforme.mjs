import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   PARCOURS DES COMPLÉMENTS DE LA CONSOLE — les réglages de la plateforme,
   joués par un super-administrateur de SkanEcom (bureau), une recrue de
   l'équipe (téléphone) et le propriétaire d'une boutique (téléphone, en
   lecture seule). Aucune boutique n'est modifiée ; chaque réglage touché
   revient à sa valeur de départ.

   1. Connexion à la console : un super-administrateur propre à ce parcours,
      double authentification enregistrée par QR code.
   2. Les formules : une formule d'essai créée (Formules), ses quotas réglés
      dans Consommation (une saisie illisible refusée, puis les bons
      chiffres, relus dans les deux écrans) ; le forfait SMS du fournisseur
      (un forfait « par jour » sans « par mois » refusé, enregistré, rien
      de changé au second envoi).
   3. Un prospect saisi, relu dans la liste et en base.
   4. Les e-mails de l'équipe : l'adresse des réponses réglée (une adresse
      illisible refusée) ; une recrue invitée au support, son lien envoyé
      par e-mail (relu chez le relais : le lien, et la réponse qui revient à
      la bonne adresse) ; l'adresse remise aussitôt à sa valeur de départ.
   5. La recrue, au téléphone : le lien de l'e-mail, son mot de passe, sa
      double authentification ; puis ses droits — chaque geste réservé au
      super-administrateur, posté à la main, est refusé, rien ne change.
   6. Sa double authentification réinitialisée (téléphone perdu) : ses
      sessions tombent, la connexion suivante redemande une application ;
      la sienne propre, on ne la réinitialise pas ; la recrue retirée.
   7. Le rangement par l'écran : la formule supprimée (une seconde fois :
      introuvable), le forfait remis, le prospect retiré (une seconde fois :
      introuvable).
   8. Les conditions de service : un brouillon refusé (trop court), un champ
      entre crochets qui empêche la publication, « ce qui change » exigé
      après la première version, puis une VERSION D'ESSAI clairement
      nommée, publiée ; rejouée, la publication est refusée. Ce que voit
      une boutique (son propriétaire, au téléphone, sans rien accepter) :
      un bandeau, jamais un blocage — son backoffice s'ouvre comme avant.
   9. État technique : la vérification des certificats, sans domaine en
      ligne en local ; un e-mail reçu (aperçu en ligne seulement).
   9 bis. Référencement (ce que Google voit de chaque boutique) : toutes les
      boutiques en une table, une démonstration jamais référençable, le
      compte de SkanEcom chez Google ; un tour des tâches de fond relève
      Maymar dans Google Search Console (simulée par le relais,
      outils/google-dev.mjs) : ses chiffres à l'écran sont ceux de Google.

     cd application && set -a; . ../.outils/api-locale.env; set +a
     node essais/parcours-complements-console-plateforme.mjs
     (base locale avec le jeu de démo, API locale, application sur 4200 ;
     psql pour inscrire l'administrateur du parcours et relire ce qui est
     enregistré. Tout ce que le parcours crée porte un nom horodaté : il se
     rejoue sans réinitialiser la base. Seule trace durable : une version
     d'essai des conditions de service, publiée — une version publiée ne se
     retire pas, et elle n'empêche aucune boutique de travailler. Elle
     reprend le texte en vigueur sans les paragraphes « Version d'essai »
     des passages d'avant : le texte ne grossit pas d'un passage à l'autre.
     Ce que l'écran n'a pas remis en place — formule, prospect, réglages,
     recrue — l'est par la base au rangement, et compte comme DÉFAUT.)
     Sur une même base locale, publier les conditions vaut pour toutes les
     boutiques : si parcours-complements-boutique.mjs tourne en même temps,
     l'accord d'Atelier Ocre peut être refusé (« plus celles en vigueur »).
     En CI, chaque parcours a sa base neuve : rien de tel.
     PARTIES=formules,prospects,equipe,conditions,etat,referencement,site : n'en jouer que
     certaines (la connexion et le rangement se jouent toujours).
   ========================================================================== */

const t = creeTesteur();
const { pause, note, verifie, capture, clic, tape, etape, envoie } = t;
const CONSOLE = t.adresse("console.localhost");
const GESTION = t.adresse("gestion.localhost");
const RELAIS = process.env.RELAIS ?? "http://127.0.0.1:54321";
const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL ?? RELAIS;
const CLE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const PARTIES = (process.env.PARTIES ?? "formules,prospects,equipe,conditions,etat,referencement,site").split(",").map((x) => x.trim());
const joue = (partie) => PARTIES.includes(partie);

// Un nom par passage : le parcours se rejoue sur une base déjà utilisée.
const ID = Date.now().toString(36).slice(-6);
const horloge = String(Date.now() % 10_000_000).padStart(7, "0");
// Un super-administrateur propre à ce parcours : sa double authentification ne gêne aucun autre parcours.
const ADMIN = { email: "complements-plateforme@skanecom.test", mdp: "console-locale-skanecom" };
const RECRUE = { email: `essai-plateforme-${ID}@skanecom.test`, mdp: `la recrue du jour ${ID}` };
const REPONSES = `reponses-${ID}@skanecom.test`;
const FORMULE = { code: `essai_${ID}`, nom: `Essai ${ID}`, prix: "12,500", description: `Formule d'essai du parcours de la plateforme (${ID}).` };
const PROSPECT = { nom: `Librairie de l'essai ${ID}`, contact: "Mounir, le libraire", telephone: `9${horloge}`, ville: "Kairouan", action: "Montrer la démonstration Studio" };
const TITRE_ESSAI = `Conditions de service — version d'essai ${ID}`;
// La marque de CE passage : les versions publiées par les passages d'avant portent la leur.
const MARQUE_ESSAI = `parcours automatique de la console (essai ${ID})`;
const PARAGRAPHE_ESSAI = `## Version d'essai\n\nCette version est publiée par un ${MARQUE_ESSAI} : elle reprend le texte en vigueur sans rien y changer.`;
const CHANGEMENTS_ESSAI = `Version d'essai du parcours de la plateforme (${ID}) : rien ne change sur le fond.`;
// Les propriétaires que personne d'autre n'utilise dans les parcours : l'un d'eux regarde les conditions (sans rien accepter).
const OBSERVATEURS = [
  { email: "gerant@phone-house.test", slug: "phone-house-tunis" },
  { email: "gerant@escale.test", slug: "escale-bagages" },
  { email: "gerant@dewalt.test", slug: "dewalt-tunisie" },
];
const MDP_EQUIPE = "equipe-locale-skanecom";
const TELEPHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "fr-FR" };
const BUREAU = { viewport: { width: 1366, height: 860 }, locale: "fr-FR" };

/* ---------------------------------------------------------------- outils */

/* La base locale, pour ce que l'écran ne pose pas (l'administrateur du parcours) et pour relire ce qui est enregistré. */
const sql = (requete) => execFileSync("psql", ["-X", "-q", "-At", "-h", "127.0.0.1", "-p", process.env.BASE_LOCALE_PORT ?? "54322",
  "-U", "postgres", "-d", process.env.BASE_LOCALE_NOM ?? "skanecom", "-v", "ON_ERROR_STOP=1", "-c", requete],
  { encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env } }).trim();
const litteral = (s) => `'${String(s).replace(/'/g, "''")}'`;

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
/* Le compte d'une adresse, lu en base : la liste de GoTrue se lit par pages, un compte au-delà de la première échapperait. */
const compteDe = async (email) => {
  const id = sql(`select coalesce((select id::text from auth.users where lower(email) = lower(${litteral(email)}) limit 1), '')`);
  return id ? { id, email } : null;
};
const facteursDe = async (id, verifies = false) => ((await gotrue("GET", `/admin/users/${id}/factors`)) ?? []).filter((f) => !verifies || f.status === "verified").length;
/* L'écran de la double authentification commence une inscription (un facteur « non vérifié ») dès qu'il montre
   le QR code ; « Plus tard » la laisse en plan. Celles que ce passage a commencées pour un compte sont retirées. */
async function retireInscriptionsCommencees(id) {
  let n = 0;
  for (const f of (await gotrue("GET", `/admin/users/${id}/factors`)) ?? []) {
    if (f.status !== "verified" && Date.parse(f.created_at) >= DEBUT_MS - 5000) { await gotrue("DELETE", `/admin/users/${id}/factors/${f.id}`); n++; }
  }
  return n;
}

/* Un compte prêt pour ce passage : créé s'il manque, son mot de passe connu, sans double authentification
   enregistrée (elle sera proposée à la connexion, puis faite). */
async function comptePret({ email, mdp }) {
  let u = await compteDe(email);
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

/* Une requête brute vers la console (hors du navigateur), avec les cookies d'un contexte : pour lire une
   redirection sans la suivre, ou poster « à la main » ce qu'un formulaire enverrait. */
async function brut(contexte, methode, chemin, { formulaire, base = CONSOLE, cookies } = {}) {
  const biscuits = cookies ?? (contexte ? (await contexte.cookies(base)).map((c) => `${c.name}=${c.value}`).join("; ") : "");
  // Un formulaire, même vide, part comme le navigateur l'envoie : en « application/x-www-form-urlencoded ».
  const corps = formulaire ? new URLSearchParams(formulaire).toString() : undefined;
  return new Promise((ok, ko) => {
    const req = http.request({
      host: "127.0.0.1", port: Number(t.port), method: methode, path: chemin,
      headers: {
        host: new URL(base).host, origin: base, ...(biscuits ? { cookie: biscuits } : {}),
        ...(corps !== undefined ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(corps) } : {}),
      },
    }, (r) => {
      let texte = "";
      r.on("data", (m) => (texte += m));
      r.on("end", () => ok({ status: r.statusCode, location: r.headers.location ?? "", texte }));
    });
    req.on("error", ko);
    req.end(corps);
  });
}
/* Le message que porte une redirection (« ?erreur=… » ou « ?ok=… »). */
const messageDe = (location, cle = "erreur") => new URL(location || "/", CONSOLE).searchParams.get(cle) ?? "";

const espaces = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
/* Les nombres à la française (« 1 234 », espace fine insécable) : sans leurs espaces, pour comparer. */
const chiffres = (s) => String(s ?? "").replace(/[\s  ]/g, "");
const succes = (p, dans = "main") => p.locator(`${dans} p.message-succes[role=status]`).first().innerText().then(espaces);
const erreur = (p, dans = "main") => p.locator(`${dans} p.message-erreur[role=alert]`).first().innerText().then(espaces);
const tientDansLEcran = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
/* Le dernier e-mail rédigé par l'application pour une adresse (le relais local le garde). */
const dernierCourriel = async (adresse) => {
  const r = await fetch(`${RELAIS}/email-dev/rendu/dernier?email=${encodeURIComponent(adresse)}`);
  return r.ok ? r.json() : null;
};
/* Les gestes de ce passage au journal de la plateforme (l'administrateur du parcours, depuis son début). */
const journal = (action, cible) => Number(sql(`select count(*) from plateforme.journal_audit
  where acteur = ${litteral(admin.id)} and at >= ${litteral(DEBUT)} and action = ${litteral(action)}${cible ? ` and cible = ${litteral(cible)}` : ""}`));
/* La formule d'essai en base : nom, prix, quotas et prix au-delà (vide si elle n'existe pas). */
const formuleEnBase = () => sql(`select coalesce((select nom || '|' || coalesce(prix_mensuel_millimes::text, '') || '|' || coalesce(quota_emails_mois::text, '')
  || '|' || coalesce(quota_sms_mois::text, '') || '|' || coalesce(prix_sms_sup_millimes::text, '') || '|' || coalesce(prix_emails_sup_millimes::text, '')
  from plateforme.formules where code = ${litteral(FORMULE.code)}), '')`);
const formuleDroits = () => sql(`select coalesce(string_agg(droit, ',' order by droit), '') from plateforme.formule_droits where formule = ${litteral(FORMULE.code)}`);
const reponseA = () => sql("select coalesce((select valeur #>> '{}' from plateforme.reglages_plateforme where cle = 'courriels.reponse_a'), '')");

/* Seule une voix de la console répond 404 exprès : l'e-mail reçu (aperçu en ligne seulement). */
const attendue = (url, texte) => /\/courriels\/recu\//.test(url) && /404/.test(texte);

/* ---------------------------------------------------------------- préparatifs */

const DEBUT = sql("select now()");
const DEBUT_MS = Date.now();
const admin = await comptePret(ADMIN);
sql(`insert into plateforme.administrateurs (user_id, role) values ('${admin.id}', 'super_admin')
     on conflict (user_id) do update set role = 'super_admin'`);
// Les réglages de la plateforme au départ : ils y reviendront.
const reglage = (cle) => sql(`select coalesce((select valeur::text from plateforme.reglages_plateforme where cle = '${cle}'), '')`);
// Un passage d'avant arrêté net (hors d'une étape) a pu laisser ses propres valeurs : elles ne sont pas un « départ ».
{
  const forfait = JSON.parse(reglage("envois.forfait_sms") || "{}");
  if (/^Essai [0-9a-z]{6}$/.test(forfait.fournisseur ?? "")) {
    sql("delete from plateforme.reglages_plateforme where cle = 'envois.forfait_sms'");
    note("INFO  ", `forfait SMS « ${forfait.fournisseur} » laissé par un passage interrompu : retiré`);
  }
  if (/^reponses-[0-9a-z]{6}@skanecom\.test$/.test(reponseA())) {
    note("INFO  ", `adresse des réponses « ${reponseA()} » laissée par un passage interrompu : retirée`);
    sql("delete from plateforme.reglages_plateforme where cle = 'courriels.reponse_a'");
  }
}
const DEPART = { forfaitSms: reglage("envois.forfait_sms"), reglageReponse: reglage("courriels.reponse_a"), reponse: reponseA() };
note("INFO  ", `au départ : forfait SMS ${DEPART.forfaitSms || "non renseigné"}, réponses de l'équipe ${DEPART.reponse || "à l'adresse d'expédition"}`);

const navigateur = await t.navigateur();
const ctx = await navigateur.newContext(BUREAU);
const page = await ctx.newPage();
t.espion(page, "console", attendue);

/* ================================================================== */
console.log("\n== 1. Connexion à la console ==");

await etape("le super-administrateur du parcours se connecte et enregistre sa double authentification", async () => {
  await page.goto(CONSOLE + "/", { waitUntil: "networkidle" });
  verifie(new URL(page.url()).pathname === "/connexion", "sans session, la console mène à la connexion");
  await clic(page, page.locator("#email"));
  await tape(page, ADMIN.email);
  await clic(page, page.locator("#mot_de_passe"));
  await tape(page, ADMIN.mdp);
  await clic(page, page.getByRole("button", { name: "Se connecter" }));
  await page.waitForURL(/double-authentification/);
  await page.waitForLoadState("networkidle");
  const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
  verifie(/^[A-Z2-7]{16,}$/.test(secret), "le QR code et la clé à saisir à la main s'affichent");
  await clic(page, page.locator("#code"));
  await tape(page, await codeFrais(secret));
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !u.pathname.includes("double-authentification"), { timeout: 20_000 });
  await page.goto(CONSOLE + "/", { waitUntil: "networkidle" });
  verifie(await page.locator(".pl-synthese").isVisible(), "la console s'ouvre sur le poste de pilotage");
  verifie(await facteursDe(admin.id) === 1, "en base : une application d'authentification enregistrée");
  await capture(page, "pf-console-accueil");
});

/* ================================================================== */
if (joue("formules")) {
  console.log("\n== 2. Une formule d'essai, ses quotas, le forfait du fournisseur ==");

  const colonne = () => page.locator(`th#f-${FORMULE.code}`);

  await etape("« Nouvelle formule » : une formule d'essai, son prix, deux droits", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Formules" }));
    await page.waitForURL(/\/formules$/);
    await page.waitForLoadState("networkidle");
    const avant = await page.locator("th.fo-tete").count();
    await clic(page, page.getByRole("link", { name: "Nouvelle formule" }));
    await page.waitForURL(/nouvelle=1/);
    await page.waitForLoadState("networkidle");
    verifie(await page.locator("th#f-neuve").isVisible(), "une colonne « Nouvelle » s'ajoute au tableau");
    await clic(page, page.getByLabel("Code de la nouvelle formule"));
    await tape(page, FORMULE.code);
    await clic(page, page.locator('input[name="nom__neuve"]'));
    await tape(page, FORMULE.nom);
    await clic(page, page.locator('input[name="prix__neuve"]'));
    await tape(page, FORMULE.prix);
    await clic(page, page.locator('textarea[name="description__neuve"]'));
    await tape(page, FORMULE.description);
    const droits = page.locator('input[name="droit__neuve"]');
    const libelles = [];
    for (const i of [0, 1]) {
      await clic(page, droits.nth(i));
      libelles.push(((await droits.nth(i).getAttribute("aria-label")) ?? "").replace(/ dans la nouvelle formule$/, ""));
    }
    // Les deux droits cochés, par leur code : ceux que la base doit garder, ni plus ni moins.
    const coches = await page.locator('input[name="droit__neuve"]:checked').evaluateAll((cs) => cs.map((c) => c.value));
    verifie(coches.length === 2 && coches.every(Boolean), `deux droits cochés (${coches.join(", ")})`);
    await capture(page, "pf-formule-nouvelle");
    await envoie(page, page.getByRole("button", { name: "Créer la formule et enregistrer" }));
    verifie((await succes(page)) === `Formule « ${FORMULE.nom} » créée.`, `créée : « ${await succes(page)} »`);
    verifie(await colonne().isVisible() && (await colonne().innerText()).includes("Pas encore vendue"),
      "sa colonne paraît, « Pas encore vendue »");
    verifie(await page.locator("th.fo-tete").count() === avant + 1, `une formule de plus dans le tableau (${avant} → ${avant + 1})`);
    verifie(formuleEnBase().startsWith(`${FORMULE.nom}|12500|`), `en base : son nom et son prix en millimes (${formuleEnBase()})`);
    const enBase = formuleDroits().split(",").filter(Boolean).sort();
    verifie(JSON.stringify(enBase) === JSON.stringify([...coches].sort()), `en base : exactement les deux droits cochés (${libelles.join(", ")} : ${enBase.join(", ")})`);
    verifie(journal("formule.creer", FORMULE.code) === 1, "le journal de la plateforme garde la création");
    await colonne().scrollIntoViewIfNeeded();
    await capture(page, "pf-formule-creee");
  });

  await etape("Consommation : les quotas de la formule d'essai, une saisie illisible refusée", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Consommation" }));
    await page.waitForURL(/\/consommation$/);
    await page.waitForLoadState("networkidle");
    const carte = page.locator("#t-formules");
    const emails = carte.getByLabel(`E-mails par mois, ${FORMULE.nom}`);
    verifie(await emails.isVisible() && (await emails.inputValue()) === "", "la formule d'essai a sa ligne, sans quota (« Sans limite »)");
    await clic(page, emails);
    await tape(page, "beaucoup");
    await envoie(page, carte.getByRole("button", { name: "Enregistrer les quotas des formules" }));
    verifie((await erreur(page, "#t-formules")) === `« ${FORMULE.nom} » : un quota s'écrit en nombre entier d'envois par mois, ou se laisse vide.`,
      `illisible : refusé dans la carte (« ${await erreur(page, "#t-formules")} »)`);
    verifie(formuleEnBase() === `${FORMULE.nom}|12500||||`, "en base : rien n'a changé");

    const champ = async (libelle, valeur) => {
      const c = carte.getByLabel(`${libelle}, ${FORMULE.nom}`);
      await c.fill("");
      await clic(page, c);
      await tape(page, valeur);
    };
    await champ("E-mails par mois", "1 234");
    await champ("SMS par mois", "56");
    await champ("Prix d'un SMS au-delà", "0,075");
    await champ("Prix de 1 000 e-mails au-delà", "4,500");
    await envoie(page, carte.getByRole("button", { name: "Enregistrer les quotas des formules" }));
    verifie((await succes(page, "#t-formules")) === `Quotas de « ${FORMULE.nom} » enregistrés.`, `enregistrés : « ${await succes(page, "#t-formules")} »`);
    verifie(formuleEnBase() === `${FORMULE.nom}|12500|1234|56|75|4500`, `en base : 1 234 e-mails, 56 SMS, 0,075 et 4,500 TND au-delà (${formuleEnBase()})`);
    verifie(chiffres(await carte.getByLabel(`E-mails par mois, ${FORMULE.nom}`).inputValue()) === "1234"
      && (await carte.getByLabel(`Prix d'un SMS au-delà, ${FORMULE.nom}`).inputValue()) === "0,075", "relus dans le tableau, à la française");
    verifie(journal("formule.quotas", FORMULE.code) === 1, "le journal garde le geste, une fois");
    await carte.scrollIntoViewIfNeeded();
    await capture(page, "pf-consommation-quotas");
    // Les autres formules n'ont pas été réécrites : un second envoi sans rien changer le dit.
    await envoie(page, carte.getByRole("button", { name: "Enregistrer les quotas des formules" }));
    verifie((await succes(page, "#t-formules")) === "Rien n'a changé.", "renvoyé tel quel : « Rien n'a changé. »");
  });

  await etape("Formules : les envois compris de la formule d'essai, lus dans le tableau", async () => {
    await page.goto(`${CONSOLE}/formules`, { waitUntil: "networkidle" });
    const ligne = (libelle) => page.locator("tr", { has: page.locator("th.fo-droit", { hasText: libelle }) });
    const i = await page.locator("th.fo-tete").evaluateAll((ths, id) => ths.findIndex((th) => th.id === id), `f-${FORMULE.code}`);
    // Sans sa colonne, nth(-1) lirait la dernière formule sans le dire.
    if (i < 0) return verifie(false, "la formule d'essai a sa colonne dans le tableau des formules");
    const cellule = async (libelle) => chiffres(await ligne(libelle).locator("td").nth(i).innerText());
    verifie(await cellule("E-mails par mois") === "1234" && await cellule("SMS par mois") === "56", "« E-mails par mois » 1 234, « SMS par mois » 56 : ce que Consommation a réglé");
  });

  await etape("le forfait SMS du fournisseur : refusé sans « par mois », enregistré, puis rien de changé", async () => {
    await page.goto(`${CONSOLE}/consommation`, { waitUntil: "networkidle" });
    const carte = page.locator("#t-forfait");
    const sms = carte.locator("form.cs-forfait", { has: page.locator('input[name="canal"][value="sms"]') });
    const remplis = async (fournisseur, mois, jour) => {
      for (const [sel, v] of [["#f-n-sms", fournisseur], ["#f-m-sms", mois], ["#f-j-sms", jour]]) {
        await sms.locator(sel).fill("");
        if (v) { await clic(page, sms.locator(sel)); await tape(page, v); }
      }
    };
    await remplis(`Essai ${ID}`, "", "150");
    await envoie(page, sms.getByRole("button", { name: "Enregistrer" }));
    verifie((await erreur(page, "#t-forfait")) === "Donnez aussi ce que le forfait permet par mois.", `« par jour » seul : refusé (« ${await erreur(page, "#t-forfait")} »)`);
    verifie(reglage("envois.forfait_sms") === DEPART.forfaitSms, "en base : le forfait n'a pas bougé");

    await remplis(`Essai ${ID}`, "4 000", "150");
    await envoie(page, sms.getByRole("button", { name: "Enregistrer" }));
    verifie((await succes(page, "#t-forfait")) === "Forfait enregistré.", `« ${await succes(page, "#t-forfait")} »`);
    const enBase = JSON.parse(reglage("envois.forfait_sms") || "{}");
    verifie(enBase.fournisseur === `Essai ${ID}` && enBase.mois === 4000 && enBase.jour === 150, `en base : ${JSON.stringify(enBase)}`);
    const chiffre = espaces(await page.locator(".cs-chiffres > li", { has: page.locator(".tbp-libelle", { hasText: /^SMS/ }) }).innerText());
    verifie(chiffres(chiffre).includes("sur4000") && chiffre.includes(`Essai ${ID}`) && chiffres(chiffre).includes("sur150"),
      `le chiffre des SMS, en haut de la page, compte au forfait (« ${chiffre.slice(0, 120)} »)`);
    verifie(journal("plateforme.forfait_envoi", "sms") === 1, "le journal garde le geste, une fois");
    await capture(page, "pf-consommation-forfait");
    await envoie(page, page.locator("#t-forfait form.cs-forfait", { has: page.locator('input[name="canal"][value="sms"]') }).getByRole("button", { name: "Enregistrer" }));
    verifie((await succes(page, "#t-forfait")) === "Rien n'a changé.", "renvoyé tel quel : « Rien n'a changé. »");
  });
}

/* ================================================================== */
let prospectId = "";
if (joue("prospects")) {
  console.log("\n== 3. Un prospect ==");

  await etape("un prospect saisi, relu dans la liste et en base", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Prospects" }));
    await page.waitForURL(/\/prospects$/);
    await page.waitForLoadState("networkidle");
    const enCours = Number(await page.locator(".pr-chiffres > li").first().locator(".tbp-valeur").innerText());
    const form = page.locator("#nouveau form");
    for (const [sel, v] of [["#pr-nom-neuf", PROSPECT.nom], ["#pr-contact-neuf", PROSPECT.contact], ["#pr-tel-neuf", PROSPECT.telephone],
      ["#pr-ville-neuf", PROSPECT.ville], ["#pr-action-neuf", PROSPECT.action]]) {
      await clic(page, form.locator(sel));
      await tape(page, v);
    }
    const dans2jours = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await form.locator("#pr-le-neuf").fill(dans2jours);
    await capture(page, "pf-prospect-saisi");
    await envoie(page, form.getByRole("button", { name: "Ajouter le prospect" }));
    verifie((await succes(page)) === `« ${PROSPECT.nom} » ajouté aux prospects.`, `« ${await succes(page)} »`);
    prospectId = sql(`select coalesce((select id::text from plateforme.prospects where nom = ${litteral(PROSPECT.nom)}), '')`);
    verifie(prospectId.length === 36, "en base : le prospect existe");
    const ligne = page.locator(`#p-${prospectId}`);
    const texte = espaces(await ligne.innerText());
    verifie(texte.includes(PROSPECT.nom) && texte.includes(PROSPECT.contact) && texte.includes(PROSPECT.ville) && texte.includes(PROSPECT.action),
      `sa ligne : « ${texte.slice(0, 150)} »`);
    verifie(sql(`select telephone from plateforme.prospects where id = '${prospectId}'`) === `+216${PROSPECT.telephone}`, "son téléphone, rangé au format international");
    // Un autre parcours peut ajouter les siens en même temps : le chiffre se compare à la base, lue au même moment.
    const apres = Number(await page.locator(".pr-chiffres > li").first().locator(".tbp-valeur").innerText());
    const enCoursEnBase = Number(sql("select count(*) from plateforme.prospects where etape not in ('gagne', 'perdu')"));
    verifie(apres === enCoursEnBase && sql(`select etape not in ('gagne', 'perdu') from plateforme.prospects where id = '${prospectId}'`) === "t",
      `« En cours » : ${enCours} → ${apres}, ce que compte la base, le nouveau compris`);
    await ligne.scrollIntoViewIfNeeded();
    await capture(page, "pf-prospect-ajoute");
  });
}

/* ================================================================== */
let recrue = null; // { id, ctx, page }
let lienRecrue = "";
if (joue("equipe")) {
  console.log("\n== 4. Les e-mails de l'équipe : où vont les réponses, une recrue invitée ==");

  let departTelephone = "";
  await etape("l'adresse des réponses de l'équipe : une adresse illisible refusée, puis réglée", async () => {
    // L'onglet « Envoi » des E-mails, ouvert directement : l'onglet des modèles montre ses aperçus dans des cadres
    // isolés (sandbox), où la mesure de couverture (COUVERTURE, service workers bloqués) lève une erreur qui n'est pas celle de la page.
    await page.goto(`${CONSOLE}/courriels/envoi`, { waitUntil: "networkidle" });
    verifie(await page.locator('a[aria-current="page"]', { hasText: "Envoi" }).count() === 1, "E-mails, onglet « Envoi »");
    const carte = page.locator("#t-reponse");
    verifie((await carte.locator("#cr-reponse").inputValue()) === DEPART.reponse, `l'adresse en place se lit (« ${DEPART.reponse || "vide : l'adresse d'expédition"} »)`);
    const illisible = await brut(ctx, "POST", "/courriels/envoi/reponse", { formulaire: { reponse_a: "pas-une-adresse" } });
    verifie(illisible.status === 303 && messageDe(illisible.location).startsWith("Adresse e-mail illisible : « pas-une-adresse »"),
      `une adresse illisible, postée à la main : refusée (« ${messageDe(illisible.location)} »)`);
    await carte.locator("#cr-reponse").fill("");
    await clic(page, carte.locator("#cr-reponse"));
    await tape(page, REPONSES.toUpperCase());
    // Et un numéro : un commerçant enfermé dehors ne peut pas ouvrir de ticket (alpha, console N062).
    departTelephone = await carte.locator("#cr-telephone").inputValue();
    await carte.locator("#cr-telephone").fill("71 000 000");
    await envoie(page, carte.getByRole("button", { name: "Enregistrer" }));
    verifie((await succes(page, "#t-reponse")) === "Enregistré : le site et la page de connexion des boutiques le montrent dès maintenant.", `« ${await succes(page, "#t-reponse")} »`);
    const porte = await (await navigateur.newContext({ viewport: { width: 390, height: 844 }, locale: "fr-FR" })).newPage();
    await porte.goto(`${GESTION}/connexion`, { waitUntil: "networkidle" });
    verifie((await porte.locator("body").innerText()).includes("+216 71 000 000"), "la page de connexion des boutiques montre ce numéro");
    await porte.context().close();
    verifie(reponseA() === REPONSES, "en base : l'adresse, en minuscules");
    verifie((await page.locator("#cr-reponse").inputValue()) === REPONSES, "le champ la garde");
    await capture(page, "pf-courriels-reponses");
  });

  await etape("une recrue invitée au support, son lien envoyé par e-mail", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Équipe SkanEcom" }));
    await page.waitForURL(/\/equipe-plateforme$/);
    await page.waitForLoadState("networkidle");
    await clic(page, page.locator("#ep-email"));
    await tape(page, RECRUE.email);
    verifie(await page.getByLabel(/^Support/).isChecked(), "le rôle proposé d'abord : support");
    await envoie(page, page.getByRole("button", { name: "Inviter", exact: true }));
    verifie((await succes(page)).startsWith(`Invitation prête pour ${RECRUE.email}.`), `« ${await succes(page)} »`);
    lienRecrue = (await page.locator(".ep-lien code").innerText()).trim();
    verifie(new URL(lienRecrue).pathname === "/bienvenue" && new URL(lienRecrue).host === new URL(CONSOLE).host, "le lien de la recrue, sur l'adresse de la console");
    const ligne = page.locator(".ep-liste > li", { hasText: RECRUE.email });
    verifie((await ligne.innerText()).includes("invitation en attente"), "elle est listée, invitation en attente");
    await capture(page, "pf-equipe-invitation");
    // Sans le lien gardé par cette page (cookie limité à /equipe-plateforme), il n'y a rien à envoyer.
    const sansLien = await brut(ctx, "POST", "/equipe-plateforme/envoyer-lien", { formulaire: {} });
    verifie(sansLien.status === 303 && messageDe(sansLien.location).startsWith("Plus de lien à envoyer"),
      `posté sans le lien de la page : refusé (« ${messageDe(sansLien.location)} »)`);
    await envoie(page, page.locator(".ep-lien").getByRole("button", { name: "Envoyer par e-mail" }));
    verifie((await succes(page)) === `Invitation envoyée par e-mail à ${RECRUE.email}.`, `« ${await succes(page)} »`);
    const recu = await dernierCourriel(RECRUE.email);
    verifie(recu?.nom === "SkanEcom" && recu?.sujet === "Votre accès à SkanEcom", `l'e-mail est parti, au nom de SkanEcom (« ${recu?.sujet} »)`);
    verifie(Boolean(recu) && recu.texte.includes(lienRecrue) && recu.html.includes(lienRecrue.replace(/&/g, "&amp;")), "il porte le lien que la page montre");
    verifie(recu?.reponse_a === REPONSES, `une réponse de la recrue reviendrait à l'adresse réglée (${recu?.reponse_a})`);
    const vue = await navigateur.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await vue.setContent(recu.html, { waitUntil: "load" });
    await capture(vue, "pf-courriel-invitation", true);
    await vue.close();
  });

  await etape("l'adresse des réponses revient à sa valeur de départ", async () => {
    await page.goto(`${CONSOLE}/courriels/envoi`, { waitUntil: "networkidle" });
    const carte = page.locator("#t-reponse");
    await carte.locator("#cr-reponse").fill("");
    if (DEPART.reponse) { await clic(page, carte.locator("#cr-reponse")); await tape(page, DEPART.reponse); }
    await carte.locator("#cr-telephone").fill(departTelephone);
    await envoie(page, carte.getByRole("button", { name: "Enregistrer" }));
    verifie((await succes(page, "#t-reponse")).startsWith("Enregistré : ni le site ni la page de connexion ne montrent plus"), `« ${await succes(page, "#t-reponse")} »`);
    verifie(reponseA() === DEPART.reponse, "en base : la valeur de départ");
    verifie(journal("plateforme.courriels", "courriels.reponse_a") === 2, "le journal garde les deux changements");
  });

  console.log("\n== 5. La recrue, au téléphone ==");

  await etape("la recrue ouvre le lien de l'e-mail, choisit son mot de passe, enregistre sa double authentification", async () => {
    const recu = await dernierCourriel(RECRUE.email);
    const lien = recu?.texte.match(/https?:\/\/\S+bienvenue\S+/)?.[0] ?? lienRecrue;
    const tel = await navigateur.newContext(TELEPHONE);
    const p = await tel.newPage();
    t.espion(p, "recrue", attendue);
    await p.goto(lien, { waitUntil: "networkidle" });
    verifie((await p.locator("h1").innerText()) === "Bienvenue" && (await p.locator("#email").inputValue()) === RECRUE.email,
      "la page d'accueil montre son identifiant");
    verifie(await tientDansLEcran(p), "au téléphone, la page tient dans la largeur");
    await capture(p, "pf-recrue-bienvenue");
    await p.locator("#mot_de_passe").tap();
    await tape(p, RECRUE.mdp);
    await p.locator("#confirmation").tap();
    await tape(p, RECRUE.mdp);
    await envoie(p, p.getByRole("button", { name: "Enregistrer et entrer" }));
    await p.waitForURL(/double-authentification/);
    await p.waitForLoadState("networkidle");
    const secret = (await p.locator("[data-secret-totp]").textContent()).trim();
    verifie(/^[A-Z2-7]{16,}$/.test(secret), "la double authentification lui est proposée : QR code et clé");
    await capture(p, "pf-recrue-double-auth");
    await p.locator("#code").tap();
    await tape(p, await codeFrais(secret));
    await p.keyboard.press("Enter");
    await p.waitForURL((u) => !u.pathname.includes("double-authentification"), { timeout: 20_000 });
    await p.goto(CONSOLE + "/", { waitUntil: "networkidle" });
    verifie(await p.locator(".pl-synthese").isVisible(), "la console s'ouvre pour elle");
    const compte = await compteDe(RECRUE.email);
    recrue = { id: compte.id, ctx: tel, page: p, secret };
    verifie(await facteursDe(compte.id) === 1, "en base : son application d'authentification");
    verifie(sql(`select role from plateforme.administrateurs where user_id = '${compte.id}'`) === "support", "en base : au support");
    await capture(p, "pf-recrue-console");
  });

  await etape("au support, chaque geste du super-administrateur, posté à la main, est refusé ; rien ne change", async () => {
    if (!recrue) return verifie(false, "la recrue n'est pas entrée : rien à essayer");
    // Ce que chaque geste changerait : la formule entière (quotas et droits compris), le prospect, les deux réglages,
    // ce que la recrue a écrit ou publié des conditions (d'autres parcours peuvent en écrire en même temps), sa trace au journal.
    const photo = async () => ({
      formule: joue("formules") ? `${formuleEnBase()}#${formuleDroits()}` : null,
      prospect: prospectId ? sql(`select count(*) from plateforme.prospects where id = '${prospectId}'`) : null,
      forfait: reglage("envois.forfait_sms"),
      reponse: reglage("courriels.reponse_a"),
      conditions: sql(`select count(*) from plateforme.conditions_service where modifie_par = '${recrue.id}' or publie_par = '${recrue.id}'`),
      journalRecrue: sql(`select count(*) from plateforme.journal_audit where acteur = '${recrue.id}'`),
      facteursAdmin: await facteursDe(admin.id),
    });
    const avant = await photo();
    const brouillon = Number(sql("select coalesce(max(version), 0) from plateforme.conditions_service where publie_le is null"));
    const gestes = [
      ["/conditions/enregistrer", { titre: "Conditions écrites par le support", texte: "x".repeat(250), changements: "" }, "écrire les conditions"],
      ["/conditions/publier", { version: String(brouillon || 1) }, "les publier"],
      ["/consommation/forfait", { canal: "sms", fournisseur: "Support", mois: "99", jour: "" }, "régler le forfait du fournisseur"],
      ...(joue("formules") ? [
        ["/consommation/formules", { codes: FORMULE.code, [`emails__${FORMULE.code}`]: "1" }, "régler les quotas d'une formule"],
        ["/formules/supprimer", { code: FORMULE.code }, "supprimer une formule"],
      ] : []),
      ...(prospectId ? [["/prospects/retirer", { id: prospectId }, "retirer un prospect"]] : []),
      ["/equipe-plateforme/double-auth", { user_id: admin.id, email: ADMIN.email, retour: "/equipe-plateforme" }, "réinitialiser la double authentification d'un autre"],
      ["/equipe-plateforme/envoyer-lien", {}, "envoyer un lien d'invitation"],
      ["/courriels/envoi/reponse", { reponse_a: "support@exemple.tn" }, "régler l'adresse des réponses"],
    ];
    for (const [chemin, formulaire, quoi] of gestes) {
      const r = await brut(recrue.ctx, "POST", chemin, { formulaire });
      const m = messageDe(r.location);
      verifie(r.status === 303 && /Seul un super-administrateur/.test(m), `${quoi} : refusé (« ${m.slice(0, 90)} »)`);
    }
    const apres = await photo();
    verifie(JSON.stringify(avant) === JSON.stringify(apres),
      "en base, rien n'a changé : la formule (ses quotas, ses droits), le prospect, le forfait, l'adresse des réponses, les conditions, le journal, la double authentification de l'administrateur");
    // À l'écran, le support lit sans pouvoir régler.
    await recrue.page.goto(`${CONSOLE}/formules`, { waitUntil: "networkidle" });
    verifie((await recrue.page.locator("main").innerText()).includes("Seul un super-administrateur change les formules.")
      && await recrue.page.locator('form[action="/formules/supprimer"]').count() === 0, "Formules, au support : en lecture, sans « Supprimer »");
    await capture(recrue.page, "pf-recrue-formules-lecture");
  });

  console.log("\n== 6. Téléphone perdu : la double authentification de la recrue réinitialisée ==");

  await etape("l'équipe la montre en double authentification ; la réinitialiser ferme ses sessions", async () => {
    if (!recrue) return verifie(false, "la recrue n'est pas entrée : rien à réinitialiser");
    await page.goto(`${CONSOLE}/equipe-plateforme`, { waitUntil: "networkidle" });
    const ligne = page.locator(".ep-liste > li", { hasText: RECRUE.email });
    verifie(espaces(await ligne.innerText()).includes("Support · double authentification · dernière connexion"), `sa ligne : « ${espaces(await ligne.innerText()).slice(0, 110)} »`);
    verifie(await page.locator(".ep-liste > li", { hasText: ADMIN.email }).getByRole("button", { name: "Réinitialiser la double auth" }).count() === 0,
      "sur sa propre ligne, l'administrateur n'a pas ce bouton");
    await clic(page, ligne.getByRole("button", { name: "Réinitialiser la double auth" }));
    const boite = page.locator(`#double-auth-${recrue.id}`);
    await boite.waitFor();
    verifie((await boite.locator(".confirmation-titre").innerText()) === `Réinitialiser la double authentification de ${RECRUE.email} ?`,
      "une confirmation le demande, avec son adresse");
    await capture(page, "pf-equipe-double-auth-confirmation");
    // Annuler d'abord : rien ne part.
    await clic(page, boite.getByRole("button", { name: "Annuler" }));
    verifie(!(await boite.isVisible()) && await facteursDe(recrue.id) === 1, "« Annuler » : la boîte se ferme, rien n'est fait");
    await clic(page, ligne.getByRole("button", { name: "Réinitialiser la double auth" }));
    // Un voleur du mot de passe n'a qu'à téléphoner : on rappelle d'abord, et on le coche (alpha, console N061).
    verifie((await boite.innerText()).includes("Rappelez cette personne d'abord"), "la boîte dit de rappeler la personne soi-même");
    const sansRappel = await brut(ctx, "POST", "/equipe-plateforme/double-auth", { formulaire: { user_id: recrue.id, email: RECRUE.email, retour: "/equipe-plateforme" } });
    verifie(messageDe(sansRappel.location).length > 0 && await facteursDe(recrue.id) === 1, `posté sans la case : refusé (« ${messageDe(sansRappel.location)} »)`);
    await boite.locator("input[name=rappelee]").check();
    await envoie(page, boite.getByRole("button", { name: "Réinitialiser" }));
    const ok = await succes(page);
    verifie(ok.startsWith(`Double authentification de ${RECRUE.email} réinitialisée.`) && ok.includes("un lien vient de partir à son adresse"), `« ${ok.slice(0, 160)} »`);
    verifie(espaces(await page.locator(".ep-liste > li", { hasText: RECRUE.email }).innerText()).includes("sans double authentification"),
      "sa ligne dit maintenant « sans double authentification »");
    verifie(await facteursDe(recrue.id) === 0, "en base : plus d'application enregistrée");
    verifie(Number(sql(`select count(*) from auth.sessions where user_id = '${recrue.id}'`)) === 0, "en base : plus aucune session");
    verifie(journal("administrateur.double_auth", RECRUE.email) === 1, "le journal garde le geste");
    await capture(page, "pf-equipe-double-auth-reinitialisee");
  });

  await etape("sur son téléphone, la console ne la reconnaît plus ; la connexion suivante redemande une application", async () => {
    if (!recrue) return;
    const p = recrue.page;
    await p.goto(CONSOLE + "/", { waitUntil: "networkidle" });
    verifie(new URL(p.url()).pathname === "/connexion", `sa session est tombée : la console la renvoie à la connexion (${new URL(p.url()).pathname})`);
    await p.locator("#email").fill("");
    await p.locator("#email").tap();
    await tape(p, RECRUE.email);
    await p.locator("#mot_de_passe").tap();
    await tape(p, RECRUE.mdp);
    await p.keyboard.press("Enter");
    await p.waitForURL(/erreur=/);
    verifie(new URL(p.url()).pathname === "/connexion", "son ancien mot de passe ne vaut plus rien : qui l'aurait volé reste dehors");
    // Le lien arrivé à son adresse, et à elle seule.
    const lettre = await (await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/email-dev/rendu/dernier?email=${encodeURIComponent(RECRUE.email)}`)).json();
    const lien = /https?:\/\/\S+bienvenue\S*/.exec(lettre.texte)?.[0];
    verifie(lettre.sujet === "Votre double authentification est réinitialisée" && Boolean(lien), `l'e-mail : « ${lettre.sujet} »`);
    await p.goto(lien, { waitUntil: "networkidle" });
    await p.locator("input[type=password]").first().waitFor();
    for (const champ of await p.locator("input[type=password]").all()) await champ.fill(RECRUE.mdp);
    await p.locator("button[type=submit]").first().tap();
    await p.waitForURL(/double-authentification/);
    await p.waitForLoadState("networkidle");
    const nouveau = (await p.locator("[data-secret-totp]").textContent()).trim();
    verifie(/^[A-Z2-7]{16,}$/.test(nouveau) && nouveau !== recrue.secret, "le nouveau mot de passe mène à un NOUVEAU QR code, à enregistrer avant d'entrer");
    await capture(p, "pf-recrue-nouvelle-application");
    await recrue.ctx.close();
  });

  await etape("la sienne propre ne se réinitialise pas ; la recrue retirée de l'équipe", async () => {
    const soi = await brut(ctx, "POST", "/equipe-plateforme/double-auth", { formulaire: { user_id: admin.id, email: ADMIN.email, retour: "/equipe-plateforme" } });
    verifie(soi.status === 303 && messageDe(soi.location) === "On ne réinitialise pas sa propre double authentification : un autre super-administrateur le fera.",
      `posté à la main pour soi : refusé (« ${messageDe(soi.location)} »)`);
    verifie(await facteursDe(admin.id) === 1, "en base : son application reste");
    if (!recrue) return;
    await page.goto(`${CONSOLE}/equipe-plateforme`, { waitUntil: "networkidle" });
    const ligne = page.locator(".ep-liste > li", { hasText: RECRUE.email });
    await envoie(page, ligne.getByRole("button", { name: `Retirer ${RECRUE.email} de l'équipe SkanEcom` }));
    verifie((await succes(page)) === "Retiré de l'équipe SkanEcom : ce compte n'entre plus dans la console.", `« ${await succes(page)} »`);
    verifie(await page.locator(".ep-liste > li", { hasText: RECRUE.email }).count() === 0, "elle quitte la liste");
    verifie(sql(`select count(*) from plateforme.administrateurs where user_id = '${recrue.id}'`) === "0", "en base : plus administratrice");
  });
}

/* ================================================================== */
console.log("\n== 7. Le rangement, par l'écran ==");

if (joue("formules")) {
  await etape("la formule d'essai supprimée ; une seconde fois, introuvable", async () => {
    await page.goto(`${CONSOLE}/formules`, { waitUntil: "networkidle" });
    const bouton = page.getByRole("button", { name: `Supprimer la formule ${FORMULE.nom}` });
    verifie(await bouton.count() === 1, "« Supprimer » sous sa colonne : elle n'est vendue à personne");
    await envoie(page, bouton);
    verifie((await succes(page)) === "Formule supprimée.", `« ${await succes(page)} »`);
    verifie(await page.locator(`th#f-${FORMULE.code}`).count() === 0, "sa colonne a quitté le tableau");
    verifie(sql(`select count(*) from plateforme.formules where code = ${litteral(FORMULE.code)}`) === "0", "en base : plus de formule d'essai");
    verifie(journal("formule.supprimer", FORMULE.code) === 1, "le journal garde la suppression");
    const encore = await brut(ctx, "POST", "/formules/supprimer", { formulaire: { code: FORMULE.code } });
    verifie(encore.status === 303 && messageDe(encore.location) === "Formule introuvable", `renvoyé une seconde fois : « ${messageDe(encore.location)} »`);
    await page.goto(`${CONSOLE}/consommation`, { waitUntil: "networkidle" });
    verifie(await page.locator("#t-formules").getByLabel(`E-mails par mois, ${FORMULE.nom}`).count() === 0, "Consommation ne la liste plus");
  });

  await etape("le forfait SMS revient à sa valeur de départ", async () => {
    // La page est rechargée ici : l'étape d'avant a pu s'arrêter ailleurs.
    await page.goto(`${CONSOLE}/consommation`, { waitUntil: "networkidle" });
    const sms = page.locator("#t-forfait form.cs-forfait", { has: page.locator('input[name="canal"][value="sms"]') });
    const depart = DEPART.forfaitSms ? JSON.parse(DEPART.forfaitSms) : null;
    for (const [sel, v] of [["#f-n-sms", depart?.fournisseur ?? ""], ["#f-m-sms", depart?.mois ? String(depart.mois) : ""], ["#f-j-sms", depart?.jour ? String(depart.jour) : ""]]) {
      await sms.locator(sel).fill("");
      if (v) { await clic(page, sms.locator(sel)); await tape(page, v); }
    }
    await envoie(page, sms.getByRole("button", { name: "Enregistrer" }));
    verifie((await succes(page, "#t-forfait")) === (depart ? "Forfait enregistré." : "Forfait oublié."), `« ${await succes(page, "#t-forfait")} »`);
    verifie(reglage("envois.forfait_sms") === DEPART.forfaitSms, `en base : la valeur de départ (${DEPART.forfaitSms || "non renseigné"})`);
  });
}

if (prospectId) {
  await etape("le prospect retiré, après confirmation ; une seconde fois, introuvable", async () => {
    await page.goto(`${CONSOLE}/prospects`, { waitUntil: "networkidle" });
    const ligne = page.locator(`#p-${prospectId}`);
    await clic(page, ligne.locator("summary", { hasText: "Étape, prochaine action, fiche" }));
    await clic(page, ligne.getByRole("button", { name: "Retirer ce prospect" }));
    const boite = page.locator(`#pr-retirer-${prospectId}`);
    await boite.waitFor();
    verifie((await boite.locator(".confirmation-titre").innerText()) === `Retirer « ${PROSPECT.nom} » ?`, "une confirmation le demande, avec son nom");
    await capture(page, "pf-prospect-retirer");
    await envoie(page, boite.getByRole("button", { name: "Retirer" }));
    verifie((await succes(page)) === "Prospect retiré.", `« ${await succes(page)} »`);
    verifie(await page.locator(`#p-${prospectId}`).count() === 0, "sa ligne a quitté la liste");
    verifie(sql(`select count(*) from plateforme.prospects where id = '${prospectId}'`) === "0", "en base : plus de prospect");
    verifie(journal("prospect.retirer", PROSPECT.nom) === 1, "le journal garde le geste, avec son nom");
    const encore = await brut(ctx, "POST", "/prospects/retirer", { formulaire: { id: prospectId } });
    verifie(encore.status === 303 && messageDe(encore.location) === "Prospect introuvable", `renvoyé une seconde fois : « ${messageDe(encore.location)} »`);
  });
}

/* ================================================================== */
if (joue("conditions")) {
  console.log("\n== 8. Les conditions de service : un brouillon, ses refus, une version d'essai publiée ==");

  let version = 0;
  const enVigueur = () => Number(sql("select coalesce(max(version), 0) from plateforme.conditions_service where publie_le is not null"));
  const brouillonEnBase = () => Number(sql("select coalesce(max(version), 0) from plateforme.conditions_service where publie_le is null"));
  // La version de ce passage, pas encore publiée, et rien de publié par lui (une autre console peut publier en même temps).
  const toujoursBrouillon = (v) => sql(`select coalesce((select publie_le is null from plateforme.conditions_service where version = ${Number(v)}), false)`) === "t"
    && journal("plateforme.conditions_publiees") === 0;

  await etape("le délai avant d'effacer une boutique partie : trop court, refusé ; réglé, puis remis", async () => {
    await page.goto(`${CONSOLE}/conditions`, { waitUntil: "networkidle" });
    const depart = await page.locator("#cdt-jours").inputValue();
    const court = await brut(ctx, "POST", "/conditions/delai", { formulaire: { jours: "5" } });
    verifie(messageDe(court.location) === "Le délai va de 30 à 365 jours.", `cinq jours, posté à la main : « ${messageDe(court.location)} »`);
    for (const j of [String(Number(depart) === 60 ? 61 : 60), depart]) {
      await page.locator("#cdt-jours").fill(j);
      await envoie(page, page.locator("section:has(#t-cdt-delai)").getByRole("button", { name: "Enregistrer" }));
      verifie((await succes(page)).includes(`auront ${j} jours pour reprendre leurs données`), `« ${await succes(page)} »`);
    }
    await capture(page, "pf-conditions-delai");
  });

  await etape("le brouillon de la version suivante : trop court, refusé ; un champ entre crochets, la publication refusée", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Conditions de service" }));
    await page.waitForURL(/\/conditions$/);
    await page.waitForLoadState("networkidle");
    const v0 = enVigueur();
    const b0 = brouillonEnBase();
    note("INFO  ", `au départ : version en vigueur ${v0 || "aucune"}, brouillon ${b0 ? `de la version ${b0}` : "aucun"}`);
    if (await page.locator('[id="t-cdt-brouillon"]').count() === 0) {
      verifie(v0 > 0, `sans brouillon, une version en vigueur (${v0})`);
      const ecrire = page.getByRole("link", { name: `Écrire la version ${v0 + 1}` });
      verifie(new URL((await ecrire.getAttribute("href")) ?? "", CONSOLE).hash === "#cdt-brouillon", `« Écrire la version ${v0 + 1} » mène à la carte du brouillon (#cdt-brouillon)`);
      await clic(page, ecrire);
      await page.waitForURL(/nouvelle=1/);
      await page.waitForLoadState("networkidle");
      verifie((await page.locator(".cdt-brouillon").innerText()).includes("Pas encore enregistré."), "« Écrire la version suivante » : un brouillon qui part du texte en vigueur, pas encore enregistré");
      // Rien à publier tant que rien n'est enregistré.
      const rien = await brut(ctx, "POST", "/conditions/publier", { formulaire: { version: String(v0 + 1) } });
      verifie(messageDe(rien.location) === "Aucun brouillon à publier (ou il a changé entre-temps : rechargez la page).",
        `publier sans brouillon enregistré : refusé (« ${messageDe(rien.location)} »)`);
    }
    // Un identifiant par élément : « t-cdt-brouillon » au titre seul, qui nomme la carte ; « cdt-brouillon » à la carte, cible des retours.
    const ids = await page.evaluate(() => ({
      titres: document.querySelectorAll('[id="t-cdt-brouillon"]').length,
      titre: document.getElementById("t-cdt-brouillon")?.tagName ?? "",
      cartes: document.querySelectorAll('[id="cdt-brouillon"]').length,
      carte: document.getElementById("cdt-brouillon")?.matches('section.cdt-brouillon[aria-labelledby="t-cdt-brouillon"]') ?? false,
    }));
    verifie(ids.titres === 1 && ids.titre === "H2" && ids.cartes === 1 && ids.carte,
      `un seul élément porte « t-cdt-brouillon », le titre (${ids.titres} × ${ids.titre}) ; la carte, nommée par lui, porte « cdt-brouillon » (${ids.cartes})`);
    version = Number((await page.locator('[id="t-cdt-brouillon"]').first().innerText()).match(/version (\d+)/)?.[1]);
    verifie(version === (b0 || v0 + 1), `le brouillon est celui de la version ${version}`);
    verifie(await page.getByRole("region", { name: `Brouillon de la version ${version}`, exact: true }).count() === 1,
      `la carte du brouillon se nomme par son titre, « Brouillon de la version ${version} »`);

    // Trop court : le navigateur ne laisse pas partir ; posté à la main, la base refuse.
    const court = await brut(ctx, "POST", "/conditions/enregistrer", { formulaire: { titre: "Essai", texte: "Trop court.", changements: "" } });
    verifie(messageDe(court.location) === "Le titre (3 à 120 caractères) et le texte (200 caractères au moins) sont attendus.",
      `un texte trop court, posté à la main : refusé (« ${messageDe(court.location)} »)`);
    verifie(new URL(court.location, CONSOLE).hash === "#cdt-brouillon", `le refus ramène à la carte du brouillon (${new URL(court.location, CONSOLE).hash})`);
    // D'autres parcours peuvent écrire les conditions en même temps : on regarde ce que CE passage a écrit.
    const ecritsParLeParcours = () => Number(sql(`select count(*) from plateforme.conditions_service where modifie_par = '${admin.id}' and modifie_le >= ${litteral(DEBUT)}`));
    verifie(ecritsParLeParcours() === 0 && journal("plateforme.conditions_brouillon") === 0, "en base : aucun brouillon créé ni changé");

    const texte = await page.locator("#cdt-texte").inputValue();
    // Le modèle de départ (base neuve) a ses champs entre crochets : la version d'essai les remplit d'un mot qui le dit.
    // Les paragraphes « Version d'essai » des passages d'avant sont retirés : un seul, celui de ce passage, et le texte ne grossit pas.
    const complete = texte.replace(/\[([^\]\n]+)\]/g, (_, x) => `${x} (essai)`)
      .replace(/\n*## Version d'essai\n\nCette version est publiée par un parcours automatique[^\n]*/g, "");
    await page.locator("#cdt-titre").fill("");
    await clic(page, page.locator("#cdt-titre"));
    await tape(page, TITRE_ESSAI);
    await page.locator("#cdt-texte").fill(`${complete}\n\n${PARAGRAPHE_ESSAI} [nom de l'essai à retirer]`);
    if (version > 1) await page.locator("#cdt-changements").fill("");
    await envoie(page, page.getByRole("button", { name: "Enregistrer le brouillon" }));
    verifie((await succes(page)) === `Brouillon de la version ${version} enregistré. Rien ne change pour les boutiques tant qu'il n'est pas publié.`,
      `« ${await succes(page)} »`);
    verifie(new URL(page.url()).hash === "#cdt-brouillon" && await page.locator("#cdt-brouillon").count() === 1,
      `de retour sur la carte du brouillon (${new URL(page.url()).hash})`);
    verifie(ecritsParLeParcours() === 1, "en base : le brouillon de ce passage");
    // (les mêmes marques reviennent dans « Voir le rendu », replié : on lit l'avertissement)
    const marques = await page.locator(".cdt-brouillon [role=note] .cdt-a-completer").allInnerTexts();
    verifie(marques.length === 1 && marques[0] === "[nom de l'essai à retirer]", `« À compléter avant de publier (1) » : ${marques.join(", ")}`);
    const publier = page.getByRole("button", { name: `Publier la version ${version}` });
    verifie(await publier.isDisabled(), "« Publier » reste grisé");
    await capture(page, "pf-conditions-a-completer");
    const crochets = await brut(ctx, "POST", "/conditions/publier", { formulaire: { version: String(version) } });
    verifie(messageDe(crochets.location) === "Il reste à compléter : [nom de l'essai à retirer].", `posté à la main malgré tout : refusé (« ${messageDe(crochets.location)} »)`);
    verifie(new URL(crochets.location, CONSOLE).hash === "#cdt-brouillon", `le refus ramène à la carte du brouillon (${new URL(crochets.location, CONSOLE).hash})`);
    verifie(toujoursBrouillon(version), `en base : la version ${version} reste un brouillon, rien de publié`);
  });

  await etape("« ce qui change » exigé après la première version ; puis la version d'essai publiée", async () => {
    if (!version) return verifie(false, "pas de brouillon : rien à publier");
    const texte = (await page.locator("#cdt-texte").inputValue()).replace(" [nom de l'essai à retirer]", "");
    await page.locator("#cdt-texte").fill(texte);
    if (version > 1) {
      await envoie(page, page.getByRole("button", { name: "Enregistrer le brouillon" }));
      verifie(await page.locator(".cdt-brouillon .cdt-a-completer").count() === 0, "plus rien entre crochets, ni dans l'avertissement ni dans le rendu");
      await clic(page, page.getByRole("button", { name: `Publier la version ${version}` }));
    await envoie(page, page.getByRole("button", { name: "Publier définitivement" }));
      verifie((await erreur(page)) === "Dites ce qui change par rapport à la version d'avant : le commerçant le lit avant d'accepter.",
        `sans « Ce qui change » : refusé (« ${await erreur(page)} »)`);
      verifie(new URL(page.url()).hash === "#cdt-brouillon", `le refus ramène à la carte du brouillon (${new URL(page.url()).hash})`);
      verifie(toujoursBrouillon(version), `en base : la version ${version} reste un brouillon, rien de publié`);
      await clic(page, page.locator("#cdt-changements"));
      await tape(page, CHANGEMENTS_ESSAI);
    }
    await envoie(page, page.getByRole("button", { name: "Enregistrer le brouillon" }));
    verifie((await succes(page)).startsWith(`Brouillon de la version ${version} enregistré.`), "le brouillon complet est enregistré");
    await clic(page, page.locator(".cdt-brouillon .cdt-lire > summary"));
    const rendu = await page.locator(".cdt-brouillon .cdt-lire").innerText();
    verifie(rendu.includes(MARQUE_ESSAI) && await page.locator(".cdt-brouillon .cdt-lire h2, .cdt-brouillon .cdt-lire h3", { hasText: /^Version d'essai$/ }).count() === 1,
      "« Voir le rendu » : le paragraphe de CE passage, sous un seul titre « Version d'essai »");
    await capture(page, "pf-conditions-brouillon-pret", true);
    await clic(page, page.getByRole("button", { name: `Publier la version ${version}` }));
    await envoie(page, page.getByRole("button", { name: "Publier définitivement" }));
    verifie((await succes(page)).startsWith(`Version ${version} publiée : chaque propriétaire la trouve dans son backoffice, à accepter`), `« ${await succes(page)} »`);
    verifie(enVigueur() === version && sql(`select titre from plateforme.conditions_service where version = ${version}`) === TITRE_ESSAI,
      `en base : la version ${version} en vigueur, titrée « ${TITRE_ESSAI} »`);
    const paragraphes = Number(sql(`select (length(texte) - length(replace(texte, '## Version d''essai', ''))) / length('## Version d''essai')
      from plateforme.conditions_service where version = ${version}`));
    verifie(paragraphes === 1 && sql(`select strpos(texte, ${litteral(MARQUE_ESSAI)}) > 0 from plateforme.conditions_service where version = ${version}`) === "t",
      `en base : un seul paragraphe « Version d'essai » (${paragraphes}), celui de ce passage`);
    verifie((await page.locator("h2#t-cdt-vigueur").innerText()).includes(`En vigueur : version ${version}`), "la carte « En vigueur » le dit");
    if (version > 1) verifie((await page.locator('section[aria-labelledby="t-cdt-vigueur"]').innerText()).includes(CHANGEMENTS_ESSAI), "avec ce qui change");
    const boutiques = espaces(await page.locator('section[aria-labelledby="t-cdt-boutiques"] .carte-tete p').innerText());
    verifie(new RegExp(`n'ont pas encore accepté la version ${version}\\.$`).test(boutiques) || boutiques === "Aucune boutique cliente pour l'instant (les démonstrations ne comptent pas).",
      `les boutiques clientes : « ${boutiques} »`);
    verifie(journal("plateforme.conditions_publiees", `version ${version}`) === 1, "le journal garde la publication");
    const rejouee = await brut(ctx, "POST", "/conditions/publier", { formulaire: { version: String(version) } });
    verifie(messageDe(rejouee.location) === "Aucun brouillon à publier (ou il a changé entre-temps : rechargez la page).",
      `la même publication, rejouée : refusée (« ${messageDe(rejouee.location)} »)`);
    await capture(page, "pf-conditions-publiee", true);
  });

  await etape("ce que voit une boutique : un bandeau, la version d'essai à lire — jamais un blocage", async () => {
    if (!version || enVigueur() !== version) return verifie(false, "pas de version d'essai en vigueur");
    // Un propriétaire sans application d'authentification enregistrée : « Plus tard » le laisse entrer, rien n'est changé.
    let obs = null;
    for (const o of OBSERVATEURS) {
      if (sql(`select count(*) from plateforme.boutiques where slug = '${o.slug}' and statut <> 'fermee'`) === "0") continue;
      const u = await compteDe(o.email);
      if (u && await facteursDe(u.id, true) === 0) { obs = { ...o, id: u.id }; break; }
    }
    if (!obs) return note("INFO  ", "aucun propriétaire libre de double authentification : la vue d'une boutique est sautée");
    const tel = await navigateur.newContext(TELEPHONE);
    const p = await tel.newPage();
    t.espion(p, obs.slug);
    await p.goto(GESTION + "/connexion", { waitUntil: "networkidle" });
    await p.locator("#email").tap();
    await tape(p, obs.email);
    await p.locator("#mot_de_passe").tap();
    await tape(p, MDP_EQUIPE);
    await p.keyboard.press("Enter");
    await p.waitForURL((u) => !u.pathname.endsWith("/connexion"), { timeout: 20_000 });
    if (/double-authentification/.test(p.url())) {
      await p.waitForLoadState("networkidle");
      await envoie(p, () => p.getByRole("button", { name: "Plus tard" }).tap());
    }
    await p.waitForURL(new RegExp(`/gestion/${obs.slug}`), { timeout: 20_000 });
    await p.waitForLoadState("networkidle");
    const bandeau = p.locator(".ann-conditions");
    const dit = espaces(await bandeau.innerText());
    verifie(await bandeau.isVisible() && dit.includes(`Les conditions de service de SkanEcom${version > 1 ? ` (version ${version})` : ""} attendent votre accord.`),
      `${obs.email} : un bandeau en tête de son backoffice (« ${dit.slice(0, 110)} »)`);
    await capture(p, "pf-boutique-bandeau-conditions");
    await bandeau.getByRole("link", { name: "Les lire et les accepter" }).tap();
    await p.waitForURL(new RegExp(`/gestion/${obs.slug}/conditions$`));
    await p.waitForLoadState("networkidle");
    verifie((await p.locator(".cdt-accord-carte h2").innerText()).includes("À accepter"), "la page des conditions : « À accepter »");
    verifie((await p.locator(".cdt-document-titre").innerText()) === TITRE_ESSAI && (await p.locator(".cdt-document").innerText()).includes(`Version ${version}, publiée`),
      `le texte en vigueur : « ${TITRE_ESSAI} », version ${version}`);
    verifie((await p.locator(".cdt-document").innerText()).includes(MARQUE_ESSAI), "le paragraphe qui dit l'essai, celui de ce passage, se lit");
    if (version > 1) verifie((await p.locator(".cdt-accord-carte").innerText()).includes(CHANGEMENTS_ESSAI), "ce qui change, lu en premier");
    verifie(await tientDansLEcran(p), "au téléphone, la page tient dans la largeur");
    await capture(p, "pf-boutique-conditions-a-accepter", true);
    // Pas un blocage : sans rien accepter, le reste du backoffice s'ouvre comme avant.
    for (const ecran of ["produits", "reglages"]) {
      await p.goto(`${GESTION}/gestion/${obs.slug}/${ecran}`, { waitUntil: "networkidle" });
      verifie(new URL(p.url()).pathname === `/gestion/${obs.slug}/${ecran}` && await p.locator("h1").first().isVisible(),
        `sans rien accepter, « ${espaces(await p.locator("h1").first().innerText())} » s'ouvre (${ecran}), le bandeau en tête`);
    }
    const accord = sql(`select count(*) from plateforme.conditions_acceptations a join plateforme.boutiques b on b.id = a.boutique_id
                        where b.slug = '${obs.slug}' and a.version = ${version}`);
    verifie(accord === "0", "rien n'a été accepté au nom de la boutique");
    await tel.close();
    // Le QR code montré avant « Plus tard » avait commencé une inscription : elle est retirée, le compte est comme avant.
    const retirees = await retireInscriptionsCommencees(obs.id);
    verifie(await facteursDe(obs.id) === 0, `${obs.email} : l'inscription commencée par le QR code retirée (${retirees}), aucune application enregistrée`);
  });
}

/* ================================================================== */
if (joue("etat")) {
  console.log("\n== 9. État technique et e-mail reçu ==");

  await etape("les certificats des domaines : en local, aucun domaine en ligne à vérifier", async () => {
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "État technique" }));
    await page.waitForURL(/\/etat$/);
    await page.waitForLoadState("networkidle");
    const carte = page.locator('section[aria-labelledby="t-domaines"]');
    const enLigne = Number(sql("select count(*) from plateforme.domaines where hote <> 'localhost' and hote not like '%.localhost'"));
    if (enLigne > 0) {
      // Un autre parcours a branché un vrai domaine : le vérifier écrirait sur sa boutique.
      return note("INFO  ", `${enLigne} domaine(s) en ligne (posés par un autre parcours) : la vérification n'est pas lancée d'ici`);
    }
    verifie((await carte.innerText()).includes("Les domaines en « .localhost » ne se vérifient pas") && await carte.getByRole("button", { name: /^Vérifier/ }).count() === 0,
      "tous en « .localhost » : la carte le dit, sans bouton");
    // Ce que le formulaire de la carte enverrait (rien d'autre que le geste), depuis la page.
    await envoie(page, () => page.evaluate(() => {
      const f = Object.assign(document.createElement("form"), { method: "post", action: "/etat/domaines" });
      document.querySelector('section[aria-labelledby="t-domaines"] .et-pied').append(f);
      f.requestSubmit();
    }));
    verifie((await erreur(page, 'section[aria-labelledby="t-domaines"]')) === "Aucun domaine en ligne à vérifier.",
      `envoyé malgré tout : la carte répond « ${await erreur(page, 'section[aria-labelledby="t-domaines"]')} »`);
    verifie(sql("select count(*) from plateforme.domaines where certificat_verifie_le > now() - interval '1 minute'") === "0", "en base : aucun domaine marqué vérifié");
    await carte.scrollIntoViewIfNeeded();
    await capture(page, "pf-etat-domaines");
  });

  await etape("un e-mail reçu : l'écran de l'aperçu en ligne, introuvable en local", async () => {
    const apercu = sql("select count(*) from pg_proc where proname = 'console_courriel_apercu'") !== "0";
    const sans = await brut(null, "GET", "/courriels/recu/1");
    verifie(sans.status >= 300 && sans.status < 400 && new URL(sans.location, CONSOLE).pathname === "/connexion", `sans session : la connexion (${sans.status})`);
    const illisible = await page.goto(`${CONSOLE}/courriels/recu/pas-un-numero`, { waitUntil: "networkidle" });
    verifie(illisible.status() === 404 && (await page.locator("h1").first().innerText()).includes("Page introuvable"), `un numéro illisible : « Page introuvable » (HTTP ${illisible.status()})`);
    if (apercu) {
      // L'aperçu en ligne (supabase/apercu/codes-demo.sql) : le dernier e-mail gardé s'ouvre dans son cadre.
      const id = sql("select coalesce((select id::text from plateforme.codes_apercu where html is not null order by le desc limit 1), '')");
      if (!id) return note("INFO  ", "aucun e-mail gardé dans la dernière heure");
      const r = await page.goto(`${CONSOLE}/courriels/recu/${id}`, { waitUntil: "networkidle" });
      verifie(r.status() === 200 && await page.locator("iframe.crl-cadre").count() === 1, "l'e-mail gardé s'affiche dans son cadre isolé");
      await capture(page, "pf-courriel-recu");
      return;
    }
    // En local, l'application n'en garde aucun (COURRIELS_ENVOI=relais : c'est le relais qui les garde).
    const r = await page.goto(`${CONSOLE}/courriels/recu/1`, { waitUntil: "networkidle" });
    verifie(r.status() === 404 && (await page.locator("h1").first().innerText()).includes("Page introuvable"),
      `en local, aucun e-mail gardé par l'application : « Page introuvable » (HTTP ${r.status()})`);
    await capture(page, "pf-courriel-recu-local");
  });
}

/* ================================================================== */
if (joue("referencement")) {
  console.log("\n== 9 bis. Référencement : ce que Google voit de chaque boutique ==");
  const MAYMAR = "(select id from plateforme.boutiques where slug = 'maymar')";

  await etape("Référencement : toutes les boutiques en une table, une démonstration jamais référençable, le compte de SkanEcom chez Google", async () => {
    // Depuis l'accueil de la console (l'étape d'avant finit sur une page introuvable, sans navigation).
    await page.goto(`${CONSOLE}/`, { waitUntil: "networkidle" });
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Référencement" }));
    await page.waitForURL(/\/referencement$/);
    await page.waitForLoadState("networkidle");
    verifie((await page.locator("h1").innerText()).trim() === "Référencement", "la page s'ouvre depuis la navigation (Piloter → Référencement)");
    const nb = Number(sql("select count(*) from plateforme.boutiques"));
    verifie(await page.locator("table.rf-tableau tbody tr").count() === nb, `toutes les boutiques, en une table (${nb})`);
    const demo = sql("select coalesce((select slug from plateforme.boutiques where demonstration order by slug limit 1), '')");
    if (demo) {
      verifie(espaces(await page.locator(`tr[data-boutique="${demo}"]`).innerText()).includes("Démonstration : jamais référencée"),
        `${demo}, une démonstration : jamais référençable`);
    }
    verifie(espaces(await page.locator('tr[data-boutique="maymar"] td').nth(1).innerText()) === "Oui", "Maymar, cliente ouverte : référençable");
    const compte = espaces(await page.locator("main").innerText());
    verifie(compte.includes("releves-search-console@skanecom-local.test"), "le compte de SkanEcom chez Google est dit (celui du poste, outils/api-locale.sh)");
    verifie(!(await page.content()).includes("PRIVATE KEY"), "la clé du compte de service ne paraît jamais");
    await capture(page, "pf-referencement");
  });

  await etape("un tour des tâches de fond : Maymar relevée dans Search Console (simulée), et ses chiffres sont ceux de Google", async () => {
    // Le simulateur ouvre la propriété de Maymar au compte de développement (déjà ouverte au départ : rien ne change).
    const ouverte = await fetch(`${RELAIS}/google-dev/essai/proprietes`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ siteUrl: "sc-domain:maymar.localhost", permissionLevel: "siteOwner" }),
    });
    verifie(ouverte.ok, `le simulateur de Google répond (HTTP ${ouverte.status})`);
    // Relevée plus tôt aujourd'hui (un passage d'avant) : de nouveau due, sans attendre demain.
    sql(`update public.search_console_etats set essai_le = null, pris_le = null where boutique_id = ${MAYMAR}`);
    await page.goto(`${CONSOLE}/etat`, { waitUntil: "networkidle" });
    await envoie(page, page.getByRole("button", { name: "Faire partir les files maintenant" }));
    const [lien, au] = sql(`select coalesce((select coalesce(etat, '') || '|' || coalesce(au::text, '') from public.search_console_etats where boutique_id = ${MAYMAR}), '|')`).split("|");
    verifie(lien === "reliee" && /^\d{4}-\d{2}-\d{2}$/.test(au), `Maymar est relevée, jusqu'au dernier jour que Google a fini de compter (${lien || "rien"}, ${au || "—"})`);
    if (lien !== "reliee") return;
    const du = sql(`select ('${au}'::date - 27)::text`);
    const google = await (await fetch(`${RELAIS}/google-dev/essai/chiffres?${new URLSearchParams({ siteUrl: "sc-domain:maymar.localhost", du, au })}`)).json();
    await clic(page, page.locator(".app-cote").getByRole("link", { name: "Référencement" }));
    await page.waitForURL(/\/referencement$/);
    await page.waitForLoadState("networkidle");
    const ligne = page.locator('tr[data-boutique="maymar"]');
    verifie(espaces(await ligne.innerText()).includes("Reliée"), "Search Console : reliée");
    const sc = chiffres(await ligne.locator(".rf-sc-chiffres").innerText());
    verifie(sc.startsWith(`${google.apparitions}apparitions·${google.clics}clic`),
      `les 28 jours du dernier relevé, tels que Google les compte : ${google.apparitions} apparitions, ${google.clics} clics (« ${sc.slice(0, 60)} »)`);
    verifie(Number(sql(`select count(*) from public.search_console_jours where boutique_id = ${MAYMAR}`)) > 28, "l'historique jour par jour est gardé en base");
    await capture(page, "pf-referencement-releve");
  });

  await etape("« Relever » une boutique sans attendre le tour du jour : gardé un quart d'heure, puis relevée tout de suite", async () => {
    const relever = () => page.getByRole("button", { name: "Relever Maymar maintenant" });
    await envoie(page, relever());
    verifie(/Maymar : Le relevé vient d'être fait : on peut le refaire dans \d+ min/.test(espaces(await page.getByRole("alert").first().innerText())),
      "juste après le tour : trop tôt, et l'écran dit dans combien de minutes");
    sql(`update public.search_console_etats set essai_le = now() - interval '20 minutes', releve_le = now() - interval '1 day' where boutique_id = ${MAYMAR}`);
    await envoie(page, relever());
    verifie(espaces(await page.getByRole("status").first().innerText()).includes("Maymar : Relevé fait dans la propriété sc-domain:maymar.localhost"),
      "passé le quart d'heure : relevée d'un geste, la propriété est dite");
    verifie(sql(`select (releve_le > now() - interval '2 minutes')::text from public.search_console_etats where boutique_id = ${MAYMAR}`) === "true", "le relevé est bien d'à l'instant");
    await capture(page, "pf-referencement-relever");
  });
}

/* ================================================================== */
// Le site public de SkanEcom (skanecom.localhost) : une démonstration y paraît si la console l'y met.
const SITE = t.adresse("skanecom.localhost");
const SITE_DEMANDE = { commerce: `Chaussures de l'essai ${ID}`, contact: "Nizar", telephone: `5${horloge}`, ville: "Sfax", message: `Essai ${ID} : je vends des chaussures, une centaine d'articles.` };
const SITE_DEMO = "atelier-ocre";
const siteDemoAuDepart = sql(`select coalesce((select sur_le_site::text from plateforme.boutiques where slug = ${litteral(SITE_DEMO)}), '')`);
if (joue("site")) {
  console.log("\n== 9 ter. Le site public de SkanEcom : l'offre, les modèles, la demande qui devient un prospect ==");
  let visiteur = null;
  const modelesVus = async () => (await visiteur.locator(".sp-modele h3").allTextContents()).map((x) => x.trim()).sort();

  await etape("un commerçant ouvre le site au téléphone : l'offre, les modèles que la console y met, les formules sans prix inventé", async () => {
    const ctxV = await navigateur.newContext(TELEPHONE);
    visiteur = await ctxV.newPage();
    t.espion(visiteur, "site-public");
    const r = await visiteur.goto(`${SITE}/`, { waitUntil: "networkidle" });
    verifie(r.status() === 200 && /boutique en ligne/.test(espaces(await visiteur.locator("h1").textContent())), `HTTP ${r.status()}, le titre dit l'offre`);
    const attendus = sql("select coalesce(string_agg(nom, '|' order by nom), '') from plateforme.boutiques where demonstration and sur_le_site and statut = 'active'")
      .split("|").filter(Boolean).sort();
    const vus = await modelesVus();
    verifie(vus.length > 0 && JSON.stringify(vus) === JSON.stringify(attendus), `les modèles : les démonstrations que la console met sur le site (${vus.join(", ")})`);
    verifie(!vus.some((n) => /DEWALT|Phone House/.test(n)), "aucune démonstration au nom d'une vraie marque");
    const formules = Number(sql("select count(*) from plateforme.formules"));
    // Un prix ne paraît que s'il est fixé ET que la console le montre (« Vos prix sur le site », page Formules).
    const sansPrix = Number(sql("select count(*) from plateforme.formules where prix_mensuel_millimes is null or not private.site_prix()"));
    verifie(await visiteur.locator(".sp-formule").count() === formules
      && await visiteur.locator(".sp-formule-prix", { hasText: "Prix donné au premier appel" }).count() === sansPrix,
      `les ${formules} formules ; un prix pas fixé, ou pas montré, ne se lit pas`);
    // Une section qui rogne ce qui dépasse (overflow: clip) cacherait un débord : chaque titre, texte et bouton est mesuré.
    const debords = await visiteur.evaluate(() => [...document.querySelectorAll("main :is(h1, h2, h3, p, .sp-bouton)")]
      .filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > window.innerWidth + 1).length);
    verifie(debords === 0 && await visiteur.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      `rien ne déborde au téléphone (${debords} élément(s) hors de l'écran)`);
    // « Vous vendez quoi ? » : l'ouverture prend la photo de la boutique de ce métier.
    const photo = () => visiteur.locator(".sp-scene-photo").evaluate((i) => i.currentSrc || i.src);
    const avant = await photo();
    await visiteur.locator(".sp-choix label").nth(1).tap();
    let apres = avant;
    for (let i = 0; i < 20 && apres === avant; i++) { await visiteur.waitForTimeout(200); apres = await photo(); }
    verifie(apres !== avant && await visiteur.locator(".sp-choix input").nth(1).isChecked(), "un autre métier : l'ouverture change de photo");
    verifie(await visiteur.locator(".sp-apercu iframe").count() === 0, "au téléphone, pas de vitrine chargée en plus de la page");
    // Sur ordinateur, la vraie démonstration vit dans un téléphone posé sur la photo.
    const ctxO = await navigateur.newContext({ viewport: { width: 1440, height: 900 } });
    const ordi = await ctxO.newPage();
    await ordi.goto(`${SITE}/`, { waitUntil: "load" });
    let pret = false;
    for (let i = 0; i < 60 && !pret; i++) { pret = await ordi.locator(".sp-telephone .sp-apercu[data-pret]").count() === 1; if (!pret) await ordi.waitForTimeout(250); }
    verifie(pret, "sur ordinateur, la vitrine de la première démonstration se charge, en direct");
    await ctxO.close();
    const www = await brut(null, "GET", "/?essai=1", { base: SITE.replace("://", "://www.") });
    verifie(www.status === 308 && www.location === `${SITE}/?essai=1`, `www. redirige vers le site, même page (HTTP ${www.status})`);
    const robots = (await brut(null, "GET", "/robots.txt", { base: SITE })).texte;
    verifie(robots.includes("Disallow: /demander") && robots.includes("/sitemap.xml"), "robots.txt : tout se lit, sauf la route de la demande ; le plan du site est donné");
    await capture(visiteur, "site-ouverture");
  });

  await etape("la page « Gestion » : les vrais écrans, et le chemin vers la demande", async () => {
    await visiteur.locator("main").getByRole("link", { name: "Voir toute la gestion" }).tap();
    await visiteur.waitForURL(/\/gestion$/);
    verifie(espaces(await visiteur.locator("h1").textContent()).includes("se gère d'ici") && await visiteur.locator(".sp-g-questions > li").count() === 6,
      "le titre, et six questions avec leur écran");
    const cassees = await visiteur.evaluate(async () => {
      const l = [...document.images].filter((i) => getComputedStyle(i).display !== "none");
      for (const i of l) i.loading = "eager";
      await Promise.all(l.map((i) => i.decode().catch(() => {})));
      return l.filter((i) => !i.naturalWidth).length;
    });
    verifie(cassees === 0 && await visiteur.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `toutes les images se chargent, rien ne déborde (${cassees} cassée(s))`);
    const plan = (await brut(null, "GET", "/sitemap.xml", { base: SITE })).texte;
    verifie(plan.includes(`<loc>${SITE}/</loc>`) && plan.includes(`<loc>${SITE}/gestion</loc>`), "le plan du site donne l'accueil et la gestion");
    await capture(visiteur, "site-gestion");
    await visiteur.locator(".sp-g-fin").getByRole("link", { name: "Demander ma boutique" }).tap();
    await visiteur.waitForURL(/\/#demander$/);
    verifie(await visiteur.locator("#demander .sp-formulaire").isVisible(), "« Demander ma boutique » ramène au formulaire");
  });

  await etape("« Je veux ce style », puis la demande : sans numéro elle ne part pas ; complète, elle devient un prospect", async () => {
    const modele = visiteur.locator(".sp-modele").first();
    const nom = espaces(await modele.locator("h3").textContent());
    await modele.locator("[data-modele]").tap();
    let choisi = "";
    for (let i = 0; i < 20 && !choisi.startsWith(nom); i++) { choisi = await visiteur.locator("select[name=modele]").inputValue(); if (!choisi.startsWith(nom)) await visiteur.waitForTimeout(150); }
    verifie(choisi.startsWith(nom), `le style choisi suit dans le formulaire (« ${choisi} »)`);
    await visiteur.locator("input[name=commerce]").fill(SITE_DEMANDE.commerce);
    await visiteur.getByRole("button", { name: "Demander ma boutique" }).tap();
    verifie(espaces(await visiteur.locator(".sp-erreur").first().textContent()).includes("numéro"), "sans numéro : la demande ne part pas, le champ le dit");
    // Deux champs suffisent ; le reste s'ouvre si l'on veut, et le style choisi s'y lit d'avance.
    verifie(espaces(await visiteur.locator(".sp-plus > summary").textContent()).includes(nom), "le style choisi se lit sans ouvrir le volet");
    await visiteur.locator(".sp-plus > summary").tap();
    await visiteur.locator("input[name=contact]").fill(SITE_DEMANDE.contact);
    await visiteur.locator("input[name=telephone]").fill(SITE_DEMANDE.telephone);
    await visiteur.locator("select[name=metier]").selectOption("mode");
    await visiteur.locator("input[name=ville]").fill(SITE_DEMANDE.ville);
    await visiteur.locator("textarea[name=message]").fill(SITE_DEMANDE.message);
    await visiteur.getByRole("button", { name: "Demander ma boutique" }).tap();
    await visiteur.locator(".sp-merci").waitFor({ timeout: 15000 });
    const redit = SITE_DEMANDE.telephone.replace(/^(\d{2})(\d{3})(\d{3})$/, "$1 $2 $3");
    verifie(espaces(await visiteur.locator(".sp-merci").textContent()).includes(redit), `« C'est noté » : le numéro où l'on rappellera est redit (${redit})`);
    const enBase = sql(`select coalesce((select nom || '|' || source || '|' || etape || '|' || coalesce(ville, '') || '|' || coalesce(metier, '') || '|'
                          || (note like ${litteral(`%${nom}%`)} and note like ${litteral(`%${SITE_DEMANDE.message}%`)})::text
                          || '|' || (prochaine_le = (now() at time zone 'Africa/Tunis')::date)::text
                        from plateforme.prospects where telephone = ${litteral(`+216${SITE_DEMANDE.telephone}`)}), '')`);
    verifie(enBase === `${SITE_DEMANDE.commerce}|site|a_contacter|${SITE_DEMANDE.ville}|mode|true|true`,
      `en base : un prospect venu du site, à contacter aujourd'hui, avec sa ville, son métier, le modèle et son message (${enBase})`);
    await capture(visiteur, "site-demande-partie");
  });

  await etape("la console : le prospect venu du site est dans la liste, à rappeler", async () => {
    const id = sql(`select coalesce((select id::text from plateforme.prospects where telephone = ${litteral(`+216${SITE_DEMANDE.telephone}`)}), '')`);
    await page.goto(`${CONSOLE}/prospects`, { waitUntil: "networkidle" });
    const texte = espaces(await page.locator(`#p-${id}`).innerText().catch(() => ""));
    verifie(texte.includes(SITE_DEMANDE.commerce) && texte.includes(SITE_DEMANDE.contact) && texte.includes(SITE_DEMANDE.ville),
      `sa ligne : « ${texte.slice(0, 140)} »`);
  });

  await etape("la console retire une démonstration du site : elle n'y paraît plus ; remise, elle revient tout de suite", async () => {
    const nomDemo = sql(`select nom from plateforme.boutiques where slug = ${litteral(SITE_DEMO)}`);
    if (siteDemoAuDepart !== "true") sql(`update plateforme.boutiques set sur_le_site = true where slug = ${litteral(SITE_DEMO)}`);
    await page.goto(`${CONSOLE}/boutiques/${SITE_DEMO}`, { waitUntil: "networkidle" });
    const carte = page.locator("form.pl-site");
    verifie(espaces(await carte.innerText()).includes("Sur le site de SkanEcom : oui"), `${nomDemo} : sur le site, la fiche le dit`);
    await envoie(page, carte.getByRole("button", { name: "La retirer du site" }));
    verifie(sql(`select sur_le_site::text from plateforme.boutiques where slug = ${litteral(SITE_DEMO)}`) === "false", "en base : retirée du site");
    // La liste vient avec la page ; ses aperçus vivants (une vraie boutique chacun) n'ont pas à finir de charger.
    await visiteur.goto(`${SITE}/`, { waitUntil: "domcontentloaded" });
    verifie(!(await modelesVus()).includes(nomDemo), `le site ne la montre plus, sans attendre (${nomDemo})`);
    await envoie(page, page.locator("form.pl-site").getByRole("button", { name: "La montrer sur le site" }));
    await visiteur.goto(`${SITE}/`, { waitUntil: "domcontentloaded" });
    verifie((await modelesVus()).includes(nomDemo), "remise sur le site : elle y revient");
    verifie(journal("boutique.sur_le_site") >= 2, "le journal garde chaque geste");
    await capture(page, "site-console-demonstration");
    await visiteur.context().close();
  });
}

/* ================================================================== */
console.log("\n== 10. Rangement ==");

/* Ce que l'écran devait remettre en place et n'a pas remis (une étape arrêtée en route) : la base le remet,
   pour que le passage suivant parte du même état, et c'est un DÉFAUT. */
const remetsReglage = (cle, depart) => {
  if (depart) sql(`insert into plateforme.reglages_plateforme (cle, valeur) values (${litteral(cle)}, ${litteral(depart)}::jsonb)
                   on conflict (cle) do update set valeur = excluded.valeur, modifie_le = now()`);
  else sql(`delete from plateforme.reglages_plateforme where cle = ${litteral(cle)}`);
};

await etape("ce que le parcours a créé ou changé est remis en place", async () => {
  if (joue("formules")) {
    const formule = formuleEnBase() !== "";
    if (formule) sql(`delete from plateforme.formules where code = ${litteral(FORMULE.code)}`);
    verifie(!formule && formuleEnBase() === "", `la formule d'essai n'existe plus${formule ? " (retirée par la base : l'écran ne l'avait pas supprimée)" : ""}`);
  }
  if (joue("site")) {
    sql(`delete from plateforme.prospects where telephone = ${litteral(`+216${SITE_DEMANDE.telephone}`)}`);
    if (siteDemoAuDepart) sql(`update plateforme.boutiques set sur_le_site = ${siteDemoAuDepart} where slug = ${litteral(SITE_DEMO)}`);
    verifie(sql(`select count(*) from plateforme.prospects where telephone = ${litteral(`+216${SITE_DEMANDE.telephone}`)}`) === "0",
      "la demande d'essai du site est retirée des prospects ; la démonstration est sur le site comme au départ");
  }
  if (joue("prospects")) {
    const prospect = sql(`select count(*) from plateforme.prospects where nom = ${litteral(PROSPECT.nom)}`) !== "0";
    if (prospect) sql(`delete from plateforme.prospects where nom = ${litteral(PROSPECT.nom)}`);
    verifie(!prospect, `le prospect d'essai n'existe plus${prospect ? " (retiré par la base : l'écran ne l'avait pas retiré)" : ""}`);
  }
  // Les deux réglages de la plateforme, toutes parties confondues : un geste refusé au support ne doit pas les avoir changés non plus.
  const forfait = reglage("envois.forfait_sms") === DEPART.forfaitSms;
  if (!forfait) remetsReglage("envois.forfait_sms", DEPART.forfaitSms);
  verifie(forfait && reglage("envois.forfait_sms") === DEPART.forfaitSms,
    `le forfait SMS est à sa valeur de départ (${DEPART.forfaitSms || "non renseigné"})${forfait ? "" : " : remis par la base"}`);
  const reponse = reglage("courriels.reponse_a") === DEPART.reglageReponse;
  if (!reponse) remetsReglage("courriels.reponse_a", DEPART.reglageReponse);
  verifie(reponse && reponseA() === DEPART.reponse,
    `l'adresse des réponses de l'équipe est à sa valeur de départ (${DEPART.reponse || "l'adresse d'expédition"})${reponse ? "" : " : remise par la base"}`);
});

await etape("l'administrateur du parcours et la recrue quittent la plateforme", async () => {
  const restants = sql(`select count(*) from plateforme.administrateurs where user_id = '${admin.id}'`);
  await ctx.close();
  sql(`delete from plateforme.administrateurs where user_id = '${admin.id}'`);
  // Ses sessions de ce passage, et celles du propriétaire qui a regardé les conditions : fermées (personne d'autre n'use ces comptes).
  sql(`delete from auth.sessions where created_at >= ${litteral(DEBUT)}
       and user_id in (select id from auth.users where email in (${[ADMIN.email, ...OBSERVATEURS.map((o) => o.email)].map(litteral).join(", ")}))`);
  verifie(restants === "1" && sql(`select count(*) from plateforme.administrateurs where user_id = '${admin.id}'`) === "0",
    "l'administrateur du parcours n'est plus dans l'équipe SkanEcom");
  // La recrue, entrée ou non (l'invitation crée son compte) : plus dans l'équipe, son compte effacé.
  const compte = recrue ?? await compteDe(RECRUE.email);
  if (!joue("equipe")) return;
  if (!compte) return verifie(false, "la recrue n'a jamais eu de compte : l'invitation n'est pas partie");
  sql(`delete from plateforme.administrateurs where user_id = '${compte.id}'`);
  await recrue?.ctx.close().catch(() => {});
  await gotrue("DELETE", `/admin/users/${compte.id}`);
  verifie(!(await compteDe(RECRUE.email)) && sql(`select count(*) from plateforme.administrateurs where user_id = '${compte.id}'`) === "0",
    "le compte de la recrue est effacé, et elle n'est plus dans l'équipe");
});

await navigateur.close();
/* Les portes de service, appelées hors du navigateur : le crochet du passage de l'heure (src/worker.ts l'appelle dans
   le même isolat, avec un jeton tiré pour l'appel), l'icône de la console, les fichiers des applications installables. */
function porte(base, methode, chemin, entetes = {}) {
  return new Promise((ok, ko) => {
    const req = http.request({ host: "127.0.0.1", port: Number(t.port), method: methode, path: chemin, headers: { host: new URL(base).host, ...entetes } }, (r) => {
      let texte = "";
      r.on("data", (m) => (texte += m));
      r.on("end", () => ok({ status: r.statusCode, type: r.headers["content-type"] ?? "", cache: r.headers["cache-control"] ?? "", texte }));
    });
    req.on("error", ko);
    req.end();
  });
}

await etape("les portes de service : le crochet de surveillance muet de l'extérieur, l'icône, les fichiers des applications installables", async () => {
  const sans = await porte(CONSOLE, "POST", "/crochets/surveillance");
  const faux = await porte(CONSOLE, "POST", "/crochets/surveillance?quoi=trafic", { "x-surveillance": "un-jeton-invente" });
  verifie(sans.status === 404 && sans.texte === "" && faux.status === 404 && faux.texte === "",
    `le crochet de surveillance ne répond rien de l'extérieur, sans jeton ni avec un faux (${sans.status}, ${faux.status})`);
  const icone = await porte(CONSOLE, "GET", "/favicon.ico");
  verifie(icone.status === 200 && icone.type.startsWith("image/svg+xml") && icone.texte.includes(">S</text>") && /^public, max-age=86400/.test(icone.cache),
    `l'icône d'onglet de la console : le « S » de la console, gardée un jour (${icone.status}, ${icone.type}, ${icone.cache})`);
  for (const [base, prefixe, cache, horsLigne, phrase] of [
    [GESTION, "/gestion", "skanecom-gestion-", "/gestion/hors-ligne.html", "Pas de connexion"],
    [CONSOLE, "", "skanecom-console-", "/hors-ligne.html", "La console a besoin d'Internet"],
  ]) {
    const sw = await porte(base, "GET", `${prefixe}/sw.js`);
    verifie(sw.status === 200 && sw.type.startsWith("text/javascript") && sw.texte.includes(cache) && sw.texte.includes(horsLigne) && /no-cache/.test(sw.cache),
      `${new URL(base).hostname} : le service worker est servi, jamais figé en cache, et garde son écran hors connexion (${sw.status}, ${sw.type})`);
    const page = await porte(base, "GET", horsLigne);
    verifie(page.status === 200 && page.type.startsWith("text/html") && page.texte.includes(phrase),
      `${new URL(base).hostname} : l'écran hors connexion dit « ${phrase} » (${page.status})`);
  }
});

process.exit(t.bilan());
