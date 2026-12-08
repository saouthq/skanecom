import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { CHEMIN_CLE, cleIndexNow, MAX_ADRESSES, POINT_INDEXNOW, refusIndexNow, tourIndexNow } from "@/lib/indexnow";

/* IndexNow (lib/indexnow.ts) : chaque heure, les pages changées des boutiques
   qui se référencent sont annoncées à Bing et aux autres moteurs du
   protocole ; 200 ou 202, c'est fait ; le reste, un échec noté, la boutique
   réessayée au tour suivant. La base et IndexNow sont un faux `fetch` : la
   vraie API n'est jamais appelée. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SANS_INDEX"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
const BASE = "http://base-essai.invalid";
const SECRET = "cle-service-de-test";

afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

/** Le HMAC-SHA-256 attendu, calculé à part. */
async function hmac(secret: string, message: string): Promise<string> {
  const cle = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(message))).toString("hex");
}

type Due = { boutique: string; hote: string; demonstration: boolean; pages: number };
type Rpc = { fn: string; args: Record<string, unknown> };
type Envoi = { url: string; entetes: Headers; corps: { host: string; key: string; keyLocation: string; urlList: string[] } };

let rpcs: Rpc[] = [];
let envois: Envoi[] = [];
let dues: Due[] | null = [];
let pages: Record<string, string[]> = {};
let reponse: (hote: string) => Response | Promise<Response> = () => new Response(null, { status: 200 });
let erreurs: Partial<Record<"indexnow_dues" | "indexnow_pages" | "indexnow_noter", string>> = {};
const LU_LE = "2026-12-08T10:00:00.123456+00:00";

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = SECRET;
  delete process.env.NEXT_PUBLIC_SANS_INDEX;
  rpcs = [];
  envois = [];
  dues = [];
  pages = {};
  erreurs = {};
  reponse = () => new Response(null, { status: 200 });
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const adresse = String(url);
    if (adresse === POINT_INDEXNOW) {
      const corps = JSON.parse(String(init?.body));
      envois.push({ url: adresse, entetes: new Headers(init?.headers), corps });
      return reponse(corps.host);
    }
    const fn = adresse.replace(`${BASE}/rest/v1/rpc/`, "") as keyof typeof erreurs;
    const args = JSON.parse(String(init?.body ?? "{}"));
    rpcs.push({ fn, args });
    if (erreurs[fn]) return Response.json({ code: "P0001", message: erreurs[fn], details: null, hint: null }, { status: 400 });
    if (fn === "indexnow_dues") return dues === null ? new Response(null, { status: 204 }) : Response.json(dues);
    if (fn === "indexnow_pages") return Response.json({ chemins: pages[args.p_boutique_id as string] ?? [], lu_le: LU_LE });
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
});

const due = (boutique: string, hote: string, extra: Partial<Due> = {}): Due => ({ boutique, hote, demonstration: false, pages: (pages[boutique] ?? []).length, ...extra });
const noters = () => rpcs.filter((r) => r.fn === "indexnow_noter").map((r) => r.args);
const dans = (ms: number) => Date.now() + ms;

/* ---- La clé ------------------------------------------------------------------ */

describe("cleIndexNow : la clé d'une boutique, dérivée d'un secret du serveur", () => {
  test("32 caractères hexadécimaux : le début du HMAC-SHA-256 de « indexnow:<boutique> »", async () => {
    const cle = await cleIndexNow("b-maymar");
    expect(cle).toMatch(/^[0-9a-f]{32}$/);
    expect(cle).toBe((await hmac(SECRET, "indexnow:b-maymar")).slice(0, 32));
  });

  test("la même à chaque fois pour une boutique ; une autre pour une autre boutique", async () => {
    expect(await cleIndexNow("b-maymar")).toBe(await cleIndexNow("b-maymar"));
    expect(await cleIndexNow("b-maymar")).not.toBe(await cleIndexNow("b-comptoir"));
  });

  test("une autre clé de serveur, une autre clé : personne ne la devine sans le secret", async () => {
    const a = await cleIndexNow("b-maymar");
    process.env.SUPABASE_SERVICE_ROLE_KEY = "un-autre-secret";
    expect(await cleIndexNow("b-maymar")).not.toBe(a);
  });

  test("sans secret : aucune clé", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(await cleIndexNow("b-maymar")).toBeNull();
  });
});

describe("refusIndexNow : ce que veut dire un refus (pour la console)", () => {
  test("les codes du protocole, dits en clair ; un autre code, tel quel", () => {
    expect(refusIndexNow(400)).toBe("requête refusée (format)");
    expect(refusIndexNow(403)).toBe("clé refusée : son fichier n'a pas été lu sur le domaine");
    expect(refusIndexNow(422)).toBe("adresses hors du domaine, ou clé non conforme");
    expect(refusIndexNow(429)).toBe("trop de demandes");
    expect(refusIndexNow(503)).toBe("réponse 503");
  });
});

/* ---- Le tour de l'heure -------------------------------------------------------- */

describe("tourIndexNow — rien à annoncer", () => {
  test("aucune boutique due : un bilan à zéro, rien envoyé", async () => {
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(rpcs).toEqual([{ fn: "indexnow_dues", args: { p_limite: 50 } }]);
    expect(envois).toEqual([]);
  });

  test("une réponse vide de la base : rien non plus", async () => {
    dues = null;
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 0, echecs: 0, raison: null });
  });

  test("une boutique sans adresse à sa lecture (déjà annoncées) : rien envoyé, rien noté", async () => {
    dues = [due("b1", "maymar.tn", { pages: 1 })];
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(envois).toEqual([]);
    expect(noters()).toEqual([]);
  });
});

describe("tourIndexNow — l'annonce", () => {
  test("les adresses de la boutique, sur son domaine, avec sa clé et l'adresse de la clé (keyLocation), en JSON", async () => {
    pages = { b1: ["/produit/valise-cabine-55", "/categorie/valises", "/a-propos"] };
    dues = [due("b1", "maymar.tn")];
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 3, echecs: 0, raison: null });
    expect(envois).toHaveLength(1);
    expect(envois[0].entetes.get("content-type")).toBe("application/json; charset=utf-8");
    expect(envois[0].corps).toEqual({
      host: "maymar.tn",
      key: (await cleIndexNow("b1"))!,
      keyLocation: `https://maymar.tn${CHEMIN_CLE}`,
      urlList: ["https://maymar.tn/produit/valise-cabine-55", "https://maymar.tn/categorie/valises", "https://maymar.tn/a-propos"],
    });
    expect(envois[0].corps.keyLocation).toBe("https://maymar.tn/indexnow.txt");
  });

  test("10 000 adresses au plus par boutique et par tour (la limite d'IndexNow) : demandées ainsi à la base", async () => {
    pages = { b1: ["/"] };
    dues = [due("b1", "maymar.tn")];
    await tourIndexNow(dans(20_000));
    expect(rpcs.find((r) => r.fn === "indexnow_pages")?.args).toEqual({ p_boutique_id: "b1", p_limite: MAX_ADRESSES });
    expect(MAX_ADRESSES).toBe(10_000);
  });

  test("200 : c'est fait — noté réussi, avec les adresses envoyées et l'instant de leur lecture", async () => {
    pages = { b1: ["/produit/a", "/produit/b"] };
    dues = [due("b1", "maymar.tn")];
    await tourIndexNow(dans(20_000));
    expect(noters()).toEqual([{ p_boutique_id: "b1", p_chemins: ["/produit/a", "/produit/b"], p_lu_le: LU_LE, p_ok: true, p_erreur: null }]);
  });

  test("202 (reçue, la clé sera vérifiée) : c'est fait aussi", async () => {
    pages = { b1: ["/produit/a"] };
    dues = [due("b1", "maymar.tn")];
    reponse = () => new Response(null, { status: 202 });
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 1, echecs: 0, raison: null });
    expect(noters()[0]).toMatchObject({ p_ok: true });
  });

  test("toute autre réponse : un échec noté avec sa raison, les adresses gardées pour le tour suivant", async () => {
    pages = { b1: ["/produit/a", "/produit/b"] };
    dues = [due("b1", "maymar.tn")];
    reponse = () => new Response("Forbidden", { status: 403 });
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 0, echecs: 2, raison: "maymar.tn : clé refusée : son fichier n'a pas été lu sur le domaine" });
    expect(noters()).toEqual([{
      p_boutique_id: "b1", p_chemins: ["/produit/a", "/produit/b"], p_lu_le: LU_LE, p_ok: false,
      p_erreur: "maymar.tn : clé refusée : son fichier n'a pas été lu sur le domaine",
    }]);
  });

  test("IndexNow injoignable : un échec noté, le tour continue", async () => {
    pages = { b1: ["/produit/a"], b2: ["/produit/z"] };
    dues = [due("b1", "maymar.tn"), due("b2", "comptoir.tn")];
    reponse = (hote) => {
      if (hote === "maymar.tn") throw new Error("connexion refusée");
      return new Response(null, { status: 200 });
    };
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 1, echecs: 1, raison: "maymar.tn : IndexNow injoignable (connexion refusée)" });
    expect(noters().map((n) => [n.p_boutique_id, n.p_ok])).toEqual([["b1", false], ["b2", true]]);
  });

  test("plusieurs boutiques : chacune sur son domaine, sa clé à elle, notée à part ; la raison est celle du dernier échec", async () => {
    pages = { b1: ["/produit/a", "/produit/b"], b2: ["/produit/z"], b3: ["/x"] };
    dues = [due("b1", "maymar.tn"), due("b2", "comptoir.tn"), due("b3", "www.dar-alia.tn")];
    reponse = (hote) => new Response(null, { status: hote === "comptoir.tn" ? 429 : 200 });
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 3, echecs: 1, raison: "comptoir.tn : trop de demandes" });
    expect(envois.map((e) => e.corps.host)).toEqual(["maymar.tn", "comptoir.tn", "www.dar-alia.tn"]);
    expect(new Set(envois.map((e) => e.corps.key)).size).toBe(3);
    expect(envois[2].corps.urlList).toEqual(["https://www.dar-alia.tn/x"]);
  });
});

describe("tourIndexNow — seulement les boutiques qui se référencent (lib/seo.ts)", () => {
  test("un environnement d'essai (NEXT_PUBLIC_SANS_INDEX=1) ne prévient personne", async () => {
    pages = { b1: ["/produit/a"] };
    dues = [due("b1", "maymar.tn")];
    process.env.NEXT_PUBLIC_SANS_INDEX = "1";
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(envois).toEqual([]);
    expect(rpcs.map((r) => r.fn)).toEqual(["indexnow_dues"]);
  });

  test("jamais une démonstration, jamais workers.dev : passées, les autres annoncées", async () => {
    pages = { demo: ["/produit/a"], apercu: ["/produit/b"], b1: ["/produit/c"] };
    dues = [due("demo", "mode.tn", { demonstration: true }), due("apercu", "dar-alia.exemple.workers.dev"), due("b1", "maymar.tn")];
    expect(await tourIndexNow(dans(20_000))).toEqual({ faits: 1, echecs: 0, raison: null });
    expect(envois.map((e) => e.corps.host)).toEqual(["maymar.tn"]);
  });
});

describe("tourIndexNow — le temps et les pannes", () => {
  test("le temps du tour écoulé : le reste part au tour suivant, sans rien envoyer", async () => {
    pages = { b1: ["/produit/a"] };
    dues = [due("b1", "maymar.tn")];
    expect(await tourIndexNow(dans(1000))).toEqual({ faits: 0, echecs: 0, raison: "Le temps du tour est écoulé : le reste part au tour suivant." });
    expect(envois).toEqual([]);
  });

  test("la base illisible (boutiques dues, adresses, résultat) : le tour lève, il sera noté cassé", async () => {
    erreurs = { indexnow_dues: "base injoignable" };
    await expect(tourIndexNow(dans(20_000))).rejects.toThrow("IndexNow : base injoignable");
    pages = { b1: ["/produit/a"] };
    dues = [due("b1", "maymar.tn")];
    erreurs = { indexnow_pages: "lecture refusée" };
    await expect(tourIndexNow(dans(20_000))).rejects.toThrow("IndexNow : lecture refusée");
    erreurs = { indexnow_noter: "écriture refusée" };
    await expect(tourIndexNow(dans(20_000))).rejects.toThrow("IndexNow : écriture refusée");
  });

  test("sans clé de service : le tour lève (il ne peut rien lire)", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await expect(tourIndexNow(dans(20_000))).rejects.toThrow("SUPABASE_SERVICE_ROLE_KEY");
  });
});
