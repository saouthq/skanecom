import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import http from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync } from "node:crypto";
// @ts-expect-error — le simulateur des essais est un module JavaScript du dépôt (outils/), sans types.
import { googleDev } from "../../../outils/google-dev.mjs";
import { assertion, jetonAcces, lireCompte, oublierJeton, proprietesVisibles, releverBoutique } from "@/lib/search-console";

/* Le simulateur local des API de Google (outils/google-dev.mjs, servi par le
   relais de l'API locale) répond comme Google à lib/search-console.ts : il
   vérifie la signature du JWT avec la clé du compte de développement, ne
   donne les chiffres que des propriétés ouvertes au compte, compte avec
   deux jours de retard. Ici, sur un port libre, avec un compte tiré pour
   l'essai (jamais celui du poste). */

const ENV = ["GOOGLE_API_LOCALE", "GOOGLE_DEV_COMPTE"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const dossier = mkdtempSync(join(tmpdir(), "google-dev-"));
const tire = () => generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const compteJson = (pem: string, email = "releves@skanecom-essai.test") => JSON.stringify({ type: "service_account", private_key_id: "k", private_key: pem, client_email: email });
const PEM = tire();
writeFileSync(join(dossier, "compte.json"), compteJson(PEM));
const serveur = http.createServer((req, res) => googleDev(req, res));

beforeAll(async () => {
  await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", () => ok()));
  process.env.GOOGLE_DEV_COMPTE = join(dossier, "compte.json");
  process.env.GOOGLE_API_LOCALE = `http://127.0.0.1:${(serveur.address() as { port: number }).port}/google-dev`;
  oublierJeton();
});
afterAll(() => {
  serveur.close();
  rmSync(dossier, { recursive: true, force: true });
  oublierJeton();
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

const MAYMAR = { id: "b", slug: "maymar", nom: "Maymar", hote: "maymar.localhost", propriete_forcee: null, propriete: null, dernier_jour: null,
  fiches: [{ slug: "valise-cabine", nom: "Valise cabine" }] };

describe("le simulateur de Google (outils/google-dev.mjs) et lib/search-console.ts", () => {
  test("une assertion signée par une autre clé : refusée, comme chez Google", async () => {
    await expect(jetonAcces(lireCompte(compteJson(tire()))!)).rejects.toThrow("Invalid JWT Signature.");
  });

  test("le compte du poste : un jeton, la propriété de Maymar, et un relevé complet", async () => {
    const jeton = await jetonAcces(lireCompte(compteJson(PEM))!);
    expect(jeton).toStartWith("ya29.dev-");
    const sites = await proprietesVisibles(jeton);
    expect(sites).toContainEqual({ siteUrl: "sc-domain:maymar.localhost", permissionLevel: "siteOwner" });
    const r = await releverBoutique(MAYMAR, jeton, sites);
    expect(r).toMatchObject({ etat: "reliee", propriete: "sc-domain:maymar.localhost", detail: null });
    expect(r.jours?.length).toBeGreaterThan(400);
    expect(r.jours?.every((j) => j.jour <= r.au! && (j.position === null || j.position >= 1))).toBe(true);
    expect(r.recherches?.[0].cle).toContain("maymar");
    expect(r.inspections?.map((i) => i.verdict)[0]).toBe("PASS");
    expect(r.plans?.[0].adresse).toBe("https://maymar.localhost/sitemap.xml");
  });

  test("les chiffres que le simulateur annonce aux parcours sont ceux qu'il donne à la plateforme", async () => {
    const jeton = await jetonAcces(lireCompte(compteJson(PEM))!);
    const r = await releverBoutique(MAYMAR, jeton, await proprietesVisibles(jeton));
    const somme = r.jours!.filter((j) => j.jour >= r.du! && j.jour <= r.au!).reduce((n, j) => n + j.apparitions, 0);
    const essai = await (await fetch(`${process.env.GOOGLE_API_LOCALE}/essai/chiffres?${new URLSearchParams({ siteUrl: "sc-domain:maymar.localhost", du: r.du!, au: r.au! })}`)).json();
    expect(essai.apparitions).toBe(somme);
  });

  test("une propriété retirée au compte : introuvable ; une propriété qui refuse : une erreur dite en clair", async () => {
    const base = process.env.GOOGLE_API_LOCALE;
    const jeton = await jetonAcces(lireCompte(compteJson(PEM))!);
    await fetch(`${base}/essai/proprietes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ siteUrl: "https://refus.localhost/" }) });
    await fetch(`${base}/essai/proprietes?siteUrl=${encodeURIComponent("sc-domain:maymar.localhost")}`, { method: "DELETE" });
    const sites = await proprietesVisibles(jeton);
    expect((await releverBoutique(MAYMAR, jeton, sites)).etat).toBe("introuvable");
    const refus = await releverBoutique({ ...MAYMAR, hote: "refus.localhost" }, jeton, sites);
    expect(refus).toMatchObject({ etat: "erreur", detail: expect.stringContaining("accès refusé par Google (HTTP 403") });
    await fetch(`${base}/essai/proprietes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ siteUrl: "sc-domain:maymar.localhost", permissionLevel: "siteOwner" }) });
  });

  test("ce qu'il refuse, comme Google : une assertion illisible, une autre portée, un jeton trop long, un compte inconnu", async () => {
    const base = process.env.GOOGLE_API_LOCALE!;
    const jeton = (assertionJwt: string, grant = "urn:ietf:params:oauth:grant-type:jwt-bearer") =>
      fetch(`${base}/token`, { method: "POST", body: new URLSearchParams({ grant_type: grant, assertion: assertionJwt }) }).then(async (r) => [r.status, (await r.json()).error_description]);
    const compte = lireCompte(compteJson(PEM))!;
    const signe = async (charge: Record<string, unknown>) => {
      const [entete, , ] = (await assertion(compte, `${base}/token`)).split(".");
      const corps = Buffer.from(JSON.stringify(charge)).toString("base64url");
      return `${entete}.${corps}.x`;
    };
    expect(await jeton("x", "password")).toEqual([400, "Invalid grant_type"]);
    expect(await jeton("pas.un.jwt")).toEqual([400, "Invalid JWT: illegible"]);
    expect(await jeton(`${Buffer.from('{"alg":"HS256"}').toString("base64url")}.e30.x`)).toEqual([400, "Invalid JWT: alg must be RS256"]);
    const maintenant = Math.floor(Date.now() / 1000);
    expect(await jeton(await signe({ scope: "https://www.googleapis.com/auth/webmasters", aud: `${base}/token`, iat: maintenant, exp: maintenant + 60 })))
      .toEqual([400, "webmasters.readonly expected"]);
    expect((await jeton(await signe({ scope: "https://www.googleapis.com/auth/webmasters.readonly", aud: `${base}/token`, iat: maintenant, exp: maintenant + 7200 })))[1])
      .toStartWith("Invalid JWT: Token must be a short-lived token");
    expect(await jeton(await signe({ scope: "https://www.googleapis.com/auth/webmasters.readonly", aud: `${base}/token`, iat: maintenant, exp: maintenant + 60 })))
      .toEqual([400, "Invalid JWT Signature."]);
    // Sans fichier de compte (un poste où api-locale.sh n'a pas tourné) : la signature n'est pas vérifiée ; un compte « refus » n'a pas de jeton.
    process.env.GOOGLE_DEV_COMPTE = join(dossier, "absent.json");
    expect(await jeton(await assertion({ ...compte, email: "refus@skanecom-essai.test" }, `${base}/token`))).toEqual([400, "Invalid grant: account not found"]);
    process.env.GOOGLE_DEV_COMPTE = join(dossier, "compte.json");
  });

  test("ses réponses aux appels mal formés, et ses états d'indexation", async () => {
    const base = process.env.GOOGLE_API_LOCALE!;
    const j = await jetonAcces(lireCompte(compteJson(PEM))!);
    const appel = (chemin: string, init: RequestInit = {}) =>
      fetch(`${base}${chemin}`, { ...init, headers: { authorization: `Bearer ${j}`, ...(init.headers ?? {}) } }).then(async (r) => [r.status, await r.json()]);
    const site = `/webmasters/v3/sites/${encodeURIComponent("sc-domain:maymar.localhost")}`;
    expect((await fetch(`${base}/webmasters/v3/sites`).then((r) => r.status))).toBe(401);
    expect((await appel("/webmasters/v3/sites", { method: "POST", body: "{pas du json" }))[0]).toBe(400);
    expect((await appel("/inconnu"))[0]).toBe(404);
    expect((await appel(`${site}/searchAnalytics/query`, { method: "POST", body: JSON.stringify({ startDate: "hier" }) }))[0]).toBe(400);
    expect((await appel(`${site}/sitemaps`, { method: "DELETE" }))[0]).toBe(405);
    expect((await appel(`/webmasters/v3/sites/${encodeURIComponent("https://panne.localhost/")}/sitemaps`))[0]).toBe(503);
    expect((await appel("/v1/urlInspection/index:inspect", { method: "POST", body: JSON.stringify({ siteUrl: "sc-domain:maymar.localhost", inspectionUrl: "https://ailleurs.tn/" }) }))[0]).toBe(400);
    const verdicts = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const [, r] = await appel("/v1/urlInspection/index:inspect", { method: "POST", body: JSON.stringify({ siteUrl: "sc-domain:maymar.localhost", inspectionUrl: `https://maymar.localhost/produit/p${i}` }) });
      verdicts.add(r.inspectionResult.indexStatusResult.coverageState);
    }
    expect([...verdicts].sort()).toEqual(["Détectée, actuellement non indexée", "Envoyée et indexée", "Explorée, actuellement non indexée", "L'URL est inconnue de Google"]);
    expect((await fetch(`${base}/essai/inconnu`).then((r) => r.status))).toBe(404);
    expect((await fetch(`${base}/essai/proprietes`, { method: "POST", body: "{x" }).then((r) => r.status))).toBe(400);
    expect((await fetch(`${base}/essai/proprietes`, { method: "POST", body: "{}" }).then((r) => r.status))).toBe(400);
    expect((await fetch(`${base}/essai/proprietes`).then((r) => r.json())).proprietes).toContainEqual({ siteUrl: "sc-domain:maymar.localhost", permissionLevel: "siteOwner" });
  });
});
