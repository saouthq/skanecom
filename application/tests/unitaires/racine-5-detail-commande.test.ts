import { describe, expect, test } from "bun:test";
import { lignesDeTotal, phraseRemboursement, type MontantsCommande } from "@/components/DetailCommande";

/* Du sous-total au total, tel que le client le lit dans son compte et sur son reçu ; et ce qui lui a été rendu. */
const clair = (x: string) => x.replace(/[\u00a0\u202f]/g, " ");
const lignes = (c: Partial<MontantsCommande>) => lignesDeTotal({ total_millimes: 0, mode_livraison: "domicile", ...c }).map((l) => [l.libelle, l.montant]);

describe("du sous-total au total", () => {
  test("une commande ordinaire : la livraison, le code", () => {
    expect(lignes({ sous_total_millimes: 107_000, frais_livraison_millimes: 8_000, remise_millimes: 10_000, code_promo: "ETE" }))
      .toEqual([["Articles", 107_000], ["Livraison", 8_000], ["Code ETE", -10_000]]);
  });
  test("un échange : l'écart offert à part, la livraison retenue sur l'écart jamais « offerte » (relecture de la facture simple)", () => {
    expect(lignes({ echange_de: "Q-1", sous_total_millimes: 150_000, frais_livraison_millimes: 0, remise_millimes: 150_000, echange_credit_millimes: 107_000 }))
      .toEqual([["Articles", 150_000], ["Livraison", null], ["Couvert par l'ancienne pièce", -107_000], ["Écart offert", -43_000]]);
    expect(lignes({ echange_de: "Q-1", sous_total_millimes: 50_000, frais_livraison_millimes: 0, remise_millimes: 50_000, echange_credit_millimes: 56_000 }))
      .toEqual([["Articles", 50_000], ["Livraison", 6_000], ["Couvert par l'ancienne pièce", -56_000]]);
  });
});

test("ce qui lui a été rendu : la part déduite, puis la part rendue", () => {
  const r = { le: "2026-12-24T10:00:00Z", montant_millimes: 107_000, mode: "especes", code: null };
  expect(clair(phraseRemboursement(r))).toBe("Remboursé le 24 décembre : 107,000 TND, en espèces.");
  expect(clair(phraseRemboursement({ ...r, mode: "deduit" }))).toBe("Le 24 décembre, 107,000 TND déduits de ce que vous deviez.");
  expect(clair(phraseRemboursement({ ...r, deduit_millimes: 27_000 }))).toBe("Le 24 décembre, 27,000 TND déduits de ce que vous deviez. Remboursé le 24 décembre : 80,000 TND, en espèces.");
});
