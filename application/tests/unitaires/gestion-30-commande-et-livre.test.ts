import { describe, expect, test } from "bun:test";
import { finieALHeure, partLivree } from "@/lib/gestion/promotions";

/* Ce qu'une promotion a vendu, commandé d'un côté et livré de l'autre ; et son heure de fin (alpha, Nadia N100 et N111). */

describe("commandé, livré", () => {
  test("une partie est livrée : combien, et pour quel montant", () => {
    expect(partLivree(8, 4)).toEqual({ texte: "dont 4 livrées", montant: true });
    expect(partLivree(3, 1)).toEqual({ texte: "dont 1 livrée", montant: true });
    expect(partLivree(4000, 3010).texte.replace(/[\u00a0\u202f]/g, " ")).toBe("dont 3 010 livrées");
  });

  test("rien, ou tout : pas de deuxième montant à lire", () => {
    expect(partLivree(2, 0)).toEqual({ texte: "pas encore livrées", montant: false });
    expect(partLivree(1, 0)).toEqual({ texte: "pas encore livrée", montant: false });
    expect(partLivree(5, 5)).toEqual({ texte: "toutes livrées", montant: false });
    expect(partLivree(1, 1)).toEqual({ texte: "livrée", montant: false });
  });
});

describe("la fin d'une opération", () => {
  const maintenant = new Date("2027-02-08T08:00:00Z");
  test("d'elle-même : l'heure promise, pas celle où la tâche est passée", () => {
    expect(finieALHeure({ d_office: true, dernier_jour: "2027-01-31" }, maintenant)).toBe("terminée d'elle-même le 31 janvier à minuit");
    expect(finieALHeure({ d_office: true, dernier_jour: "2026-12-31" }, maintenant)).toBe("terminée d'elle-même le 31 décembre 2026 à minuit");
  });
  test("à la main : c'est l'écran qui dit quand, et par qui", () => {
    expect(finieALHeure({ d_office: false, dernier_jour: "2027-01-31" }, maintenant)).toBeNull();
    expect(finieALHeure({ d_office: true, dernier_jour: null }, maintenant)).toBeNull();
  });
});
