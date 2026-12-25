import { describe, expect, test } from "bun:test";
import { ditMoisCorrige, ditMoisDeLivraison, jourSeul, moisFini } from "@/lib/gestion/livree-le";

// « Livrée le » (…_livree_le ; alpha, Mourad N088).
describe("le jour de la livraison", () => {
  const LE = "2027-02-01";

  test("un mois fini se reconnaît ; le mois en cours et une date à moitié tapée, non", () => {
    expect(moisFini("2027-01-30", LE)).toBe("janvier 2027");
    expect(moisFini("2027-02-01", LE)).toBeNull();
    expect(moisFini("0002-01-30", LE)).toBeNull();
    expect(moisFini("", LE)).toBeNull();
  });

  test("livrée le 30 janvier, notée le 1er février : la phrase dit où la vente comptera", () => {
    expect(ditMoisDeLivraison("2027-01-30", LE)).toBe("Janvier 2027 est fini : cette vente y comptera, avec sa TVA et sa marge. Si votre comptable a déjà ce mois, prévenez-le.");
    expect(ditMoisDeLivraison("2027-01-30", LE, 3)).toContain("ces ventes y compteront, avec leur TVA et leur marge");
    expect(ditMoisDeLivraison(LE, LE)).toBeNull();
  });

  test("corrigée : la vente quitte un mois pour un autre, ou change seulement de jour", () => {
    expect(ditMoisCorrige("2027-02-01", "2027-01-30", LE)).toBe("La vente passe de février 2027 à janvier 2027, avec sa TVA et sa marge. Janvier 2027 est fini, et ses chiffres changent. Si votre comptable a déjà ce mois, prévenez-le.");
    expect(ditMoisCorrige("2027-01-30", "2027-02-01", LE)).toContain("La vente passe de janvier 2027 à février 2027");
    expect(ditMoisCorrige("2027-01-30", "2027-01-28", LE)).toBeNull();
    expect(ditMoisCorrige("2026-12-31", "2027-01-02", "2027-02-01")).toContain("Ces deux mois sont finis");
    expect(ditMoisCorrige("2027-01-30", "", LE)).toBeNull();
  });

  test("notée après coup, l'heure n'est pas connue : le jour seul", () => {
    const maintenant = new Date("2027-02-01T09:00:00Z");
    expect(jourSeul("2027-01-30T11:00:00Z", "2027-01-29T08:00:00Z", maintenant)).toBe("le 30 janvier"); // midi à Tunis
    expect(jourSeul("2027-01-30T14:12:03Z", "2027-01-30T14:12:03Z", maintenant)).toBe("le 30 janvier"); // l'heure du départ
    expect(jourSeul("2027-02-01T08:15:00Z", "2027-01-29T08:00:00Z", maintenant)).toBeNull();
    expect(jourSeul("2027-02-01T08:15:00Z", null, maintenant)).toBeNull();
  });
});
