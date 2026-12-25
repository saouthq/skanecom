import { describe, expect, test } from "bun:test";
import { choixDeRendre, compteDuRendu, deduitDe, direRendu, libelleRendre, modesDeRendre, parAvoirDe, plafondRendu, sortiDe, toutEnAvoir, type PeutRendre } from "@/lib/gestion/rendre";
import { partsEchange } from "@/lib/rendu";

/* Ce qu'on peut rendre à qui règle plus tard : la même règle que la base (private.controle_rendu, test 334) : ce qu'il
   doit encore se déduit, le reste seul sort, et seulement de l'argent reçu. */

const clair = (s: string | undefined) => (s ?? "").replace(/[\u00a0\u202f]/g, " ");
// (sans rien dire de plus : tout ce qu'il doit est sur la commande que montre l'écran, et tout ce qui est entré est de l'argent)
const ICI = "CMD-2";
const r = (x: Partial<PeutRendre> = {}): PeutRendre => ({ du_millimes: 0, dettes: x.du_millimes ? [{ numero: ICI, du_millimes: x.du_millimes }] : [], recu_millimes: 0, argent_millimes: x.recu_millimes ?? 0, ...x });
const deux = (ici: number, avant: number, recu = 0) => r({ du_millimes: ici + avant, recu_millimes: recu, dettes: [...(ici ? [{ numero: ICI, du_millimes: ici }] : []), { numero: "CMD-1", du_millimes: avant }] });
const TOUS = ["especes", "virement", "avoir"];
const COURTS = { especes: "En espèces", virement: "Par virement", avoir: "En avoir" };

describe("comment rendre", () => {
  // Mourad N086 : son terminal sait rendre sur la carte, l'écran ne le proposait pas.
  test("payée par carte : sur la carte d'abord, jamais plus que ce qu'elle a payé", () => {
    const carte = r({ recu_millimes: 120_000, argent_millimes: 120_000, carte_millimes: 100_000, plafond_millimes: 120_000 });
    expect(modesDeRendre(carte, 100_000)).toEqual(["carte", "especes", "virement", "avoir"]);
    expect(modesDeRendre(carte)).toEqual(["carte", "especes", "virement", "avoir"]);
    expect(modesDeRendre(carte, 120_000)).toEqual(["especes", "virement", "avoir"]);
    expect(choixDeRendre(carte, 120_000)[0]).toBe("carte");
    // Moins d'un dinar : la carte sait, l'avoir non.
    expect(modesDeRendre(carte, 500)).toEqual(["carte", "especes", "virement"]);
    expect(direRendu({ montant_millimes: 100_000, mode: "carte" }).replace(/\u00a0|\u202f/g, " ")).toBe("100,000 TND rendus sur sa carte");
  });
  test("payée à la livraison : tout se peut", () => expect(modesDeRendre(null, 57_000)).toEqual(TOUS as never));
  test("ce qu'il doit couvre la somme : on déduit", () => {
    expect(modesDeRendre(r({ du_millimes: 107_000 }), 57_000)).toEqual(["deduit"]);
    expect(modesDeRendre(r({ du_millimes: 57_000, recu_millimes: 50_000 }), 57_000)).toEqual(["deduit"]);
    // Rien de reçu : rien d'autre à proposer, même avant de connaître la somme.
    expect(modesDeRendre(r({ du_millimes: 107_000 }))).toEqual(["deduit"]);
  });
  test("elle dépasse ce qu'il doit : dites comment le reste est rendu", () => {
    const enPartie = r({ du_millimes: 27_000, recu_millimes: 80_000 });
    expect(modesDeRendre(enPartie, 107_000)).toEqual(TOUS as never);
    expect(modesDeRendre(enPartie)).toEqual(["deduit", "especes", "virement", "avoir"]);
    // Plus que ce qui est entré : la base refuse.
    expect(modesDeRendre(enPartie, 107_001)).toEqual([]);
  });
  test("la part réglée avec un avoir redevient un avoir", () => {
    const moitie = r({ du_millimes: 47_000, recu_millimes: 60_000, argent_millimes: 0 });
    expect(modesDeRendre(moitie)).toEqual(["deduit", "avoir"]);
    expect(modesDeRendre(moitie, 57_000)).toEqual(["avoir"]);
    expect(modesDeRendre(moitie, 47_000)).toEqual(["deduit"]);
    expect(modesDeRendre(r({ recu_millimes: 107_000, argent_millimes: 0 }), 107_000)).toEqual(["avoir"]);
  });
  test("réglée : de l'argent reçu, et une seule fois", () => {
    const reglee = r({ recu_millimes: 107_000 });
    expect(modesDeRendre(reglee, 107_000)).toEqual(TOUS as never);
    expect(modesDeRendre({ ...reglee, recu_millimes: 50_000 }, 57_000)).toEqual([]);
    expect(modesDeRendre({ ...reglee, recu_millimes: 0 })).toEqual([]);
  });
  test("la vente d'origine n'est pas réglée : ce qu'il y doit se déduit aussi", () => {
    expect(modesDeRendre(deux(0, 107_000), 50_000)).toEqual(["deduit"]);
    expect(modesDeRendre(deux(43_000, 107_000), 150_000)).toEqual(["deduit"]);
    expect(modesDeRendre(deux(0, 47_000, 103_000), 150_000)).toEqual(TOUS as never);
  });
  test("moins d'un dinar à rendre : pas d'avoir, aucun code ne se ferait", () => {
    expect(modesDeRendre(r({ du_millimes: 106_500, recu_millimes: 500 }), 107_000)).toEqual(["especes", "virement"]);
    expect(modesDeRendre(r({ du_millimes: 106_500, recu_millimes: 500, argent_millimes: 0 }), 107_000)).toEqual(["especes", "virement"]);
    // Payée à la livraison, une pièce à 500 millimes : de même.
    expect(modesDeRendre(null, 500)).toEqual(["especes", "virement"]);
    expect(modesDeRendre(null, 0)).toEqual(TOUS as never);
  });
  test("un formulaire : tout ce qui pourra servir, et ce qui convient à la somme proposée", () => {
    const avoir = r({ du_millimes: 106_500, recu_millimes: 500, argent_millimes: 0 });
    expect(choixDeRendre(avoir, 107_000)).toEqual(["deduit", "avoir", "especes", "virement"]);
    // (à zéro aussi : la somme se tape ensuite, et la liste se grisait en entier — relecture du 24 décembre)
    expect(choixDeRendre(avoir, 0)).toEqual(["deduit", "avoir", "especes", "virement"]);
    expect(choixDeRendre(null, 57_000)).toEqual(TOUS as never);
    expect(choixDeRendre(r(), 57_000)).toEqual([]);
  });
  test("la part à rendre plutôt en avoir : celle de la vente d'origine compte aussi", () => {
    expect(parAvoirDe(null, 40_000)).toBe(40_000);
    expect(parAvoirDe(r({ recu_millimes: 107_000, argent_millimes: 67_000 }), 0)).toBe(40_000);
    expect(parAvoirDe(r({ recu_millimes: 67_000 }), 40_000)).toBe(0);
  });
  // Une vente réglée avec un avoir de 57, dont 500 millimes à rendre : aucun choix de la liste ne convenait.
  test("quelle que soit la somme permise, un choix au moins de la liste convient", () => {
    const cas = [r({ recu_millimes: 57_000, argent_millimes: 0 }), r({ recu_millimes: 57_000, argent_millimes: 20_000 }), r({ du_millimes: 27_000, recu_millimes: 80_000 }),
      r({ du_millimes: 27_000 }), r({ du_millimes: 6_500, recu_millimes: 500, argent_millimes: 0 })];
    for (const c of cas) for (const propose of [0, 500, 27_000]) for (let m = 100; m <= plafondRendu(c)!; m += 100) {
      const permis = modesDeRendre(c, m);
      expect(permis.length).toBeGreaterThan(0);
      for (const p of permis) expect(choixDeRendre(c, propose)).toContain(p);
    }
  });
  test("tout réglé avec un avoir : il redevient un avoir", () => {
    expect([null, r(), r({ recu_millimes: 57_000 }), r({ recu_millimes: 57_000, argent_millimes: 1_000 })].map(toutEnAvoir)).toEqual([false, false, false, false]);
    expect(toutEnAvoir(r({ recu_millimes: 57_000, argent_millimes: 0 }))).toBe(true);
  });
  test("ce qu'on rend au plus : ce qu'il doit, et ce qu'il a donné", () => {
    expect(plafondRendu(null)).toBeNull();
    expect(plafondRendu(r({ du_millimes: 27_000, recu_millimes: 80_000 }))).toBe(107_000);
    expect(plafondRendu(r({ recu_millimes: 80_000 }))).toBe(80_000);
    // La pièce d'un échange vaut 50, la vente d'origine en doit encore 107 : pas plus que 50 ici.
    expect(plafondRendu(r({ du_millimes: 107_000, plafond_millimes: 50_000 }))).toBe(50_000);
    expect(plafondRendu(r({ recu_millimes: 80_000, plafond_millimes: 107_000 }))).toBe(80_000);
  });
  test("tant qu'il doit, « en espèces » ne dit que le reste", () => {
    expect(libelleRendre(r({ du_millimes: 27_000 }), "especes", COURTS)).toBe("Déduit, et le reste en espèces");
    expect(libelleRendre(r({ du_millimes: 27_000 }), "deduit", COURTS)).toBe("Déduit de ce qu'il doit encore");
    expect(libelleRendre(null, "virement", COURTS)).toBe("Par virement");
  });
});

describe("ce que fera ce rendu, en clair", () => {
  test("rien à dire quand il ne doit rien", () => {
    expect(compteDuRendu(null, 57_000)).toBeNull();
    expect(compteDuRendu(r({ recu_millimes: 57_000 }), 57_000)).toBeNull();
  });
  test("tout se déduit : rien ne sort", () => {
    expect(clair(compteDuRendu(r({ du_millimes: 107_000 }), 57_000, ICI)?.texte)).toBe("Il doit encore 107,000 TND sur cette commande : ces 57,000 TND s'en déduisent, il en devra 50,000 TND. Rien ne sort de la caisse.");
    expect(clair(compteDuRendu(r({ du_millimes: 57_000 }), 57_000)?.texte)).toBe("Il doit encore 57,000 TND sur la commande CMD-2 : ces 57,000 TND s'en déduisent, il ne doit plus rien. Rien ne sort de la caisse.");
  });
  test("une part se déduit, le reste sort : 27 sur 107, il a donné 80", () => {
    const c = compteDuRendu(r({ du_millimes: 27_000, recu_millimes: 80_000 }), 107_000, ICI);
    expect(clair(c?.texte)).toBe("Il doit encore 27,000 TND sur cette commande : ils se déduisent, et vous lui rendez 80,000 TND.");
    expect(c?.refuse).toBe(false);
  });
  test("la somme n'est pas encore écrite", () =>
    expect(clair(compteDuRendu(r({ du_millimes: 27_000, recu_millimes: 80_000 }), 0, ICI)?.texte)).toBe("Il doit encore 27,000 TND sur cette commande : ce qui lui revient s'en déduit d'abord, vous lui rendez le reste."));
  test("plus que ce qui est entré : refusé, avec la somme possible", () => {
    const c = compteDuRendu(r({ du_millimes: 27_000, recu_millimes: 60_000 }), 107_000);
    expect(clair(c?.texte)).toBe("On ne rend que de l'argent reçu : 87,000 TND au plus, dont 27,000 TND déduits de ce qu'il doit.");
    expect(c?.refuse).toBe(true);
    expect(clair(compteDuRendu(r({ recu_millimes: 5_000 }), 10_000)?.texte)).toBe("On ne rend que de l'argent reçu : 5,000 TND au plus, le reste lui a déjà été rendu.");
    expect(compteDuRendu(r(), 10_000)?.texte).toBe("Tout ce qu'il avait payé lui a déjà été rendu.");
  });
  test("la pièce vient d'une vente pas encore réglée : ce qu'il y doit se déduit aussi, en un geste", () => {
    // Le tableau à 150 rapporté : 43 dus ici, 107 sur la vente d'origine, rien de reçu.
    expect(clair(compteDuRendu(deux(43_000, 107_000), 150_000, ICI)?.texte)).toBe("Il doit encore 43,000 TND sur cette commande et 107,000 TND sur la commande CMD-1 : ces 150,000 TND s'en déduisent, il ne doit plus rien. Rien ne sort de la caisse.");
    // 60 réglés sur 107, et les 43 : il a donné 103, ils lui reviennent.
    expect(compteDuRendu(deux(0, 47_000, 103_000), 150_000, ICI)).toMatchObject({ refuse: false });
    expect(clair(compteDuRendu(deux(0, 47_000, 103_000), 150_000, ICI)?.texte)).toBe("Il doit encore 47,000 TND sur la commande CMD-1 : ils se déduisent, et vous lui rendez 103,000 TND.");
    expect(clair(compteDuRendu(r({ du_millimes: 60, dettes: ["A", "B", "C"].map((numero) => ({ numero, du_millimes: 20 })) }), 60)?.texte)).toContain("0,020 TND sur la commande A, 0,020 TND sur la commande B et 0,020 TND sur la commande C : ");
  });
});

describe("un remboursement enregistré : la part déduite, la part rendue", () => {
  test("les trois formes", () => {
    const mixte = { montant_millimes: 107_000, deduit_millimes: 27_000, mode: "especes" };
    expect([deduitDe(mixte), sortiDe(mixte)]).toEqual([27_000, 80_000]);
    expect(clair(direRendu(mixte))).toBe("27,000 TND déduits de ce qu'il devait, 80,000 TND rendus en espèces");
    expect([deduitDe({ montant_millimes: 57_000, mode: "deduit" }), sortiDe({ montant_millimes: 57_000, mode: "deduit" })]).toEqual([57_000, 0]);
    expect(clair(direRendu({ montant_millimes: 57_000, mode: "deduit" }))).toBe("57,000 TND déduits de ce qu'il devait");
    expect(clair(direRendu({ montant_millimes: 57_000, mode: "avoir" }))).toBe("57,000 TND rendus en avoir");
  });
});

describe("un échange, du sous-total au total", () => {
  const c = (sous: number, frais: number, remise: number) => ({ sous_total_millimes: sous, frais_livraison_millimes: frais, remise_millimes: remise });
  test("pas un échange : rien ne change", () => expect(partsEchange(c(107_000, 8_000, 10_000), null)).toEqual({ livraison: 8_000, ancienne: 10_000, offert: 0 }));
  test("plus cher : l'ancienne pièce paie ce qu'elle valait", () => expect(partsEchange(c(150_000, 6_000, 107_000), 107_000)).toEqual({ livraison: 6_000, ancienne: 107_000, offert: 0 }));
  test("écart offert : l'ancienne pièce n'a pas tout payé", () => expect(partsEchange(c(150_000, 0, 150_000), 107_000)).toEqual({ livraison: 0, ancienne: 107_000, offert: 43_000 }));
  test("moins cher, livraison retenue sur l'écart : elle n'est pas offerte", () => expect(partsEchange(c(50_000, 0, 50_000), 56_000)).toEqual({ livraison: 6_000, ancienne: 56_000, offert: 0 }));
  test("l'écart ne suffit pas à payer la livraison : les deux morceaux", () => expect(partsEchange(c(105_000, 4_000, 105_000), 107_000)).toEqual({ livraison: 6_000, ancienne: 107_000, offert: 0 }));
});
