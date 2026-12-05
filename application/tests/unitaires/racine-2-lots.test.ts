import { describe, expect, test } from "bun:test";
import { appliqueLots, lotsEntames, seuleDeclinaison, type DeclinaisonLot, type Lot, type ProduitLot } from "@/lib/lots";
import type { LignePanier } from "@/lib/panier-contrat";

let n = 0;
const ligne = (produitSlug: string, prixMillimesAjout: number, quantite = 1, extra: Partial<LignePanier> = {}): LignePanier => ({
  varianteId: `v${++n}`,
  produitSlug,
  sku: `SKU-${n}`,
  libelle: produitSlug,
  quantite,
  prixMillimesAjout,
  ajouteLe: "2026-10-01T10:00:00.000Z",
  ...extra,
});
const produit = (slug: string, variantes: DeclinaisonLot[] = []): ProduitLot => ({ id: `p-${slug}`, slug, nom: slug, image: null, prix_min_millimes: 0, variantes });
const lot = (id: string, slugs: string[], prix: number): Lot => ({ id, nom: `Pack ${id}`, accroche: null, prix_millimes: prix, valeur_millimes: 0, produits: slugs.map((s) => produit(s)) });
const declinaison = (x: Partial<DeclinaisonLot>): DeclinaisonLot => ({ id: "d", sku: "S", prix_millimes: 1000, stock: 5, quantite_min: null, image: null, libelle: null, ...x });

// « la chemise et les mocassins, 359 DT au lieu de 408 »
const chemiseMocassins = lot("cm", ["chemise", "mocassins"], 359_000);

describe("appliqueLots : les packs que le panier réunit", () => {
  test("la chemise et les mocassins : 408 DT achetés un à un, 359 DT en pack, 49 DT d'économie", () => {
    const r = appliqueLots([ligne("chemise", 129_000), ligne("mocassins", 279_000)], [chemiseMocassins]);
    expect(r).toEqual({ lots: [{ id: "cm", nom: "Pack cm", fois: 1, economieMillimes: 49_000 }], economieMillimes: 49_000 });
  });
  test("le pack s'applique autant de fois que le panier le réunit", () => {
    const r = appliqueLots([ligne("chemise", 129_000, 2), ligne("mocassins", 279_000, 3)], [chemiseMocassins]);
    expect(r.lots[0].fois).toBe(2);
    expect(r.economieMillimes).toBe(98_000);
  });
  test("pour chaque produit, la déclinaison la moins chère d'abord", () => {
    const r = appliqueLots([ligne("chemise", 150_000), ligne("chemise", 120_000), ligne("mocassins", 279_000)], [chemiseMocassins]);
    // 120 + 279 = 399 → 40 DT d'économie (et non 150 + 279 = 429 → 70).
    expect(r.economieMillimes).toBe(40_000);
    expect(r.lots[0].fois).toBe(1);
  });
  test("un produit du pack manque : rien", () => {
    expect(appliqueLots([ligne("chemise", 129_000, 3)], [chemiseMocassins])).toEqual({ lots: [], economieMillimes: 0 });
  });
  test("un pack qui ne fait pas payer moins ne s'applique pas", () => {
    const cher = lot("cher", ["chemise", "mocassins"], 500_000);
    expect(appliqueLots([ligne("chemise", 129_000), ligne("mocassins", 279_000)], [cher])).toEqual({ lots: [], economieMillimes: 0 });
    const egal = lot("egal", ["chemise", "mocassins"], 408_000);
    expect(appliqueLots([ligne("chemise", 129_000), ligne("mocassins", 279_000)], [egal]).lots).toEqual([]);
  });
  test("comme la base : une réunion qui ne fait rien gagner consomme quand même ses pièces, la suivante peut compter", () => {
    // Pack à 200 : 50 + 100 = 150 (rien gagné), puis 150 + 100 = 250 (50 gagnés).
    const r = appliqueLots([ligne("chemise", 50_000), ligne("chemise", 150_000), ligne("mocassins", 100_000, 2)], [lot("p", ["chemise", "mocassins"], 200_000)]);
    expect(r).toEqual({ lots: [{ id: "p", nom: "Pack p", fois: 1, economieMillimes: 50_000 }], economieMillimes: 50_000 });
  });
  test("jamais sur une ligne au prix par quantité (palier appliqué)", () => {
    const paliers = [{ quantite: 2, prixMillimes: 200_000 }];
    const r = appliqueLots([ligne("chemise", 129_000, 2, { paliers }), ligne("mocassins", 279_000)], [chemiseMocassins]);
    expect(r.lots).toEqual([]);
  });
  test("une ligne avec des paliers qu'elle n'atteint pas reste éligible", () => {
    const paliers = [{ quantite: 3, prixMillimes: 300_000 }];
    const r = appliqueLots([ligne("chemise", 129_000, 1, { paliers }), ligne("mocassins", 279_000)], [chemiseMocassins]);
    expect(r.economieMillimes).toBe(49_000);
  });
  test("un « pack » d'un seul produit est ignoré", () => {
    expect(appliqueLots([ligne("chemise", 129_000, 4)], [lot("seul", ["chemise"], 10_000)]).lots).toEqual([]);
  });
  test("un pack de deux fois le même produit prend deux pièces", () => {
    const duo = lot("duo", ["chemise", "chemise"], 200_000);
    const r = appliqueLots([ligne("chemise", 129_000, 5)], [duo]);
    expect(r.lots[0]).toMatchObject({ fois: 2, economieMillimes: 2 * 58_000 });
  });
  test("deux packs se disputent les pièces : le premier servi d'abord, sans compter deux fois une pièce", () => {
    const autre = lot("cc", ["chemise", "ceinture"], 150_000);
    const lignes = [ligne("chemise", 129_000), ligne("mocassins", 279_000), ligne("ceinture", 40_000)];
    const r = appliqueLots(lignes, [chemiseMocassins, autre]);
    expect(r.lots.map((l) => l.id)).toEqual(["cm"]);
    expect(r.economieMillimes).toBe(49_000);
    const inverse = appliqueLots(lignes, [autre, chemiseMocassins]);
    expect(inverse.lots.map((l) => l.id)).toEqual(["cc"]);
    expect(inverse.economieMillimes).toBe(19_000);
  });
  test("deux packs sur des pièces distinctes s'additionnent", () => {
    const autre = lot("cc", ["ceinture", "chaussettes"], 50_000);
    const r = appliqueLots(
      [ligne("chemise", 129_000), ligne("mocassins", 279_000), ligne("ceinture", 40_000), ligne("chaussettes", 20_000)],
      [chemiseMocassins, autre],
    );
    expect(r.economieMillimes).toBe(49_000 + 10_000);
    expect(r.lots).toHaveLength(2);
  });
  test("un panier vide ou sans pack : rien", () => {
    expect(appliqueLots([], [chemiseMocassins])).toEqual({ lots: [], economieMillimes: 0 });
    expect(appliqueLots([ligne("chemise", 1)], [])).toEqual({ lots: [], economieMillimes: 0 });
  });
  test("les lignes du panier ne sont pas modifiées", () => {
    const lignes = [ligne("chemise", 129_000, 2), ligne("mocassins", 279_000, 2)];
    const avant = structuredClone(lignes);
    appliqueLots(lignes, [chemiseMocassins]);
    expect(lignes).toEqual(avant);
  });
});

describe("lotsEntames : ce qui manque pour réunir un pack", () => {
  test("le panier a la chemise : il manque les mocassins", () => {
    const r = lotsEntames([ligne("chemise", 129_000)], [chemiseMocassins]);
    expect(r).toHaveLength(1);
    expect(r[0].lot.id).toBe("cm");
    expect(r[0].manquent.map((p) => p.slug)).toEqual(["mocassins"]);
  });
  test("un pack complet n'est pas « entamé »", () => {
    expect(lotsEntames([ligne("chemise", 1), ligne("mocassins", 1)], [chemiseMocassins])).toEqual([]);
  });
  test("un pack dont le panier n'a rien n'est pas « entamé »", () => {
    expect(lotsEntames([ligne("pull", 1)], [chemiseMocassins])).toEqual([]);
    expect(lotsEntames([], [chemiseMocassins])).toEqual([]);
  });
  test("un pack de trois dont il manque deux pièces les cite dans l'ordre du pack", () => {
    const trio = lot("t", ["chemise", "mocassins", "ceinture"], 400_000);
    expect(lotsEntames([ligne("mocassins", 1)], [trio])[0].manquent.map((p) => p.slug)).toEqual(["chemise", "ceinture"]);
  });
});

describe("seuleDeclinaison : la déclinaison qu'on prend sans choisir", () => {
  test("une seule déclinaison, en stock : elle", () => {
    const d = declinaison({ id: "unique", stock: 3 });
    expect(seuleDeclinaison(produit("x", [d]))).toBe(d);
  });
  test("une seule déclinaison, épuisée : aucune", () => {
    expect(seuleDeclinaison(produit("x", [declinaison({ stock: 0 })]))).toBeNull();
    expect(seuleDeclinaison(produit("x", [declinaison({ stock: -2 })]))).toBeNull();
  });
  test("un stock sous le minimum de commande ne suffit pas", () => {
    expect(seuleDeclinaison(produit("x", [declinaison({ stock: 2, quantite_min: 3 })]))).toBeNull();
    const d = declinaison({ stock: 3, quantite_min: 3 });
    expect(seuleDeclinaison(produit("x", [d]))).toBe(d);
  });
  test("un minimum de 0 compte comme 1", () => {
    expect(seuleDeclinaison(produit("x", [declinaison({ stock: 0, quantite_min: 0 })]))).toBeNull();
  });
  test("plusieurs déclinaisons : il faut choisir, même si une seule est en stock", () => {
    expect(seuleDeclinaison(produit("x", [declinaison({ id: "a", stock: 3 }), declinaison({ id: "b", stock: 0 })]))).toBeNull();
    expect(seuleDeclinaison(produit("x", [declinaison({ id: "a" }), declinaison({ id: "b" })]))).toBeNull();
  });
  test("aucune déclinaison : aucune", () => {
    expect(seuleDeclinaison(produit("x", []))).toBeNull();
  });
});
