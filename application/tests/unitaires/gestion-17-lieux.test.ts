import { describe, expect, test } from "bun:test";
import { departDeLaFiche, direDepart, libelleDepart, libelleLieuPossible, lieuDemande, ouPrendre, sommePrises, type Prise } from "@/lib/gestion/lieux";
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

/* Le lieu qui a tout, proposé et expliqué ; la question quand personne n'a tout (alpha, Mourad N094 ; test 393). */
describe("d'où part une livraison", () => {
  const lieux = (...m: number[]) => ["Magasin Sfax", "Magasin Gabès", "Dépôt"].map((nom, i) => ({ id: nom[8] ?? "d", nom, manquent: m[i] }));
  const S = "S", G = "G";
  test("Sfax a tout, Gabès qui dessert Zarzis n'a rien : Sfax, et on dit pourquoi", () => {
    expect(direDepart({ lieu: S, dessert: G, habituel: G }, lieux(0, 105, 40), "")).toEqual({ valeur: S, demande: false, phrase: "Magasin Sfax a tout. Magasin Gabès, qui dessert ce gouvernorat, n'a pas tout." });
  });
  test("celui du gouvernorat a tout, ou personne ne dessert : rien à expliquer", () => {
    expect(direDepart({ lieu: G, dessert: G, habituel: G }, lieux(0, 0, 0), "").phrase).toBe("Magasin Gabès a tout.");
    expect(direDepart({ lieu: S, dessert: null, habituel: S }, lieux(0, 1, 0), "").phrase).toBe("Magasin Sfax a tout.");
  });
  test("personne n'a tout : la question, sans réponse d'office ; puis le choix, et ce qu'il coûte", () => {
    const p = { lieu: null, dessert: G, habituel: G };
    expect(direDepart(p, lieux(2, 1, 3), "")).toEqual({ valeur: "", demande: true, phrase: "Aucun lieu n'a tout. D'où part-elle ? Ce qui manque s'y fera envoyer." });
    expect(direDepart(p, lieux(2, 1, 3), G)).toEqual({ valeur: G, demande: false, phrase: "Magasin Gabès n'a pas tout : 1 article à y faire venir." });
    expect(direDepart(p, lieux(2, 1, 3), S).phrase).toBe("Magasin Sfax n'a pas tout : 2 articles à y faire venir.");
  });
  test("les choix disent ce qu'il manque à chacun", () => {
    expect(lieux(0, 1, 40).map(libelleDepart)).toEqual(["Magasin Sfax · tout y est", "Magasin Gabès · il y manque 1 article", "Dépôt · il y manque 40 articles"]);
  });

  const possibles = (...c: number[]) => ["Magasin Sfax", "Magasin Gabès", "Dépôt"].map((nom, i) => ({ id: nom[8] ?? "d", nom, articles: 3, complets: c[i] }));
  test("la fiche : le mieux placé est proposé d'un geste, celui du gouvernorat d'abord", () => {
    expect(departDeLaFiche({ id: G, nom: "Magasin Gabès", dessert: G }, possibles(3, 0, 3))).toEqual({ phrase: "Magasin Gabès n'a pas tout, Magasin Sfax si.", proposer: { id: S, nom: "Magasin Sfax" } });
    expect(departDeLaFiche({ id: S, nom: "Magasin Sfax", dessert: G }, possibles(2, 3, 3))?.proposer?.id).toBe(G);
  });
  test("la fiche : elle est bien partie de là, et on dit pourquoi ; ou il n'y a rien à dire", () => {
    expect(departDeLaFiche({ id: S, nom: "Magasin Sfax", dessert: G }, possibles(3, 1, 0))).toEqual({ phrase: "Magasin Sfax a tout. Magasin Gabès, qui dessert ce gouvernorat, n'a pas tout.", proposer: null });
    expect(departDeLaFiche({ id: S, nom: "Magasin Sfax", dessert: null }, possibles(3, 1, 0))).toBeNull();
    expect(departDeLaFiche({ id: "ailleurs", nom: "Fermé" }, possibles(3, 1, 0))).toBeNull();
    expect(departDeLaFiche({ id: S, nom: "Magasin Sfax" }, possibles(3).slice(0, 1))).toBeNull();
  });
  test("la fiche : personne n'a tout, la question est posée", () => {
    expect(departDeLaFiche({ id: G, nom: "Magasin Gabès", dessert: G }, possibles(1, 2, 0))).toEqual({ phrase: "Aucun lieu n'a tout. Gardez celui-ci, ou choisissez d'où elle part : ce qui manque s'y fera envoyer.", proposer: null });
  });
});
