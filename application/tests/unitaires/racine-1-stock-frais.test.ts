import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import * as React from "react";
import type { Variante } from "@/lib/catalogue";

/* Le stock de maintenant (N015 : « Plus que 2 » cinq minutes après la vente) : le magasin de la page,
   et ce qu'il change à un produit. Chaque test ouvre une page neuve (une instance neuve du module). */

// lib/catalogue.ts crée le client de lecture publique en se chargeant : il lui faut une adresse et une clé.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { avecStockFrais, etatCarte, etatFiche } = await import("@/lib/catalogue");

const v = (n: number, o: Partial<Variante> = {}): Variante =>
  ({ id: `v${n}`, sku: `S${n}`, options: {}, prix_millimes: 1000, prix_barre_millimes: null, stock: 5, faible: false, poids_grammes: null, image_chemin: null, ...o });

describe("avecStockFrais — le produit de la page au stock de maintenant", () => {
  const produit = { nom: "x", variantes: [v(1, { stock: 2, faible: true }), v(2, { stock: 999 })] };

  test("sans relecture, ou sans changement : le même objet (aucun rendu de plus)", () => {
    expect(avecStockFrais(produit, undefined)).toBe(produit);
    expect(avecStockFrais(produit, { v1: { stock: 2, faible: true }, v2: { stock: 999, faible: false } })).toBe(produit);
  });

  test("une vente : « Plus que 2 » devient 1, le reste ne bouge pas", () => {
    const suite = avecStockFrais(produit, { v1: { stock: 1, faible: true }, v2: { stock: 999, faible: false } });
    expect(suite.variantes[0]).toMatchObject({ stock: 1, faible: true });
    expect(suite.variantes[1]).toBe(produit.variantes[1]);
  });

  test("une déclinaison qui n'est plus en vente : épuisée", () => {
    expect(avecStockFrais(produit, { v2: { stock: 999, faible: false } }).variantes[0]).toMatchObject({ stock: 0, faible: false, precommande: null });
  });

  test("épuisée, un arrivage l'apporte : sa précommande arrive avec le stock, et suit ce qu'il en reste", () => {
    const pre = { date_prevue: "2027-01-05", reste: 4 };
    const suite = avecStockFrais(produit, { v1: { stock: 0, faible: false, precommande: pre }, v2: { stock: 999, faible: false } });
    expect(suite.variantes[0].precommande).toEqual(pre);
    expect(avecStockFrais(suite, { v1: { stock: 0, faible: false, precommande: pre }, v2: { stock: 999, faible: false } })).toBe(suite);
    expect(avecStockFrais(suite, { v1: { stock: 0, faible: false, precommande: { ...pre, reste: 3 } }, v2: { stock: 999, faible: false } }).variantes[0].precommande?.reste).toBe(3);
  });
});

describe("etatCarte — ce qu'une carte dit du stock (nadia N037)", () => {
  test("une pièce sans rien à choisir : « Plus que 2 »", () => {
    expect(etatCarte({ variantes: [v(1, { stock: 2, faible: true })] })).toEqual({ etat: "faible", restant: 2 });
    expect(etatCarte({ variantes: [v(1, { stock: 999 })] })).toEqual({ etat: "en-stock", restant: 999 });
  });
  test("plusieurs tailles, toutes basses : rien, plutôt que leur somme", () => {
    expect(etatCarte({ variantes: [v(1, { stock: 2, faible: true }), v(2, { stock: 1, faible: true })] }).etat).toBe("en-stock");
  });
  test("tout est parti : épuisé, ou en précommande", () => {
    expect(etatCarte({ variantes: [v(1, { stock: 0 }), v(2, { stock: -1 })] })).toEqual({ etat: "rupture", restant: 0 });
    expect(etatCarte({ variantes: [v(1, { stock: 0, precommande: { date_prevue: "2027-01-05", reste: 4 } })] }).etat).toBe("precommande");
  });
});

describe("etatFiche — le nombre d'une taille, seulement quand on l'a choisie (nadia N047)", () => {
  const opt = (...cles: string[]) => cles.map((cle) => ({ cle, label_fr: cle, label_ar: null, type: "bouton" })) as unknown as Parameters<typeof etatFiche>[0]["options"];
  const robe = { options: opt("couleur", "taille"), variantes: [
    v(1, { options: { couleur: "Terracotta", taille: "S" }, stock: 2, faible: true }),
    v(2, { options: { couleur: "Terracotta", taille: "M" }, stock: 999 }),
    v(3, { options: { couleur: "Noir", taille: "S" }, stock: 0 }),
  ] };
  test("sans taille choisie : en stock, sans nombre", () => {
    expect(etatFiche(robe, robe.variantes[0], { couleur: "Terracotta", taille: "S" }, ["taille"])).toEqual({ etat: "en-stock", restant: 0, pour: null });
    // Même une seule taille dans cette couleur, et basse : son nombre attend le choix.
    const seule = { ...robe, variantes: [robe.variantes[0], robe.variantes[2]] };
    expect(etatFiche(seule, seule.variantes[0], { couleur: "Terracotta", taille: "S" }, ["taille"]).etat).toBe("en-stock");
  });
  test("la couleur choisie n'a plus rien : épuisé, avant même la taille", () => {
    expect(etatFiche(robe, robe.variantes[2], { couleur: "Noir", taille: "S" }, ["taille"]).etat).toBe("rupture");
  });
  test("la taille choisie : « Plus que 2 en S » ; à défaut de taille, la couleur ; un kit, le nombre seul", () => {
    expect(etatFiche(robe, robe.variantes[0], { couleur: "Terracotta", taille: "S" }, [])).toEqual({ etat: "faible", restant: 2, pour: "S" });
    const vernis = { options: opt("couleur"), variantes: [v(1, { options: { couleur: "Corail" }, stock: 2, faible: true }), v(2, { options: { couleur: "Nude" } })] };
    expect(etatFiche(vernis, vernis.variantes[0], { couleur: "Corail" }, []).pour).toBe("Corail");
    const kit = { options: opt("version"), variantes: [v(1, { options: { version: "Kit" }, stock: 2, faible: true }), v(2, { options: { version: "Seule" } })] };
    expect(etatFiche(kit, kit.variantes[0], { version: "Kit" }, [])).toEqual({ etat: "faible", restant: 2, pour: null });
    // Une seule taille au catalogue : la nommer ne dit rien.
    const unique = { options: opt("taille"), variantes: [v(1, { options: { taille: "TU" }, stock: 1, faible: true })] };
    expect(etatFiche(unique, unique.variantes[0], { taille: "TU" }, []).pour).toBeNull();
  });
  test("une combinaison qui n'existe pas ; épuisée, mais un arrivage l'apporte", () => {
    expect(etatFiche(robe, null, { couleur: "Noir", taille: "M" }, []).etat).toBe("rupture");
    const attendue = v(4, { options: { couleur: "Noir", taille: "S" }, stock: 0, precommande: { date_prevue: "2027-01-05", reste: 4 } });
    expect(etatFiche({ ...robe, variantes: [attendue] }, attendue, { couleur: "Noir", taille: "S" }, []).etat).toBe("precommande");
  });
});

/* ---------------- le magasin de la page ---------------- */
type Module = typeof import("@/lib/stock-frais");
const CHEMIN = new URL("../../src/lib/stock-frais.ts", import.meta.url).pathname;
let page = 0;
let mod: Module;
const g = globalThis as unknown as Record<string, unknown>;
const avant = { document: Object.getOwnPropertyDescriptor(globalThis, "document"), window: Object.getOwnPropertyDescriptor(globalThis, "window"), fetch: globalThis.fetch, now: Date.now };
const ecouteurs: Record<string, (e: { persisted?: boolean }) => void> = {};
const appels: string[] = [];
let repond: (url: string) => Response;
let heure = 1_000_000;
const doc = { visibilityState: "visible", addEventListener: (n: string, f: () => void) => { ecouteurs[n] = f; } };

beforeAll(() => {
  g.document = doc;
  g.window = { addEventListener: (n: string, f: () => void) => { ecouteurs[n] = f; } };
  g.fetch = async (url: string) => { appels.push(url); return repond(url); };
  Date.now = () => heure;
});
afterAll(() => {
  for (const k of ["document", "window"] as const) {
    if (avant[k]) Object.defineProperty(globalThis, k, avant[k]!);
    else delete g[k];
  }
  globalThis.fetch = avant.fetch;
  Date.now = avant.now;
});
beforeEach(async () => {
  mod = (await import(`${CHEMIN}?page=${++page}`)) as Module;
  appels.length = 0;
  doc.visibilityState = "visible";
  heure += 60_000;
  repond = () => Response.json({ produits: { p1: { v1: { stock: 1, faible: true } } } });
});

const attendre = () => new Promise((r) => setTimeout(r, 60));
const internes = (React as unknown as Record<string, { H: unknown } | undefined>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
type Source = { abonne: (f: () => void) => () => void; lit: () => unknown; serveur: () => unknown };
function monte(produits: string[]) {
  let source: Source | null = null;
  const effets: (() => () => void)[] = [];
  const h = internes!.H;
  internes!.H = {
    useEffect: (f: () => () => void) => void effets.push(f),
    useSyncExternalStore: (abonne: Source["abonne"], lit: Source["lit"], serveur: Source["serveur"]) => ((source = { abonne, lit, serveur }), lit()),
  };
  try { mod.useStockFrais(produits); } finally { internes!.H = h; }
  const demonte = effets.map((f) => f());
  return { ...source!, demonte: () => demonte.forEach((f) => f()) };
}

describe("useStockFrais — un seul appel pour toute la page", () => {
  test("deux cartes et la fiche s'inscrivent : une lecture, chacune une fois, tout le monde est prévenu", async () => {
    const a = monte(["p1"]);
    monte(["p1", "p2"]);
    let prevenus = 0;
    const cesse = a.abonne(() => { prevenus += 1; });
    expect(a.serveur()).toEqual({});
    await attendre();
    expect(appels).toEqual(["/stock?p=p1,p2"]);
    expect(prevenus).toBe(1);
    expect(a.lit()).toEqual({ p1: { v1: { stock: 1, faible: true } } });
    cesse();
  });

  test("rien à montrer : rien n'est demandé", async () => {
    monte([]);
    await attendre();
    expect(appels).toEqual([]);
  });

  test("revenir sur l'onglet, ou par « Retour », relit — pas deux fois en dix secondes, ni caché", async () => {
    monte(["p1"]);
    await attendre();
    ecouteurs.visibilitychange({});
    await attendre();
    expect(appels).toHaveLength(1);
    heure += mod.FRAIS_MS;
    doc.visibilityState = "hidden";
    ecouteurs.visibilitychange({});
    ecouteurs.pageshow({ persisted: false });
    await attendre();
    expect(appels).toHaveLength(1);
    doc.visibilityState = "visible";
    ecouteurs.visibilitychange({});
    await attendre();
    expect(appels).toHaveLength(2);
    heure += mod.FRAIS_MS;
    ecouteurs.pageshow({ persisted: true });
    await attendre();
    expect(appels).toHaveLength(3);
  });

  test("une pièce qui n'est plus à l'écran n'est plus relue ; montrée deux fois, elle reste", async () => {
    const a = monte(["p1"]);
    const b = monte(["p1", "p2"]);
    await attendre();
    b.demonte();
    heure += mod.FRAIS_MS;
    ecouteurs.pageshow({ persisted: true });
    await attendre();
    expect(appels[1]).toBe("/stock?p=p1");
    a.demonte();
    heure += mod.FRAIS_MS;
    ecouteurs.pageshow({ persisted: true });
    await attendre();
    expect(appels).toHaveLength(2);
  });

  test("un échec ne change rien à la page, et la prochaine occasion relit aussitôt", async () => {
    repond = () => new Response("non", { status: 503 });
    const a = monte(["p1"]);
    await attendre();
    expect(a.lit()).toEqual({});
    repond = () => Response.json({ produits: { p1: { v1: { stock: 0, faible: false } } } });
    ecouteurs.pageshow({ persisted: true });
    await attendre();
    expect(a.lit()).toEqual({ p1: { v1: { stock: 0, faible: false } } });
  });

  test("plus de soixante pièces : par paquets", async () => {
    monte(Array.from({ length: 61 }, (_, i) => `x${i}`));
    await attendre();
    expect(appels).toHaveLength(2);
    expect(appels[1]).toBe("/stock?p=x60");
  });
});
