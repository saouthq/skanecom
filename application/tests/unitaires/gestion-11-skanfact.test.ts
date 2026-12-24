import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* La file des envois vers le SkanFact du commerçant (lib/gestion/skanfact.ts) :
   les montants en texte décimal, la facture (remise répartie au millime près,
   ligne coupée en deux, livraison à part), l'avoir d'un retour, le corps de
   chaque envoi, le classement des réponses de SkanFact, puis la file elle-même
   et les clés quittées. Tout ce qui sort du module est simulé, puis rendu à la
   fin : le client de service (un faux `rpc` qui note ses appels), l'adresse et
   le secret de SkanFact, le déchiffrement de la clé, les files d'e-mails et de
   messages, le contexte d'exécution du Worker, et `fetch` (SkanFact). */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "cle-service-de-test";
// lib/supabase.ts (importé par les files réelles) lit la clé publique à l'import.
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

// Copiés avant de simuler : mock.module remplace les exports en place.
const vraiService = { ...(await import("@/lib/console/service")) };
const vraiSkanfactConsole = { ...(await import("@/lib/console/skanfact")) };
const vraiChiffre = { ...(await import("@/lib/gestion/chiffre")) };
const vraisCourriels = { ...(await import("@/lib/courriels/commandes")) };
const vraisMessages = { ...(await import("@/lib/messages/commandes")) };
const vraiContexte = { ...(await import("vinext/shims/request-context")) };

/* ---- l'état simulé ---- */

type Reponse = { data: unknown; error: unknown };
type AppelRpc = { f: string; a: Record<string, unknown> };
let rpcs: AppelRpc[] = [];
let gestionnaires: Record<string, (a: Record<string, unknown>) => Reponse | Promise<Reponse>> = {};
let servicePanne = false;
const service = {
  rpc: async (f: string, a: Record<string, unknown> = {}) => {
    rpcs.push({ f, a });
    const g = gestionnaires[f];
    return g ? await g(a) : { data: null, error: null };
  },
};

let adresse: string | null = null;
let secret: string | null = null;
let dechiffrements: { range: string; contexte: string }[] = [];
let appelsCourriels: unknown[] = [];
let appelsMessages: unknown[] = [];
type Contexte = { waitUntil(p: Promise<unknown>): void } | null;
let contexte: () => Contexte = () => null;

type AppelFetch = { url: string; init: RequestInit; corps: Record<string, unknown> };
let appelsFetch: AppelFetch[] = [];
let repondre: (a: AppelFetch) => Response | Promise<Response> = () => new Response("{}", { status: 200 });

mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => {
    if (servicePanne) throw new Error("base indisponible");
    return service;
  },
}));
mock.module("@/lib/console/skanfact", () => ({ ...vraiSkanfactConsole, adresseSkanFact: () => adresse, secretPartenaire: () => secret }));
mock.module("@/lib/gestion/chiffre", () => ({
  ...vraiChiffre,
  // « chiffre:<clé> » se relit ; le reste ne se relit plus (le chiffrement a changé).
  dechiffrer: async (range: string, ctx: string) => {
    dechiffrements.push({ range, contexte: ctx });
    return range.startsWith("chiffre:") ? range.slice("chiffre:".length) : null;
  },
}));
mock.module("@/lib/courriels/commandes", () => ({
  ...vraisCourriels,
  envoyerCourrielsCommandes: async (b: unknown) => { appelsCourriels.push(b); return 0; },
}));
mock.module("@/lib/messages/commandes", () => ({
  ...vraisMessages,
  envoyerMessagesCommandes: async (b: unknown) => { appelsMessages.push(b); return 0; },
}));
mock.module("vinext/shims/request-context", () => ({ ...vraiContexte, getRequestExecutionContext: () => contexte() }));

const {
  classer, construire, couperCles, enFond, envoyerApres, envoyerFile, lignesDeFacture, lignesDuRetour, texte,
} = await import("@/lib/gestion/skanfact");

const fetchAvant = globalThis.fetch;
const setTimeoutAvant = globalThis.setTimeout;
afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/console/skanfact", () => vraiSkanfactConsole);
  mock.module("@/lib/gestion/chiffre", () => vraiChiffre);
  mock.module("@/lib/courriels/commandes", () => vraisCourriels);
  mock.module("@/lib/messages/commandes", () => vraisMessages);
  mock.module("vinext/shims/request-context", () => vraiContexte);
  globalThis.fetch = fetchAvant;
  globalThis.setTimeout = setTimeoutAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

const URL_SF = "https://skanfact.essai.invalid";

beforeEach(() => {
  rpcs = [];
  gestionnaires = { skanfact_prendre: (a) => ({ data: { corps: a.p_corps }, error: null }) };
  servicePanne = false;
  adresse = URL_SF;
  secret = null;
  dechiffrements = [];
  appelsCourriels = [];
  appelsMessages = [];
  contexte = () => null;
  appelsFetch = [];
  repondre = () => new Response("{}", { status: 200 });
  globalThis.fetch = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const a: AppelFetch = { url: String(url), init, corps: init.body ? JSON.parse(String(init.body)) : {} };
    appelsFetch.push(a);
    return repondre(a);
  }) as typeof fetch;
});

/* ---- les données d'essai ---- */

type Envoi = Parameters<typeof construire>[0];
type Commande = Envoi["commande"];
type LigneSf = { designation: string; code?: string; quantite: string; prixUnitaireTTC: string; tauxTva: string };

const commande = (autres: Partial<Commande> = {}): Commande => ({
  id: "c-1", numero: "CMD-1042", statut: "confirmee", mode_paiement: "cod", statut_paiement: "en_attente",
  client_id: "cl-9", nom: "Leïla Ben Salah", telephone: "+21698123456", email: "leila@exemple.tn",
  adresse: "12 rue de Marseille, Tunis", matricule: null, raison_sociale: null, frais: 7000, remise: 0, total: 66800, ...autres,
});
const LIGNES: Envoi["lignes"] = [{ id: "l-1", designation: "Valise cabine 55 cm", code: "VAL-55", quantite: 2, prix: 29900, total: 59800 }];
const envoi = (genre: Envoi["genre"], autres: Partial<Envoi> = {}): Envoi => ({
  id: "e-1", genre, cle: "cle-e-1", corps: null, essais: 0, motif: null, facture: null, paiement_a_part: false,
  commande: commande(), lignes: LIGNES, sav_ligne: null, retour_client: null, ...autres,
});
const CONNEXION = { entreprise: "ent/7", cle_chiffree: "chiffre:cle-boutique", tva_produits: "19", tva_livraison: "7" };
const F = { connexion: CONNEXION, jour: "2026-12-05" };
const fichier = (envois: Envoi[], connexion = CONNEXION) => ({ data: { connexion, jour: "2026-12-05", envois }, error: null });

const VALISE: LigneSf = { designation: "Valise cabine 55 cm", code: "VAL-55", quantite: "2", prixUnitaireTTC: "29.900", tauxTva: "19" };
const LIVRAISON: LigneSf = { designation: "Livraison", quantite: "1", prixUnitaireTTC: "7.000", tauxTva: "7" };
const CLIENT = { nom: "Leïla Ben Salah", ref: "cl-9", email: "leila@exemple.tn", telephone: "+21698123456", adresse: "12 rue de Marseille, Tunis" };

const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json" } });
const REPONSE_FACTURE = {
  facture: { id: "F-1", numero: "F-2026-0001", date: "2026-12-05", netAPayer: "66.800", reste: "0.000", ecran: "/ventes/factures/F-1", client: { nom: "Leïla" } },
  deja: false,
};
const noters = () => rpcs.filter((r) => r.f === "skanfact_noter").map((r) => r.a);
const pris = () => rpcs.filter((r) => r.f === "skanfact_prendre").map((r) => r.a);

/* ---- texte ---- */

describe("texte : des millimes en texte décimal, sans nombre à virgule", () => {
  test("29900 millimes s'écrivent « 29.900 »", () => {
    expect(texte(29900)).toBe("29.900");
  });

  test("les millimes gardent toujours trois chiffres", () => {
    expect(texte(0)).toBe("0.000");
    expect(texte(5)).toBe("0.005");
    expect(texte(50)).toBe("0.050");
    expect(texte(189000)).toBe("189.000");
  });

  test("un grand montant n'a pas de séparateur de milliers (un point décimal seul)", () => {
    expect(texte(1234567)).toBe("1234.567");
    expect(texte(999_999_999)).toBe("999999.999");
  });

  test("un négatif d'au moins un dinar garde son signe", () => {
    expect(texte(-1500)).toBe("-1.500");
  });

  test("un négatif de moins d'un dinar garde aussi son signe", () => {
    expect(texte(-500)).toBe("-0.500");
    expect(texte(-1)).toBe("-0.001");
    expect(texte(-999)).toBe("-0.999");
    expect(texte(-1000)).toBe("-1.000");
  });
});

/* ---- lignesDeFacture ---- */

const ligneSource = (id: string | undefined, quantite: number, total: number, designation = `Article ${id}`, code: string | null = null) =>
  ({ ...(id ? { id } : {}), designation, code, quantite, total });
const valeur = (lignes: LigneSf[]) => lignes.reduce((s, l) => s + Number(l.quantite) * Math.round(Number(l.prixUnitaireTTC) * 1000), 0);

describe("lignesDeFacture : les lignes de la facture", () => {
  test("sans remise ni livraison : la ligne telle quelle, au taux des produits", () => {
    expect(lignesDeFacture([ligneSource("l-1", 2, 59800, "Valise cabine 55 cm", "VAL-55")], 0, 0, "19", "7")).toEqual({
      lignes: [VALISE], sources: ["l-1"], total: 59800,
    });
  });

  test("la livraison : une ligne à part, à son propre taux, sans ligne de commande d'origine", () => {
    expect(lignesDeFacture([ligneSource("l-1", 2, 59800, "Valise cabine 55 cm", "VAL-55")], 0, 7000, "19", "7")).toEqual({
      lignes: [VALISE, LIVRAISON], sources: ["l-1", null], total: 66800,
    });
  });

  test("la remise est répartie au prorata des lignes : 10 000 sur 60 000 + 40 000", () => {
    const r = lignesDeFacture([ligneSource("a", 1, 60000), ligneSource("b", 1, 40000)], 10000, 0, "19", "7");
    expect(r).toEqual({
      lignes: [
        { designation: "Article a", quantite: "1", prixUnitaireTTC: "54.000", tauxTva: "19" },
        { designation: "Article b", quantite: "1", prixUnitaireTTC: "36.000", tauxTva: "19" },
      ],
      sources: ["a", "b"],
      total: 90000,
    });
  });

  test("les millimes qui restent vont, un à un, aux premières lignes à égalité", () => {
    const r = lignesDeFacture([ligneSource("a", 1, 10000), ligneSource("b", 1, 10000), ligneSource("c", 1, 10000)], 100, 0, "19", "7");
    if ("erreur" in r) throw new Error(r.erreur);
    expect(r.lignes.map((l) => l.prixUnitaireTTC)).toEqual(["9.966", "9.967", "9.967"]);
    expect(valeur(r.lignes)).toBe(29900);
  });

  test("à part perdue égale, le millime restant va à la plus grande ligne", () => {
    const r = lignesDeFacture([ligneSource("petite", 1, 1000), ligneSource("grande", 1, 3000)], 2, 0, "19", "7");
    if ("erreur" in r) throw new Error(r.erreur);
    expect(r.lignes.map((l) => l.prixUnitaireTTC)).toEqual(["1.000", "2.998"]);
  });

  test("une quantité qui ne divise pas son prix remisé : la ligne se coupe en deux, un millime d'écart", () => {
    const r = lignesDeFacture([ligneSource("l", 3, 30000, "Chargeur 18 V", "CH-18")], 1000, 0, "19", "7");
    expect(r).toEqual({
      lignes: [
        { designation: "Chargeur 18 V", code: "CH-18", quantite: "1", prixUnitaireTTC: "9.666", tauxTva: "19" },
        { designation: "Chargeur 18 V", code: "CH-18", quantite: "2", prixUnitaireTTC: "9.667", tauxTva: "19" },
      ],
      sources: ["l", "l"],
      total: 29000,
    });
  });

  test("une remise égale aux articles : les lignes à 0.000, reste la livraison", () => {
    const r = lignesDeFacture([ligneSource("l", 2, 5000)], 5000, 7000, "19", "7");
    expect(r).toEqual({
      lignes: [{ designation: "Article l", quantite: "2", prixUnitaireTTC: "0.000", tauxTva: "19" }, LIVRAISON],
      sources: ["l", null],
      total: 7000,
    });
  });

  test("la désignation est coupée à 300 signes, le code à 60 ; un code vide n'est pas envoyé", () => {
    const r = lignesDeFacture([ligneSource("l", 1, 1000, "é".repeat(400), "C".repeat(80)), ligneSource("m", 1, 1000, "Sans code", "")], 0, 0, "19", "7");
    if ("erreur" in r) throw new Error(r.erreur);
    expect(r.lignes[0].designation).toBe("é".repeat(300));
    expect(r.lignes[0].code).toBe("C".repeat(60));
    expect("code" in r.lignes[1]).toBe(false);
  });

  test("une ligne sans identifiant : sa source est nulle", () => {
    const r = lignesDeFacture([ligneSource(undefined, 1, 1000)], 0, 0, "19", "7");
    if ("erreur" in r) throw new Error(r.erreur);
    expect(r.sources).toEqual([null]);
  });

  test("une commande sans ligne est refusée", () => {
    expect(lignesDeFacture([], 0, 7000, "19", "7")).toEqual({ erreur: "La commande n'a pas de ligne" });
  });

  test("une remise plus grande que les articles est refusée", () => {
    expect(lignesDeFacture([ligneSource("l", 1, 1000)], 1001, 0, "19", "7")).toEqual({ erreur: "La remise dépasse le montant des articles" });
  });

  test("toujours : les lignes valent exactement le total payé, au millime près", () => {
    let graine = 7;
    const hasard = (n: number) => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine % n; };
    for (let essai = 0; essai < 200; essai++) {
      const source = Array.from({ length: 1 + hasard(5) }, (_, i) => ligneSource(`l${i}`, 1 + hasard(7), hasard(300000)));
      const somme = source.reduce((s, l) => s + l.total, 0);
      const remise = somme ? hasard(somme + 1) : 0;
      const frais = hasard(3) ? 7000 : 0;
      const r = lignesDeFacture(source, remise, frais, "19", "7");
      if ("erreur" in r) throw new Error(r.erreur);
      expect(r.total).toBe(somme - remise + frais);
      expect(valeur(r.lignes)).toBe(r.total);
      // Chaque ligne de commande garde sa quantité, répartie sur une ou deux lignes à un millime d'écart.
      for (const l of source) {
        const siennes = r.lignes.filter((_, i) => r.sources[i] === l.id);
        expect(siennes.reduce((s, x) => s + Number(x.quantite), 0)).toBe(l.quantite);
        expect(siennes.length).toBeLessThanOrEqual(2);
        if (siennes.length === 2) {
          expect(Math.round(Number(siennes[1].prixUnitaireTTC) * 1000) - Math.round(Number(siennes[0].prixUnitaireTTC) * 1000)).toBe(1);
        }
        for (const x of siennes) expect(Number(x.quantite)).toBeGreaterThan(0);
      }
    }
  });
});

/* ---- Plusieurs taux de TVA sur la même facture (migration 134200) ---- */

describe("la TVA de chaque article", () => {
  const PANIER = [
    { id: "l-1", designation: "Disjoncteur 16A", code: "ART1077", quantite: 3, total: 1_238_250, tva: "7" },
    { id: "l-2", designation: "Vis bois", code: "ART1007", quantite: 7, total: 315_000, tva: "19" },
    { id: "l-3", designation: "Téflon", code: "ART1280", quantite: 1, total: 89_000, tva: null },
  ];
  const milli = (s: string) => Math.round(Number(s) * 1000);
  const somme = (l: { quantite: string; prixUnitaireTTC: string }[]) => l.reduce((s, x) => s + Number(x.quantite) * milli(x.prixUnitaireTTC), 0);

  test("chaque ligne part à son taux ; sans taux, celui de la connexion", () => {
    const f = lignesDeFacture(PANIER, 0, 7000, "13", "19");
    if ("erreur" in f) throw new Error(f.erreur);
    expect(f.lignes.map((l) => [l.designation, l.tauxTva])).toEqual([["Disjoncteur 16A", "7"], ["Vis bois", "19"], ["Téflon", "13"], ["Livraison", "19"]]);
    expect(somme(f.lignes)).toBe(f.total);
  });

  test("avec une remise, chaque taux en porte sa part et le total reste exact au millime", () => {
    for (const remise of [1, 7, 999, 12_345, 100_001, 1_642_249, 1_642_250]) {
      const f = lignesDeFacture(PANIER, remise, 7000, "13", "19");
      if ("erreur" in f) throw new Error(f.erreur);
      expect(somme(f.lignes)).toBe(1_642_250 - remise + 7000);
      expect(f.total).toBe(1_642_250 - remise + 7000);
      // Une ligne coupée en deux par la remise garde le même taux des deux côtés.
      f.lignes.forEach((l, i) => expect(l.tauxTva).toBe(f.sources[i] === "l-1" ? "7" : f.sources[i] === "l-3" ? "13" : "19"));
    }
  });

  test("un montant rendu qui n'est pas le prix des pièces se partage entre leurs taux", () => {
    const f = lignesDeFacture(PANIER, 0, 0, "13", "19");
    if ("erreur" in f) throw new Error(f.erreur);
    const r = lignesDuRetour(f.lignes, f.sources, [{ ligne_id: "l-1", quantite: 1 }, { ligne_id: "l-2", quantite: 1 }], 400_001, { numero: "K-1", frais: 0 }, "13");
    if ("erreur" in r) throw new Error(r.erreur);
    expect(r.lignes.map((l) => l.tauxTva)).toEqual(["7", "19"]);
    expect(somme(r.lignes)).toBe(400_001);
  });

  test("l'écart d'un échange : aux taux que dit la TVA du mois, pas au prorata de toute la facture", () => {
    const f = lignesDeFacture(PANIER, 0, 7000, "13", "19");
    if ("erreur" in f) throw new Error(f.erreur);
    const avec = (taux: { tva: string | null; montant: number }[]) => {
      const r = lignesDuRetour(f.lignes, f.sources, [], 20_000, { numero: "K-1", frais: 7000 }, "13", taux);
      if ("erreur" in r) throw new Error(r.erreur);
      expect(somme(r.lignes)).toBe(20_000);
      return r.lignes.map((l) => l.tauxTva);
    };
    expect(avec([{ tva: "19", montant: 20_000 }])).toEqual(["19"]);
    // Une part manque, sans taux, ou à un taux que la facture ne porte pas : au prorata, comme avant.
    expect(avec([{ tva: "19", montant: 19_000 }])).toEqual(["7", "19", "13"]);
    expect(avec([{ tva: null, montant: 20_000 }])).toEqual(["7", "19", "13"]);
    expect(avec([{ tva: "99", montant: 20_000 }])).toEqual(["7", "19", "13"]);
  });

  test("un geste sans pièce désignée : les taux de toute la facture ; rien de facturé, le taux de la connexion", () => {
    const f = lignesDeFacture(PANIER, 0, 7000, "13", "19");
    if ("erreur" in f) throw new Error(f.erreur);
    const r = lignesDuRetour(f.lignes, f.sources, [], 50_000, { numero: "K-1", frais: 7000 }, "13");
    if ("erreur" in r) throw new Error(r.erreur);
    expect(r.lignes.map((l) => l.tauxTva)).toEqual(["7", "19", "13"]);
    expect(somme(r.lignes)).toBe(50_000);
    expect(lignesDuRetour([], [], [], 5_000, { numero: "K-1", frais: 0 }, "13")).toEqual({
      lignes: [{ designation: "Retour sur la commande K-1", quantite: "1", prixUnitaireTTC: "5.000", tauxTva: "13" }],
    });
  });
});

/* ---- lignesDuRetour ---- */

describe("lignesDuRetour : l'avoir d'un retour client", () => {
  const plan = lignesDeFacture(
    [ligneSource("l-1", 2, 59800, "Valise cabine 55 cm", "VAL-55"), ligneSource("l-2", 1, 15000, "Housse", null)], 0, 7000, "19", "7",
  );
  if ("erreur" in plan) throw new Error(plan.erreur);
  const C = { numero: "CMD-1042", frais: 7000 };
  const HOUSSE: LigneSf = { designation: "Housse", quantite: "1", prixUnitaireTTC: "15.000", tauxTva: "19" };

  test("l'argent rendu égale le prix facturé : les pièces rendues, à leur prix", () => {
    expect(lignesDuRetour(plan.lignes, plan.sources, [{ ligne_id: "l-1", quantite: 1 }], 29900, C, "19"))
      .toEqual({ lignes: [{ ...VALISE, quantite: "1" }] });
  });

  test("plusieurs pièces de plusieurs lignes", () => {
    expect(lignesDuRetour(plan.lignes, plan.sources, [{ ligne_id: "l-1", quantite: 2 }, { ligne_id: "l-2", quantite: 1 }], 74800, C, "19"))
      .toEqual({ lignes: [VALISE, HOUSSE] });
  });

  test("le prix et la livraison rendus : la ligne de livraison s'ajoute", () => {
    expect(lignesDuRetour(plan.lignes, plan.sources, [{ ligne_id: "l-1", quantite: 1 }], 36900, C, "19"))
      .toEqual({ lignes: [{ ...VALISE, quantite: "1" }, LIVRAISON] });
  });

  test("seule la livraison rendue (aucune pièce) : la ligne de livraison", () => {
    expect(lignesDuRetour(plan.lignes, plan.sources, [], 7000, C, "19")).toEqual({ lignes: [LIVRAISON] });
  });

  test("un geste ou une retenue : une seule ligne au montant vraiment rendu", () => {
    expect(lignesDuRetour(plan.lignes, plan.sources, [{ ligne_id: "l-1", quantite: 1 }], 25000, C, "19")).toEqual({
      lignes: [{ designation: "Retour sur la commande CMD-1042", quantite: "1", prixUnitaireTTC: "25.000", tauxTva: "19" }],
    });
  });

  test("sans frais de livraison sur la commande, la livraison n'est pas reprise", () => {
    expect(lignesDuRetour(plan.lignes, plan.sources, [{ ligne_id: "l-1", quantite: 1 }], 36900, { numero: "CMD-1042", frais: 0 }, "19")).toEqual({
      lignes: [{ designation: "Retour sur la commande CMD-1042", quantite: "1", prixUnitaireTTC: "36.900", tauxTva: "19" }],
    });
  });

  test("une ligne coupée en deux au millime se reprend dans l'ordre", () => {
    const coupe = lignesDeFacture([ligneSource("l", 3, 30000, "Chargeur", null)], 1000, 0, "19", "7");
    if ("erreur" in coupe) throw new Error(coupe.erreur);
    expect(lignesDuRetour(coupe.lignes, coupe.sources, [{ ligne_id: "l", quantite: 1 }], 9666, C, "19")).toEqual({
      lignes: [{ designation: "Chargeur", quantite: "1", prixUnitaireTTC: "9.666", tauxTva: "19" }],
    });
    expect(lignesDuRetour(coupe.lignes, coupe.sources, [{ ligne_id: "l", quantite: 2 }], 19333, C, "19")).toEqual({
      lignes: [
        { designation: "Chargeur", quantite: "1", prixUnitaireTTC: "9.666", tauxTva: "19" },
        { designation: "Chargeur", quantite: "1", prixUnitaireTTC: "9.667", tauxTva: "19" },
      ],
    });
  });

  test("une pièce rapportée qui n'est pas sur la facture : refusé", () => {
    const erreur = { erreur: "Une pièce rapportée n'est pas sur la facture de la commande" };
    expect(lignesDuRetour(plan.lignes, plan.sources, [{ ligne_id: "l-9", quantite: 1 }], 1000, C, "19")).toEqual(erreur);
    expect(lignesDuRetour(plan.lignes, plan.sources, [{ ligne_id: "l-1", quantite: 3 }], 89700, C, "19")).toEqual(erreur);
    // La facture figée a moins de lignes que le plan : la pièce manquante n'y est pas.
    expect(lignesDuRetour([], plan.sources, [{ ligne_id: "l-1", quantite: 1 }], 29900, C, "19")).toEqual(erreur);
  });

  test("une quantité nulle ne prend rien", () => {
    expect(lignesDuRetour(plan.lignes, plan.sources, [{ ligne_id: "l-1", quantite: 0 }], 7000, C, "19")).toEqual({ lignes: [LIVRAISON] });
  });

  test("rien de rendu (0, négatif, illisible) : pas d'avoir", () => {
    for (const m of [0, -100, Number.NaN]) {
      expect(lignesDuRetour(plan.lignes, plan.sources, [{ ligne_id: "l-1", quantite: 1 }], m, C, "19"))
        .toEqual({ erreur: "Rien n'a été rendu au client : pas d'avoir" });
    }
  });

  test("la désignation de la ligne unique est coupée à 300 signes", () => {
    const r = lignesDuRetour(plan.lignes, plan.sources, [], 1, { numero: "N".repeat(400), frais: 0 }, "19");
    if ("erreur" in r) throw new Error(r.erreur);
    expect(r.lignes[0].designation).toHaveLength(300);
    expect(r.lignes[0].prixUnitaireTTC).toBe("0.001");
  });
});

/* ---- construire ---- */

describe("construire : la facture", () => {
  test("la référence, le jour, le client du contrat, les lignes, le total attendu ; pas de timbre", () => {
    expect(construire(envoi("facture"), F, null)).toEqual({
      corps: { reference: "CMD-1042", date: "2026-12-05", client: CLIENT, lignes: [VALISE, LIVRAISON], timbre: false, totalAttendu: "66.800" },
    });
  });

  test("un échange ne facture que l'écart, et dit d'où il vient", () => {
    const r = construire(envoi("facture", { commande: commande({ echange_de: "CMD-1007", remise: 39800, frais: 0, total: 20000 }) }), F, null) as { corps: { lignes: LigneSf[]; totalAttendu: string } };
    expect(r.corps.lignes).toEqual([{ ...VALISE, designation: "Valise cabine 55 cm (échange, commande CMD-1007)", prixUnitaireTTC: "10.000" }]);
    expect(r.corps.totalAttendu).toBe("20.000");
  });

  test("payée à la livraison (COD) : l'encaissement part avec la facture, en espèces", () => {
    const r = construire(envoi("facture", { commande: commande({ statut_paiement: "paye" }) }), F, null);
    expect(r).toMatchObject({ corps: { paiement: { id: "commande", mode: "especes", montant: "66.800", date: "2026-12-05", reference: "" } } });
  });

  test("payée en ligne (Konnect) : l'encaissement est « en_ligne »", () => {
    const r = construire(envoi("facture", { commande: commande({ statut_paiement: "paye", mode_paiement: "konnect" }) }), F, null);
    expect(r).toMatchObject({ corps: { paiement: { mode: "en_ligne" } } });
  });

  test("l'encaissement envoyé à part (B3) ne part pas avec la facture", () => {
    const r = construire(envoi("facture", { paiement_a_part: true, commande: commande({ statut_paiement: "paye" }) }), F, null);
    expect("corps" in r && "paiement" in r.corps).toBe(false);
  });

  test("pas payée : pas d'encaissement", () => {
    const r = construire(envoi("facture"), F, null);
    expect("corps" in r && "paiement" in r.corps).toBe(false);
  });

  test("une commande à 0 (remise totale, sans livraison) : pas d'encaissement même payée", () => {
    const r = construire(envoi("facture", { commande: commande({ statut_paiement: "paye", remise: 59800, frais: 0, total: 0 }) }), F, null);
    expect(r).toMatchObject({ corps: { totalAttendu: "0.000" } });
    expect("corps" in r && "paiement" in r.corps).toBe(false);
  });

  test("le client : la raison sociale l'emporte sur le nom ; le matricule fiscal part", () => {
    const r = construire(envoi("facture", { commande: commande({ raison_sociale: "SARL Atlas Import", matricule: "1234567/A/M/000" }) }), F, null);
    expect(r).toMatchObject({ corps: { client: { nom: "SARL Atlas Import", matricule: "1234567/A/M/000" } } });
  });

  test("le client : un e-mail illisible, un téléphone ou une adresse absents ne partent pas ; sans compte, pas de ref", () => {
    const r = construire(envoi("facture", { commande: commande({ email: "leila@", telephone: null, adresse: "", client_id: null }) }), F, null);
    expect(r).toMatchObject({ corps: { client: { nom: "Leïla Ben Salah" } } });
    if (!("corps" in r)) throw new Error("corps attendu");
    expect(r.corps.client).toEqual({ nom: "Leïla Ben Salah" });
  });

  test("le client : chaque champ coupé à la longueur du contrat", () => {
    const r = construire(envoi("facture", {
      commande: commande({ nom: "N".repeat(400), telephone: "9".repeat(50), adresse: "A".repeat(1200), matricule: "M".repeat(50), email: `${"e".repeat(310)}@exemple.tn` }),
    }), F, null);
    if (!("corps" in r)) throw new Error("corps attendu");
    const c = r.corps.client as Record<string, string>;
    expect([c.nom.length, c.telephone.length, c.adresse.length, c.matricule.length, c.email.length]).toEqual([300, 40, 1000, 40, 300]);
  });

  test("des lignes qui ne font pas le total de la commande : refusé, les deux montants dits", () => {
    expect(construire(envoi("facture", { commande: commande({ total: 70000 }) }), F, null))
      .toEqual({ erreur: "Les lignes font 66.800 TND et la commande 70.000 TND" });
  });

  test("une commande sans ligne : refusée", () => {
    expect(construire(envoi("facture", { lignes: [] }), F, null)).toEqual({ erreur: "La commande n'a pas de ligne" });
  });
});

describe("construire : le paiement à la livraison (B3)", () => {
  test("le montant de la commande, en espèces, sous la clé de l'envoi", () => {
    // Un règlement à échéance : son moyen, sa part, le jour où il est arrivé, le numéro du chèque.
    const echeance = commande({ mode_paiement: "echeance", reglement_moyen: "cheque", statut_paiement: "paye" });
    expect(construire(envoi("paiement", { cle: "reglement-7", commande: echeance, reglement: { moyen: "cheque", montant: 30000, recu_le: "2026-12-04T00:00:00", reference: "0012345, BIAT" } }), F, {}))
      .toEqual({ corps: { id: "reglement-7", mode: "cheque", montant: "30.000", date: "2026-12-04", reference: "0012345, BIAT" } });
    expect(construire(envoi("paiement", { cle: "reglement-8", commande: echeance, reglement: { moyen: "virement", montant: 36800, recu_le: "2026-12-05", reference: null } }), F, {}))
      .toMatchObject({ corps: { mode: "virement", reference: "" } });
    // Une traite : SkanFact ne connaît pas ce moyen, il la note « autre » (alpha, Mourad N062).
    expect(construire(envoi("paiement", { cle: "reglement-9", commande: echeance, reglement: { moyen: "traite", montant: 36800, recu_le: "2026-12-05", reference: "T-01" } }), F, {}))
      .toMatchObject({ corps: { mode: "autre", reference: "T-01" } });
    // La facture d'une commande à échéance ne porte jamais d'encaissement : ses règlements partent à part.
    expect(JSON.stringify(construire(envoi("facture", { commande: echeance }), F, null))).not.toContain("paiement");
    // Retirée au magasin et payée par carte : la facture le dit (alpha, Mourad N071).
    expect(construire(envoi("paiement", { cle: "paiement-CMD-1042", commande: commande({ paye_par: "carte" }) }), F, {})).toMatchObject({ corps: { mode: "carte" } });
    expect(construire(envoi("facture", { commande: commande({ statut_paiement: "paye", paye_par: "cheque" }) }), F, null)).toMatchObject({ corps: { paiement: { mode: "cheque" } } });
    expect(construire(envoi("paiement", { cle: "paiement-CMD-1042" }), F, {})).toEqual({
      corps: { id: "paiement-CMD-1042", mode: "especes", montant: "66.800", date: "2026-12-05", reference: "" },
    });
  });

  test("une commande à 0 : rien à envoyer", () => {
    expect(construire(envoi("paiement", { commande: commande({ total: 0 }) }), F, {})).toEqual({ rien: true });
  });
});

describe("construire : le retour des pièces rapportées par le client", () => {
  const retour = (autres: Partial<NonNullable<Envoi["retour_client"]>> = {}, c: Partial<Commande> = { statut_paiement: "paye" }) =>
    envoi("retour", { commande: commande(c), retour_client: { montant: 29900, mode: "especes", lignes: [{ ligne_id: "l-1", quantite: 1 }], ...autres } });

  test("une valise rendue en espèces : l'avoir, et l'argent rendu", () => {
    expect(construire(retour(), F, { lignes: [VALISE, LIVRAISON] })).toEqual({
      corps: {
        id: "cle-e-1", date: "2026-12-05", motif: "Retour", timbre: false,
        lignes: [{ ...VALISE, quantite: "1" }],
        remboursement: { mode: "especes", montant: "29.900", reference: "" },
        totalAttendu: "29.900",
      },
    });
  });

  test("rendu par virement : le mode « virement »", () => {
    expect(construire(retour({ mode: "virement" }), F, null)).toMatchObject({ corps: { remboursement: { mode: "virement" } } });
  });

  test("un bon d'achat (avoir) : rien ne sort de la caisse, pas de remboursement", () => {
    const r = construire(retour({ mode: "avoir" }), F, null);
    expect(r).toMatchObject({ corps: { totalAttendu: "29.900" } });
    expect("corps" in r && "remboursement" in r.corps).toBe(false);
  });

  test("une part déduite de ce qu'il devait : seul l'argent sorti est un remboursement", () => {
    // Vente à 107 réglée plus tard, 80 reçus, tout rapporté : l'avoir vaut 107, la caisse n'en sort que 80.
    const corps = (argent: number) => { const r = construire(retour({ argent }), F, null); return "corps" in r ? r.corps : null; };
    expect(corps(20_000)).toMatchObject({ remboursement: { mode: "especes", montant: "20.000" }, totalAttendu: "29.900" });
    expect(corps(0)).toMatchObject({ totalAttendu: "29.900" });
    expect(corps(0)).not.toHaveProperty("remboursement");
  });

  test("une commande pas encore payée : pas de remboursement", () => {
    const r = construire(retour({}, { statut_paiement: "en_attente" }), F, null);
    expect("corps" in r && "remboursement" in r.corps).toBe(false);
  });

  test("les lignes de la facture faite font foi (sinon, celles recalculées)", () => {
    const facturee: LigneSf = { ...VALISE, prixUnitaireTTC: "29.000" };
    expect(construire(retour({ montant: 29000 }), F, { lignes: [facturee, LIVRAISON] }))
      .toMatchObject({ corps: { lignes: [{ ...facturee, quantite: "1" }], totalAttendu: "29.000" } });
    expect(construire(retour(), F, { lignes: "illisible" })).toMatchObject({ corps: { lignes: [{ ...VALISE, quantite: "1" }] } });
  });

  test("le motif noté par l'équipe part avec l'avoir", () => {
    expect(construire({ ...retour(), motif: "Roue cassée" }, F, null)).toMatchObject({ corps: { motif: "Roue cassée" } });
  });

  test("une pièce qui n'est pas sur la facture : refusé", () => {
    expect(construire(retour({ lignes: [{ ligne_id: "l-9", quantite: 1 }] }), F, null))
      .toEqual({ erreur: "Une pièce rapportée n'est pas sur la facture de la commande" });
  });

  test("une commande sans ligne : refusée avant tout", () => {
    expect(construire({ ...retour(), lignes: [] }, F, null)).toEqual({ erreur: "La commande n'a pas de ligne" });
  });
});

describe("construire : l'article remboursé au SAV", () => {
  const sav = (c: Partial<Commande> = { statut_paiement: "paye" }, autres: Partial<Envoi> = {}) =>
    envoi("retour", { commande: commande(c), sav_ligne: "l-1", motif: "SAV-0042", ...autres });

  test("une unité, à son prix facturé, et l'argent rendu selon le paiement de la commande", () => {
    expect(construire(sav(), F, { lignes: [VALISE, LIVRAISON] })).toEqual({
      corps: {
        id: "cle-e-1", date: "2026-12-05", motif: "SAV-0042", timbre: false,
        lignes: [{ ...VALISE, quantite: "1" }],
        remboursement: { mode: "especes", montant: "29.900", reference: "" },
        totalAttendu: "29.900",
      },
    });
  });

  test("payée en ligne : remboursée en ligne", () => {
    expect(construire(sav({ statut_paiement: "paye", mode_paiement: "konnect" }), F, { lignes: [VALISE, LIVRAISON] }))
      .toMatchObject({ corps: { remboursement: { mode: "en_ligne" } } });
  });

  test("sans les lignes de la facture faite : la ligne recalculée", () => {
    expect(construire(sav(), F, {})).toMatchObject({ corps: { lignes: [{ ...VALISE, quantite: "1" }], totalAttendu: "29.900" } });
    expect(construire(sav(), F, null)).toMatchObject({ corps: { lignes: [{ ...VALISE, quantite: "1" }] } });
  });

  test("pas payée, ou un article à 0 : pas d'argent rendu", () => {
    const pasPayee = construire(sav({ statut_paiement: "en_attente" }), F, null);
    expect("corps" in pasPayee && "remboursement" in pasPayee.corps).toBe(false);
    const gratuit = construire(sav(), F, { lignes: [{ ...VALISE, prixUnitaireTTC: "0.000" }] });
    expect(gratuit).toMatchObject({ corps: { totalAttendu: "0.000" } });
    expect("corps" in gratuit && "remboursement" in gratuit.corps).toBe(false);
  });

  test("sans motif : « Retour »", () => {
    expect(construire(sav(undefined, { motif: null }), F, null)).toMatchObject({ corps: { motif: "Retour" } });
  });

  test("un article qui n'est pas sur la facture : refusé", () => {
    const erreur = { erreur: "L'article remboursé n'est pas sur la facture de la commande" };
    expect(construire(sav(undefined, { sav_ligne: "l-9" }), F, null)).toEqual(erreur);
    expect(construire(sav(undefined, { lignes: [] }), F, null)).toEqual(erreur);
  });
});

describe("construire : toute la commande reprise (refusée, annulée)", () => {
  test("l'avoir de la facture entière, sans argent rendu ; le timbre comme la facture", () => {
    expect(construire(envoi("retour", { motif: "Refus à la livraison" }), F, { timbre: true })).toEqual({
      corps: { id: "cle-e-1", date: "2026-12-05", motif: "Refus à la livraison", timbre: true },
    });
  });

  test("sans facture lue ni motif : pas de timbre, motif « Retour »", () => {
    expect(construire(envoi("retour"), F, null)).toEqual({ corps: { id: "cle-e-1", date: "2026-12-05", motif: "Retour", timbre: false } });
    expect(construire(envoi("retour"), F, { timbre: "oui" })).toMatchObject({ corps: { timbre: false } });
  });
});

/* ---- classer ---- */

describe("classer : la réponse de SkanFact, rangée", () => {
  test("une facture faite : la pièce et son reste, jamais le client", () => {
    expect(classer(201, REPONSE_FACTURE, "facture")).toEqual({
      resultat: "fait",
      reponse: {
        facture: { id: "F-1", numero: "F-2026-0001", date: "2026-12-05", netAPayer: "66.800", reste: "0.000", ecran: "/ventes/factures/F-1" },
        deja: false,
      },
    });
  });

  test("une facture déjà faite (renvoi à l'identique) : « deja »", () => {
    expect(classer(200, { ...REPONSE_FACTURE, deja: true }, "facture")).toMatchObject({ resultat: "fait", reponse: { deja: true } });
  });

  test("ne sont gardés que les textes, nombres et booléens", () => {
    const r = classer(200, { facture: { id: "F-1", numero: 42, reste: 0, date: null, ecran: { x: 1 } } }, "facture");
    expect(r).toEqual({ resultat: "fait", reponse: { facture: { id: "F-1", numero: 42, reste: 0 }, deja: false } });
  });

  test("une réponse sans facture : renvoyée plus tard", () => {
    expect(classer(200, { deja: true }, "facture"))
      .toEqual({ resultat: "plus_tard", erreur: "SkanFact a répondu sans la facture : la demande sera renvoyée" });
  });

  test("un paiement fait : la facture et son reste, sans « deja »", () => {
    expect(classer(200, { facture: { id: "F-1", reste: "0.000" } }, "paiement"))
      .toEqual({ resultat: "fait", reponse: { facture: { id: "F-1", reste: "0.000" } } });
    expect(classer(200, {}, "paiement")).toEqual({ resultat: "fait", reponse: { facture: {} } });
  });

  test("un retour fait : l'avoir, le remboursement, « deja »", () => {
    const corps = { facture: { id: "F-1" }, retour: { avoir: { id: "A-1", numero: "AV-2026-0003", montant: "29.900", client: "x" }, rembourse: "29.900", deja: true } };
    expect(classer(200, corps, "retour")).toEqual({
      resultat: "fait",
      reponse: { facture: { id: "F-1" }, avoir: { id: "A-1", numero: "AV-2026-0003", montant: "29.900" }, rembourse: "29.900", deja: true },
    });
  });

  test("un retour sans remboursement dit : null", () => {
    expect(classer(200, { retour: { avoir: { numero: "AV-1" } } }, "retour"))
      .toMatchObject({ resultat: "fait", reponse: { avoir: { numero: "AV-1" }, rembourse: null, deja: false } });
  });

  test("un retour sans avoir : renvoyé plus tard", () => {
    expect(classer(200, { retour: {} }, "retour"))
      .toEqual({ resultat: "plus_tard", erreur: "SkanFact a répondu sans l'avoir : la demande sera renvoyée" });
  });

  test("un 2xx sans corps lisible : renvoyé plus tard, le statut dit", () => {
    expect(classer(200, null, "facture")).toEqual({ resultat: "plus_tard", erreur: "SkanFact a répondu 200 : la demande sera renvoyée" });
  });

  test("401 : la clé refusée, la boutique se reconnecte", () => {
    expect(classer(401, { motif: "jeton expiré" }, "facture")).toEqual({
      resultat: "coupee",
      erreur: "SkanFact refuse la clé de la boutique (accès retiré ou clé expirée) : reconnectez la boutique à SkanFact",
    });
  });

  test("403 : le motif de SkanFact, avec une majuscule ; sinon le geste manquant", () => {
    expect(classer(403, { motif: "  geste non accordé " }, "facture")).toEqual({ resultat: "refuse", erreur: "Geste non accordé" });
    expect(classer(403, null, "facture")).toEqual({
      resultat: "refuse",
      erreur: "La clé de la boutique n'a pas le geste « facturer les commandes de la boutique » : reconnectez la boutique à SkanFact",
    });
  });

  test("404 : l'entreprise (facture) ou la facture (paiement, retour) introuvable", () => {
    expect(classer(404, null, "facture")).toEqual({ resultat: "refuse", erreur: "SkanFact ne trouve pas l'entreprise de la boutique avec cette clé" });
    expect(classer(404, {}, "paiement")).toEqual({ resultat: "refuse", erreur: "SkanFact ne trouve pas la facture de cette commande" });
    expect(classer(404, { motif: "commande inconnue" }, "retour")).toEqual({ resultat: "refuse", erreur: "Commande inconnue" });
  });

  test("400, 409, 422 : refusé, avec le champ en cause", () => {
    expect(classer(409, { motif: "le total ne correspond pas", champ: "totalAttendu" }, "facture"))
      .toEqual({ resultat: "refuse", erreur: "Le total ne correspond pas (champ « totalAttendu »)" });
    expect(classer(400, null, "facture")).toEqual({ resultat: "refuse", erreur: "SkanFact refuse cette demande" });
    expect(classer(422, { motif: "   ", champ: 3 }, "retour")).toEqual({ resultat: "refuse", erreur: "SkanFact refuse cette demande" });
  });

  test("429 et 5xx : renvoyés plus tard, à l'identique", () => {
    expect(classer(429, null, "facture")).toEqual({ resultat: "plus_tard", erreur: "Trop de demandes à SkanFact à la fois : renvoyée dans un instant" });
    for (const s of [500, 502, 503]) {
      expect(classer(s, null, "facture"))
        .toEqual({ resultat: "plus_tard", erreur: "SkanFact ne répond pas pour l'instant : la demande sera renvoyée, à l'identique" });
    }
  });

  test("un autre statut (une redirection, 418) : renvoyé plus tard, le statut dit", () => {
    expect(classer(302, null, "facture")).toEqual({ resultat: "plus_tard", erreur: "SkanFact a répondu 302 : la demande sera renvoyée" });
    expect(classer(418, { motif: "théière" }, "paiement")).toEqual({ resultat: "plus_tard", erreur: "SkanFact a répondu 418 : la demande sera renvoyée" });
  });
});

/* ---- couperCles ---- */

describe("couperCles : les clés quittées, coupées dans SkanFact", () => {
  const CLES = [
    { id: "k1", cle_chiffree: "illisible" },
    { id: "k2", cle_chiffree: "chiffre:c2" },
    { id: "k3", cle_chiffree: "chiffre:c3" },
    { id: "k4", cle_chiffree: "chiffre:c4" },
    { id: "k5", cle_chiffree: "chiffre:c5" },
    { id: "k6", cle_chiffree: "chiffre:c6" },
  ];
  const STATUTS: Record<string, number | "panne"> = { c2: 200, c3: 404, c4: 500, c5: 401, c6: "panne" };

  test("sans adresse ou sans secret de SkanFact : rien n'est tenté", async () => {
    secret = null;
    expect(await couperCles("b-1")).toEqual({ coupees: 0, en_attente: 0 });
    secret = "s".repeat(40);
    adresse = null;
    expect(await couperCles("b-1")).toEqual({ coupees: 0, en_attente: 0 });
    expect(rpcs).toEqual([]);
  });

  test("200 et 404 la retirent ; une panne, un 5xx, un 401 la renvoient plus tard ; une clé illisible est oubliée", async () => {
    secret = "secret-de-skanecom-".repeat(3);
    gestionnaires.skanfact_prendre_coupures = () => ({ data: CLES, error: null });
    repondre = (a) => {
      const s = STATUTS[String(a.corps.cle)];
      if (s === "panne") throw new TypeError("fetch failed");
      return new Response(null, { status: s });
    };
    expect(await couperCles("b-1")).toEqual({ coupees: 2, en_attente: 3 });
    expect(rpcs[0]).toEqual({ f: "skanfact_prendre_coupures", a: { p_boutique_id: "b-1" } });
    expect(rpcs.filter((r) => r.f === "skanfact_noter_coupure").map((r) => r.a)).toEqual([
      { p_id: "k1", p_resultat: "fait", p_erreur: null },
      { p_id: "k2", p_resultat: "fait", p_erreur: null },
      { p_id: "k3", p_resultat: "fait", p_erreur: null },
      { p_id: "k4", p_resultat: "plus_tard", p_erreur: "SkanFact a répondu 500" },
      { p_id: "k5", p_resultat: "plus_tard", p_erreur: "SkanFact refuse le secret de SkanEcom, qui s'en occupe" },
      { p_id: "k6", p_resultat: "plus_tard", p_erreur: "SkanFact ne répond pas" },
    ]);
    // Chaque clé se déchiffre dans le contexte de sa boutique.
    expect(dechiffrements.every((d) => d.contexte === "b-1")).toBe(true);
    // La clé illisible ne part pas ; les autres partent au point de déconnexion, avec le secret de SkanEcom.
    expect(appelsFetch.map((a) => a.corps.cle)).toEqual(["c2", "c3", "c4", "c5", "c6"]);
    for (const a of appelsFetch) {
      expect(a.url).toBe(`${URL_SF}/v1/partenaires/skanecom/deconnecter`);
      expect(a.init.method).toBe("POST");
      expect((a.init.headers as Record<string, string>).authorization).toBe(`Bearer ${secret}`);
    }
  });

  test("aucune clé à couper : rien", async () => {
    secret = "s".repeat(40);
    expect(await couperCles("b-1")).toEqual({ coupees: 0, en_attente: 0 });
    expect(appelsFetch).toEqual([]);
  });

  test("la base en panne : jamais d'exception, la file reste telle quelle", async () => {
    secret = "s".repeat(40);
    servicePanne = true;
    expect(await couperCles("b-1")).toEqual({ coupees: 0, en_attente: 0 });
  });
});

/* ---- envoyerFile ---- */

/* ---- une commande réglée avec un avoir (…_skanfact_avoir_paiement) ---- */

// B : une valise à 150, payée 50 à la livraison et 100 avec l'avoir d'un retour sur A.
const AVOIR = "AVOIR-0123456789";
const RETOUR_A = { id: "retour-a", date: "2026-12-01", motif: "Articles rapportés par le client", timbre: false, lignes: [], totalAttendu: "100.000" };
const source = (autres: Record<string, unknown> = {}) => ({ commande: "CMD-1000", cle: "retour-a", etat: "fait", corps: RETOUR_A, montant: 100_000, servi: false, ...autres });
const commandeB = (autres: Partial<Commande> = {}) => commande({ numero: "CMD-1050", statut: "livree", frais: 0, remise: 100_000, total: 50_000, par_avoir: 100_000, ...autres });
const LIGNES_B: Envoi["lignes"] = [{ id: "l-b", designation: "Valise", code: "VAL", quantite: 1, prix: 150_000, total: 150_000 }];
const VALISE_B = (prix: string): LigneSf => ({ designation: "Valise", code: "VAL", quantite: "1", prixUnitaireTTC: prix, tauxTva: "19" });
const FACTURE_B = { lignes: [VALISE_B("150.000")], totalAttendu: "150.000" };
const envoiAvoir = (retours: unknown[], autres: Partial<Envoi> = {}) => envoi("paiement", {
  id: "e-av", cle: "avoir", commande: commandeB(), lignes: LIGNES_B, facture: { etat: "fait", corps: FACTURE_B },
  avoir: { code: AVOIR, retours } as Envoi["avoir"], ...autres,
});
const RENDRE_A = (montant: string) => ({ commande: "CMD-1000", id: "retour-a", corps: { ...RETOUR_A, date: "2026-12-05", remboursement: { mode: "autre", montant, reference: `Avoir ${AVOIR}` } } });

describe("une commande réglée avec un avoir", () => {
  test("sa facture porte le prix entier : l'avoir a déjà réduit celle du retour", () => {
    const r = construire(envoi("facture", { commande: commandeB(), lignes: LIGNES_B, paiement_a_part: true }), F, null);
    expect(r).toMatchObject({ corps: { lignes: [{ quantite: "1", prixUnitaireTTC: "150.000" }], totalAttendu: "150.000" } });
    expect((r as { corps: object }).corps).not.toHaveProperty("paiement");
  });

  test("payée en ligne : l'encaissement de la facture est l'argent reçu, pas l'avoir", () => {
    const r = construire(envoi("facture", { commande: commandeB({ mode_paiement: "konnect", statut_paiement: "paye" }), lignes: LIGNES_B }), F, null);
    expect(r).toMatchObject({ corps: { paiement: { montant: "50.000" }, totalAttendu: "150.000" } });
  });

  test("payée toute entière avec l'avoir : aucun encaissement sur la facture", () => {
    const r = construire(envoi("facture", { commande: commandeB({ remise: 150_000, total: 0, par_avoir: 150_000, statut_paiement: "paye" }), lignes: LIGNES_B }), F, null);
    expect(r).toMatchObject({ corps: { totalAttendu: "150.000" } });
    expect((r as { corps: object }).corps).not.toHaveProperty("paiement");
  });

  test("l'argent sort du retour et entre sur la facture : même montant, même jour, même repère", () => {
    expect(construire(envoiAvoir([source()]), F, FACTURE_B)).toEqual({
      corps: {
        code: AVOIR, montant: "100.000", rendre: [RENDRE_A("100.000")],
        paiement: { id: "avoir", mode: "autre", montant: "100.000", date: "2026-12-05", reference: `Avoir ${AVOIR}` },
      },
    });
  });

  test("un avoir plus grand que la commande : seulement ce qu'elle en a pris", () => {
    const r = construire(envoiAvoir([source({ montant: 250_000 })]), F, FACTURE_B);
    expect(r).toMatchObject({ corps: { rendre: [RENDRE_A("100.000")], paiement: { montant: "100.000" } } });
    expect((r as { corps: object }).corps).not.toHaveProperty("reste");
  });

  test("le retour n'est pas encore chez SkanFact : l'avoir attend, rien n'est figé", () => {
    expect(construire(envoiAvoir([source({ etat: "a_envoyer", corps: null })]), F, FACTURE_B)).toEqual({ attend: true });
    expect(construire(envoiAvoir([source({ etat: "refuse" })]), F, FACTURE_B)).toEqual({ attend: true });
  });

  test("un avoir qui avait déjà servi : rien ne part, la somme reste à passer à la main", () => {
    expect(construire(envoiAvoir([source({ servi: true })]), F, FACTURE_B)).toEqual({
      corps: { code: AVOIR, montant: "100.000", rendre: [], paiement: null, reste: { montant: "100.000", raison: "servi", commande: "CMD-1000" } },
    });
  });

  test("un avoir d'avant la connexion : SkanFact n'a pas ce retour", () => {
    expect(construire(envoiAvoir([]), F, FACTURE_B)).toEqual({
      corps: { code: AVOIR, montant: "100.000", rendre: [], paiement: null, reste: { montant: "100.000", raison: "avant" } },
    });
  });

  test("une facture partie « remise déduite » (avant cette règle) garde la sienne", () => {
    const ancienne = { lignes: [VALISE_B("50.000")], totalAttendu: "50.000" };
    expect(construire(envoiAvoir([source()]), F, ancienne)).toEqual({ rien: true });
    const retour = envoi("retour", {
      commande: commandeB({ statut_paiement: "paye" }), lignes: LIGNES_B,
      retour_client: { montant: 50_000, mode: "especes", lignes: [{ ligne_id: "l-b", quantite: 1 }] },
    });
    expect(construire(retour, F, ancienne)).toMatchObject({ corps: { lignes: [{ designation: "Valise", prixUnitaireTTC: "50.000" }], totalAttendu: "50.000" } });
  });

  test("rapportée à son tour, elle revient à son prix entier, en avoir : aucun argent ne sort", () => {
    const retour = envoi("retour", {
      commande: commandeB({ statut_paiement: "paye" }), lignes: LIGNES_B,
      retour_client: { montant: 150_000, mode: "avoir", lignes: [{ ligne_id: "l-b", quantite: 1 }] },
    });
    const r = construire(retour, F, FACTURE_B);
    expect(r).toMatchObject({ corps: { lignes: [{ designation: "Valise", prixUnitaireTTC: "150.000" }], totalAttendu: "150.000" } });
    expect((r as { corps: object }).corps).not.toHaveProperty("remboursement");
  });

  const RENDU = { facture: { id: "F-A", reste: "0.000" }, retour: { avoir: { id: "A-1", numero: "AV-1" }, rembourse: "100.000", deja: true } };

  test("la file : rendu sur le retour, puis encaissé sur la facture", async () => {
    gestionnaires.skanfact_file = () => fichier([envoiAvoir([source()])]);
    repondre = (a) => (a.url.endsWith("/retours") ? json(RENDU) : json({ facture: { id: "F-B", reste: "0.000" } }));
    expect(await envoyerFile("b-1", { numero: "CMD-1050" })).toEqual({ faits: 1, refuses: 0, plus_tard: 0, coupee: false });
    expect(appelsFetch.map((a) => a.url)).toEqual([
      `${URL_SF}/v1/entreprises/ent%2F7/commandes-en-ligne/CMD-1000/retours`,
      `${URL_SF}/v1/entreprises/ent%2F7/commandes-en-ligne/CMD-1050/paiements`,
    ]);
    expect(appelsFetch[0].corps).toEqual(RENDRE_A("100.000").corps);
    expect(noters()).toEqual([{
      p_envoi: "e-av", p_resultat: "fait", p_erreur: null, p_reponse: { facture: { id: "F-B", reste: "0.000" }, avoir_regle: { code: AVOIR, montant: "100.000" } },
    }]);
  });

  test("SkanFact ne rend pas la somme demandée : rien n'est encaissé, le commerçant le lit", async () => {
    gestionnaires.skanfact_file = () => fichier([envoiAvoir([source()])]);
    repondre = () => json({ ...RENDU, retour: { ...RENDU.retour, rembourse: "40.000" } });
    expect(await envoyerFile("b-1", { numero: "CMD-1050" })).toMatchObject({ faits: 0, refuses: 1 });
    expect(appelsFetch).toHaveLength(1);
    expect(noters()[0]).toMatchObject({ p_resultat: "refuse" });
    expect(String(noters()[0].p_erreur)).toContain("CMD-1000 a déjà été rendu dans SkanFact (40.000 TND)");
  });

  test("une panne entre les deux : tout repart plus tard, à l'identique", async () => {
    gestionnaires.skanfact_file = () => fichier([envoiAvoir([source()])]);
    repondre = (a) => (a.url.endsWith("/retours") ? json(RENDU) : new Response("", { status: 503 }));
    expect(await envoyerFile("b-1", { numero: "CMD-1050" })).toMatchObject({ faits: 0, plus_tard: 1 });
    expect(noters()[0]).toMatchObject({ p_resultat: "plus_tard" });
  });

  test("déjà servi : aucun appel, et ce qui reste à passer à la main est gardé", async () => {
    gestionnaires.skanfact_file = () => fichier([envoiAvoir([source({ servi: true })])]);
    expect(await envoyerFile("b-1", { numero: "CMD-1050" })).toMatchObject({ faits: 1 });
    expect(appelsFetch).toEqual([]);
    expect(noters()[0].p_reponse).toEqual({ avoir_regle: { code: AVOIR, montant: "0.000", reste: { montant: "100.000", raison: "servi", commande: "CMD-1000" } } });
  });

  test("l'avoir du retour encore en route : l'envoi attend, rien n'est pris", async () => {
    gestionnaires.skanfact_file = () => fichier([envoiAvoir([source({ etat: "a_envoyer", corps: null })])]);
    expect(await envoyerFile("b-1", { numero: "CMD-1050" })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
    expect(pris()).toEqual([]);
    expect(noters()).toEqual([]);
  });
});

describe("envoyerFile : faire partir la file d'une boutique", () => {
  test("une facture faite : prise avec son corps, envoyée avec la clé de la boutique, notée faite", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("facture")]);
    repondre = () => json(REPONSE_FACTURE, 201);
    const bilan = await envoyerFile("b-1", { numero: "CMD-1042" });
    expect(bilan).toEqual({ faits: 1, refuses: 0, plus_tard: 0, coupee: false });
    expect(rpcs[0]).toEqual({ f: "skanfact_file", a: { p_boutique_id: "b-1", p_numero: "CMD-1042" } });
    const corps = (construire(envoi("facture"), F, null) as { corps: Record<string, unknown> }).corps;
    expect(pris()).toEqual([{ p_envoi: "e-1", p_corps: corps }]);
    expect(dechiffrements).toEqual([{ range: "chiffre:cle-boutique", contexte: "b-1" }]);
    expect(appelsFetch).toHaveLength(1);
    expect(appelsFetch[0].url).toBe(`${URL_SF}/v1/entreprises/ent%2F7/commandes-en-ligne`);
    expect(appelsFetch[0].init.method).toBe("POST");
    expect(appelsFetch[0].init.headers).toMatchObject({ authorization: "Bearer cle-boutique", "content-type": "application/json" });
    expect(appelsFetch[0].corps).toEqual(corps);
    expect(noters()).toEqual([{
      p_envoi: "e-1", p_resultat: "fait", p_erreur: null,
      p_reponse: { facture: { id: "F-1", numero: "F-2026-0001", date: "2026-12-05", netAPayer: "66.800", reste: "0.000", ecran: "/ventes/factures/F-1" }, deja: false },
    }]);
  });

  test("toute la boutique (sans numéro) : les clés quittées d'abord, le bilan les compte", async () => {
    gestionnaires.skanfact_file = () => fichier([]);
    const bilan = await envoyerFile("b-1");
    expect(bilan).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false, coupures: { coupees: 0, en_attente: 0 } });
    expect(rpcs).toEqual([{ f: "skanfact_file", a: { p_boutique_id: "b-1", p_numero: null } }]);
  });

  test("le paiement part derrière la facture faite pendant le même tour", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("facture"), envoi("paiement", { id: "e-2", cle: "paiement-CMD-1042" })]);
    repondre = (a) => (a.url.endsWith("/paiements") ? json({ facture: { id: "F-1", reste: "0.000" } }) : json(REPONSE_FACTURE));
    expect(await envoyerFile("b-1", { numero: "CMD-1042" })).toEqual({ faits: 2, refuses: 0, plus_tard: 0, coupee: false });
    expect(appelsFetch.map((a) => a.url)).toEqual([
      `${URL_SF}/v1/entreprises/ent%2F7/commandes-en-ligne`,
      `${URL_SF}/v1/entreprises/ent%2F7/commandes-en-ligne/CMD-1042/paiements`,
    ]);
    expect(appelsFetch[1].corps).toEqual({ id: "paiement-CMD-1042", mode: "especes", montant: "66.800", date: "2026-12-05", reference: "" });
  });

  test("un paiement dont la facture n'est pas faite attend son tour : rien n'est pris, rien n'est compté", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("paiement", { facture: { etat: "en_attente", corps: null } })]);
    expect(await envoyerFile("b-1", { numero: "CMD-1042" })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
    expect(pris()).toEqual([]);
    expect(appelsFetch).toEqual([]);
  });

  test("un retour dont la facture a été faite à un tour précédent part, avec ses lignes", async () => {
    const e = envoi("retour", {
      facture: { etat: "fait", corps: { lignes: [VALISE, LIVRAISON] } },
      commande: commande({ numero: "CMD 7", statut_paiement: "paye" }),
      retour_client: { montant: 29900, mode: "especes", lignes: [{ ligne_id: "l-1", quantite: 1 }] },
    });
    gestionnaires.skanfact_file = () => fichier([e]);
    repondre = () => json({ retour: { avoir: { id: "A-1", numero: "AV-1" }, rembourse: "29.900" } });
    expect(await envoyerFile("b-1", { numero: "CMD 7" })).toEqual({ faits: 1, refuses: 0, plus_tard: 0, coupee: false });
    expect(appelsFetch[0].url).toBe(`${URL_SF}/v1/entreprises/ent%2F7/commandes-en-ligne/CMD%207/retours`);
    expect(appelsFetch[0].corps).toMatchObject({ lignes: [{ ...VALISE, quantite: "1" }], totalAttendu: "29.900" });
  });

  test("un corps déjà figé repart à l'identique, même si la commande a changé depuis", async () => {
    const fige = { reference: "CMD-1042", totalAttendu: "66.800", lignes: [VALISE, LIVRAISON] };
    gestionnaires.skanfact_file = () => fichier([envoi("facture", { corps: fige, commande: commande({ total: 1 }) })]);
    repondre = () => json(REPONSE_FACTURE);
    expect(await envoyerFile("b-1", { numero: "CMD-1042" })).toMatchObject({ faits: 1 });
    expect(pris()).toEqual([{ p_envoi: "e-1", p_corps: fige }]);
    expect(appelsFetch[0].corps).toEqual(fige);
  });

  test("le corps que la base a figé fait foi (pas celui recalculé)", async () => {
    const fige = { reference: "CMD-1042", totalAttendu: "60.000" };
    gestionnaires.skanfact_file = () => fichier([envoi("facture")]);
    gestionnaires.skanfact_prendre = () => ({ data: { corps: fige }, error: null });
    repondre = () => json(REPONSE_FACTURE);
    await envoyerFile("b-1", { numero: "CMD-1042" });
    expect(appelsFetch[0].corps).toEqual(fige);
  });

  test("un envoi pris par un autre tour est laissé", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("facture")]);
    gestionnaires.skanfact_prendre = () => ({ data: null, error: null });
    expect(await envoyerFile("b-1", { numero: "CMD-1042" })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
    expect(appelsFetch).toEqual([]);
    expect(noters()).toEqual([]);
  });

  test("un corps impossible à construire : noté refusé, avec sa phrase, sans appel à SkanFact", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("facture", { lignes: [] })]);
    expect(await envoyerFile("b-1", { numero: "CMD-1042" })).toEqual({ faits: 0, refuses: 1, plus_tard: 0, coupee: false });
    expect(pris()).toEqual([{ p_envoi: "e-1", p_corps: null }]);
    expect(noters()).toEqual([{ p_envoi: "e-1", p_resultat: "refuse", p_reponse: null, p_erreur: "La commande n'a pas de ligne" }]);
    expect(appelsFetch).toEqual([]);
  });

  test("un paiement à 0 : noté fait sans appel (« rien »), et pas compté", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("paiement", { facture: { etat: "fait", corps: {} }, commande: commande({ total: 0 }) })]);
    expect(await envoyerFile("b-1", { numero: "CMD-1042" })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
    expect(noters()).toEqual([{ p_envoi: "e-1", p_resultat: "fait", p_reponse: { rien: true }, p_erreur: null }]);
    expect(appelsFetch).toEqual([]);
  });

  test("une clé refusée (401) : l'envoi attend, la boutique est coupée, le tour s'arrête", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("facture"), envoi("facture", { id: "e-2", commande: commande({ id: "c-2", numero: "CMD-1043" }) })]);
    repondre = () => json({ motif: "jeton expiré" }, 401);
    expect(await envoyerFile("b-1", { numero: "CMD-1042" })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: true });
    expect(noters()).toEqual([{
      p_envoi: "e-1", p_resultat: "plus_tard", p_reponse: null,
      p_erreur: "SkanFact refuse la clé de la boutique (accès retiré ou clé expirée) : reconnectez la boutique à SkanFact",
    }]);
    expect(rpcs.filter((r) => r.f === "skanfact_couper")).toEqual([{ f: "skanfact_couper", a: { p_boutique_id: "b-1" } }]);
    expect(pris().map((p) => p.p_envoi)).toEqual(["e-1"]);
  });

  test("refusé, en panne, injoignable, illisible : chacun noté et compté", async () => {
    const envois = ["c-1", "c-2", "c-3", "c-4"].map((id, i) => envoi("facture", { id: `e-${i + 1}`, commande: commande({ id, numero: `CMD-${i + 1}` }) }));
    gestionnaires.skanfact_file = () => fichier(envois);
    let n = 0;
    repondre = () => {
      n++;
      if (n === 1) return json({ motif: "le total ne correspond pas", champ: "totalAttendu" }, 409);
      if (n === 2) return json({}, 503);
      if (n === 3) throw new TypeError("fetch failed");
      return new Response("<html>pas du json</html>", { status: 200 });
    };
    expect(await envoyerFile("b-1", { numero: "CMD-1" })).toEqual({ faits: 0, refuses: 1, plus_tard: 3, coupee: false });
    expect(noters().map((x) => [x.p_resultat, x.p_erreur])).toEqual([
      ["refuse", "Le total ne correspond pas (champ « totalAttendu »)"],
      ["plus_tard", "SkanFact ne répond pas pour l'instant : la demande sera renvoyée, à l'identique"],
      ["plus_tard", "SkanFact ne répond pas : la demande sera renvoyée, à l'identique"],
      ["plus_tard", "SkanFact a répondu 200 : la demande sera renvoyée"],
    ]);
  });

  test("25 envois au plus par tour, ou le nombre demandé", async () => {
    const envois = Array.from({ length: 30 }, (_, i) => envoi("facture", { id: `e-${i}`, commande: commande({ id: `c-${i}`, numero: `CMD-${i}` }) }));
    gestionnaires.skanfact_file = () => fichier(envois);
    repondre = () => json(REPONSE_FACTURE);
    expect(await envoyerFile("b-1", { numero: "x" })).toMatchObject({ faits: 25 });
    rpcs = [];
    expect(await envoyerFile("b-1", { numero: "x", max: 2 })).toMatchObject({ faits: 2 });
    expect(pris().map((p) => p.p_envoi)).toEqual(["e-0", "e-1"]);
  });

  test("le temps imparti écoulé : le tour s'arrête avant de prendre l'envoi suivant", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("facture")]);
    expect(await envoyerFile("b-1", { numero: "CMD-1042", budgetMs: -1 })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
    expect(pris()).toEqual([]);
  });

  test("une file illisible, vide ou en erreur : rien n'est tenté", async () => {
    gestionnaires.skanfact_file = () => ({ data: null, error: { message: "permission denied" } });
    expect(await envoyerFile("b-1", { numero: "x" })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
    gestionnaires.skanfact_file = () => ({ data: null, error: null });
    expect(await envoyerFile("b-1", { numero: "x" })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
    expect(dechiffrements).toEqual([]);
  });

  test("sans adresse de SkanFact : la file attend", async () => {
    adresse = null;
    gestionnaires.skanfact_file = () => fichier([envoi("facture")]);
    expect(await envoyerFile("b-1", { numero: "x" })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false });
    expect(pris()).toEqual([]);
  });

  test("une clé gardée qui ne se relit plus : la boutique est coupée, rien ne part", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("facture")], { ...CONNEXION, cle_chiffree: "ancien-chiffrement" });
    expect(await envoyerFile("b-1", { numero: "x" })).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: true });
    expect(rpcs.map((r) => r.f)).toEqual(["skanfact_file", "skanfact_couper"]);
    expect(appelsFetch).toEqual([]);
  });

  test("la base en panne : jamais d'exception", async () => {
    servicePanne = true;
    expect(await envoyerFile("b-1")).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false, coupures: { coupees: 0, en_attente: 0 } });
  });
});

/* ---- enFond, envoyerApres ---- */

describe("enFond : un travail qui continue après la réponse", () => {
  test("dans un Worker : confié à waitUntil, une erreur avalée (jamais de rejet non géré)", async () => {
    const confies: Promise<unknown>[] = [];
    contexte = () => ({ waitUntil: (p) => confies.push(p) });
    enFond(Promise.reject(new Error("panne")));
    enFond(Promise.resolve(42));
    expect(confies).toHaveLength(2);
    expect(await confies[0]).toBeUndefined();
    expect(await confies[1]).toBe(42);
  });

  test("hors d'une requête (pas de contexte, ou un contexte illisible) : rien ne lève", () => {
    contexte = () => null;
    expect(() => enFond(Promise.resolve())).not.toThrow();
    contexte = () => { throw new Error("hors requête"); };
    expect(() => enFond(Promise.reject(new Error("x")))).not.toThrow();
  });
});

describe("envoyerApres : après un geste sur une commande", () => {
  let confies: Promise<unknown>[];
  beforeEach(() => {
    confies = [];
    contexte = () => ({ waitUntil: (p) => confies.push(p) });
  });

  test("les e-mails et messages partent en fond ; le bilan de la boutique est rendu", async () => {
    gestionnaires.skanfact_file = () => fichier([]);
    expect(await envoyerApres("b-1")).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false, coupures: { coupees: 0, en_attente: 0 } });
    expect(appelsCourriels).toEqual(["b-1"]);
    expect(appelsMessages).toEqual(["b-1"]);
    expect(confies).toHaveLength(2);
    await Promise.all(confies);
  });

  test("pour une commande : ses envois d'abord, puis le reste de la boutique en fond", async () => {
    gestionnaires.skanfact_file = () => fichier([envoi("facture")]);
    repondre = () => json(REPONSE_FACTURE);
    expect(await envoyerApres("b-1", "CMD-1042")).toEqual({ faits: 1, refuses: 0, plus_tard: 0, coupee: false });
    expect(confies).toHaveLength(3);
    await Promise.all(confies);
    expect(rpcs.filter((r) => r.f === "skanfact_file").map((r) => r.a.p_numero)).toEqual(["CMD-1042", null]);
  });

  test("plus de quatre secondes : la réponse n'attend pas, l'envoi continue en fond", async () => {
    let liberer: (r: Reponse) => void = () => {};
    gestionnaires.skanfact_file = () => new Promise<Reponse>((r) => { liberer = r; });
    // L'attente de quatre secondes est ramenée à rien ; les autres minuteries restent vraies.
    globalThis.setTimeout = ((fn: () => void, ms?: number, ...args: unknown[]) =>
      setTimeoutAvant(fn, ms === 4000 ? 0 : ms, ...args)) as unknown as typeof setTimeout;
    try {
      expect(await envoyerApres("b-1")).toBeNull();
    } finally {
      globalThis.setTimeout = setTimeoutAvant;
    }
    // Les e-mails, les messages, et l'envoi lui-même confié au Worker.
    expect(confies).toHaveLength(3);
    liberer(fichier([]));
    const [, , travail] = await Promise.all(confies);
    expect(travail).toEqual({ faits: 0, refuses: 0, plus_tard: 0, coupee: false, coupures: { coupees: 0, en_attente: 0 } });
  });
});
