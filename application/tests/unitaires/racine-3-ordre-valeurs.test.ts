import { describe, expect, test } from "bun:test";
import { ordreNaturel, tranches } from "@/lib/ordre-valeurs";

/* L'ordre où on lit les valeurs d'un filtre : les tailles de XS à XL, les
   mesures du plus petit au plus grand, les formats de bagage du sous-siège
   à la soute XL ; sinon, l'ordre de la base. */

const opts = (...valeurs: string[]) => valeurs.map((valeur, i) => ({ valeur, compte: i }));
const lues = (o: { valeur: string }[]) => o.map((x) => x.valeur);

describe("ordreNaturel — les tailles", () => {
  test("les tailles se rangent de XS à XL", () => {
    expect(lues(ordreNaturel(opts("L", "XS", "XL", "M", "S")))).toEqual(["XS", "S", "M", "L", "XL"]);
  });

  test("toute l'échelle, des tailles doubles comprises : XXS … 3XL", () => {
    const echelle = ["XXS", "XS", "XS/S", "S", "S/M", "M", "M/L", "L", "L/XL", "XL", "XXL", "3XL"];
    expect(lues(ordreNaturel(opts(...[...echelle].reverse())))).toEqual(echelle);
  });

  test("la casse et les espaces autour ne comptent pas, la valeur affichée reste celle de la base", () => {
    expect(lues(ordreNaturel(opts(" l", "m ", "Xs")))).toEqual(["Xs", "m ", " l"]);
  });

  test("chaque option garde ses autres champs (le compte)", () => {
    const o = ordreNaturel(opts("M", "S"));
    expect(o).toEqual([{ valeur: "S", compte: 1 }, { valeur: "M", compte: 0 }]);
  });

  test("la liste reçue n'est pas réordonnée en place", () => {
    const o = opts("L", "S");
    ordreNaturel(o);
    expect(lues(o)).toEqual(["L", "S"]);
  });

  test("« 2XL » (la même taille que XXL) se range avant « 3XL »", () => {
    expect(lues(ordreNaturel(opts("L", "XL", "2XL", "3XL")))).toEqual(["L", "XL", "2XL", "3XL"]);
    expect(lues(ordreNaturel(opts("4XL", "3XL", "2XL")))).toEqual(["2XL", "3XL", "4XL"]);
  });

  test("les X répétés et le chiffre sont deux écritures d'une même taille : XXS = 2XS, XXXL = 3XL", () => {
    expect(lues(ordreNaturel(opts("XXXL", "XS", "2XL", "3XS")))).toEqual(["3XS", "XS", "2XL", "XXXL"]);
    // Mêlées à des pointures, les tailles 2XL à 6XL restent des lettres : avant 46.
    expect(lues(ordreNaturel(opts("46", "5XL", "3XL", "2XL", "L")))).toEqual(["L", "2XL", "3XL", "5XL", "46"]);
  });
});

describe("ordreNaturel — les mesures", () => {
  test("les mesures se rangent du plus petit au plus grand : 4 mm, 6 mm, 10 mm", () => {
    expect(lues(ordreNaturel(opts("10 mm", "4 mm", "6 mm")))).toEqual(["4 mm", "6 mm", "10 mm"]);
  });

  test("la virgule décimale est lue : 1,5 L avant 2 L avant 10 L", () => {
    expect(lues(ordreNaturel(opts("10 L", "2 L", "1,5 L")))).toEqual(["1,5 L", "2 L", "10 L"]);
  });

  test("les pointures, demi-pointures comprises, dans l'ordre", () => {
    expect(lues(ordreNaturel(opts("40", "38,5", "39", "38")))).toEqual(["38", "38,5", "39", "40"]);
  });

  test("un rayon qui mêle lettres et chiffres : les lettres d'abord, puis les chiffres", () => {
    expect(lues(ordreNaturel(opts("48", "M", "46", "S", "L")))).toEqual(["S", "M", "L", "46", "48"]);
  });
});

describe("ordreNaturel — les formats de bagage", () => {
  test("du sous-siège à la soute XL", () => {
    expect(lues(ordreNaturel(opts("Soute L", "Cabine", "Sous-siège", "Soute XL", "Soute M", "Soute S")))).toEqual([
      "Sous-siège",
      "Cabine",
      "Soute S",
      "Soute M",
      "Soute L",
      "Soute XL",
    ]);
  });

  test("un format inconnu parmi les formats : l'ordre de la base est gardé", () => {
    const o = opts("Soute L", "Cabine", "Malle");
    expect(ordreNaturel(o)).toBe(o);
  });
});

describe("ordreNaturel — sinon, l'ordre de la base", () => {
  test("des couleurs restent dans l'ordre de la base (la même liste)", () => {
    const o = opts("Noir", "Bleu marine", "Gris");
    expect(ordreNaturel(o)).toBe(o);
  });

  test("une seule valeur sans ordre connu suffit à garder l'ordre de la base", () => {
    const o = opts("S", "M", "Unique");
    expect(ordreNaturel(o)).toBe(o);
  });

  test("une liste vide reste vide", () => {
    expect(ordreNaturel([])).toEqual([]);
  });
});

describe("tranches — une caractéristique chiffrée en trois ou quatre tranches", () => {
  const puissances = (n: number) => opts(...Array.from({ length: n }, (_, i) => String(500 + i * 100)));

  test("sept valeurs font trois tranches de nombres voisins (2, 3, 2)", () => {
    const t = tranches(puissances(7));
    expect(t.map((x) => x.options.length)).toEqual([2, 3, 2]);
    expect(t.map((x) => [x.de, x.a])).toEqual([[500, 600], [700, 900], [1000, 1100]]);
  });

  test("la première et la dernière tranche sont marquées (« Jusqu'à … », « … et plus »)", () => {
    const t = tranches(puissances(7));
    expect(t.map((x) => [x.premiere, x.derniere])).toEqual([[true, false], [false, false], [false, true]]);
  });

  test("douze valeurs font encore trois tranches, treize en font quatre", () => {
    expect(tranches(puissances(12))).toHaveLength(3);
    const t = tranches(puissances(13));
    expect(t).toHaveLength(4);
    expect(t.at(-1)!.derniere).toBe(true);
    expect(t[0].premiere).toBe(true);
  });

  test("toutes les valeurs sont dans une tranche, une seule fois, dans l'ordre", () => {
    for (const n of [7, 8, 9, 12, 13, 15, 20, 31]) {
      const o = puissances(n);
      expect(tranches(o).flatMap((x) => x.options)).toEqual(o);
    }
  });

  test("les bornes se lisent avec la virgule décimale", () => {
    const t = tranches(opts("1,5", "2", "2,5", "3", "3,5", "4", "4,5"));
    expect(t[0].de).toBe(1.5);
    expect(t.at(-1)!.a).toBe(4.5);
  });

  test("aucune valeur : aucune tranche", () => {
    expect(tranches([])).toEqual([]);
  });

  test("deux valeurs : deux tranches, la première et la dernière", () => {
    const t = tranches(opts("10", "20"));
    expect(t.map((x) => [x.de, x.premiere, x.derniere])).toEqual([[10, true, false], [20, false, true]]);
  });
});
