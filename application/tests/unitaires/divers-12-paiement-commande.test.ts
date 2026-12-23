import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

/* Le paiement en ligne d'une commande, côté serveur : l'ouvrir chez Konnect
   juste après la commande, le relire quand Konnect prévient ou quand
   l'acheteur revient. La clé de la boutique est vraiment chiffrée (AES-GCM,
   le vrai module) dans le contexte de la boutique ; la base est un faux
   client de service, Konnect un faux `fetch` : rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SKANFACT_CHIFFRE"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;

process.env.SKANFACT_CHIFFRE = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

const vraiService = { ...(await import("@/lib/console/service")) };

type Rpc = { nom: string; args: Record<string, unknown> };
let rpcs: Rpc[] = [];
let reponses: Record<string, { data: unknown; error: { message: string } | null }> = {};

mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (nom: string, args: Record<string, unknown>) => {
      rpcs.push({ nom, args });
      return reponses[nom] ?? { data: null, error: null };
    },
  }),
}));

type Appel = { url: string; methode: string; entetes: Record<string, string>; corps: Record<string, unknown> | null };
let appels: Appel[] = [];
let repondre: (a: Appel) => Response | Promise<Response> = () => Response.json({});
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const a: Appel = {
    url: String(url),
    methode: init?.method ?? "GET",
    entetes: Object.fromEntries(new Headers(init?.headers).entries()),
    corps: typeof init?.body === "string" ? JSON.parse(init.body) : null,
  };
  appels.push(a);
  return repondre(a);
}) as typeof fetch;

const { chiffrer } = await import("@/lib/gestion/chiffre");
// La vitrine lit l'état du paiement d'une commande avec la clé publique, comme la page de fin.
const vraiSupabase = { ...(await import("@/lib/supabase")) };
let etat: unknown = null;
mock.module("@/lib/supabase", () => ({ ...vraiSupabase, supabase: { rpc: async (nom: string, args: Record<string, unknown>) => { rpcs.push({ nom, args }); return { data: etat, error: null }; } } }));
const { contexteKonnect, ouvrirPourCommande, regleAEcheance, relirePaiement } = await import("@/lib/paiement/commande");

const erreurs = spyOn(console, "error").mockImplementation(() => {});

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/supabase", () => vraiSupabase);
  globalThis.fetch = fetchAvant;
  erreurs.mockRestore();
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

const BOUTIQUE = "b-maymar";
const CLE = "cle-api-konnect-maymar";
const cleChiffree = (await chiffrer(CLE, contexteKonnect(BOUTIQUE)))!;
const cleDUneAutre = (await chiffrer(CLE, contexteKonnect("b-autre")))!;

const preparation = (p: Record<string, unknown> = {}) => ({
  commande_id: "c-42", numero: "CMD-2026-00042", total_millimes: 189000,
  contact: { nom: "Amel Ben Salah", telephone: "+21620123456", email: null },
  wallet_id: "wallet-5f3a", cle_chiffree: cleChiffree, mode: "essai", cod_actif: true,
  ...p,
});
const demande = { boutiqueId: BOUTIQUE, nomBoutique: "Maymar", numero: "CMD-2026-00042", jeton: "jeton-suivi", origine: "https://maymar.tn" };
const page = { payUrl: "https://gateway.sandbox.konnect.network/pay?ref=ref42abcdef", paymentRef: "ref42abcdef" };
const rpc = (nom: string) => rpcs.find((r) => r.nom === nom)?.args;

beforeEach(() => {
  rpcs = [];
  reponses = {};
  appels = [];
  repondre = () => Response.json(page);
  erreurs.mockClear();
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://projet.supabase.co";
});

describe("contexteKonnect — la clé d'une boutique ne se déchiffre pas pour une autre", () => {
  test("le contexte est « konnect:<id de la boutique> »", () => {
    expect(contexteKonnect("b-maymar")).toBe("konnect:b-maymar");
  });
});

describe("ouvrirPourCommande — ouvrir le paiement juste après la commande", () => {
  test("la commande est préparée avec la boutique, son numéro et le jeton de suivi", async () => {
    reponses.konnect_preparer = { data: preparation(), error: null };
    await ouvrirPourCommande(demande);
    expect(rpc("konnect_preparer")).toEqual({ p_boutique_id: BOUTIQUE, p_numero: "CMD-2026-00042", p_jeton: "jeton-suivi" });
  });

  test("une commande qui ne se paie pas en ligne : rien chez Konnect, le paiement à la livraison reste possible", async () => {
    expect(await ouvrirPourCommande(demande)).toEqual({ ok: false, raison: "Cette commande ne se paie pas en ligne.", codPossible: true });
    expect(appels).toHaveLength(0);
  });

  test("Konnect reçoit la clé déchiffrée, le montant en millimes, la description et les adresses de la boutique", async () => {
    reponses.konnect_preparer = { data: preparation(), error: null };
    await ouvrirPourCommande(demande);
    expect(appels).toHaveLength(1);
    expect(appels[0].url).toBe("https://api.sandbox.konnect.network/api/v2/payments/init-payment");
    expect(appels[0].entetes["x-api-key"]).toBe(CLE);
    expect(appels[0].corps).toMatchObject({
      receiverWalletId: "wallet-5f3a", amount: 189000, orderId: "CMD-2026-00042",
      description: "Commande CMD-2026-00042 — Maymar",
      webhook: "https://maymar.tn/paiement/konnect",
      successUrl: "https://maymar.tn/commande/merci?paiement=retour",
      failUrl: "https://maymar.tn/commande/merci?paiement=retour",
      firstName: "Amel", lastName: "Ben Salah", phoneNumber: "20123456",
    });
  });

  test("le mode réel de la boutique mène à la production de Konnect", async () => {
    reponses.konnect_preparer = { data: preparation({ mode: "reel" }), error: null };
    await ouvrirPourCommande(demande);
    expect(appels[0].url).toBe("https://api.konnect.network/api/v2/payments/init-payment");
  });

  test("le paiement ouvert est noté (référence, adresse, montant, mode) et l'acheteur est envoyé sur la page", async () => {
    reponses.konnect_preparer = { data: preparation(), error: null };
    expect(await ouvrirPourCommande(demande)).toEqual({ ok: true, adresse: page.payUrl });
    expect(rpc("konnect_ouvert")).toEqual({
      p_commande_id: "c-42", p_reference: "ref42abcdef", p_adresse: page.payUrl, p_montant: 189000, p_mode: "essai",
    });
    expect(rpc("konnect_a_reessayer")).toBeUndefined();
  });

  test("le paiement ouvert mais pas noté : l'échec est rendu, le paiement à la livraison selon la boutique", async () => {
    reponses.konnect_preparer = { data: preparation({ cod_actif: false }), error: null };
    reponses.konnect_ouvert = { data: null, error: { message: "Commande introuvable" } };
    expect(await ouvrirPourCommande(demande)).toEqual({ ok: false, raison: "Le paiement n'a pas pu être noté.", codPossible: false });
  });

  test("Konnect ne répond pas et la boutique prend la livraison : on propose le paiement à la livraison, sans nouvel essai", async () => {
    reponses.konnect_preparer = { data: preparation({ cod_actif: true }), error: null };
    repondre = () => Response.json({ message: "Service indisponible" }, { status: 503 });
    expect(await ouvrirPourCommande(demande)).toEqual({ ok: false, raison: "Konnect : Service indisponible", codPossible: true });
    expect(rpc("konnect_a_reessayer")).toBeUndefined();
    expect(rpc("konnect_ouvert")).toBeUndefined();
  });

  test("Konnect ne répond pas et la boutique ne prend que l'en-ligne : la commande attend un nouvel essai", async () => {
    reponses.konnect_preparer = { data: preparation({ cod_actif: false }), error: null };
    repondre = () => { throw new Error("délai dépassé"); };
    expect(await ouvrirPourCommande(demande)).toEqual({ ok: false, raison: "Konnect injoignable : délai dépassé", codPossible: false });
    expect(rpc("konnect_a_reessayer")).toEqual({ p_commande_id: "c-42" });
  });

  test("l'échec est écrit au journal du serveur avec la boutique et le numéro", async () => {
    reponses.konnect_preparer = { data: preparation(), error: null };
    repondre = () => new Response("", { status: 401 });
    await ouvrirPourCommande(demande);
    expect(erreurs).toHaveBeenCalledWith("Konnect (b-maymar, CMD-2026-00042) : Konnect refuse la clé d'API (vérifiez-la, et le mode : essai ou réel).");
  });

  test("une clé chiffrée pour une autre boutique est illisible : rien ne part chez Konnect", async () => {
    reponses.konnect_preparer = { data: preparation({ cle_chiffree: cleDUneAutre, cod_actif: false }), error: null };
    expect(await ouvrirPourCommande(demande)).toEqual({ ok: false, raison: "La clé Konnect de la boutique est illisible.", codPossible: false });
    expect(appels).toHaveLength(0);
    expect(rpc("konnect_a_reessayer")).toEqual({ p_commande_id: "c-42" });
  });

  test("sans le secret de chiffrement sur le serveur : la clé est illisible", async () => {
    const secret = process.env.SKANFACT_CHIFFRE;
    delete process.env.SKANFACT_CHIFFRE;
    try {
      reponses.konnect_preparer = { data: preparation(), error: null };
      expect(await ouvrirPourCommande(demande)).toEqual({ ok: false, raison: "La clé Konnect de la boutique est illisible.", codPossible: true });
    } finally {
      process.env.SKANFACT_CHIFFRE = secret;
    }
  });
});

describe("relirePaiement — relire chez Konnect, puis noter", () => {
  const paiement = (p: Record<string, unknown> = {}) => ({
    reference: "ref42abcdef", boutique_id: BOUTIQUE, commande_id: "c-42", numero: "CMD-2026-00042",
    statut: "en_attente", mode: "essai", cle_chiffree: cleChiffree, ...p,
  });

  test.each([
    ["trop courte", "abc12"],
    ["avec une espace", "ref 42abcdef"],
    ["avec un chemin", "../../etc/passwd"],
    ["vide", ""],
    ["trop longue (81 caractères)", "a".repeat(81)],
    ["accentuée", "référence42"],
  ])("une référence illisible (%s) : rien n'est lu, ni en base ni chez Konnect", async (_cas, reference) => {
    expect(await relirePaiement(reference)).toBeNull();
    expect(rpcs).toHaveLength(0);
    expect(appels).toHaveLength(0);
  });

  test("les références de 6 et de 80 caractères (lettres, chiffres, - et _) sont lues", async () => {
    await relirePaiement("Ab-_09");
    await relirePaiement("z".repeat(80));
    expect(rpcs.map((r) => r.args.p_reference)).toEqual(["Ab-_09", "z".repeat(80)]);
  });

  test("un paiement inconnu : null", async () => {
    expect(await relirePaiement("ref42abcdef")).toBeNull();
    expect(rpc("konnect_paiement")).toEqual({ p_reference: "ref42abcdef" });
  });

  test("le paiement d'une autre boutique : null (une boutique ne relit que les siens)", async () => {
    reponses.konnect_paiement = { data: paiement({ boutique_id: "b-autre" }), error: null };
    expect(await relirePaiement("ref42abcdef", BOUTIQUE)).toBeNull();
    expect(appels).toHaveLength(0);
  });

  test("sans boutique donnée (l'appel de Konnect), le paiement est relu", async () => {
    reponses.konnect_paiement = { data: paiement({ boutique_id: "b-autre", cle_chiffree: null }), error: null };
    expect(await relirePaiement("ref42abcdef")).toEqual({ statut: "en_attente", numero: "CMD-2026-00042" });
  });

  test("un paiement déjà payé n'est pas relu chez Konnect", async () => {
    reponses.konnect_paiement = { data: paiement({ statut: "paye" }), error: null };
    expect(await relirePaiement("ref42abcdef", BOUTIQUE)).toEqual({ statut: "paye", numero: "CMD-2026-00042" });
    expect(appels).toHaveLength(0);
  });

  test("une boutique sans clé enregistrée : l'état connu est rendu tel quel", async () => {
    reponses.konnect_paiement = { data: paiement({ cle_chiffree: null }), error: null };
    expect(await relirePaiement("ref42abcdef", BOUTIQUE)).toEqual({ statut: "en_attente", numero: "CMD-2026-00042" });
    expect(appels).toHaveLength(0);
  });

  test("une clé illisible : l'état connu, rien chez Konnect", async () => {
    reponses.konnect_paiement = { data: paiement({ cle_chiffree: cleDUneAutre }), error: null };
    expect(await relirePaiement("ref42abcdef", BOUTIQUE)).toEqual({ statut: "en_attente", numero: "CMD-2026-00042" });
    expect(appels).toHaveLength(0);
  });

  test("Konnect refuse ou ne répond pas : l'état connu, rien n'est noté", async () => {
    reponses.konnect_paiement = { data: paiement(), error: null };
    repondre = () => new Response("", { status: 500 });
    expect(await relirePaiement("ref42abcdef", BOUTIQUE)).toEqual({ statut: "en_attente", numero: "CMD-2026-00042" });
    expect(rpc("konnect_noter")).toBeUndefined();
  });

  test("Konnect dit payé : la base note l'état, le montant payé et le brut ; l'état noté est rendu", async () => {
    reponses.konnect_paiement = { data: paiement(), error: null };
    reponses.konnect_noter = { data: { statut: "paye" }, error: null };
    repondre = () => Response.json({ payment: { status: "completed", amount: 189000, reachedAmount: 189000 } });
    expect(await relirePaiement("ref42abcdef", BOUTIQUE)).toEqual({ statut: "paye", numero: "CMD-2026-00042" });
    expect(appels[0].url).toBe("https://api.sandbox.konnect.network/api/v2/payments/ref42abcdef");
    expect(appels[0].entetes["x-api-key"]).toBe(CLE);
    expect(rpc("konnect_noter")).toEqual({
      p_reference: "ref42abcdef", p_statut: "paye", p_montant_paye: 189000,
      p_details: { status: "completed", amount: 189000, reachedAmount: 189000 },
    });
  });

  test("la base ne rend rien après la note : l'état d'avant est gardé", async () => {
    reponses.konnect_paiement = { data: paiement({ mode: "reel" }), error: null };
    repondre = () => Response.json({ payment: { status: "failed" } });
    expect(await relirePaiement("ref42abcdef")).toEqual({ statut: "en_attente", numero: "CMD-2026-00042" });
    expect(appels[0].url).toStartWith("https://api.konnect.network/");
    expect(rpc("konnect_noter")).toMatchObject({ p_statut: "echoue", p_montant_paye: null });
  });
});

describe("regleAEcheance — sans paiement à la livraison, qui part payer en ligne", () => {
  test("un client professionnel à échéance n'y part pas ; les autres, si", async () => {
    etat = { mode_paiement: "echeance" };
    expect(await regleAEcheance(BOUTIQUE, "K-1", "jeton")).toBe(true);
    expect(rpc("vitrine_paiement")).toEqual({ p_boutique_id: BOUTIQUE, p_numero: "K-1", p_jeton: "jeton" });
    etat = { mode_paiement: "cod" };
    expect(await regleAEcheance(BOUTIQUE, "K-1", "jeton")).toBe(false);
    etat = null;
    expect(await regleAEcheance(BOUTIQUE, "K-1", "jeton")).toBe(false);
  });
});
