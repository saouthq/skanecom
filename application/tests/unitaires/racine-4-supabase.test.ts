import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

/* Le client de lecture publique de la vitrine : le vrai client (créé sans
   réseau), la base étant un faux `fetch`. Le module lit l'environnement à
   l'import : chaque essai charge sa propre instance (l'adresse du fichier
   suivie d'une question), avec l'environnement qu'il pose. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const CHEMIN = new URL("../../src/lib/supabase.ts", import.meta.url).pathname;
/* Pas « @/lib/supabase » : il a pu être chargé avant ce fichier, dans le même
   processus, par un autre (un module qui l'importe), avec une autre adresse
   de base ; il ne relirait pas l'environnement posé ici. */
const { supabase } = (await import(`${CHEMIN}?lecture`)) as typeof import("@/lib/supabase");

type Envoi = { url: string; methode?: string; entetes: Headers; signal?: AbortSignal | null };
let envois: Envoi[] = [];
let reponse: (signal?: AbortSignal | null) => Promise<Response> = async () => Response.json([]);

beforeEach(() => {
  envois = [];
  reponse = async () => Response.json([]);
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    envois.push({ url: String(url), methode: init?.method, entetes: new Headers(init?.headers), signal: init?.signal });
    return reponse(init?.signal);
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

describe("le client de lecture publique", () => {
  test("il se présente comme « skanecom-vitrine » à chaque lecture", async () => {
    await supabase.from("vitrine_produits").select("slug").limit(1);
    expect(envois).toHaveLength(1);
    expect(envois[0].entetes.get("x-application-name")).toBe("skanecom-vitrine");
  });

  test("il lit avec la clé anon (jamais la clé de service) : la RLS décide de ce qu'il voit", async () => {
    await supabase.rpc("liste_produits", { p_boutique: "maymar" });
    const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    expect(envois[0].entetes.get("apikey")).toBe(cle);
    expect(envois[0].url.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`)).toBe(true);
  });

  test("base en panne (503) : une seule tentative, l'erreur tout de suite (pas 7 s de nouveaux essais)", async () => {
    reponse = async () => new Response(JSON.stringify({ message: "Service Unavailable" }), { status: 503, headers: { "content-type": "application/json" } });
    const { data, error } = await supabase.from("vitrine_produits").select("slug");
    expect(envois).toHaveLength(1);
    expect(data).toBeNull();
    expect(error).not.toBeNull();
  });

  test("une lecture est coupée au bout de quatre secondes au plus", async () => {
    const minuteurs: { ms: number | undefined; rappel: () => void }[] = [];
    const vraiSetTimeout = globalThis.setTimeout;
    const espion = spyOn(globalThis, "setTimeout").mockImplementation(((rappel: () => void, ms?: number) => {
      minuteurs.push({ ms, rappel });
      return vraiSetTimeout(() => {}, 0);
    }) as unknown as typeof setTimeout);
    // La base ne répond pas : la lecture n'aboutit que si on la coupe.
    reponse = (signal) => new Promise((_, ko) => signal?.addEventListener("abort", () => ko(new DOMException("Aborted", "AbortError"))));
    try {
      const lecture = supabase.from("vitrine_produits").select("slug");
      const resultat = lecture.then((r) => r);
      await new Promise((r) => vraiSetTimeout(r, 0));
      const coupe = minuteurs.find((m) => m.ms === 4000);
      expect(coupe).toBeDefined();
      coupe!.rappel();
      const { error } = await resultat;
      expect(error).not.toBeNull();
      expect(envois).toHaveLength(1);
    } finally {
      espion.mockRestore();
    }
  });

  test("une connexion perdue : la lecture repart une fois, et une seule", async () => {
    const avertir = spyOn(console, "warn").mockImplementation(() => {});
    const perdue = () => Promise.reject(new TypeError("Network connection lost."));
    let fois = 0;
    reponse = () => (++fois === 1 ? perdue() : Promise.resolve(Response.json([{ slug: "valise" }])));
    try {
      expect((await supabase.from("vitrine_produits").select("slug")).data).toEqual([{ slug: "valise" }]);
      expect(envois).toHaveLength(2);
      expect(avertir).toHaveBeenCalledWith("Lecture reprise après une connexion perdue : /rest/v1/vitrine_produits");
      envois = [];
      reponse = perdue;
      expect((await supabase.rpc("liste_produits", { p_boutique: "maymar" })).error).not.toBeNull();
      expect(envois).toHaveLength(2);
      // Ce qui écrit ne repart pas : il compterait deux fois.
      for (const f of ["compter_vue", "demander_alerte_retour", "lettre_confirmer", "suivre_commande", "vitrine_payer_a_la_livraison"]) {
        envois = [];
        expect((await supabase.rpc(f, {})).error).not.toBeNull();
        expect(envois).toHaveLength(1);
      }
    } finally {
      avertir.mockRestore();
    }
  });

  test("la vitrine ne garde ni ne rafraîchit de session (lecture publique seule)", async () => {
    const { data } = await supabase.auth.getSession();
    expect(data.session).toBeNull();
    expect(envois).toEqual([]);
  });
});

describe("l'environnement manquant", () => {
  let instance = 0;
  const charger = () => import(`${CHEMIN}?env=${++instance}`);
  const avant = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, cle: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
  afterEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = avant.url;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = avant.cle;
  });

  test("sans adresse de la base, le module refuse de se charger et dit quoi poser", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    await expect(charger()).rejects.toThrow("Supabase n'est pas configuré : NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY sont attendues");
  });

  test("sans clé anon, de même", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "";
    await expect(charger()).rejects.toThrow("Supabase n'est pas configuré");
  });

  test("les deux posées, le module se charge et donne un client", async () => {
    const m = (await charger()) as typeof import("@/lib/supabase");
    expect(typeof m.supabase.from).toBe("function");
  });
});
