import { describe, expect, test } from "bun:test";
import { VIDES, manqueDe, manquesLus } from "@/lib/panier-manques";

const ligne = (quantite: number, varianteId = "v1") => ({ varianteId, quantite });

describe("manqueDe — ce que le panier dit d'une ligne (N001 : 999 valises sans broncher)", () => {
  const lus = manquesLus([ligne(999), ligne(2, "v2"), ligne(50, "v3")], [{ variante_id: "v1", reste: 8 }, { variante_id: "v3", reste: null }]);

  test("elle dépasse : ce qui reste ; ramenée à ce nombre, elle se tait aussitôt", () => {
    expect(manqueDe(ligne(999), lus)).toEqual({ variante_id: "v1", reste: 8 });
    expect(manqueDe(ligne(9), lus)?.reste).toBe(8);
    expect(manqueDe(ligne(8), lus)).toBeNull();
  });

  test("assez de stock, ou rien de lu : rien à dire", () => {
    expect(manqueDe(ligne(2, "v2"), lus)).toBeNull();
    expect(manqueDe(ligne(999), VIDES)).toBeNull();
  });

  test("sans nombre : tant que la quantité refusée n'a pas baissé", () => {
    expect(manqueDe(ligne(50, "v3"), lus)).toEqual({ variante_id: "v3", reste: null });
    expect(manqueDe(ligne(49, "v3"), lus)).toBeNull();
    expect(manqueDe(ligne(1, "v4"), manquesLus([], [{ variante_id: "v4", reste: null }]))?.reste).toBeNull();
  });
});
