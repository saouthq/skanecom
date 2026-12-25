import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* La commande passe, la réponse se perd, la boutique ferme, la cliente réessaie : elle lisait « Rien n'a été commandé »
   alors que sa commande existait. La clé de son envoi la retrouve, d'où que vienne la réponse. */

const vrais = { service: { ...(await import("@/lib/console/service")) }, entetes: { ...(await import("next/headers")) } };
let base: { data: unknown; error: { code: string; message: string } | null } = { data: null, error: null };
const appels: unknown[] = [];
const cookies = new Map<string, { value: string } & Record<string, unknown>>();
mock.module("@/lib/console/service", () => ({ ...vrais.service, clientService: () => ({ rpc: async (n: string, a: unknown) => { appels.push([n, a]); return base; } }) }));
mock.module("next/headers", () => ({ ...vrais.entetes, cookies: async () => ({ get: (n: string) => cookies.get(n), set: (c: { name: string; value: string }) => void cookies.set(c.name, c) }) }));
const fetchAvant = globalThis.fetch;
const journal = console.error;

const { commandeEnvoyee, cookieDeCommande, origineDeLEnvoi, renvoiFerme } = await import("@/lib/commande-envoyee");
const fermee = await import("@/app/%5Ffermee/[boutique]/route");

const CLE = `cmd-${"0123456789abcdef".repeat(2)}`;
const boutique = { id: "b1", slug: "maymar", nom: "Maymar", statut: "suspendue", telephone: "20 555 666", whatsapp: null, email: null, en_cours: true, fraude: false, comptes: true };
const connue = (b: object | null) => { globalThis.fetch = (async () => Response.json(b)) as unknown as typeof fetch; };
const clair = (s: string) => s.replace(/[\u00a0\u202f]/g, " ").replace(/&#39;/g, "'");
const sert = { params: Promise.resolve({ boutique: "maymar" }) };
const poste = (corps: object, quoi = "?commande", origine = "https://maymar.tn") =>
  fermee.POST(new Request(`https://maymar.tn/_fermee/maymar${quoi}`, { method: "POST", headers: { host: "maymar.tn", origin: origine, "content-type": "application/json" }, body: JSON.stringify(corps) }), sert);

beforeEach(() => { base = { data: null, error: null }; appels.length = 0; cookies.clear(); connue(boutique); console.error = () => {}; });
afterAll(() => { mock.module("@/lib/console/service", () => vrais.service); mock.module("next/headers", () => vrais.entetes); globalThis.fetch = fetchAvant; console.error = journal; });

describe("la commande d'une clé", () => {
  test("passée, inconnue, ou base muette : trois réponses, jamais confondues", async () => {
    base.data = { numero: "MAY-2026-00012", jeton: "abc" };
    expect(await commandeEnvoyee("b1", CLE)).toEqual({ numero: "MAY-2026-00012", jeton: "abc" });
    expect(appels).toEqual([["commande_envoyee", { p_boutique_id: "b1", p_cle: CLE }]]);
    base.data = null;
    expect(await commandeEnvoyee("b1", CLE)).toBeNull();
    base.error = { code: "57P01", message: "coupée" };
    expect(await commandeEnvoyee("b1", CLE)).toBe("panne");
  });
  test("une clé qui n'en est pas une n'interroge personne", async () => {
    for (const cle of [undefined, null, 12, "court", "une clé avec des espaces dedans"]) expect(await commandeEnvoyee("b1", cle)).toBeNull();
    expect(await renvoiFerme("maymar", null)).toBeNull();
    expect(await renvoiFerme("maymar", { cle: "court" })).toBeNull();
    expect(appels).toEqual([]);
  });
  test("la boutique elle-même ne se lit pas : on ne sait pas, et on ne dit pas « rien »", async () => {
    connue(null);
    expect(await renvoiFerme("maymar", { cle: CLE })).toBe("panne");
  });
  test("le cookie de la page de fin : le panier n'est pas celui d'un achat express ni d'un devis", () => {
    const req = new Request("https://maymar.tn/", { headers: { origin: "https://maymar.tn" } });
    const c = { numero: "MAY-2026-00012", jeton: "abc" };
    expect(cookieDeCommande(req, c, "")).toMatchObject({ name: "skanecom_commande", value: "MAY-2026-00012.abc", secure: true, httpOnly: true, path: "/commande" });
    expect(cookieDeCommande(new Request("http://maymar.localhost/"), c, "express")).toMatchObject({ value: "MAY-2026-00012.abc.express", secure: false });
    expect([origineDeLEnvoi({}, true), origineDeLEnvoi({ origine: "express" }, true), origineDeLEnvoi({ devis: "DEV-00001" }, true), origineDeLEnvoi({ cle: CLE }, false)]).toEqual(["", "express", "devis", "devis"]);
  });
});

describe("la boutique a fermé, la cliente renvoie sa commande", () => {
  test("déjà passée : elle l'apprend, et sa page de fin s'ouvre à ce navigateur", async () => {
    base.data = { numero: "MAY-2026-00012", jeton: "abc" };
    const r = await poste({ cle: CLE });
    expect([r.status, await r.json()]).toEqual([200, { ok: true, numero: "MAY-2026-00012" }]);
    expect(cookies.get("skanecom_commande")?.value).toBe("MAY-2026-00012.abc");
    // La page de fin : son numéro, où la suivre, jamais « la boutique vous appelle ».
    const page = await fermee.GET(new Request("https://maymar.tn/_fermee/maymar?merci"), sert);
    const html = clair(await page.text());
    expect(page.status).toBe(200);
    expect(html).toContain("<title>Votre commande MAY-2026-00012 est bien enregistrée</title>");
    expect(html).toContain("Il n'y a rien à renvoyer. Maymar est fermée en ce moment");
    expect(html).not.toContain("vous appelle");
    expect(page.headers.get("retry-after")).toBeNull();
  });
  test("un devis accepté par son lien : pareil", async () => {
    base.data = { numero: "MAY-2026-00013", jeton: "def" };
    expect(await (await poste({ cle: crypto.randomUUID() }, "")).json()).toEqual({ ok: true, numero: "MAY-2026-00013" });
    expect(cookies.get("skanecom_commande")?.value).toBe("MAY-2026-00013.def.devis");
  });
  test("jamais passée : rien n'est commandé, et c'est dit", async () => {
    const r = await poste({ cle: CLE });
    expect(r.status).toBe(503);
    expect(clair(((await r.json()) as { message: string }).message)).toContain("Rien n'a été commandé");
  });
  test("un autre site ne présente pas de clé à sa place", async () => {
    base.data = { numero: "MAY-2026-00012", jeton: "abc" };
    expect((await poste({ cle: CLE }, "?commande", "https://ailleurs.tn")).status).toBe(503);
    expect(cookies.size).toBe(0);
  });
  test("la page de fin sans commande à montrer, ou un numéro trafiqué : la boutique fermée, comme ailleurs", async () => {
    for (const v of [null, "<b>x</b>.y"]) {
      cookies.clear();
      if (v) cookies.set("skanecom_commande", { value: v });
      const r = await fermee.GET(new Request("https://maymar.tn/_fermee/maymar?merci"), sert);
      expect([r.status, clair(await r.text()).includes("<title>Maymar est fermée en ce moment</title>")]).toEqual([503, true]);
    }
  });
});
