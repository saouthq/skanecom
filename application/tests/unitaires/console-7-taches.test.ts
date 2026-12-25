import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Les tâches de fond (lib/console/taches.ts) : vider les files d'envoi de
   toutes les boutiques dans un temps borné — e-mails de commande, envois à
   SkanFact, lettres aux inscrits — et noter chaque tour. Ne lève jamais.
   Les trois files sont simulées (puis rendues à la fin) ; la base est un faux
   `fetch` qui note chaque appel. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SMS_ENVOI"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
const BASE = "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
// lib/supabase.ts (importé par les files réelles) lit la clé publique à l'import.
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

type Tour = { partis: number; essayes: number; raison: string | null; erreur: string | null };
type TourL = Tour & { restants: number };
type BilanSf = { faits: number; refuses: number; plus_tard: number; coupee: boolean };

const vraisCommandes = { ...(await import("@/lib/courriels/commandes")) };
const vraisEquipe = { ...(await import("@/lib/courriels/equipe")) };
const vraiesNotifications = { ...(await import("@/lib/notifications")) };
const vraiSkanfact = { ...(await import("@/lib/gestion/skanfact")) };
const vraieLettre = { ...(await import("@/lib/courriels/lettre")) };
const vraiIndexNow = { ...(await import("@/lib/indexnow")) };
const vraieSearchConsole = { ...(await import("@/lib/search-console")) };
type TourRef = { faits: number; echecs: number; raison: string | null };
let tourRef: Record<"indexnow" | "search_console", () => TourRef> = {
  indexnow: () => ({ faits: 0, echecs: 0, raison: null }),
  search_console: () => ({ faits: 0, echecs: 0, raison: null }),
};
mock.module("@/lib/indexnow", () => ({ ...vraiIndexNow, tourIndexNow: async () => tourRef.indexnow() }));
mock.module("@/lib/search-console", () => ({ ...vraieSearchConsole, tourSearchConsole: async () => tourRef.search_console() }));

let toursCourriels: (() => Tour)[] = [];
let toursEquipe: (() => Tour)[] = [];
let toursLettres: (() => TourL)[] = [];
let envoisSf: { id: string; options: { max?: number; budgetMs?: number } }[] = [];
let bilanSf: (id: string) => BilanSf = () => ({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
let appelsCourriels: unknown[] = [];
let appelsLettres: unknown[] = [];

mock.module("@/lib/courriels/commandes", () => ({
  ...vraisCommandes,
  tourCourriels: async (b: unknown) => {
    appelsCourriels.push(b);
    const f = toursCourriels.shift();
    return f ? f() : { partis: 0, essayes: 0, raison: null, erreur: null };
  },
}));
mock.module("@/lib/notifications", () => ({ ...vraiesNotifications, tourNotifications: async () => ({ partis: 0, essayes: 0, raison: null, erreur: null }) }));
mock.module("@/lib/courriels/equipe", () => ({
  ...vraisEquipe,
  tourCourrielsEquipe: async () => toursEquipe.shift()?.() ?? { partis: 0, essayes: 0, raison: null, erreur: null },
}));
mock.module("@/lib/gestion/skanfact", () => ({
  ...vraiSkanfact,
  envoyerFile: async (id: string, options: { max?: number; budgetMs?: number }) => {
    envoisSf.push({ id, options });
    return bilanSf(id);
  },
}));
mock.module("@/lib/courriels/lettre", () => ({
  ...vraieLettre,
  tourLettres: async (b: unknown) => {
    appelsLettres.push(b);
    const f = toursLettres.shift();
    return f ? f() : { partis: 0, essayes: 0, restants: 0, raison: null, erreur: null };
  },
}));

const vraiCache = { ...(await import("@/lib/console/vitrine-cache")) };
let vitrines: string[] = [];
mock.module("@/lib/console/vitrine-cache", () => ({ ...vraiCache, rafraichirVitrine: (slug: string) => { vitrines.push(slug); } }));

const { rendrePrixEchus, viderFiles } = await import("@/lib/console/taches");

afterAll(() => {
  mock.module("@/lib/courriels/commandes", () => vraisCommandes);
  mock.module("@/lib/courriels/equipe", () => vraisEquipe);
  mock.module("@/lib/notifications", () => vraiesNotifications);
  mock.module("@/lib/gestion/skanfact", () => vraiSkanfact);
  mock.module("@/lib/courriels/lettre", () => vraieLettre);
  mock.module("@/lib/indexnow", () => vraiIndexNow);
  mock.module("@/lib/search-console", () => vraieSearchConsole);
  mock.module("@/lib/console/vitrine-cache", () => vraiCache);
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

type Rpc = { fn: string; args: Record<string, unknown> };
let rpcs: Rpc[] = [];
let dues: unknown = [];
let erreurDues: string | null = null;
let expirees: unknown = 0;
let erreurExpirer: string | null = null;
let echus: unknown = { faits: 0, echecs: 0, raison: null, boutiques: [] };
let erreurEchus: string | null = null;
let demos: unknown = null;
let erreurDemos = false;
let droits: unknown = null;
let erreurDroits = false;
let duJour: unknown = null;
let retards: unknown = 0;
let erreurRetards = false;
let erreurRappels = false;
let erreurAttente = false;
let messagesDus: unknown[][] = [];
let erreurDuJour = false;
let erreurFermetures = false;

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
  rpcs = [];
  dues = [];
  erreurDues = null;
  expirees = 0;
  erreurExpirer = null;
  echus = { faits: 0, echecs: 0, raison: null, boutiques: [] };
  erreurEchus = null;
  demos = null;
  erreurDemos = false;
  droits = null;
  erreurDroits = false;
  duJour = null;
  retards = 0;
  erreurRetards = false;
  erreurRappels = false;
  erreurAttente = false;
  messagesDus = [];
  erreurDuJour = false;
  erreurFermetures = false;
  vitrines = [];
  toursCourriels = [];
  toursEquipe = [];
  toursLettres = [];
  envoisSf = [];
  appelsCourriels = [];
  appelsLettres = [];
  bilanSf = () => ({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
  tourRef = { indexnow: () => ({ faits: 0, echecs: 0, raison: null }), search_console: () => ({ faits: 0, echecs: 0, raison: null }) };
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).startsWith("https://api.twilio.com/")) return new Response(null, { status: String(init?.body).includes("20000000") ? 400 : 201 });
    const fn = String(url).replace(`${BASE}/rest/v1/rpc/`, "");
    rpcs.push({ fn, args: JSON.parse(String(init?.body ?? "{}")) });
    if (fn === "soldes_terminer_dues") {
      return erreurEchus ? Response.json({ code: "P0001", message: erreurEchus, details: null, hint: null }, { status: 400 }) : Response.json(echus);
    }
    if (fn === "droits_prets_finir") {
      return erreurDroits ? Response.json({ code: "P0001", message: "verrou", details: null, hint: null }, { status: 400 }) : Response.json(droits);
    }
    if (fn === "vitrines_du_jour") {
      return erreurDuJour ? Response.json({ code: "P0001", message: "verrou", details: null, hint: null }, { status: 400 }) : Response.json(duJour);
    }
    if (fn === "fermetures_du_jour" && erreurFermetures) return Response.json({ code: "P0001", message: "verrou", details: null, hint: null }, { status: 400 });
    if (fn === "demonstrations_rafraichir") {
      return erreurDemos ? Response.json({ code: "P0001", message: "verrou", details: null, hint: null }, { status: 400 }) : Response.json(demos);
    }
    if (fn === "commandes_retards_prevenir") {
      return erreurRetards ? Response.json({ code: "P0001", message: "verrou", details: null, hint: null }, { status: 400 }) : Response.json(retards);
    }
    if (fn === "commandes_echeances_rappeler" && erreurRappels) return Response.json({ code: "P0001", message: "verrou", details: null, hint: null }, { status: 400 });
    if (fn === "commandes_attente_rappeler" && erreurAttente) return Response.json({ code: "P0001", message: "verrou", details: null, hint: null }, { status: 400 });
    if (fn === "messages_commandes_file") return Response.json(messagesDus.shift() ?? []);
    if (fn === "commandes_expirer") {
      return erreurExpirer ? Response.json({ code: "P0001", message: erreurExpirer, details: null, hint: null }, { status: 400 }) : Response.json(expirees);
    }
    if (fn === "taches_skanfact_dues") {
      return erreurDues ? Response.json({ code: "P0001", message: erreurDues, details: null, hint: null }, { status: 400 }) : Response.json(dues);
    }
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
});

const notes = (tache?: string) => rpcs.filter((r) => r.fn === "taches_noter" && (!tache || r.args.p_tache === tache)).map((r) => r.args);
const tour = (partis: number, essayes: number, extra: Partial<Tour> = {}) => () => ({ partis, essayes, raison: null, erreur: null, ...extra });
const tourL = (partis: number, essayes: number, extra: Partial<TourL> = {}) => () => ({ partis, essayes, restants: 0, raison: null, erreur: null, ...extra });

describe("les prix barrés à leur dernier jour", () => {
  test("rendus avant tout le reste ; la vitrine de chaque boutique se renouvelle ; le tour est noté", async () => {
    echus = { faits: 2, echecs: 1, raison: "verrou", boutiques: ["nadia", "mourad"] };
    const b = await viderFiles("heure");
    expect(rpcs[0]).toEqual({ fn: "soldes_terminer_dues", args: { p_limite: 500 } });
    expect(b.prix_barres).toEqual({ faits: 2, echecs: 1, raison: "verrou" });
    expect(vitrines).toEqual(["nadia", "mourad"]);
    expect(notes("prix_barres")).toEqual([expect.objectContaining({ p_ok: true, p_faits: 2, p_echecs: 1, p_detail: "verrou", p_declencheur: "heure" })]);
  });
  test("rien d'échu : rien de noté, mais une vitrine dont le panier a rendu les prix se renouvelle", async () => {
    echus = { boutiques: ["nadia"] };
    expect(await rendrePrixEchus("heure")).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(vitrines).toEqual(["nadia"]);
    expect(notes("prix_barres")).toEqual([]);
    echus = null;
    expect(await rendrePrixEchus("heure")).toEqual({ faits: 0, echecs: 0, raison: null });
  });
  test("la base ne répond pas : le tour cassé est noté, et les autres files passent", async () => {
    erreurEchus = "base occupée";
    const b = await viderFiles("heure");
    expect(b.prix_barres.raison).toBe("base occupée");
    expect(notes("prix_barres")).toEqual([expect.objectContaining({ p_ok: false, p_detail: "base occupée" })]);
    expect(notes("courriels")).toHaveLength(1);
  });
});

describe("les démonstrations restent fraîches", () => {
  test("trois boutiques par passage ; leur vitrine se renouvelle ; rien n'est noté", async () => {
    demos = { faites: 2, echecs: 0, raison: null, boutiques: ["maison-selma", "dar-alia"] };
    await viderFiles("heure");
    expect(rpcs.find((r) => r.fn === "demonstrations_rafraichir")?.args).toEqual({ p_limite: 3 });
    expect(vitrines).toEqual(["maison-selma", "dar-alia"]);
    expect(notes().map((n) => n.p_tache)).not.toContain("demonstrations");
  });
  test("un droit prêté qui finit : la vitrine se renouvelle ; un raté n'arrête rien", async () => {
    droits = { boutiques: ["dar-alia"] };
    await viderFiles("heure");
    expect(vitrines).toEqual(["dar-alia"]);
    erreurDroits = true;
    const erreurs = mock(() => {});
    const avant = console.error;
    console.error = erreurs;
    try { await viderFiles("heure"); } finally { console.error = avant; }
    expect(erreurs).toHaveBeenCalledWith("fin des droits prêtés :", expect.stringContaining("verrou"));
    expect(vitrines).toEqual(["dar-alia"]);
  });
  test("minuit passé, un bloc daté a fini : la vitrine se renouvelle ; un raté n'arrête rien (alpha, Nadia N104)", async () => {
    duJour = ["chez-nadia"];
    await viderFiles("heure");
    expect(vitrines).toEqual(["chez-nadia"]);
    erreurDuJour = true;
    const erreurs = mock(() => {});
    const avant = console.error;
    console.error = erreurs;
    try { await viderFiles("heure"); } finally { console.error = avant; }
    expect(erreurs).toHaveBeenCalledWith("vitrines du jour :", expect.stringContaining("verrou"));
    expect(vitrines).toEqual(["chez-nadia"]);
  });
  test("une fermeture notée qui rate se redit au passage suivant, et n'arrête rien (alpha, console N116)", async () => {
    erreurFermetures = true;
    const erreurs = mock(() => {});
    const avant = console.error;
    console.error = erreurs;
    try { await viderFiles("heure"); } finally { console.error = avant; }
    expect(erreurs).toHaveBeenCalledWith("fermetures notées :", expect.stringContaining("verrou"));
    expect(rpcs.some((r) => r.fn === "demonstrations_rafraichir")).toBe(true);
  });
  test("des colis en retard à dire : leurs SMS partent dans le même tour ; un raté n'arrête rien (alpha, clients N071)", async () => {
    retards = 2;
    await viderFiles("heure");
    expect(rpcs.filter((r) => r.fn === "messages_commandes_file").map((r) => r.args)).toEqual([{ p_boutique_id: null, p_limite: 10 }]);
    erreurRetards = true;
    const erreurs = mock(() => {});
    const avant = console.error;
    console.error = erreurs;
    try { await viderFiles("heure"); } finally { console.error = avant; }
    expect(erreurs).toHaveBeenCalledWith("colis en retard :", expect.stringContaining("verrou"));
    expect(notes("courriels")).toHaveLength(2);
  });
  test("les échéances à rappeler s'écrivent avant que les e-mails partent ; un raté n'arrête rien (alpha, clients N080)", async () => {
    erreurRappels = true;
    const erreurs = mock(() => {});
    const avant = console.error;
    console.error = erreurs;
    try { await viderFiles("heure"); } finally { console.error = avant; }
    expect(rpcs.find((r) => r.fn === "commandes_echeances_rappeler")?.args).toEqual({ p_limite: 500 });
    expect(erreurs).toHaveBeenCalledWith("échéances rappelées :", expect.stringContaining("verrou"));
    expect(notes("courriels")).toHaveLength(1);
  });
  test("le rappel des commandes qui attendent rate : c'est écrit, et les files d'après partent (alpha, console N121)", async () => {
    erreurAttente = true;
    const erreurs = mock(() => {});
    const avant = console.error;
    console.error = erreurs;
    try { await viderFiles("heure"); } finally { console.error = avant; }
    expect(erreurs).toHaveBeenCalledWith("commandes qui attendent :", expect.stringContaining("verrou"));
    expect(rpcs.some((r) => r.fn === "departs_a_rappeler")).toBe(true);
    expect(notes("courriels")).toHaveLength(1);
  });
  test("un numéro refusé n'arrête pas la file : les autres clients en retard l'apprennent au même tour", async () => {
    process.env.SMS_ENVOI = "twilio:AC1:jeton:+21671000000";
    const sms = (i: number, a = `+2162100000${i}`) => ({ id: i, evenement: "retard", detail: { arrivee: "2027-01-22" }, canal: "sms", a, boutique: { id: "b", slug: "nadia", nom: "Nadia", telephone: null, hote: null }, commande: { numero: `KHE-2027-0000${i}` } });
    retards = 12;
    messagesDus = [[sms(0, "+21620000000"), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => sms(i))], [sms(10), sms(11)]];
    await viderFiles("heure");
    const partis = rpcs.filter((r) => r.fn === "messages_commandes_noter");
    expect(partis).toHaveLength(12);
    expect(partis.filter((r) => r.args.p_ok)).toHaveLength(11);
    // Plus rien qui parte : le tour s'arrête.
    expect(rpcs.filter((r) => r.fn === "messages_commandes_file")).toHaveLength(3);
  });
  test("un raté n'arrête pas les autres files", async () => {
    erreurDemos = true;
    const erreurs = mock(() => {});
    const avant = console.error;
    console.error = erreurs;
    try { await viderFiles("heure"); } finally { console.error = avant; }
    expect(erreurs).toHaveBeenCalled();
    expect(notes("courriels")).toHaveLength(1);
  });
});

describe("viderFiles — rien de dû", () => {
  test("un bilan tout à zéro ; les e-mails et SkanFact sont notés, pas les lettres", async () => {
    const b = await viderFiles("console");
    expect(b).toEqual({
      courriels: { faits: 0, echecs: 0, raison: null },
      skanfact: { faits: 0, echecs: 0, plus_tard: 0, boutiques: 0, raison: null },
      lettres: { faits: 0, echecs: 0, raison: null },
      expirations: { faits: 0, raison: null },
      prix_barres: { faits: 0, echecs: 0, raison: null },
      indexnow: { faits: 0, echecs: 0, raison: null },
      search_console: { faits: 0, echecs: 0, raison: null },
    });
    expect(rpcs.map((r) => r.fn)).toEqual(["soldes_terminer_dues", "commandes_expirer", "droits_prets_finir", "vitrines_du_jour", "fermetures_du_jour", "demonstrations_rafraichir", "commandes_retards_prevenir", "commandes_echeances_rappeler", "commandes_attente_rappeler", "departs_a_rappeler", "factures_a_annoncer", "conditions_a_annoncer", "taches_noter", "taches_skanfact_dues", "taches_noter"]);
    expect(notes().map((n) => n.p_tache)).toEqual(["courriels", "skanfact"]);
  });

  test("chaque note dit le déclencheur, le début (ISO), la réussite et les compteurs", async () => {
    const avant = Date.now();
    await viderFiles("heure");
    const [c] = notes("courriels");
    expect(c).toMatchObject({ p_tache: "courriels", p_declencheur: "heure", p_ok: true, p_faits: 0, p_echecs: 0, p_detail: null });
    expect(Date.parse(String(c.p_debut))).toBeGreaterThanOrEqual(avant - 1000);
    expect(String(c.p_debut)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  test("toutes les boutiques à la fois : les files sont lues sans boutique désignée", async () => {
    await viderFiles("console");
    expect(appelsCourriels).toEqual([null]);
    expect(appelsLettres).toEqual([null]);
  });

  test("SkanFact : trente boutiques au plus par tour", async () => {
    await viderFiles("console");
    expect(rpcs.find((r) => r.fn === "taches_skanfact_dues")?.args).toEqual({ p_limite: 30 });
  });
});

describe("viderFiles — les e-mails de commande", () => {
  test("dix par tour de file, tant qu'un tour en a dix : faits et échecs s'additionnent", async () => {
    toursCourriels = [tour(10, 10), tour(8, 10), tour(3, 4)];
    const b = await viderFiles("console");
    expect(appelsCourriels).toHaveLength(3);
    expect(b.courriels).toEqual({ faits: 21, echecs: 3, raison: null });
    expect(notes("courriels")[0]).toMatchObject({ p_ok: true, p_faits: 21, p_echecs: 3 });
  });

  test("dix tours au plus, même si la file en a encore", async () => {
    toursCourriels = Array.from({ length: 15 }, () => tour(10, 10));
    const b = await viderFiles("console");
    expect(appelsCourriels).toHaveLength(10);
    expect(b.courriels.faits).toBe(100);
  });

  test("la raison d'un tour est gardée (la dernière dite)", async () => {
    toursCourriels = [tour(10, 10, { raison: "Domaine en attente" }), tour(2, 2)];
    expect((await viderFiles("console")).courriels.raison).toBe("Domaine en attente");
  });

  test("une erreur de la file arrête les e-mails et est notée comme un échec", async () => {
    toursCourriels = [tour(10, 10), tour(0, 0, { erreur: "Fournisseur d'e-mails injoignable" }), tour(10, 10)];
    const b = await viderFiles("console");
    expect(appelsCourriels).toHaveLength(2);
    expect(b.courriels).toEqual({ faits: 10, echecs: 0, raison: "Fournisseur d'e-mails injoignable" });
    expect(notes("courriels")[0]).toMatchObject({ p_ok: false, p_detail: "Fournisseur d'e-mails injoignable" });
  });

  test("une file qui lève : l'échec est noté, et SkanFact et les lettres passent quand même", async () => {
    toursCourriels = [() => { throw new Error("base indisponible"); }];
    dues = ["b1"];
    bilanSf = () => ({ faits: 2, refuses: 0, plus_tard: 0, coupee: false });
    toursLettres = [tourL(5, 5)];
    const b = await viderFiles("console");
    expect(b.courriels.raison).toBe("base indisponible");
    expect(notes("courriels")[0]).toMatchObject({ p_ok: false, p_detail: "base indisponible" });
    expect(b.skanfact.faits).toBe(2);
    expect(b.lettres.faits).toBe(5);
  });

  test("les demandes de compte pro et de devis (à l'équipe) partent dans le même passage, comptées avec les e-mails", async () => {
    toursCourriels = [tour(2, 2)];
    toursEquipe = [tour(1, 2, { raison: "Boîte pleine" })];
    const b = await viderFiles("console");
    expect(b.courriels).toEqual({ faits: 3, echecs: 1, raison: "Boîte pleine" });
  });

  test("ce qui est levé sans être une erreur est dit tel quel, coupé à 300 caractères", async () => {
    toursCourriels = [() => { throw "x".repeat(500); }];
    const b = await viderFiles("console");
    expect(b.courriels.raison).toBe("x".repeat(300));
  });
});

describe("viderFiles — les envois à SkanFact", () => {
  test("boutique par boutique, vingt envois au plus chacune ; les compteurs s'additionnent", async () => {
    dues = ["b1", "b2"];
    bilanSf = (id) => (id === "b1" ? { faits: 3, refuses: 1, plus_tard: 0, coupee: false } : { faits: 2, refuses: 0, plus_tard: 0, coupee: false });
    const b = await viderFiles("console");
    expect(envoisSf.map((e) => e.id)).toEqual(["b1", "b2"]);
    expect(envoisSf.every((e) => e.options.max === 20)).toBe(true);
    expect(b.skanfact).toEqual({ faits: 5, echecs: 1, plus_tard: 0, boutiques: 2, raison: null });
    expect(notes("skanfact")[0]).toMatchObject({ p_ok: true, p_faits: 5, p_echecs: 1, p_detail: null });
  });

  test("chaque boutique a six secondes au plus, prises sur le temps du tour", async () => {
    dues = ["b1"];
    await viderFiles("console");
    expect(envoisSf[0].options.budgetMs).toBe(6000);
  });

  test("le temps de chaque boutique est réduit à ce qui reste du tour, moins une demi-seconde", async () => {
    dues = ["b1"];
    await viderFiles("console", 4000);
    const budget = envoisSf[0].options.budgetMs!;
    expect(budget).toBeLessThanOrEqual(3500);
    expect(budget).toBeGreaterThan(2500);
  });

  test("les envois remis à plus tard sont comptés et dits", async () => {
    dues = ["b1", "b2"];
    bilanSf = () => ({ faits: 1, refuses: 0, plus_tard: 2, coupee: false });
    const b = await viderFiles("console");
    expect(b.skanfact.plus_tard).toBe(4);
    expect(b.skanfact.raison).toBe("4 pour plus tard : SkanFact n'a pas pris l'envoi cette fois.");
    expect(notes("skanfact")[0]).toMatchObject({ p_ok: true, p_detail: "4 pour plus tard : SkanFact n'a pas pris l'envoi cette fois." });
  });

  test("le temps du tour écoulé : le reste part au tour suivant, et c'est dit", async () => {
    dues = ["b1", "b2"];
    const b = await viderFiles("console", 0);
    expect(envoisSf).toHaveLength(0);
    expect(b.skanfact.boutiques).toBe(0);
    expect(b.skanfact.raison).toBe("Le temps du tour est écoulé : le reste part au tour suivant.");
  });

  test("la base ne rend pas les boutiques dues : l'échec est noté avec son message", async () => {
    erreurDues = "fonction introuvable";
    const b = await viderFiles("heure");
    expect(b.skanfact.raison).toBe("fonction introuvable");
    expect(notes("skanfact")[0]).toMatchObject({ p_ok: false, p_detail: "fonction introuvable", p_declencheur: "heure" });
  });

  test("aucune boutique rendue (null) : rien à envoyer, sans erreur", async () => {
    dues = null;
    const b = await viderFiles("console");
    expect(b.skanfact).toEqual({ faits: 0, echecs: 0, plus_tard: 0, boutiques: 0, raison: null });
    expect(notes("skanfact")[0]).toMatchObject({ p_ok: true });
  });

  test("un envoi qui lève arrête SkanFact, noté en échec ; les lettres passent quand même", async () => {
    dues = ["b1", "b2"];
    bilanSf = (id) => {
      if (id === "b2") throw new Error("SkanFact injoignable");
      return { faits: 1, refuses: 0, plus_tard: 0, coupee: false };
    };
    toursLettres = [tourL(1, 1)];
    const b = await viderFiles("console");
    expect(b.skanfact).toMatchObject({ faits: 1, boutiques: 1, raison: "SkanFact injoignable" });
    expect(notes("skanfact")[0]).toMatchObject({ p_ok: false });
    expect(b.lettres.faits).toBe(1);
  });
});

describe("viderFiles — les lettres aux inscrits", () => {
  test("des lots, tant qu'il en reste et que des lettres partent ; le tour est noté", async () => {
    toursLettres = [tourL(100, 100), tourL(97, 100), tourL(12, 12), tourL(0, 0)];
    const b = await viderFiles("console");
    expect(appelsLettres).toHaveLength(4);
    expect(b.lettres).toEqual({ faits: 209, echecs: 3, raison: null });
    expect(notes("lettres")[0]).toMatchObject({ p_tache: "lettres", p_ok: true, p_faits: 209, p_echecs: 3, p_detail: null });
  });

  test("six lots au plus par tour", async () => {
    toursLettres = Array.from({ length: 10 }, () => tourL(100, 100));
    const b = await viderFiles("console");
    expect(appelsLettres).toHaveLength(6);
    expect(b.lettres.faits).toBe(600);
  });

  test("un lot où rien ne part arrête la file (le fournisseur refuse tout)", async () => {
    toursLettres = [tourL(0, 100, { raison: "Quota du fournisseur atteint" }), tourL(100, 100)];
    const b = await viderFiles("console");
    expect(appelsLettres).toHaveLength(1);
    expect(b.lettres).toEqual({ faits: 0, echecs: 100, raison: "Quota du fournisseur atteint" });
    expect(notes("lettres")).toHaveLength(1);
  });

  test("une erreur de la file arrête les lettres et est notée comme un échec", async () => {
    toursLettres = [tourL(0, 0, { erreur: "Lettre introuvable" })];
    const b = await viderFiles("console");
    expect(b.lettres.raison).toBe("Lettre introuvable");
    expect(notes("lettres")[0]).toMatchObject({ p_ok: false, p_detail: "Lettre introuvable", p_faits: 0 });
  });

  test("une file qui lève est notée en échec, même sans lettre essayée", async () => {
    toursLettres = [() => { throw new Error("base indisponible"); }];
    const b = await viderFiles("console");
    expect(b.lettres.raison).toBe("base indisponible");
    expect(notes("lettres")[0]).toMatchObject({ p_ok: false, p_detail: "base indisponible" });
  });

  test("moins de trois secondes restantes : aucune lettre n'est tentée", async () => {
    toursLettres = [tourL(5, 5)];
    await viderFiles("console", 2000);
    expect(appelsLettres).toHaveLength(0);
    expect(notes("lettres")).toHaveLength(0);
  });

  test("les trois files sont notées dans l'ordre : e-mails, SkanFact, lettres", async () => {
    toursLettres = [tourL(1, 1)];
    await viderFiles("console");
    expect(notes().map((n) => n.p_tache)).toEqual(["courriels", "skanfact", "lettres"]);
  });
});

describe("viderFiles — sans temps ni base", () => {
  test("un budget nul : aucune file n'est tentée, mais les e-mails et SkanFact sont notés", async () => {
    toursCourriels = [tour(10, 10)];
    toursLettres = [tourL(5, 5)];
    const b = await viderFiles("console", 0);
    expect(appelsCourriels).toHaveLength(0);
    expect(appelsLettres).toHaveLength(0);
    expect(b.courriels).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(notes().map((n) => n.p_tache)).toEqual(["courriels", "skanfact"]);
  });
});

describe("viderFiles — les commandes jamais confirmées (commande.expiration_heures)", () => {
  test("d'abord, avant les e-mails (ceux des annulations partent dans le même passage) ; cinq cents au plus", async () => {
    expirees = 3;
    const b = await viderFiles("heure");
    expect(rpcs[1]).toEqual({ fn: "commandes_expirer", args: { p_limite: 500 } });
    expect(b.expirations).toEqual({ faits: 3, raison: null });
    expect(notes("expirations")[0]).toMatchObject({ p_tache: "expirations", p_declencheur: "heure", p_ok: true, p_faits: 3, p_echecs: 0, p_detail: null });
    expect(notes().map((n) => n.p_tache)).toEqual(["expirations", "courriels", "skanfact"]);
  });

  test("rien d'annulé : aucun tour noté", async () => {
    await viderFiles("heure");
    expect(notes("expirations")).toHaveLength(0);
  });

  test("la base refuse : noté en échec, et les autres files passent quand même", async () => {
    erreurExpirer = "délai dépassé";
    const b = await viderFiles("console");
    expect(b.expirations).toEqual({ faits: 0, raison: "délai dépassé" });
    expect(notes("expirations")[0]).toMatchObject({ p_ok: false, p_faits: 0, p_detail: "délai dépassé" });
    expect(notes().map((n) => n.p_tache)).toEqual(["expirations", "courriels", "skanfact"]);
  });
});

describe("viderFiles — le référencement (IndexNow, Search Console)", () => {
  test("après les autres files ; noté seulement s'il y a eu à faire", async () => {
    tourRef.indexnow = () => ({ faits: 12, echecs: 0, raison: null });
    const b = await viderFiles("heure");
    expect(b.indexnow).toEqual({ faits: 12, echecs: 0, raison: null });
    expect(b.search_console).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(notes().map((n) => n.p_tache)).toEqual(["courriels", "skanfact", "indexnow"]);
    expect(notes("indexnow")[0]).toMatchObject({ p_declencheur: "heure", p_ok: true, p_faits: 12, p_echecs: 0, p_detail: null });
  });

  test("des échecs se notent aussi, avec leur raison", async () => {
    tourRef.search_console = () => ({ faits: 2, echecs: 1, raison: "une propriété refusée" });
    await viderFiles("console");
    expect(notes("search_console")[0]).toMatchObject({ p_ok: true, p_faits: 2, p_echecs: 1, p_detail: "une propriété refusée" });
  });

  test("un tour qui lève : noté en échec, l'autre passe quand même", async () => {
    tourRef.indexnow = () => { throw new Error("IndexNow injoignable"); };
    tourRef.search_console = () => ({ faits: 1, echecs: 0, raison: null });
    const b = await viderFiles("heure");
    expect(b.indexnow).toEqual({ faits: 0, echecs: 0, raison: "IndexNow injoignable" });
    expect(notes("indexnow")[0]).toMatchObject({ p_ok: false, p_detail: "IndexNow injoignable" });
    expect(notes("search_console")[0]).toMatchObject({ p_ok: true, p_faits: 1 });
  });

  test("l'ossature : sans lot, aucun tour n'a rien à faire", async () => {
    expect(await vraiIndexNow.tourIndexNow(Date.now() + 1000)).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(await vraieSearchConsole.tourSearchConsole(Date.now() + 1000)).toEqual({ faits: 0, echecs: 0, raison: null });
  });
});
