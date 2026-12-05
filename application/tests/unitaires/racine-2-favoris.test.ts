import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import * as React from "react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { basculeFavori, estFavori, fusionneFavoris, useFavoris } from "@/lib/favoris";

/* Le navigateur, réduit à ce que les favoris touchent : localStorage, les
   événements de window, la boutique posée sur <html>, et fetch (la route
   /favoris/garder, qui garde le geste dans le compte). */
const donnees = new Map<string, string>();
let refuse = false;
const localStorage = {
  getItem(k: string) {
    if (refuse) throw new Error("SecurityError");
    return donnees.has(k) ? donnees.get(k)! : null;
  },
  setItem(k: string, v: string) {
    if (refuse) throw new Error("QuotaExceededError");
    donnees.set(k, String(v));
  },
};
const fenetre = Object.assign(new EventTarget(), { localStorage });
const html = { dataset: { boutique: "maison" } as { boutique?: string } };
const g = globalThis as unknown as { window?: unknown; document?: unknown };
const avant = {
  window: Object.getOwnPropertyDescriptor(globalThis, "window"),
  document: Object.getOwnPropertyDescriptor(globalThis, "document"),
  fetch: globalThis.fetch,
};

type Envoi = { url: string; methode?: string; corps: { ajouts: string[]; retraits: string[] } };
let envois: Envoi[] = [];
let reponse: () => Promise<Response> = async () => new Response(null, { status: 204 });

beforeAll(() => {
  g.window = fenetre;
  g.document = { documentElement: html };
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    envois.push({ url: String(url), methode: init?.method, corps: JSON.parse(String(init?.body)) });
    return reponse();
  }) as unknown as typeof fetch;
});
afterAll(() => {
  for (const nom of ["window", "document"] as const) {
    if (avant[nom]) Object.defineProperty(globalThis, nom, avant[nom]!);
    else delete g[nom];
  }
  globalThis.fetch = avant.fetch;
});
beforeEach(() => {
  donnees.clear();
  refuse = false;
  html.dataset.boutique = "maison";
  envois = [];
  reponse = async () => new Response(null, { status: 204 });
});

const CLE = "skanecom.favoris.maison.v1";
const liste = (): string[] => JSON.parse(donnees.get(CLE) ?? "[]");
const attendre = () => new Promise((r) => setTimeout(r, 0));

describe("estFavori", () => {
  test("une pièce de la liste est favorite, une autre non", () => {
    expect(estFavori(["valise", "sac"], "sac")).toBe(true);
    expect(estFavori(["valise", "sac"], "trousse")).toBe(false);
    expect(estFavori([], "sac")).toBe(false);
  });
});

describe("basculeFavori : le cœur touché", () => {
  test("un premier toucher ajoute (vrai), un second retire (faux)", () => {
    expect(basculeFavori("valise")).toBe(true);
    expect(liste()).toEqual(["valise"]);
    expect(basculeFavori("valise")).toBe(false);
    expect(liste()).toEqual([]);
  });
  test("le plus récent en tête", () => {
    basculeFavori("a");
    basculeFavori("b");
    basculeFavori("c");
    expect(liste()).toEqual(["c", "b", "a"]);
  });
  test("cent favoris au plus : le plus ancien tombe", () => {
    donnees.set(CLE, JSON.stringify(Array.from({ length: 100 }, (_, i) => `p${i}`)));
    basculeFavori("nouveau");
    const l = liste();
    expect(l).toHaveLength(100);
    expect(l[0]).toBe("nouveau");
    expect(l).not.toContain("p99");
  });
  test("le geste part au compte : ajout, puis retrait", () => {
    basculeFavori("valise");
    basculeFavori("valise");
    expect(envois).toEqual([
      { url: "/favoris/garder", methode: "POST", corps: { ajouts: ["valise"], retraits: [] } },
      { url: "/favoris/garder", methode: "POST", corps: { ajouts: [], retraits: ["valise"] } },
    ]);
  });
  test("le cœur prévient la page (événement skanecom:favoris)", () => {
    let n = 0;
    const compte = () => void n++;
    fenetre.addEventListener("skanecom:favoris", compte);
    basculeFavori("a");
    fenetre.removeEventListener("skanecom:favoris", compte);
    expect(n).toBe(1);
  });
  test("un échec du compte ne défait pas le cœur", async () => {
    reponse = async () => {
      throw new TypeError("hors ligne");
    };
    expect(basculeFavori("valise")).toBe(true);
    await attendre();
    expect(liste()).toEqual(["valise"]);
  });
  test("chaque boutique a ses favoris", () => {
    basculeFavori("valise");
    html.dataset.boutique = "autre";
    expect(basculeFavori("valise")).toBe(true);
    expect(donnees.has("skanecom.favoris.autre.v1")).toBe(true);
    expect(liste()).toEqual(["valise"]);
  });
  test("une page sans boutique posée sur <html> range sous « boutique »", () => {
    delete html.dataset.boutique;
    basculeFavori("a");
    expect(donnees.has("skanecom.favoris.boutique.v1")).toBe(true);
  });
});

describe("la lecture du navigateur est défensive", () => {
  test("un contenu illisible ou qui n'est pas une liste : aucun favori", () => {
    donnees.set(CLE, "{cassé");
    expect(basculeFavori("a")).toBe(true);
    expect(liste()).toEqual(["a"]);
    donnees.set(CLE, JSON.stringify({ a: 1 }));
    expect(basculeFavori("a")).toBe(true);
  });
  test("les slugs douteux sont écartés à la lecture", () => {
    donnees.set(CLE, JSON.stringify(["bon-slug", "Majuscule", "../x", 42, null, "b".repeat(121)]));
    basculeFavori("autre");
    expect(liste()).toEqual(["autre", "bon-slug"]);
  });
});

describe("fusionneFavoris : à la connexion, la liste du navigateur rejoint celle du compte", () => {
  test("la liste du navigateur part en ajouts, la liste fusionnée revient et remplace", async () => {
    donnees.set(CLE, JSON.stringify(["a", "b"]));
    reponse = async () => Response.json({ favoris: ["b", "c", "a"] });
    await fusionneFavoris();
    expect(envois[0].corps).toEqual({ ajouts: ["a", "b"], retraits: [] });
    expect(liste()).toEqual(["b", "c", "a"]);
  });
  test("sans session (204), la liste du navigateur ne bouge pas", async () => {
    donnees.set(CLE, JSON.stringify(["a"]));
    await fusionneFavoris();
    expect(liste()).toEqual(["a"]);
  });
  test("une erreur du serveur (500) ou du réseau ne touche pas la liste", async () => {
    donnees.set(CLE, JSON.stringify(["a"]));
    reponse = async () => Response.json({ favoris: [] }, { status: 500 });
    await fusionneFavoris();
    expect(liste()).toEqual(["a"]);
    reponse = async () => {
      throw new TypeError("hors ligne");
    };
    await expect(fusionneFavoris()).resolves.toBeUndefined();
    expect(liste()).toEqual(["a"]);
  });
  test("une réponse 200 sans liste ne vide pas les favoris", async () => {
    donnees.set(CLE, JSON.stringify(["a"]));
    reponse = async () => Response.json({});
    await fusionneFavoris();
    expect(liste()).toEqual(["a"]);
  });
  test("une liste fusionnée de plus de cent est coupée à cent", async () => {
    reponse = async () => Response.json({ favoris: Array.from({ length: 150 }, (_, i) => `p${i}`) });
    await fusionneFavoris();
    expect(liste()).toHaveLength(100);
  });
});

describe("stockage refusé (navigation privée)", () => {
  test("toucher le cœur ne lève aucune exception", () => {
    refuse = true;
    expect(() => basculeFavori("valise")).not.toThrow();
  });
  test("« le cœur marche le temps de la page » : un premier toucher ajoute, un second retire, le compte suit", () => {
    // Une autre boutique : rien de ce que la page a gardé au test d'avant.
    html.dataset.boutique = "privee";
    refuse = true;
    expect(basculeFavori("valise")).toBe(true);
    expect(basculeFavori("sac")).toBe(true);
    expect(basculeFavori("valise")).toBe(false);
    expect(envois.map((e) => e.corps)).toEqual([
      { ajouts: ["valise"], retraits: [] },
      { ajouts: ["sac"], retraits: [] },
      { ajouts: [], retraits: ["valise"] },
    ]);
  });
  test("la liste fusionnée du compte reste dans la page", async () => {
    html.dataset.boutique = "privee-fusion";
    refuse = true;
    reponse = async () => Response.json({ favoris: ["b", "a"] });
    await fusionneFavoris();
    expect(basculeFavori("a")).toBe(false);
    expect(envois.at(-1)?.corps).toEqual({ ajouts: [], retraits: ["a"] });
  });
  test("le stockage qui revit (un autre onglet écrit) reprend la main sur la page", () => {
    refuse = true;
    basculeFavori("valise");
    refuse = false;
    donnees.set(CLE, JSON.stringify(["sac"]));
    expect(basculeFavori("trousse")).toBe(true);
    expect(liste()).toEqual(["trousse", "sac"]);
  });
});

/* Ce que le crochet confie à React au navigateur (s'abonner, lire), capté en
   posant un répartiteur le temps d'un appel, puis remis tel qu'il était. */
type Abonnement<T> = { abonne: (rappel: () => void) => () => void; lit: () => T; serveur: () => T };
const internes = (React as unknown as Record<string, { H: unknown } | undefined>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
function capte<T>(crochet: () => T): Abonnement<T> {
  let pris: Abonnement<T> | null = null;
  const avant = internes!.H;
  internes!.H = { useSyncExternalStore: (abonne: Abonnement<T>["abonne"], lit: () => T, serveur: () => T) => ((pris = { abonne, lit, serveur }), lit()) };
  try {
    crochet();
  } finally {
    internes!.H = avant;
  }
  return pris!;
}

describe("useFavoris : la liste réactive", () => {
  test("vide au rendu serveur, même avec des favoris gardés", () => {
    donnees.set(CLE, JSON.stringify(["a"]));
    let vu: string[] | undefined;
    renderToString(createElement(() => ((vu = useFavoris()), null)));
    expect(vu).toEqual([]);
  });
  test.skipIf(!internes)("au navigateur, la liste lue suit le cœur", () => {
    const { lit, serveur } = capte(useFavoris);
    expect(serveur()).toEqual([]);
    expect(lit()).toEqual([]);
    basculeFavori("valise");
    expect(lit()).toEqual(["valise"]);
  });
  test.skipIf(!internes)("tant que rien ne change, la même liste est rendue (même référence : pas de rendu en boucle)", () => {
    donnees.set(CLE, JSON.stringify(["a", "b"]));
    const { lit } = capte(useFavoris);
    const une = lit();
    expect(lit()).toBe(une);
    basculeFavori("c");
    expect(lit()).not.toBe(une);
  });
  test.skipIf(!internes)("stockage refusé : une liste vide, sans exception", () => {
    const { lit } = capte(useFavoris);
    refuse = true;
    expect(lit()).toEqual([]);
  });
  test.skipIf(!internes)("abonné aux changements de l'onglet (skanecom:favoris) et des autres onglets (storage), désabonné ensuite", () => {
    const { abonne } = capte(useFavoris);
    let n = 0;
    const fin = abonne(() => void n++);
    fenetre.dispatchEvent(new Event("storage"));
    basculeFavori("valise");
    expect(n).toBe(2);
    fin();
    fenetre.dispatchEvent(new Event("storage"));
    basculeFavori("valise");
    expect(n).toBe(2);
  });
});
