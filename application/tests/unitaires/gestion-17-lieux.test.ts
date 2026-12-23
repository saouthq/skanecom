import { describe, expect, test } from "bun:test";
import { libelleLieuPossible, lieuDemande, ouPrendre, sommePrises, type Prise } from "@/lib/gestion/lieux";
import { sansLieu, type ParLieu } from "@/lib/gestion/tableau";
import { versCsv } from "@/lib/gestion/export";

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

describe("voir par magasin", () => {
  test("le lieu de l'adresse : un identifiant, sinon tous", () => {
    expect(lieuDemande("b4a91a3e-28c2-4b8f-8f39-1c1b1a7e5a10")).toBe("b4a91a3e-28c2-4b8f-8f39-1c1b1a7e5a10");
    for (const x of [undefined, "", "gabes", "1 or 1=1"]) expect(lieuDemande(x)).toBeNull();
  });
  test("les commandes d'avant les lieux se comptent à part", () => {
    const l = (recues: number) => ({ id: "x", nom: "X", recues, livrees: 0, retraits: 0, comptoir: 0, encaisse_millimes: 0 }) as ParLieu;
    expect(sansLieu(7, [l(3), l(3)])).toBe(1);
    expect(sansLieu(6, [l(3), l(3)])).toBe(0);
    expect(sansLieu(undefined, [l(3)])).toBe(0);
  });
  test("les exports ont leur colonne « Lieu » quand la base la donne, jamais sinon", () => {
    const tete = (quoi: string, lignes: Record<string, unknown>[]) => versCsv(quoi, lignes).split("\r\n");
    expect(tete("commandes", [{ numero: "QS-1", lieu: "Magasin Gabès" }, { numero: "QS-2", lieu: null }]).map((x) => x.split(";").at(-1))).toEqual(["Lieu", "Magasin Gabès", "", ""]);
    expect(tete("stock", [{ reference: "FC-4", lieu: "Magasin Gabès" }])[0]).toContain(";Stock après;Lieu;Commande;");
    expect(tete("stock", [{ reference: "FC-4", lieu: null }])[0]).toContain(";Stock après;Commande;");
    expect(tete("commandes", [{ numero: "QS-1" }])[0]).not.toContain("Lieu");
  });
});
