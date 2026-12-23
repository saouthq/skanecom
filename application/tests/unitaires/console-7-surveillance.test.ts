import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

/* La surveillance (lib/console/surveillance.ts) : chaque vitrine essayée
   (répond-elle, en combien de temps), le domaine d'envoi de chaque boutique
   chez le fournisseur, le passage noté d'un coup, puis les incidents et
   l'alerte par e-mail. La base et les vitrines sont un faux `fetch` ; les
   tâches de fond, l'essai des fournisseurs, la vérification d'un domaine et
   l'envoi d'e-mail sont simulés (puis rendus à la fin). */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_CONSOLE_HOTE"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
const BASE = "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
// lib/supabase.ts (importé par les modules réels copiés ici) lit la clé publique à l'import.
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

type EtatDomaine = { ok: true; valeur: { ref: string; statut: string; enregistrements: unknown[] } } | { ok: false; raison: string };
type Courriel = { a: string; nom: string; sujet: string; html: string; texte: string };

const vraiesTaches = { ...(await import("@/lib/console/taches")) };
const vraisFournisseurs = { ...(await import("@/lib/console/fournisseurs")) };
const vraisDomaines = { ...(await import("@/lib/courriels/domaines")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };

let tachesVidees: string[] = [];
let tachesLevent = false;
let fournisseursEssayes = 0;
let fournisseursLevent = false;
let domaines: Record<string, EtatDomaine> = {};
let domainesDemandes: { ref: string | null; domaine: string }[] = [];
let courriels: Courriel[] = [];
let refusEnvoi: (a: string) => string | null = () => null;

mock.module("@/lib/console/taches", () => ({
  ...vraiesTaches,
  viderFiles: async (d: string) => {
    tachesVidees.push(d);
    if (tachesLevent) throw new Error("files cassées");
    return {};
  },
}));
mock.module("@/lib/console/fournisseurs", () => ({
  ...vraisFournisseurs,
  essayerFournisseurs: async () => {
    fournisseursEssayes++;
    if (fournisseursLevent) throw new Error("fournisseurs cassés");
    return [];
  },
}));
mock.module("@/lib/courriels/domaines", () => ({
  ...vraisDomaines,
  verifierDomaine: async (ref: string | null, domaine: string) => {
    domainesDemandes.push({ ref, domaine });
    return domaines[domaine] ?? { ok: false, raison: "fournisseur muet" };
  },
}));
mock.module("@/lib/courriels/envoi", () => ({
  ...vraiEnvoi,
  envoyer: async (c: Courriel) => {
    courriels.push(c);
    const refus = refusEnvoi(c.a);
    return refus ? { ok: false, raison: refus } : { ok: true };
  },
}));

const {
  LIBELLES_GENRE, SEUIL_LENT_MS, alerteDEssai, essayerVitrine, lancerSurveillance, surveillanceMuette,
} = await import("@/lib/console/surveillance");

const remettreEnv = () => {
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
};
afterAll(() => {
  mock.module("@/lib/console/taches", () => vraiesTaches);
  mock.module("@/lib/console/fournisseurs", () => vraisFournisseurs);
  mock.module("@/lib/courriels/domaines", () => vraisDomaines);
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  globalThis.fetch = fetchAvant;
  remettreEnv();
});

/* ---- le faux `fetch` : la base (rpc) et les vitrines ---- */

type Rpc = { fn: string; args: Record<string, unknown> };
type Visite = { url: string; init: RequestInit };
let rpcs: Rpc[] = [];
let visites: Visite[] = [];
let reponsesBase: Record<string, () => Response> = {};
let vitrine: (url: string) => Response | Promise<Response> = () => new Response("ok");
let enCours = 0;
let auPlus = 0;

const erreurBase = (message: string) => () => Response.json({ code: "P0001", message, details: null, hint: null }, { status: 400 });

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
  delete process.env.NEXT_PUBLIC_CONSOLE_HOTE;
  rpcs = [];
  visites = [];
  reponsesBase = {};
  vitrine = () => new Response("ok");
  enCours = 0;
  auPlus = 0;
  tachesVidees = [];
  tachesLevent = false;
  fournisseursEssayes = 0;
  fournisseursLevent = false;
  domaines = {};
  domainesDemandes = [];
  courriels = [];
  refusEnvoi = () => null;
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith(`${BASE}/rest/v1/rpc/`) || u.includes("/rest/v1/rpc/")) {
      const fn = u.slice(u.indexOf("/rest/v1/rpc/") + 13);
      rpcs.push({ fn, args: JSON.parse(String(init?.body ?? "{}")) });
      return reponsesBase[fn]?.() ?? new Response(null, { status: 204 });
    }
    visites.push({ url: u, init: init ?? {} });
    enCours++;
    auPlus = Math.max(auPlus, enCours);
    try {
      await new Promise((ok) => setTimeout(ok, 1));
      return await vitrine(u);
    } finally {
      enCours--;
    }
  }) as unknown as typeof fetch;
});
afterEach(remettreEnv);

const appelsRpc = (fn: string) => rpcs.filter((r) => r.fn === fn).map((r) => r.args);

describe("essayerVitrine — l'accueil d'une vitrine répond-il ?", () => {
  test("une vitrine qui répond vite : bon, ni lent ni détail, avec le code et la durée", async () => {
    const r = await essayerVitrine("maymar.tn", "b1");
    expect(r).toMatchObject({ genre: "page", boutique_id: "b1", cible: "maymar.tn", ok: true, lent: false, statut_http: 200, detail: null });
    expect(typeof r?.duree_ms).toBe("number");
    expect(r?.duree_ms).toBeGreaterThanOrEqual(0);
  });

  test("l'accueil est demandé en https, sans suivre de redirection, avec la signature de la surveillance", async () => {
    await essayerVitrine("maymar.tn", "b1");
    expect(visites).toHaveLength(1);
    expect(visites[0].url).toBe("https://maymar.tn/");
    expect(visites[0].init.redirect).toBe("manual");
    expect(new Headers(visites[0].init.headers).get("user-agent")).toBe("SkanEcom-surveillance/1");
    expect(visites[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  test("une redirection (l'hôte secondaire vers le principal) est une réponse : bon", async () => {
    vitrine = () => new Response(null, { status: 301, headers: { location: "https://www.maymar.tn/" } });
    expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({ ok: true, statut_http: 301, detail: null });
  });

  test("un code 4xx ou 5xx est une panne : « La vitrine répond 502 »", async () => {
    vitrine = () => new Response("Bad Gateway", { status: 502 });
    expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({ ok: false, lent: false, statut_http: 502, detail: "La vitrine répond 502" });
    vitrine = () => new Response("", { status: 404 });
    expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({ ok: false, detail: "La vitrine répond 404" });
  });

  test("399 répond encore, 400 non", async () => {
    vitrine = () => new Response(null, { status: 399 });
    expect((await essayerVitrine("maymar.tn", "b1"))?.ok).toBe(true);
    vitrine = () => new Response(null, { status: 400 });
    expect((await essayerVitrine("maymar.tn", "b1"))?.ok).toBe(false);
  });

  test("une vitrine en maintenance sert exprès sa page d'attente : pas une panne", async () => {
    vitrine = () => new Response("En maintenance", { status: 503, headers: { "x-skanecom-maintenance": "1" } });
    expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({
      ok: true, lent: false, statut_http: 503, detail: "En maintenance : la page d'attente est servie",
    });
  });

  test("au-delà de 3 secondes, la page « répond lentement », la durée dite à la française", async () => {
    let n = 0;
    const horloge = spyOn(Date, "now").mockImplementation(() => (n++ === 0 ? 1_000_000 : 1_003_500));
    try {
      const r = await essayerVitrine("maymar.tn", "b1");
      expect(r).toMatchObject({ ok: true, lent: true, duree_ms: 3500, detail: "Lente : 3,5 s" });
    } finally {
      horloge.mockRestore();
    }
    expect(SEUIL_LENT_MS).toBe(3000);
  });

  test("exactement 3 secondes n'est pas lent ; une page en panne n'est jamais dite lente", async () => {
    let n = 0;
    const horloge = spyOn(Date, "now").mockImplementation(() => (n++ % 2 === 0 ? 0 : 3000));
    try {
      expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({ ok: true, lent: false, detail: null });
      vitrine = () => new Response("", { status: 500 });
      expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({ ok: false, lent: false, detail: "La vitrine répond 500" });
    } finally {
      horloge.mockRestore();
    }
  });

  test("une durée lente ronde s'écrit sans décimale : « Lente : 4 s »", async () => {
    let n = 0;
    const horloge = spyOn(Date, "now").mockImplementation(() => (n++ === 0 ? 0 : 4000));
    try {
      expect((await essayerVitrine("maymar.tn", "b1"))?.detail).toBe("Lente : 4 s");
    } finally {
      horloge.mockRestore();
    }
  });

  test("pas de réponse dans le délai : « Pas de réponse en 10 secondes » (le délai de la surveillance)", async () => {
    vitrine = () => { throw new DOMException("délai", "TimeoutError"); };
    const r = await essayerVitrine("maymar.tn", "b1");
    expect(r).toMatchObject({ genre: "page", ok: false, detail: "Pas de réponse en 10 secondes", certificat: false });
    expect(r?.statut_http).toBeUndefined();
  });

  test("un certificat expiré : la panne est marquée comme une erreur de certificat", async () => {
    vitrine = () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "CERT_HAS_EXPIRED" } }); };
    expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({ ok: false, detail: "Certificat expiré", certificat: true });
  });

  test("un nom de domaine introuvable : panne, sans erreur de certificat", async () => {
    vitrine = () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } }); };
    expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({ ok: false, detail: "Nom de domaine introuvable (DNS)", certificat: false });
  });

  test("le corps de la page n'est pas lu ; s'il refuse d'être fermé, l'essai n'échoue pas", async () => {
    let ferme = 0;
    vitrine = () => ({
      status: 200, headers: new Headers(),
      body: { cancel: () => { ferme++; return Promise.reject(new Error("flux déjà fermé")); } },
    }) as unknown as Response;
    expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({ ok: true, statut_http: 200, detail: null });
    expect(ferme).toBe(1);
  });

  test("une réponse sans corps (redirection) ne casse rien", async () => {
    vitrine = () => new Response(null, { status: 302, headers: { location: "/" } });
    expect(await essayerVitrine("maymar.tn", "b1")).toMatchObject({ ok: true, statut_http: 302 });
  });

  test("un hôte « .localhost » hors du poste (l'aperçu en ligne) : rien à ouvrir", async () => {
    expect(await essayerVitrine("maymar.localhost", "b1")).toBeNull();
    expect(await essayerVitrine("localhost", "b1")).toBeNull();
    expect(visites).toHaveLength(0);
  });

  test("sur le poste, la vitrine est ouverte par le relais, sous son hôte", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321/";
    await essayerVitrine("maymar.localhost", "b1");
    expect(visites[0].url).toBe("http://127.0.0.1:54321/vitrine-locale/maymar.localhost/");
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost:54321";
    await essayerVitrine("maymar.tn", "b1");
    expect(visites[1].url).toBe("http://localhost:54321/vitrine-locale/maymar.tn/");
  });
});

describe("lancerSurveillance — un passage complet", () => {
  const aVerifier = (hotes: unknown[], domaines_envoi: unknown[] = []) => () => Response.json({ hotes, domaines_envoi });
  const BILAN = { passage: 42, verifies: 2, defauts: 1, pannes: 0 };

  beforeEach(() => {
    reponsesBase.surveillance_noter = () => Response.json(BILAN);
    reponsesBase.surveillance_incidents = () => Response.json({ actives: false, destinataires: [], ouverts: [], retablis: [] });
  });

  test("chaque vitrine est essayée, chaque domaine vérifié, et tout est noté d'un coup", async () => {
    reponsesBase.surveillance_a_verifier = aVerifier(
      [{ boutique_id: "b1", hote: "maymar.tn", principal: true }, { boutique_id: "b2", hote: "dar-alia.tn", principal: true }],
      [{ boutique_id: "b1", domaine: "envoi.maymar.tn", fournisseur: "resend", ref: "dom_1" }],
    );
    vitrine = (u) => (u.includes("dar-alia") ? new Response("", { status: 500 }) : new Response("ok"));
    domaines["envoi.maymar.tn"] = { ok: true, valeur: { ref: "dom_1", statut: "verifie", enregistrements: [] } };
    const r = await lancerSurveillance("console", "admin-1", "196.203.1.2");
    expect(r).toEqual({ ok: true, bilan: { ...BILAN, alertes: null } });
    const [note] = appelsRpc("surveillance_noter");
    expect(note).toMatchObject({ p_acteur: "admin-1", p_declencheur: "console" });
    expect(String(note.p_debut)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const releves = note.p_releves as Record<string, unknown>[];
    expect(releves.map((x) => [x.genre, x.cible, x.ok])).toEqual([
      ["page", "maymar.tn", true], ["page", "dar-alia.tn", false], ["domaine_envoi", "envoi.maymar.tn", true],
    ]);
    expect(domainesDemandes).toEqual([{ ref: "dom_1", domaine: "envoi.maymar.tn" }]);
  });

  test("un domaine d'envoi qui a perdu sa vérification est dit, en attente ou en échec", async () => {
    reponsesBase.surveillance_a_verifier = aVerifier([], [
      { boutique_id: "b1", domaine: "a.tn", fournisseur: "resend", ref: "r1" },
      { boutique_id: "b2", domaine: "b.tn", fournisseur: "brevo", ref: null },
    ]);
    domaines["a.tn"] = { ok: true, valeur: { ref: "r1", statut: "en_attente", enregistrements: [] } };
    domaines["b.tn"] = { ok: true, valeur: { ref: "r2", statut: "echec", enregistrements: [] } };
    await lancerSurveillance("console", "admin-1");
    const releves = appelsRpc("surveillance_noter")[0].p_releves as Record<string, unknown>[];
    expect(releves).toEqual([
      { genre: "domaine_envoi", boutique_id: "b1", cible: "a.tn", ok: false, statut: "en_attente", detail: "Plus vérifié chez le fournisseur (en attente)" },
      { genre: "domaine_envoi", boutique_id: "b2", cible: "b.tn", ok: false, statut: "echec", detail: "Vérification perdue chez le fournisseur" },
    ]);
  });

  test("un fournisseur qui ne répond pas ne dit rien du domaine : pas de relevé", async () => {
    reponsesBase.surveillance_a_verifier = aVerifier([], [{ boutique_id: "b1", domaine: "muet.tn", fournisseur: "resend", ref: "r1" }]);
    await lancerSurveillance("console", null);
    expect(appelsRpc("surveillance_noter")[0].p_releves).toEqual([]);
  });

  test("les hôtes « .localhost » de l'aperçu ne donnent pas de relevé", async () => {
    reponsesBase.surveillance_a_verifier = aVerifier([{ boutique_id: "b1", hote: "maymar.localhost", principal: true }]);
    await lancerSurveillance("console", null);
    expect(appelsRpc("surveillance_noter")[0].p_releves).toEqual([]);
    expect(visites).toHaveLength(0);
  });

  test("les vitrines sont essayées par vagues de huit au plus, toutes à la fin", async () => {
    reponsesBase.surveillance_a_verifier = aVerifier(Array.from({ length: 20 }, (_, i) => ({ boutique_id: `b${i}`, hote: `b${i}.tn`, principal: true })));
    await lancerSurveillance("console", null);
    expect(visites).toHaveLength(20);
    expect(auPlus).toBe(8);
    const releves = appelsRpc("surveillance_noter")[0].p_releves as { cible: string }[];
    expect(releves.map((x) => x.cible)).toEqual(Array.from({ length: 20 }, (_, i) => `b${i}.tn`));
  });

  test("deux cents vitrines et cinquante domaines au plus par passage", async () => {
    reponsesBase.surveillance_a_verifier = aVerifier(
      Array.from({ length: 205 }, (_, i) => ({ boutique_id: `b${i}`, hote: `b${i}.tn`, principal: true })),
      Array.from({ length: 55 }, (_, i) => ({ boutique_id: `b${i}`, domaine: `d${i}.tn`, fournisseur: "resend", ref: `r${i}` })),
    );
    await lancerSurveillance("console", null);
    expect(visites).toHaveLength(200);
    expect(domainesDemandes).toHaveLength(50);
  }, 15_000);

  test("le passage de l'heure vide d'abord les files et essaie les fournisseurs", async () => {
    reponsesBase.surveillance_a_verifier = aVerifier([]);
    await lancerSurveillance("heure", null);
    expect(tachesVidees).toEqual(["heure"]);
    expect(fournisseursEssayes).toBe(1);
    expect(appelsRpc("surveillance_noter")[0]).toMatchObject({ p_acteur: null, p_declencheur: "heure" });
  });

  test("un geste de la console ne vide pas les files et n'essaie pas les fournisseurs", async () => {
    reponsesBase.surveillance_a_verifier = aVerifier([]);
    await lancerSurveillance("console", "admin-1");
    expect(tachesVidees).toEqual([]);
    expect(fournisseursEssayes).toBe(0);
  });

  test("des files ou des fournisseurs qui lèvent n'empêchent pas la vérification", async () => {
    tachesLevent = true;
    fournisseursLevent = true;
    reponsesBase.surveillance_a_verifier = aVerifier([{ boutique_id: "b1", hote: "maymar.tn", principal: true }]);
    const r = await lancerSurveillance("heure", null);
    expect(r.ok).toBe(true);
    expect(visites).toHaveLength(1);
  });

  test("la base ne dit pas quoi vérifier : un échec, avec son message, rien de noté", async () => {
    reponsesBase.surveillance_a_verifier = erreurBase("permission refusée");
    expect(await lancerSurveillance("console", "admin-1")).toEqual({ ok: false, raison: "permission refusée" });
    expect(appelsRpc("surveillance_noter")).toHaveLength(0);
  });

  test("la base refuse de noter le passage : un échec, sans incidents ni alerte", async () => {
    reponsesBase.surveillance_a_verifier = aVerifier([]);
    reponsesBase.surveillance_noter = erreurBase("passage refusé");
    expect(await lancerSurveillance("console", "admin-1")).toEqual({ ok: false, raison: "passage refusé" });
    expect(appelsRpc("surveillance_incidents")).toHaveLength(0);
  });
});

describe("lancerSurveillance — les incidents et l'alerte par e-mail", () => {
  const BILAN = { passage: 42, verifies: 1, defauts: 1, pannes: 1 };
  const incident = (id: number, extra: Record<string, unknown> = {}) => ({
    id, genre: "page", cible: "maymar.tn", detail: "La vitrine répond 502", echecs: 2, ouvert_le: "2026-12-05T09:00:00Z", clos_le: null,
    boutique: { nom: "Maymar", slug: "maymar" }, ...extra,
  });
  const incidents = (v: Record<string, unknown>) => () => Response.json({ actives: true, destinataires: ["equipe@skanecom.tn"], ouverts: [], retablis: [], ...v });

  beforeEach(() => {
    reponsesBase.surveillance_a_verifier = () => Response.json({ hotes: [], domaines_envoi: [] });
    reponsesBase.surveillance_noter = () => Response.json(BILAN);
  });

  test("les incidents de ce passage sont ouverts et clos par la base", async () => {
    reponsesBase.surveillance_incidents = incidents({ ouverts: [] });
    await lancerSurveillance("console", null);
    expect(appelsRpc("surveillance_incidents")).toEqual([{ p_passage: 42 }]);
  });

  test("un incident ouvert : un e-mail à chaque destinataire, noté comme parti", async () => {
    reponsesBase.surveillance_incidents = incidents({ destinataires: ["a@skanecom.tn", "b@skanecom.tn"], ouverts: [incident(7)] });
    const r = await lancerSurveillance("console", null);
    expect(r).toEqual({ ok: true, bilan: { ...BILAN, alertes: { ouverts: 1, retablis: 0, envoye: true } } });
    expect(courriels.map((c) => c.a)).toEqual(["a@skanecom.tn", "b@skanecom.tn"]);
    expect(courriels[0].nom).toBe("SkanEcom");
    expect(courriels[0].sujet).toBe("Alerte · Maymar : la vitrine ne répond plus");
    expect(appelsRpc("surveillance_alertes_notees")).toEqual([{ p_ouverts: [7], p_retablis: [], p_ok: true, p_raison: null }]);
  });

  test("un rétablissement est annoncé aussi, une fois", async () => {
    reponsesBase.surveillance_incidents = incidents({ retablis: [incident(3, { clos_le: "2026-12-05T10:10:00Z" })] });
    const r = await lancerSurveillance("console", null);
    expect(r.ok && r.bilan.alertes).toEqual({ ouverts: 0, retablis: 1, envoye: true });
    expect(courriels[0].sujet).toBe("Rétabli · Maymar : la vitrine répond de nouveau");
    expect(appelsRpc("surveillance_alertes_notees")[0]).toMatchObject({ p_ouverts: [], p_retablis: [3] });
  });

  test("l'e-mail porte le lien d'État technique quand la console a son adresse", async () => {
    process.env.NEXT_PUBLIC_CONSOLE_HOTE = "console.skanecom.com";
    reponsesBase.surveillance_incidents = incidents({ ouverts: [incident(7)] });
    await lancerSurveillance("console", null);
    expect(courriels[0].html).toContain("https://console.skanecom.com/etat#t-alertes");
  });

  test("sans adresse de la console, l'e-mail part sans lien", async () => {
    reponsesBase.surveillance_incidents = incidents({ ouverts: [incident(7)] });
    await lancerSurveillance("console", null);
    expect(courriels).toHaveLength(1);
    expect(courriels[0].html).not.toContain("/etat#t-alertes");
  });

  test("un destinataire sur deux l'a reçu : l'alerte est partie", async () => {
    refusEnvoi = (a) => (a.startsWith("a@") ? "Adresse refusée" : null);
    reponsesBase.surveillance_incidents = incidents({ destinataires: ["a@skanecom.tn", "b@skanecom.tn"], ouverts: [incident(7)] });
    const r = await lancerSurveillance("console", null);
    expect(r.ok && r.bilan.alertes).toEqual({ ouverts: 1, retablis: 0, envoye: true });
    expect(appelsRpc("surveillance_alertes_notees")[0]).toMatchObject({ p_ok: true, p_raison: null });
  });

  test("personne ne l'a reçue : non partie, avec la raison du premier refus", async () => {
    refusEnvoi = (a) => `Refusé pour ${a}`;
    reponsesBase.surveillance_incidents = incidents({ destinataires: ["a@skanecom.tn", "b@skanecom.tn"], ouverts: [incident(7)] });
    const r = await lancerSurveillance("console", null);
    expect(r.ok && r.bilan.alertes).toEqual({ ouverts: 1, retablis: 0, envoye: false, raison: "Refusé pour a@skanecom.tn" });
    expect(appelsRpc("surveillance_alertes_notees")[0]).toMatchObject({ p_ok: false, p_raison: "Refusé pour a@skanecom.tn" });
  });

  test("alertes coupées : les incidents sont tenus, sans écrire", async () => {
    reponsesBase.surveillance_incidents = incidents({ actives: false, ouverts: [incident(7)] });
    const r = await lancerSurveillance("console", null);
    expect(r.ok && r.bilan.alertes).toBeNull();
    expect(courriels).toHaveLength(0);
    expect(appelsRpc("surveillance_alertes_notees")).toHaveLength(0);
  });

  test("aucun destinataire, ou rien d'ouvert ni de rétabli : aucune alerte", async () => {
    reponsesBase.surveillance_incidents = incidents({ destinataires: [], ouverts: [incident(7)] });
    expect((await lancerSurveillance("console", null)).ok).toBe(true);
    reponsesBase.surveillance_incidents = incidents({});
    const r = await lancerSurveillance("console", null);
    expect(r.ok && r.bilan.alertes).toBeNull();
    expect(courriels).toHaveLength(0);
  });

  test("la base ne rend pas les incidents : le passage reste noté, l'échec de l'alerte est dit", async () => {
    reponsesBase.surveillance_incidents = erreurBase("incidents illisibles");
    const r = await lancerSurveillance("console", null);
    expect(r).toEqual({ ok: true, bilan: { ...BILAN, alertes: { ouverts: 0, retablis: 0, envoye: false, raison: "incidents illisibles" } } });
  });
});

describe("alerteDEssai — l'essai depuis la console", () => {
  test("sans adresse réglée : rien n'est envoyé, et la console dit quoi faire", async () => {
    expect(await alerteDEssai([])).toEqual({ ok: false, raison: "Aucune adresse : réglez d'abord à qui écrire." });
    expect(courriels).toHaveLength(0);
  });

  test("un incident et un rétablissement d'exemple, marqués comme un essai", async () => {
    expect(await alerteDEssai(["equipe@skanecom.tn"])).toEqual({ ok: true });
    expect(courriels).toHaveLength(1);
    expect(courriels[0].a).toBe("equipe@skanecom.tn");
    expect(courriels[0].sujet).toBe("[Essai] Alerte · 1 incident, 1 rétabli");
    expect(courriels[0].texte).toContain("Ceci est un essai : rien n'est cassé.");
  });

  test("rien n'est noté sur les vrais incidents", async () => {
    await alerteDEssai(["equipe@skanecom.tn"]);
    expect(rpcs).toHaveLength(0);
  });

  test("un refus de l'envoi est rendu avec sa raison", async () => {
    refusEnvoi = () => "Domaine d'envoi non vérifié";
    expect(await alerteDEssai(["equipe@skanecom.tn"])).toEqual({ ok: false, raison: "Domaine d'envoi non vérifié" });
  });
});

describe("surveillanceMuette — le passage de l'heure ne tourne plus", () => {
  const MAINTENANT = new Date("2026-12-05T12:00:00Z");

  test("aucun passage de l'heure encore : pas « muette » (rien à dire)", () => {
    expect(surveillanceMuette({ derniere_heure: null }, MAINTENANT)).toBe(false);
  });

  test("un passage il y a une heure : elle tourne", () => {
    expect(surveillanceMuette({ derniere_heure: "2026-12-05T11:00:00Z" }, MAINTENANT)).toBe(false);
  });

  test("deux heures pile : encore dans les temps ; une seconde de plus : muette", () => {
    expect(surveillanceMuette({ derniere_heure: "2026-12-05T10:00:00Z" }, MAINTENANT)).toBe(false);
    expect(surveillanceMuette({ derniere_heure: "2026-12-05T09:59:59Z" }, MAINTENANT)).toBe(true);
  });

  test("sans heure donnée, la comparaison part de l'instant présent", () => {
    expect(surveillanceMuette({ derniere_heure: new Date(Date.now() - 3 * 3600_000).toISOString() })).toBe(true);
    expect(surveillanceMuette({ derniere_heure: new Date().toISOString() })).toBe(false);
  });
});

describe("LIBELLES_GENRE — ce que la console écrit de chaque relevé", () => {
  test("chaque genre a son libellé en français", () => {
    expect(LIBELLES_GENRE).toEqual({
      page: "Vitrine", courriels: "E-mails de commande", skanfact: "SkanFact", domaine_envoi: "Domaine d'envoi", erreurs: "Erreurs de l'application", commandes: "Commandes à traiter",
    });
  });
});
