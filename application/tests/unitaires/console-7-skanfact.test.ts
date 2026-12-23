import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { createHash } from "node:crypto";

/* SkanFact, la facturation des clients de SkanEcom (lib/console/skanfact.ts) :
   la configuration lue dans les secrets du Worker, les montants en texte
   décimal (jamais repassés par un nombre à virgule), les jours à Tunis, et
   les appels à l'API — un faux `fetch` tient lieu de SkanFact et de la base.
   L'hôte du backoffice (lib/console/portes.ts) est lu à l'import : il est
   simulé, puis rendu à la fin. */

const ENV = [
  "SKANFACT_URL", "SKANFACT_ENTREPRISE", "SKANFACT_CLE", "SKANFACT_SECRET", "PORT",
  "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY",
] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;

const vraiesPortes = { ...(await import("@/lib/console/portes")) };
let hoteGestion = "app.skanecom.com";
const poserHote = (h: string) => {
  hoteGestion = h;
  mock.module("@/lib/console/portes", () => ({ ...vraiesPortes, HOTE_GESTION: hoteGestion }));
};
poserHote("app.skanecom.com");

const sf = await import("@/lib/console/skanfact");
const {
  PERIODES, SEUIL_RETARD_JOURS, COOKIE_ETAT_SKANFACT, accueilSkanFact, adresseRetourSkanFact, adresseSkanFact, changerContrat,
  chercherClients, configSkanFact, contratsDuClient, creerContrat, empreinteSecret, facturesAPayer, jourLisible, joursDepuis,
  lienEcran, montant, objetLisible, prixHT, relire, secretPartenaire, situationDe,
} = sf;

const remettreEnv = () => {
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
};
afterAll(() => {
  mock.module("@/lib/console/portes", () => vraiesPortes);
  globalThis.fetch = fetchAvant;
  remettreEnv();
});

const ESPACE = "\u202f"; // l'espace fine insécable des milliers
const INS = "\u00a0"; // l'espace insécable avant le symbole
const CONFIG = { url: "https://skanfact.essai.invalid", entreprise: "skan ecom/1", cle: "cle-lecture" };
const BASE = "http://base-essai.invalid";

describe("la configuration lue dans les secrets du Worker", () => {
  beforeEach(() => {
    for (const k of ["SKANFACT_URL", "SKANFACT_ENTREPRISE", "SKANFACT_CLE", "SKANFACT_SECRET"]) delete process.env[k];
  });
  afterEach(remettreEnv);

  test("adresseSkanFact : l'adresse sans barre finale ni espaces", () => {
    process.env.SKANFACT_URL = "  https://skanfact.tn///  ";
    expect(adresseSkanFact()).toBe("https://skanfact.tn");
    process.env.SKANFACT_URL = "http://localhost:4300";
    expect(adresseSkanFact()).toBe("http://localhost:4300");
  });

  test("adresseSkanFact : rien, « aucune » ou une adresse sans http(s) ne donnent pas d'adresse", () => {
    expect(adresseSkanFact()).toBeNull();
    process.env.SKANFACT_URL = "aucune";
    expect(adresseSkanFact()).toBeNull();
    process.env.SKANFACT_URL = "ftp://skanfact.tn";
    expect(adresseSkanFact()).toBeNull();
    process.env.SKANFACT_URL = "https:///chemin";
    expect(adresseSkanFact()).toBeNull();
    process.env.SKANFACT_URL = "skanfact.tn";
    expect(adresseSkanFact()).toBeNull();
  });

  test("configSkanFact : les trois secrets posés, nettoyés de leurs espaces", () => {
    process.env.SKANFACT_URL = "https://skanfact.tn/";
    process.env.SKANFACT_ENTREPRISE = "  ent-1 ";
    process.env.SKANFACT_CLE = " cle-2\n";
    expect(configSkanFact()).toEqual({ url: "https://skanfact.tn", entreprise: "ent-1", cle: "cle-2" });
  });

  test("configSkanFact : un seul secret manquant ou vide, et la console ne lit rien", () => {
    process.env.SKANFACT_URL = "https://skanfact.tn";
    process.env.SKANFACT_ENTREPRISE = "ent-1";
    expect(configSkanFact()).toBeNull();
    process.env.SKANFACT_CLE = "   ";
    expect(configSkanFact()).toBeNull();
    process.env.SKANFACT_CLE = "cle-2";
    process.env.SKANFACT_URL = "aucune";
    expect(configSkanFact()).toBeNull();
    process.env.SKANFACT_URL = "https://skanfact.tn";
    process.env.SKANFACT_ENTREPRISE = "";
    expect(configSkanFact()).toBeNull();
  });

  test("secretPartenaire : 32 caractères au moins, espaces ôtés", () => {
    process.env.SKANFACT_SECRET = ` ${"a".repeat(32)} `;
    expect(secretPartenaire()).toBe("a".repeat(32));
    process.env.SKANFACT_SECRET = "a".repeat(31);
    expect(secretPartenaire()).toBeNull();
    process.env.SKANFACT_SECRET = ` ${"a".repeat(31)}  `;
    expect(secretPartenaire()).toBeNull();
    delete process.env.SKANFACT_SECRET;
    expect(secretPartenaire()).toBeNull();
  });

  test("empreinteSecret : la même que `printf %s \"$SECRET\" | sha256sum`", async () => {
    const secret = "f3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    process.env.SKANFACT_SECRET = `  ${secret}\n`;
    const attendue = createHash("sha256").update(secret).digest("hex");
    expect(await empreinteSecret()).toBe(attendue);
    expect(attendue).toMatch(/^[0-9a-f]{64}$/);
  });

  test("empreinteSecret : sans secret valable, pas d'empreinte", async () => {
    process.env.SKANFACT_SECRET = "trop-court";
    expect(await empreinteSecret()).toBeNull();
  });

  test("empreinteSecret : un secret accentué est haché en UTF-8", async () => {
    const secret = "clé-très-secrète-de-skanecom-ééééé";
    process.env.SKANFACT_SECRET = secret;
    expect(await empreinteSecret()).toBe(createHash("sha256").update(secret, "utf8").digest("hex"));
  });

  test("le cookie de « Connecter SkanFact » a son nom fixe", () => {
    expect(COOKIE_ETAT_SKANFACT).toBe("skanecom_skanfact_etat");
  });
});

describe("adresseRetourSkanFact — la page de retour, à l'adresse du backoffice", () => {
  afterEach(() => {
    poserHote("app.skanecom.com");
    remettreEnv();
  });

  test("en ligne : en https, sur /skanfact/retour", () => {
    poserHote("app.skanecom.com");
    expect(adresseRetourSkanFact()).toBe("https://app.skanecom.com/skanfact/retour");
  });

  test("en local : en http, au port de l'application (4200 par défaut)", () => {
    delete process.env.PORT;
    poserHote("gestion.localhost");
    expect(adresseRetourSkanFact()).toBe("http://gestion.localhost:4200/skanfact/retour");
    poserHote("localhost");
    process.env.PORT = "3000";
    expect(adresseRetourSkanFact()).toBe("http://localhost:3000/skanfact/retour");
  });

  test("sans hôte réglé, ou un hôte mal formé : pas d'adresse", () => {
    poserHote("");
    expect(adresseRetourSkanFact()).toBeNull();
    poserHote("app.skanecom.com/chemin");
    expect(adresseRetourSkanFact()).toBeNull();
    poserHote("App.SkanEcom.com");
    expect(adresseRetourSkanFact()).toBeNull();
  });
});

describe("prixHT — un prix de SkanFact écrit au millime", () => {
  test("« 75.5 » s'écrit 75.500, « 75 » s'écrit 75.000", () => {
    expect(prixHT("75.5")).toBe("75.500");
    expect(prixHT("75")).toBe("75.000");
    expect(prixHT("75.")).toBe("75.000");
    expect(prixHT("0.1")).toBe("0.100");
  });

  test("les zéros au-delà du millime s'ôtent", () => {
    expect(prixHT("12.500000")).toBe("12.500");
    expect(prixHT("210.084000")).toBe("210.084");
    expect(prixHT("1.2340")).toBe("1.234");
    expect(prixHT("0.000000")).toBe("0.000");
  });

  test("au-delà du millime, un prix exact reste exact (aucun arrondi)", () => {
    expect(prixHT("210.084034")).toBe("210.084034");
    expect(prixHT("0.0005")).toBe("0.0005");
    expect(prixHT("99.123450")).toBe("99.12345");
  });

  test("les espaces autour sont ignorés", () => {
    expect(prixHT("  75.5 ")).toBe("75.500");
  });

  test("ce qui n'est pas un prix positif en texte décimal est rendu tel quel", () => {
    expect(prixHT("-5")).toBe("-5");
    expect(prixHT("75,5")).toBe("75,5");
    expect(prixHT("")).toBe("");
    expect(prixHT("abc")).toBe("abc");
    expect(prixHT(".5")).toBe(".5");
  });
});

describe("objetLisible — les marques de l'objet d'un contrat", () => {
  test("« {mois} » et « {annee} » deviennent ‹mois› et ‹année›, partout dans l'objet", () => {
    expect(objetLisible("Abonnement {mois} {annee}")).toBe("Abonnement ‹mois› ‹année›");
    expect(objetLisible("{mois} — rappel {mois}")).toBe("‹mois› — rappel ‹mois›");
  });

  test("un objet sans marque est rendu tel quel", () => {
    expect(objetLisible("Formule Essentielle")).toBe("Formule Essentielle");
    expect(objetLisible("")).toBe("");
  });

  test("une marque inconnue ou mal écrite n'est pas touchée", () => {
    expect(objetLisible("{jour} {Mois} {année}")).toBe("{jour} {Mois} {année}");
  });
});

describe("montant — un montant de SkanFact, en français", () => {
  test("« 1073.190 » en dinars s'écrit 1 073,190 TND", () => {
    expect(montant("1073.190")).toBe(`1${ESPACE}073,190${INS}TND`);
  });

  test("les milliers sont séparés par une espace fine insécable", () => {
    expect(montant("1000000")).toBe(`1${ESPACE}000${ESPACE}000${INS}TND`);
    expect(montant("999.999")).toBe(`999,999${INS}TND`);
    expect(montant("12345678.5")).toBe(`12${ESPACE}345${ESPACE}678,5${INS}TND`);
  });

  test("zéro s'écrit 0,000 TND", () => {
    expect(montant("0.000")).toBe(`0,000${INS}TND`);
    expect(montant("0")).toBe(`0${INS}TND`);
  });

  test("un montant négatif prend le vrai signe moins", () => {
    expect(montant("-25.500")).toBe(`−25,500${INS}TND`);
    expect(montant("-1500")).toBe(`−1${ESPACE}500${INS}TND`);
  });

  test("les décimales sont celles que SkanFact a dites, sans arrondi ni complément", () => {
    expect(montant("0.0005")).toBe(`0,0005${INS}TND`);
    expect(montant("12.5")).toBe(`12,5${INS}TND`);
  });

  test("le symbole suit la devise : TND, €, $, sinon le code de la devise", () => {
    expect(montant("10.000", "TND")).toBe(`10,000${INS}TND`);
    expect(montant("10.00", "EUR")).toBe(`10,00${INS}€`);
    expect(montant("10.00", "USD")).toBe(`10,00${INS}$`);
    expect(montant("10.00", "GBP")).toBe(`10,00${INS}GBP`);
  });

  test("un symbole imposé (celui que SkanFact donne) passe avant celui de la devise", () => {
    expect(montant("10.000", "TND", "د.ت")).toBe(`10,000${INS}د.ت`);
  });

  test("les espaces autour sont ignorés", () => {
    expect(montant("  250.000 ")).toBe(`250,000${INS}TND`);
  });

  test("un montant absent s'écrit d'un tiret", () => {
    expect(montant(null)).toBe("— TND");
    expect(montant(undefined)).toBe("— TND");
    expect(montant(null, "EUR")).toBe("— €");
  });

  test("un texte qui n'est pas un montant est montré tel quel, sans être deviné", () => {
    expect(montant("1,5")).toBe("1,5 TND");
    expect(montant("n/a")).toBe("n/a TND");
    expect(montant("1e3")).toBe("1e3 TND");
  });
});

describe("jourLisible — un jour du calendrier", () => {
  test("« 2026-09-15 » s'écrit 15 sept. 2026", () => {
    expect(jourLisible("2026-09-15")).toBe("15 sept. 2026");
  });

  test("le premier et le dernier jour de l'année restent les leurs, quel que soit le fuseau", () => {
    expect(jourLisible("2026-01-01")).toBe("1er janv. 2026");
    expect(jourLisible("2026-01-11")).toBe("11 janv. 2026");
    expect(jourLisible("2026-12-31")).toBe("31 déc. 2026");
  });

  test("les mois courts ne sont pas abrégés : mai, juin", () => {
    expect(jourLisible("2026-05-03")).toBe("3 mai 2026");
    expect(jourLisible("2026-06-20")).toBe("20 juin 2026");
  });

  test("rien, ou un jour mal écrit, s'écrit d'un tiret", () => {
    expect(jourLisible(null)).toBe("—");
    expect(jourLisible(undefined)).toBe("—");
    expect(jourLisible("")).toBe("—");
    expect(jourLisible("2026-9-15")).toBe("—");
    expect(jourLisible("15/09/2026")).toBe("—");
    expect(jourLisible("2026-09-15T10:00:00Z")).toBe("—");
  });
});

describe("joursDepuis — les jours écoulés, à Tunis", () => {
  test("le jour même : 0", () => {
    expect(joursDepuis("2026-12-05", Date.parse("2026-12-05T10:00:00Z"))).toBe(0);
  });

  test("quinze jours après l'échéance : 15", () => {
    expect(joursDepuis("2026-11-20", Date.parse("2026-12-05T10:00:00Z"))).toBe(15);
  });

  test("à 23 h 30 UTC il est déjà minuit et demi à Tunis : le jour a changé", () => {
    expect(joursDepuis("2026-12-05", Date.parse("2026-12-04T23:30:00Z"))).toBe(0);
    expect(joursDepuis("2026-12-04", Date.parse("2026-12-04T23:30:00Z"))).toBe(1);
  });

  test("juste avant minuit à Tunis, c'est encore le même jour", () => {
    expect(joursDepuis("2026-12-04", Date.parse("2026-12-04T22:59:00Z"))).toBe(0);
  });

  test("à travers un changement d'année et une année bissextile", () => {
    expect(joursDepuis("2027-12-31", Date.parse("2028-03-01T09:00:00Z"))).toBe(61);
  });

  test("un jour à venir donne un nombre négatif", () => {
    expect(joursDepuis("2026-12-10", Date.parse("2026-12-05T10:00:00Z"))).toBe(-5);
  });

  test("le seuil de « À surveiller » est de quinze jours", () => {
    expect(SEUIL_RETARD_JOURS).toBe(15);
  });
});

describe("liens vers SkanFact", () => {
  test("lienEcran : un lien relatif de SkanFact devient une adresse chez SkanFact", () => {
    expect(lienEcran(CONFIG, "/v10/factures/12")).toBe("https://skanfact.essai.invalid/v10/factures/12");
  });

  test("lienEcran : jamais une autre adresse (absolue, « // », relative sans barre)", () => {
    expect(lienEcran(CONFIG, "https://exemple.com/x")).toBeNull();
    expect(lienEcran(CONFIG, "//exemple.com/x")).toBeNull();
    expect(lienEcran(CONFIG, "v10/factures/12")).toBeNull();
    expect(lienEcran(CONFIG, "")).toBeNull();
    expect(lienEcran(CONFIG, null)).toBeNull();
    expect(lienEcran(CONFIG, undefined)).toBeNull();
  });

  test("accueilSkanFact : l'accueil de l'entreprise, son identifiant encodé", () => {
    expect(accueilSkanFact(CONFIG)).toBe("https://skanfact.essai.invalid/v10/?e=skan%20ecom%2F1");
    expect(accueilSkanFact({ ...CONFIG, entreprise: "abc" })).toBe("https://skanfact.essai.invalid/v10/?e=abc");
  });

  test("PERIODES : la périodicité d'un contrat, dite en toutes lettres", () => {
    expect(PERIODES).toEqual({ mois: "chaque mois", trimestre: "chaque trimestre", annee: "chaque année" });
  });
});

/* ----------------------------------------------------------- les appels */

type Appel = { url: string; methode: string; entetes: Headers; corps: string | undefined; signal: AbortSignal | null | undefined; cache?: string };
let appels: Appel[] = [];
let repondre: (url: string, appel: Appel) => Response | Promise<Response> = () => Response.json({});

beforeEach(() => {
  appels = [];
  repondre = () => Response.json({});
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const a: Appel = {
      url: String(url), methode: init?.method ?? "GET", entetes: new Headers(init?.headers),
      corps: init?.body === undefined ? undefined : String(init.body), signal: init?.signal, cache: init?.cache,
    };
    appels.push(a);
    return repondre(a.url, a);
  }) as unknown as typeof fetch;
});

const PREFIXE = "https://skanfact.essai.invalid/v1/entreprises/skan%20ecom%2F1";

describe("les lectures : chercher un client, sa situation", () => {
  /* Un SkanFact comme le vrai : les espaces et la casse ignorés, pas les barres ; la liste entière page par page. */
  const KHELIL = { id: "k", raison_sociale: "Khelil Matériaux SARL", identifiant: "1234567/A/M/000" };
  const LAC = { id: "l", raison_sociale: "Menuiserie du Lac", identifiant: "1234567a m 000" };
  const NADIA = { id: "n", raison_sociale: "Nadia Gharbi", identifiant: null };
  const ENCRE = { id: "e", raison_sociale: "Librairie L'Encre d'Été", identifiant: "09876543" };
  const TOUS = [KHELIL, ENCRE, LAC, NADIA];
  const sf4 = (taille = 2) => () => {
    const q = new URL(appels.at(-1)!.url).searchParams;
    const n = (t: string | null) => (t ?? "").replace(/\s+/g, "").toLowerCase();
    if (q.has("identifiant")) return Response.json({ clients: TOUS.filter((x) => x.identifiant && n(x.identifiant) === n(q.get("identifiant"))) });
    const debut = q.has("apres") ? TOUS.findIndex((x) => x.id === q.get("apres")) + 1 : 0;
    return Response.json({ clients: TOUS.slice(debut, debut + taille), suite: debut + taille < TOUS.length ? TOUS[debut + taille - 1].id : null });
  };
  const trouves = async (q: string) => {
    const r = await chercherClients(CONFIG, q);
    if (!r.ok) throw new Error(r.raison);
    return { qui: r.donnees.clients.map((x) => `${x.id}:${x.par}`), complete: r.donnees.complete };
  };

  test("chercherClients : le même matricule, avec ou sans barres, donne les MÊMES clients, tous (alpha, N050)", async () => {
    repondre = sf4();
    expect(await trouves("1234567/A/M/000")).toEqual({ qui: ["k:matricule", "l:matricule"], complete: true });
    expect((await trouves("1234567AM000")).qui.sort()).toEqual(["k:matricule", "l:matricule"]);
    expect((await trouves("MF 1234567-a-m-000")).qui.sort()).toEqual(["k:matricule", "l:matricule"]);
    expect((await trouves("1234567A")).qui.sort()).toEqual(["k:matricule", "l:matricule"]);
    expect(appels.every((x) => x.entetes.get("authorization") === "Bearer cle-lecture" && x.cache === "no-store" && x.methode === "GET")).toBe(true);
  });

  test("chercherClients : par le nom, sans accents ni ordre, et par un autre identifiant", async () => {
    repondre = sf4();
    expect((await trouves("gharbi nadia")).qui).toEqual(["n:nom"]);
    expect((await trouves("encre ete")).qui).toEqual(["e:nom"]);
    expect((await trouves(" 0987 6543 ")).qui).toEqual(["e:identifiant"]);
    expect((await trouves("rien de tel")).qui).toEqual([]);
    // Un matricule inconnu ne se rabat pas sur un nom.
    expect((await trouves("7777777B")).qui).toEqual([]);
  });

  test("chercherClients : la liste refusée, les écritures courantes restent cherchées, et l'écran saura que ce n'est pas tout", async () => {
    const entier = sf4();
    repondre = () => (appels.at(-1)!.url.includes("identifiant=") ? entier() : new Response("{}", { status: 403 }));
    expect(await trouves("1234567AM000")).toEqual({ qui: ["k:matricule", "l:matricule"], complete: false });
    // Une page qui casse en route : ce qui est lu compte, sans être dit complet.
    repondre = () => (appels.at(-1)!.url.includes("apres=") ? new Response("{}", { status: 500 }) : entier());
    expect((await trouves("nadia")).complete).toBe(false);
  });

  test("chercherClients : SkanFact muet, la raison ; rien à chercher, rien demandé ; une liste sans fin s'arrête", async () => {
    repondre = () => new Response("{}", { status: 401 });
    expect(await chercherClients(CONFIG, "1234567A")).toMatchObject({ ok: false, statut: 401 });
    appels.length = 0;
    expect(await chercherClients(CONFIG, "  ")).toEqual({ ok: true, donnees: { clients: [], complete: true } });
    expect(appels).toHaveLength(0);
    let n = 0;
    repondre = () => Response.json({ clients: [{ ...NADIA, id: `x${n}` }], suite: `s${n++}` });
    expect((await trouves("nadia")).complete).toBe(false);
    expect(appels.length).toBeLessThan(25);
  });

  test("chercherClients : une réponse sans liste donne une liste vide", async () => {
    repondre = () => Response.json({});
    expect(await chercherClients(CONFIG, "x")).toEqual({ ok: true, donnees: { clients: [], complete: true } });
  });

  test("contratsDesClients : tous d'un coup, sinon client par client ; muet, la raison", async () => {
    const k = { id: "c1" };
    expect(await sf.contratsDesClients(CONFIG, [])).toEqual({ ok: true, donnees: [] });
    repondre = () => Response.json({ contrats: [k] });
    expect(await sf.contratsDesClients(CONFIG, ["a", "b"])).toEqual({ ok: true, donnees: [k] } as never);
    expect(appels).toHaveLength(1);
    repondre = () => (appels.at(-1)!.url.includes("client=") ? Response.json({ contrats: [k] }) : new Response("{}", { status: 400 }));
    expect(await sf.contratsDesClients(CONFIG, ["a", "b"])).toEqual({ ok: true, donnees: [k, k] } as never);
    repondre = () => new Response("{}", { status: 503 });
    expect(await sf.contratsDesClients(CONFIG, ["a"])).toMatchObject({ ok: false, statut: 503 });
    repondre = () => new Response("{}", { status: appels.at(-1)!.url.includes("client=") ? 404 : 400 });
    expect(await sf.contratsDesClients(CONFIG, ["a"])).toMatchObject({ ok: false, statut: 404 });
  });

  test("le prix d'un contrat : hors taxe, ou tout compris avec le millime d'arrondi", () => {
    expect(sf.lignesDuPrix("Abonnement", 49_000, false, "19")).toEqual([{ designation: "Abonnement", quantite: "1", prixUnitaire: "49.000", tauxTva: "19" }]);
    const ttc = sf.lignesDuPrix("Abonnement", 49_000, true, "19");
    expect(ttc.map((l) => [l.designation, l.prixUnitaire, l.tauxTva])).toEqual([["Abonnement", "41.176", "19"], ["Arrondi", "0.001", "0"]]);
    expect(sf.totauxContrat({ lignes: ttc })).toEqual({ ht: 41_176, tva: 7_823, arrondi: 1, ttc: 49_000 });
    // 99,000 tombe juste : pas de ligne d'arrondi.
    expect(sf.lignesDuPrix("Abonnement", 99_000, true, "19")).toHaveLength(1);
    expect(sf.lignesDuPrix("Abonnement", 50_000, true, "0")).toEqual([{ designation: "Abonnement", quantite: "1", prixUnitaire: "50.000", tauxTva: "0" }]);
    expect(sf.totauxContrat({ lignes: [{ designation: "A", quantite: "1", prixUnitaire: "abc", tauxTva: "19" }] })).toBeNull();
    // Un prix à six décimales, tel que SkanFact le garde.
    expect(sf.totauxContrat({ lignes: [{ designation: "A", quantite: "1", prixUnitaire: "210.084034", tauxTva: "19" }] })?.ttc).toBe(250_000);
  });

  test("situationDe : le client encodé dans le chemin, la situation telle que SkanFact la rend", async () => {
    const situation = { client: { id: "c 1", raisonSociale: "Maymar", identifiant: null, ecran: null }, au: "2026-12-05", soldes: [], retard: null, dernierReglement: null };
    repondre = () => Response.json(situation);
    expect(await situationDe(CONFIG, "c 1")).toEqual({ ok: true, donnees: situation });
    expect(appels[0].url).toBe(`${PREFIXE}/clients/c%201/situation`);
  });
});

describe("les refus de SkanFact, dits en français", () => {
  const statut = async (s: number, corps: unknown = { erreur: "x" }) => {
    repondre = () => new Response(corps === null ? "pas du json" : JSON.stringify(corps), { status: s });
    return situationDe(CONFIG, "c1");
  };

  test("SkanFact injoignable : statut 0, « SkanFact ne répond pas »", async () => {
    repondre = () => { throw new TypeError("fetch failed"); };
    expect(await situationDe(CONFIG, "c1")).toEqual({ ok: false, statut: 0, raison: "SkanFact ne répond pas" });
  });

  test("401 : la clé de la console est refusée", async () => {
    expect(await statut(401)).toEqual({ ok: false, statut: 401, raison: "SkanFact refuse la clé de la console (révoquée, ou mal posée dans SKANFACT_CLE)" });
  });

  test("403 en lecture : le geste ventes.pieces.voir manque", async () => {
    expect((await statut(403)).ok).toBe(false);
    expect(await statut(403)).toMatchObject({ statut: 403, raison: "La clé de la console n'a pas le droit de lire les ventes dans SkanFact (geste ventes.pieces.voir)" });
  });

  test("404 : introuvable dans l'entreprise SkanEcom", async () => {
    expect(await statut(404)).toMatchObject({ statut: 404, raison: "Introuvable dans l'entreprise SkanEcom de SkanFact" });
  });

  test("429 : trop d'appels, réessayer dans une minute", async () => {
    expect(await statut(429)).toMatchObject({ statut: 429, raison: "Trop d'appels à SkanFact : réessayez dans une minute" });
  });

  test("400 avec le champ en cause : il est nommé", async () => {
    expect(await statut(400, { champ: "prochaine" })).toMatchObject({ statut: 400, raison: "SkanFact refuse le champ « prochaine »" });
  });

  test("400 sans champ, ou sans corps lisible : le refus et son code", async () => {
    expect(await statut(400, { message: "non" })).toMatchObject({ statut: 400, raison: "SkanFact a refusé (erreur 400)" });
    expect(await statut(400, null)).toMatchObject({ statut: 400, raison: "SkanFact a refusé (erreur 400)" });
    expect(await statut(409)).toMatchObject({ statut: 409, raison: "SkanFact a refusé (erreur 409)" });
  });

  test("5xx : SkanFact ne répond pas pour l'instant, avec le code", async () => {
    expect(await statut(500)).toMatchObject({ statut: 500, raison: "SkanFact ne répond pas pour l'instant (erreur 500)" });
    expect(await statut(503, null)).toMatchObject({ statut: 503, raison: "SkanFact ne répond pas pour l'instant (erreur 503)" });
  });

  test("200 au corps illisible : 502, « La réponse de SkanFact est illisible »", async () => {
    repondre = () => new Response("<html>", { status: 200 });
    expect(await situationDe(CONFIG, "c1")).toEqual({ ok: false, statut: 502, raison: "La réponse de SkanFact est illisible" });
  });

  test("un refus de chercherClients est rendu tel quel, sans liste", async () => {
    repondre = () => new Response("{}", { status: 401 });
    expect(await chercherClients(CONFIG, "x")).toMatchObject({ ok: false, statut: 401 });
  });
});

const facture = (id: string, extra: Record<string, unknown> = {}) => ({
  id, numero: `F-${id}`, datePiece: "2026-11-01", echeance: "2026-11-30", devise: "TND", symbole: "DT", netAPayer: "119.000",
  reste: "119.000", clientId: "c1", client: "Maymar", objet: "Formule", ecran: `/v10/ventes/${id}`, ...extra,
});

describe("facturesAPayer — toutes les factures à payer, page après page", () => {
  test("une seule page : la requête demande les factures à payer du client, 200 par page", async () => {
    repondre = () => Response.json({ lignes: [facture("1"), facture("2")], suite: null });
    const r = await facturesAPayer(CONFIG, "c1");
    expect(r.ok && r.donnees.map((f) => f.id)).toEqual(["1", "2"]);
    expect(appels).toHaveLength(1);
    const u = new URL(appels[0].url);
    expect(u.pathname).toBe("/v1/entreprises/skan%20ecom%2F1/ventes");
    expect(Object.fromEntries(u.searchParams)).toEqual({ type: "facture", client: "c1", aPayer: "1", limite: "200" });
  });

  test("les pages s'enchaînent par « avant », dans l'ordre rendu", async () => {
    const pages: Record<string, unknown> = {
      "": { lignes: [facture("1")], suite: "curseur-a" },
      "curseur-a": { lignes: [facture("2")], suite: "curseur-b" },
      "curseur-b": { lignes: [facture("3")], suite: null },
    };
    repondre = (url) => Response.json(pages[new URL(url).searchParams.get("avant") ?? ""]);
    const r = await facturesAPayer(CONFIG, "c1");
    expect(r.ok && r.donnees.map((f) => f.id)).toEqual(["1", "2", "3"]);
    expect(appels.map((a) => new URL(a.url).searchParams.get("avant"))).toEqual([null, "curseur-a", "curseur-b"]);
  });

  test("cinq pages au plus, même si SkanFact en annonce d'autres", async () => {
    let n = 0;
    repondre = () => Response.json({ lignes: [facture(String(++n))], suite: `p${n}` });
    const r = await facturesAPayer(CONFIG, "c1");
    expect(appels).toHaveLength(5);
    expect(r.ok && r.donnees).toHaveLength(5);
  });

  test("une page sans lignes ne casse rien", async () => {
    repondre = () => Response.json({ suite: null });
    expect(await facturesAPayer(CONFIG, "c1")).toEqual({ ok: true, donnees: [] });
  });

  test("un refus en cours de route : le refus, pas une liste à moitié lue", async () => {
    let n = 0;
    repondre = () => (++n === 1 ? Response.json({ lignes: [facture("1")], suite: "p2" }) : new Response("", { status: 429 }));
    expect(await facturesAPayer(CONFIG, "c1")).toMatchObject({ ok: false, statut: 429 });
  });
});

describe("les contrats d'abonnement", () => {
  const contrat = {
    id: "k1", client: "c1", objet: "Abonnement {mois}", periode: "mois", jour: 1, prochaine: "2027-01-01", derniere: null, actif: true,
    emettreSeul: false, refus: null, lignes: [{ designation: "Formule", quantite: "1", prixUnitaire: "100.000", tauxTva: "19" }], ecran: null,
  };
  const corps = {
    client: "c1", objet: "Abonnement {mois}", periode: "mois" as const, prochaine: "2027-01-01",
    lignes: [{ designation: "Formule", quantite: "1", prixUnitaire: "100.000", tauxTva: "19" }], emettreSeul: false,
  };
  const REFUS = "La clé de la console n'a pas le droit de créer ou de changer un contrat dans SkanFact "
    + "(geste ventes.contrat.modifier ; « Émise seule » demande une clé créée par le propriétaire ou un administrateur)";

  test("contratsDuClient : la liste du client, vide si SkanFact n'en rend pas", async () => {
    repondre = () => Response.json({ contrats: [contrat] });
    expect(await contratsDuClient(CONFIG, "c&1")).toEqual({ ok: true, donnees: [contrat] as never });
    expect(appels[0].url).toBe(`${PREFIXE}/contrats?client=c%261`);
    repondre = () => Response.json({});
    expect(await contratsDuClient(CONFIG, "c1")).toEqual({ ok: true, donnees: [] });
  });

  test("contratsDuClient : un refus est rendu tel quel", async () => {
    repondre = () => new Response("", { status: 404 });
    expect(await contratsDuClient(CONFIG, "c1")).toMatchObject({ ok: false, statut: 404 });
  });

  test("creerContrat : un POST en JSON, le corps tel quel", async () => {
    repondre = () => Response.json(contrat, { status: 201 });
    expect(await creerContrat(CONFIG, corps)).toEqual({ ok: true, donnees: contrat as never });
    expect(appels[0].url).toBe(`${PREFIXE}/contrats`);
    expect(appels[0].methode).toBe("POST");
    expect(appels[0].entetes.get("content-type")).toBe("application/json");
    expect(JSON.parse(appels[0].corps!)).toEqual(corps);
  });

  test("creerContrat : un 403 dit le geste qui manque pour écrire, pas celui de lire", async () => {
    repondre = () => new Response("{}", { status: 403 });
    expect(await creerContrat(CONFIG, corps)).toEqual({ ok: false, statut: 403, raison: REFUS });
  });

  test("creerContrat : un champ refusé est nommé", async () => {
    repondre = () => Response.json({ champ: "lignes[0].tauxTva" }, { status: 400 });
    expect(await creerContrat(CONFIG, corps)).toMatchObject({ statut: 400, raison: "SkanFact refuse le champ « lignes[0].tauxTva »" });
  });

  test("changerContrat : suspendre ou reprendre, un POST sans corps", async () => {
    repondre = () => Response.json({ ...contrat, actif: false });
    const r = await changerContrat(CONFIG, "k/1", "suspendre");
    expect(r.ok && r.donnees.actif).toBe(false);
    expect(appels[0].url).toBe(`${PREFIXE}/contrats/k%2F1/suspendre`);
    expect(appels[0].methode).toBe("POST");
    expect(appels[0].corps).toBeUndefined();
    expect(appels[0].entetes.get("content-type")).toBeNull();
    await changerContrat(CONFIG, "k1", "reprendre");
    expect(appels[1].url).toBe(`${PREFIXE}/contrats/k1/reprendre`);
  });

  test("changerContrat : un 403 dit le geste qui manque pour écrire", async () => {
    repondre = () => new Response("", { status: 403 });
    expect(await changerContrat(CONFIG, "k1", "reprendre")).toMatchObject({ statut: 403, raison: REFUS });
  });
});

describe("relire — la situation et les factures d'un client, gardées pour sa boutique", () => {
  const situation = {
    client: { id: "c1", raisonSociale: "Maymar", identifiant: "1234567A", ecran: null }, au: "2026-12-05",
    soldes: [{ devise: "TND", reste: "238.000", echu: "119.000", facturesAPayer: 2, facturesEchues: 1 }],
    retard: { depuis: "2026-11-30", jours: 5, numero: "F-1", ecran: null }, dernierReglement: null,
  };
  let gardes: Record<string, unknown>[] = [];
  let erreurBase: string | null = null;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
    gardes = [];
    erreurBase = null;
    repondre = (url, a) => {
      if (url.startsWith(BASE)) {
        gardes.push({ url, corps: JSON.parse(a.corps ?? "{}") });
        return erreurBase ? Response.json({ code: "P0001", message: erreurBase, details: null, hint: null }, { status: 400 }) : new Response(null, { status: 204 });
      }
      if (url.includes("/situation")) return Response.json(situation);
      return Response.json({ lignes: [facture("1", { pdf: "secret", lignes: [{ x: 1 }] }), facture("2")], suite: null });
    };
  });
  afterEach(remettreEnv);

  test("les deux lectures sont gardées par la base, la facture réduite à ce qu'on montre", async () => {
    const r = await relire(CONFIG, "b1", "c1");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.donnees.situation).toEqual(situation);
    expect(r.donnees.factures).toEqual([facture("1"), facture("2")]);
    expect(Object.keys(r.donnees.factures[0])).not.toContain("pdf");
    expect(gardes).toHaveLength(1);
    expect(gardes[0].url).toBe(`${BASE}/rest/v1/rpc/console_garder_situation`);
    expect(gardes[0].corps).toEqual({ p_boutique_id: "b1", p_client: "c1", p_situation: situation, p_factures: [facture("1"), facture("2")] });
  });

  test("la base refuse de garder : statut 500 et son message", async () => {
    erreurBase = "boutique inconnue";
    expect(await relire(CONFIG, "b1", "c1")).toEqual({ ok: false, statut: 500, raison: "La situation n'a pas pu être gardée : boutique inconnue" });
  });

  test("la situation refusée : rien n'est gardé, le refus est rendu", async () => {
    const avant = repondre;
    repondre = (url, a) => (url.includes("/situation") ? new Response("", { status: 404 }) : avant(url, a));
    expect(await relire(CONFIG, "b1", "c1")).toMatchObject({ ok: false, statut: 404 });
    expect(gardes).toHaveLength(0);
  });

  test("les factures refusées : rien n'est gardé, le refus est rendu", async () => {
    const avant = repondre;
    repondre = (url, a) => (url.includes("/ventes") ? new Response("", { status: 401 }) : avant(url, a));
    expect(await relire(CONFIG, "b1", "c1")).toMatchObject({ ok: false, statut: 401 });
    expect(gardes).toHaveLength(0);
  });
});
