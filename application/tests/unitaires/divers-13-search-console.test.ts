import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Google Search Console (lib/search-console.ts) : le compte de service lu
   dans son JSON, le JWT RS256 signé par WebCrypto et échangé contre un
   jeton, la propriété de chaque boutique (réglée, ou trouvée), le relevé
   (les jours complets, le nom, les recherches, les pages, les plans,
   l'indexation) et le tour de la tâche de fond (la propriété réglée :
   "seo.search_console_propriete"). Un faux `fetch` tient lieu
   de Google ; la base est simulée (et rendue à la fin) : rien ne sort. */

const ENV = ["GOOGLE_SEARCH_CONSOLE_COMPTE", "GOOGLE_API_LOCALE", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SANS_INDEX", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const fetchAvant = globalThis.fetch;

const vraiService = { ...(await import("@/lib/console/service")) };
type Rpc = { nom: string; args: Record<string, unknown> };
let rpcs: Rpc[] = [];
let repondRpc: (nom: string, args: Record<string, unknown>) => { data: unknown; error: { message: string; hint?: string } | null } = () => ({ data: null, error: null });
mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (nom: string, args: Record<string, unknown>) => {
      rpcs.push({ nom, args });
      return repondRpc(nom, args);
    },
  }),
}));

const sc = await import("@/lib/search-console");
const { decaleJour } = await import("@/lib/search-console-chiffres");
const {
  adressesGoogle, assertion, choisirPropriete, dernierJourComplet, etatCompte, jetonAcces, jourGoogle, joursDuReleve, lignes, lireCompte,
  lireInspection, lirePlans, origineDe, oublierJeton, PORTEE, proprietesCandidates, proprietesVisibles, raisonGoogle, releverBoutique, releverMaintenant, tourSearchConsole,
} = sc;

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

/* ---- Un compte de service d'essai : une vraie paire de clés RSA ---------------- */

const paire = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", paire.privateKey));
const PEM = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...pkcs8)).replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
const JSON_COMPTE = JSON.stringify({ type: "service_account", private_key_id: "cle-1", private_key: PEM, client_email: "releves@skanecom-essai.iam.gserviceaccount.test" });
const COMPTE = lireCompte(JSON_COMPTE)!;
const GOOGLE = "http://google-essai.invalid/google-dev";
const decode = (morceau: string) => JSON.parse(atob(morceau.replace(/-/g, "+").replace(/_/g, "/")));

/* ---- Un faux Google ------------------------------------------------------------ */

type Appel = { url: string; methode: string; corps: unknown; jeton: string | null };
let appels: Appel[] = [];
let repond: (a: Appel) => Response | Promise<Response> = () => Response.json({});
const jour = (i: number) => sc.jourGoogle(Date.UTC(2026, 11, 8, 20) - i * 86_400_000);

function googleParDefaut(a: Appel): Response {
  if (a.url.endsWith("/token")) return Response.json({ access_token: "ya29.essai", expires_in: 3599, token_type: "Bearer" });
  if (a.url.endsWith("/webmasters/v3/sites")) return Response.json({ siteEntry: [{ siteUrl: "sc-domain:maymar.tn", permissionLevel: "siteRestrictedUser" }] });
  if (a.url.endsWith("/sitemaps")) {
    return Response.json({ sitemap: [{ path: "https://maymar.tn/sitemap.xml", lastSubmitted: "2026-11-20T10:00:00Z", lastDownloaded: "2026-12-06T08:00:00Z",
      isPending: false, isSitemapsIndex: false, errors: "0", warnings: "1", contents: [{ type: "web", submitted: "42" }, { type: "image", submitted: "80" }] }] });
  }
  if (a.url.endsWith(":inspect")) {
    const url = (a.corps as { inspectionUrl: string }).inspectionUrl;
    return Response.json({ inspectionResult: { indexStatusResult: { verdict: url.endsWith("/") ? "PASS" : "NEUTRAL", coverageState: "Envoyée et indexée",
      robotsTxtState: "ALLOWED", indexingState: "INDEXING_ALLOWED", pageFetchState: "SUCCESSFUL", lastCrawlTime: "2026-12-01T09:00:00Z", googleCanonical: url } } });
  }
  const c = a.corps as { dimensions?: string[]; dimensionFilterGroups?: unknown };
  if (c.dimensions?.[0] === "date") {
    return Response.json({
      rows: [3, 2, 1].map((i) => ({ keys: [jour(i)], clicks: c.dimensionFilterGroups ? 1 : 4, impressions: c.dimensionFilterGroups ? 5 : 40, ctr: 0.1, position: c.dimensionFilterGroups ? 1.2 : 8.5 })),
      metadata: { firstIncompleteDate: jour(1) },
    });
  }
  return Response.json({ rows: [{ keys: [c.dimensions?.[0] === "query" ? "maymar" : "https://maymar.tn/"], clicks: 7, impressions: 30, ctr: 0.23, position: 1.4 }] });
}

beforeEach(() => {
  for (const k of ENV) if (k !== "NEXT_PUBLIC_SUPABASE_ANON_KEY") delete process.env[k];
  process.env.GOOGLE_API_LOCALE = GOOGLE;
  oublierJeton();
  appels = [];
  rpcs = [];
  repondRpc = () => ({ data: null, error: null });
  repond = googleParDefaut;
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const corps = init?.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init?.body ? JSON.parse(String(init.body)) : null;
    const entetes = new Headers(init?.headers);
    const a = { url: String(url), methode: init?.method ?? "GET", corps, jeton: entetes.get("authorization") };
    appels.push(a);
    return repond(a);
  }) as unknown as typeof fetch;
});

/* ================================================================================ */

describe("le compte de service (GOOGLE_SEARCH_CONSOLE_COMPTE)", () => {
  test("le JSON de Google : l'adresse, la clé, son identifiant", () => {
    expect(COMPTE).toEqual({ email: "releves@skanecom-essai.iam.gserviceaccount.test", cle: PEM, idCle: "cle-1" });
    expect(lireCompte(JSON.stringify({ client_email: "a@b.test", private_key: PEM }))?.idCle).toBeNull();
  });

  test("rien, « aucun », un JSON illisible, une adresse ou une clé absentes : pas de compte", () => {
    for (const v of [undefined, "", "aucun", "{pas du json", JSON.stringify({ private_key: PEM }), JSON.stringify({ client_email: "pas-une-adresse", private_key: PEM }),
      JSON.stringify({ client_email: "a@b.test", private_key: "rien" }), JSON.stringify({ client_email: "a@b.test", private_key: 3 })]) {
      expect(lireCompte(v)).toBeNull();
    }
  });

  test("lu par défaut dans le secret du Worker", () => {
    expect(lireCompte()).toBeNull();
    process.env.GOOGLE_SEARCH_CONSOLE_COMPTE = JSON_COMPTE;
    expect(lireCompte()?.email).toBe(COMPTE.email);
  });

  test("ce que disent les écrans : absent, illisible, posé (avec son adresse)", () => {
    expect(etatCompte()).toEqual({ etat: "absent", email: null });
    for (const v of ["", " aucun ", "AUCUNE"]) expect(etatCompte(v)).toEqual({ etat: "absent", email: null });
    expect(etatCompte("{\"client_email\": 1}")).toEqual({ etat: "illisible", email: null });
    expect(etatCompte(JSON_COMPTE)).toEqual({ etat: "pose", email: COMPTE.email });
  });
});

describe("les adresses de Google", () => {
  test("celles de Google, hors essai", () => {
    delete process.env.GOOGLE_API_LOCALE;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co";
    expect(adressesGoogle()).toEqual({
      jeton: "https://oauth2.googleapis.com/token", api: "https://www.googleapis.com/webmasters/v3",
      inspection: "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect",
    });
  });

  test("GOOGLE_API_LOCALE les remplace toutes (le simulateur), barre finale ôtée", () => {
    process.env.GOOGLE_API_LOCALE = "http://127.0.0.1:9999/google-dev/";
    expect(adressesGoogle()).toEqual({
      jeton: "http://127.0.0.1:9999/google-dev/token", api: "http://127.0.0.1:9999/google-dev/webmasters/v3",
      inspection: "http://127.0.0.1:9999/google-dev/v1/urlInspection/index:inspect",
    });
  });

  test("la base locale mène au simulateur du relais, comme pour Konnect", () => {
    delete process.env.GOOGLE_API_LOCALE;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321/";
    expect(adressesGoogle().api).toBe("http://127.0.0.1:54321/google-dev/webmasters/v3");
  });
});

describe("l'accès : un JWT RS256 échangé contre un jeton", () => {
  test("l'assertion : RS256, le compte, la portée en lecture, une heure, signée par la clé du compte", async () => {
    const jwt = await assertion(COMPTE, "https://oauth2.googleapis.com/token", Date.UTC(2026, 11, 8, 10));
    const [entete, charge, signature] = jwt.split(".");
    expect(decode(entete)).toEqual({ alg: "RS256", typ: "JWT", kid: "cle-1" });
    expect(decode(charge)).toEqual({ iss: COMPTE.email, scope: PORTEE, aud: "https://oauth2.googleapis.com/token", iat: 1796724000, exp: 1796727600 });
    expect(PORTEE).toBe("https://www.googleapis.com/auth/webmasters.readonly");
    const octets = Uint8Array.from(atob(signature.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    expect(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", paire.publicKey, octets, new TextEncoder().encode(`${entete}.${charge}`))).toBe(true);
    expect(jwt).not.toMatch(/[+/=]/);
  });

  test("sans identifiant de clé, pas de « kid »", async () => {
    const jwt = await assertion({ ...COMPTE, idCle: null }, "x");
    expect(decode(jwt.split(".")[0])).toEqual({ alg: "RS256", typ: "JWT" });
  });

  test("une clé illisible : dit en clair", async () => {
    await expect(assertion({ ...COMPTE, cle: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----" }, "x")).rejects.toThrow("La clé du compte de service Google est illisible");
  });

  test("le jeton : l'assertion postée à l'adresse du jeton, gardé jusqu'à une minute de sa fin", async () => {
    const t0 = Date.UTC(2026, 11, 8, 10);
    expect(await jetonAcces(COMPTE, t0)).toBe("ya29.essai");
    expect(appels[0].url).toBe(`${GOOGLE}/token`);
    expect(appels[0].methode).toBe("POST");
    const corps = appels[0].corps as Record<string, string>;
    expect(corps.grant_type).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    expect(decode(corps.assertion.split(".")[1]).aud).toBe(`${GOOGLE}/token`);
    expect(await jetonAcces(COMPTE, t0 + 3000_000)).toBe("ya29.essai");
    expect(appels).toHaveLength(1);
    await jetonAcces(COMPTE, t0 + 3560_000);
    expect(appels).toHaveLength(2);
  });

  test("un autre compte, ou une autre adresse de Google : un nouveau jeton", async () => {
    await jetonAcces(COMPTE);
    await jetonAcces({ ...COMPTE, email: "autre@skanecom.test" });
    process.env.GOOGLE_API_LOCALE = "http://autre.invalid";
    await jetonAcces({ ...COMPTE, email: "autre@skanecom.test" });
    expect(appels.map((a) => a.url)).toEqual([`${GOOGLE}/token`, `${GOOGLE}/token`, "http://autre.invalid/token"]);
  });

  test("sans durée dite (ou illisible) : une heure", async () => {
    const t0 = Date.UTC(2026, 11, 8, 10);
    repond = () => Response.json({ access_token: "ya29.sans-duree", expires_in: "jamais" });
    await jetonAcces(COMPTE, t0);
    await jetonAcces(COMPTE, t0 + 3500_000);
    expect(appels).toHaveLength(1);
  });

  test("Google refuse le compte : la raison de Google, ou son code", async () => {
    repond = () => Response.json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, { status: 400 });
    await expect(jetonAcces(COMPTE)).rejects.toThrow(`Google refuse le compte de service ${COMPTE.email} : Invalid JWT Signature.`);
    repond = () => Response.json({ error: "unauthorized_client" }, { status: 401 });
    await expect(jetonAcces(COMPTE)).rejects.toThrow(": unauthorized_client");
    repond = () => new Response("panne", { status: 502 });
    await expect(jetonAcces(COMPTE)).rejects.toThrow(": HTTP 502");
    repond = () => Response.json({ token_type: "Bearer" });
    await expect(jetonAcces(COMPTE)).rejects.toThrow(": HTTP 200");
  });

  test("Google injoignable : un nouvel essai au prochain tour", async () => {
    repond = () => { throw new TypeError("fetch failed"); };
    await expect(jetonAcces(COMPTE)).rejects.toThrow("Google ne répond pas (jeton d'accès) : nouvel essai au prochain tour");
  });
});

describe("les refus de Google, en clair", () => {
  test("chaque code, avec le message de Google s'il en donne un", () => {
    expect(raisonGoogle(403, { error: { message: "User does not have sufficient permission" } })).toBe("accès refusé par Google (HTTP 403 : User does not have sufficient permission)");
    expect(raisonGoogle(401, null)).toBe("accès refusé par Google (HTTP 401)");
    expect(raisonGoogle(429, {})).toBe("quota de Google atteint pour aujourd'hui (HTTP 429)");
    expect(raisonGoogle(503, "x")).toBe("Google ne répond pas (HTTP 503)");
    expect(raisonGoogle(400, { error: { message: "x".repeat(400) } })).toHaveLength("Google refuse la demande (HTTP 400 : )".length + 160);
  });
});

describe("les propriétés", () => {
  test("celles que le compte voit (une entrée illisible est écartée)", async () => {
    repond = () => Response.json({ siteEntry: [{ siteUrl: "sc-domain:maymar.tn", permissionLevel: "siteOwner" }, { siteUrl: 3 }, null, { siteUrl: "https://x.tn/" }] });
    expect(await proprietesVisibles("ya29.essai")).toEqual([{ siteUrl: "sc-domain:maymar.tn", permissionLevel: "siteOwner" }, { siteUrl: "https://x.tn/", permissionLevel: "" }]);
    expect(appels[0]).toMatchObject({ url: `${GOOGLE}/webmasters/v3/sites`, methode: "GET", jeton: "Bearer ya29.essai" });
  });

  test("aucune : une liste vide ; un refus : dit en clair", async () => {
    repond = () => Response.json({});
    expect(await proprietesVisibles("j")).toEqual([]);
    repond = () => new Response("pas du json", { status: 200 });
    expect(await proprietesVisibles("j")).toEqual([]);
    repond = () => Response.json({ error: { message: "Request had invalid authentication credentials." } }, { status: 401 });
    await expect(proprietesVisibles("j")).rejects.toThrow("Les propriétés Search Console ne se lisent pas : accès refusé par Google (HTTP 401 : Request had invalid authentication credentials.)");
    repond = () => { throw new Error("réseau"); };
    await expect(proprietesVisibles("j")).rejects.toThrow("Les propriétés Search Console ne se lisent pas : Google ne répond pas");
  });

  test("les candidates d'une adresse : le domaine sans « www. », le nom exact, l'adresse", () => {
    expect(proprietesCandidates("www.maymar.tn")).toEqual(["sc-domain:maymar.tn", "sc-domain:www.maymar.tn", "https://www.maymar.tn/", "http://www.maymar.tn/"]);
    expect(proprietesCandidates(" Maymar.TN. ")).toEqual(["sc-domain:maymar.tn", "https://maymar.tn/", "http://maymar.tn/"]);
  });

  const sites = [
    { siteUrl: "https://www.maymar.tn/", permissionLevel: "siteRestrictedUser" },
    { siteUrl: "sc-domain:maymar.tn", permissionLevel: "siteFullUser" },
    { siteUrl: "sc-domain:autre.tn", permissionLevel: "siteUnverifiedUser" },
  ];

  test("seo.search_console_propriete vide : la propriété se trouve d'elle-même, le domaine d'abord", () => {
    expect(choisirPropriete(sites, "www.maymar.tn", null)).toEqual({ propriete: "sc-domain:maymar.tn", permission: "siteFullUser" });
    expect(choisirPropriete(sites.slice(0, 1), "www.maymar.tn", null)).toEqual({ propriete: "https://www.maymar.tn/", permission: "siteRestrictedUser" });
    expect(choisirPropriete([{ siteUrl: "HTTPS://WWW.MAYMAR.TN/", permissionLevel: "siteOwner" }], "www.maymar.tn", null))
      .toEqual({ propriete: "HTTPS://WWW.MAYMAR.TN/", permission: "siteOwner" });
  });

  test("seo.search_console_propriete rempli : seule la propriété réglée est lue", () => {
    expect(choisirPropriete(sites, "www.maymar.tn", "https://www.maymar.tn/")).toEqual({ propriete: "https://www.maymar.tn/", permission: "siteRestrictedUser" });
    expect(choisirPropriete(sites, "www.maymar.tn", "sc-domain:ailleurs.tn")).toEqual({ raison: "La propriété réglée (sc-domain:ailleurs.tn) n'est pas ouverte au compte de SkanEcom." });
  });

  test("un utilisateur non vérifié ne lit rien : écarté ; aucune propriété : pourquoi", () => {
    expect(choisirPropriete(sites, "autre.tn", null)).toEqual({
      raison: "Aucune propriété Search Console de autre.tn n'est ouverte au compte de SkanEcom (cherchées : sc-domain:autre.tn, https://autre.tn/, http://autre.tn/).",
    });
  });

  test("l'adresse des pages : celle d'une propriété « adresse », sinon https", () => {
    expect(origineDe("https://www.maymar.tn/", "maymar.tn")).toBe("https://www.maymar.tn");
    expect(origineDe("http://maymar.tn/", "maymar.tn")).toBe("http://maymar.tn");
    expect(origineDe("sc-domain:maymar.tn", "www.maymar.tn")).toBe("https://www.maymar.tn");
  });
});

describe("ce que Google rend, en lignes", () => {
  test("le jour de Google est celui de la Californie", () => {
    expect(jourGoogle(Date.UTC(2026, 11, 8, 6))).toBe("2026-12-07");
    expect(jourGoogle(Date.UTC(2026, 11, 8, 9))).toBe("2026-12-08");
  });

  test("les lignes de Search Analytics : la clé, des entiers positifs, le taux et la position tels quels", () => {
    expect(lignes({ rows: [
      { keys: ["maymar"], clicks: 3, impressions: 40.4, ctr: 0.075, position: 2.25 },
      { keys: ["vide"], clicks: -2, impressions: "12", ctr: -1, position: Number.NaN },
      { keys: [""], clicks: 1 }, { keys: [3] }, { clicks: 1 }, null,
    ] })).toEqual([
      { cle: "maymar", clics: 3, apparitions: 40, ctr: 0.075, position: 2.25 },
      { cle: "vide", clics: 0, apparitions: 12, ctr: null, position: null },
    ]);
    expect(lignes({})).toEqual([]);
    expect(lignes(null)).toEqual([]);
  });

  test("le dernier jour complet : la veille du premier incomplet, jamais après la fin demandée", () => {
    expect(dernierJourComplet({ metadata: { firstIncompleteDate: "2026-12-06" } }, "2026-12-07")).toBe("2026-12-05");
    expect(dernierJourComplet({ metadata: { firstIncompleteDate: "2026-12-09" } }, "2026-12-07")).toBe("2026-12-07");
    expect(dernierJourComplet({ metadata: { firstIncompleteDate: "demain" } }, "2026-12-07")).toBe("2026-12-07");
    expect(dernierJourComplet({}, "2026-12-07")).toBe("2026-12-07");
    expect(dernierJourComplet(null, "2026-12-07")).toBe("2026-12-07");
  });

  test("les jours complets seuls, avec les recherches qui nomment la boutique (aucune : zéro ; inconnues : rien)", () => {
    const total = [
      { cle: "2026-12-04", clics: 3, apparitions: 40, ctr: 0.075, position: 8 },
      { cle: "2026-12-05", clics: 5, apparitions: 60, ctr: null, position: null },
      { cle: "2026-12-06", clics: 9, apparitions: 90, ctr: 0.1, position: 7 },
    ];
    const nom = [{ cle: "2026-12-04", clics: 2, apparitions: 5, ctr: 0.4, position: 1.2 }];
    expect(joursDuReleve(total, nom, "2026-12-05")).toEqual([
      { jour: "2026-12-04", clics: 3, apparitions: 40, ctr: 0.075, position: 8, nom_clics: 2, nom_apparitions: 5, nom_position: 1.2 },
      { jour: "2026-12-05", clics: 5, apparitions: 60, ctr: null, position: null, nom_clics: 0, nom_apparitions: 0, nom_position: null },
    ]);
    expect(joursDuReleve(total.slice(0, 1), null, "2026-12-05")[0]).toMatchObject({ nom_clics: null, nom_apparitions: null, nom_position: null });
  });

  test("les plans du site : lus, soumis, erreurs, pages données (les adresses web seules)", () => {
    expect(lirePlans({ sitemap: [
      { path: "https://maymar.tn/sitemap.xml", lastSubmitted: "2026-11-20T10:00:00Z", lastDownloaded: "pas une date", isPending: true, isSitemapsIndex: true,
        errors: "2", warnings: "x", contents: [{ type: "web", submitted: "42" }, { type: "image", submitted: "80" }, null, { type: "web", submitted: "3" }] },
      { path: "https://maymar.tn/autre.xml" }, { path: 3 }, null,
    ] })).toEqual([
      { adresse: "https://maymar.tn/sitemap.xml", soumis_le: "2026-11-20T10:00:00Z", lu_le: null, en_attente: true, index_de_plans: true,
        erreurs: 2, avertissements: 0, soumises: 45 },
      { adresse: "https://maymar.tn/autre.xml", soumis_le: null, lu_le: null, en_attente: false, index_de_plans: false, erreurs: 0, avertissements: 0, soumises: null },
    ]);
    expect(lirePlans({})).toEqual([]);
    expect(lirePlans(null)).toEqual([]);
  });

  test("l'indexation d'une page, telle que Google la dit ; rien de dit : rien", () => {
    expect(lireInspection({ inspectionResult: { indexStatusResult: { verdict: "PASS", coverageState: "Envoyée et indexée", indexingState: "INDEXING_ALLOWED",
      robotsTxtState: "ALLOWED", pageFetchState: "SUCCESSFUL", lastCrawlTime: "2026-12-01T09:00:00Z", googleCanonical: "https://maymar.tn/" } } }, "https://maymar.tn/", "accueil", null))
      .toEqual({ adresse: "https://maymar.tn/", genre: "accueil", nom: null, verdict: "PASS", couverture: "Envoyée et indexée", indexation: "INDEXING_ALLOWED",
        robots: "ALLOWED", exploration: "SUCCESSFUL", explore_le: "2026-12-01T09:00:00Z", canonique_google: "https://maymar.tn/" });
    expect(lireInspection(null, "https://maymar.tn/produit/x", "fiche", "X")).toEqual({ adresse: "https://maymar.tn/produit/x", genre: "fiche", nom: "X",
      verdict: null, couverture: null, indexation: null, robots: null, exploration: null, explore_le: null, canonique_google: null });
  });
});

/* ---- Le relevé d'une boutique ------------------------------------------------- */

const MAYMAR = {
  id: "b-maymar", slug: "maymar", nom: " Maymar ", hote: "maymar.tn", propriete_forcee: null, propriete: null, dernier_jour: null,
  fiches: [{ slug: "valise-cabine", nom: "Valise cabine" }, { slug: "sac été", nom: null }, { slug: "c", nom: "C" }, { slug: "d", nom: "D" }],
};
const SITES = [{ siteUrl: "sc-domain:maymar.tn", permissionLevel: "siteRestrictedUser" }];
const MAINTENANT = Date.UTC(2026, 11, 8, 20);

describe("releverBoutique — ce que Google voit d'une boutique", () => {
  test("introuvable : aucune propriété ouverte, rien n'est demandé à Google", async () => {
    expect(await releverBoutique({ ...MAYMAR, hote: "autre.tn" }, "j", SITES, MAINTENANT)).toEqual({
      etat: "introuvable", propriete: null,
      detail: "Aucune propriété Search Console de autre.tn n'est ouverte au compte de SkanEcom (cherchées : sc-domain:autre.tn, https://autre.tn/, http://autre.tn/).",
    });
    expect(appels).toHaveLength(0);
  });

  test("tout relevé : les jours complets, le nom, les recherches, les pages, les plans, l'indexation", async () => {
    const r = await releverBoutique(MAYMAR, "ya29.essai", SITES, MAINTENANT);
    const fin = jour(1);
    expect(r).toMatchObject({ etat: "reliee", propriete: "sc-domain:maymar.tn", permission: "siteRestrictedUser", detail: null, au: jour(2), du: decaleJour(jour(2), -27),
      historique_depuis: decaleJour(fin, -480) });
    expect(r.jours).toEqual([3, 2].map((i) => ({ jour: jour(i), clics: 4, apparitions: 40, ctr: 0.1, position: 8.5, nom_clics: 1, nom_apparitions: 5, nom_position: 1.2 })));
    expect(r.recherches).toEqual([{ cle: "maymar", clics: 7, apparitions: 30, ctr: 0.23, position: 1.4 }]);
    expect(r.pages?.[0].cle).toBe("https://maymar.tn/");
    expect(r.plans?.[0]).toMatchObject({ adresse: "https://maymar.tn/sitemap.xml", soumises: 42, avertissements: 1 });
    expect(r.inspections?.map((i) => [i.genre, i.adresse, i.nom, i.verdict])).toEqual([
      ["accueil", "https://maymar.tn/", null, "PASS"],
      ["fiche", "https://maymar.tn/produit/valise-cabine", "Valise cabine", "NEUTRAL"],
      ["fiche", "https://maymar.tn/produit/sac%20%C3%A9t%C3%A9", null, "NEUTRAL"],
      ["fiche", "https://maymar.tn/produit/c", "C", "NEUTRAL"],
    ]);
    // Les demandes, comme Google les attend.
    const site = `${GOOGLE}/webmasters/v3/sites/sc-domain%3Amaymar.tn`;
    const requetes = appels.filter((a) => a.url === `${site}/searchAnalytics/query`).map((a) => a.corps as Record<string, unknown>);
    expect(requetes[0]).toEqual({ startDate: decaleJour(fin, -480), endDate: fin, dimensions: ["date"], dataState: "all", rowLimit: 1000 });
    expect(requetes[1]).toMatchObject({ dimensionFilterGroups: [{ groupType: "and", filters: [{ dimension: "query", operator: "contains", expression: "maymar" }] }] });
    expect(requetes.slice(2)).toEqual([
      { startDate: decaleJour(jour(2), -27), endDate: jour(2), rowLimit: 25, dimensions: ["query"] },
      { startDate: decaleJour(jour(2), -27), endDate: jour(2), rowLimit: 25, dimensions: ["page"] },
    ]);
    expect(appels.find((a) => a.url.endsWith(":inspect"))?.corps).toEqual({ inspectionUrl: "https://maymar.tn/", siteUrl: "sc-domain:maymar.tn", languageCode: "fr" });
    expect(appels.every((a) => a.jeton === "Bearer ya29.essai")).toBe(true);
  });

  test("déjà relevée : on reprend quatre jours avant le dernier connu (Google les complète)", async () => {
    await releverBoutique({ ...MAYMAR, dernier_jour: jour(5) }, "j", SITES, MAINTENANT);
    expect((appels[0].corps as { startDate: string }).startDate).toBe(jour(9));
    oublierJeton();
    appels = [];
    await releverBoutique({ ...MAYMAR, dernier_jour: "2020-01-01" }, "j", SITES, MAINTENANT);
    expect((appels[0].corps as { startDate: string }).startDate).toBe(decaleJour(jour(1), -480));
  });

  test("une propriété « adresse » : les pages sont les siennes", async () => {
    await releverBoutique({ ...MAYMAR, propriete_forcee: "https://www.maymar.tn/" }, "j", [{ siteUrl: "https://www.maymar.tn/", permissionLevel: "siteOwner" }], MAINTENANT);
    expect(appels.filter((a) => a.url.endsWith(":inspect")).map((a) => (a.corps as { inspectionUrl: string }).inspectionUrl)[0]).toBe("https://www.maymar.tn/");
  });

  test("les chiffres refusés : un relevé en erreur, dit en clair", async () => {
    repond = (a) => (a.url.endsWith("/searchAnalytics/query") ? Response.json({ error: { message: "Forbidden" } }, { status: 403 }) : googleParDefaut(a));
    expect(await releverBoutique(MAYMAR, "j", SITES, MAINTENANT)).toEqual({
      etat: "erreur", propriete: "sc-domain:maymar.tn", permission: "siteRestrictedUser",
      detail: "Les chiffres de sc-domain:maymar.tn ne se lisent pas : accès refusé par Google (HTTP 403 : Forbidden)",
    });
  });

  test("une partie qui ne se lit pas garde son dernier relevé, et se dit", async () => {
    repond = (a) => {
      const c = a.corps as { dimensionFilterGroups?: unknown; dimensions?: string[] } | null;
      if (c?.dimensionFilterGroups || c?.dimensions?.[0] === "page" || a.url.endsWith("/sitemaps") || a.url.endsWith(":inspect")) return new Response("", { status: 500 });
      return googleParDefaut(a);
    };
    const r = await releverBoutique(MAYMAR, "j", SITES, MAINTENANT);
    expect(r.etat).toBe("reliee");
    expect(r.detail).toBe("Relevé incomplet : la position sur le nom, les recherches et les pages, les plans du site, l'indexation (de nouveau demain).");
    expect(r.jours?.[0]).toMatchObject({ clics: 4, nom_clics: null, nom_apparitions: null });
    expect(r).not.toHaveProperty("recherches");
    expect(r).not.toHaveProperty("pages");
    expect(r).not.toHaveProperty("plans");
    expect(r).not.toHaveProperty("inspections");
  });
});

/* ---- Le tour de la tâche de fond ----------------------------------------------- */

describe("releverMaintenant — une boutique, à la demande", () => {
  const due = { ...MAYMAR, id: "b1", nom: "Maymar", hote: "maymar.tn" };
  let prise: { data: unknown; error: { message: string; hint?: string } | null };
  let note: { data: unknown; error: { message: string } | null };
  beforeEach(() => {
    process.env.GOOGLE_SEARCH_CONSOLE_COMPTE = JSON_COMPTE;
    prise = { data: due, error: null };
    note = { data: null, error: null };
    repondRpc = (nom) => (nom === "search_console_prendre_une" ? prise : nom === "search_console_noter" ? note : { data: null, error: null });
  });
  const noms = () => rpcs.map((r) => r.nom);

  test("sans compte de service, ou sur un environnement d'essai : rien ne part, et on le dit", async () => {
    delete process.env.GOOGLE_SEARCH_CONSOLE_COMPTE;
    expect(await releverMaintenant("b1")).toEqual({ ok: false, message: "SkanEcom n'a pas encore branché son accès à Google Search Console." });
    process.env.GOOGLE_SEARCH_CONSOLE_COMPTE = JSON_COMPTE;
    process.env.NEXT_PUBLIC_SANS_INDEX = "1";
    expect((await releverMaintenant("b1")).message).toContain("environnement d'essai");
    delete process.env.NEXT_PUBLIC_SANS_INDEX;
    expect(rpcs).toHaveLength(0);
  });
  test("trop tôt, ou pas référencée : la phrase de la base ; une autre panne : une phrase simple", async () => {
    prise = { data: null, error: { message: "Le relevé vient d'être fait : on peut le refaire dans 12 min", hint: "attente" } };
    expect(await releverMaintenant("b1")).toEqual({ ok: false, message: "Le relevé vient d'être fait : on peut le refaire dans 12 min." });
    prise = { data: null, error: { message: "connexion perdue" } };
    expect((await releverMaintenant("b1")).message).toBe("Le relevé n'a pas pu commencer : réessayez dans un instant.");
    expect(appels).toHaveLength(0);
  });
  test("relevée : notée, et la propriété dite", async () => {
    const r = await releverMaintenant("b1");
    expect(r.ok).toBe(true);
    expect(r.message).toStartWith("Relevé fait dans la propriété ");
    expect(noms()).toEqual(["search_console_prendre_une", "search_console_noter"]);
  });
  test("aucune propriété ouverte : notée introuvable, et la raison dite", async () => {
    prise = { data: { ...due, hote: "autre-boutique.tn" }, error: null };
    const r = await releverMaintenant("b1");
    expect(r.ok).toBe(false);
    expect((rpcs.at(-1)!.args as { p_releve: { etat: string } }).p_releve.etat).toBe("introuvable");
    expect(r.message.length).toBeGreaterThan(20);
  });
  test("un relevé qui ne s'enregistre pas se dit", async () => {
    note = { data: null, error: { message: "refusé" } };
    expect((await releverMaintenant("b1")).message).toContain("ne s'est pas enregistré");
  });
  test("Google refuse le compte : une erreur notée, jamais une exception", async () => {
    repond = () => Response.json({ error: "invalid_grant", error_description: "Compte supprimé" }, { status: 400 });
    oublierJeton();
    const r = await releverMaintenant("b1");
    expect(r.ok).toBe(false);
    expect((rpcs.at(-1)!.args as { p_releve: { etat: string } }).p_releve.etat).toBe("erreur");
  });
});

describe("tourSearchConsole — un tour", () => {
  const due = (id: string, hote = "maymar.tn") => ({ ...MAYMAR, id, nom: `Boutique ${id}`, hote });
  let file: unknown[][] = [];
  beforeEach(() => {
    process.env.GOOGLE_SEARCH_CONSOLE_COMPTE = JSON_COMPTE;
    file = [];
    repondRpc = (nom) => {
      if (nom === "search_console_prendre") return { data: file.shift() ?? [], error: null };
      if (nom === "search_console_rapports_dus") return { data: [], error: null };
      return { data: null, error: null };
    };
  });
  const notes = () => rpcs.filter((r) => r.nom === "search_console_noter").map((r) => r.args as { p_boutique_id: string; p_releve: { etat: string } });

  test("sans compte de service : rien ne part, rien ne se note", async () => {
    delete process.env.GOOGLE_SEARCH_CONSOLE_COMPTE;
    expect(await tourSearchConsole(Date.now() + 10_000)).toEqual({ faits: 0, echecs: 0, raison: null });
    process.env.GOOGLE_SEARCH_CONSOLE_COMPTE = "aucun";
    expect(await tourSearchConsole(Date.now() + 10_000)).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(rpcs).toHaveLength(0);
    expect(appels).toHaveLength(0);
  });

  test("un environnement d'essai tout entier (NEXT_PUBLIC_SANS_INDEX) : rien", async () => {
    process.env.NEXT_PUBLIC_SANS_INDEX = "1";
    expect(await tourSearchConsole(Date.now() + 10_000)).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(rpcs).toHaveLength(0);
  });

  test("rien de dû : ni jeton ni propriétés demandés à Google ; puis les rapports", async () => {
    expect(await tourSearchConsole(Date.now() + 10_000)).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(rpcs.map((r) => r.nom)).toEqual(["search_console_prendre", "search_console_rapports_dus"]);
    expect(rpcs[0].args).toEqual({ p_limite: 1 });
    expect(appels).toHaveLength(0);
  });

  test("le temps est écoulé : rien n'est pris", async () => {
    file = [[due("a")]];
    await tourSearchConsole(Date.now() - 1);
    expect(rpcs.map((r) => r.nom)).toEqual(["search_console_rapports_dus"]);
  });

  test("relevée, introuvable, en erreur : chacune notée ; un jeton et une liste de propriétés pour tout le tour", async () => {
    file = [[due("a")], [due("b", "autre.tn")], [due("c")]];
    let n = 0;
    repond = (a) => (a.url.endsWith("/searchAnalytics/query") && (a.corps as { dimensions?: string[] }).dimensions?.[0] === "date" && ++n > 2
      ? new Response("", { status: 503 }) : googleParDefaut(a));
    const b = await tourSearchConsole(Date.now() + 10_000);
    expect(b).toEqual({ faits: 1, echecs: 1, raison: "Boutique c : Les chiffres de sc-domain:maymar.tn ne se lisent pas : Google ne répond pas (HTTP 503)" });
    expect(notes().map((x) => [x.p_boutique_id, x.p_releve.etat])).toEqual([["a", "reliee"], ["b", "introuvable"], ["c", "erreur"]]);
    expect(appels.filter((a) => a.url.endsWith("/token"))).toHaveLength(1);
    expect(appels.filter((a) => a.url.endsWith("/webmasters/v3/sites"))).toHaveLength(1);
  });

  test("quatre boutiques au plus par tour : le reste attend l'heure suivante", async () => {
    file = [[due("a")], [due("b")], [due("c")], [due("d")], [due("e")]];
    expect((await tourSearchConsole(Date.now() + 10_000)).faits).toBe(sc.PAR_TOUR);
    expect(sc.PAR_TOUR).toBe(4);
    expect(file).toHaveLength(1);
  });

  test("un relevé qui ne s'enregistre pas compte en échec", async () => {
    file = [[due("a")]];
    const repondre = repondRpc;
    repondRpc = (nom, args) => (nom === "search_console_noter" ? { data: null, error: { message: "base injoignable" } } : repondre(nom, args));
    expect(await tourSearchConsole(Date.now() + 10_000)).toEqual({ faits: 0, echecs: 1, raison: "Boutique a : le relevé ne s'enregistre pas (base injoignable)" });
  });

  test("un relevé qui lève devient une erreur notée, le tour continue", async () => {
    file = [[{ ...due("a"), propriete: "sc-domain:maymar.tn", fiches: [{ slug: "\uD800", nom: "x" }] }], [due("b")]];
    const b = await tourSearchConsole(Date.now() + 10_000);
    // (le message est celui du moteur JavaScript : « URI malformed » dans un Worker)
    expect(notes()[0].p_releve).toEqual({ etat: "erreur", propriete: "sc-domain:maymar.tn", detail: expect.any(String) });
    expect(b.faits).toBe(1);
    expect(b.echecs).toBe(1);
  });

  test("la file illisible, ou Google qui refuse le compte : le tour lève (noté en échec, avec la raison)", async () => {
    repondRpc = () => ({ data: null, error: { message: "permission denied" } });
    await expect(tourSearchConsole(Date.now() + 10_000)).rejects.toThrow("La file des relevés ne se lit pas : permission denied");
    repondRpc = (nom) => ({ data: nom === "search_console_prendre" ? [due("a")] : [], error: null });
    repond = () => Response.json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, { status: 400 });
    await expect(tourSearchConsole(Date.now() + 10_000)).rejects.toThrow("Google refuse le compte de service");
  });

  test("les rapports mensuels : leurs échecs s'ajoutent, leur raison aussi si le relevé n'en a pas", async () => {
    repondRpc = (nom) => (nom === "search_console_rapports_dus" ? { data: null, error: { message: "base injoignable" } } : { data: [], error: null });
    expect(await tourSearchConsole(Date.now() + 10_000)).toEqual({ faits: 0, echecs: 1, raison: "Les rapports mensuels ne se lisent pas : base injoignable" });
  });
});
