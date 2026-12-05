import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import * as React from "react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { noteVu, oublieVus, useVus } from "@/lib/vus";

/* « Vus récemment » : le navigateur réduit à ce que le module touche —
   localStorage, les événements de window, la boutique posée sur <html>. */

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
  removeItem(k: string) {
    if (refuse) throw new Error("SecurityError");
    donnees.delete(k);
  },
};
const fenetre = Object.assign(new EventTarget(), { localStorage });
const html = { dataset: { boutique: "maymar" } as { boutique?: string } };
const g = globalThis as unknown as { window?: unknown; document?: unknown };
const avant = {
  window: Object.getOwnPropertyDescriptor(globalThis, "window"),
  document: Object.getOwnPropertyDescriptor(globalThis, "document"),
};

beforeAll(() => {
  g.window = fenetre;
  g.document = { documentElement: html };
});
afterAll(() => {
  for (const nom of ["window", "document"] as const) {
    if (avant[nom]) Object.defineProperty(globalThis, nom, avant[nom]!);
    else delete g[nom];
  }
});
beforeEach(() => {
  donnees.clear();
  refuse = false;
  html.dataset.boutique = "maymar";
});

const CLE = "skanecom.vus.maymar.v1";
const liste = (cle = CLE): string[] => JSON.parse(donnees.get(cle) ?? "[]");
function compteEvenements() {
  let n = 0;
  const f = () => void n++;
  fenetre.addEventListener("skanecom:vus", f);
  return { n: () => n, fin: () => fenetre.removeEventListener("skanecom:vus", f) };
}

describe("noteVu : la fiche consultée s'inscrit en tête", () => {
  test("la première fiche vue fait une liste d'un slug, sous la clé de la boutique", () => {
    noteVu("valise-cabine-55");
    expect(liste()).toEqual(["valise-cabine-55"]);
  });

  test("la plus récente d'abord", () => {
    noteVu("a");
    noteVu("b");
    noteVu("c");
    expect(liste()).toEqual(["c", "b", "a"]);
  });

  test("revoir une fiche la remonte en tête, sans doublon", () => {
    noteVu("a");
    noteVu("b");
    noteVu("a");
    expect(liste()).toEqual(["a", "b"]);
  });

  test("douze au plus : la plus ancienne sort", () => {
    for (let i = 1; i <= 13; i++) noteVu(`p${i}`);
    const l = liste();
    expect(l).toHaveLength(12);
    expect(l[0]).toBe("p13");
    expect(l).not.toContain("p1");
  });

  test("chaque boutique a sa propre liste", () => {
    noteVu("valise");
    html.dataset.boutique = "dar-alia";
    noteVu("tapis");
    expect(liste("skanecom.vus.maymar.v1")).toEqual(["valise"]);
    expect(liste("skanecom.vus.dar-alia.v1")).toEqual(["tapis"]);
  });

  test("sans boutique posée sur <html>, une clé par défaut", () => {
    delete html.dataset.boutique;
    noteVu("valise");
    expect(liste("skanecom.vus.boutique.v1")).toEqual(["valise"]);
  });

  test("le rail est prévenu (événement skanecom:vus)", () => {
    const e = compteEvenements();
    noteVu("valise");
    expect(e.n()).toBe(1);
    e.fin();
  });

  test("une liste abîmée en stockage est remplacée sans exception", () => {
    donnees.set(CLE, "{pas du json");
    noteVu("valise");
    expect(liste()).toEqual(["valise"]);
  });

  test("stockage refusé (navigation privée) : rien ne casse, rien n'est annoncé", () => {
    refuse = true;
    const e = compteEvenements();
    expect(() => noteVu("valise")).not.toThrow();
    expect(e.n()).toBe(0);
    e.fin();
  });
});

describe("oublieVus : le lien « Effacer » du rail", () => {
  test("la liste est effacée et le rail prévenu", () => {
    noteVu("a");
    const e = compteEvenements();
    oublieVus();
    expect(donnees.has(CLE)).toBe(false);
    expect(e.n()).toBe(1);
    e.fin();
  });

  test("seule la liste de la boutique courante est effacée", () => {
    noteVu("a");
    html.dataset.boutique = "dar-alia";
    noteVu("b");
    oublieVus();
    expect(liste("skanecom.vus.maymar.v1")).toEqual(["a"]);
    expect(donnees.has("skanecom.vus.dar-alia.v1")).toBe(false);
  });

  test("stockage refusé : pas d'exception, le rail est quand même prévenu", () => {
    refuse = true;
    const e = compteEvenements();
    expect(() => oublieVus()).not.toThrow();
    expect(e.n()).toBe(1);
    e.fin();
  });
});

/* Ce que le crochet confie à React au navigateur (s'abonner, lire), capté en
   posant un répartiteur le temps d'un appel, puis remis tel qu'il était. */
type Abonnement<T> = { abonne: (rappel: () => void) => () => void; lit: () => T; serveur: () => T };
const internes = (React as unknown as Record<string, { H: unknown } | undefined>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
function capte<T>(crochet: () => T): Abonnement<T> {
  let pris: Abonnement<T> | null = null;
  const avantH = internes!.H;
  internes!.H = { useSyncExternalStore: (abonne: Abonnement<T>["abonne"], lit: () => T, serveur: () => T) => ((pris = { abonne, lit, serveur }), lit()) };
  try {
    crochet();
  } finally {
    internes!.H = avantH;
  }
  return pris!;
}

describe("useVus : le rail « Vus récemment »", () => {
  test("vide au rendu serveur, même avec des fiches gardées", () => {
    donnees.set(CLE, JSON.stringify(["a"]));
    let vu: string[] | undefined;
    renderToString(createElement(() => ((vu = useVus()), null)));
    expect(vu).toEqual([]);
  });

  test.skipIf(!internes)("au navigateur, la liste lue suit les fiches consultées", () => {
    const { lit, serveur } = capte(useVus);
    expect(serveur()).toEqual([]);
    expect(lit()).toEqual([]);
    noteVu("valise");
    noteVu("sac");
    expect(lit()).toEqual(["sac", "valise"]);
  });

  test.skipIf(!internes)("seuls les slugs bien formés sont montrés (minuscules, chiffres, tirets ; 120 signes au plus)", () => {
    donnees.set(CLE, JSON.stringify(["valise-55", "Valise", "sac a dos", 42, null, "a".repeat(121), "a".repeat(120), "", "<script>"]));
    const { lit } = capte(useVus);
    expect(lit()).toEqual(["valise-55", "a".repeat(120)]);
  });

  test.skipIf(!internes)("douze au plus, même si le stockage en contient davantage", () => {
    donnees.set(CLE, JSON.stringify(Array.from({ length: 20 }, (_, i) => `p${i}`)));
    const { lit } = capte(useVus);
    expect(lit()).toHaveLength(12);
    expect(lit()[0]).toBe("p0");
  });

  test.skipIf(!internes)("une valeur gardée qui n'est pas une liste, ou illisible : aucune fiche", () => {
    donnees.set(CLE, JSON.stringify({ a: 1 }));
    expect(capte(useVus).lit()).toEqual([]);
    donnees.set(CLE, "pas du json");
    expect(capte(useVus).lit()).toEqual([]);
  });

  test.skipIf(!internes)("tant que rien ne change, la même liste est rendue (même référence : pas de rendu en boucle)", () => {
    donnees.set(CLE, JSON.stringify(["a", "b"]));
    const { lit } = capte(useVus);
    const une = lit();
    expect(lit()).toBe(une);
    noteVu("c");
    expect(lit()).not.toBe(une);
    expect(lit()).toEqual(["c", "a", "b"]);
  });

  test.skipIf(!internes)("stockage refusé : une liste vide, sans exception", () => {
    donnees.set(CLE, JSON.stringify(["a"]));
    const { lit } = capte(useVus);
    expect(lit()).toEqual(["a"]);
    refuse = true;
    expect(lit()).toEqual([]);
  });

  test.skipIf(!internes)("abonné aux changements de l'onglet (skanecom:vus) et des autres onglets (storage), désabonné ensuite", () => {
    const { abonne } = capte(useVus);
    let n = 0;
    const fin = abonne(() => void n++);
    fenetre.dispatchEvent(new Event("storage"));
    noteVu("valise");
    oublieVus();
    expect(n).toBe(3);
    fin();
    fenetre.dispatchEvent(new Event("storage"));
    noteVu("valise");
    expect(n).toBe(3);
  });
});
