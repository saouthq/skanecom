import { afterAll, beforeAll, describe, expect, setSystemTime, test } from "bun:test";
import {
  PANIER_AJOUT,
  PANIER_EVENEMENT,
  PANIER_LIGNE,
  PANIER_OUVRIR,
  PANIER_VERSION,
  PANIER_VIDE,
  ajouteLigne,
  changeQuantite,
  clePanier,
  litPanier,
  minimumLigne,
  nombreArticles,
  retireLigne,
  serialisePanier,
  totalLigne,
  totalMillimes,
  verifieLignes,
  type LignePanier,
  type Panier,
} from "@/lib/panier-contrat";

/* Le contrat du panier : un brouillon de commande côté navigateur, jamais
   une réservation ni un prix engagé. Les dates sont figées pour lire
   `majLe` et `ajouteLe`. */

const MAINTENANT = "2026-11-02T10:00:00.000Z";
beforeAll(() => setSystemTime(new Date(MAINTENANT)));
afterAll(() => setSystemTime());

const ligne = (sur: Partial<LignePanier> = {}): LignePanier => ({
  varianteId: "v-cabine-noir",
  produitSlug: "valise-rigide",
  sku: "VAL-55-N",
  libelle: "Valise rigide ABS 4 roues · Cabine 55 cm, Noir",
  quantite: 1,
  prixMillimesAjout: 189_000,
  ajouteLe: "2026-11-01T09:00:00.000Z",
  ...sur,
});
const panier = (...lignes: LignePanier[]): Panier => ({ version: PANIER_VERSION, lignes, majLe: "2026-11-01T09:00:00.000Z" });
const sansDate = ({ ajouteLe: _a, ...reste }: LignePanier) => reste;

describe("les noms du contrat", () => {
  test("la clé de stockage porte la boutique et la version : skanecom.panier.<boutique>.v1", () => {
    expect(clePanier("maymar")).toBe("skanecom.panier.maymar.v1");
    expect(clePanier("dar-alia")).not.toBe(clePanier("maymar"));
  });

  test("la version du panier est 1, et le panier vide est de cette version", () => {
    expect(PANIER_VERSION).toBe(1);
    expect(PANIER_VIDE).toEqual({ version: 1, lignes: [], majLe: "" });
  });

  test("les événements de la page ont des noms distincts, préfixés skanecom:", () => {
    const noms = [PANIER_EVENEMENT, PANIER_OUVRIR, PANIER_AJOUT, PANIER_LIGNE];
    expect(new Set(noms).size).toBe(4);
    for (const n of noms) expect(n.startsWith("skanecom:")).toBe(true);
  });
});

describe("verifieLignes — le panier confronté à l'état réel", () => {
  test("une variante en stock au même prix : disponible, toute la quantité servable, aucun écart", () => {
    const l = ligne({ quantite: 2 });
    expect(verifieLignes([l], [{ varianteId: l.varianteId, existe: true, stock: 5, prixMillimes: 189_000 }])).toEqual([
      { ligne: l, disponible: true, quantiteServable: 2, ecartPrix: false, prixMillimesActuel: 189_000 },
    ]);
  });

  test("un stock plus court que la quantité : seule la quantité en stock est servable", () => {
    const [v] = verifieLignes([ligne({ quantite: 5 })], [{ varianteId: "v-cabine-noir", existe: true, stock: 2, prixMillimes: 189_000 }]);
    expect(v.disponible).toBe(true);
    expect(v.quantiteServable).toBe(2);
  });

  test("un stock épuisé : indisponible, rien de servable (le prix actuel reste connu)", () => {
    const [v] = verifieLignes([ligne()], [{ varianteId: "v-cabine-noir", existe: true, stock: 0, prixMillimes: 199_000 }]);
    expect(v).toMatchObject({ disponible: false, quantiteServable: 0, ecartPrix: true, prixMillimesActuel: 199_000 });
  });

  test("un stock négatif (survente au comptoir) ne donne jamais une quantité négative", () => {
    const [v] = verifieLignes([ligne({ quantite: 3 })], [{ varianteId: "v-cabine-noir", existe: true, stock: -2, prixMillimes: 189_000 }]);
    expect(v.quantiteServable).toBe(0);
    expect(v.disponible).toBe(false);
  });

  test("une variante retirée (existe: false) ou absente de la base : indisponible, sans prix actuel", () => {
    const retiree = verifieLignes([ligne()], [{ varianteId: "v-cabine-noir", existe: false, stock: 10, prixMillimes: 189_000 }]);
    const absente = verifieLignes([ligne()], []);
    for (const [v] of [retiree, absente]) {
      expect(v).toMatchObject({ disponible: false, quantiteServable: 0, ecartPrix: false, prixMillimesActuel: null });
    }
  });

  test("le prix a bougé depuis l'ajout : l'écart est signalé, à la hausse comme à la baisse", () => {
    const hausse = verifieLignes([ligne()], [{ varianteId: "v-cabine-noir", existe: true, stock: 3, prixMillimes: 199_000 }]);
    const baisse = verifieLignes([ligne()], [{ varianteId: "v-cabine-noir", existe: true, stock: 3, prixMillimes: 179_000 }]);
    expect(hausse[0].ecartPrix).toBe(true);
    expect(baisse[0].ecartPrix).toBe(true);
    expect(baisse[0].prixMillimesActuel).toBe(179_000);
  });

  test("un verdict par ligne, dans l'ordre du panier, chaque ligne avec sa variante", () => {
    const a = ligne({ varianteId: "a" });
    const b = ligne({ varianteId: "b" });
    const v = verifieLignes([a, b], [
      { varianteId: "b", existe: true, stock: 1, prixMillimes: 189_000 },
      { varianteId: "a", existe: false, stock: 0, prixMillimes: 0 },
    ]);
    expect(v.map((x) => [x.ligne.varianteId, x.disponible])).toEqual([["a", false], ["b", true]]);
  });

  test("un panier vide donne un verdict vide", () => {
    expect(verifieLignes([], [{ varianteId: "a", existe: true, stock: 1, prixMillimes: 1 }])).toEqual([]);
  });
});

describe("nombreArticles — le compteur d'en-tête", () => {
  test("le compteur additionne les quantités de toutes les lignes", () => {
    expect(nombreArticles(panier(ligne({ quantite: 2 }), ligne({ varianteId: "b", quantite: 3 })))).toBe(5);
  });

  test("un panier vide compte zéro article", () => {
    expect(nombreArticles(PANIER_VIDE)).toBe(0);
  });

  test("une quantité négative ne fait jamais baisser le compteur", () => {
    expect(nombreArticles(panier(ligne({ quantite: -4 }), ligne({ varianteId: "b", quantite: 1 })))).toBe(1);
  });
});

describe("litPanier — lecture défensive du stockage", () => {
  const brut = (objet: unknown) => JSON.stringify(objet);

  test("rien de stocké : le panier vide", () => {
    expect(litPanier(null)).toBe(PANIER_VIDE);
    expect(litPanier("")).toBe(PANIER_VIDE);
  });

  test("un contenu illisible ne lève jamais : le panier vide", () => {
    expect(litPanier("{cassé")).toBe(PANIER_VIDE);
    expect(litPanier("null")).toBe(PANIER_VIDE);
    expect(litPanier("42")).toBe(PANIER_VIDE);
  });

  test("un panier d'une autre version est ignoré, pas migré", () => {
    expect(litPanier(brut({ version: 2, lignes: [ligne()], majLe: "x" }))).toBe(PANIER_VIDE);
    expect(litPanier(brut({ lignes: [ligne()] }))).toBe(PANIER_VIDE);
  });

  test("des lignes qui ne sont pas une liste : le panier vide", () => {
    expect(litPanier(brut({ version: 1, lignes: { a: 1 } }))).toBe(PANIER_VIDE);
  });

  test("un panier bien formé est relu tel quel", () => {
    const l = ligne({ quantite: 2 });
    expect(litPanier(brut({ version: 1, lignes: [l], majLe: "2026-11-01T09:00:00.000Z" }))).toEqual(panier(l));
  });

  test("sans date de mise à jour, majLe vaut le texte vide", () => {
    expect(litPanier(brut({ version: 1, lignes: [] })).majLe).toBe("");
  });

  test("les lignes trafiquées sont écartées une à une, les bonnes restent", () => {
    const bonne = ligne({ varianteId: "bonne" });
    const lignes = [
      bonne,
      { ...ligne(), varianteId: 42 },
      { ...ligne(), produitSlug: null },
      { ...ligne(), sku: undefined },
      { ...ligne(), libelle: 7 },
      { ...ligne(), quantite: 0 },
      { ...ligne(), quantite: -1 },
      { ...ligne(), quantite: "2" },
      { ...ligne(), quantite: Number.NaN },
      { ...ligne(), prixMillimesAjout: "189000" },
      null,
      "ligne",
    ];
    expect(litPanier(brut({ version: 1, lignes })).lignes).toEqual([bonne]);
  });

  test("le chemin de la vignette n'est gardé que s'il est propre (dossier de la boutique, sans « .. »)", () => {
    const lis = (image: unknown) => litPanier(brut({ version: 1, lignes: [{ ...ligne(), image }] })).lignes[0].image;
    expect(lis("maymar/valise-600.webp")).toBe("maymar/valise-600.webp");
    expect(lis("maymar/../autre/x.webp")).toBeUndefined();
    expect(lis("/racine.webp")).toBeUndefined();
    expect(lis("https://ailleurs.tn/x.webp")).toBeUndefined();
    expect(lis("Maymar/X.webp")).toBeUndefined();
    expect(lis("javascript:alert(1)")).toBeUndefined();
    expect(lis(42)).toBeUndefined();
  });

  test("la quantité minimale n'est gardée qu'entière, de 2 à 999", () => {
    const lis = (quantiteMin: unknown) => litPanier(brut({ version: 1, lignes: [{ ...ligne(), quantiteMin }] })).lignes[0].quantiteMin;
    expect(lis(6)).toBe(6);
    expect(lis(999)).toBe(999);
    expect(lis(1)).toBeUndefined();
    expect(lis(1000)).toBeUndefined();
    expect(lis(2.5)).toBeUndefined();
    expect(lis("6")).toBeUndefined();
  });

  test("les paliers relus passent par le même tri que ceux de la base", () => {
    const l = litPanier(brut({ version: 1, lignes: [{ ...ligne(), paliers: [{ quantite: 5, prixMillimes: 800_000 }, { quantite: 2, prixMillimes: 350_000 }, { quantite: 1, prixMillimes: 1 }] }] })).lignes[0];
    expect(l.paliers).toEqual([{ quantite: 2, prixMillimes: 350_000 }, { quantite: 5, prixMillimes: 800_000 }]);
  });

  test("des paliers vides ou faux disparaissent de la ligne", () => {
    const l = litPanier(brut({ version: 1, lignes: [{ ...ligne(), paliers: [{ quantite: 1, prixMillimes: 1 }] }] })).lignes[0];
    expect("paliers" in l).toBe(false);
  });

  test("la date de précommande n'est gardée qu'au format AAAA-MM-JJ", () => {
    const lis = (precommande: unknown) => litPanier(brut({ version: 1, lignes: [{ ...ligne(), precommande }] })).lignes[0].precommande;
    expect(lis("2026-12-15")).toBe("2026-12-15");
    expect(lis("15/12/2026")).toBeUndefined();
    expect(lis("2026-12-15T00:00:00Z")).toBeUndefined();
    expect(lis(20261215)).toBeUndefined();
  });
});

describe("serialisePanier — l'écriture", () => {
  test("le texte écrit se relit à l'identique, version et date du jour posées", () => {
    const p = panier(ligne({ quantite: 2 }));
    const texte = serialisePanier({ ...p, version: 99 });
    const relu = JSON.parse(texte);
    expect(relu.version).toBe(PANIER_VERSION);
    expect(relu.majLe).toBe(MAINTENANT);
    expect(litPanier(texte).lignes).toEqual(p.lignes);
  });
});

describe("minimumLigne — le minimum d'une ligne", () => {
  test("sans minimum, ou un minimum de 1 ou moins : 1", () => {
    expect(minimumLigne({})).toBe(1);
    expect(minimumLigne({ quantiteMin: 1 })).toBe(1);
    expect(minimumLigne({ quantiteMin: 0 })).toBe(1);
    expect(minimumLigne({ quantiteMin: -3 })).toBe(1);
  });

  test("un minimum de 6 vaut 6", () => {
    expect(minimumLigne({ quantiteMin: 6 })).toBe(6);
  });
});

describe("ajouteLigne — ajouter ou incrémenter, sans toucher au panier d'origine", () => {
  const nouvelle = (sur: Partial<LignePanier> = {}) => sansDate(ligne(sur));

  test("une nouvelle variante entre au panier, datée du moment de l'ajout", () => {
    const p = ajouteLigne(PANIER_VIDE, nouvelle({ quantite: 2 }), 10);
    expect(p.version).toBe(PANIER_VERSION);
    expect(p.majLe).toBe(MAINTENANT);
    expect(p.lignes).toEqual([{ ...nouvelle({ quantite: 2 }), ajouteLe: MAINTENANT }]);
  });

  test("la même variante ajoutée deux fois ne fait qu'une ligne : les quantités s'additionnent", () => {
    const p = ajouteLigne(panier(ligne({ quantite: 2 })), nouvelle({ quantite: 3 }), 10);
    expect(p.lignes).toHaveLength(1);
    expect(p.lignes[0].quantite).toBe(5);
    expect(p.lignes[0].ajouteLe).toBe("2026-11-01T09:00:00.000Z");
  });

  test("la clé d'une ligne est la variante, jamais le produit : deux tailles font deux lignes", () => {
    const p = ajouteLigne(panier(ligne()), nouvelle({ varianteId: "v-soute-noir" }), 10);
    expect(p.lignes.map((l) => l.varianteId)).toEqual(["v-cabine-noir", "v-soute-noir"]);
  });

  test("jamais au-delà du stock", () => {
    expect(ajouteLigne(PANIER_VIDE, nouvelle({ quantite: 8 }), 3).lignes[0].quantite).toBe(3);
    expect(ajouteLigne(panier(ligne({ quantite: 2 })), nouvelle({ quantite: 2 }), 3).lignes[0].quantite).toBe(3);
  });

  test("jamais sous le minimum de la déclinaison", () => {
    expect(ajouteLigne(PANIER_VIDE, nouvelle({ quantite: 1, quantiteMin: 6 }), 50).lignes[0].quantite).toBe(6);
  });

  test("un stock nul ou inconnu laisse tout de même une pièce (jamais une ligne à zéro)", () => {
    expect(ajouteLigne(PANIER_VIDE, nouvelle({ quantite: 3 }), 0).lignes[0].quantite).toBe(1);
  });

  test("le prix vu au nouvel ajout remplace l'ancien (pour détecter un écart)", () => {
    const p = ajouteLigne(panier(ligne({ prixMillimesAjout: 189_000 })), nouvelle({ prixMillimesAjout: 199_000 }), 10);
    expect(p.lignes[0].prixMillimesAjout).toBe(199_000);
  });

  test("minimum, paliers et précommande relus à l'ajout remplacent les anciens", () => {
    const ancienne = ligne({ quantiteMin: 2, paliers: [{ quantite: 2, prixMillimes: 350_000 }], precommande: "2026-12-01" });
    const p = ajouteLigne(panier(ancienne), nouvelle({ quantite: 1, quantiteMin: 4, paliers: [{ quantite: 3, prixMillimes: 500_000 }], precommande: "2026-12-20" }), 50);
    expect(p.lignes[0]).toMatchObject({ quantite: 4, quantiteMin: 4, paliers: [{ quantite: 3, prixMillimes: 500_000 }], precommande: "2026-12-20" });
  });

  test("minimum, paliers et précommande disparus en base disparaissent de la ligne", () => {
    const ancienne = ligne({ quantiteMin: 2, paliers: [{ quantite: 2, prixMillimes: 350_000 }], precommande: "2026-12-01" });
    const p = ajouteLigne(panier(ancienne), nouvelle({ quantite: 1, paliers: [] }), 50);
    expect("quantiteMin" in p.lignes[0]).toBe(false);
    expect("paliers" in p.lignes[0]).toBe(false);
    expect("precommande" in p.lignes[0]).toBe(false);
  });

  test("le panier d'origine n'est jamais modifié", () => {
    const origine = panier(ligne({ quantite: 2, quantiteMin: 2 }));
    const copie = structuredClone(origine);
    ajouteLigne(origine, nouvelle({ quantite: 1 }), 10);
    ajouteLigne(origine, nouvelle({ varianteId: "autre" }), 10);
    expect(origine).toEqual(copie);
  });
});

describe("retireLigne — retirer une ligne entière", () => {
  test("seule la ligne de cette variante part", () => {
    const p = retireLigne(panier(ligne({ varianteId: "a" }), ligne({ varianteId: "b" })), "a");
    expect(p.lignes.map((l) => l.varianteId)).toEqual(["b"]);
    expect(p.majLe).toBe(MAINTENANT);
  });

  test("retirer une variante absente ne change rien aux lignes", () => {
    const p = retireLigne(panier(ligne()), "inconnue");
    expect(p.lignes).toHaveLength(1);
  });
});

describe("changeQuantite — la quantité d'une ligne", () => {
  test("la quantité de la ligne visée change, les autres non", () => {
    const p = changeQuantite(panier(ligne({ varianteId: "a" }), ligne({ varianteId: "b", quantite: 4 })), "a", 3, 10);
    expect(p.lignes.map((l) => [l.varianteId, l.quantite])).toEqual([["a", 3], ["b", 4]]);
  });

  test("décrémenter jusqu'à zéro retire la ligne ; une quantité négative aussi", () => {
    expect(changeQuantite(panier(ligne()), "v-cabine-noir", 0, 10).lignes).toEqual([]);
    expect(changeQuantite(panier(ligne()), "v-cabine-noir", -2, 10).lignes).toEqual([]);
  });

  test("bornée au stock, mais jamais à zéro tant que la ligne reste", () => {
    expect(changeQuantite(panier(ligne()), "v-cabine-noir", 9, 4).lignes[0].quantite).toBe(4);
    expect(changeQuantite(panier(ligne()), "v-cabine-noir", 9, 0).lignes[0].quantite).toBe(1);
  });

  test("le minimum n'est pas imposé ici (le tunnel le signale)", () => {
    expect(changeQuantite(panier(ligne({ quantite: 6, quantiteMin: 6 })), "v-cabine-noir", 2, 50).lignes[0].quantite).toBe(2);
  });
});

describe("totalLigne / totalMillimes — copie d'affichage du total", () => {
  test("le total d'une ligne sans palier est quantité × prix vu à l'ajout", () => {
    expect(totalLigne({ prixMillimesAjout: 189_000, quantite: 2 }).total).toBe(378_000);
  });

  test("le total d'une ligne applique ses prix par quantité", () => {
    expect(totalLigne({ prixMillimesAjout: 59_000, quantite: 3, paliers: [{ quantite: 3, prixMillimes: 147_000 }] }).total).toBe(147_000);
  });

  test("le total du panier additionne les lignes, paliers appliqués", () => {
    const p = panier(
      ligne({ varianteId: "a", quantite: 2, prixMillimesAjout: 189_000 }),
      ligne({ varianteId: "b", quantite: 3, prixMillimesAjout: 59_000, paliers: [{ quantite: 3, prixMillimes: 147_000 }] }),
    );
    expect(totalMillimes(p)).toBe(378_000 + 147_000);
  });

  test("un panier vide coûte zéro", () => {
    expect(totalMillimes(PANIER_VIDE)).toBe(0);
  });
});
