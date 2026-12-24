import { describe, expect, test } from "bun:test";
import { compteDuRendu, deduitDe, direRendu, libelleRendre, modesDeRendre, plafondRendu, sortiDe, type PeutRendre } from "@/lib/gestion/rendre";
import { partsEchange } from "@/lib/rendu";

/* Ce qu'on peut rendre à qui règle plus tard : la même règle que la base (private.controle_rendu, test 334) : ce qu'il
   doit encore se déduit, le reste seul sort, et seulement de l'argent reçu. */

const clair = (s: string | undefined) => (s ?? "").replace(/[\u00a0\u202f]/g, " ");
const r = (x: Partial<PeutRendre> = {}): PeutRendre => ({ du_millimes: 0, regle_millimes: 0, par_avoir_millimes: 0, recu_millimes: 0, origine: null, ...x });
const TOUS = ["especes", "virement", "avoir"];
const COURTS = { especes: "En espèces", virement: "Par virement", avoir: "En avoir" };

describe("comment rendre", () => {
  test("payée à la livraison : tout se peut", () => expect(modesDeRendre(null, 57_000)).toEqual(TOUS as never));
  test("ce qu'il doit couvre la somme : on déduit", () => {
    expect(modesDeRendre(r({ du_millimes: 107_000 }), 57_000)).toEqual(["deduit"]);
    expect(modesDeRendre(r({ du_millimes: 57_000, regle_millimes: 50_000, recu_millimes: 50_000 }), 57_000)).toEqual(["deduit"]);
    // Rien de reçu : rien d'autre à proposer, même avant de connaître la somme.
    expect(modesDeRendre(r({ du_millimes: 107_000 }))).toEqual(["deduit"]);
  });
  test("elle dépasse ce qu'il doit : dites comment le reste est rendu", () => {
    const enPartie = r({ du_millimes: 27_000, regle_millimes: 80_000, recu_millimes: 80_000 });
    expect(modesDeRendre(enPartie, 107_000)).toEqual(TOUS as never);
    expect(modesDeRendre(enPartie)).toEqual(["deduit", "especes", "virement", "avoir"]);
    // Plus que ce qui est entré : la base refuse.
    expect(modesDeRendre(enPartie, 107_001)).toEqual([]);
  });
  test("la part réglée avec un avoir redevient un avoir", () => {
    const moitie = r({ du_millimes: 47_000, par_avoir_millimes: 60_000, recu_millimes: 60_000 });
    expect(modesDeRendre(moitie)).toEqual(["deduit", "avoir"]);
    expect(modesDeRendre(moitie, 57_000)).toEqual(["avoir"]);
    expect(modesDeRendre(moitie, 47_000)).toEqual(["deduit"]);
    expect(modesDeRendre(r({ par_avoir_millimes: 107_000, recu_millimes: 107_000 }), 107_000)).toEqual(["avoir"]);
  });
  test("réglée : de l'argent reçu, et une seule fois", () => {
    const reglee = r({ regle_millimes: 107_000, recu_millimes: 107_000 });
    expect(modesDeRendre(reglee, 107_000)).toEqual(TOUS as never);
    expect(modesDeRendre({ ...reglee, recu_millimes: 50_000 }, 57_000)).toEqual([]);
    expect(modesDeRendre({ ...reglee, recu_millimes: 0 })).toEqual([]);
  });
  test("la vente d'origine n'est pas réglée : on peut choisir, la phrase dit quoi y noter", () =>
    expect(modesDeRendre(r({ origine: { numero: "CMD-1", du_millimes: 107_000 } }), 50_000)).toEqual(TOUS as never));
  test("ce qu'on rend au plus : ce qu'il doit, et ce qu'il a donné", () => {
    expect(plafondRendu(null)).toBeNull();
    expect(plafondRendu(r({ du_millimes: 27_000, recu_millimes: 80_000 }))).toBe(107_000);
    expect(plafondRendu(r({ regle_millimes: 80_000, recu_millimes: 80_000 }))).toBe(80_000);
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
    expect(clair(compteDuRendu(r({ du_millimes: 107_000 }), 57_000)?.texte)).toBe("Il doit encore 107,000 TND sur cette commande : ces 57,000 TND s'en déduisent, il en devra 50,000 TND. Rien ne sort de la caisse.");
    expect(clair(compteDuRendu(r({ du_millimes: 57_000 }), 57_000, "CMD-9")?.texte)).toBe("Il doit encore 57,000 TND sur la commande CMD-9 : ces 57,000 TND s'en déduisent, il ne doit plus rien. Rien ne sort de la caisse.");
  });
  test("une part se déduit, le reste sort : 27 sur 107, il a donné 80", () => {
    const c = compteDuRendu(r({ du_millimes: 27_000, regle_millimes: 80_000, recu_millimes: 80_000 }), 107_000);
    expect(clair(c?.texte)).toBe("Il doit encore 27,000 TND sur cette commande : ils se déduisent, et vous lui rendez 80,000 TND.");
    expect(c?.refuse).toBe(false);
  });
  test("la somme n'est pas encore écrite", () =>
    expect(clair(compteDuRendu(r({ du_millimes: 27_000, recu_millimes: 80_000 }), 0)?.texte)).toBe("Il doit encore 27,000 TND sur cette commande : ce qui lui revient s'en déduit d'abord, vous lui rendez le reste."));
  test("plus que ce qui est entré : refusé, avec la somme possible", () => {
    const c = compteDuRendu(r({ du_millimes: 27_000, recu_millimes: 60_000 }), 107_000);
    expect(clair(c?.texte)).toBe("On ne rend que de l'argent reçu : 87,000 TND au plus, dont 27,000 TND déduits de ce qu'il doit.");
    expect(c).toMatchObject({ refuse: true, origine: null });
    expect(clair(compteDuRendu(r({ recu_millimes: 5_000 }), 10_000)?.texte)).toBe("On ne rend que de l'argent reçu : 5,000 TND au plus, le reste lui a déjà été rendu.");
    expect(compteDuRendu(r(), 10_000)?.texte).toBe("Tout ce qu'il avait payé lui a déjà été rendu.");
  });
  test("la pièce vient d'une vente jamais réglée : quoi y noter, et ce qui sort vraiment", () => {
    const c = compteDuRendu(r({ recu_millimes: 43_000, origine: { numero: "CMD-1", du_millimes: 107_000 } }), 150_000);
    expect(clair(c?.texte)).toBe("La commande d'origine, CMD-1, n'est pas encore réglée. Notez-y d'abord 107,000 TND de règlement, puis rendez-lui 150,000 TND ici : il n'en sort que 43,000 TND.");
    expect(c).toMatchObject({ refuse: true, origine: "CMD-1" });
    expect(clair(compteDuRendu(r({ origine: { numero: "CMD-1", du_millimes: 107_000 } }), 50_000)?.texte)).toContain("d'abord 50,000 TND de règlement, puis rendez-lui 50,000 TND ici : rien ne sort de la caisse.");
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
