import { describe, expect, test } from "bun:test";
import { codePerdu, convenu, origineDuPrix, prixDeLaLigne, type LigneChiffree, type LigneConvenue } from "@/lib/gestion/prix-convenu";

/* Ce que l'écran dit des prix quand on modifie une commande (alpha, Nadia N103) : la robe commandée 68 pendant
   la promotion, 85 depuis ; le pull commandé 69,500, à 52 le 8 février. */

const LE_8 = new Date("2027-02-08T09:00:00Z");
const ROBE: LigneConvenue = {
  variante_id: "s", quantite: 1, total_ligne_millimes: 68000, jour_millimes: 85000, convenu_le: "2027-01-28T10:00:00Z",
  choix: [{ variante_id: "s", prix_millimes: 85000 }, { variante_id: "m", prix_millimes: 85000 }, { variante_id: "xl", prix_millimes: 95000 }, { variante_id: "xs", prix_millimes: 80000 }],
};
const PULL: LigneConvenue = { variante_id: "p", quantite: 1, total_ligne_millimes: 69500, jour_millimes: 52000, convenu_le: "2027-01-04T10:00:00Z", choix: [{ variante_id: "p", prix_millimes: 52000 }] };
const lit = (l: LigneConvenue, x: Partial<{ variante_id: string; quantite: number; prix: "convenu" | "jour" }> = {}) => prixDeLaLigne(l, { variante_id: l.variante_id, quantite: l.quantite, prix: "convenu", ...x }, LE_8);

describe("convenu — le jour du prix", () => {
  test("un autre jour, le premier du mois, aujourd'hui (à l'heure de Tunis)", () => {
    expect(convenu("2027-01-28T10:00:00Z", LE_8)).toBe("prix convenu le 28 janvier");
    expect(convenu("2027-01-31T23:30:00Z", LE_8)).toBe("prix convenu le 1er février");
    expect(convenu("2027-02-07T23:30:00Z", LE_8)).toBe("prix convenu aujourd'hui");
    expect(convenu("2020-01-02T10:00:00Z")).toBe("prix convenu le 2 janvier");
  });
});

describe("prixDeLaLigne — ce qui est commandé, ce qui se propose", () => {
  test("rien ne change : le prix convenu, et rien à choisir quand le prix du jour est plus haut", () => {
    expect(lit(ROBE)).toEqual({ dit: "68,000 TND, prix convenu le 28 janvier", offre: null });
    expect(lit(ROBE, { variante_id: "m" }).dit).toBe("68,000 TND, prix convenu le 28 janvier");
  });
  test("un prix du jour plus bas se propose", () => {
    expect(lit(PULL)).toEqual({ dit: "69,500 TND, prix convenu le 4 janvier", offre: "Donner le prix du jour, 52,000 TND" });
    expect(lit(PULL, { quantite: 2 }).offre).toBe("Donner le prix du jour, 52,000 TND la pièce");
  });
  test("une ou plusieurs pièces de plus : au prix convenu, ou au prix du jour", () => {
    expect(lit(ROBE, { quantite: 2 }).offre).toBe("La pièce en plus au prix du jour, 85,000 TND");
    expect(lit(ROBE, { quantite: 3 }).offre).toBe("Les 2 pièces en plus au prix du jour, 85,000 TND chacune");
    expect(lit({ ...ROBE, jour_millimes: 68000 }, { quantite: 3 }).offre).toBeNull();
  });
  test("une autre version : la différence entre les deux, dans les deux sens", () => {
    expect(lit(ROBE, { variante_id: "xl" })).toEqual({ dit: "68,000 TND, prix convenu le 28 janvier ; 10,000 TND de plus la pièce pour cette version", offre: null });
    expect(lit(ROBE, { variante_id: "xs" }).dit).toBe("68,000 TND, prix convenu le 28 janvier ; 5,000 TND de moins la pièce pour cette version");
  });
  test("plusieurs pièces sur la ligne ; une version que l'écran ne connaît plus", () => {
    expect(lit({ ...ROBE, quantite: 2, total_ligne_millimes: 136000, jour_millimes: 170000 }).dit).toBe("136,000 TND les 2, prix convenu le 28 janvier");
    expect(lit({ ...ROBE, choix: [] }, { variante_id: "m" })).toEqual({ dit: "68,000 TND, prix convenu le 28 janvier", offre: null });
    expect(lit({ ...ROBE, choix: ROBE.choix.slice(1) }, { variante_id: "m" }).dit).toBe("68,000 TND, prix convenu le 28 janvier");
  });
});

describe("origineDuPrix — le chiffrage, ligne par ligne", () => {
  const l: LigneChiffree = { produit: "Robe", libelle: "M", quantite: 1, prix_unitaire_millimes: 68000, total_ligne_millimes: 68000, prix: "convenu", convenu_le: "2027-01-28T10:00:00Z", lot: null, remise_lot_millimes: 0 };
  test("convenu, du jour, dans un pack", () => {
    expect(origineDuPrix(l, LE_8)).toBe("prix convenu le 28 janvier");
    expect(origineDuPrix({ ...l, prix: "jour", convenu_le: null })).toBe("prix du jour");
    expect(origineDuPrix({ ...l, lot: "Tenue", remise_lot_millimes: 8583 }, LE_8)).toBe("prix convenu le 28 janvier ; pack « Tenue », 8,583 TND de moins");
    expect(origineDuPrix({ ...l, remise_lot_millimes: 8583 }, LE_8)).toBe("prix convenu le 28 janvier ; pack, 8,583 TND de moins");
  });
});

test("codePerdu — le code qui ne s'applique plus", () => {
  expect(codePerdu({ code: "BIENVENUE", minimum_millimes: 60000 })).toBe("Le code BIENVENUE demande 60,000 TND d'articles : il ne s'applique plus à cette commande, et le client pourra s'en resservir.");
  expect(codePerdu({ code: null, minimum_millimes: 60000 })).toStartWith("Le code promo demande");
});
