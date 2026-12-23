import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";

/* L'instantané embarqué au déploiement (src/annuaire.genere.json) est vide
   dans le dépôt : il est remplacé ici, le temps de ce fichier, par un petit
   annuaire, avant d'importer le module (il le lit à l'import). La base est
   un faux `fetch` ; l'heure est réglée par setSystemTime. La mémoire du
   module dure tout le fichier : chaque test prend ses propres domaines. */

const RACINE = new URL("../../src/", import.meta.url).pathname;
const vraisAnnuaire = JSON.parse(await Bun.file(`${RACINE}annuaire.genere.json`).text());
const vraisPrincipaux = JSON.parse(await Bun.file(`${RACINE}principaux.genere.json`).text());

mock.module("@/annuaire.genere.json", () => ({
  default: { "maymar.tn": "maymar", "www.maymar.tn": "maymar", "dar-alia.skanecom.workers.dev": "dar-alia", "selma.tn": "selma", "triphase.tn": "triphase", "atlas.tn": "atlas", "panne.tn": "panne", "lent.tn": "lent" },
}));
mock.module("@/principaux.genere.json", () => ({ default: { maymar: "maymar.tn", selma: "selma.tn", panne: "panne.tn" } }));

/* Une instance À SOI du module (l'adresse du fichier suivie d'une question) :
   « @/lib/annuaire » a pu être chargé avant ce fichier, dans le même processus,
   avec l'instantané vide du dépôt (par un module qui l'importe), ou rester
   simulé par un autre fichier (mock.module est global au processus) ; il ne
   relirait pas l'instantané simulé ci-dessus. */
const { hoteDe, plusOuverte, resoudre } = (await import(`${RACINE}lib/annuaire.ts?instantane-simule`)) as typeof import("@/lib/annuaire");

/* ---- La base simulée -------------------------------------------------------- */

type Fonction = "resoudre_domaine" | "etat_boutique";
type Appel = { fonction: Fonction; url: string; corps: Record<string, string>; entetes: Record<string, string>; methode: string };
const appels: Appel[] = [];
let base: (fonction: Fonction, corps: Record<string, string>, rang: number) => Response | Error = () => json([]);

const json = (lignes: unknown, statut = 200) => new Response(JSON.stringify(lignes), { status: statut, headers: { "content-type": "application/json" } });
const delaiDepasse = () => new DOMException("The operation timed out.", "TimeoutError");
const coupee = () => new DOMException("This operation was aborted", "AbortError");
const active = (slug: string, hote_principal?: string | null) => ({ slug, nom: slug, statut: "active", ...(hote_principal !== undefined ? { hote_principal } : {}) });

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchOriginal = globalThis.fetch;
const T0 = Date.parse("2026-12-05T10:00:00.000Z");
const a = (ms: number) => setSystemTime(new Date(T0 + ms));
const compte = (hote: string) => appels.filter((x) => x.corps.p_hote === hote || x.corps.p_slug === hote).length;

beforeAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "cle-anon-de-test";
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const fonction = String(url).split("/rpc/")[1] as Fonction;
    const corps = JSON.parse(String(init?.body));
    appels.push({ fonction, url: String(url), corps, entetes: init?.headers as Record<string, string>, methode: init?.method ?? "GET" });
    const r = base(fonction, corps, appels.filter((x) => x.fonction === fonction && JSON.stringify(x.corps) === JSON.stringify(corps)).length);
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = fetchOriginal;
  setSystemTime();
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
  mock.module("@/annuaire.genere.json", () => ({ default: vraisAnnuaire }));
  mock.module("@/principaux.genere.json", () => ({ default: vraisPrincipaux }));
});
beforeEach(() => {
  appels.length = 0;
  base = () => json([]);
  a(0);
});
afterEach(() => {
  setSystemTime();
});

/* ---- hoteDe ------------------------------------------------------------------ */

describe("hoteDe — le domaine d'une requête", () => {
  test("en minuscules", () => {
    expect(hoteDe("Maymar.TN")).toBe("maymar.tn");
  });

  test("sans port", () => {
    expect(hoteDe("maymar.tn:8443")).toBe("maymar.tn");
    expect(hoteDe("localhost:3000")).toBe("localhost");
  });

  test("sans point final (un domaine pleinement qualifié)", () => {
    expect(hoteDe("maymar.tn.")).toBe("maymar.tn");
    expect(hoteDe("maymar.tn.:443")).toBe("maymar.tn");
  });

  test("sans espaces autour", () => {
    expect(hoteDe("  www.maymar.tn  ")).toBe("www.maymar.tn");
  });

  test("pas d'en-tête : un domaine vide", () => {
    expect(hoteDe(null)).toBe("");
    expect(hoteDe("")).toBe("");
  });

  test("relu deux fois, le domaine ne change plus", () => {
    const h = hoteDe(" Boutique.TN.:80 ");
    expect(hoteDe(h)).toBe(h);
  });
});

/* ---- resoudre : un domaine que l'instantané ne connaît pas -------------------- */

describe("resoudre — un domaine ajouté depuis le déploiement (la base répond)", () => {
  test("une boutique ouverte, avec son domaine principal", async () => {
    base = () => json([active("nouvelle", "nouvelle-boutique.tn")]);
    expect(await resoudre("www.nouvelle-boutique.tn")).toEqual({ etat: "boutique", slug: "nouvelle", principal: "nouvelle-boutique.tn" });
  });

  test("la question part à resoudre_domaine, en POST, avec la clé publique", async () => {
    base = () => json([active("x")]);
    await resoudre("question.tn");
    expect(appels).toHaveLength(1);
    expect(appels[0]).toEqual({
      fonction: "resoudre_domaine", url: "http://127.0.0.1:54321/rest/v1/rpc/resoudre_domaine", methode: "POST", corps: { p_hote: "question.tn" },
      entetes: { apikey: "cle-anon-de-test", authorization: "Bearer cle-anon-de-test", "content-type": "application/json" },
    });
  });

  test("sans domaine principal connu, la résolution n'en invente pas", async () => {
    base = () => json([active("sans-principal", null)]);
    const r = await resoudre("sans-principal.tn");
    expect(r).toEqual({ etat: "boutique", slug: "sans-principal" });
    expect("principal" in r).toBe(false);
  });

  test("une boutique ouverte est gardée cinq minutes : la base n'est pas redemandée avant", async () => {
    base = () => json([active("cinq")]);
    await resoudre("cinq.tn");
    a(4 * 60_000 + 59_000);
    await resoudre("cinq.tn");
    expect(compte("cinq.tn")).toBe(1);
    a(5 * 60_000 + 1_000);
    await resoudre("cinq.tn");
    expect(compte("cinq.tn")).toBe(2);
  });

  test("un domaine inconnu : « inconnu », redemandé au bout d'une minute", async () => {
    expect(await resoudre("invente.tn")).toEqual({ etat: "inconnu" });
    a(59_000);
    await resoudre("invente.tn");
    expect(compte("invente.tn")).toBe(1);
    a(61_000);
    await resoudre("invente.tn");
    expect(compte("invente.tn")).toBe(2);
  });

  test("une boutique en préparation : « fermée », redemandée au bout de dix secondes pour apparaître dès son ouverture", async () => {
    base = () => json([{ slug: "prepa", nom: "Dar Prépa", statut: "preparation" }]);
    expect(await resoudre("prepa.tn")).toEqual({ etat: "fermee", statut: "preparation", nom: "Dar Prépa", slug: "prepa" });
    a(9_000);
    await resoudre("prepa.tn");
    expect(compte("prepa.tn")).toBe(1);
    base = () => json([active("prepa")]);
    a(11_000);
    expect(await resoudre("prepa.tn")).toEqual({ etat: "boutique", slug: "prepa" });
  });

  test("une base qui refuse (HTTP 500) échoue tout de suite : pas de second essai, « injoignable »", async () => {
    base = () => json({ message: "erreur" }, 500);
    expect(await resoudre("refus.tn")).toEqual({ etat: "injoignable" });
    expect(compte("refus.tn")).toBe(1);
  });

  test("une erreur réseau (pas un délai) n'a pas de second essai", async () => {
    base = () => new TypeError("fetch failed");
    expect(await resoudre("reseau.tn")).toEqual({ etat: "injoignable" });
    expect(compte("reseau.tn")).toBe(1);
  });

  test("une base lente une fois (délai dépassé) a un second essai", async () => {
    base = (_, __, rang) => (rang === 1 ? delaiDepasse() : json([active("lente")]));
    expect(await resoudre("lente.tn")).toEqual({ etat: "boutique", slug: "lente" });
    expect(compte("lente.tn")).toBe(2);
  });

  test("une demande coupée (AbortError) a aussi un second essai", async () => {
    base = (_, __, rang) => (rang === 1 ? coupee() : json([active("coupee")]));
    expect(await resoudre("coupee.tn")).toEqual({ etat: "boutique", slug: "coupee" });
    expect(compte("coupee.tn")).toBe(2);
  });

  test("un seul second essai : deux délais de suite, « injoignable »", async () => {
    base = () => delaiDepasse();
    expect(await resoudre("deux-delais.tn")).toEqual({ etat: "injoignable" });
    expect(compte("deux-delais.tn")).toBe(2);
  });

  test("base injoignable : la dernière réponse connue reste valable, même expirée", async () => {
    base = () => json([active("connue", "connue.tn")]);
    await resoudre("connue.tn");
    base = () => json({}, 503);
    a(10 * 60_000);
    expect(await resoudre("connue.tn")).toEqual({ etat: "boutique", slug: "connue", principal: "connue.tn" });
  });

  test("base injoignable : la réponse de secours n'est pas gardée, chaque page redemande", async () => {
    base = () => json({}, 503);
    await resoudre("toujours-en-panne.tn");
    await resoudre("toujours-en-panne.tn");
    expect(compte("toujours-en-panne.tn")).toBe(2);
  });
});

/* ---- resoudre : un domaine de l'instantané ---------------------------------------- */

describe("resoudre — un domaine de l'instantané (la base dit son état d'aujourd'hui)", () => {
  test("une boutique toujours ouverte : son nom court et son domaine principal de l'instantané", async () => {
    base = () => json([{ slug: "maymar", nom: "Maymar", statut: "active" }]);
    expect(await resoudre("www.maymar.tn")).toEqual({ etat: "boutique", slug: "maymar", principal: "maymar.tn" });
  });

  test("la question part à etat_boutique, par le nom court (les adresses d'aperçu ne sont pas en base)", async () => {
    base = () => json([{ slug: "dar-alia", nom: "Dar Alia", statut: "active" }]);
    const r = await resoudre("dar-alia.skanecom.workers.dev");
    expect(appels.map((x) => [x.fonction, x.corps])).toEqual([["etat_boutique", { p_slug: "dar-alia" }]]);
    expect(appels[0].url).toBe("http://127.0.0.1:54321/rest/v1/rpc/etat_boutique");
    expect(r).toEqual({ etat: "boutique", slug: "dar-alia" });
  });

  test("une boutique suspendue depuis le déploiement : « fermée » (momentanément), plus servie", async () => {
    base = () => json([{ slug: "selma", nom: "Maison Selma", statut: "suspendue" }]);
    expect(await resoudre("selma.tn")).toEqual({ etat: "fermee", statut: "suspendue", nom: "Maison Selma", slug: "selma" });
    a(9_000);
    await resoudre("selma.tn");
    expect(compte("selma")).toBe(1);
    a(11_000);
    await resoudre("selma.tn");
    expect(compte("selma")).toBe(2);
  });

  test("une boutique disparue de la base : « inconnu », redemandée au bout d'une minute", async () => {
    expect(await resoudre("triphase.tn")).toEqual({ etat: "inconnu" });
    a(59_000);
    await resoudre("triphase.tn");
    expect(compte("triphase")).toBe(1);
    a(61_000);
    await resoudre("triphase.tn");
    expect(compte("triphase")).toBe(2);
  });

  test("une boutique ouverte est gardée cinq minutes", async () => {
    base = () => json([{ slug: "atlas", nom: "Atlas", statut: "active" }]);
    await resoudre("atlas.tn");
    a(4 * 60_000);
    await resoudre("atlas.tn");
    expect(compte("atlas")).toBe(1);
    a(5 * 60_000 + 1);
    await resoudre("atlas.tn");
    expect(compte("atlas")).toBe(2);
  });

  test("la base en panne : l'instantané répond (les pages en cache restent joignables), gardé trente secondes", async () => {
    base = () => json({}, 503);
    expect(await resoudre("panne.tn")).toEqual({ etat: "boutique", slug: "panne", principal: "panne.tn" });
    a(29_000);
    await resoudre("panne.tn");
    expect(compte("panne")).toBe(1);
    a(31_000);
    await resoudre("panne.tn");
    expect(compte("panne")).toBe(2);
  });

  test("un délai dépassé sur un domaine de l'instantané : pas de second essai, l'instantané répond", async () => {
    base = () => delaiDepasse();
    expect(await resoudre("lent.tn")).toEqual({ etat: "boutique", slug: "lent" });
    expect(compte("lent")).toBe(1);
  });

  test("une boutique fermée le reste pendant une panne : l'instantané ne la rouvre pas", async () => {
    base = () => json([{ slug: "maymar", nom: "Maymar", statut: "fermee" }]);
    expect((await resoudre("maymar.tn")).etat).toBe("fermee");
    base = () => json({}, 503);
    a(60_000);
    expect(await resoudre("maymar.tn")).toEqual({ etat: "fermee", statut: "fermee", nom: "Maymar", slug: "maymar" });
  });
});

/* ---- plusOuverte : avant de servir « introuvable » -------------------------------- */

describe("plusOuverte — une boutique suspendue depuis la dernière réponse", () => {
  test("suspendue : la base est redemandée, et la page de fermeture suit aussitôt", async () => {
    base = () => json([{ slug: "lac", nom: "Du Lac", statut: "active" }]);
    await resoudre("lac.tn");
    base = () => json([{ slug: "lac", nom: "Du Lac", statut: "suspendue" }]);
    a(60_000);
    expect(await plusOuverte("lac.tn")).toBe(true);
    expect(await resoudre("lac.tn")).toEqual({ etat: "fermee", statut: "suspendue", nom: "Du Lac", slug: "lac" });
  });
  test("toujours ouverte : la page est vraiment introuvable, et la réponse vaut de nouveau cinq minutes", async () => {
    base = () => json([{ slug: "ouverte", nom: "Ouverte", statut: "active" }]);
    await resoudre("ouverte.tn");
    a(60_000);
    expect(await plusOuverte("ouverte.tn")).toBe(false);
    appels.length = 0;
    expect(await plusOuverte("ouverte.tn")).toBe(false); // redemandée il y a un instant
    expect(appels).toHaveLength(0);
  });
  test("un domaine jamais vu, ou déjà fermé : rien à redemander", async () => {
    expect(await plusOuverte("jamais-vu.tn")).toBe(false);
    base = () => json([{ slug: "deja", nom: "Déjà", statut: "fermee" }]);
    await resoudre("deja.tn");
    a(5_000);
    expect(await plusOuverte("deja.tn")).toBe(false);
  });
  test("la base ne répond pas : la dernière réponse vaut toujours", async () => {
    base = () => json([{ slug: "panne", nom: "Panne", statut: "active" }]);
    await resoudre("panne.tn");
    base = () => json({}, 503);
    a(60_000);
    expect(await plusOuverte("panne.tn")).toBe(false);
  });
});

/* ---- La mémoire bornée -------------------------------------------------------------- */

describe("resoudre — une mémoire bornée à 2000 domaines", () => {
  test("un robot qui essaie des milliers de domaines inventés chasse les plus anciens, pas les récents", async () => {
    await resoudre("premier-essai.tn");
    for (let i = 0; i < 2000; i++) await resoudre(`robot-${i}.tn`);
    appels.length = 0;
    await resoudre("robot-1999.tn");
    expect(appels).toHaveLength(0);
    await resoudre("premier-essai.tn");
    expect(appels).toHaveLength(1);
  });

  test("un domaine servi redevient le plus récent : il survit à ceux qui n'ont pas été redemandés", async () => {
    await resoudre("garde.tn");
    await resoudre("perdu.tn");
    for (let i = 0; i < 1000; i++) await resoudre(`remplissage-a-${i}.tn`);
    await resoudre("garde.tn");
    for (let i = 0; i < 1000; i++) await resoudre(`remplissage-b-${i}.tn`);
    appels.length = 0;
    await resoudre("garde.tn");
    expect(appels).toHaveLength(0);
    await resoudre("perdu.tn");
    expect(appels).toHaveLength(1);
  });
});
