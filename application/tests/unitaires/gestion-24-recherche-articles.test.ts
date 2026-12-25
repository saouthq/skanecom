import { describe, expect, test } from "bun:test";
import { chercheVersions, motsCherches, produitTrouve, seLit } from "@/lib/gestion/recherche-articles";

/* Une seule recherche d'articles dans le backoffice (alpha, Mourad N090) : « Modifier les articles » et
   « Échanger » ne trouvaient pas « ampoule E27 », les mots devaient se suivre dans le nom. */

const v = (id: string, sku: string, libelle: string | null = null) => ({ id, sku, libelle, stock: 3 });
const RAYON = [
  { nom: "Ampoule LED 9 W, culot à vis E27", marque: "Philips", variantes: [v("a27", "K391-27")] },
  { nom: "Ampoule LED 9 W, culot B22", marque: "Philips", variantes: [v("a22", "K391-22")] },
  { nom: "Gant de maçon", marque: null, variantes: [v("gl", "G391-L", "Large"), v("gp", "G391-P", "Petit")] },
  { nom: "Œillets de bâche", variantes: [] },
];
const trouve = (q: string, duCode: string | null = null, max = 6) => chercheVersions(RAYON, q, { duCode, max }).map((t) => t.declinaison.id);

describe("chercher une version", () => {
  test("les mots n'ont pas à se suivre", () => {
    expect(trouve("ampoule E27")).toEqual(["a27"]);
    expect(trouve("ampoule 9 W E27")).toEqual(["a27"]);
    expect(trouve("E27 ampoules")).toEqual(["a27"]);
  });
  test("la marque, la référence et la version se croisent avec le nom", () => {
    expect(trouve("philips b22")).toEqual(["a22"]);
    expect(trouve("ampoule k391-22")).toEqual(["a22"]);
    expect(trouve("GANT large")).toEqual(["gl"]);
    expect(trouve("macon")).toEqual(["gl", "gp"]);
  });
  test("un mot qui n'y est pas : rien ; rien de tapé : rien", () => {
    expect(trouve("ampoule E14")).toEqual([]);
    expect(trouve("   ")).toEqual([]);
  });
  test("l'article du code-barres, en tête et une seule fois, même loin dans le catalogue", () => {
    expect(trouve("ampoule", "gp")).toEqual(["gp", "a27", "a22"]);
    expect(trouve("ampoule", "a22")).toEqual(["a22", "a27"]);
    expect(trouve("ampoule", "gp", 1)).toEqual(["gp"]);
    expect(trouve("ampoule", null, 1)).toEqual(["a27"]);
  });
});

test("les mots : sans accents, le pluriel laissé de côté, comme dans la base", () => {
  expect(motsCherches("  Œillets  d’acier ")).toEqual(["oeillet", "d'acier"]);
  expect(motsCherches("vis")).toEqual(["vis"]);
  expect(seLit([], "n'importe quoi")).toBe(true);
  expect(seLit(["a"], null, undefined, "")).toBe(false);
});

test("une liste de produits : une version suffit, et un produit sans version se cherche par son nom", () => {
  expect(RAYON.filter((p) => produitTrouve(motsCherches("gant petit"), p)).map((p) => p.nom)).toEqual(["Gant de maçon"]);
  expect(RAYON.filter((p) => produitTrouve(motsCherches("oeillet"), p)).map((p) => p.nom)).toEqual(["Œillets de bâche"]);
  // « large » et « petit » ne sont pas la même version.
  expect(produitTrouve(motsCherches("gant large petit"), RAYON[2])).toBe(false);
});
