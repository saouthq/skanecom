import { describe, expect, test } from "bun:test";
import { AVIS_FILTRABLES_DES, FILTRES_AVIS, PAGE_AVIS, avisDeLaLigne, noteLisible, nomPublic } from "@/lib/avis-communs";

describe("noteLisible — la note moyenne à la française", () => {
  test("une moyenne de 4.6 s'écrit « 4,6 »", () => {
    expect(noteLisible(4.6)).toBe("4,6");
  });

  test("une note entière garde sa décimale : 4 s'écrit « 4,0 »", () => {
    expect(noteLisible(4)).toBe("4,0");
    expect(noteLisible(5)).toBe("5,0");
    expect(noteLisible(1)).toBe("1,0");
  });

  test("la virgule remplace le point, jamais de point dans la note", () => {
    for (const n of [1.2, 2.5, 3.8, 4.9]) expect(noteLisible(n)).not.toContain(".");
  });

  test("une note à deux décimales est ramenée à une seule : 4.26 s'écrit « 4,3 »", () => {
    expect(noteLisible(4.26)).toBe("4,3");
    expect(noteLisible(3.04)).toBe("3,0");
  });

  test("zéro s'écrit « 0,0 » (une liste sans moyenne qui retombe sur 0)", () => {
    expect(noteLisible(0)).toBe("0,0");
  });
});

describe("les filtres et la pagination des avis", () => {
  test("les filtres vont de « tous » aux photos, puis de 5 à 1 étoile", () => {
    expect([...FILTRES_AVIS]).toEqual(["tous", "photos", "5", "4", "3", "2", "1"]);
  });

  test("chaque note de 1 à 5 a son filtre, une seule fois", () => {
    for (const n of ["1", "2", "3", "4", "5"]) expect(FILTRES_AVIS.filter((f) => f === n)).toHaveLength(1);
  });

  test("une page d'avis en compte dix", () => {
    expect(PAGE_AVIS).toBe(10);
  });

  test("les filtres n'apparaissent qu'à partir de quatre avis, moins qu'une page", () => {
    expect(AVIS_FILTRABLES_DES).toBe(4);
    expect(AVIS_FILTRABLES_DES).toBeLessThan(PAGE_AVIS);
  });
});

describe("un client, un avis par article (bêta, Hajer H017)", () => {
  const avis = [{ ligne_id: "a", lignes: ["a", "b"], note: 4 }, { ligne_id: "b", note: 5 }];
  test("l'avis de la ligne d'abord, sinon celui du même article dans une autre commande", () => {
    expect(avisDeLaLigne(avis, "b")?.note).toBe(5);
    expect(avisDeLaLigne(avis.slice(0, 1), "b")?.note).toBe(4);
    expect(avisDeLaLigne(avis, "c")).toBeUndefined();
  });
  test("le nom sous lequel il paraît, comme la base l'écrit", () => {
    expect(["Amel Ben Salah", "  Hédi  ", "", "hajer mansour"].map(nomPublic)).toEqual(["Amel B.", "Hédi", "Client", "hajer M."]);
  });
});
