import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import * as React from "react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

/* Les prix pro de la vitrine : un seul magasin pour la page, qui demande à
   la base (mes_prix_pro) les prix des produits affichés dès que l'acheteur
   est connecté. Le client Supabase du navigateur est le vrai (créé avant
   que le faux document n'existe, sans réseau) ; ses portes `rpc` et
   `auth.onAuthStateChange` sont remplacées le temps de ce fichier.

   Le magasin vit dans le module (comme dans une page) : chaque test ouvre
   une page neuve (une instance neuve du module : l'adresse du fichier
   suivie d'une question) et rejoue la visite jusqu'au moment qu'il éprouve.
   L'ordre des tests (--randomize) n'y change rien. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const { supabaseNavigateur } = await import("@/lib/supabase-navigateur");
const client = supabaseNavigateur();
const { auxPrixPro, prixApplique, usePanierPro } = await import("@/lib/prix-pro");

type ModulePrixPro = typeof import("@/lib/prix-pro");
const CHEMIN = new URL("../../src/lib/prix-pro.ts", import.meta.url).pathname;
let page = 0;
let usePrixPro: ModulePrixPro["usePrixPro"];

type Reponse = { data: unknown; error: { message: string } | null };
const demandes: { nom: string; args: { p_boutique_id: string; p_produits: string[] } }[] = [];
let repond: (produits: string[]) => Reponse | Promise<Reponse> = () => ({ data: {}, error: null });
let rappelSession: ((evenement: string, session: unknown) => void) | null = null;
let ecoutes = 0;

const html = { dataset: {} as { pro?: string } };
const g = globalThis as unknown as Record<string, unknown>;
const docAvant = Object.getOwnPropertyDescriptor(globalThis, "document");
const portes = { rpc: client.rpc, ecoute: client.auth.onAuthStateChange };

beforeAll(() => {
  (client as unknown as Record<string, unknown>).rpc = (nom: string, args: { p_boutique_id: string; p_produits: string[] }) => {
    demandes.push({ nom, args });
    return Promise.resolve(repond(args.p_produits));
  };
  (client.auth as unknown as Record<string, unknown>).onAuthStateChange = (rappel: (e: string, s: unknown) => void) => {
    ecoutes++;
    rappelSession = rappel;
    return { data: { subscription: { unsubscribe() {} } } };
  };
  g.document = { documentElement: html };
});
afterAll(() => {
  (client as unknown as Record<string, unknown>).rpc = portes.rpc;
  (client.auth as unknown as Record<string, unknown>).onAuthStateChange = portes.ecoute;
  if (docAvant) Object.defineProperty(globalThis, "document", docAvant);
  else delete g.document;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

/** Une page neuve : un magasin vide, personne d'inscrit, la session pas encore écoutée. */
async function pageNeuve() {
  ({ usePrixPro } = (await import(`${CHEMIN}?page=${++page}`)) as ModulePrixPro);
  demandes.length = 0;
  repond = () => ({ data: {}, error: null });
  rappelSession = null;
  ecoutes = 0;
  delete html.dataset.pro;
}

const attendre = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const SESSION = { user: { id: "u-pro" }, access_token: "x" };

/* Ce que le crochet confie à React au navigateur (l'effet d'inscription, la
   source externe), capté en posant un répartiteur le temps d'un appel. */
type Source = { abonne: (rappel: () => void) => () => void; lit: () => Record<string, number>; serveur: () => Record<string, number> };
const internes = (React as unknown as Record<string, { H: unknown } | undefined>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
function monte(produits: string[]): Source {
  let source: Source | null = null;
  const effets: (() => void)[] = [];
  const avant = internes!.H;
  internes!.H = {
    useEffect: (f: () => void) => void effets.push(f),
    useSyncExternalStore: (abonne: Source["abonne"], lit: Source["lit"], serveur: Source["serveur"]) => ((source = { abonne, lit, serveur }), lit()),
  };
  try {
    usePrixPro(produits);
  } finally {
    internes!.H = avant;
  }
  for (const f of effets) f();
  return source!;
}

/* La visite jusqu'à la connexion : le module actif pour la boutique b-1, deux
   produits affichés (p1, p2), l'acheteur se connecte, la base donne v1 à
   150 000. Les demandes de la connexion sont ensuite oubliées. */
async function connecte(): Promise<Source> {
  html.dataset.pro = "b-1";
  const source = monte(["p1", "p2"]);
  repond = () => ({ data: { v1: 150_000 }, error: null });
  rappelSession!("SIGNED_IN", SESSION);
  await attendre();
  expect(source.lit()).toEqual({ v1: 150_000 });
  demandes.length = 0;
  return source;
}

/* La même visite, puis l'acheteur se déconnecte. */
async function deconnecte(): Promise<Source> {
  const source = await connecte();
  rappelSession!("SIGNED_OUT", null);
  expect(source.lit()).toEqual({});
  return source;
}

describe("prixApplique — le prix d'une déclinaison pour l'acheteur", () => {
  const v = { id: "v1", prix_millimes: 189_000 };

  test("sans prix pro, le prix public", () => {
    expect(prixApplique({}, v)).toBe(189_000);
    expect(prixApplique({ autre: 1_000 }, v)).toBe(189_000);
  });

  test("un prix pro plus bas s'applique", () => {
    expect(prixApplique({ v1: 150_000 }, v)).toBe(150_000);
  });

  test("un prix pro égal ou plus haut ne s'applique jamais", () => {
    expect(prixApplique({ v1: 189_000 }, v)).toBe(189_000);
    expect(prixApplique({ v1: 199_000 }, v)).toBe(189_000);
  });

  test("un prix pro à zéro (pièce offerte au pro) s'applique", () => {
    expect(prixApplique({ v1: 0 }, v)).toBe(0);
  });
});

describe("usePrixPro — au rendu serveur", () => {
  beforeEach(pageNeuve);

  test("la page servie est la même pour tous : aucun prix pro", () => {
    let vu: Record<string, number> | undefined;
    renderToString(createElement(() => ((vu = usePrixPro(["p1"])), null)));
    expect(vu).toEqual({});
    expect(demandes).toEqual([]);
  });
});

describe.skipIf(!internes)("usePrixPro — au navigateur, au fil d'une visite", () => {
  beforeEach(pageNeuve);

  test("module inactif (pas de data-pro sur <html>) : rien n'est demandé, pas même la session", async () => {
    delete html.dataset.pro;
    const source = monte(["p1"]);
    await attendre();
    expect(ecoutes).toBe(0);
    expect(demandes).toEqual([]);
    expect(source.serveur()).toEqual({});
  });

  test("acheteur pas encore connecté : la session est écoutée, aucun prix demandé", async () => {
    html.dataset.pro = "b-1";
    const source = monte(["p1", "p2"]);
    await attendre();
    expect(ecoutes).toBe(1);
    expect(demandes).toEqual([]);
    expect(source.lit()).toEqual({});
  });

  test("à la connexion, les prix pro des produits affichés sont demandés pour cette boutique, et la page les reçoit", async () => {
    html.dataset.pro = "b-1";
    const source = monte(["p1", "p2"]);
    await attendre();
    let prevenus = 0;
    const fin = source.abonne(() => void prevenus++);
    repond = () => ({ data: { v1: 150_000 }, error: null });
    rappelSession!("SIGNED_IN", SESSION);
    await attendre();
    expect(demandes).toEqual([{ nom: "mes_prix_pro", args: { p_boutique_id: "b-1", p_produits: ["p1", "p2"] } }]);
    expect(source.lit()).toEqual({ v1: 150_000 });
    expect(prevenus).toBe(1);
    fin();
  });

  test("la session écoutée une seule fois pour toute la page", async () => {
    await connecte();
    monte(["p1"]);
    expect(ecoutes).toBe(1);
  });

  test("les inscriptions d'un même instant partent en un seul appel ; un produit déjà lu n'est pas redemandé", async () => {
    const source = await connecte();
    repond = () => ({ data: { v3: 90_000 }, error: null });
    monte(["p2", "p3"]);
    monte(["p4", ""]);
    await attendre();
    expect(demandes.map((d) => d.args.p_produits)).toEqual([["p3", "p4"]]);
    expect(source.lit()).toEqual({ v1: 150_000, v3: 90_000 });
  });

  test("une réponse vide ne change rien : même objet, aucun rendu", async () => {
    const source = await connecte();
    const avant = source.lit();
    let prevenus = 0;
    const fin = source.abonne(() => void prevenus++);
    repond = () => ({ data: {}, error: null });
    monte(["p5"]);
    await attendre();
    expect(source.lit()).toBe(avant);
    expect(prevenus).toBe(0);
    fin();
  });

  test("une base en erreur ne change rien", async () => {
    const source = await connecte();
    const avant = source.lit();
    repond = () => ({ data: null, error: { message: "délai dépassé" } });
    monte(["p6"]);
    await attendre();
    expect(source.lit()).toBe(avant);
  });

  test("une réponse qui n'est pas un objet est ignorée", async () => {
    const source = await connecte();
    const avant = source.lit();
    repond = () => ({ data: "v1=1", error: null });
    monte(["p7"]);
    await attendre();
    expect(source.lit()).toBe(avant);
  });

  test("soixante produits au plus par appel : 130 produits font trois appels (60, 60, 10)", async () => {
    await connecte();
    repond = () => ({ data: {}, error: null });
    monte(Array.from({ length: 130 }, (_, i) => `g${i}`));
    await attendre();
    expect(demandes.map((d) => d.args.p_produits.length)).toEqual([60, 60, 10]);
    expect(demandes.flatMap((d) => d.args.p_produits)).toEqual(Array.from({ length: 130 }, (_, i) => `g${i}`));
  });

  test("un rafraîchissement de session (déjà connecté) ne relit rien", async () => {
    await connecte();
    rappelSession!("TOKEN_REFRESHED", SESSION);
    await attendre();
    expect(demandes).toEqual([]);
  });

  test("à la déconnexion, les prix pro disparaissent de la page", async () => {
    const source = await connecte();
    let prevenus = 0;
    const fin = source.abonne(() => void prevenus++);
    rappelSession!("SIGNED_OUT", null);
    expect(source.lit()).toEqual({});
    expect(prevenus).toBe(1);
    fin();
  });

  test("déconnecté, une nouvelle inscription ne demande rien", async () => {
    await deconnecte();
    monte(["p8"]);
    await attendre();
    expect(demandes).toEqual([]);
  });

  test("une seconde déconnexion ne prévient personne (rien à effacer)", async () => {
    const source = await deconnecte();
    let prevenus = 0;
    const fin = source.abonne(() => void prevenus++);
    rappelSession!("SIGNED_OUT", null);
    expect(prevenus).toBe(0);
    fin();
  });

  test("à la reconnexion, tout ce que la page affiche est redemandé (un autre compte, d'autres prix)", async () => {
    // Connecté : p1 et p2, puis p3, p4 et g0…g129 sont lus ; déconnecté, p8 s'affiche.
    const source = await connecte();
    monte(["p2", "p3"]);
    monte(["p4", ""]);
    monte(Array.from({ length: 130 }, (_, i) => `g${i}`));
    await attendre();
    rappelSession!("SIGNED_OUT", null);
    monte(["p8"]);
    await attendre();
    demandes.length = 0;
    repond = () => ({ data: { v1: 140_000 }, error: null });
    rappelSession!("SIGNED_IN", SESSION);
    await attendre();
    const redemandes = demandes.flatMap((d) => d.args.p_produits);
    for (const p of ["p1", "p2", "p3", "p4", "p8", "g0", "g129"]) expect(redemandes).toContain(p);
    expect(redemandes).not.toContain("");
    expect(source.lit()).toEqual({ v1: 140_000 });
  });

  test("déconnecté pendant la lecture : la réponse arrivée ensuite est ignorée", async () => {
    const source = await connecte();
    let livre: (r: Reponse) => void = () => {};
    repond = () => new Promise<Reponse>((r) => (livre = r));
    monte(["tard"]);
    await attendre();
    rappelSession!("SIGNED_OUT", null);
    livre({ data: { vtard: 1_000 }, error: null });
    await attendre(5);
    expect(source.lit()).toEqual({});
  });

  test("un composant désabonné n'est plus prévenu", async () => {
    const source = await deconnecte();
    let prevenus = 0;
    const fin = source.abonne(() => void prevenus++);
    fin();
    repond = () => ({ data: { v9: 1 }, error: null });
    rappelSession!("SIGNED_IN", SESSION);
    await attendre();
    expect(source.lit()).toEqual({ v9: 1 });
    expect(prevenus).toBe(0);
  });
});

describe("le panier rempli avant de se connecter, relu aux prix pro (N034)", () => {
  const ligne = (varianteId: string, prix: number, o = {}) => ({ varianteId, produitSlug: "p", sku: varianteId, libelle: varianteId, options: [], prixMillimesAjout: prix, quantite: 2, image: null, stock: 9, ...o }) as unknown as import("@/lib/panier-contrat").LignePanier;
  test("ses prix à la place du prix public ; une ligne sans prix pro garde le sien", () => {
    const r = auxPrixPro({ v1: 131_000, v2: 5_000 }, [ligne("v1", 149_000), ligne("v2", 4_000), ligne("v3", 7_000)]);
    expect(r.lignes.map((l) => l.prixMillimesAjout)).toEqual([131_000, 4_000, 7_000]);
    expect(r.pro).toBe(true);
  });
  test("ajouté déjà au prix pro : le panier le dit encore ; au public : rien", () => {
    expect(auxPrixPro({ v1: 131_000 }, [ligne("v1", 131_000)]).pro).toBe(true);
    const publics = [ligne("v3", 7_000)];
    expect(auxPrixPro({ v1: 131_000 }, publics)).toEqual({ lignes: publics, pro: false });
  });
  test("dans la page : le même panier, tant que rien n'est lu (serveur compris)", () => {
    let lu: unknown;
    renderToString(createElement(() => { lu = usePanierPro({ version: 1, lignes: [ligne("v1", 149_000, { produitId: "p1" }), ligne("v3", 7_000)] }); return null; }));
    expect(lu).toMatchObject({ panier: { version: 1, lignes: [{ prixMillimesAjout: 149_000 }, {}] }, pro: false });
  });
  test.skipIf(!internes)("connecté, le prix qu'il voit est noté au panier ; déconnecté, il n'en reste rien (clients N073)", async () => {
    const donnees = new Map<string, string>();
    const avant = Object.getOwnPropertyDescriptor(globalThis, "window");
    g.window = Object.assign(new EventTarget(), { localStorage: { getItem: (k: string) => donnees.get(k) ?? null, setItem: (k: string, v: string) => void donnees.set(k, v) } });
    try {
      await pageNeuve();
      const pageDuPro = (await import(`${CHEMIN}?page=${page}`)) as ModulePrixPro;
      await connecte();
      const cle = "skanecom.panier.boutique.v1";
      const lignes = [ligne("v1", 189_000, { produitId: "p1", ajouteLe: "x" })];
      donnees.set(cle, JSON.stringify({ version: 1, lignes, majLe: "" }));
      const effets: (() => void)[] = [];
      const h = internes!.H;
      internes!.H = { useEffect: (f: () => void) => void effets.push(f), useSyncExternalStore: (_a: unknown, lit: () => unknown) => lit() };
      let vu: ReturnType<ModulePrixPro["usePanierPro"]>;
      try { vu = pageDuPro.usePanierPro({ lignes }); } finally { internes!.H = h; }
      expect(vu.panier.lignes[0]).toMatchObject({ prixMillimesAjout: 150_000, auPrixPro: true });
      for (const f of effets) f();
      const garde = () => JSON.parse(donnees.get(cle)!).lignes[0];
      expect(garde()).toMatchObject({ prixMillimesAjout: 189_000, prixPro: 150_000 });
      rappelSession!("SIGNED_OUT", null);
      expect(garde()).not.toHaveProperty("prixPro");
      expect(garde().prixMillimesAjout).toBe(189_000);
    } finally {
      if (avant) Object.defineProperty(globalThis, "window", avant);
      else delete g.window;
    }
  });
});
