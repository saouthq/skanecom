// Relais de développement : expose PostgREST sous /rest/v1 et GoTrue sous
// /auth/v1, comme l'API de Supabase, pour que le client @supabase/supabase-js
// de l'application parle à la base locale sans aucune différence de
// configuration.
//   http://127.0.0.1:54321/rest/v1/produits  →  http://127.0.0.1:54330/produits
//   http://127.0.0.1:54321/auth/v1/token     →  http://127.0.0.1:54340/token
// Il sert aussi les fichiers de démonstration (supabase/fichiers-demo), rangés
// comme sur R2 :
//   http://127.0.0.1:54321/fichiers/maymar/marque/logo.svg
// et tient lieu de R2 pour les fichiers que déposent le backoffice et la
// console (photos des produits) : PUT et DELETE sous /fichiers/, avec la clé
// de dépôt (FICHIERS_DEPOT_CLE, donnée par outils/api-locale.sh), rangés dans
// .outils/fichiers/ (hors dépôt), servis avant les fichiers de démonstration.
// Et il tient lieu de fournisseur de SMS : GoTrue lui confie les codes de
// connexion (crochet « Send SMS »), il les note dans .outils/sms.log au lieu
// de les envoyer. Les essais relisent le dernier code d'un numéro :
//   http://127.0.0.1:54321/sms-dev/dernier?telephone=21620123456
// De même pour les e-mails (crochet « Send Email ») : les codes de connexion
// des acheteurs, notés dans .outils/emails.log, relus par adresse :
//   http://127.0.0.1:54321/email-dev/dernier?email=leila@exemple.tn
// Et les e-mails que l'application a rédigés (COURRIELS_ENVOI=relais,
// src/lib/courriels/envoi.ts), gardés entiers, relus par adresse :
//   http://127.0.0.1:54321/email-dev/rendu/dernier?email=leila@exemple.tn
// Et il tient lieu de SkanFact (la facturation des clients, cadrage 06) :
// l'API que la console lit et les avis qu'elle reçoit (outils/skanfact-dev.mjs) :
//   http://127.0.0.1:54321/skanfact-dev/v1/entreprises/<e>/clients?identifiant=…
// Et il tient lieu de l'API des domaines de Resend (le domaine d'envoi d'une
// boutique, outils/resend-dev.mjs) :
//   http://127.0.0.1:54321/email-dev/resend/domains
// Et il tient lieu de Konnect, le paiement en ligne des boutiques (sa page
// de paiement, carte ou e-Dinar, outils/konnect-dev.mjs) :
//   http://127.0.0.1:54321/konnect-dev/api/v2/payments/init-payment
// Et il tient lieu de l'API de Cloudflare pour les domaines des boutiques
// (brancher un domaine, en acheter un : outils/cloudflare-dev.mjs) :
//   http://127.0.0.1:54321/cloudflare-dev/client/v4/zones/<zone>/custom_hostnames
// Et il tient lieu des API de Google pour Search Console (le jeton du compte
// de service, les propriétés, les chiffres, les plans du site, l'indexation :
// outils/google-dev.mjs) :
//   http://127.0.0.1:54321/google-dev/webmasters/v3/sites
// Et il tient lieu de l'API Claude d'Anthropic, la rédaction des fiches par
// l'IA (outils/claude-dev.mjs ; ANTHROPIC_ADRESSE le désigne) :
//   http://127.0.0.1:54321/claude-dev/v1/messages
// Et il ouvre une vitrine locale pour la surveillance (src/lib/console/
// surveillance.ts) : depuis le Worker local, « mode.localhost » ne se résout
// pas et l'en-tête Host ne se force pas ; ici, si (GET seul, « .localhost » seul) :
//   http://127.0.0.1:54321/vitrine-locale/mode.localhost/
// Lancé par outils/api-locale.sh. Jamais en production.
import http from "node:http";
import { appendFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PREFIXE as SKANFACT, skanfactDev } from "./skanfact-dev.mjs";
import { PREFIXE as RESEND, resendDev } from "./resend-dev.mjs";
import { PREFIXE as KONNECT, konnectDev } from "./konnect-dev.mjs";
import { PREFIXE as CLOUDFLARE, cloudflareDev } from "./cloudflare-dev.mjs";
import { PREFIXE as GOOGLE, googleDev } from "./google-dev.mjs";
import { PREFIXE as CLAUDE, claudeDev } from "./claude-dev.mjs";

const JOURNAL = process.env.RELAIS_JOURNAL || null;
const PORT = Number(process.env.RELAIS_PORT ?? 54321);
const AMONTS = [
  { prefixe: "/rest/v1", port: Number(process.env.POSTGREST_PORT ?? 54330), nom: "PostgREST" },
  { prefixe: "/auth/v1", port: Number(process.env.GOTRUE_PORT ?? 54340), nom: "GoTrue" },
];
const FICHIERS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../supabase/fichiers-demo");
const DEPOSES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.outils/fichiers");
const CLE_DEPOT = process.env.FICHIERS_DEPOT_CLE ?? "";
const TAILLE_MAX = 12 * 1024 * 1024;
const TYPES = { ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };

const JOURNAL_SMS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.outils/sms.log");
const SMS = new Map(); // numéro (chiffres seuls) → { code, texte } du dernier
const MESSAGES_SMS = new Map();
const JOURNAL_EMAILS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.outils/emails.log");
const EMAILS = new Map(); // adresse (minuscules) → { code, type }
const RENDUS = new Map(); // adresse (minuscules) → { nom, sujet, html, texte, code }

const VITRINE_LOCALE = new URL(process.env.VITRINE_LOCALE ?? "http://127.0.0.1:4200");

/* GET /vitrine-locale/<hôte>/<chemin> → la vitrine du poste, sous cet hôte
   (« .localhost », ou un vrai domaine noté en base : acheté ou branché par
   les simulateurs, il ne mène pas au poste). */
function vitrineLocale(req, res) {
  const [, , hote, ...reste] = req.url.split("/");
  if (req.method !== "GET" || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(hote ?? "")) return res.writeHead(404).end();
  const amont = http.request(
    { host: VITRINE_LOCALE.hostname, port: VITRINE_LOCALE.port, method: "GET", path: "/" + reste.join("/"),
      headers: { host: `${hote}:${VITRINE_LOCALE.port}`, "user-agent": req.headers["user-agent"] ?? "" } },
    (reponse) => {
      res.writeHead(reponse.statusCode ?? 502, {
        "content-type": reponse.headers["content-type"] ?? "text/plain",
        ...(reponse.headers.location ? { location: reponse.headers.location } : {}),
        // (la page d'attente d'une vitrine en maintenance : la surveillance la reconnaît)
        ...(reponse.headers["x-skanecom-maintenance"] ? { "x-skanecom-maintenance": reponse.headers["x-skanecom-maintenance"] } : {}),
      });
      reponse.pipe(res);
    },
  );
  amont.on("error", (e) => res.writeHead(502, { "content-type": "text/plain" }).end(`vitrine locale injoignable : ${e.message}\n`));
  amont.end();
}

const chiffres = (texte) => String(texte ?? "").replace(/\D/g, "");

/* Le texte que le client recevra (application/src/lib/sms/texte.ts, le même qu'en ligne) : en local GoTrue parle au
   relais sans passer par l'application, et un essai lisait « Votre code : 635700 », sans boutique. La boutique est
   celle qui a annoncé le numéro (public.console_boutique_du_sms), comme le crochet la trouve. */
async function texteDuCode(numero, otp) {
  try {
    const { texteSms } = await import("../application/src/lib/sms/texte.ts");
    const r = await fetch(`http://127.0.0.1:${AMONTS[0].port}/rpc/console_boutique_du_sms`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${CLE_DEPOT}` },
      body: JSON.stringify({ p_telephone: numero }), signal: AbortSignal.timeout(2000),
    });
    const boutique = r.ok ? await r.json() : null;
    return texteSms(boutique?.nom ?? "SkanEcom", String(otp));
  } catch {
    return null; // un Node qui ne lit pas le TypeScript, une base arrêtée : le code seul
  }
}

/* Le même chemin qu'en production : GoTrue → le crochet de l'application (/crochets/sms), qui retrouve la boutique,
   compte le SMS à son mois, puis l'envoie… ici. Sans ce détour, l'essai local ne comptait rien : « SMS : 0 sur 100 »
   alors que des codes partaient (alpha, nadia N059). Application éteinte, ou numéro qu'aucune vitrine n'a annoncé :
   faux, et le code se note comme avant. */
function parLApplication(corps, entetes) {
  return new Promise((ok) => {
    const demande = http.request({
      host: VITRINE_LOCALE.hostname, port: VITRINE_LOCALE.port, path: "/crochets/sms", method: "POST", timeout: 4000,
      headers: {
        host: `console.localhost:${VITRINE_LOCALE.port}`, "content-type": "application/json", "content-length": Buffer.byteLength(corps),
        ...Object.fromEntries(["webhook-id", "webhook-timestamp", "webhook-signature"].map((n) => [n, String(entetes[n] ?? "")])),
      },
    }, (r) => { r.resume(); r.on("end", () => ok(r.statusCode === 200)); });
    demande.on("timeout", () => demande.destroy(new Error("trop long")));
    demande.on("error", () => ok(false));
    demande.end(corps);
  });
}

/* Le crochet « Send SMS » de GoTrue : { user: { phone }, sms: { otp } }. */
function recoitSms(req, res) {
  let corps = "";
  req.on("data", (morceau) => (corps += morceau));
  req.on("end", async () => {
    try {
      const { user, sms, texte } = JSON.parse(corps);
      const numero = chiffres(user?.phone);
      if (sms?.otp && texte === undefined && req.headers["webhook-signature"] && await parLApplication(corps, req.headers)) {
        return res.writeHead(200, { "content-type": "application/json" }).end("{}");
      }
      if (sms?.otp) {
        const recu = texte ?? (await texteDuCode(numero, sms.otp));
        SMS.set(numero, { code: String(sms.otp), ...(recu ? { texte: recu } : {}) });
        await appendFile(JOURNAL_SMS, `${new Date().toISOString()}  +${numero}  code ${sms.otp}${recu ? `  ${recu}` : ""}\n`);
      } else {
        // Un SMS libre (les messages de commande) : gardé dans l'ordre, lisible par /sms-dev/messages.
        MESSAGES_SMS.set(numero, [...(MESSAGES_SMS.get(numero) ?? []), String(texte ?? "")].slice(-20));
        await appendFile(JOURNAL_SMS, `${new Date().toISOString()}  +${numero}  ${String(texte ?? "").replace(/\s+/g, " ")}\n`);
      }
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
    } catch {
      res.writeHead(400, { "content-type": "application/json" }).end('{"error":{"http_code":400,"message":"SMS illisible"}}');
    }
  });
}

function messagesSms(url, res) {
  const liste = MESSAGES_SMS.get(chiffres(new URL(url, "http://relais").searchParams.get("telephone"))) ?? [];
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ messages: liste }));
}

function dernierSms(url, res) {
  const dernier = SMS.get(chiffres(new URL(url, "http://relais").searchParams.get("telephone")));
  if (!dernier) return res.writeHead(404, { "content-type": "application/json" }).end("{}");
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(dernier));
}

/* Les notifications (application/src/lib/push.ts) : le relais les garde à la place de Google ou d'Apple, chiffrées
   comme elles arriveraient. « …/disparu » : l'appareil n'existe plus (410), pour l'essayer. */
const PUSH = [];
function recoitPush(req, res) {
  const morceaux = [];
  req.on("data", (m) => morceaux.push(m));
  req.on("end", () => {
    const vers = new URL(req.url, "http://relais").searchParams.get("vers") ?? "";
    PUSH.push({ le: new Date().toISOString(), vers, corps: Buffer.concat(morceaux).toString("base64url"), autorisation: req.headers.authorization ?? "", encodage: req.headers["content-encoding"] ?? "", ttl: req.headers.ttl ?? "" });
    PUSH.splice(0, Math.max(0, PUSH.length - 50));
    res.writeHead(vers.endsWith("/disparu") ? 410 : 201).end();
  });
}
function derniersPush(url, res) {
  const vers = new URL(url, "http://relais").searchParams.get("vers");
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(PUSH.filter((p) => !vers || p.vers === vers)));
}

/* Le crochet « Send Email » de GoTrue :
   { user: { email }, email_data: { token, email_action_type, … } }. */
function recoitEmail(req, res) {
  let corps = "";
  req.on("data", (morceau) => (corps += morceau));
  req.on("end", async () => {
    try {
      const { user, email_data: donnees } = JSON.parse(corps);
      const adresse = String(user?.email ?? "").toLowerCase();
      if (!adresse) throw new Error("adresse absente");
      EMAILS.set(adresse, { code: String(donnees?.token ?? ""), type: String(donnees?.email_action_type ?? "") });
      await appendFile(JOURNAL_EMAILS, `${new Date().toISOString()}  ${adresse}  ${donnees?.email_action_type}  code ${donnees?.token}\n`);
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
    } catch {
      res.writeHead(400, { "content-type": "application/json" }).end('{"error":{"http_code":400,"message":"E-mail illisible"}}');
    }
  });
}

/* Un e-mail rédigé par l'application : { a, nom, sujet, html, texte, code }. */
function recoitRendu(req, res) {
  let corps = "";
  req.on("data", (morceau) => (corps += morceau));
  req.on("end", async () => {
    try {
      const e = JSON.parse(corps);
      const adresse = String(e.a ?? "").toLowerCase();
      if (!adresse) throw new Error("adresse absente");
      // Un domaine d'envoi dont le nom contient « refus » est refusé, comme un
      // fournisseur le ferait d'un domaine qui n'est plus vérifié : l'essai de
      // la reprise par l'adresse de la plateforme (src/lib/courriels/envoi.ts).
      if (e.de && /refus/.test(String(e.de))) {
        return res.writeHead(403, { "content-type": "application/json" }).end('{"erreur":"domaine non vérifié"}');
      }
      // De qui (l'adresse d'expédition) et où vont les réponses : ce que la console règle.
      RENDUS.set(adresse, { nom: e.nom, sujet: e.sujet, html: e.html, texte: e.texte, code: e.code ?? null, de: e.de ?? null, reponse_a: e.reponse_a ?? null });
      await appendFile(JOURNAL_EMAILS, `${new Date().toISOString()}  ${adresse}  rendu  « ${e.sujet} » de ${e.nom}\n`);
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
    } catch {
      res.writeHead(400, { "content-type": "application/json" }).end('{"erreur":"e-mail illisible"}');
    }
  });
}

function dernierRendu(url, res) {
  const rendu = RENDUS.get(String(new URL(url, "http://relais").searchParams.get("email") ?? "").toLowerCase());
  if (!rendu) return res.writeHead(404, { "content-type": "application/json" }).end("{}");
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(rendu));
}

function dernierEmail(url, res) {
  const recu = EMAILS.get(String(new URL(url, "http://relais").searchParams.get("email") ?? "").toLowerCase());
  if (!recu) return res.writeHead(404, { "content-type": "application/json" }).end("{}");
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(recu));
}

/** Le chemin d'un fichier sous un dossier racine, ou null s'il en sort. */
function sous(racine, url) {
  const chemin = path.resolve(racine, decodeURIComponent(url.slice("/fichiers/".length).split("?")[0]));
  return chemin.startsWith(racine + path.sep) ? chemin : null;
}

async function sertFichier(url, res) {
  for (const racine of [DEPOSES, FICHIERS]) {
    const chemin = sous(racine, url);
    if (!chemin) return res.writeHead(403).end();
    try {
      const contenu = await readFile(chemin);
      res.writeHead(200, {
        "content-type": TYPES[path.extname(chemin)] ?? "application/octet-stream",
        "cache-control": "public, max-age=300",
      });
      return res.end(contenu);
    } catch {
      // pas dans ce dossier : le suivant
    }
  }
  res.writeHead(404).end();
}

/* La liste d'un dossier, comme R2.list : les fichiers déposés seulement, mille à la fois,
   dans l'ordre ; `suite` est le dernier chemin de la page d'avant. */
async function listeFichiers(req, res) {
  if (!CLE_DEPOT || req.headers["x-depot-cle"] !== CLE_DEPOT) return res.writeHead(401).end();
  const u = new URL(req.url, "http://relais");
  const prefixe = u.searchParams.get("prefixe") ?? "", suite = u.searchParams.get("suite") ?? "";
  const tous = (await readdir(DEPOSES, { recursive: true, withFileTypes: true }).catch(() => []))
    .filter((f) => f.isFile()).map((f) => path.relative(DEPOSES, path.join(f.parentPath, f.name)).split(path.sep).join("/"))
    .filter((c) => c.startsWith(prefixe) && c > suite).sort();
  const page = tous.slice(0, 1000);
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
    .end(JSON.stringify({ chemins: page, suite: tous.length > page.length ? page.at(-1) : null }));
}

/* Le dépôt, comme un PUT ou un DELETE sur R2. Seuls les fichiers déposés
   s'effacent : ceux de démonstration restent. */
function deposeFichier(req, res) {
  if (!CLE_DEPOT || req.headers["x-depot-cle"] !== CLE_DEPOT) return res.writeHead(401).end();
  const chemin = sous(DEPOSES, req.url);
  if (!chemin) return res.writeHead(403).end();
  if (req.method === "DELETE") {
    rm(chemin, { force: true }).then(() => res.writeHead(204).end(), () => res.writeHead(500).end());
    return;
  }
  const morceaux = [];
  let taille = 0;
  req.on("data", (m) => {
    taille += m.length;
    if (taille > TAILLE_MAX) req.destroy();
    else morceaux.push(m);
  });
  req.on("end", async () => {
    try {
      await mkdir(path.dirname(chemin), { recursive: true });
      await writeFile(chemin, Buffer.concat(morceaux));
      res.writeHead(201).end();
    } catch {
      res.writeHead(500).end();
    }
  });
}

http
  .createServer((req, res) => {
    // Le journal des requêtes (RELAIS_JOURNAL=<fichier>) : chaque appel du
    // serveur de l'application, pour compter ce qu'une page en fait — un
    // Worker gratuit n'en permet que 50 par requête (« Too many subrequests »).
    if (JOURNAL) appendFileSync(JOURNAL, `${Date.now()} ${req.method} ${req.url.split("?")[0]} ${/Mozilla/.test(req.headers["user-agent"] ?? "") ? "navigateur" : "serveur"}\n`);
    // SkanFact simulé, SANS en-tête CORS, comme le vrai : ses pages se visitent
    // (« Relier SkanEcom à SkanFact »), son API s'appelle depuis le serveur. Un
    // formulaire de la console qui le suivrait par fetch échoue ici aussi.
    if (req.url.startsWith(SKANFACT + "/")) return skanfactDev(req, res);
    if (req.url.startsWith(RESEND + "/")) return resendDev(req, res);
    if (req.url.startsWith(KONNECT + "/")) return konnectDev(req, res, `http://127.0.0.1:${PORT}`);
    if (req.url.startsWith("/vitrine-locale/")) return vitrineLocale(req, res);
    if (req.url.startsWith(CLOUDFLARE + "/")) return cloudflareDev(req, res);
    if (req.url.startsWith(GOOGLE + "/")) return googleDev(req, res);
    if (req.url.startsWith(CLAUDE + "/")) return claudeDev(req, res);
    // L'application lit la vitrine côté serveur ; le CORS ouvert ne sert qu'aux
    // essais depuis un navigateur en local.
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    if (req.method === "OPTIONS") return res.writeHead(204).end();
    if (req.url.startsWith("/fichiers-liste")) return listeFichiers(req, res);
    if (req.url.startsWith("/fichiers/") && (req.method === "PUT" || req.method === "DELETE")) return deposeFichier(req, res);
    if (req.url.startsWith("/fichiers/")) return sertFichier(req.url, res);
    if (req.url === "/sms-dev" && req.method === "POST") return recoitSms(req, res);
    if (req.url.startsWith("/sms-dev/dernier") && req.method === "GET") return dernierSms(req.url, res);
    if (req.url.startsWith("/sms-dev/messages") && req.method === "GET") return messagesSms(req.url, res);
    if (req.url.startsWith("/push-dev") && req.method === "POST") return recoitPush(req, res);
    if (req.url.startsWith("/push-dev") && req.method === "GET") return derniersPush(req.url, res);
    if (req.url === "/email-dev" && req.method === "POST") return recoitEmail(req, res);
    if (req.url === "/email-dev/rendu" && req.method === "POST") return recoitRendu(req, res);
    if (req.url.startsWith("/email-dev/rendu/dernier") && req.method === "GET") return dernierRendu(req.url, res);
    if (req.url.startsWith("/email-dev/dernier") && req.method === "GET") return dernierEmail(req.url, res);

    const cible = AMONTS.find((a) => req.url === a.prefixe || req.url.startsWith(a.prefixe + "/") || req.url.startsWith(a.prefixe + "?"));
    if (!cible) {
      return res.writeHead(404, { "content-type": "text/plain" }).end("Seuls /rest/v1 et /auth/v1 sont relayés.\n");
    }

    const amont = http.request(
      {
        host: "127.0.0.1",
        port: cible.port,
        method: req.method,
        path: req.url.slice(cible.prefixe.length) || "/",
        headers: { ...req.headers, host: `127.0.0.1:${cible.port}` },
      },
      (reponse) => {
        res.writeHead(reponse.statusCode ?? 502, reponse.headers);
        reponse.pipe(res);
      },
    );
    amont.on("error", (e) => {
      res.writeHead(502, { "content-type": "text/plain" }).end(`${cible.nom} injoignable : ${e.message}\n`);
    });
    req.pipe(amont);
  })
  .listen(PORT, "127.0.0.1", () => console.log(`relais /rest/v1 et /auth/v1 sur http://127.0.0.1:${PORT}`));
