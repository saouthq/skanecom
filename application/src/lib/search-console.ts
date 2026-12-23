import { clientService } from "@/lib/console/service";
import { tourRapportsGoogle } from "@/lib/courriels/rapport-google";
import { decaleJour } from "@/lib/search-console-chiffres";

/* ============================================================================
   GOOGLE SEARCH CONSOLE — relever, chaque jour, ce que Google voit de chaque
   boutique (apparitions, clics, position, recherches, pages indexées), pour
   le prouver au commerçant. Une tâche de fond (lib/console/taches.ts,
   « search_console » ; migration …_search_console).

   · Le compte : un compte de service Google de la plateforme, son JSON dans
     le secret GOOGLE_SEARCH_CONSOLE_COMPTE du Worker. Le commerçant l'ajoute
     comme utilisateur (lecture) de sa propriété Search Console. Sans lui,
     rien ne part et rien ne se note : les écrans disent ce qui manque.
   · L'accès : un JWT RS256 signé par WebCrypto avec la clé PKCS8 du JSON,
     échangé contre un jeton (portée webmasters.readonly) ; gardé une heure.
   · La propriété de chaque boutique : réglée (seo.search_console_propriete),
     sinon trouvée parmi celles que le compte voit — le domaine
     (« sc-domain:maymar.tn »), puis l'adresse (« https://www.maymar.tn/ »).
   · Le relevé : les jours (apparitions, clics, CTR, position, et la part
     des recherches qui nomment la boutique), les principales recherches et
     pages des 28 derniers jours complets, les plans du site, l'indexation de
     l'accueil et de trois fiches récentes (URL Inspection : 2 000 par jour et
     par propriété chez Google, quatre ici). Une boutique, une fois par jour ;
     en erreur, de nouveau trois heures plus tard.
   · Puis les rapports mensuels dus (lib/courriels/rapport-google.ts).

   En local et dans les essais, les adresses de Google sont remplacées par
   GOOGLE_API_LOCALE (et, sur la base locale, par le simulateur du relais :
   outils/google-dev.mjs). Rien d'inventé : seuls les chiffres de Google
   passent, et seulement les jours que Google dit complets.
   ========================================================================== */

export type TourSearchConsole = { faits: number; echecs: number; raison: string | null };

export const PORTEE = "https://www.googleapis.com/auth/webmasters.readonly";
/** Combien de boutiques un tour relève au plus (le reste : au tour suivant, dans l'heure). */
export const PAR_TOUR = 4;
/** Combien de fiches récentes s'ajoutent à l'accueil dans l'échantillon d'indexation. */
export const FICHES_INSPECTEES = 3;
/** Search Console garde seize mois : le premier relevé remonte aussi loin. */
export const HISTORIQUE_JOURS = 480;
const ATTENTE = 12_000;
const JOUR_MS = 86_400_000;

const GOOGLE = {
  jeton: "https://oauth2.googleapis.com/token",
  api: "https://www.googleapis.com/webmasters/v3",
  inspection: "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
};

/** Les adresses de Google ; GOOGLE_API_LOCALE les remplace toutes (un simulateur), et la base
 *  locale mène au simulateur du relais (outils/google-dev.mjs), comme pour Konnect. */
export function adressesGoogle(): typeof GOOGLE {
  const supabase = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
  const locale = (process.env.GOOGLE_API_LOCALE ?? "").trim().replace(/\/+$/, "")
    || (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(supabase) ? `${supabase}/google-dev` : "");
  if (!locale) return GOOGLE;
  return { jeton: `${locale}/token`, api: `${locale}/webmasters/v3`, inspection: `${locale}/v1/urlInspection/index:inspect` };
}

const enClair = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/* ---- Le compte de service ------------------------------------------------- */

export type CompteService = { email: string; cle: string; idCle: string | null };

/** Le compte de service, lu dans son JSON (celui que Google fait télécharger) ; `null` s'il manque ou ne se lit pas. */
export function lireCompte(brut: string | undefined = process.env.GOOGLE_SEARCH_CONSOLE_COMPTE): CompteService | null {
  const s = (brut ?? "").trim();
  if (!s.startsWith("{")) return null;
  try {
    const j = JSON.parse(s) as Record<string, unknown>;
    if (typeof j.client_email !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(j.client_email)) return null;
    if (typeof j.private_key !== "string" || !j.private_key.includes("PRIVATE KEY")) return null;
    return { email: j.client_email, cle: j.private_key, idCle: typeof j.private_key_id === "string" ? j.private_key_id : null };
  } catch {
    return null;
  }
}

/** Ce que les écrans disent du compte : absent (vide, « aucun »), illisible, ou posé (et son adresse). */
export function etatCompte(brut: string | undefined = process.env.GOOGLE_SEARCH_CONSOLE_COMPTE): { etat: "absent" | "illisible" | "pose"; email: string | null } {
  const s = (brut ?? "").trim();
  if (!s || /^aucune?$/i.test(s)) return { etat: "absent", email: null };
  const c = lireCompte(s);
  return c ? { etat: "pose", email: c.email } : { etat: "illisible", email: null };
}

/* ---- L'accès : un JWT signé, échangé contre un jeton ---------------------- */

function base64url(octets: Uint8Array): string {
  let binaire = "";
  for (const o of octets) binaire += String.fromCharCode(o);
  return btoa(binaire).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const texteEnBase64url = (texte: string) => base64url(new TextEncoder().encode(texte));

async function cleDeSignature(pem: string): Promise<CryptoKey> {
  try {
    const corps = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
    const der = Uint8Array.from(atob(corps), (c) => c.charCodeAt(0));
    return await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch {
    throw new Error("La clé du compte de service Google est illisible (GOOGLE_SEARCH_CONSOLE_COMPTE : le JSON entier, tel que Google le donne)");
  }
}

/** L'assertion signée (RS256) que Google échange contre un jeton d'accès, valable une heure. */
export async function assertion(compte: CompteService, audience: string, maintenant = Date.now()): Promise<string> {
  const iat = Math.floor(maintenant / 1000);
  const entete = { alg: "RS256", typ: "JWT", ...(compte.idCle ? { kid: compte.idCle } : {}) };
  const charge = { iss: compte.email, scope: PORTEE, aud: audience, iat, exp: iat + 3600 };
  const corps = `${texteEnBase64url(JSON.stringify(entete))}.${texteEnBase64url(JSON.stringify(charge))}`;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await cleDeSignature(compte.cle), new TextEncoder().encode(corps));
  return `${corps}.${base64url(new Uint8Array(signature))}`;
}

let jetonGarde: { email: string; jeton: string; adresse: string; expire: number } | null = null;
/** Oublie le jeton gardé (les essais ; un autre compte ou une autre adresse le remplacent d'eux-mêmes). */
export function oublierJeton(): void {
  jetonGarde = null;
}

/** Le jeton d'accès, gardé jusqu'à une minute de sa fin. Lève, en clair, si Google refuse le compte. */
export async function jetonAcces(compte: CompteService, maintenant = Date.now()): Promise<string> {
  const { jeton: adresse } = adressesGoogle();
  if (jetonGarde && jetonGarde.email === compte.email && jetonGarde.adresse === adresse && jetonGarde.expire > maintenant + 60_000) return jetonGarde.jeton;
  const corps = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: await assertion(compte, adresse, maintenant) });
  let r: Response;
  try {
    r = await fetch(adresse, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: corps, signal: AbortSignal.timeout(ATTENTE) });
  } catch {
    throw new Error("Google ne répond pas (jeton d'accès) : nouvel essai au prochain tour");
  }
  const j = (await r.json().catch(() => ({}))) as { access_token?: unknown; expires_in?: unknown; error?: unknown; error_description?: unknown };
  if (!r.ok || typeof j.access_token !== "string") {
    throw new Error(`Google refuse le compte de service ${compte.email} : ${String(j.error_description ?? j.error ?? `HTTP ${r.status}`).slice(0, 200)}`);
  }
  const duree = Number(j.expires_in);
  jetonGarde = { email: compte.email, jeton: j.access_token, adresse, expire: maintenant + (Number.isFinite(duree) && duree > 0 ? duree : 3600) * 1000 };
  return j.access_token;
}

/* ---- Les appels à l'API ---------------------------------------------------- */

type Reponse = { ok: true; json: unknown } | { ok: false; raison: string };

/** Ce qu'un refus de Google veut dire, en clair. */
export function raisonGoogle(statut: number, json: unknown): string {
  const message = String((json as { error?: { message?: unknown } } | null)?.error?.message ?? "").slice(0, 160);
  const quoi = statut === 401 || statut === 403 ? "accès refusé par Google" : statut === 429 ? "quota de Google atteint pour aujourd'hui"
    : statut >= 500 ? "Google ne répond pas" : "Google refuse la demande";
  return `${quoi} (HTTP ${statut}${message ? ` : ${message}` : ""})`;
}

async function appel(jeton: string, adresse: string, corps?: unknown): Promise<Reponse> {
  try {
    const r = await fetch(adresse, {
      method: corps === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${jeton}`, accept: "application/json", ...(corps === undefined ? {} : { "content-type": "application/json" }) },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
      signal: AbortSignal.timeout(ATTENTE),
    });
    const json = await r.json().catch(() => null);
    return r.ok ? { ok: true, json } : { ok: false, raison: raisonGoogle(r.status, json) };
  } catch {
    return { ok: false, raison: "Google ne répond pas" };
  }
}

/* ---- Les propriétés --------------------------------------------------------- */

export type Site = { siteUrl: string; permissionLevel: string };

/** Les propriétés que le compte de service voit (celles où on l'a ajouté). Lève si Google ne les donne pas. */
export async function proprietesVisibles(jeton: string): Promise<Site[]> {
  const r = await appel(jeton, `${adressesGoogle().api}/sites`);
  if (!r.ok) throw new Error(`Les propriétés Search Console ne se lisent pas : ${r.raison}`);
  const liste = (r.json as { siteEntry?: unknown } | null)?.siteEntry;
  return (Array.isArray(liste) ? liste : []).flatMap((s: { siteUrl?: unknown; permissionLevel?: unknown } | null) =>
    typeof s?.siteUrl === "string" ? [{ siteUrl: s.siteUrl, permissionLevel: String(s.permissionLevel ?? "") }] : []);
}

/** Les propriétés possibles d'une adresse, la plus large d'abord : le domaine (sans « www. »), le nom exact, l'adresse. */
export function proprietesCandidates(hote: string): string[] {
  const h = hote.trim().toLowerCase().replace(/\.$/, "");
  const racine = h.replace(/^www\./, "");
  return [...new Set([`sc-domain:${racine}`, `sc-domain:${h}`, `https://${h}/`, `http://${h}/`])];
}

/** La propriété de la boutique : celle réglée, sinon la première candidate que le compte voit
 *  (un utilisateur non vérifié ne lit rien : écarté). Sinon, pourquoi. */
export function choisirPropriete(sites: Site[], hote: string, forcee: string | null): { propriete: string; permission: string } | { raison: string } {
  const lisibles = sites.filter((s) => s.permissionLevel !== "siteUnverifiedUser");
  const cherchees = forcee ? [forcee] : proprietesCandidates(hote);
  for (const c of cherchees) {
    const s = lisibles.find((x) => x.siteUrl.toLowerCase() === c.toLowerCase());
    if (s) return { propriete: s.siteUrl, permission: s.permissionLevel };
  }
  return {
    raison: forcee
      ? `La propriété réglée (${forcee}) n'est pas ouverte au compte de SkanEcom.`
      : `Aucune propriété Search Console de ${hote} n'est ouverte au compte de SkanEcom (cherchées : ${cherchees.slice(0, 3).join(", ")}).`,
  };
}

/** L'adresse des pages de la boutique dans sa propriété : celle d'une propriété « adresse », sinon https. */
export function origineDe(propriete: string, hote: string): string {
  return /^https?:\/\//.test(propriete) ? propriete.replace(/\/+$/, "") : `https://${hote}`;
}

/* ---- Les jours de Google ----------------------------------------------------- */

/** Le jour qu'il est chez Google (ses journées sont celles de la Californie) : « 2026-12-07 ». */
export const jourGoogle = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(t));

/* ---- Ce que Google rend, en lignes ----------------------------------------------- */

export type Ligne = { cle: string; clics: number; apparitions: number; ctr: number | null; position: number | null };
export type JourReleve = { jour: string; clics: number; apparitions: number; ctr: number | null; position: number | null;
  nom_clics: number | null; nom_apparitions: number | null; nom_position: number | null };
export type Plan = { adresse: string; soumis_le: string | null; lu_le: string | null; en_attente: boolean; index_de_plans: boolean;
  erreurs: number; avertissements: number; soumises: number | null };
export type Inspection = { adresse: string; genre: "accueil" | "fiche"; nom: string | null; verdict: string | null; couverture: string | null;
  indexation: string | null; robots: string | null; exploration: string | null; explore_le: string | null; canonique_google: string | null };
export type Releve = {
  etat: "reliee" | "introuvable" | "erreur"; propriete: string | null; permission?: string | null; detail: string | null;
  du?: string; au?: string; historique_depuis?: string;
  jours?: JourReleve[]; recherches?: Ligne[]; pages?: Ligne[]; plans?: Plan[]; inspections?: Inspection[];
};

const entier = (x: unknown) => {
  const n = typeof x === "string" ? Number(x) : x;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};
const nombre = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);
const texte = (x: unknown) => (typeof x === "string" && x ? x : null);
const date = (x: unknown) => (typeof x === "string" && Number.isFinite(Date.parse(x)) ? x : null);

/** Les lignes d'une réponse de Search Analytics (une dimension : la date, la recherche, la page). */
export function lignes(json: unknown): Ligne[] {
  const rows = (json as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r: { keys?: unknown; clicks?: unknown; impressions?: unknown; ctr?: unknown; position?: unknown } | null) => {
    const cle = Array.isArray(r?.keys) ? r.keys[0] : null;
    return typeof cle === "string" && cle ? [{ cle, clics: entier(r?.clicks), apparitions: entier(r?.impressions), ctr: nombre(r?.ctr), position: nombre(r?.position) }] : [];
  });
}

/** Le dernier jour complet : la veille du premier jour que Google dit incomplet, sinon la fin demandée. */
export function dernierJourComplet(json: unknown, fin: string): string {
  const incomplet = (json as { metadata?: { firstIncompleteDate?: unknown } } | null)?.metadata?.firstIncompleteDate;
  return typeof incomplet === "string" && /^\d{4}-\d{2}-\d{2}$/.test(incomplet) && decaleJour(incomplet, -1) < fin ? decaleJour(incomplet, -1) : fin;
}

/** Les jours complets, avec la part des recherches qui nomment la boutique (aucune ligne ce jour-là : zéro ;
 *  `nom` absent — la demande a échoué — : inconnue). */
export function joursDuReleve(total: Ligne[], nom: Ligne[] | null, au: string): JourReleve[] {
  const parNom = new Map((nom ?? []).map((l) => [l.cle, l]));
  return total.filter((l) => l.cle <= au).map((l) => {
    const n = parNom.get(l.cle);
    return { jour: l.cle, clics: l.clics, apparitions: l.apparitions, ctr: l.ctr, position: l.position,
      nom_clics: nom ? n?.clics ?? 0 : null, nom_apparitions: nom ? n?.apparitions ?? 0 : null, nom_position: n?.position ?? null };
  });
}

/** Les plans du site que Google connaît : lus, soumis, en erreur ; les adresses de pages soumises. */
export function lirePlans(json: unknown): Plan[] {
  const liste = (json as { sitemap?: unknown } | null)?.sitemap;
  if (!Array.isArray(liste)) return [];
  return liste.flatMap((p: Record<string, unknown> | null) => {
    if (typeof p?.path !== "string") return [];
    const contenus = Array.isArray(p.contents) ? (p.contents as ({ type?: unknown; submitted?: unknown } | null)[]) : null;
    return [{
      adresse: p.path, soumis_le: date(p.lastSubmitted), lu_le: date(p.lastDownloaded), en_attente: p.isPending === true,
      index_de_plans: p.isSitemapsIndex === true, erreurs: entier(p.errors), avertissements: entier(p.warnings),
      soumises: contenus ? contenus.filter((c) => c?.type === "web").reduce((n, c) => n + entier(c?.submitted), 0) : null,
    }];
  });
}

/** L'état d'indexation d'une page (URL Inspection), tel que Google le dit. */
export function lireInspection(json: unknown, adresse: string, genre: Inspection["genre"], nom: string | null): Inspection {
  const r = (json as { inspectionResult?: { indexStatusResult?: Record<string, unknown> } } | null)?.inspectionResult?.indexStatusResult ?? {};
  return {
    adresse, genre, nom, verdict: texte(r.verdict), couverture: texte(r.coverageState), indexation: texte(r.indexingState),
    robots: texte(r.robotsTxtState), exploration: texte(r.pageFetchState), explore_le: date(r.lastCrawlTime), canonique_google: texte(r.googleCanonical),
  };
}

/* ---- Le relevé d'une boutique ---------------------------------------------------- */

/** Ce que la file (public.search_console_prendre) donne d'une boutique due. */
export type BoutiqueDue = {
  id: string; slug: string; nom: string; hote: string; propriete_forcee: string | null; propriete: string | null;
  dernier_jour: string | null; fiches: { slug: string; nom: string | null }[];
};

/** Relève une boutique ; un refus devient un relevé « erreur », dit en clair. Une partie qui ne se lit
 *  pas (le nom, les recherches, les plans, l'indexation) garde son dernier relevé, et se dit. */
export async function releverBoutique(b: BoutiqueDue, jeton: string, sites: Site[], maintenant = Date.now()): Promise<Releve> {
  const choix = choisirPropriete(sites, b.hote, b.propriete_forcee);
  if ("raison" in choix) return { etat: "introuvable", propriete: null, detail: choix.raison };
  const { api, inspection } = adressesGoogle();
  const site = `${api}/sites/${encodeURIComponent(choix.propriete)}`;
  const fin = jourGoogle(maintenant - JOUR_MS);
  const plusLoin = decaleJour(fin, -HISTORIQUE_JOURS);
  const debut = b.dernier_jour && decaleJour(b.dernier_jour, -4) > plusLoin ? decaleJour(b.dernier_jour, -4) : plusLoin;
  const parDate = { startDate: debut, endDate: fin, dimensions: ["date"], dataState: "all", rowLimit: 1000 };
  const origine = origineDe(choix.propriete, b.hote);
  const echantillon: { adresse: string; genre: Inspection["genre"]; nom: string | null }[] = [{ adresse: `${origine}/`, genre: "accueil", nom: null },
    ...b.fiches.slice(0, FICHES_INSPECTEES).map((f) => ({ adresse: `${origine}/produit/${encodeURIComponent(f.slug)}`, genre: "fiche" as const, nom: f.nom }))];
  const filtreNom = { dimensionFilterGroups: [{ groupType: "and", filters: [{ dimension: "query", operator: "contains", expression: b.nom.trim().toLowerCase() }] }] };
  const [total, nom, plans, ...inspections] = await Promise.all([
    appel(jeton, `${site}/searchAnalytics/query`, parDate),
    appel(jeton, `${site}/searchAnalytics/query`, { ...parDate, ...filtreNom }),
    appel(jeton, `${site}/sitemaps`),
    ...echantillon.map((p) => appel(jeton, inspection, { inspectionUrl: p.adresse, siteUrl: choix.propriete, languageCode: "fr" })),
  ]);
  if (!total.ok) return { etat: "erreur", propriete: choix.propriete, permission: choix.permission, detail: `Les chiffres de ${choix.propriete} ne se lisent pas : ${total.raison}` };
  const au = dernierJourComplet(total.json, fin);
  const du = decaleJour(au, -27);
  const top = { startDate: du, endDate: au, rowLimit: 25 };
  const [recherches, pages] = await Promise.all([
    appel(jeton, `${site}/searchAnalytics/query`, { ...top, dimensions: ["query"] }),
    appel(jeton, `${site}/searchAnalytics/query`, { ...top, dimensions: ["page"] }),
  ]);
  const inspectees = inspections.every((i) => i.ok)
    ? inspections.map((i, n) => lireInspection((i as { json: unknown }).json, echantillon[n].adresse, echantillon[n].genre, echantillon[n].nom))
    : null;
  const manques = [nom.ok ? null : "la position sur le nom", recherches.ok && pages.ok ? null : "les recherches et les pages",
    plans.ok ? null : "les plans du site", inspectees ? null : "l'indexation"].filter(Boolean);
  return {
    etat: "reliee", propriete: choix.propriete, permission: choix.permission,
    detail: manques.length ? `Relevé incomplet : ${manques.join(", ")} (de nouveau demain).` : null,
    du, au, historique_depuis: debut,
    jours: joursDuReleve(lignes(total.json), nom.ok ? lignes(nom.json) : null, au),
    ...(recherches.ok && pages.ok ? { recherches: lignes(recherches.json), pages: lignes(pages.json) } : {}),
    ...(plans.ok ? { plans: lirePlans(plans.json) } : {}),
    ...(inspectees ? { inspections: inspectees } : {}),
  };
}

/* ---- Une boutique, à la demande ---------------------------------------------------- */

/** « Relever maintenant » : la même lecture que le tour du jour, pour une boutique, tout de suite. Qui le
 *  demande a été vérifié avant (son équipe, ou la console). Jamais une exception : ce qu'il faut dire. */
export async function releverMaintenant(boutiqueId: string): Promise<{ ok: boolean; message: string }> {
  const compte = lireCompte();
  if (!compte) return { ok: false, message: "SkanEcom n'a pas encore branché son accès à Google Search Console." };
  if (process.env.NEXT_PUBLIC_SANS_INDEX === "1") return { ok: false, message: "Cet environnement d'essai n'est pas référencé par Google." };
  const service = clientService();
  const { data, error } = await service.rpc("search_console_prendre_une", { p_boutique_id: boutiqueId });
  if (error) {
    if (error.hint === "attente" || error.hint === "eligible") return { ok: false, message: `${error.message}.` };
    console.error(`relever maintenant (${boutiqueId}) : ${error.message}`);
    return { ok: false, message: "Le relevé n'a pas pu commencer : réessayez dans un instant." };
  }
  const b = data as BoutiqueDue;
  let releve: Releve;
  try {
    const jeton = await jetonAcces(compte);
    releve = await releverBoutique(b, jeton, await proprietesVisibles(jeton));
  } catch (e) {
    releve = { etat: "erreur", propriete: b.propriete, detail: enClair(e) };
  }
  const { error: en } = await service.rpc("search_console_noter", { p_boutique_id: b.id, p_releve: releve });
  if (en) return { ok: false, message: "Google a répondu, mais le relevé ne s'est pas enregistré : réessayez dans un quart d'heure." };
  if (releve.etat === "reliee") return { ok: true, message: `Relevé fait dans la propriété ${releve.propriete}.${releve.detail ? ` ${releve.detail}` : ""}` };
  return { ok: false, message: releve.detail ?? "Google n'a pas répondu comme prévu : réessayez dans quelques minutes." };
}

/* ---- Le tour de la tâche de fond -------------------------------------------------- */

/** Un tour : les boutiques dont le relevé est dû, relevées dans le temps donné, puis les rapports
 *  mensuels dus. Sans compte de service (ou sur un environnement d'essai tout entier), rien. Lève
 *  si Google refuse le compte : le tour est noté en échec, avec la raison. */
export async function tourSearchConsole(fin: number): Promise<TourSearchConsole> {
  const compte = lireCompte();
  if (!compte || process.env.NEXT_PUBLIC_SANS_INDEX === "1") return { faits: 0, echecs: 0, raison: null };
  const service = clientService();
  const bilan: TourSearchConsole = { faits: 0, echecs: 0, raison: null };
  let acces: { jeton: string; sites: Site[] } | null = null;
  for (let n = 0; n < PAR_TOUR && Date.now() < fin; n++) {
    const { data, error } = await service.rpc("search_console_prendre", { p_limite: 1 });
    if (error) throw new Error(`La file des relevés ne se lit pas : ${error.message}`);
    const b = ((data ?? []) as BoutiqueDue[])[0];
    if (!b) break;
    // Le jeton et les propriétés : une fois par tour, et seulement s'il y a à relever.
    if (!acces) {
      const jeton = await jetonAcces(compte);
      acces = { jeton, sites: await proprietesVisibles(jeton) };
    }
    let releve: Releve;
    try {
      releve = await releverBoutique(b, acces.jeton, acces.sites);
    } catch (e) {
      releve = { etat: "erreur", propriete: b.propriete, detail: enClair(e) };
    }
    const { error: en } = await service.rpc("search_console_noter", { p_boutique_id: b.id, p_releve: releve });
    if (en || releve.etat === "erreur") {
      bilan.echecs += 1;
      bilan.raison = `${b.nom} : ${en ? `le relevé ne s'enregistre pas (${en.message})` : releve.detail}`.slice(0, 300);
    } else if (releve.etat === "reliee") {
      bilan.faits += 1;
    }
  }
  const rapports = await tourRapportsGoogle();
  bilan.echecs += rapports.echecs;
  bilan.raison ??= rapports.raison;
  return bilan;
}
