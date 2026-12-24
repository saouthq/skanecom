import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { creeTesteur } from "./testeur.mjs";

/* ============================================================================
   LA MATRICE RÔLES × ÉCRANS DU BACKOFFICE — chaque écran ouvert par chacun des
   sept rôles d'une équipe (propriétaire, administrateur, confirmateur,
   préparateur, magasin, comptabilité, lecture), dans la boutique Maymar. Le
   confirmateur, le préparateur et le magasin, qui travaillent debout, au
   téléphone (390 × 844) ; les autres sur ordinateur. Des comptes à ce parcours seul (…-roles@maymar.test) :
   ceux du jeu de démo (gerant@, appels@) servent à d'autres parcours, peut-être
   au même moment — leur double authentification et leurs sessions ne sont
   pas touchées.

   Les écrans viennent des fichiers (chaque page.tsx sous src/app/_console/gestion/[slug]) :
   un écran ajouté demain entre dans la matrice sans toucher à ce script.
     · Une adresse à partie variable (une commande, un client, son reçu…)
       prend le premier lien de ce genre que le propriétaire trouve en
       parcourant ses écrans, comme le ferait un humain (les écrans fixes,
       puis les fiches qu'ils montrent).
     · Ce que le jeu de démo n'a pas, le propriétaire le crée d'abord, à
       l'écran, et vérifie qu'il est enregistré : un ticket d'assistance, un
       arrivage annoncé, une caractéristique à compléter (noms horodatés) ;
       il les range à la fin (ticket réglé, arrivage annulé, caractéristique
       retirée). Une page de contenu : celle du jeu de démo. Un devis : quand
       l'écran Devis est introuvable pour le propriétaire (module fermé, le
       cas de Maymar), un numéro bien formé.
     · Un écran qui demande un paramètre (Compléter ?a=…) prend le lien qui
       le porte ; un écran qui n'est qu'un renvoi (pages, accueil → apparence)
       est reconnu à son code et jugé sur l'écran où il mène.

   Écran par écran, les sept rôles à la suite (sept appareils ouverts) :
     · jamais d'écran d'erreur (« Cette page n'a pas pu s'afficher »), de 5xx,
       ni de page hors du backoffice ;
     · un écran refusé à ce rôle renvoie ailleurs EN LE DISANT (?reserve=… et
       l'avis « réservé », qui le réserve à d'autres rôles que le sien) —
       jamais un renvoi muet ni une page « introuvable » pour un écran que le
       propriétaire ouvre ;
     · un écran ouvert à ce rôle : au moins une des fonctions SQL qu'il lit
       l'admet (private.catalogue_exige et ses sœurs, lues dans la base), et
       c'est bien le même écran que celui du propriétaire (même titre) ;
     · le propriétaire ouvre tout, sauf l'écran d'une fonction coupée ou d'un
       module que Maymar n'a pas, que l'écran « introuvable » nomme
       (« … : fonction coupée », « … : module fermé ») : alors 404 pour tout
       le monde, le même écran quel que soit le rôle ; une adresse inconnue
       aussi (« Cet écran n'existe pas ici »).
   Une rangée incohérente se rejoue une fois, seulement si un réglage de
   Maymar (réglages, modules, droits, formule, lieux de stock) a changé
   pendant qu'elle se jouait : un autre parcours peut en changer un.
   Un onglet que Chromium perd (plantage, page d'erreur du navigateur) est
   rouvert et l'écran rejoué ; une panne qui persiste se dit comme telle, pas
   comme un écran d'erreur du produit.
   Puis : le menu de chaque rôle (barre latérale, menu et onglets du
   téléphone) ne propose que des écrans qui s'ouvrent pour lui, ne lui cache
   aucun écran du menu du propriétaire qui s'ouvre pour lui, et ses écrans ne
   lui tendent pas de lien vers un écran refusé. « Se déconnecter » ne ferme
   que l'appareil où on le touche (le même compte ouvert sur deux appareils).
   À la fin, quoi qu'il arrive (finally, et Ctrl-C ou un arrêt de la CI) :
   l'équipe d'essai quitte Maymar, ses doubles authentifications et ses
   sessions sont effacées. Puis la matrice (✓ ouvert · ↪ réservé, renvoyé
   avec l'avis · ↷ renvoi muet · 404 · ✗ erreur · ⚠ panne du navigateur),
   avec ce que la base admet, les adresses d'exemple et les écarts, dans
   CAPTURES/matrice-roles.md.

     cd application && bun run parcours:roles
     (base avec le jeu de démo, API locale, vitrine lancée ; clés dans
     .outils/api-locale.env — set -a; . ../.outils/api-locale.env; set +a)
   ========================================================================== */

const t = creeTesteur();
const { note, etape, clic, tape, capture } = t;
const C = t.adresse("gestion.localhost");
const MDP = "equipe-locale-skanecom";
const SLUG = "maymar";
const BASE = `/gestion/${SLUG}`;
const MARQUE = new Date().toISOString().slice(5, 19).replace(/\D/g, ""); // MMJJhhmmss : les noms de ce passage

// Les écarts, aussi recopiés à la fin de la matrice.
const ecarts = [];
const verifie = (cond, texte) => { if (!cond) ecarts.push(texte); t.verifie(cond, texte); };
const premiereLigne = (e) => String(e?.message ?? e).split("\n")[0].slice(0, 180);
const court = (adresse) => adresse.replace(BASE, "") || "/";

const sql = (requete) => execFileSync("psql", ["-X", "-q", "-At", "-h", "127.0.0.1", "-p", process.env.BASE_LOCALE_PORT ?? "54322",
  "-U", "postgres", "-d", process.env.BASE_LOCALE_NOM ?? "skanecom", "-v", "ON_ERROR_STOP=1", "-c", requete],
  { encoding: "utf8", env: { PGPASSWORD: "postgres", ...process.env }, stdio: ["ignore", "pipe", "pipe"] }).trim();
const litteral = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function gotrue(methode, chemin, corps) {
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1${chemin}`, {
    method: methode,
    headers: { apikey: cle, authorization: `Bearer ${cle}`, "content-type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  if (!r.ok && !(methode === "POST" && r.status === 422)) throw new Error(`GoTrue ${methode} ${chemin} : HTTP ${r.status}`);
  return r.status === 204 ? null : r.json();
}

/* Le compte sans double authentification enregistrée : elle lui sera
   proposée à la connexion, comme sur un téléphone neuf. */
async function sansDoubleAuthentification(compteId) {
  const facteurs = await gotrue("GET", `/admin/users/${compteId}/factors`);
  for (const f of facteurs ?? []) await gotrue("DELETE", `/admin/users/${compteId}/factors/${f.id}`);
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

/* ---------------------------------------------------------------------------
   L'équipe : un compte par rôle, créé s'il n'existe pas, membre de Maymar le
   temps du parcours (retiré à la fin, quoi qu'il arrive).
   --------------------------------------------------------------------------- */
const ROLES = [
  { role: "proprietaire", court: "P", email: "proprio-roles@maymar.test", mobile: false, mot: "propriétaire" },
  { role: "admin", court: "A", email: "admin-roles@maymar.test", mobile: false, mot: "administrateur" },
  { role: "confirmateur", court: "C", email: "appels-roles@maymar.test", mobile: true, mot: "confirmation" },
  { role: "preparateur", court: "Pr", email: "prepa-roles@maymar.test", mobile: true, mot: "préparation" },
  { role: "vendeur", court: "M", email: "magasin-roles@maymar.test", mobile: true, mot: "magasin" },
  { role: "comptable", court: "Co", email: "compta-roles@maymar.test", mobile: false, mot: "comptabilité" },
  { role: "lecture", court: "L", email: "lecture-roles@maymar.test", mobile: false, mot: "lecture seule" },
];
const TOUS = ROLES.map((r) => r.role);
const boutiqueId = sql(`select id from plateforme.boutiques where slug = '${SLUG}'`);
if (!boutiqueId) throw new Error(`la boutique ${SLUG} n'existe pas : charger le jeu de démo`);

/* Ce que l'équipe d'essai laisse derrière elle : son appartenance à Maymar
   (un second propriétaire !), ses doubles authentifications, ses codes de
   secours, ses sessions. Synchrone : sert aussi à l'arrêt (Ctrl-C, CI). */
const comptesEssai = () => ROLES.filter((r) => r.id).map((r) => litteral(r.id)).join(", ");
function effaceTraces() {
  const ids = comptesEssai();
  if (!ids) return;
  sql(`delete from plateforme.membres where boutique_id = '${boutiqueId}' and user_id in (${ids})`);
  sql(`delete from auth.mfa_factors where user_id in (${ids})`);
  sql(`delete from plateforme.codes_secours where user_id in (${ids})`);
  sql(`delete from auth.sessions where user_id in (${ids})`);
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    try { effaceTraces(); console.log(`\n${signal} : l'équipe d'essai a quitté ${SLUG} (ce qu'elle a créé à l'écran sera rangé au prochain passage).`); }
    finally { process.exit(130); }
  });
}

for (const r of ROLES) {
  // Le compte se cherche dans la base (la liste de GoTrue s'arrête à une page).
  r.id = sql(`select id from auth.users where lower(email) = lower(${litteral(r.email)})`);
  if (!r.id) r.id = (await gotrue("POST", "/admin/users", { email: r.email, password: MDP, email_confirm: true })).id;
  if (!r.id) throw new Error(`compte ${r.email} : ni trouvé ni créé`);
}
// Un départ propre : rien d'un passage interrompu (facteurs, codes, sessions), puis l'équipe entre dans Maymar.
effaceTraces();
for (const r of ROLES) {
  sql(`insert into plateforme.membres (boutique_id, user_id, role) values ('${boutiqueId}', '${r.id}', '${r.role}')
       on conflict (boutique_id, user_id) do update set role = excluded.role, actif = true`);
}

/* ---------------------------------------------------------------------------
   Les écrans : un modèle d'adresse par page.tsx, ce que dit son code (un
   simple renvoi ? quelles fonctions SQL lit-il ?).
   --------------------------------------------------------------------------- */
const RACINE = new URL("../src/app/%5Fconsole/gestion/[slug]/", import.meta.url).pathname;
function pages(dossier) {
  const sortie = [];
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) sortie.push(...pages(chemin));
    else if (nom === "page.tsx") sortie.push(relative(RACINE, dossier));
  }
  return sortie;
}
const INCONNU = "[...inconnu]";
const MODELES = pages(RACINE).sort();
const variable = (m) => /\[[^\]]+\]/.test(m);
const adresseFixe = (m) => `${BASE}${m ? `/${m}` : ""}`;
const motif = (m) => new RegExp(`^${BASE}/${m.replace(/\[[^\]]+\]/g, "[^/?#]+")}$`);
const source = (m) => readFileSync(join(RACINE, m, "page.tsx"), "utf8");
const nomDe = (m) => m === INCONNU ? "(adresse inconnue)" : m || "(accueil)";
// Un écran qui n'est qu'un renvoi (pas de contrôle d'accès à lui, une redirection vers un autre écran).
const ALIAS = new Map(MODELES.filter((m) => m !== INCONNU).flatMap((m) => {
  const s = source(m);
  const cible = /redirect\(`\/gestion\/\$\{slug\}\/([a-z0-9/_-]+)/.exec(s)?.[1];
  return !/exigeMembre/.test(s) && cible ? [[m, cible]] : [];
}));
const RPC = new Map(MODELES.map((m) => [m, [...new Set([...source(m).matchAll(/rpc\(\s*"([a-z0-9_]+)"/g)].map((x) => x[1]))]]));

// L'écran que sert une adresse : un écran fixe d'abord, puis le plus précis des écrans variables.
const FIXES = MODELES.filter((m) => !variable(m));
const VARIABLES = MODELES.filter((m) => variable(m) && m !== INCONNU)
  .sort((a, b) => b.split("/").filter((s) => !s.startsWith("[")).length - a.split("/").filter((s) => !s.startsWith("[")).length);
function modeleDe(chemin) {
  // Un fichier à télécharger (« importer/modele.csv ») n'est pas un écran, même là où un écran attend un numéro.
  if (/\.[a-z]{2,4}$/.test(chemin)) return null;
  const f = FIXES.find((m) => adresseFixe(m) === chemin);
  return f ?? VARIABLES.find((m) => motif(m).test(chemin)) ?? null;
}

// L'écran « introuvable » (gestion/[slug]/not-found.tsx) : pourquoi le propriétaire ne l'ouvre pas.
const TITRE_INCONNU = "Cet écran n'existe pas ici";
const FONCTION_ABSENTE = /^\S.* : (fonction coupée|module fermé)$|^(Transfert|Entre magasins) : un seul lieu de stock$/;

/* ---------------------------------------------------------------------------
   Ce que la base admet : pour chaque fonction SQL qu'un écran appelle, la
   première garde de son code (private.catalogue_exige, achats_exige,
   ticket_exige_membre, « … not private.est_membre ») et les rôles qu'elle
   laisse passer ; exige_fichier_clients ferme en plus le préparateur si la
   boutique l'a réglé ainsi.
   --------------------------------------------------------------------------- */
const preparationRestreinte = sql(`select coalesce((private.reglage('${boutiqueId}', 'equipe.preparation_restreinte') #>> '{}')::boolean, false)`) === "t";
function argumentsDe(texte, debut) {
  let profondeur = 1, i = debut, courant = "", chaine = false;
  const args = [];
  while (i < texte.length && profondeur > 0) {
    const c = texte[i++];
    if (c === "'") chaine = !chaine; // '{proprietaire,admin}' : ses virgules ne séparent pas les arguments
    if (!chaine && (c === "(" || c === "[")) profondeur++;
    if (!chaine && (c === ")" || c === "]")) profondeur--;
    if (!chaine && profondeur === 1 && c === ",") { args.push(courant.trim()); courant = ""; } else if (profondeur > 0) courant += c;
  }
  args.push(courant.trim());
  return args;
}
const PORTES = new Map();
function porte(fonction) {
  if (PORTES.has(fonction)) return PORTES.get(fonction);
  let roles;
  try {
    const src = sql(`select prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = ${litteral(fonction)} limit 1`);
    const g = /private\.(catalogue_exige|achats_exige|ticket_exige_membre)\s*\(|\bnot\s+private\.(est_membre)\s*\(/.exec(src);
    if (g) {
      const nom = g[1] ?? g[2];
      const second = argumentsDe(src, g.index + g[0].length)[1];
      if (nom === "achats_exige") roles = ["proprietaire", "admin"];
      else if (nom === "ticket_exige_membre") roles = [...TOUS];
      // Sans liste : les cinq rôles d'origine (…_droits_des_roles), moins la préparation si la boutique l'a limitée.
      else if (!second) roles = sql("select array_to_string(private.roles_de_base(), ',')").split(",").filter((x) => x !== "preparateur" || !preparationRestreinte);
      else roles = sql(`select array_to_string((${second})::text[], ',')`).split(",").filter(Boolean);
      if (/exige_fichier_clients/.test(src) && preparationRestreinte) roles = roles.filter((r) => r !== "preparateur");
    }
  } catch { roles = undefined; } // une garde que ce script ne sait pas lire : rien à en conclure
  PORTES.set(fonction, roles);
  return roles;
}
/** Les rôles qu'admet au moins une des fonctions lues par l'écran (null : aucune garde lisible),
 *  et la plus stricte d'entre elles (une page en lit parfois une selon le rôle). */
function admisParLaBase(m) {
  const portes = (RPC.get(ALIAS.has(m) ? ALIAS.get(m) : m) ?? []).map((f) => [f, porte(f)]).filter(([, r]) => r);
  if (!portes.length) return null;
  const stricte = portes.reduce((a, b) => (b[1].length < a[1].length ? b : a));
  return { roles: TOUS.filter((r) => portes.some(([, x]) => x.includes(r))), portes, stricte };
}
const lisible = (roles) => roles.length === TOUS.length ? "tous" : roles.map((x) => ROLES.find((r) => r.role === x).court).join(" ");
const colonneBase = (b) => !b ? "—" : b.stricte[1].length < b.roles.length ? `${lisible(b.roles)} (au plus strict, ${b.stricte[0]} : ${lisible(b.stricte[1])})` : lisible(b.roles);
const dit = (base) => base.portes.map(([f, x]) => `${f} : ${x.length === TOUS.length ? "tous" : x.join(", ")}`).join(" ; ");

/* Ce qui décide de l'écran que voit un rôle, hors de son rôle : les réglages
   de Maymar, ses modules, ses droits, sa formule, ses lieux de stock (les
   dates de modification comprises : un réglage changé puis remis compte). */
const empreinte = () => sql(`select md5(concat_ws('|',
  (select string_agg(cle || '=' || valeur::text || '@' || updated_at, ',' order by cle) from public.reglages where boutique_id = '${boutiqueId}'),
  (select string_agg(module || '=' || actif || '@' || active_le, ',' order by module) from plateforme.modules_actifs where boutique_id = '${boutiqueId}'),
  (select string_agg(droit || '=' || accorde || '@' || modifie_le, ',' order by droit) from plateforme.droits_boutique where boutique_id = '${boutiqueId}'),
  (select coalesce(formule::text, '') from plateforme.boutiques where id = '${boutiqueId}'),
  (select string_agg(id::text, ',' order by id) from public.lieux_stock where boutique_id = '${boutiqueId}')))`);

/* ---------------------------------------------------------------------------
   Connexion : e-mail, mot de passe ; la double authentification, proposée au
   propriétaire et à l'administrateur, est faite avec la clé affichée.
   --------------------------------------------------------------------------- */
async function connexion(contexte, r) {
  const page = await contexte.newPage();
  await page.goto(C + "/connexion", { waitUntil: "networkidle" });
  const champ = async (loc, texte) => {
    if (r.mobile) await loc.tap(); else await clic(page, loc);
    await tape(page, texte);
  };
  await champ(page.locator("#email"), r.email);
  await champ(page.locator("#mot_de_passe"), MDP);
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => !u.pathname.endsWith("/connexion"), { timeout: 20000 });
  if (/double-authentification/.test(page.url())) {
    await page.waitForLoadState("networkidle");
    // Une application restée enregistrée (un passage interrompu) : retirée, la page en propose une nouvelle.
    if ((await page.locator("[data-secret-totp]").count()) === 0) {
      await sansDoubleAuthentification(r.id);
      await page.reload({ waitUntil: "networkidle" });
    }
    if (/double-authentification/.test(page.url())) {
      const secret = (await page.locator("[data-secret-totp]").textContent()).trim();
      await champ(page.locator("#code"), totp(secret));
      await page.keyboard.press("Enter");
      await page.waitForURL((u) => !/double-authentification/.test(u.pathname), { timeout: 20000 });
      r.doubleAuth = true;
    }
  }
  await page.waitForURL((u) => u.pathname.startsWith("/gestion"), { timeout: 20000 });
  // « Mon compte » d'abord après une première double authentification (les codes de secours) : on revient à la boutique.
  r.arrivee = new URL(page.url()).pathname;
  if (!r.arrivee.startsWith(BASE) || r.arrivee.endsWith("/compte")) await page.goto(`${C}${BASE}`, { waitUntil: "networkidle" });
  return page;
}

/* Un écran ouvert : ce qui s'affiche, ce qui est renvoyé. `panne` : le
   navigateur n'a pas pu l'ouvrir (onglet planté, page d'erreur de Chromium,
   délai dépassé) — rien à en conclure sur l'écran lui-même. */
const texteDe = async (loc) => ((await loc.count()) ? await loc.first().innerText() : "").replace(/\s+/g, " ").trim();
async function ouvre(page, adresse) {
  let reponse = null;
  let panne = null;
  try {
    reponse = await page.goto(C + adresse, { waitUntil: "networkidle", timeout: 45000 });
  } catch (e) {
    panne = premiereLigne(e);
  }
  const ici = page.isClosed() ? "" : page.url();
  if (!panne && ici.startsWith("chrome-error://")) panne = `page d'erreur de Chromium (${ici})`;
  if (!panne && !reponse) panne = "aucune réponse du navigateur";
  if (panne) return { panne, statut: 0, arrivee: new URL(C + adresse), erreur: false, coquille: false, reserve: null, avis: "", titre: "" };
  const arrivee = new URL(ici);
  const erreur = (await page.getByRole("heading", { name: "Cette page n'a pas pu s'afficher" }).count()) > 0;
  const coquille = (await page.locator("#principal").count()) > 0;
  const reserve = arrivee.searchParams.get("reserve");
  const avis = reserve ? await texteDe(page.locator(".avis-reserve")) : "";
  const titre = (await texteDe(page.locator(".page-tete h1"))) || (await texteDe(page.locator("#principal h1")));
  return { statut: reponse.status(), arrivee, erreur, coquille, reserve, avis, titre };
}

const liensDe = async (page, cadre = "") => (await page.locator(`${cadre} a[href]`).evaluateAll((l) => l.map((a) => a.href)).catch(() => []))
  .map((h) => new URL(h)).filter((u) => u.origin === new URL(C).origin && (u.pathname.startsWith(`${BASE}/`) || u.pathname === BASE))
  .map((u) => u.pathname + u.search);
const nomFichier = (m) => (m || "accueil").replace(/\[\.\.\.[^\]]+\]/g, "inconnu").replace(/[[\]]/g, "").replace(/[^\w-]+/g, "-");
const message = (page) => page.locator(".message-succes, .message-erreur").first().innerText().catch(() => "");
const photo = (page, nom) => capture(page, nom).catch((e) => note("NOTE  ", `capture « ${nom} » impossible : ${premiereLigne(e)}`));

/* ---------------------------------------------------------------------------
   Les appareils de l'équipe : un contexte de navigateur par rôle. Un onglet
   perdu se rouvre (les cookies restent) ; un navigateur perdu se relance, et
   chacun se reconnecte quand il en a besoin.
   --------------------------------------------------------------------------- */
let navigateur = null;
const BUREAU = { viewport: { width: 1280, height: 900 }, locale: "fr-FR" };
const TELEPHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" };
const sessions = new Map(); // rôle → { r, contexte, page, erreursJs }
const menus = new Map(); // rôle → les écrans de son menu

function ecoute(s) {
  const page = s.page;
  page.on("pageerror", (e) => s.erreursJs.push(`${new URL(page.url()).pathname} : ${String(e).slice(0, 140)}`));
}
async function entre(r) {
  const s = sessions.get(r.role) ?? { r, contexte: null, erreursJs: [] };
  if (s.page) await s.page.close().catch(() => {});
  if (!s.contexte) s.contexte = await navigateur.newContext(r.mobile ? TELEPHONE : BUREAU);
  s.page = await connexion(s.contexte, r);
  ecoute(s);
  sessions.set(r.role, s);
  return s;
}
async function rouvre(s) {
  await s.page?.close().catch(() => {});
  try {
    s.page = await s.contexte.newPage();
    ecoute(s);
  } catch {
    // Le contexte, ou le navigateur entier, est tombé avec l'onglet : un appareil neuf, et l'on se reconnecte.
    if (!navigateur.isConnected()) navigateur = await t.navigateur();
    await s.contexte?.close().catch(() => {});
    s.contexte = null;
    s.page = null;
    await entre(s.r);
  }
}
/* Un écran ouvert par ce membre ; un onglet perdu se rouvre (une fois), une
   session tombée se reprend (et se signale : elle ne devrait pas tomber). */
async function visite(s, adresse) {
  let o = await ouvre(s.page, adresse);
  if (o.panne) {
    note("NOTE  ", `${s.r.role} · ${court(adresse)} : le navigateur a lâché (${o.panne}) — onglet rouvert, l'écran est rejoué`);
    await rouvre(s);
    o = await ouvre(s.page, adresse);
  }
  if (!o.panne && /^\/(connexion|double-authentification)/.test(o.arrivee.pathname)) {
    verifie(false, `${s.r.role} : sa session tombe pendant le passage (${court(adresse)} → ${o.arrivee.pathname}) — il se reconnecte`);
    await entre(s.r);
    o = await ouvre(s.page, adresse);
  }
  return o;
}
// Une liste qu'on range : vraiment affichée, sinon « plus rien à ranger » ne se conclut pas.
const affichee = (o, chemin) => !o.panne && o.statut === 200 && o.coquille && !o.erreur && o.arrivee.pathname === chemin;

/* ---------------------------------------------------------------------------
   L'état partagé des étapes (la matrice s'écrit à la fin, même après un arrêt).
   --------------------------------------------------------------------------- */
const essai = { ticket: null, arrivage: null, attribut: null, fichier: null };
const nomArrivage = `Essai des rôles ${MARQUE}`;
const nomAttribut = `Essai rôles ${MARQUE}`;
const exemples = new Map(); // modèle → adresse concrète
const sansExemple = new Map(); // modèle → pourquoi
const matrice = new Map(); // modèle → { rôle → case }
const tendus = new Map(TOUS.map((r) => [r, []])); // rôle → [ [écran, lien] ]
const texte = (c) => c ? ({ ouvert: "✓", reserve: `↪ ${c.vers}`, muet: `↷ ${c.vers}`, introuvable: "404", erreur: "✗", panne: "⚠" })[c.genre] : "—";

/* ---------------------------------------------------------------------------
   1. Les cinq membres entrent, chacun sur son appareil ; leur menu.
   --------------------------------------------------------------------------- */
async function entrees() {
  for (const r of ROLES) {
    await etape(`${r.role} : connexion${r.mobile ? ", au téléphone" : ", sur ordinateur"}`, async () => {
      const s = await entre(r);
      verifie(new URL(s.page.url()).pathname.startsWith(BASE),
        `${r.role} : il entre dans le backoffice de Maymar${r.doubleAuth ? ", après la double authentification proposée et faite" : ""} (arrivé sur ${r.arrivee})`);
    });
    const s = sessions.get(r.role);
    if (!s) continue;
    await etape(`${r.role} : son menu`, async () => {
      const page = s.page;
      await page.goto(`${C}${BASE}`, { waitUntil: "networkidle" });
      const menu = [...new Set([...(await liensDe(page, ".app-nav")), ...(await liensDe(page, ".app-onglets"))].map((h) => h.split("?")[0]))];
      menus.set(r.role, menu);
      verifie(menu.includes(BASE) && menu.length > 1,
        `${r.role} : son menu propose ${menu.length} écrans, les commandes comprises (${menu.map((h) => court(h)).join(" ")})`);
      if (r.mobile) {
        await page.locator(".app-haut summary").tap();
        await page.locator(".app-menu-feuille .app-nav").first().waitFor({ state: "visible", timeout: 5000 });
        await capture(page, `${r.role}-menu-telephone`);
        await page.locator(".app-haut summary").tap();
      } else {
        await capture(page, `${r.role}-menu`);
      }
    });
  }
}

/* ---------------------------------------------------------------------------
   2. Le propriétaire crée ce que le jeu de démo n'a pas.
   --------------------------------------------------------------------------- */
async function creations(proprio) {
  await etape("propriétaire : un ticket d'assistance, pour avoir une fiche de ticket à ouvrir", async () => {
    const page = proprio.page;
    await page.goto(`${C}${BASE}/assistance/nouveau`, { waitUntil: "networkidle" });
    const sujet = `Essai des rôles ${MARQUE}`;
    await clic(page, page.locator("#tk-sujet"));
    await tape(page, sujet);
    await clic(page, page.locator("#tk-texte"));
    await tape(page, "Qui de l'équipe voit ce ticket ?");
    await t.envoie(page, page.getByRole("button", { name: "Envoyer à SkanEcom" }));
    const n = /\/assistance\/(\d+)/.exec(new URL(page.url()).pathname)?.[1];
    const annonce = await message(page);
    verifie(Boolean(n) && /envoyé à SkanEcom/.test(annonce), `le ticket n° ${n ?? "?"} est envoyé, sa fiche s'ouvre (« ${annonce.slice(0, 60)} »)`);
    verifie((await page.locator("h1").innerText()).includes(sujet), "la fiche porte le sujet tapé");
    essai.ticket = n ?? null;
    await capture(page, "proprietaire-ticket-ouvert");
  });

  await etape("propriétaire : un arrivage annoncé, pour avoir une fiche d'arrivage à ouvrir", async () => {
    const page = proprio.page;
    await page.goto(`${C}${BASE}/produits/arrivages/nouveau`, { waitUntil: "networkidle" });
    await clic(page, page.locator("input[name='nom']"));
    await tape(page, nomArrivage);
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date(Date.now() + 9 * 86_400_000));
    await page.locator("input[name='date_prevue']").fill(date);
    const quantite = page.locator("input[name^='q:']:visible").first();
    await clic(page, quantite);
    await tape(page, "2");
    await t.envoie(page, page.getByRole("button", { name: "Annoncer l'arrivage" }));
    const carte = page.locator("li.ar-carte", { hasText: nomArrivage }).first();
    await carte.waitFor({ timeout: 10000 });
    const changer = await carte.getByRole("link", { name: "Changer" }).getAttribute("href");
    essai.arrivage = /\/arrivages\/([0-9a-f-]{36})/.exec(changer ?? "")?.[1] ?? null;
    // Ce qui est annoncé, relu sur la carte : la date tapée, une seule ligne de 2 pièces, attendu.
    const prevu = `Prévu le ${new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Tunis" }).format(new Date(`${date}T12:00:00Z`)).replace(/\b1 /, "1er ")}`;
    const dateLue = await texteDe(carte.locator(".ar-date"));
    const lignes = await carte.locator(".ar-ligne").count();
    const chiffres = await texteDe(carte.locator(".ar-ligne .ar-chiffres"));
    const pieces = await texteDe(carte.locator(".pm-chiffres"));
    const etat = await carte.getAttribute("data-etat");
    verifie(Boolean(essai.arrivage) && etat === "attendu" && dateLue === prevu && lignes === 1 && /^2 attendues\b/.test(chiffres) && /^2 pièces\b/.test(pieces),
      `l'arrivage « ${nomArrivage} » est annoncé (${etat}) : « ${dateLue} » (attendu : « ${prevu} »), ${lignes} ligne, « ${chiffres} », « ${pieces.slice(0, 40)} », avec son lien « Changer » (${changer})`);
    await capture(page, "proprietaire-arrivage-annonce");
  });

  await etape("propriétaire : un fichier de caisse déposé, pour avoir ses colonnes à choisir (rien n'est importé)", async () => {
    const page = proprio.page;
    await page.goto(`${C}${BASE}/produits/importer`, { waitUntil: "networkidle" });
    await page.locator("#fichier").setInputFiles({ name: `essai-roles-${MARQUE}.csv`, mimeType: "text/csv", buffer: Buffer.from("REF;DESIGNATION;PV TTC\nESSAI-1;Article d'essai;10,000\n") });
    await t.envoie(page, page.getByRole("button", { name: "Continuer" }));
    essai.fichier = /\/importer\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? null;
    verifie(Boolean(essai.fichier), "le fichier est lu, ses colonnes se choisissent ; laissé là, il ne change rien au catalogue");
  });

  await etape("propriétaire : une caractéristique sans valeur, pour avoir « Compléter » à ouvrir", async () => {
    const page = proprio.page;
    await page.goto(`${C}${BASE}/produits/caracteristiques`, { waitUntil: "networkidle" });
    const form = page.locator("section[aria-labelledby='t-nouvel-attribut'] form");
    await clic(page, form.locator("#label-nouveau"));
    await tape(page, nomAttribut);
    await form.locator("input[name='type'][value='texte']").check();
    // Pas de filtre sur la vitrine pour une caractéristique d'essai.
    await form.locator("input[name='filtrable']").uncheck();
    await t.envoie(page, form.getByRole("button", { name: "Ajouter la caractéristique" }));
    const ligne = page.locator("li.ft-attribut", { hasText: nomAttribut }).first();
    await ligne.waitFor({ timeout: 10000 });
    const completer = await ligne.getByRole("link", { name: /^Compléter les \d+ manquants/ }).getAttribute("href").catch(() => null);
    essai.attribut = new URL(completer ?? "/", C).searchParams.get("a");
    verifie(Boolean(essai.attribut), `« ${nomAttribut} » est ajoutée, pour tout le catalogue : « Compléter les … manquants » la propose (${completer})`);
    await capture(page, "proprietaire-caracteristique-ajoutee");
  });

  await etape("propriétaire : une facture faite, pour avoir un document à ouvrir", async () => {
    // Faite, une facture ne s'efface pas : celle d'un passage précédent sert encore.
    const deja = sql(`select numero from public.factures where boutique_id = '${boutiqueId}' order by rang limit 1`);
    if (deja) { note("NOTE  ", `la facture ${deja} est déjà là`); return; }
    const page = proprio.page;
    // Ce que la loi demande d'y lire, le temps de la faire ; ce qui était écrit ne bouge pas.
    const identite = { "legal.raison_sociale": "Essai des rôles SARL", "legal.adresse": "1 rue de l'Essai, Tunis", "legal.matricule_fiscal": "0000000A/A/M/000" };
    const poses = sql(`insert into public.reglages (boutique_id, cle, valeur) values ${Object.entries(identite).map(([c, v]) => `('${boutiqueId}', '${c}', to_jsonb(${litteral(v)}::text))`).join(", ")}
      on conflict (boutique_id, cle) do nothing returning cle`).split("\n").filter(Boolean);
    try {
      const commande = sql(`select c.numero from public.commandes c where c.boutique_id = '${boutiqueId}' and c.statut = 'livree' and private.facture_empechee(c) is null order by c.created_at desc limit 1`);
      await page.goto(`${C}${BASE}/commandes/${commande}`, { waitUntil: "networkidle" });
      await clic(page, page.locator("#facture").getByRole("button", { name: "Faire la facture" }).first());
      const nom = page.locator("#fa-nom");
      if (await nom.count() && !(await nom.inputValue())) await nom.fill("Client d'essai");
      await t.envoie(page, page.locator("#facture-faire").getByRole("button", { name: "Faire la facture" }));
      const faite = /\/facture\/(FA-\d{4}-\d{4,})/.exec(page.url())?.[1];
      verifie(Boolean(faite), `la facture ${faite ?? "?"} de ${commande} est faite, son document s'ouvre`);
      await capture(page, "proprietaire-facture");
    } finally {
      if (poses.length) sql(`delete from public.reglages where boutique_id = '${boutiqueId}' and cle in (${poses.map(litteral).join(", ")})`);
    }
  });
}

/* ---------------------------------------------------------------------------
   3. Les adresses d'exemple : le propriétaire parcourt ses écrans.
   --------------------------------------------------------------------------- */
async function adressesExemple(proprio) {
  await etape("propriétaire : les adresses d'exemple, prises en parcourant ses écrans", async () => {
    const liens = new Set();
    const vus = new Set();
    const aParametre = [];
    const statuts = new Map(); // écran fixe → ce que le propriétaire en reçoit
    const parcourt = async (adresse) => {
      if (vus.has(adresse)) return null;
      vus.add(adresse);
      const o = await visite(proprio, adresse);
      for (const l of await liensDe(proprio.page)) liens.add(l);
      return o;
    };
    for (const m of FIXES.filter((x) => x !== INCONNU)) {
      const o = await parcourt(adresseFixe(m));
      if (o) statuts.set(m, o.statut);
      // Renvoyé sans un mot, alors que ce n'est pas un simple renvoi : l'écran demande un paramètre (completer?a=…).
      if (o && !o.panne && !o.reserve && o.statut < 400 && o.arrivee.pathname !== adresseFixe(m) && m !== "" && !ALIAS.has(m)) aParametre.push(m);
    }
    // Deux tours : les fiches trouvées sur les écrans fixes montrent à leur tour des liens (le reçu d'une commande).
    for (let tour = 0; tour < 2; tour++) {
      for (const m of VARIABLES) {
        const candidats = [...liens].filter((h) => modeleDe(h.split("?")[0]) === m);
        if (candidats.length && !exemples.has(m)) exemples.set(m, candidats[0].split("?")[0]);
        for (const h of candidats.slice(0, 3)) await parcourt(h.split("?")[0]);
      }
    }
    for (const m of aParametre) {
      const avec = [...liens].find((h) => h.startsWith(`${adresseFixe(m)}?`));
      if (avec) exemples.set(m, avec);
    }
    // Ce que le propriétaire vient de créer passe d'abord (un passage interrompu a pu laisser les siens) ;
    // puis ce qu'aucun lien ne donne.
    if (essai.ticket) exemples.set("assistance/[numero]", `${BASE}/assistance/${essai.ticket}`);
    if (essai.fichier) exemples.set("produits/importer/[id]", `${BASE}/produits/importer/${essai.fichier}`);
    if (essai.arrivage) exemples.set("produits/arrivages/[id]", `${BASE}/produits/arrivages/${essai.arrivage}`);
    if (essai.attribut && aParametre.includes("produits/caracteristiques/completer")) {
      exemples.set("produits/caracteristiques/completer", `${BASE}/produits/caracteristiques/completer?a=${essai.attribut}`);
    }
    if (!exemples.has("pages/[id]")) {
      const id = sql(`select id from public.pages_boutique where boutique_id = '${boutiqueId}' order by position, id limit 1`);
      if (id) exemples.set("pages/[id]", `${BASE}/pages/${id}`);
    }
    // Un numéro de devis inventé : seulement quand l'écran Devis lui-même est introuvable (module fermé).
    for (const m of ["devis/[numero]", "devis/[numero]/imprimer"]) {
      if (!exemples.has(m) && statuts.get("devis") === 404) exemples.set(m, `${BASE}/${m.replace("[numero]", "DEV-00001")}`);
    }
    exemples.set(INCONNU, `${BASE}/une-adresse-inconnue`);
    for (const m of MODELES) {
      if (!variable(m) && !aParametre.includes(m)) exemples.set(m, adresseFixe(m));
      if (!exemples.has(m)) sansExemple.set(m, aParametre.includes(m) ? "aucun lien ne porte son paramètre" : "aucun lien de ce genre");
    }
    verifie(sansExemple.size === 0, `chaque écran a son adresse d'exemple (${exemples.size} sur ${MODELES.length})${sansExemple.size ? ` — sans : ${[...sansExemple.keys()].join(", ")}` : ""}`);
    const vari = MODELES.filter((m) => variable(m) || aParametre.includes(m));
    note("NOTE  ", `exemples : ${vari.map((m) => `${m} → ${exemples.get(m)?.replace(BASE, "") ?? "—"}`).join(" · ")}`);
  });
}

/* ---------------------------------------------------------------------------
   4. Écran par écran, les cinq rôles à la suite.
   --------------------------------------------------------------------------- */
function classe(o, cible, chemin) {
  if (o.panne) return { genre: "panne", panne: o.panne };
  if (o.statut >= 500 || o.erreur || (o.statut < 400 && !o.coquille)) return { genre: "erreur" };
  if (o.statut === 404) return { genre: "introuvable" };
  if (o.statut >= 400) return { genre: "erreur" };
  const sur = o.arrivee.pathname.replace(BASE, "") || "/";
  if (o.reserve) return { genre: "reserve", vers: sur };
  if (o.arrivee.pathname !== cible && chemin !== BASE) return { genre: "muet", vers: sur };
  return { genre: "ouvert" };
}
async function rangee(m) {
  const adresse = exemples.get(m);
  const chemin = adresse.split("?")[0];
  const cible = ALIAS.has(m) ? `${BASE}/${ALIAS.get(m)}` : chemin;
  const ligne = {};
  const liens = {};
  for (const r of ROLES) {
    const s = sessions.get(r.role);
    if (!s) continue;
    let c;
    // Un rôle en panne ne fait pas perdre la rangée : sa case le dit, les autres se jouent.
    try {
      const o = await visite(s, adresse);
      c = classe(o, cible, chemin);
      Object.assign(c, { statut: o.statut, avis: o.avis, titre: o.titre, ecranErreur: o.erreur, horsCoquille: !o.panne && o.statut < 400 && !o.coquille });
      liens[r.role] = c.genre === "ouvert" ? await liensDe(s.page, "#principal") : [];
      // Les captures : chaque écran du propriétaire ; pour les autres, chaque refus, chaque erreur, chaque panne.
      if (r.role === "proprietaire" || c.genre !== "ouvert") await photo(s.page, `${r.role}-${nomFichier(m)}`);
    } catch (e) {
      c = { genre: "panne", panne: premiereLigne(e), statut: 0, avis: "", titre: "" };
      liens[r.role] = [];
    }
    ligne[r.role] = c;
  }
  return { ligne, liens };
}
// Une rangée qui ne tient pas debout : un réglage a peut-être changé entre deux rôles (un autre parcours).
const incoherente = (ligne) => {
  const p = ligne.proprietaire?.genre;
  return (p === "introuvable" && TOUS.some((x) => ligne[x] && ligne[x].genre !== "introuvable"))
    || (p === "ouvert" && TOUS.some((x) => ligne[x]?.genre === "introuvable"))
    || TOUS.some((x) => ["erreur", "muet"].includes(ligne[x]?.genre));
};

async function matriceDesEcrans() {
  for (const m of MODELES) {
    const nom = nomDe(m);
    if (!exemples.has(m)) continue;
    await etape(`${nom} : les cinq rôles à la suite`, async () => {
      const avant = empreinte();
      let { ligne, liens } = await rangee(m);
      // Rejouée seulement si un réglage de Maymar a changé pendant qu'elle se jouait.
      if (incoherente(ligne) && empreinte() !== avant) {
        const premiere = ROLES.map((r) => texte(ligne[r.role])).join(" · ");
        ({ ligne, liens } = await rangee(m));
        note("NOTE  ", `${nom} : un réglage de ${SLUG} a changé pendant la rangée, rejouée une fois (${premiere} → ${ROLES.map((r) => texte(ligne[r.role])).join(" · ")})`);
      }
      matrice.set(m, ligne);
      const base = admisParLaBase(m);
      const p = ligne.proprietaire;
      for (const r of ROLES) {
        const c = ligne[r.role];
        if (!c) { verifie(false, `${r.role} · ${nom} : pas de case dans la rangée (sa connexion a échoué)`); continue; }
        for (const l of liens[r.role] ?? []) tendus.get(r.role).push([m, l.split("?")[0]]);
        if (c.genre === "panne") {
          verifie(false, `${r.role} · ${nom} : le navigateur n'a pas pu ouvrir l'écran, même dans un onglet neuf (panne du navigateur, pas un écran du produit : ${c.panne})`);
          continue;
        }
        verifie(c.genre !== "erreur", `${r.role} · ${nom} : pas d'écran d'erreur (HTTP ${c.statut}${c.ecranErreur ? ", « Cette page n'a pas pu s'afficher »" : ""}${c.horsCoquille ? ", page hors du backoffice" : ""}${c.genre === "erreur" && base ? ` — la base : ${dit(base)}` : ""})`);
        if (c.genre === "reserve") {
          // L'avis nomme l'écran, et le réserve à d'autres rôles que le sien.
          const qui = /Cet écran est réservé (.*?) : demandez/.exec(c.avis)?.[1] ?? "";
          verifie(/^« .+ » n'est pas ouvert à votre rôle/.test(c.avis) && Boolean(qui) && !qui.includes(r.mot),
            `${r.role} · ${nom} : refusé, il est renvoyé vers ${c.vers} EN LE DISANT, et l'avis le réserve à d'autres rôles que le sien (« ${c.avis.slice(0, 140)}${c.avis.length > 140 ? "…" : ""} »)`);
        }
        if (c.genre === "muet") verifie(false, `${r.role} · ${nom} : renvoyé sans un mot vers ${c.vers} (ni ?reserve ni avis)`);
        // Ce que l'écran ouvert lit, la base doit le lui permettre ; et c'est le même écran que celui du propriétaire.
        if (c.genre === "ouvert" && base) verifie(base.roles.includes(r.role), `${r.role} · ${nom} : ouvert, et la base l'admet (${dit(base)})`);
        if (c.genre === "ouvert" && r.role !== "proprietaire" && p?.genre === "ouvert") {
          verifie(c.titre === p.titre, `${r.role} · ${nom} : ouvert, le même écran que le propriétaire (« ${c.titre} »${c.titre === p.titre ? "" : `, le propriétaire voit « ${p.titre} »`})`);
        }
      }
      const toutes = ROLES.map((r) => texte(ligne[r.role])).join(" · ");
      if (p?.genre === "ouvert") verifie(Boolean(p.titre), `propriétaire · ${nom} : ouvert (« ${p.titre} »)`);
      else if (p?.genre === "introuvable") {
        // Introuvable pour le propriétaire : une adresse inconnue, ou l'écran d'une fonction coupée, d'un module fermé, qui le dit.
        const attendu = m === INCONNU ? p.titre === TITRE_INCONNU : FONCTION_ABSENTE.test(p.titre);
        verifie(attendu, `propriétaire · ${nom} : introuvable, ${m === INCONNU ? "une adresse inconnue" : "une fonction coupée ou un module fermé"} (« ${p.titre} »)`);
        // Alors : 404 pour tous les rôles, le même écran, sans exception.
        // (sauf un rôle à qui cet écran est fermé, module ou pas : il est renvoyé avec l'avis, vérifié plus haut)
        verifie(ROLES.every((r) => (ligne[r.role]?.genre === "introuvable" && ligne[r.role].titre === p.titre) || (m !== INCONNU && ligne[r.role]?.genre === "reserve")),
          `${nom} : introuvable pour tous, le même écran « ${p.titre} » (${toutes})`);
      } else if (p) verifie(false, `propriétaire · ${nom} : ouvert (${texte(p)})`);
      // Un écran que le propriétaire ouvre, refusé à un autre rôle par un « introuvable » : un refus qui ne se dit pas.
      if (p?.genre === "ouvert" && !ALIAS.has(m)) {
        for (const r of ROLES.filter((x) => ligne[x.role]?.genre === "introuvable")) {
          verifie(false, `${r.role} · ${nom} : refusé par une page « introuvable » (404), alors que l'écran existe : ni renvoi ni avis « réservé »${base ? ` (la base : ${dit(base)})` : ""}`);
        }
      }
    });
  }
}

/* ---------------------------------------------------------------------------
   5. Les renvois, les menus, les liens ; « Se déconnecter ».
   --------------------------------------------------------------------------- */
async function renvoisMenusLiens() {
  await etape("les simples renvois : chaque rôle arrive comme s'il ouvrait l'écran visé", async () => {
    for (const [m, vers] of ALIAS) {
      const a = matrice.get(m);
      const b = matrice.get(vers);
      verifie(Boolean(a && b), `${m} → ${vers} : les deux rangées sont jouées`);
      if (!a || !b) continue;
      verifie(ROLES.every((r) => texte(a[r.role]) === texte(b[r.role])), `${m} → ${vers} : ${ROLES.map((r) => texte(a[r.role])).join(" · ")}, comme ${vers}`);
    }
  });

  await etape("les menus et les liens ne promettent que des écrans qui s'ouvrent", async () => {
    const menuProprio = menus.get("proprietaire") ?? [];
    for (const r of ROLES) {
      const caseDe = (h) => { const m = modeleDe(h); return m === null ? null : matrice.get(m)?.[r.role]; };
      const menu = menus.get(r.role);
      verifie(Boolean(menu), `${r.role} : son menu a été lu`);
      for (const h of menu ?? []) {
        const c = caseDe(h);
        verifie(c?.genre === "ouvert", `${r.role} · son menu propose « ${court(h)} » : il s'ouvre pour lui (${c ? texte(c) : "écran absent de la matrice"})`);
      }
      // Et l'inverse : un écran du menu du propriétaire qui s'ouvre pour ce rôle est aussi dans son menu.
      if (menu && r.role !== "proprietaire") {
        const caches = menuProprio.filter((h) => caseDe(h)?.genre === "ouvert" && !menu.includes(h));
        verifie(caches.length === 0, `${r.role} : son menu ne lui cache aucun écran qui s'ouvre pour lui${caches.length ? ` — absents : ${caches.map(court).join(" ")}` : ""}`);
      }
      // Les liens tendus par ses écrans ouverts : un par écran cible, le premier écran qui le montre.
      const deja = new Set();
      for (const [depuis, h] of tendus.get(r.role)) {
        const m = modeleDe(h);
        if (m === null || deja.has(m)) continue;
        deja.add(m);
        const c = matrice.get(m)?.[r.role];
        const p = matrice.get(m)?.proprietaire;
        if (!c) { verifie(false, `${r.role} · l'écran « ${nomDe(depuis)} » lui tend un lien vers « ${m} », écran absent de la matrice`); continue; }
        // Un module absent (404 pour tous) n'est pas une promesse faite à ce rôle en particulier.
        if (c.genre === "introuvable" && p?.genre === "introuvable") continue;
        if (c.genre !== "ouvert") verifie(false, `${r.role} · l'écran « ${nomDe(depuis)} » lui tend un lien vers « ${m} », qui lui est refusé (${texte(c)})`);
      }
      note("OK    ", `${r.role} : ${deja.size} écrans différents atteints par les liens de ses écrans ouverts, chacun vérifié`);
      const s = sessions.get(r.role);
      if (s) verifie(s.erreursJs.length === 0, `${r.role} : aucune erreur JavaScript sur ses écrans${s.erreursJs.length ? ` — ${s.erreursJs.slice(0, 3).join(" | ")}` : ""}`);
    }
  });

  // Le même compte sur deux ordinateurs (le PC du magasin, celui de la maison) : « Se déconnecter » sur l'un ne ferme pas l'autre.
  await etape("lecture : « Se déconnecter » sur un second appareil ne ferme que celui-là", async () => {
    const s = sessions.get("lecture");
    verifie(Boolean(s), "lecture : connecté sur son premier appareil");
    if (!s) return;
    const second = await navigateur.newContext(BUREAU);
    try {
      const page = await connexion(second, s.r);
      await page.goto(`${C}${BASE}/stock`, { waitUntil: "networkidle" });
      await clic(page, page.locator(".app-cote button[aria-label='Se déconnecter']"));
      await page.waitForURL((u) => u.pathname === "/connexion", { timeout: 15000 });
      await page.goto(`${C}${BASE}/stock`, { waitUntil: "networkidle" });
      const la = new URL(page.url());
      verifie(la.pathname === "/connexion", `second appareil : « Se déconnecter » le ferme, /stock y renvoie à la connexion (${la.pathname}${la.search})`);
      await photo(page, "lecture-second-appareil-deconnecte");
      const o = await ouvre(s.page, `${BASE}/stock`);
      verifie(!o.panne && o.statut === 200 && o.coquille && o.arrivee.pathname === `${BASE}/stock`,
        `premier appareil : toujours connecté, il rouvre /stock (HTTP ${o.statut}, arrivé sur ${o.arrivee.pathname}${o.arrivee.search})`);
    } finally {
      await second.close().catch(() => {});
    }
  });
}

/* ---------------------------------------------------------------------------
   6. Le propriétaire range ce qu'il a créé (et ce qu'un passage interrompu
   aurait laissé : mêmes noms, autre horodatage).
   --------------------------------------------------------------------------- */
const ESSAI = /^Essai des rôles \d{10}/;
async function rangement(proprio) {
  await etape("propriétaire : les tickets d'essai sont réglés", async () => {
    let regles = 0;
    let vide = false;
    for (let i = 0; i < 10 && !vide; i++) {
      const o = await visite(proprio, `${BASE}/assistance`);
      if (!affichee(o, `${BASE}/assistance`)) { verifie(false, `la liste des tickets en cours ne s'affiche pas (HTTP ${o.statut}${o.panne ? `, ${o.panne}` : ""}) : rien n'est conclu`); return; }
      const lien = proprio.page.locator("a.tk-carte", { has: proprio.page.locator(".tk-sujet", { hasText: ESSAI }) }).first();
      if (!(await lien.count())) { vide = true; break; }
      const n = /\/assistance\/(\d+)/.exec((await lien.getAttribute("href")) ?? "")?.[1];
      await clic(proprio.page, lien);
      await proprio.page.waitForURL(/\/assistance\/\d+/);
      await t.envoie(proprio.page, proprio.page.getByRole("button", { name: "C'est réglé" }));
      const annonce = await message(proprio.page);
      verifie(/Ticket résolu/.test(annonce), `le ticket d'essai n° ${n} est réglé (« ${annonce.slice(0, 50)} »)${n === essai.ticket ? "" : " — laissé par un passage interrompu"}`);
      regles++;
    }
    verifie(vide && (!essai.ticket || regles > 0), `la liste affichée, plus aucun ticket d'essai en cours (${regles} réglé${regles > 1 ? "s" : ""})`);
    if (essai.ticket) {
      const o = await visite(proprio, `${BASE}/assistance?vue=resolus`);
      const etat = await proprio.page.locator(`a.tk-carte[href$='/assistance/${essai.ticket}']`).first().getAttribute("data-etat", { timeout: 3000 }).catch(() => null);
      verifie(affichee(o, `${BASE}/assistance`) && etat === "resolu", `le ticket n° ${essai.ticket} est rangé dans « Résolus » (${etat ?? "absent"})`);
    }
  });

  await etape("propriétaire : les arrivages d'essai sont annulés", async () => {
    let annules = 0;
    let vide = false;
    for (let i = 0; i < 10 && !vide; i++) {
      const o = await visite(proprio, `${BASE}/produits/arrivages`);
      if (!affichee(o, `${BASE}/produits/arrivages`)) { verifie(false, `la liste des arrivages ne s'affiche pas (HTTP ${o.statut}${o.panne ? `, ${o.panne}` : ""}) : rien n'est conclu`); return; }
      const page = proprio.page;
      const carte = page.locator("li.ar-carte:is([data-etat='attendu'], [data-etat='retard'])", { hasText: ESSAI }).first();
      if (!(await carte.count())) { vide = true; break; }
      const id = (await carte.getAttribute("id")) ?? "";
      const nom = await texteDe(carte.locator(".ar-nom"));
      await clic(page, carte.locator("summary", { hasText: "Annuler l'arrivage" }));
      await t.envoie(page, carte.getByRole("button", { name: "Oui, il ne viendra pas" }));
      // La liste revient : l'annonce le dit, la carte passe aux « Reçus et annulés ».
      const annonce = await message(page);
      const etat = await page.locator(`#${id}`).getAttribute("data-etat", { timeout: 3000 }).catch(() => null);
      verifie(annonce.includes(`« ${nom} » annulé`) && etat === "annule",
        `l'arrivage d'essai « ${nom} » est annulé (« ${annonce.slice(0, 70)} », ${etat ?? "carte absente"})${id === `arrivage-${essai.arrivage}` ? "" : " — laissé par un passage interrompu"}`);
      annules++;
    }
    verifie(vide && (!essai.arrivage || annules > 0), `la liste affichée, plus aucun arrivage d'essai attendu (${annules} annulé${annules > 1 ? "s" : ""})`);
  });

  await etape("propriétaire : les caractéristiques d'essai sont retirées", async () => {
    let retirees = 0;
    let vide = false;
    for (let i = 0; i < 10 && !vide; i++) {
      const o = await visite(proprio, `${BASE}/produits/caracteristiques`);
      if (!affichee(o, `${BASE}/produits/caracteristiques`)) { verifie(false, `la liste des caractéristiques ne s'affiche pas (HTTP ${o.statut}${o.panne ? `, ${o.panne}` : ""}) : rien n'est conclu`); return; }
      const page = proprio.page;
      const ligne = page.locator("li.ft-attribut", { hasText: /Essai rôles \d{10}/ }).first();
      if (!(await ligne.count())) { vide = true; break; }
      const nom = /Essai rôles \d{10}/.exec(await ligne.innerText())[0];
      await clic(page, ligne.locator("summary", { hasText: "Retirer" }));
      await t.envoie(page, ligne.getByRole("button", { name: `Oui, retirer « ${nom} »` }));
      const annonce = await message(page);
      verifie(/^Caractéristique retirée/.test(annonce) && (await page.locator("li.ft-attribut", { hasText: nom }).count()) === 0,
        `« ${nom} » n'est plus dans les caractéristiques (« ${annonce.slice(0, 70)} »)${nom === nomAttribut ? "" : " — laissée par un passage interrompu"}`);
      retirees++;
    }
    verifie(vide && (!essai.attribut || retirees > 0), `la liste affichée, plus aucune caractéristique d'essai (${retirees} retirée${retirees > 1 ? "s" : ""})`);
  });
}

/* ---------------------------------------------------------------------------
   Le parcours ; quoi qu'il arrive, le rangement et le départ de l'équipe.
   --------------------------------------------------------------------------- */
try {
  navigateur = await t.navigateur();
  await entrees();
  const proprio = sessions.get("proprietaire");
  verifie(Boolean(proprio), "le propriétaire entre : la matrice peut se faire");
  if (proprio) {
    await creations(proprio);
    await adressesExemple(proprio);
    await matriceDesEcrans();
    await renvoisMenusLiens();
  }
} catch (e) {
  verifie(false, `le parcours s'arrête en route : ${premiereLigne(e)}`);
} finally {
  const proprio = sessions.get("proprietaire");
  if (proprio && navigateur) await rangement(proprio);
  else note("NOTE  ", "rangement à l'écran impossible (pas de propriétaire connecté) : le prochain passage rangera ce qui reste");
  for (const s of sessions.values()) await s.contexte?.close().catch(() => {});
  await navigateur?.close().catch(() => {});
  await etape("l'équipe d'essai quitte Maymar, sans rien laisser", async () => {
    effaceTraces();
    const ids = comptesEssai();
    const reste = sql(`select (select count(*) from plateforme.membres where boutique_id = '${boutiqueId}' and user_id in (${ids}))
      || ' ' || (select count(*) from auth.mfa_factors where user_id in (${ids}))
      || ' ' || (select count(*) from plateforme.codes_secours where user_id in (${ids}))
      || ' ' || (select count(*) from auth.sessions where user_id in (${ids}))`);
    verifie(reste === "0 0 0 0", `plus aucun membre d'essai dans ${SLUG}, ni double authentification, ni code de secours, ni session (${reste})`);
  });
}

/* ---------------------------------------------------------------------------
   7. La matrice, lisible.
   --------------------------------------------------------------------------- */
const entete = `| Écran | ${ROLES.map((r) => `${r.role}${r.mobile ? " 📱" : ""}`).join(" | ")} | la base admet |\n|---|${ROLES.map(() => "---").join("|")}|---|\n`;
const lignes = MODELES.map((m) => {
  const nom = ALIAS.has(m) ? `${m || "(accueil)"} ⇢ ${ALIAS.get(m)}` : nomDe(m);
  const base = admisParLaBase(m);
  return `| ${nom} | ${ROLES.map((r) => texte(matrice.get(m)?.[r.role])).join(" | ")} | ${colonneBase(base)} |`;
}).join("\n");
const exemplesTexte = MODELES.filter((m) => variable(m) || (exemples.get(m) ?? "").includes("?"))
  .map((m) => `- ${m} : ${exemples.get(m) ?? `— (${sansExemple.get(m) ?? "pas cherché"})`}`).join("\n");
const sortie = `# Backoffice de ${SLUG} : qui ouvre quoi

✓ ouvert · ↪ réservé à d'autres rôles, renvoyé vers … avec l'avis · ↷ renvoyé sans un mot · 404 introuvable · ✗ écran d'erreur · ⚠ panne du navigateur · ⇢ simple renvoi vers un autre écran · 📱 joué au téléphone
« la base admet » : les rôles qu'au moins une des fonctions SQL lues par l'écran laisse passer, et la plus stricte d'entre elles si elle en laisse moins (P propriétaire, A administrateur, C confirmateur, Pr préparateur, L lecture ; — aucune garde lue).

${entete}${lignes}

## Adresses d'exemple (écrans à partie variable ou à paramètre)

${exemplesTexte}

## Écarts (${ecarts.length})

${ecarts.length ? ecarts.map((e) => `- ${e}`).join("\n") : "Aucun."}
`;
writeFileSync(`${t.dossier}/matrice-roles.md`, sortie);
console.log(`\n${sortie}`);

process.exit(t.bilan());
