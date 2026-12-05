import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import {
  acheterDomaine,
  adresseProvisoire,
  brancherDomaine,
  configDomaines,
  etatDomaine,
  gabaritProvisoire,
  hotePlateforme,
  provisoireReservee,
  verifierAchat,
} from "@/lib/console/domaines-cloudflare";

/* Les domaines des boutiques chez Cloudflare : les secrets lus (zone, compte,
   relais local), les adresses provisoires (maymar.skanecom.com) et les noms
   que la plateforme garde, puis les appels à l'API — Cloudflare est ici un
   faux `fetch`, aucun appel ne sort. */

const ENV = [
  "CLOUDFLARE_DOMAINES", "CLOUDFLARE_REGISTRAR", "NEXT_PUBLIC_CIBLE_DNS", "NEXT_PUBLIC_DOMAINE_BOUTIQUES",
  "NEXT_PUBLIC_CONSOLE_HOTE", "NEXT_PUBLIC_GESTION_HOTE", "NEXT_PUBLIC_FICHIERS_URL", "NEXT_PUBLIC_SUPABASE_URL",
] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;

type Envoi = { url: string; methode: string; entetes: Headers; corps: unknown };
let envois: Envoi[] = [];
let reponse: (e: Envoi) => Response | Promise<Response> = () => Response.json({ success: true, result: null });

beforeEach(() => {
  for (const k of ENV) delete process.env[k];
  envois = [];
  reponse = () => Response.json({ success: true, result: null });
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const e: Envoi = { url: String(url), methode: init?.method ?? "GET", entetes: new Headers(init?.headers), corps: init?.body ? JSON.parse(String(init.body)) : undefined };
    envois.push(e);
    return reponse(e);
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

describe("configDomaines — les secrets lus, jamais devinés", () => {
  test("sans secret : « aucun », sans identifiant ni jeton", () => {
    expect(configDomaines()).toEqual({
      saas: { mode: "aucun", id: "", jeton: "" },
      registrar: { mode: "aucun", id: "", jeton: "" },
      cible: null,
      racine: null,
    });
  });

  test("« zone:<id>:<jeton> » branche Cloudflare for SaaS ; « compte:<id>:<jeton> » le Registrar", () => {
    process.env.CLOUDFLARE_DOMAINES = "  zone:z123:tok-zone  ";
    process.env.CLOUDFLARE_REGISTRAR = "compte:a456:tok-compte";
    const c = configDomaines();
    expect(c.saas).toEqual({ mode: "cloudflare", id: "z123", jeton: "tok-zone" });
    expect(c.registrar).toEqual({ mode: "cloudflare", id: "a456", jeton: "tok-compte" });
  });

  test("un secret du mauvais genre, ou incomplet, ne branche rien", () => {
    process.env.CLOUDFLARE_DOMAINES = "compte:a456:tok";
    process.env.CLOUDFLARE_REGISTRAR = "compte:a456";
    expect(configDomaines().saas.mode).toBe("aucun");
    expect(configDomaines().registrar.mode).toBe("aucun");
    process.env.CLOUDFLARE_DOMAINES = "zone::tok";
    expect(configDomaines().saas.mode).toBe("aucun");
  });

  test("« relais » : le simulateur local, sous un jeton de développement", () => {
    process.env.CLOUDFLARE_DOMAINES = "relais";
    process.env.CLOUDFLARE_REGISTRAR = " relais ";
    expect(configDomaines().saas).toEqual({ mode: "relais", id: "dev", jeton: "relais-local-cloudflare" });
    expect(configDomaines().registrar.mode).toBe("relais");
  });

  test("la cible et la racine sont nettoyées (espaces, majuscules) ; vides, elles valent null", () => {
    process.env.NEXT_PUBLIC_CIBLE_DNS = "  Cible.SkanEcom.com ";
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = " SkanEcom.com";
    expect(configDomaines()).toMatchObject({ cible: "cible.skanecom.com", racine: "skanecom.com" });
    process.env.NEXT_PUBLIC_CIBLE_DNS = "   ";
    expect(configDomaines().cible).toBeNull();
  });
});

describe("les adresses provisoires (maymar.skanecom.com)", () => {
  test("sans réglage : ni gabarit ni adresse provisoire", () => {
    expect(gabaritProvisoire()).toBeNull();
    expect(adresseProvisoire("maymar")).toBeNull();
    expect(provisoireReservee("maymar")).toBe(false);
  });

  test("« skanecom.com » donne le gabarit « *.skanecom.com » et l'adresse « maymar.skanecom.com »", () => {
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "skanecom.com";
    expect(gabaritProvisoire()).toBe("*.skanecom.com");
    expect(adresseProvisoire("maymar")).toBe("maymar.skanecom.com");
  });

  test("un gabarit à étoile est pris tel quel (« *-apercu.skanecom.com » → « maymar-apercu.skanecom.com »)", () => {
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "*-apercu.skanecom.com";
    expect(gabaritProvisoire()).toBe("*-apercu.skanecom.com");
    expect(adresseProvisoire("maymar")).toBe("maymar-apercu.skanecom.com");
  });

  test("sans identifiant, pas d'adresse", () => {
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "skanecom.com";
    expect(adresseProvisoire("")).toBeNull();
  });
});

describe("provisoireReservee — les adresses que la plateforme garde pour elle", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "skanecom.com";
  });

  test("une boutique ordinaire peut prendre son adresse", () => {
    expect(provisoireReservee("maymar")).toBe(false);
    expect(provisoireReservee("dar-alia")).toBe(false);
  });

  test("les noms réservés (www, console, api, mail, apercu…) ne se prennent pas", () => {
    for (const s of ["www", "app", "console", "gestion", "admin", "api", "photos", "mail", "status", "apercu", "demo", "skanecom"]) {
      expect(provisoireReservee(s)).toBe(true);
    }
  });

  test("l'adresse de la console ou du backoffice, réglée à part, est gardée", () => {
    process.env.NEXT_PUBLIC_CONSOLE_HOTE = " Pilote.SkanEcom.com ";
    process.env.NEXT_PUBLIC_GESTION_HOTE = "boutiques.skanecom.com";
    expect(provisoireReservee("pilote")).toBe(true);
    expect(provisoireReservee("boutiques")).toBe(true);
  });

  test("l'hôte des photos est gardé ; une adresse de photos illisible n'empêche rien", () => {
    process.env.NEXT_PUBLIC_FICHIERS_URL = "https://images-cdn.skanecom.com/public";
    expect(provisoireReservee("images-cdn")).toBe(true);
    process.env.NEXT_PUBLIC_FICHIERS_URL = "pas une adresse";
    expect(provisoireReservee("images-cdn")).toBe(false);
  });

  test("en production, « <x>-apercu » est la forme des adresses de l'aperçu : refusée", () => {
    expect(provisoireReservee("maymar-apercu")).toBe(true);
  });

  test("sur l'aperçu (gabarit « *-apercu »), un identifiant en « -apercu » ne prend rien à la production", () => {
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "*-apercu.skanecom.com";
    expect(provisoireReservee("maymar-apercu")).toBe(false);
    // « www » y devient « www-apercu » : ce n'est plus le nom réservé.
    expect(provisoireReservee("www")).toBe(false);
  });
});

describe("hotePlateforme — un hôte que la plateforme sert elle-même", () => {
  test("localhost et les .localhost, toujours", () => {
    expect(hotePlateforme("localhost")).toBe(true);
    expect(hotePlateforme("maymar.localhost")).toBe(true);
  });

  test("sans gabarit, un autre hôte n'est pas à la plateforme", () => {
    expect(hotePlateforme("maymar.skanecom.com")).toBe(false);
  });

  test("une adresse provisoire du gabarit est à la plateforme ; un domaine du commerçant non", () => {
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "skanecom.com";
    expect(hotePlateforme("maymar.skanecom.com")).toBe(true);
    expect(hotePlateforme("dar-alia-2.skanecom.com")).toBe(true);
    expect(hotePlateforme("maymar.tn")).toBe(false);
    expect(hotePlateforme("www.maymar.tn")).toBe(false);
  });

  test("le domaine nu, un sous-sous-domaine ou un identifiant mal formé ne sont pas des adresses provisoires", () => {
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "skanecom.com";
    expect(hotePlateforme("skanecom.com")).toBe(false);
    expect(hotePlateforme(".skanecom.com")).toBe(false);
    expect(hotePlateforme("a.b.skanecom.com")).toBe(false);
    expect(hotePlateforme("-maymar.skanecom.com")).toBe(false);
    expect(hotePlateforme("maymar-.skanecom.com")).toBe(false);
    expect(hotePlateforme("Maymar.skanecom.com")).toBe(false);
    expect(hotePlateforme("maymar.skanecom.com.pirate.tn")).toBe(false);
  });

  test("l'identifiant fait 48 caractères au plus", () => {
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "skanecom.com";
    expect(hotePlateforme(`${"a".repeat(48)}.skanecom.com`)).toBe(true);
    expect(hotePlateforme(`${"a".repeat(49)}.skanecom.com`)).toBe(false);
  });

  test("avec le gabarit de l'aperçu, seule la forme « <x>-apercu.skanecom.com » est à la plateforme", () => {
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "*-apercu.skanecom.com";
    expect(hotePlateforme("maymar-apercu.skanecom.com")).toBe(true);
    expect(hotePlateforme("maymar.skanecom.com")).toBe(false);
  });
});

describe("brancherDomaine — le nom personnalisé créé chez Cloudflare", () => {
  const nomCf = (p: Record<string, unknown> = {}) => ({
    id: "ch_1", hostname: "www.maymar.tn", status: "pending",
    ownership_verification: { type: "txt", name: "_cf-custom-hostname.www.maymar.tn", value: "5b2f-9c" },
    verification_errors: ["custom hostname does not CNAME to this zone."],
    ...p,
  });

  test("sans secret : « non_branche », et rien ne part", async () => {
    expect(await brancherDomaine("www.maymar.tn")).toEqual({ ok: false, raison: "non_branche" });
    expect(envois).toHaveLength(0);
  });

  test("branché : POST sur la zone, certificat DV par HTTP, jeton en Bearer", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok-zone";
    process.env.NEXT_PUBLIC_CIBLE_DNS = "cible.skanecom.com";
    reponse = () => Response.json({ success: true, result: nomCf() });
    const r = await brancherDomaine("www.maymar.tn");
    expect(envois[0].url).toBe("https://api.cloudflare.com/client/v4/zones/z123/custom_hostnames");
    expect(envois[0].methode).toBe("POST");
    expect(envois[0].entetes.get("authorization")).toBe("Bearer tok-zone");
    expect(envois[0].entetes.get("content-type")).toBe("application/json");
    expect(envois[0].corps).toEqual({ hostname: "www.maymar.tn", ssl: { method: "http", type: "dv" } });
    expect(r).toEqual({
      ok: true,
      valeur: {
        ref: "ch_1", statut: "a_poser",
        enregistrements: [
          { type: "CNAME", nom: "www.maymar.tn", valeur: "cible.skanecom.com", role: "Mène la vitrine" },
          { type: "TXT", nom: "_cf-custom-hostname.www.maymar.tn", valeur: "5b2f-9c", role: "Prouve le domaine" },
        ],
        erreurs: ["custom hostname does not CNAME to this zone."],
      },
    });
  });

  test("sans cible réglée, le CNAME le dit plutôt que d'inventer une adresse", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    reponse = () => Response.json({ success: true, result: nomCf({ ownership_verification: undefined, verification_errors: undefined }) });
    const r = await brancherDomaine("www.maymar.tn");
    expect(r.ok && r.valeur.enregistrements).toEqual([{ type: "CNAME", nom: "www.maymar.tn", valeur: "(la cible de la plateforme)", role: "Mène la vitrine" }]);
    expect(r.ok && r.valeur.erreurs).toEqual([]);
  });

  test("le statut de Cloudflare se lit : active → actif ; blocked, moved, deleted → refusé ; le reste → à poser", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    const statutDe = async (status: string) => {
      reponse = () => Response.json({ success: true, result: nomCf({ status }) });
      const r = await brancherDomaine("www.maymar.tn");
      return r.ok ? r.valeur.statut : null;
    };
    expect(await statutDe("active")).toBe("actif");
    expect(await statutDe("blocked")).toBe("refuse");
    expect(await statutDe("moved")).toBe("refuse");
    expect(await statutDe("deleted")).toBe("refuse");
    expect(await statutDe("pending")).toBe("a_poser");
  });

  test("un TXT sans valeur n'est pas proposé", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    reponse = () => Response.json({ success: true, result: nomCf({ ownership_verification: { name: "_cf.www.maymar.tn" } }) });
    const r = await brancherDomaine("www.maymar.tn");
    expect(r.ok && r.valeur.enregistrements.map((e) => e.type)).toEqual(["CNAME"]);
  });

  test("Cloudflare refuse : sa première raison est rendue telle quelle", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    reponse = () => Response.json({ success: false, errors: [{ code: 1406, message: "Duplicate custom hostname found." }, { message: "autre" }] }, { status: 409 });
    expect(await brancherDomaine("www.maymar.tn")).toEqual({ ok: false, raison: "Duplicate custom hostname found." });
  });

  test("une réponse illisible : « Cloudflare répond <statut> »", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    reponse = () => new Response("<html>502 Bad Gateway</html>", { status: 502 });
    expect(await brancherDomaine("www.maymar.tn")).toEqual({ ok: false, raison: "Cloudflare répond 502" });
  });

  test("un 200 qui ne dit pas « success » n'est pas un succès", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    reponse = () => Response.json({ result: nomCf() });
    expect(await brancherDomaine("www.maymar.tn")).toEqual({ ok: false, raison: "Cloudflare répond 200" });
  });

  test("le réseau coupé : « Cloudflare ne répond pas (réseau) »", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    reponse = () => { throw new TypeError("fetch failed"); };
    expect(await brancherDomaine("www.maymar.tn")).toEqual({ ok: false, raison: "Cloudflare ne répond pas (réseau)" });
  });

  test("en local, le relais de la base tient lieu de Cloudflare (barres finales retirées)", async () => {
    process.env.CLOUDFLARE_DOMAINES = "relais";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://relais-essai.invalid:54321//";
    reponse = () => Response.json({ success: true, result: nomCf({ status: "active" }) });
    const r = await brancherDomaine("www.maymar.tn");
    expect(envois[0].url).toBe("http://relais-essai.invalid:54321/cloudflare-dev/client/v4/zones/dev/custom_hostnames");
    expect(envois[0].entetes.get("authorization")).toBe("Bearer relais-local-cloudflare");
    expect(r.ok && r.valeur.statut).toBe("actif");
  });
});

describe("etatDomaine — où en est-il chez Cloudflare", () => {
  test("le nom est cherché par son hôte, encodé dans l'adresse", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    reponse = () => Response.json({ success: true, result: [{ id: "ch_1", hostname: "www.maymar.tn", status: "active" }] });
    const r = await etatDomaine("www.maymar.tn");
    expect(envois[0].methode).toBe("GET");
    expect(envois[0].url).toBe("https://api.cloudflare.com/client/v4/zones/z123/custom_hostnames?hostname=www.maymar.tn");
    expect(envois[0].corps).toBeUndefined();
    expect(r.ok && r.valeur?.statut).toBe("actif");
  });

  test("un hôte à caractères spéciaux est encodé", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    reponse = () => Response.json({ success: true, result: [] });
    await etatDomaine("a&b=c.tn");
    expect(envois[0].url).toEndWith("?hostname=a%26b%3Dc.tn");
  });

  test("inconnu chez Cloudflare : null (rien n'est branché)", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    reponse = () => Response.json({ success: true, result: [] });
    expect(await etatDomaine("www.maymar.tn")).toEqual({ ok: true, valeur: null });
  });

  test("sans secret : « non_branche »", async () => {
    expect(await etatDomaine("www.maymar.tn")).toEqual({ ok: false, raison: "non_branche" });
  });
});

describe("verifierAchat — disponible, et à quel prix, juste avant d'acheter", () => {
  test("vingt noms au plus partent au Registrar, par le compte", async () => {
    process.env.CLOUDFLARE_REGISTRAR = "compte:a456:tok-compte";
    reponse = () => Response.json({ success: true, result: { domains: [] } });
    const noms = Array.from({ length: 25 }, (_, i) => `maymar${i}.com`);
    await verifierAchat(noms);
    expect(envois[0].url).toBe("https://api.cloudflare.com/client/v4/accounts/a456/registrar/domain-check");
    expect(envois[0].entetes.get("authorization")).toBe("Bearer tok-compte");
    expect((envois[0].corps as { domains: string[] }).domains).toEqual(noms.slice(0, 20));
  });

  test("chaque nom : achetable avec son prix et sa devise, ou la raison en français", async () => {
    process.env.CLOUDFLARE_REGISTRAR = "compte:a456:tok";
    reponse = () => Response.json({ success: true, result: { domains: [
      { name: "maymar.com", registrable: true, pricing: { currency: "USD", registration_cost: "10.44" } },
      { name: "google.com", registrable: false, reason: "domain_unavailable" },
      { name: "maymar.tn", registrable: false, reason: "extension_not_supported" },
      { name: "maymar.io", registrable: false, reason: "extension_not_supported_via_api" },
      { name: "maymar.gov", registrable: false, reason: "extension_disallows_registration" },
      { name: "maymar.xyz", registrable: false, reason: "raison_nouvelle" },
      { name: "maymar.net", registrable: false },
      { name: "maymar.org", registrable: true },
    ] } });
    const r = await verifierAchat(["maymar.com"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valeur[0]).toEqual({ nom: "maymar.com", achetable: true, prix: "10.44", devise: "USD", raison: null });
    expect(r.valeur.map((v) => v.raison)).toEqual([
      null,
      "déjà pris",
      "un .tn s'achète chez un registrar tunisien agréé, puis se branche ici",
      "pas encore vendu d'un geste (à acheter dans le tableau de bord de Cloudflare)",
      "cette extension n'accepte pas d'achat",
      "raison_nouvelle",
      null,
      null,
    ]);
    expect(r.valeur[7]).toMatchObject({ achetable: true, prix: null, devise: null });
  });

  test("sans secret du Registrar : « non_branche »", async () => {
    process.env.CLOUDFLARE_DOMAINES = "zone:z123:tok";
    expect(await verifierAchat(["maymar.com"])).toEqual({ ok: false, raison: "non_branche" });
  });

  test("un refus de Cloudflare est rendu tel quel", async () => {
    process.env.CLOUDFLARE_REGISTRAR = "compte:a456:tok";
    reponse = () => Response.json({ success: false, errors: [{ message: "Authentication error" }] }, { status: 403 });
    expect(await verifierAchat(["maymar.com"])).toEqual({ ok: false, raison: "Authentication error" });
  });
});

describe("acheterDomaine — l'enregistrement, facturé au compte de SkanEcom", () => {
  test("POST de l'enregistrement ; le statut rendu, ou « en_cours » s'il n'est pas dit", async () => {
    process.env.CLOUDFLARE_REGISTRAR = "compte:a456:tok";
    reponse = () => Response.json({ success: true, result: { domain_name: "maymar.com" } });
    expect(await acheterDomaine("maymar.com")).toEqual({ ok: true, valeur: { nom: "maymar.com", statut: "en_cours" } });
    expect(envois[0].url).toBe("https://api.cloudflare.com/client/v4/accounts/a456/registrar/registrations");
    expect(envois[0].methode).toBe("POST");
    expect(envois[0].corps).toEqual({ domain_name: "maymar.com" });
    reponse = () => Response.json({ success: true, result: { domain_name: "maymar.com", status: "registered" } });
    expect(await acheterDomaine("maymar.com")).toEqual({ ok: true, valeur: { nom: "maymar.com", statut: "registered" } });
  });

  test("un achat refusé ne prétend rien", async () => {
    process.env.CLOUDFLARE_REGISTRAR = "compte:a456:tok";
    reponse = () => Response.json({ success: false, errors: [{ message: "Insufficient funds" }] }, { status: 402 });
    expect(await acheterDomaine("maymar.com")).toEqual({ ok: false, raison: "Insufficient funds" });
  });

  test("sans secret : rien n'est acheté, rien ne part", async () => {
    expect(await acheterDomaine("maymar.com")).toEqual({ ok: false, raison: "non_branche" });
    expect(envois).toHaveLength(0);
  });
});
