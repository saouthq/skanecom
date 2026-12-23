import { describe, expect, test } from "bun:test";
import { libelleLieuPossible, ouPrendre, sommePrises, type Prise } from "@/lib/gestion/lieux";

/* D'où part une commande, et où prendre ses pièces (…_lieu_des_commandes). */

const p = (lieu: string, quantite: number, ici = false): Prise => ({ lieu, quantite, ici });

describe("le lieu des commandes", () => {
  test("où prendre : rien à un seul lieu, le nom seul si tout y est, sinon combien dans chacun", () => {
    expect(ouPrendre(null)).toBeNull();
    expect(ouPrendre(undefined)).toBeNull();
    expect(ouPrendre([])).toBeNull();
    expect(ouPrendre([p("Gabès", 5, true)])).toBe("Gabès");
    expect(ouPrendre([p("Gabès", 3, true), p("Dépôt", 2)])).toBe("Gabès (3), Dépôt (2)");
  });
  test("ce qu'un lieu a de la commande", () => {
    const l = (articles: number, complets: number) => libelleLieuPossible({ id: "g", nom: "Gabès", articles, complets });
    expect(l(0, 0)).toBe("Gabès");
    expect(l(3, 3)).toBe("Gabès · tout y est");
    expect(l(3, 0)).toBe("Gabès · aucun article complet");
    expect(l(3, 1)).toBe("Gabès · 1 article sur 3");
    expect(l(3, 2)).toBe("Gabès · 2 articles sur 3");
  });
  test("la liste de préparation additionne les colis, lieu par lieu", () => {
    const a = [p("Gabès", 2, true)];
    expect(sommePrises([a, null, [p("Gabès", 1, true), p("Dépôt", 4)], undefined])).toEqual([p("Gabès", 3, true), p("Dépôt", 4)]);
    expect(a[0].quantite).toBe(2);
  });
});
