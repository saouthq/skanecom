import { afterAll, beforeEach, describe, expect, test } from "bun:test";

/* Le domaine d'envoi d'une boutique chez le fournisseur d'e-mails : l'ajouter,
   le faire vérifier, lire ses enregistrements DNS (et le DNS public, pour dire
   lequel manque). Resend (et le relais local qui parle comme lui), Brevo,
   l'aperçu (des exemples, dits tels). Le réseau est un faux `fetch` : rien ne sort. */

const ENV = ["COURRIELS_ENVOI", "NEXT_PUBLIC_SUPABASE_URL"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;

type Appel = { url: string; methode: string; entetes: Record<string, string>; corps: unknown };
let appels: Appel[] = [];
let routes: Record<string, (a: Appel) => Response | Promise<Response>> = {};
const json = (status: number, corps: unknown) => new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const a: Appel = {
    url: String(url),
    methode: init?.method ?? "GET",
    entetes: Object.fromEntries(new Headers(init?.headers).entries()),
    corps: init?.body ? JSON.parse(String(init.body)) : null,
  };
  appels.push(a);
  const cle = `${a.methode} ${a.url}`;
  const route = routes[cle] ?? (a.url.startsWith("https://cloudflare-dns.com/") ? routes.DNS : undefined);
  if (!route) return json(404, { message: `route absente : ${cle}` });
  return route(a);
}) as typeof fetch;

const { LIBELLES_FOURNISSEUR, ajouterDomaine, domainePlateforme, fournisseurCourant, hoteRelatif, verifierDomaine } = await import("@/lib/courriels/domaines");
type Etat = Extract<Awaited<ReturnType<typeof ajouterDomaine>>, { ok: true }>["valeur"];

afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  appels = [];
  routes = {};
  process.env.COURRIELS_ENVOI = "resend:re_test:bonjour@skanecom.tn";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-essai.invalid";
});

const RESEND = "https://api.resend.com";
const BREVO = "https://api.brevo.com/v3";
const domaineResend = (p: Record<string, unknown> = {}) => ({
  id: "dom_1", name: "maymar.tn", status: "pending",
  records: [
    { record: "SPF", name: "send", type: "MX", value: "feedback-smtp.eu-west-1.amazonses.com", priority: 10, status: "verified" },
    { record: "SPF", name: "send", type: "TXT", value: '"v=spf1 include:amazonses.com ~all"', status: "pending" },
    { record: "DKIM", name: "resend._domainkey", type: "TXT", value: "p=MIGfMA0GCSqGSIb3DQEB", status: "failed" },
  ],
  ...p,
});
const valeur = async (p: ReturnType<typeof ajouterDomaine>): Promise<Etat> => {
  const r = await p;
  if (!r.ok) throw new Error(`attendu ok, reçu : ${r.raison}`);
  return r.valeur;
};
const raison = async (p: ReturnType<typeof ajouterDomaine>): Promise<string> => {
  const r = await p;
  if (r.ok) throw new Error("attendu un refus");
  return r.raison;
};

describe("fournisseurCourant et LIBELLES_FOURNISSEUR", () => {
  test("le fournisseur, sa clé et l'adresse d'expédition, lus dans COURRIELS_ENVOI", () => {
    expect(fournisseurCourant()).toEqual({ fournisseur: "resend", cle: "re_test", expediteur: "bonjour@skanecom.tn" });
  });
  test("brevo, apercu et relais sont reconnus", () => {
    for (const f of ["brevo", "apercu", "relais"]) {
      process.env.COURRIELS_ENVOI = `${f}:k:a@b.tn`;
      expect(fournisseurCourant().fournisseur).toBe(f);
    }
  });
  test("un fournisseur inconnu ou absent : « aucun »", () => {
    process.env.COURRIELS_ENVOI = "smtp:cle:bonjour@skanecom.tn";
    expect(fournisseurCourant()).toEqual({ fournisseur: "aucun", cle: "cle", expediteur: "bonjour@skanecom.tn" });
    delete process.env.COURRIELS_ENVOI;
    expect(fournisseurCourant().fournisseur).toBe("aucun");
  });
  test("chaque fournisseur a son libellé ; l'aperçu dit que rien ne part", () => {
    expect(LIBELLES_FOURNISSEUR).toEqual({ resend: "Resend", brevo: "Brevo", apercu: "Aperçu (rien ne part)", relais: "Relais local", aucun: "Aucun" });
  });
});

describe("hoteRelatif — ce qu'on écrit dans la zone DNS", () => {
  test("« send.maymar.tn » sous maymar.tn s'écrit « send »", () => {
    expect(hoteRelatif("send.maymar.tn", "maymar.tn")).toBe("send");
  });
  test("le domaine lui-même s'écrit « @ »", () => {
    expect(hoteRelatif("maymar.tn", "maymar.tn")).toBe("@");
  });
  test("plusieurs niveaux : « resend._domainkey »", () => {
    expect(hoteRelatif("resend._domainkey.maymar.tn", "maymar.tn")).toBe("resend._domainkey");
  });
  test("le point final et les majuscules du nom sont ramenés", () => {
    expect(hoteRelatif("SEND.Maymar.TN.", "maymar.tn")).toBe("send");
    expect(hoteRelatif("MAYMAR.tn.", "maymar.tn")).toBe("@");
  });
  test("un nom hors du domaine reste entier (même s'il finit par les mêmes lettres)", () => {
    expect(hoteRelatif("autre.tn", "maymar.tn")).toBe("autre.tn");
    expect(hoteRelatif("xmaymar.tn", "maymar.tn")).toBe("xmaymar.tn");
  });
});

describe("ajouterDomaine — Resend", () => {
  test("déjà chez Resend : on le relit, sans le recréer", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [{ id: "dom_0", name: "autre.tn" }, { id: "dom_1", name: "maymar.tn" }] });
    routes[`GET ${RESEND}/domains/dom_1`] = () => json(200, domaineResend());
    const v = await valeur(ajouterDomaine("maymar.tn"));
    expect(v.ref).toBe("dom_1");
    expect(appels.map((a) => `${a.methode} ${a.url}`)).toEqual([`GET ${RESEND}/domains`, `GET ${RESEND}/domains/dom_1`]);
    expect(appels[0].entetes.authorization).toBe("Bearer re_test");
  });
  test("les enregistrements : rôle, type, nom complet, valeur, priorité, état chez Resend ; DMARC conseillé ajouté", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [{ id: "dom_1", name: "maymar.tn" }] });
    routes[`GET ${RESEND}/domains/dom_1`] = () => json(200, domaineResend());
    const v = await valeur(ajouterDomaine("maymar.tn"));
    expect(v.statut).toBe("en_attente");
    expect(v.enregistrements).toEqual([
      { role: "SPF", type: "MX", nom: "send.maymar.tn", valeur: "feedback-smtp.eu-west-1.amazonses.com", priorite: 10, etat: "ok" },
      { role: "SPF", type: "TXT", nom: "send.maymar.tn", valeur: '"v=spf1 include:amazonses.com ~all"', priorite: null, etat: "attente" },
      { role: "DKIM", type: "TXT", nom: "resend._domainkey.maymar.tn", valeur: "p=MIGfMA0GCSqGSIb3DQEB", priorite: null, etat: "echec" },
      { role: "DMARC", type: "TXT", nom: "_dmarc.maymar.tn", valeur: "v=DMARC1; p=none;", etat: null, conseille: true },
    ]);
  });
  test("absent : créé en Europe (eu-west-1), et l'état rendu par la création", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [] });
    routes[`POST ${RESEND}/domains`] = () => json(201, domaineResend({ id: "dom_9", status: "not_started" }));
    const v = await valeur(ajouterDomaine("maymar.tn"));
    expect(appels[1].corps).toEqual({ name: "maymar.tn", region: "eu-west-1" });
    expect(v).toMatchObject({ ref: "dom_9", statut: "en_attente" });
  });
  test("le statut du domaine : verified → vérifié, failed → échec", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [] });
    routes[`POST ${RESEND}/domains`] = () => json(201, domaineResend({ status: "verified" }));
    expect((await valeur(ajouterDomaine("maymar.tn"))).statut).toBe("verifie");
    routes[`POST ${RESEND}/domains`] = () => json(201, domaineResend({ status: "failed" }));
    expect((await valeur(ajouterDomaine("maymar.tn"))).statut).toBe("echec");
  });
  test("des enregistrements incomplets : le type par défaut TXT, en majuscules ; le nom vide ou « @ » est le domaine", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [] });
    routes[`POST ${RESEND}/domains`] = () => json(201, {
      id: "dom_2", name: "maymar.tn",
      records: [
        { type: "mx", name: "maymar.tn.", value: "inbound.resend.com" },
        { record: "Vérif", name: "@" },
        { name: "_DMARC", type: "txt", value: "v=DMARC1; p=quarantine;" },
      ],
    });
    const v = await valeur(ajouterDomaine("maymar.tn"));
    expect(v.enregistrements).toEqual([
      { role: "mx", type: "MX", nom: "maymar.tn", valeur: "inbound.resend.com", priorite: null, etat: "attente" },
      { role: "Vérif", type: "TXT", nom: "maymar.tn", valeur: "", priorite: null, etat: "attente" },
      { role: "txt", type: "TXT", nom: "_dmarc.maymar.tn", valeur: "v=DMARC1; p=quarantine;", priorite: null, etat: "attente" },
    ]);
  });
  test("sans enregistrements : seul le DMARC conseillé", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [] });
    routes[`POST ${RESEND}/domains`] = () => json(201, { id: "dom_3", name: "maymar.tn" });
    expect((await valeur(ajouterDomaine("maymar.tn"))).enregistrements.map((e) => e.role)).toEqual(["DMARC"]);
  });
  test("une clé d'envoi seule (401) : on dit comment faire, sans jargon", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(401, { message: "API key is restricted" });
    expect(await raison(ajouterDomaine("maymar.tn"))).toStartWith("La clé de Resend ne gère pas les domaines (clé d'envoi seule)");
  });
  test("un 403 qui n'est pas « already » : même message sur la clé", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(403, { message: "Forbidden" });
    expect(await raison(ajouterDomaine("maymar.tn"))).toStartWith("La clé de Resend ne gère pas les domaines");
  });
  test("un 403 « already exists » : le message de Resend", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [] });
    routes[`POST ${RESEND}/domains`] = () => json(403, { message: "Domain maymar.tn already exists" });
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Resend : Domain maymar.tn already exists");
  });
  test("une autre erreur : son message, ou le code HTTP si le corps n'est pas du JSON", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(422, { message: "Invalid domain" });
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Resend : Invalid domain");
    routes[`GET ${RESEND}/domains`] = () => new Response("<html>panne</html>", { status: 502 });
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Resend : HTTP 502");
  });
  test("Resend injoignable : dit tel, sans lever", async () => {
    routes[`GET ${RESEND}/domains`] = () => { throw new Error("réseau coupé"); };
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Resend injoignable : réseau coupé");
    routes[`GET ${RESEND}/domains`] = () => { throw "délai"; };
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Resend injoignable : délai");
  });
  test("sans clé : rien n'est demandé", async () => {
    process.env.COURRIELS_ENVOI = "resend";
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("COURRIELS_ENVOI ne donne pas de clé");
    expect(appels).toHaveLength(0);
  });
  test("la création refusée : la raison", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, {});
    routes[`POST ${RESEND}/domains`] = () => json(422, { message: "Domain limit reached" });
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Resend : Domain limit reached");
  });
  test("le relais local parle comme Resend, à l'adresse de la base, sans clé", async () => {
    process.env.COURRIELS_ENVOI = "relais";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-essai.invalid/";
    routes["GET http://base-essai.invalid/email-dev/resend/domains"] = () => json(200, { data: [{ id: "loc_1", name: "maymar.tn" }] });
    routes["GET http://base-essai.invalid/email-dev/resend/domains/loc_1"] = () => json(200, domaineResend({ id: "loc_1" }));
    expect((await valeur(ajouterDomaine("maymar.tn"))).ref).toBe("loc_1");
    expect(appels[0].entetes.authorization).toBe("Bearer relais-local");
  });
});

const domaineBrevo = (p: Record<string, unknown> = {}) => ({
  domain_name: "maymar.tn", authenticated: false, verified: true,
  dns_records: {
    dkim_record: { type: "TXT", value: "k=rsa;p=MIGf", host_name: "mail._domainkey", status: true },
    brevo_code: { type: "txt", value: "brevo-code:abc123", host_name: "@", status: false },
    spf_record: { type: "TXT", value: "v=spf1 include:spf.brevo.com ~all", host_name: "", status: false },
  },
  ...p,
});

describe("ajouterDomaine — Brevo", () => {
  beforeEach(() => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
  });
  test("ajouté puis lu : les rôles en clair, les états, le DMARC conseillé", async () => {
    routes[`POST ${BREVO}/senders/domains`] = () => json(201, { id: 1 });
    routes[`GET ${BREVO}/senders/domains/maymar.tn`] = () => json(200, domaineBrevo());
    const v = await valeur(ajouterDomaine("maymar.tn"));
    expect(appels[0].corps).toEqual({ name: "maymar.tn" });
    expect(appels[0].entetes["api-key"]).toBe("xkeysib-1");
    expect(v).toEqual({
      ref: "maymar.tn",
      statut: "en_attente",
      enregistrements: [
        { role: "DKIM", type: "TXT", nom: "mail._domainkey.maymar.tn", valeur: "k=rsa;p=MIGf", etat: "ok" },
        { role: "Code Brevo", type: "TXT", nom: "maymar.tn", valeur: "brevo-code:abc123", etat: "attente" },
        { role: "SPF", type: "TXT", nom: "maymar.tn", valeur: "v=spf1 include:spf.brevo.com ~all", etat: "attente" },
        { role: "DMARC", type: "TXT", nom: "_dmarc.maymar.tn", valeur: "v=DMARC1; p=none;", etat: null, conseille: true },
      ],
    });
  });
  test("authentifié chez Brevo : vérifié ; le DMARC de Brevo remplace le conseillé ; une clé inconnue garde son nom", async () => {
    routes[`POST ${BREVO}/senders/domains`] = () => json(201, {});
    routes[`GET ${BREVO}/senders/domains/maymar.tn`] = () => json(200, {
      domain: "maymar.tn", authenticated: true,
      dns_records: { dmarc_record: { value: "v=DMARC1; p=none; rua=mailto:x@brevo.com", host_name: "_dmarc", status: true }, nouveau_record: { type: "CNAME", value: "x", host_name: "em" } },
    });
    const v = await valeur(ajouterDomaine("maymar.tn"));
    expect(v.statut).toBe("verifie");
    expect(v.enregistrements.map((e) => [e.role, e.type, e.nom, e.etat])).toEqual([
      ["DMARC", "TXT", "_dmarc.maymar.tn", "ok"],
      ["nouveau_record", "CNAME", "em.maymar.tn", "attente"],
    ]);
  });
  test("sans enregistrements ni nom : la référence est le domaine demandé", async () => {
    routes[`POST ${BREVO}/senders/domains`] = () => json(201, {});
    routes[`GET ${BREVO}/senders/domains/maymar.tn`] = () => json(200, {});
    expect(await valeur(ajouterDomaine("maymar.tn"))).toMatchObject({ ref: "maymar.tn", statut: "en_attente" });
  });
  test("déjà chez Brevo (« already exist ») : on le relit", async () => {
    routes[`POST ${BREVO}/senders/domains`] = () => json(400, { message: "Domain already exist" });
    routes[`GET ${BREVO}/senders/domains/maymar.tn`] = () => json(200, domaineBrevo());
    expect((await valeur(ajouterDomaine("maymar.tn"))).ref).toBe("maymar.tn");
  });
  test("une clé refusée (401) : dit tel, rien n'est relu", async () => {
    routes[`POST ${BREVO}/senders/domains`] = () => json(401, { message: "Key not found" });
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("La clé de Brevo est refusée.");
    expect(appels).toHaveLength(1);
  });
  test("une autre erreur : le message de Brevo, ou le code HTTP", async () => {
    routes[`POST ${BREVO}/senders/domains`] = () => json(400, { message: "Invalid domain name" });
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Brevo : Invalid domain name");
    routes[`POST ${BREVO}/senders/domains`] = () => new Response("", { status: 503 });
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Brevo : HTTP 503");
  });
  test("Brevo injoignable : dit tel", async () => {
    routes[`POST ${BREVO}/senders/domains`] = () => { throw new Error("réseau coupé"); };
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Brevo injoignable : réseau coupé");
    routes[`POST ${BREVO}/senders/domains`] = () => { throw "délai"; };
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Brevo injoignable : délai");
  });
  test("la lecture qui échoue après l'ajout : sa raison", async () => {
    routes[`POST ${BREVO}/senders/domains`] = () => json(201, {});
    routes[`GET ${BREVO}/senders/domains/maymar.tn`] = () => json(404, { message: "Domain not found" });
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Brevo : Domain not found");
  });
  test("sans clé : rien n'est demandé", async () => {
    process.env.COURRIELS_ENVOI = "brevo";
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("COURRIELS_ENVOI ne donne pas de clé");
    expect(appels).toHaveLength(0);
  });
});

describe("ajouterDomaine — l'aperçu et sans fournisseur", () => {
  test("l'aperçu : des enregistrements d'exemple, dits tels, à ne pas recopier", async () => {
    process.env.COURRIELS_ENVOI = "apercu";
    const v = await valeur(ajouterDomaine("maymar.tn"));
    expect(v.ref).toBe("apercu:maymar.tn");
    expect(v.statut).toBe("en_attente");
    expect(v.enregistrements.map((e) => [e.role, e.type, e.nom, e.exemple ?? false])).toEqual([
      ["SPF", "MX", "send.maymar.tn", true],
      ["SPF", "TXT", "send.maymar.tn", true],
      ["DKIM", "TXT", "resend._domainkey.maymar.tn", true],
      ["DMARC", "TXT", "_dmarc.maymar.tn", false],
    ]);
    expect(v.enregistrements[0].priorite).toBe(10);
    expect(v.enregistrements.every((e) => e.etat === null)).toBe(true);
    expect(appels).toHaveLength(0);
  });
  test("aucun fournisseur : rien ne peut partir d'un domaine", async () => {
    process.env.COURRIELS_ENVOI = "";
    expect(await raison(ajouterDomaine("maymar.tn"))).toBe("Aucun fournisseur d'e-mails n'est branché (COURRIELS_ENVOI) : rien ne peut partir d'un domaine.");
  });
});

describe("verifierDomaine — Resend, puis la lecture du DNS public", () => {
  const dns = (reponses: Record<string, string[] | number>) => (a: Appel) => {
    const u = new URL(a.url);
    const r = reponses[`${u.searchParams.get("type")} ${u.searchParams.get("name")}`];
    if (typeof r === "number") return new Response("", { status: r });
    return json(200, r ? { Answer: r.map((data) => ({ data })) } : {});
  };
  const resendVerifiable = () => {
    routes[`GET ${RESEND}/domains/dom_1`] = () => json(200, domaineResend());
    routes[`POST ${RESEND}/domains/dom_1/verify`] = () => json(200, { object: "domain", id: "dom_1" });
  };

  test("la vérification est demandée, puis l'état relu ; chaque enregistrement est cherché dans le DNS public", async () => {
    resendVerifiable();
    routes.DNS = dns({});
    await valeur(verifierDomaine("dom_1", "maymar.tn"));
    expect(appels.slice(0, 3).map((a) => `${a.methode} ${a.url}`)).toEqual([
      `GET ${RESEND}/domains/dom_1`, `POST ${RESEND}/domains/dom_1/verify`, `GET ${RESEND}/domains/dom_1`,
    ]);
    expect(appels.slice(3).map((a) => a.url)).toEqual([
      "https://cloudflare-dns.com/dns-query?name=send.maymar.tn&type=MX",
      "https://cloudflare-dns.com/dns-query?name=send.maymar.tn&type=TXT",
      "https://cloudflare-dns.com/dns-query?name=resend._domainkey.maymar.tn&type=TXT",
      "https://cloudflare-dns.com/dns-query?name=_dmarc.maymar.tn&type=TXT",
    ]);
    expect(appels[3].entetes.accept).toBe("application/dns-json");
  });
  test("un MX se lit priorité devant, un TXT en morceaux entre guillemets : tous deux reconnus", async () => {
    resendVerifiable();
    routes.DNS = dns({
      "MX send.maymar.tn": ["10 feedback-smtp.eu-west-1.amazonses.com."],
      "TXT send.maymar.tn": ['"v=spf1 include:amazonses.com" " ~all"'],
      "TXT _dmarc.maymar.tn": ['"v=DMARC1; p=quarantine; rua=mailto:dmarc@maymar.tn"'],
    });
    const v = await valeur(verifierDomaine("dom_1", "maymar.tn"));
    expect(v.enregistrements.map((e) => [e.role, e.type, e.vu])).toEqual([
      ["SPF", "MX", true], ["SPF", "TXT", true], ["DKIM", "TXT", false], ["DMARC", "TXT", true],
    ]);
  });
  test("le DMARC conseillé : un TXT posé à _dmarc qui n'est pas un DMARC ne compte pas", async () => {
    resendVerifiable();
    routes.DNS = dns({ "TXT _dmarc.maymar.tn": ['"v=spf1 -all"'] });
    const v = await valeur(verifierDomaine("dom_1", "maymar.tn"));
    expect(v.enregistrements[3].vu).toBe(false);
  });
  test("une valeur différente de celle attendue : pas vu", async () => {
    resendVerifiable();
    routes.DNS = dns({ "TXT resend._domainkey.maymar.tn": ['"p=AUTRECLE"'] });
    expect((await valeur(verifierDomaine("dom_1", "maymar.tn"))).enregistrements[2].vu).toBe(false);
  });
  test("le DNS public qui répond mal ou pas : « pas lu » (null), pas « absent »", async () => {
    resendVerifiable();
    routes.DNS = (a) => {
      if (a.url.includes("type=MX")) return new Response("", { status: 503 });
      if (a.url.includes("resend._domainkey")) throw new Error("délai");
      return json(200, {});
    };
    const v = await valeur(verifierDomaine("dom_1", "maymar.tn"));
    expect(v.enregistrements.map((e) => e.vu)).toEqual([null, false, null, false]);
  });
  test("sans référence : le domaine est d'abord retrouvé dans la liste", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [{ id: "dom_1", name: "maymar.tn" }] });
    resendVerifiable();
    routes.DNS = dns({});
    expect((await valeur(verifierDomaine(null, "maymar.tn"))).ref).toBe("dom_1");
    expect(appels[0].url).toBe(`${RESEND}/domains`);
  });
  test("sans référence et absent de Resend : « ajoutez-le d'abord »", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [] });
    expect(await raison(verifierDomaine(null, "maymar.tn"))).toBe("maymar.tn n'est pas chez Resend : ajoutez-le d'abord.");
  });
  test("la liste illisible : sa raison", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(500, { message: "Internal" });
    expect(await raison(verifierDomaine(null, "maymar.tn"))).toBe("Resend : Internal");
  });
  test("une référence est encodée dans l'adresse", async () => {
    routes[`GET ${RESEND}/domains/dom%2F1`] = () => json(200, domaineResend({ id: "dom/1" }));
    routes[`POST ${RESEND}/domains/dom%2F1/verify`] = () => json(200, {});
    routes.DNS = dns({});
    expect((await valeur(verifierDomaine("dom/1", "maymar.tn"))).ref).toBe("dom/1");
  });
  test("la lecture ou la vérification refusées : leur raison", async () => {
    routes[`GET ${RESEND}/domains/dom_1`] = () => json(404, { message: "Domain not found" });
    expect(await raison(verifierDomaine("dom_1", "maymar.tn"))).toBe("Resend : Domain not found");
    routes[`GET ${RESEND}/domains/dom_1`] = () => json(200, domaineResend());
    routes[`POST ${RESEND}/domains/dom_1/verify`] = () => json(429, { message: "Too many requests" });
    expect(await raison(verifierDomaine("dom_1", "maymar.tn"))).toBe("Resend : Too many requests");
  });
  test("la relecture après vérification qui échoue : sa raison", async () => {
    let lectures = 0;
    routes[`GET ${RESEND}/domains/dom_1`] = () => (++lectures === 1 ? json(200, domaineResend()) : json(500, { message: "Relecture impossible" }));
    routes[`POST ${RESEND}/domains/dom_1/verify`] = () => json(200, {});
    expect(await raison(verifierDomaine("dom_1", "maymar.tn"))).toBe("Resend : Relecture impossible");
  });
  test("le relais local : pas de lecture du DNS public (en local)", async () => {
    process.env.COURRIELS_ENVOI = "relais";
    routes["GET http://base-essai.invalid/email-dev/resend/domains/dom_1"] = () => json(200, domaineResend());
    routes["POST http://base-essai.invalid/email-dev/resend/domains/dom_1/verify"] = () => json(200, {});
    const v = await valeur(verifierDomaine("dom_1", "maymar.tn"));
    expect(appels.some((a) => a.url.includes("cloudflare-dns"))).toBe(false);
    expect(v.enregistrements.every((e) => e.vu === undefined)).toBe(true);
  });
});

describe("verifierDomaine — Brevo, l'aperçu, sans fournisseur", () => {
  test("Brevo : l'authentification demandée (PUT), puis l'état relu et le DNS lu", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    routes[`PUT ${BREVO}/senders/domains/maymar.tn/authenticate`] = () => json(200, { domain_name: "maymar.tn", message: "ok" });
    routes[`GET ${BREVO}/senders/domains/maymar.tn`] = () => json(200, domaineBrevo({ authenticated: true }));
    routes.DNS = (a) => json(200, a.url.includes("mail._domainkey") ? { Answer: [{ data: '"k=rsa;p=MIGf"' }] } : {});
    const v = await valeur(verifierDomaine(null, "maymar.tn"));
    expect(appels[0].methode).toBe("PUT");
    expect(v.statut).toBe("verifie");
    expect(v.enregistrements.map((e) => [e.role, e.vu])).toEqual([["DKIM", true], ["Code Brevo", false], ["SPF", false], ["DMARC", false]]);
  });
  test("Brevo : « pas encore authentifié » n'arrête pas la lecture", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    routes[`PUT ${BREVO}/senders/domains/maymar.tn/authenticate`] = () => json(400, { message: "Domain could not be authenticated" });
    routes[`GET ${BREVO}/senders/domains/maymar.tn`] = () => json(200, domaineBrevo());
    routes.DNS = () => json(200, {});
    expect((await valeur(verifierDomaine(null, "maymar.tn"))).statut).toBe("en_attente");
  });
  test("Brevo : une autre erreur à l'authentification est rendue", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    routes[`PUT ${BREVO}/senders/domains/maymar.tn/authenticate`] = () => json(401, {});
    expect(await raison(verifierDomaine(null, "maymar.tn"))).toBe("La clé de Brevo est refusée.");
  });
  test("Brevo : la relecture qui échoue est rendue", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    routes[`PUT ${BREVO}/senders/domains/maymar.tn/authenticate`] = () => json(200, {});
    routes[`GET ${BREVO}/senders/domains/maymar.tn`] = () => json(500, { message: "Erreur interne" });
    expect(await raison(verifierDomaine(null, "maymar.tn"))).toBe("Brevo : Erreur interne");
  });
  test("l'aperçu : des exemples, et le DNS public lu pour de vrai (un exemple posé n'est pas comparé)", async () => {
    process.env.COURRIELS_ENVOI = "apercu";
    routes.DNS = (a) => {
      const u = new URL(a.url);
      if (u.searchParams.get("type") === "MX") return json(200, { Answer: [{ data: "10 feedback-smtp.eu-west-1.amazonses.com." }] });
      if (u.searchParams.get("name") === "_dmarc.maymar.tn") return json(200, { Answer: [{ data: '"v=DMARC1; p=none"' }] });
      return json(200, {});
    };
    const v = await valeur(verifierDomaine("apercu:maymar.tn", "maymar.tn"));
    expect(v.enregistrements.map((e) => e.vu)).toEqual([null, false, false, true]);
  });
  test("aucun fournisseur : rien ne peut partir d'un domaine", async () => {
    process.env.COURRIELS_ENVOI = "";
    expect(await raison(verifierDomaine("dom_1", "maymar.tn"))).toStartWith("Aucun fournisseur d'e-mails n'est branché");
    expect(appels).toHaveLength(0);
  });
});

describe("domainePlateforme — le domaine de l'adresse d'expédition de SkanEcom", () => {
  test("chez Resend : son statut (le domaine en minuscules)", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_test:Bonjour@SkanEcom.TN";
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [{ id: "dom_p", name: "skanecom.tn" }] });
    routes[`GET ${RESEND}/domains/dom_p`] = () => json(200, { id: "dom_p", name: "skanecom.tn", status: "verified", records: [] });
    expect(await domainePlateforme()).toEqual({ domaine: "skanecom.tn", statut: "verifie", raison: null });
    expect(appels.some((a) => a.url.includes("cloudflare-dns"))).toBe(false);
  });
  test("absent de Resend : la raison le dit", async () => {
    routes[`GET ${RESEND}/domains`] = () => json(200, { data: [] });
    expect(await domainePlateforme()).toEqual({ domaine: "skanecom.tn", statut: null, raison: "skanecom.tn n'est pas chez Resend : ajoutez-le d'abord." });
  });
  test("chez Brevo : son statut", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    routes[`GET ${BREVO}/senders/domains/skanecom.tn`] = () => json(200, { domain_name: "skanecom.tn", authenticated: true, dns_records: {} });
    expect(await domainePlateforme()).toEqual({ domaine: "skanecom.tn", statut: "verifie", raison: null });
  });
  test("l'aperçu ou le relais : le domaine, sans statut ni appel", async () => {
    process.env.COURRIELS_ENVOI = "apercu::bonjour@skanecom.tn";
    expect(await domainePlateforme()).toEqual({ domaine: "skanecom.tn", statut: null, raison: null });
    process.env.COURRIELS_ENVOI = "relais::bonjour@skanecom.tn";
    expect(await domainePlateforme()).toEqual({ domaine: "skanecom.tn", statut: null, raison: null });
    expect(appels).toHaveLength(0);
  });
  test("sans adresse d'expédition (ou sans « @ ») : pas de domaine", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_test:";
    expect(await domainePlateforme()).toEqual({ domaine: null, statut: null, raison: null });
    process.env.COURRIELS_ENVOI = "resend:re_test:skanecom.tn";
    expect(await domainePlateforme()).toEqual({ domaine: null, statut: null, raison: null });
    expect(appels).toHaveLength(0);
  });
});
