import { describe, expect, test } from "bun:test";
import { nommeLeGeste } from "@/lib/gestion/historique";

// Un geste sans changement d'étape s'affichait « Confirmée — Modifiée : … » : le titre d'une étape qui n'a pas eu lieu.
describe("l'historique nomme chaque geste", () => {
  test.each([
    ["Modifiée : 1 × Valise (Gris) → 2 × Valise (Gris)", "Modifiée", "1 × Valise (Gris) → 2 × Valise (Gris)"],
    ["À livrer, au lieu du retrait : Retrait à Sousse → 4 rue du Lac, Tunis", "À livrer, au lieu du retrait", "Retrait à Sousse → 4 rue du Lac, Tunis"],
    ["Numéro ajouté : Amel → Amel, 22 000 111", "Numéro ajouté", "Amel → Amel, 22 000 111"],
    ["Colis créé chez Simulation : suivi SIM-00000001", "Colis créé chez Simulation", "suivi SIM-00000001"],
    ["Paiement en ligne reçu après l'annulation : 120,000 TND à rembourser au client depuis Konnect.", "Paiement en ligne reçu après l'annulation", "120,000 TND à rembourser au client depuis Konnect."],
  ])("%s", (dit, titre, detail) => {
    expect(nommeLeGeste(dit)).toEqual({ titre, detail });
  });
  test("une phrase entière reste entière", () => {
    const dit = "Paiement en ligne remboursé au client (120,000 TND, fait chez Konnect).";
    expect(nommeLeGeste(dit)).toEqual({ titre: dit, detail: null });
  });
  test("un « : » trop loin n'est pas un titre", () => {
    const dit = "Une phrase écrite d'un seul tenant, sans titre, qui n'en finit pas d'arriver au bout : voilà";
    expect(nommeLeGeste(dit)).toEqual({ titre: dit, detail: null });
  });
});
