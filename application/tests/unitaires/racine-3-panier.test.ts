import { afterAll, beforeAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import * as React from "react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  ajouteAuPanier,
  annonceAjout,
  changeQuantitePanier,
  metPanierAuJour,
  notePrixProAuPanier,
  oubliePrixProDuPanier,
  ouvrePanier,
  ramenePanier,
  remetDansPanier,
  reprendsPanier,
  retireDuPanier,
  useNombreArticles,
  usePanier,
  usePanierLu,
  videPanier,
} from "@/lib/panier";
import { PANIER_AJOUT, PANIER_EVENEMENT, PANIER_LIGNE, PANIER_OUVRIR, PANIER_VIDE, type LignePanier, type Panier } from "@/lib/panier-contrat";

/* Le navigateur, réduit à ce que le panier touche : window.localStorage,
   les événements de window, la boutique posée sur <html data-boutique>. */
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
const html = { dataset: { boutique: "maymar" } as { boutique?: string } };
const g = globalThis as unknown as { window?: unknown; document?: unknown };
const avant = {
  window: Object.getOwnPropertyDescriptor(globalThis, "window"),
  document: Object.getOwnPropertyDescriptor(globalThis, "document"),
};
const MAINTENANT = "2026-11-02T10:00:00.000Z";

beforeAll(() => {
  g.window = fenetre;
  g.document = { documentElement: html };
  setSystemTime(new Date(MAINTENANT));
});
afterAll(() => {
  for (const nom of ["window", "document"] as const) {
    if (avant[nom]) Object.defineProperty(globalThis, nom, avant[nom]!);
    else delete g[nom];
  }
  setSystemTime();
});
beforeEach(() => {
  donnees.clear();
  refuse = false;
  html.dataset.boutique = "maymar";
});

const CLE = "skanecom.panier.maymar.v1";
const stocke = (): Panier => JSON.parse(donnees.get(CLE) ?? "null");
const pose = (...lignes: LignePanier[]) => donnees.set(CLE, JSON.stringify({ version: 1, lignes, majLe: "2026-11-01T09:00:00.000Z" }));
const ligne = (sur: Partial<LignePanier> = {}): LignePanier => ({
  varianteId: "v-cabine-noir",
  produitSlug: "valise-rigide",
  sku: "VAL-55-N",
  libelle: "Valise rigide · Cabine 55 cm, Noir",
  quantite: 1,
  prixMillimesAjout: 189_000,
  ajouteLe: "2026-11-01T09:00:00.000Z",
  ...sur,
});
const sansDate = ({ ajouteLe: _a, ...reste }: LignePanier) => reste;

/** Écoute un événement de window le temps d'un geste, et rend ce qui a été émis. */
function ecoute<T = unknown>(nom: string, geste: () => void): T[] {
  const recus: T[] = [];
  const f = (e: Event) => void recus.push((e as CustomEvent<T>).detail);
  fenetre.addEventListener(nom, f);
  try {
    geste();
  } finally {
    fenetre.removeEventListener(nom, f);
  }
  return recus;
}

describe("ajouteAuPanier — l'ajout depuis la fiche, la carte, le tiroir", () => {
  test("la ligne est écrite sous la clé de la boutique de la page", () => {
    ajouteAuPanier(sansDate(ligne({ quantite: 2 })), 10);
    const p = stocke();
    expect(p.version).toBe(1);
    expect(p.majLe).toBe(MAINTENANT);
    expect(p.lignes).toEqual([{ ...ligne({ quantite: 2 }), ajouteLe: MAINTENANT }]);
  });

  test("une page sans boutique posée sur <html> range le panier sous « boutique »", () => {
    delete html.dataset.boutique;
    ajouteAuPanier(sansDate(ligne()), 10);
    expect(donnees.has("skanecom.panier.boutique.v1")).toBe(true);
  });

  test("chaque boutique a son panier", () => {
    ajouteAuPanier(sansDate(ligne()), 10);
    html.dataset.boutique = "dar-alia";
    ajouteAuPanier(sansDate(ligne({ quantite: 3 })), 10);
    expect(stocke().lignes[0].quantite).toBe(1);
    expect(JSON.parse(donnees.get("skanecom.panier.dar-alia.v1")!).lignes[0].quantite).toBe(3);
  });

  test("l'ajout prévient l'en-tête de l'onglet (skanecom:panier)", () => {
    expect(ecoute(PANIER_EVENEMENT, () => ajouteAuPanier(sansDate(ligne()), 10))).toHaveLength(1);
  });

  test("les pixels reçoivent la ligne ajoutée : référence, libellé, quantité, prix unitaire", () => {
    const recus = ecoute(PANIER_LIGNE, () => ajouteAuPanier(sansDate(ligne({ quantite: 2 })), 10));
    expect(recus).toEqual([{ sku: "VAL-55-N", libelle: "Valise rigide · Cabine 55 cm, Noir", quantite: 2, prixMillimes: 189_000 }]);
  });

  test("une offre « 3 pour 147 » annonce 49,000 l'unité aux pixels, pas 59,000", () => {
    const recus = ecoute<{ prixMillimes: number }>(PANIER_LIGNE, () =>
      ajouteAuPanier(sansDate(ligne({ quantite: 3, prixMillimesAjout: 59_000, paliers: [{ quantite: 3, prixMillimes: 147_000 }] })), 10),
    );
    expect(recus[0].prixMillimes).toBe(49_000);
  });

  test("le prix unitaire annoncé s'arrondit au millime", () => {
    const recus = ecoute<{ prixMillimes: number }>(PANIER_LIGNE, () =>
      ajouteAuPanier(sansDate(ligne({ quantite: 3, prixMillimesAjout: 40_000, paliers: [{ quantite: 3, prixMillimes: 100_000 }] })), 10),
    );
    expect(recus[0].prixMillimes).toBe(33_333);
  });

  test("ajouter deux fois la même déclinaison additionne, dans la limite du stock", () => {
    ajouteAuPanier(sansDate(ligne({ quantite: 2 })), 3);
    ajouteAuPanier(sansDate(ligne({ quantite: 2 })), 3);
    expect(stocke().lignes).toHaveLength(1);
    expect(stocke().lignes[0].quantite).toBe(3);
  });
});

describe("les annonces à l'en-tête", () => {
  test("ouvrePanier demande l'ouverture du tiroir (skanecom:panier-ouvrir)", () => {
    expect(ecoute(PANIER_OUVRIR, ouvrePanier)).toHaveLength(1);
  });

  test("annonceAjout transmet l'ajout tel quel à la confirmation", () => {
    const ajout = { libelle: "Valise", quantite: 1, prixMillimes: 189_000, detail: "Pack · 2 pièces" };
    expect(ecoute(PANIER_AJOUT, () => annonceAjout(ajout))).toEqual([ajout]);
  });
});

describe("retireDuPanier / videPanier", () => {
  test("retirer une ligne laisse les autres", () => {
    pose(ligne({ varianteId: "a" }), ligne({ varianteId: "b" }));
    retireDuPanier("a");
    expect(stocke().lignes.map((l) => l.varianteId)).toEqual(["b"]);
  });

  test("après une commande passée, le panier est vide et l'en-tête prévenu", () => {
    pose(ligne());
    expect(ecoute(PANIER_EVENEMENT, videPanier)).toHaveLength(1);
    expect(stocke()).toEqual({ version: 1, lignes: [], majLe: MAINTENANT });
  });
});

describe("remetDansPanier — « Annuler » après un retrait", () => {
  test("la ligne revient telle qu'elle était, à sa place", () => {
    pose(ligne({ varianteId: "a" }), ligne({ varianteId: "c" }));
    const b = ligne({ varianteId: "b", quantite: 4, ajouteLe: "2026-10-30T08:00:00.000Z" });
    remetDansPanier(b, 1);
    expect(stocke().lignes.map((l) => l.varianteId)).toEqual(["a", "b", "c"]);
    expect(stocke().lignes[1]).toEqual(b);
  });

  test("une position hors du panier est ramenée au bout, ou au début", () => {
    pose(ligne({ varianteId: "a" }));
    remetDansPanier(ligne({ varianteId: "z" }), 99);
    remetDansPanier(ligne({ varianteId: "0" }), -5);
    expect(stocke().lignes.map((l) => l.varianteId)).toEqual(["0", "a", "z"]);
  });

  test("revenue entre-temps par un autre chemin, la ligne n'est pas doublée", () => {
    pose(ligne({ varianteId: "a", quantite: 2 }));
    const recus = ecoute(PANIER_EVENEMENT, () => remetDansPanier(ligne({ varianteId: "a", quantite: 5 }), 0));
    expect(recus).toHaveLength(0);
    expect(stocke().lignes).toEqual([ligne({ varianteId: "a", quantite: 2 })]);
  });
});

describe("reprendsPanier — le lien d'une relance (/panier/<id>)", () => {
  test("les pièces gardées reviennent dans ce navigateur", () => {
    reprendsPanier([{ ligne: sansDate(ligne({ varianteId: "a", quantite: 2 })), stock: 10 }, { ligne: sansDate(ligne({ varianteId: "b" })), stock: 10 }]);
    expect(stocke().lignes.map((l) => [l.varianteId, l.quantite])).toEqual([["a", 2], ["b", 1]]);
  });

  test("une pièce déjà au panier garde la plus grande des deux quantités, rien n'est doublé", () => {
    pose(ligne({ varianteId: "a", quantite: 3 }), ligne({ varianteId: "b", quantite: 1 }));
    reprendsPanier([{ ligne: sansDate(ligne({ varianteId: "a", quantite: 2 })), stock: 10 }, { ligne: sansDate(ligne({ varianteId: "b", quantite: 4 })), stock: 10 }]);
    expect(stocke().lignes.map((l) => [l.varianteId, l.quantite])).toEqual([["a", 3], ["b", 4]]);
  });

  test("le stock du moment borne la reprise", () => {
    pose(ligne({ varianteId: "a", quantite: 5 }));
    reprendsPanier([{ ligne: sansDate(ligne({ varianteId: "a", quantite: 5 })), stock: 2 }, { ligne: sansDate(ligne({ varianteId: "b", quantite: 6 })), stock: 4 }]);
    expect(stocke().lignes.map((l) => [l.varianteId, l.quantite])).toEqual([["a", 2], ["b", 4]]);
  });

  test("une reprise n'est pas un ajout : les pixels ne sont pas prévenus", () => {
    const recus = ecoute(PANIER_LIGNE, () => reprendsPanier([{ ligne: sansDate(ligne()), stock: 10 }]));
    expect(recus).toHaveLength(0);
  });

  test("une reprise vide écrit tout de même (l'en-tête relit)", () => {
    expect(ecoute(PANIER_EVENEMENT, () => reprendsPanier([]))).toHaveLength(1);
  });
});

describe("ramenePanier / changeQuantitePanier", () => {
  test("ramener une ligne au stock réel pose exactement cette quantité", () => {
    pose(ligne({ quantite: 5 }));
    ramenePanier("v-cabine-noir", 2);
    expect(stocke().lignes[0].quantite).toBe(2);
  });

  test("ramener à zéro retire la ligne (plus rien en stock)", () => {
    pose(ligne({ quantite: 5 }));
    ramenePanier("v-cabine-noir", 0);
    expect(stocke().lignes).toEqual([]);
  });

  test("le tiroir change une quantité, plafonnée à 999 (le plafond d'une ligne en base)", () => {
    pose(ligne());
    changeQuantitePanier("v-cabine-noir", 4);
    expect(stocke().lignes[0].quantite).toBe(4);
    changeQuantitePanier("v-cabine-noir", 5000);
    expect(stocke().lignes[0].quantite).toBe(999);
  });

  test("décrémenter jusqu'à zéro dans le tiroir retire la ligne", () => {
    pose(ligne());
    changeQuantitePanier("v-cabine-noir", 0);
    expect(stocke().lignes).toEqual([]);
  });
});

describe("stockage refusé (navigation privée)", () => {
  test("ajouter ne lève aucune exception et l'en-tête est tout de même prévenu", () => {
    refuse = true;
    let recus: unknown[] = [];
    expect(() => {
      recus = ecoute(PANIER_EVENEMENT, () => ajouteAuPanier(sansDate(ligne()), 10));
    }).not.toThrow();
    expect(recus).toHaveLength(1);
  });

  test("un panier abîmé dans le stockage se lit vide, et l'ajout repart de zéro", () => {
    donnees.set(CLE, "{cassé");
    ajouteAuPanier(sansDate(ligne()), 10);
    expect(stocke().lignes).toHaveLength(1);
  });
});

/* Ce que les crochets confient à React au navigateur, capté en posant un
   répartiteur le temps d'un appel, puis remis tel qu'il était. */
type Abonnement<T> = { abonne: (rappel: () => void) => () => void; lit: () => T; serveur: () => T };
const internes = (React as unknown as Record<string, { H: unknown } | undefined>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

function capteSource<T>(crochet: () => T): Abonnement<T> {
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

/** useState + useEffect : la valeur initiale, puis chaque valeur posée par l'effet. */
function capteEffet<T>(crochet: () => T): { initiale: T; poses: T[]; demonte: () => void } {
  const poses: T[] = [];
  const effets: (() => void | (() => void))[] = [];
  const avantH = internes!.H;
  internes!.H = {
    useState: (init: T) => [init, (v: T) => void poses.push(v)],
    useEffect: (f: () => void | (() => void)) => void effets.push(f),
  };
  let initiale: T;
  try {
    initiale = crochet();
  } finally {
    internes!.H = avantH;
  }
  const nettoyages = effets.map((f) => f()).filter((c): c is () => void => typeof c === "function");
  return { initiale: initiale!, poses, demonte: () => nettoyages.forEach((c) => c()) };
}

describe("usePanier — le panier complet, réactif", () => {
  test("vide au rendu serveur, même avec un panier gardé", () => {
    pose(ligne());
    let vu: Panier | undefined;
    renderToString(createElement(() => ((vu = usePanier()), null)));
    expect(vu).toBe(PANIER_VIDE);
  });

  test.skipIf(!internes)("lu au montage, relu à chaque écriture de l'onglet et des autres onglets, plus écouté après démontage", () => {
    pose(ligne({ quantite: 2 }));
    const { initiale, poses, demonte } = capteEffet(usePanier);
    expect(initiale).toBe(PANIER_VIDE);
    expect(poses).toHaveLength(1);
    expect(poses[0].lignes[0].quantite).toBe(2);
    ajouteAuPanier(sansDate(ligne()), 10);
    expect(poses.at(-1)!.lignes[0].quantite).toBe(3);
    fenetre.dispatchEvent(new Event("storage"));
    expect(poses).toHaveLength(3);
    demonte();
    ajouteAuPanier(sansDate(ligne()), 10);
    fenetre.dispatchEvent(new Event("storage"));
    expect(poses).toHaveLength(3);
  });
});

describe("useNombreArticles — le compteur d'en-tête", () => {
  test("rendu à 0 côté serveur, même avec un panier gardé", () => {
    pose(ligne({ quantite: 4 }));
    let vu: number | undefined;
    renderToString(createElement(() => ((vu = useNombreArticles()), null)));
    expect(vu).toBe(0);
  });

  test.skipIf(!internes)("corrigé au montage, puis suit les ajouts ; plus rien après démontage", () => {
    pose(ligne({ varianteId: "a", quantite: 2 }), ligne({ varianteId: "b", quantite: 3 }));
    const { initiale, poses, demonte } = capteEffet(useNombreArticles);
    expect(initiale).toBe(0);
    expect(poses).toEqual([5]);
    ajouteAuPanier(sansDate(ligne({ varianteId: "c" })), 10);
    expect(poses).toEqual([5, 6]);
    fenetre.dispatchEvent(new Event("storage"));
    expect(poses).toEqual([5, 6, 6]);
    demonte();
    videPanier();
    expect(poses).toEqual([5, 6, 6]);
  });
});

describe("usePanierLu — le panier comme source externe", () => {
  test("null au rendu serveur : « pas encore lu » se distingue de « vide »", () => {
    let vu: Panier | null | undefined;
    renderToString(createElement(() => ((vu = usePanierLu()), null)));
    expect(vu).toBeNull();
  });

  test.skipIf(!internes)("au navigateur, le panier lu suit les écritures", () => {
    const { lit, serveur } = capteSource(usePanierLu);
    expect(serveur()).toBeNull();
    expect(lit()!.lignes).toEqual([]);
    ajouteAuPanier(sansDate(ligne()), 10);
    expect(lit()!.lignes).toHaveLength(1);
  });

  test.skipIf(!internes)("tant que le texte stocké ne change pas, le même objet est rendu (pas de rendu en boucle)", () => {
    pose(ligne());
    const { lit } = capteSource(usePanierLu);
    const un = lit();
    expect(lit()).toBe(un);
    ajouteAuPanier(sansDate(ligne()), 10);
    expect(lit()).not.toBe(un);
  });

  test.skipIf(!internes)("stockage refusé : un panier vide, sans exception", () => {
    pose(ligne());
    const { lit } = capteSource(usePanierLu);
    expect(lit()!.lignes).toHaveLength(1);
    refuse = true;
    expect(lit()).toBe(PANIER_VIDE);
  });

  test.skipIf(!internes)("abonné à l'onglet (skanecom:panier) et aux autres onglets (storage), désabonné ensuite", () => {
    const { abonne } = capteSource(usePanierLu);
    let n = 0;
    const fin = abonne(() => void n++);
    fenetre.dispatchEvent(new Event("storage"));
    ajouteAuPanier(sansDate(ligne()), 10);
    expect(n).toBe(2);
    fin();
    fenetre.dispatchEvent(new Event("storage"));
    videPanier();
    expect(n).toBe(2);
  });
});

describe("le panier au prix du jour, et les prix pro qu'on y note", () => {
  const duJour = { variante_id: "v-cabine-noir", produit_id: "p1", prix_millimes: 199_000, quantite_min: 1, paliers: [] };
  test("le prix du jour est écrit, l'ancien gardé pour le dire ; rien de neuf : rien n'est réécrit, personne n'est réveillé", () => {
    pose(ligne());
    expect(ecoute(PANIER_EVENEMENT, () => metPanierAuJour([duJour]))).toHaveLength(1);
    expect(stocke().lignes[0]).toMatchObject({ prixMillimesAjout: 199_000, prixAvant: 189_000, produitId: "p1" });
    expect(ecoute(PANIER_EVENEMENT, () => metPanierAuJour([duJour]))).toHaveLength(0);
  });
  test("le prix pro vu est noté, puis oublié à la déconnexion", () => {
    pose(ligne());
    notePrixProAuPanier({ "v-cabine-noir": 150_000 });
    expect(stocke().lignes[0]).toMatchObject({ prixMillimesAjout: 189_000, prixPro: 150_000 });
    expect(ecoute(PANIER_EVENEMENT, () => notePrixProAuPanier({ "v-cabine-noir": 150_000 }))).toHaveLength(0);
    oubliePrixProDuPanier();
    expect(stocke().lignes[0].prixPro).toBeUndefined();
    expect(ecoute(PANIER_EVENEMENT, oubliePrixProDuPanier)).toHaveLength(0);
  });
  test("un pro ajoute : la ligne garde le prix public, l'ajout annoncé vaut son prix à lui", () => {
    const [e] = ecoute<{ prixMillimes: number }>(PANIER_LIGNE, () => ajouteAuPanier({ ...sansDate(ligne()), prixPro: 150_000 }, 10));
    expect(e.prixMillimes).toBe(150_000);
    expect(stocke().lignes[0]).toMatchObject({ prixMillimesAjout: 189_000, prixPro: 150_000 });
  });
});
