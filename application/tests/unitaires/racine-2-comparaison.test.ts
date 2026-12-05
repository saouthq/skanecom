import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import * as React from "react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MAX_COMPARAISON as MAX_CONTRAT } from "@/lib/comparaison-contrat";
import {
  MAX_COMPARAISON,
  basculeComparaison,
  lienComparaison,
  lisComparaison,
  remplaceComparaison,
  retireComparaison,
  useComparaison,
  useComparaisonLue,
  videComparaison,
  type PieceComparee,
} from "@/lib/comparaison";

/* Le navigateur, réduit à ce que la comparaison touche : localStorage,
   les événements de window, et la boutique posée sur <html>. */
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
const g = globalThis as unknown as { window?: unknown; document?: unknown };
const avant = { window: Object.getOwnPropertyDescriptor(globalThis, "window"), document: Object.getOwnPropertyDescriptor(globalThis, "document") };
const html = { dataset: { boutique: "maison" } as { boutique?: string } };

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
  refuse = false;
  html.dataset.boutique = "maison";
  donnees.clear();
  videComparaison();
});

const piece = (slug: string, nom = slug, photo: string | null = null): PieceComparee => ({ slug, nom, photo });
const CLE = "skanecom.comparaison.maison.v1";
const slugs = () => lisComparaison().map((p) => p.slug);
const evenements = () => {
  let n = 0;
  const compte = () => void n++;
  fenetre.addEventListener("skanecom:comparaison", compte);
  return { get n() { return n; }, fin: () => fenetre.removeEventListener("skanecom:comparaison", compte) };
};

describe("le contrat partagé avec le serveur", () => {
  test("quatre pièces au plus, la même limite des deux côtés", () => {
    expect(MAX_CONTRAT).toBe(4);
    expect(MAX_COMPARAISON).toBe(MAX_CONTRAT);
  });
});

describe("basculeComparaison : cocher, décocher « Comparer »", () => {
  test("cocher une pièce la compare (vrai), la recocher la retire (faux)", () => {
    expect(basculeComparaison(piece("valise-cabine"))).toBe(true);
    expect(slugs()).toEqual(["valise-cabine"]);
    expect(basculeComparaison(piece("valise-cabine"))).toBe(false);
    expect(slugs()).toEqual([]);
  });
  test("les pièces gardent l'ordre où on les a cochées", () => {
    for (const s of ["a", "b", "c"]) basculeComparaison(piece(s));
    expect(slugs()).toEqual(["a", "b", "c"]);
  });
  test("une cinquième remplace la plus ancienne", () => {
    for (const s of ["a", "b", "c", "d"]) basculeComparaison(piece(s));
    expect(basculeComparaison(piece("e"))).toBe(true);
    expect(slugs()).toEqual(["b", "c", "d", "e"]);
  });
  test("la liste est écrite dans le navigateur, propre à la boutique", () => {
    basculeComparaison(piece("valise", "Valise cabine", "maison/valise.jpg"));
    expect(JSON.parse(donnees.get(CLE)!)).toEqual([{ slug: "valise", nom: "Valise cabine", photo: "maison/valise.jpg" }]);
    donnees.set("skanecom.comparaison.autre.v1", JSON.stringify([piece("sac", "Sac")]));
    html.dataset.boutique = "autre";
    expect(slugs()).toEqual(["sac"]);
    html.dataset.boutique = "maison";
    expect(slugs()).toEqual(["valise"]);
  });
  test("chaque geste prévient la page (événement skanecom:comparaison)", () => {
    const e = evenements();
    basculeComparaison(piece("a"));
    basculeComparaison(piece("a"));
    e.fin();
    expect(e.n).toBe(2);
  });
  test("une page sans boutique posée sur <html> range sous « boutique »", () => {
    delete html.dataset.boutique;
    videComparaison();
    basculeComparaison(piece("a"));
    expect(donnees.has("skanecom.comparaison.boutique.v1")).toBe(true);
  });
});

describe("retireComparaison et videComparaison", () => {
  test("retirer une pièce laisse les autres dans leur ordre", () => {
    for (const s of ["a", "b", "c"]) basculeComparaison(piece(s));
    retireComparaison("b");
    expect(slugs()).toEqual(["a", "c"]);
  });
  test("retirer une pièce absente ne change rien", () => {
    basculeComparaison(piece("a"));
    retireComparaison("z");
    expect(slugs()).toEqual(["a"]);
  });
  test("vider retire tout", () => {
    for (const s of ["a", "b"]) basculeComparaison(piece(s));
    videComparaison();
    expect(slugs()).toEqual([]);
    expect(donnees.get(CLE)).toBe("[]");
  });
});

describe("remplaceComparaison : la page /comparer relit les pièces en base", () => {
  test("une liste différente remplace celle du navigateur", () => {
    basculeComparaison(piece("a", "Ancien nom"));
    remplaceComparaison([piece("a", "Nouveau nom"), piece("b")]);
    expect(lisComparaison()).toEqual([piece("a", "Nouveau nom"), piece("b")]);
  });
  test("la même liste (slugs et noms) n'écrit rien et ne prévient personne", () => {
    basculeComparaison(piece("a", "A"));
    const e = evenements();
    remplaceComparaison([piece("a", "A", "photo-differente.jpg")]);
    e.fin();
    expect(e.n).toBe(0);
  });
  test("une liste relue trop longue est coupée à quatre", () => {
    remplaceComparaison(["a", "b", "c", "d", "e", "f"].map((s) => piece(s)));
    expect(slugs()).toEqual(["a", "b", "c", "d"]);
  });
  test("une liste vide vide la comparaison", () => {
    basculeComparaison(piece("a"));
    remplaceComparaison([]);
    expect(slugs()).toEqual([]);
  });
});

describe("la lecture du navigateur est défensive", () => {
  test("un contenu illisible ou qui n'est pas une liste donne une liste vide", () => {
    donnees.set(CLE, "{cassé");
    expect(lisComparaison()).toEqual([]);
    donnees.set(CLE, JSON.stringify({ slug: "a" }));
    expect(lisComparaison()).toEqual([]);
  });
  test("une pièce au slug douteux ou sans nom est écartée", () => {
    donnees.set(CLE, JSON.stringify([
      { slug: "bonne-piece", nom: "Bonne" },
      { slug: "Majuscules", nom: "x" },
      { slug: "../../etc", nom: "x" },
      { slug: "sans-nom" },
      { slug: 12, nom: "x" },
      null,
    ]));
    expect(lisComparaison()).toEqual([{ slug: "bonne-piece", nom: "Bonne", photo: null }]);
  });
  test("une photo au chemin douteux est oubliée, la pièce gardée", () => {
    donnees.set(CLE, JSON.stringify([
      { slug: "a", nom: "A", photo: "maison/a.jpg" },
      { slug: "b", nom: "B", photo: "javascript:alert(1)" },
      { slug: "c", nom: "C", photo: "<img>" },
      { slug: "d", nom: "D", photo: 42 },
    ]));
    expect(lisComparaison().map((p) => p.photo)).toEqual(["maison/a.jpg", null, null, null]);
  });
  test("un nom trop long est coupé à 200 caractères ; plus de quatre pièces sont coupées", () => {
    donnees.set(CLE, JSON.stringify(["a", "b", "c", "d", "e"].map((s) => ({ slug: s, nom: "n".repeat(500) }))));
    const lu = lisComparaison();
    expect(lu).toHaveLength(4);
    expect(lu[0].nom).toHaveLength(200);
  });
  test("la même valeur lue deux fois rend la même liste (pas de nouveau rendu)", () => {
    basculeComparaison(piece("a"));
    expect(lisComparaison()).toBe(lisComparaison());
  });
  test("un changement venu d'un autre onglet est relu", () => {
    basculeComparaison(piece("a"));
    donnees.set(CLE, JSON.stringify([piece("z")]));
    expect(slugs()).toEqual(["z"]);
  });
});

describe("stockage refusé (navigation privée) : la coche marche le temps de la page", () => {
  test("cocher, décocher, sans exception, la page s'en souvient", () => {
    refuse = true;
    expect(lisComparaison()).toEqual([]);
    expect(basculeComparaison(piece("a"))).toBe(true);
    expect(basculeComparaison(piece("b"))).toBe(true);
    expect(slugs()).toEqual(["a", "b"]);
    expect(basculeComparaison(piece("a"))).toBe(false);
    expect(slugs()).toEqual(["b"]);
  });
});

describe("lienComparaison : l'adresse de la page /comparer", () => {
  test("les slugs, séparés par des virgules, dans l'ordre", () => {
    expect(lienComparaison([piece("valise-cabine"), piece("valise-soute")])).toBe("/comparer?p=valise-cabine,valise-soute");
  });
  test("une seule pièce, puis aucune", () => {
    expect(lienComparaison([piece("a")])).toBe("/comparer?p=a");
    expect(lienComparaison([])).toBe("/comparer?p=");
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

describe("les crochets React au navigateur", () => {
  test.skipIf(!internes)("useComparaison lit la liste du navigateur, vide côté serveur", () => {
    basculeComparaison(piece("a"));
    const { lit, serveur } = capte(useComparaison);
    expect(lit().map((p) => p.slug)).toEqual(["a"]);
    expect(serveur()).toEqual([]);
  });
  test.skipIf(!internes)("useComparaisonLue : null côté serveur, la liste au navigateur", () => {
    const { lit, serveur } = capte(useComparaisonLue);
    expect(serveur()).toBeNull();
    expect(lit()).toEqual([]);
  });
  test.skipIf(!internes)("abonné aux changements de l'onglet et des autres onglets, désabonné ensuite", () => {
    const { abonne } = capte(useComparaison);
    let n = 0;
    const fin = abonne(() => void n++);
    fenetre.dispatchEvent(new Event("storage"));
    basculeComparaison(piece("a"));
    expect(n).toBe(2);
    fin();
    fenetre.dispatchEvent(new Event("storage"));
    basculeComparaison(piece("a"));
    expect(n).toBe(2);
  });
});

describe("les crochets React : rien avant l'hydratation", () => {
  test("useComparaison rend une liste vide au rendu serveur, même avec des pièces cochées", () => {
    basculeComparaison(piece("a"));
    let vu: PieceComparee[] | undefined;
    renderToString(createElement(() => ((vu = useComparaison()), null)));
    expect(vu).toEqual([]);
  });
  test("useComparaisonLue rend null au rendu serveur (le premier chiffre lu ne s'annonce pas)", () => {
    basculeComparaison(piece("a"));
    let vu: PieceComparee[] | null | undefined;
    renderToString(createElement(() => ((vu = useComparaisonLue()), null)));
    expect(vu).toBeNull();
  });
});
