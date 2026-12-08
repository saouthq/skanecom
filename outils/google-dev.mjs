// Tient lieu, en local, des API de Google que la plateforme lit pour Search
// Console (src/lib/search-console.ts : GOOGLE_API_LOCALE, ou la base locale,
// y mènent ; les chemins sont ceux de Google) :
//   POST /google-dev/token                                              le jeton (assertion JWT RS256 du compte de service)
//   GET  /google-dev/webmasters/v3/sites                                les propriétés que le compte voit
//   POST /google-dev/webmasters/v3/sites/<propriété>/searchAnalytics/query
//   GET  /google-dev/webmasters/v3/sites/<propriété>/sitemaps
//   POST /google-dev/v1/urlInspection/index:inspect
// Et, pour les essais et les parcours (jamais chez Google) :
//   GET    /google-dev/essai/proprietes                                 la liste
//   POST   /google-dev/essai/proprietes  { siteUrl, permissionLevel }   en ajoute une
//   DELETE /google-dev/essai/proprietes?siteUrl=…                       la retire
//   GET    /google-dev/essai/chiffres?siteUrl=…&du=…&au=…               ce que le simulateur compte sur ces jours
// Le compte de service de DÉVELOPPEMENT est tiré par outils/api-locale.sh
// (.outils/google-dev-compte.json, hors dépôt ; GOOGLE_DEV_COMPTE pour un
// autre fichier) : la signature de chaque assertion est vérifiée avec sa clé,
// comme chez Google. Les chiffres sont
// déterministes (la propriété, le jour, la recherche) : un essai les recalcule.
// Les deux derniers jours sont « incomplets » (dataState « all »), comme chez
// Google qui compte avec retard. Au départ, le compte voit les propriétés de
// GOOGLE_DEV_PROPRIETES (séparées par des virgules), sinon celle de Maymar
// (sc-domain:maymar.localhost). Une propriété qui contient « refus » répond 403 ;
// « panne », 503 ; un compte dont l'adresse contient « refus » n'a pas de jeton.
// Gardé en mémoire : jamais en production.
import { createPublicKey, createVerify, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PREFIXE = "/google-dev";
const COMPTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.outils/google-dev-compte.json");
const PROPRIETES = new Map((process.env.GOOGLE_DEV_PROPRIETES ?? "sc-domain:maymar.localhost").split(",").map((s) => s.trim()).filter(Boolean)
  .map((s) => [s, "siteOwner"]));
const JETONS = new Set();
const INSPECTIONS = new Map(); // propriété|jour → nombre (2 000 par jour, comme chez Google)
const JOUR_MS = 86_400_000;

const json = (res, statut, corps) => res.writeHead(statut, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(corps));
const erreur = (res, statut, message, etat) => json(res, statut, { error: { code: statut, message, status: etat } });
const jourGoogle = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(t));
const decale = (jour, n) => new Date(Date.parse(`${jour}T00:00:00Z`) + n * JOUR_MS).toISOString().slice(0, 10);

/** FNV-1a : le même texte, le même nombre. */
function h(texte) {
  let x = 0x811c9dc5;
  for (const c of texte) x = Math.imul(x ^ c.codePointAt(0), 0x01000193) >>> 0;
  return x;
}

/** « sc-domain:maymar.localhost » → maymar.localhost ; « https://www.maymar.tn/ » → www.maymar.tn. */
const hoteDe = (site) => site.startsWith("sc-domain:") ? site.slice(10) : new URL(site).host;
const origineDe = (site) => site.startsWith("sc-domain:") ? `https://${site.slice(10)}` : site.replace(/\/+$/, "");

/** Les recherches d'une propriété : son nom (le premier mot du domaine), et des recherches de valises. */
function recherches(site) {
  const nom = hoteDe(site).replace(/^www\./, "").split(".")[0].replace(/-/g, " ");
  return [nom, `${nom} tunisie`, `${nom} avis`, "valise cabine", "valise rigide 75 cm", "sac de voyage",
    "valise pas cher tunis", "bagage cabine 55x40x20", "valise enfant", "trolley aluminium"];
}
const PAGES = ["/", "/catalogue", "/categorie/valises", "/produit/valise-cabine-noire", "/produit/valise-rigide-75", "/produit/sac-de-voyage"];

/** Un jour, une recherche : apparitions, clics, position (le nom de la boutique ressort en tête). */
function cellule(site, jour, q, rang) {
  const x = h(`${site}|${jour}|${q}`);
  const marque = rang < 3;
  const apparitions = marque ? 6 + (x % 40) : x % 25;
  const clics = Math.floor((apparitions * (marque ? 20 + (x % 25) : x % 6)) / 100);
  const position = marque ? 1 + ((x >>> 8) % 20) / 10 : 6 + ((x >>> 8) % 300) / 10;
  return { apparitions, clics, position };
}

/** Les lignes d'une requête de Search Analytics, comme Google les rend. */
function analytics(site, corps) {
  const aujourdhui = jourGoogle(Date.now());
  const incomplet = decale(aujourdhui, -2);
  const tout = corps.dataState === "all";
  const fin = [corps.endDate, tout ? decale(aujourdhui, -1) : decale(incomplet, -1)].sort()[0];
  const filtre = corps.dimensionFilterGroups?.[0]?.filters?.[0];
  const qs = recherches(site).map((q, rang) => ({ q, rang })).filter(({ q }) => !filtre || q.includes(String(filtre.expression ?? "").toLowerCase()));
  const dimension = corps.dimensions?.[0] ?? null;
  const groupes = new Map();
  for (let jour = corps.startDate; jour <= fin; jour = decale(jour, 1)) {
    for (const { q, rang } of qs) {
      const c = cellule(site, jour, q, rang);
      if (!c.apparitions) continue;
      const cle = dimension === "date" ? jour : dimension === "query" ? q : dimension === "page" ? `${origineDe(site)}${PAGES[h(q) % PAGES.length]}` : "*";
      const g = groupes.get(cle) ?? { clics: 0, apparitions: 0, poids: 0 };
      g.clics += c.clics;
      g.apparitions += c.apparitions;
      g.poids += c.position * c.apparitions;
      groupes.set(cle, g);
    }
  }
  const rows = [...groupes].map(([cle, g]) => ({
    ...(dimension ? { keys: [cle] } : {}), clicks: g.clics, impressions: g.apparitions,
    ctr: g.apparitions ? g.clics / g.apparitions : 0, position: g.apparitions ? g.poids / g.apparitions : 0,
  }));
  rows.sort((a, b) => (dimension === "date" ? a.keys[0].localeCompare(b.keys[0]) : b.clicks - a.clicks || b.impressions - a.impressions));
  return {
    ...(rows.length ? { rows: rows.slice(0, Math.min(Number(corps.rowLimit) || 1000, 25000)) } : {}),
    responseAggregationType: "byProperty",
    ...(tout ? { metadata: { firstIncompleteDate: incomplet } } : {}),
  };
}

/** La clé publique du compte de développement (pour vérifier les assertions), s'il a été tiré. */
function clePublique() {
  try {
    return createPublicKey(JSON.parse(readFileSync(process.env.GOOGLE_DEV_COMPTE || COMPTE, "utf8")).private_key);
  } catch {
    return null;
  }
}

function jeton(corps, res) {
  const f = new URLSearchParams(corps);
  if (f.get("grant_type") !== "urn:ietf:params:oauth:grant-type:jwt-bearer") return json(res, 400, { error: "unsupported_grant_type", error_description: "Invalid grant_type" });
  const morceaux = String(f.get("assertion") ?? "").split(".");
  let entete, charge;
  try {
    entete = JSON.parse(Buffer.from(morceaux[0], "base64url").toString());
    charge = JSON.parse(Buffer.from(morceaux[1], "base64url").toString());
  } catch {
    return json(res, 400, { error: "invalid_grant", error_description: "Invalid JWT: illegible" });
  }
  const maintenant = Math.floor(Date.now() / 1000);
  if (entete.alg !== "RS256") return json(res, 400, { error: "invalid_grant", error_description: "Invalid JWT: alg must be RS256" });
  if (!String(charge.scope ?? "").split(" ").includes("https://www.googleapis.com/auth/webmasters.readonly")) {
    return json(res, 400, { error: "invalid_scope", error_description: "webmasters.readonly expected" });
  }
  if (!String(charge.aud ?? "").endsWith("/token") || !(charge.exp > maintenant) || charge.exp - charge.iat > 3600) {
    return json(res, 400, { error: "invalid_grant", error_description: "Invalid JWT: Token must be a short-lived token (60 minutes) and in a reasonable timeframe." });
  }
  const cle = clePublique();
  if (cle && !createVerify("RSA-SHA256").update(`${morceaux[0]}.${morceaux[1]}`).verify(cle, Buffer.from(morceaux[2] ?? "", "base64url"))) {
    return json(res, 400, { error: "invalid_grant", error_description: "Invalid JWT Signature." });
  }
  if (String(charge.iss ?? "").includes("refus")) return json(res, 400, { error: "invalid_grant", error_description: "Invalid grant: account not found" });
  const t = `ya29.dev-${randomBytes(12).toString("hex")}`;
  JETONS.add(t);
  return json(res, 200, { access_token: t, expires_in: 3599, token_type: "Bearer" });
}

/** La propriété est-elle lisible par ce compte ? Sinon, le refus de Google (vrai si la réponse est partie). */
function refusee(site, res) {
  if (site.includes("panne")) {
    erreur(res, 503, "The service is currently unavailable.", "UNAVAILABLE");
    return true;
  }
  if (!PROPRIETES.has(site) || PROPRIETES.get(site) === "siteUnverifiedUser" || site.includes("refus")) {
    erreur(res, 403, `User does not have sufficient permission for site '${site}'. See also: https://support.google.com/webmasters/answer/2451999.`, "PERMISSION_DENIED");
    return true;
  }
  return false;
}

function inspecter(corps, res) {
  const site = String(corps.siteUrl ?? "");
  const url = String(corps.inspectionUrl ?? "");
  if (refusee(site, res)) return;
  let hote = "";
  try { hote = new URL(url).host; } catch { /* illisible : refusée ci-dessous */ }
  const dedans = site.startsWith("sc-domain:") ? hote === site.slice(10) || hote.endsWith(`.${site.slice(10)}`) : url.startsWith(site);
  if (!dedans) return erreur(res, 400, `URL '${url}' is not in property '${site}'.`, "INVALID_ARGUMENT");
  const cle = `${site}|${jourGoogle(Date.now())}`;
  INSPECTIONS.set(cle, (INSPECTIONS.get(cle) ?? 0) + 1);
  if (INSPECTIONS.get(cle) > 2000) return erreur(res, 429, "Quota exceeded for quota metric 'Index inspection requests'.", "RESOURCE_EXHAUSTED");
  const x = h(url) % 10;
  const accueil = new URL(url).pathname === "/";
  const [verdict, couverture] = accueil || x < 6 ? ["PASS", "Envoyée et indexée"] : x < 8 ? ["NEUTRAL", "Explorée, actuellement non indexée"]
    : x < 9 ? ["NEUTRAL", "Détectée, actuellement non indexée"] : ["NEUTRAL", "L'URL est inconnue de Google"];
  const vue = x < 9 || accueil;
  return json(res, 200, { inspectionResult: {
    inspectionResultLink: `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(site)}&id=${encodeURIComponent(url)}`,
    indexStatusResult: {
      verdict, coverageState: couverture, robotsTxtState: "ALLOWED", indexingState: "INDEXING_ALLOWED",
      ...(vue ? { lastCrawlTime: new Date(Date.now() - (1 + (h(url) % 9)) * JOUR_MS).toISOString(), pageFetchState: "SUCCESSFUL",
        googleCanonical: url, userCanonical: url, crawledAs: "MOBILE" } : { pageFetchState: "PAGE_FETCH_STATE_UNSPECIFIED" }),
      sitemap: vue ? [`${origineDe(site)}/sitemap.xml`] : [], referringUrls: [],
    },
  } });
}

function essai(req, res, chemin, requete, corps) {
  if (chemin === "/essai/proprietes") {
    if (req.method === "POST") {
      let d = {};
      try { d = JSON.parse(corps || "{}"); } catch { return erreur(res, 400, "JSON illisible", "INVALID_ARGUMENT"); }
      if (typeof d.siteUrl !== "string" || !d.siteUrl) return erreur(res, 400, "siteUrl attendu", "INVALID_ARGUMENT");
      PROPRIETES.set(d.siteUrl, d.permissionLevel || "siteRestrictedUser");
    } else if (req.method === "DELETE") {
      PROPRIETES.delete(requete.get("siteUrl") ?? "");
    }
    return json(res, 200, { proprietes: [...PROPRIETES].map(([siteUrl, permissionLevel]) => ({ siteUrl, permissionLevel })) });
  }
  if (chemin === "/essai/chiffres" && req.method === "GET") {
    const site = requete.get("siteUrl") ?? "";
    const r = analytics(site, { startDate: requete.get("du"), endDate: requete.get("au"), dimensions: [] });
    return json(res, 200, { clics: r.rows?.[0]?.clicks ?? 0, apparitions: r.rows?.[0]?.impressions ?? 0 });
  }
  return erreur(res, 404, "Route d'essai inconnue", "NOT_FOUND");
}

export function googleDev(req, res) {
  const [chemin, brut] = req.url.slice(PREFIXE.length).split("?");
  const requete = new URLSearchParams(brut ?? "");
  let corps = "";
  req.on("data", (m) => (corps += m));
  req.on("end", () => {
    if (chemin === "/token" && req.method === "POST") return jeton(corps, res);
    if (chemin.startsWith("/essai/")) return essai(req, res, chemin, requete, corps);
    const porteur = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (!JETONS.has(porteur)) return erreur(res, 401, "Request had invalid authentication credentials.", "UNAUTHENTICATED");
    let entree = {};
    try { entree = JSON.parse(corps || "{}"); } catch { return erreur(res, 400, "Invalid JSON payload received.", "INVALID_ARGUMENT"); }
    if (chemin === "/webmasters/v3/sites" && req.method === "GET") {
      return json(res, 200, { siteEntry: [...PROPRIETES].map(([siteUrl, permissionLevel]) => ({ siteUrl, permissionLevel })) });
    }
    if (chemin === "/v1/urlInspection/index:inspect" && req.method === "POST") return inspecter(entree, res);
    const m = chemin.match(/^\/webmasters\/v3\/sites\/([^/]+)\/(searchAnalytics\/query|sitemaps)$/);
    if (!m) return erreur(res, 404, "Requested entity was not found.", "NOT_FOUND");
    const site = decodeURIComponent(m[1]);
    if (refusee(site, res)) return;
    if (m[2] === "sitemaps" && req.method === "GET") {
      const x = h(site);
      return json(res, 200, { sitemap: [{
        path: `${origineDe(site)}/sitemap.xml`, lastSubmitted: new Date(Date.now() - 12 * JOUR_MS).toISOString(), isPending: false,
        isSitemapsIndex: false, type: "sitemap", lastDownloaded: new Date(Date.now() - JOUR_MS).toISOString(),
        warnings: "0", errors: site.includes("erreur") ? "2" : "0",
        contents: [{ type: "web", submitted: String(20 + (x % 60)), indexed: "0" }, { type: "image", submitted: String(30 + (x % 90)), indexed: "0" }],
      }] });
    }
    if (m[2] === "searchAnalytics/query" && req.method === "POST") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entree.startDate ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(entree.endDate ?? "")) {
        return erreur(res, 400, "startDate and endDate are required (YYYY-MM-DD).", "INVALID_ARGUMENT");
      }
      return json(res, 200, analytics(site, entree));
    }
    return erreur(res, 405, "Method not allowed.", "INVALID_ARGUMENT");
  });
}
