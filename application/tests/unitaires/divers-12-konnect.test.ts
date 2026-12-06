import { afterAll, beforeEach, describe, expect, test } from "bun:test";

/* Konnect : le paiement en ligne sur le compte de la boutique. On ouvre un
   paiement (la page payUrl et la référence paymentRef), on relit son état
   (payé, en attente, échoué, expiré) et ce qui a été payé, en millimes. En
   local (base sur 127.0.0.1), le relais de l'API joue Konnect. Le réseau est
   un faux `fetch` : rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;

type Appel = { url: string; methode: string; entetes: Record<string, string>; corps: Record<string, unknown> | null; signal: boolean };
let appels: Appel[] = [];
let repondre: (a: Appel) => Response | Promise<Response> = () => Response.json({}, { status: 200 });
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const a: Appel = {
    url: String(url),
    methode: init?.method ?? "GET",
    entetes: Object.fromEntries(new Headers(init?.headers).entries()),
    corps: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    signal: init?.signal instanceof AbortSignal,
  };
  appels.push(a);
  return repondre(a);
}) as typeof fetch;

const { joindreKonnect, lirePaiement, ouvrirPaiement, verifierCle } = await import("@/lib/paiement/konnect");
type Ouverture = Parameters<typeof ouvrirPaiement>[0];

afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  appels = [];
  repondre = () => Response.json({}, { status: 200 });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://projet.supabase.co";
});

const ouverture = (p: Partial<Ouverture> = {}): Ouverture => ({
  mode: "essai",
  cle: "cle-konnect-boutique",
  wallet: "wallet-5f3a",
  montantMillimes: 189000,
  numero: "CMD-2026-00042",
  description: "Commande CMD-2026-00042 — Maymar",
  contact: { nom: "Amel Ben Salah", telephone: "+21620123456", email: "amel@exemple.tn" },
  webhook: "https://maymar.tn/paiement/konnect",
  retour: "https://maymar.tn/commande/merci?paiement=retour",
  ...p,
});

const page = { payUrl: "https://gateway.sandbox.konnect.network/pay?ref=abc123def456", paymentRef: "abc123def456" };

describe("l'adresse de l'API — essai, réel, ou le relais local", () => {
  test("en essai : le bac à sable de Konnect", async () => {
    await verifierCle("essai", "k");
    expect(appels[0].url).toBe("https://api.sandbox.konnect.network/api/v2/payments/000000000000000000000000");
  });
  test("en réel : la production", async () => {
    await verifierCle("reel", "k");
    expect(appels[0].url).toBe("https://api.konnect.network/api/v2/payments/000000000000000000000000");
  });
  test("base locale sur 127.0.0.1 : le relais de l'API joue Konnect, quel que soit le mode", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321/";
    await verifierCle("reel", "k");
    expect(appels[0].url).toBe("http://127.0.0.1:54321/konnect-dev/api/v2/payments/000000000000000000000000");
  });
  test("base locale sur localhost, sans port : le relais aussi", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost";
    await verifierCle("essai", "k");
    expect(appels[0].url).toBe("http://localhost/konnect-dev/api/v2/payments/000000000000000000000000");
  });
  test("sans adresse de base : Konnect (jamais le relais)", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    await verifierCle("essai", "k");
    expect(appels[0].url).toStartWith("https://api.sandbox.konnect.network/");
  });
});

describe("joindreKonnect — l'API répond-elle ?", () => {
  test("elle répond (même un refus 401) : le statut, la durée, pas de raison", async () => {
    repondre = () => new Response("non", { status: 401 });
    const r = await joindreKonnect();
    expect(r.statut).toBe(401);
    expect(r.raison).toBeNull();
    expect(r.duree).toBeGreaterThanOrEqual(0);
    expect(appels[0].url).toBe("https://api.konnect.network/api/v2/payments/000000000000000000000000");
    expect(appels[0].entetes.accept).toBe("application/json");
    expect(appels[0].signal).toBe(true);
  });
  test.each(["TimeoutError", "AbortError"])("pas de réponse (%s) : « Pas de réponse en 8 secondes »", async (nom) => {
    repondre = () => { throw new DOMException("trop long", nom); };
    expect(await joindreKonnect()).toMatchObject({ statut: null, raison: "Pas de réponse en 8 secondes" });
  });
  test("une autre panne réseau : « Injoignable »", async () => {
    repondre = () => { throw new TypeError("fetch failed"); };
    expect(await joindreKonnect()).toMatchObject({ statut: null, raison: "Injoignable" });
  });
  test("une erreur sans nom : « Injoignable »", async () => {
    repondre = () => { throw null; };
    expect(await joindreKonnect()).toMatchObject({ statut: null, raison: "Injoignable" });
  });
  test("elle répond puis la connexion tombe : le statut est rendu, l'abandon du corps qui échoue est sans effet", async () => {
    // Le corps est en erreur : son annulation (cancel) échoue — ce n'est pas une panne de Konnect.
    repondre = () => new Response(new ReadableStream({ start(c) { c.error(new TypeError("connexion coupée")); } }), { status: 401 });
    const r = await joindreKonnect();
    expect(r).toMatchObject({ statut: 401, raison: null });
    expect(r.duree).toBeGreaterThanOrEqual(0);
  });
});

describe("verifierCle — la clé est-elle acceptée ?", () => {
  test("la clé part dans l'en-tête x-api-key, en JSON", async () => {
    await verifierCle("essai", "ma-cle");
    expect(appels[0].entetes).toMatchObject({ "x-api-key": "ma-cle", "content-type": "application/json", accept: "application/json" });
    expect(appels[0].methode).toBe("GET");
  });
  test("une référence inconnue répond « introuvable » (404) à une bonne clé : acceptée", async () => {
    repondre = () => Response.json({ errors: [{ message: "Payment not found" }] }, { status: 404 });
    expect(await verifierCle("essai", "k")).toEqual({ ok: true, valeur: true });
  });
  test("une réponse 200 : acceptée", async () => {
    expect(await verifierCle("essai", "k")).toEqual({ ok: true, valeur: true });
  });
  test("une requête mal formée (400) n'est pas un refus de clé : acceptée", async () => {
    repondre = () => new Response("", { status: 400 });
    expect(await verifierCle("essai", "k")).toEqual({ ok: true, valeur: true });
  });
  test.each([401, 403])("un refus %i : la clé est refusée, et la raison dit de vérifier le mode", async (statut) => {
    repondre = () => new Response("", { status: statut });
    expect(await verifierCle("reel", "k")).toEqual({
      ok: false, raison: "Konnect refuse la clé d'API (vérifiez-la, et le mode : essai ou réel).", cle: true,
    });
  });
  test("une panne de Konnect (500) : ni acceptée ni accusée", async () => {
    repondre = () => Response.json({ message: "Internal error" }, { status: 500 });
    const r = await verifierCle("essai", "k");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.raison).toBe("Konnect : Internal error");
    expect(r.cle).toBeFalsy();
  });
  test("Konnect injoignable : la raison le dit, la clé n'est pas accusée", async () => {
    repondre = () => { throw new Error("getaddrinfo ENOTFOUND"); };
    const r = await verifierCle("essai", "k");
    expect(r).toMatchObject({ ok: false, raison: "Konnect injoignable : getaddrinfo ENOTFOUND" });
    expect(!r.ok && r.cle).toBeFalsy();
  });
});

describe("ouvrirPaiement — la page de paiement d'une commande", () => {
  test("POST /payments/init-payment avec la clé de la boutique", async () => {
    repondre = () => Response.json(page);
    await ouvrirPaiement(ouverture());
    expect(appels[0].url).toBe("https://api.sandbox.konnect.network/api/v2/payments/init-payment");
    expect(appels[0].methode).toBe("POST");
    expect(appels[0].entetes["x-api-key"]).toBe("cle-konnect-boutique");
  });

  test("le corps : portefeuille de la boutique, TND, montant en millimes, moyens acceptés, adresses de retour", async () => {
    repondre = () => Response.json(page);
    await ouvrirPaiement(ouverture());
    expect(appels[0].corps).toEqual({
      receiverWalletId: "wallet-5f3a",
      token: "TND",
      amount: 189000,
      type: "immediate",
      description: "Commande CMD-2026-00042 — Maymar",
      acceptedPaymentMethods: ["wallet", "bank_card", "e-DINAR"],
      lifespan: 30,
      checkoutForm: false,
      addPaymentFeesToAmount: false,
      firstName: "Amel",
      lastName: "Ben Salah",
      phoneNumber: "20123456",
      email: "amel@exemple.tn",
      orderId: "CMD-2026-00042",
      webhook: "https://maymar.tn/paiement/konnect",
      silentWebhook: true,
      successUrl: "https://maymar.tn/commande/merci?paiement=retour",
      failUrl: "https://maymar.tn/commande/merci?paiement=retour",
      theme: "light",
    });
  });

  test("la réponse donne l'adresse de la page et la référence", async () => {
    repondre = () => Response.json(page);
    expect(await ouvrirPaiement(ouverture())).toEqual({ ok: true, valeur: { adresse: page.payUrl, reference: page.paymentRef } });
  });

  test("un montant fractionnaire est arrondi au millime (Konnect attend un entier)", async () => {
    repondre = () => Response.json(page);
    await ouvrirPaiement(ouverture({ montantMillimes: 1249000.6 }));
    expect(appels[0].corps?.amount).toBe(1249001);
    await ouvrirPaiement(ouverture({ montantMillimes: 500.4 }));
    expect(appels[1].corps?.amount).toBe(500);
  });

  test("la description est coupée à 250 caractères", async () => {
    repondre = () => Response.json(page);
    await ouvrirPaiement(ouverture({ description: "é".repeat(400) }));
    expect(appels[0].corps?.description).toBe("é".repeat(250));
  });

  test("sans e-mail, le champ n'est pas envoyé", async () => {
    repondre = () => Response.json(page);
    await ouvrirPaiement(ouverture({ contact: { nom: "Amel Ben Salah", telephone: "+21620123456", email: null } }));
    expect(appels[0].corps).not.toHaveProperty("email");
  });

  test("le +216 est retiré du téléphone (Konnect attend le numéro tunisien)", async () => {
    repondre = () => Response.json(page);
    await ouvrirPaiement(ouverture({ contact: { nom: "A B", telephone: "+21698765432", email: null } }));
    expect(appels[0].corps?.phoneNumber).toBe("98765432");
    await ouvrirPaiement(ouverture({ contact: { nom: "A B", telephone: "98765432", email: null } }));
    expect(appels[1].corps?.phoneNumber).toBe("98765432");
  });

  test("un nom d'un seul mot sert de prénom et de nom", async () => {
    repondre = () => Response.json(page);
    await ouvrirPaiement(ouverture({ contact: { nom: "Skander", telephone: "+21620123456", email: null } }));
    expect(appels[0].corps).toMatchObject({ firstName: "Skander", lastName: "Skander" });
  });

  test("les espaces en trop autour et entre les mots sont ignorés", async () => {
    repondre = () => Response.json(page);
    await ouvrirPaiement(ouverture({ contact: { nom: "  Mohamed   Ali  Ben   Youssef ", telephone: "+21620123456", email: null } }));
    expect(appels[0].corps).toMatchObject({ firstName: "Mohamed", lastName: "Ali Ben Youssef" });
  });

  test("un nom vide : prénom et nom vides, sans planter", async () => {
    repondre = () => Response.json(page);
    await ouvrirPaiement(ouverture({ contact: { nom: "", telephone: "+21620123456", email: null } }));
    expect(appels[0].corps).toMatchObject({ firstName: "", lastName: "" });
  });

  test("Konnect répond sans page ni référence : « Konnect n'a pas donné de page de paiement »", async () => {
    for (const corps of [{}, { payUrl: page.payUrl }, { paymentRef: "abc" }]) {
      repondre = () => Response.json(corps);
      expect(await ouvrirPaiement(ouverture())).toEqual({ ok: false, raison: "Konnect n'a pas donné de page de paiement" });
    }
  });

  test("une réponse 200 qui n'est pas du JSON : pas de page de paiement", async () => {
    repondre = () => new Response("<html>", { status: 200 });
    expect(await ouvrirPaiement(ouverture())).toEqual({ ok: false, raison: "Konnect n'a pas donné de page de paiement" });
  });

  test("un refus de Konnect : son premier message d'erreur est repris", async () => {
    repondre = () => Response.json({ errors: [{ message: "Wallet not found" }, { message: "autre" }] }, { status: 422 });
    const r = await ouvrirPaiement(ouverture());
    expect(r).toMatchObject({ ok: false, raison: "Konnect : Wallet not found", statut: 422 });
  });

  test("un refus sans détail lisible : le code HTTP", async () => {
    repondre = () => new Response("Bad Gateway", { status: 502 });
    const r = await ouvrirPaiement(ouverture());
    expect(r).toMatchObject({ ok: false, raison: "Konnect : HTTP 502" });
  });

  test("une clé refusée : la raison dit de vérifier la clé et le mode", async () => {
    repondre = () => new Response("", { status: 401 });
    expect(await ouvrirPaiement(ouverture())).toMatchObject({ ok: false, cle: true });
  });
});

describe("lirePaiement — l'état d'un paiement chez Konnect", () => {
  const avec = (payment: Record<string, unknown> | undefined) => () => Response.json(payment === undefined ? {} : { payment });

  test("GET /payments/<référence>, la référence encodée", async () => {
    repondre = avec({ status: "pending" });
    await lirePaiement("reel", "k", "abc/123 ?");
    expect(appels[0].url).toBe("https://api.konnect.network/api/v2/payments/abc%2F123%20%3F");
    expect(appels[0].methode).toBe("GET");
  });

  test.each([
    ["completed", "paye"], ["COMPLETED", "paye"], ["paid", "paye"], ["success", "paye"],
    ["expired", "expire"],
    ["failed", "echoue"], ["canceled", "echoue"], ["cancelled", "echoue"], ["Rejected", "echoue"],
    ["pending", "en_attente"], ["", "en_attente"], ["inconnu", "en_attente"],
  ])("le statut Konnect « %s » se lit « %s »", async (status, etat) => {
    repondre = avec({ status });
    const r = await lirePaiement("essai", "k", "ref123");
    expect(r.ok && r.valeur.etat).toBe(etat);
  });

  test("le montant atteint (reachedAmount) fait foi, même à zéro", async () => {
    repondre = avec({ status: "pending", amount: 189000, reachedAmount: 0, transactions: [{ status: "success", amount: 5000 }] });
    const r = await lirePaiement("essai", "k", "ref123");
    expect(r.ok && r.valeur.payeMillimes).toBe(0);
  });

  test("sans montant atteint : la somme des transactions réussies (casse ignorée, montant absent compté zéro)", async () => {
    repondre = avec({
      status: "completed", amount: 189000,
      transactions: [{ status: "SUCCESS", amount: 100000 }, { status: "failed", amount: 89000 }, { status: "success", amount: 89000 }, { status: "success" }],
    });
    const r = await lirePaiement("essai", "k", "ref123");
    expect(r.ok && r.valeur.payeMillimes).toBe(189000);
  });

  test("payé sans transaction ni montant atteint : le montant du paiement", async () => {
    repondre = avec({ status: "completed", amount: 189000, transactions: [] });
    const r = await lirePaiement("essai", "k", "ref123");
    expect(r.ok && r.valeur.payeMillimes).toBe(189000);
  });

  test("en attente sans rien de payé : aucun montant (null)", async () => {
    repondre = avec({ status: "pending", amount: 189000 });
    const r = await lirePaiement("essai", "k", "ref123");
    expect(r.ok && r.valeur.payeMillimes).toBeNull();
  });

  test("payé mais montant illisible : aucun montant (null)", async () => {
    repondre = avec({ status: "completed", amount: "189000" });
    const r = await lirePaiement("essai", "k", "ref123");
    expect(r.ok && r.valeur.payeMillimes).toBeNull();
  });

  test("le brut gardé : le statut, le montant et le montant atteint tels que Konnect les donne", async () => {
    repondre = avec({ status: "completed", amount: 189000, reachedAmount: 189000, transactions: [{ status: "success", amount: 189000 }], token: "TND" });
    const r = await lirePaiement("essai", "k", "ref123");
    expect(r).toEqual({ ok: true, valeur: { etat: "paye", payeMillimes: 189000, brut: { status: "completed", amount: 189000, reachedAmount: 189000 } } });
  });

  test("une réponse sans « payment » : en attente, rien de payé, un brut vide", async () => {
    repondre = avec(undefined);
    expect(await lirePaiement("essai", "k", "ref123")).toEqual({
      ok: true, valeur: { etat: "en_attente", payeMillimes: null, brut: { status: null, amount: null, reachedAmount: null } },
    });
  });

  test("un refus de Konnect est rendu tel quel", async () => {
    repondre = () => Response.json({ message: "Payment not found" }, { status: 404 });
    expect(await lirePaiement("essai", "k", "ref123")).toMatchObject({ ok: false, raison: "Konnect : Payment not found" });
  });
});
