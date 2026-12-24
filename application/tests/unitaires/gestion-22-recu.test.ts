import { describe, expect, test } from "bun:test";
import { ecartRecu, ligneFinale, phraseRecu, type PayeRecu } from "@/lib/gestion/recu";

/* Ce que le reçu dit de l'argent (lib/gestion/recu.ts) : comment c'est payé, et ce qui reste une fois les retours comptés. */

const clair = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
const f = (x: Partial<PayeRecu> = {}): PayeRecu => ({
  statut: "livree", sur_place: false, mode_livraison: "domicile", mode_paiement: "cod", statut_paiement: "paye", total_millimes: 107_000, par_avoir_millimes: 0, ...x,
});
const virement = (regle_millimes: number, reste_millimes: number) =>
  ({ mode_paiement: "echeance", statut_paiement: reste_millimes > 0 ? "en_attente" : "paye", reglement: { moyen: "virement" as const, delai: 30, echeance_le: null, regle_millimes, reste_millimes } });
const dit = (x: Partial<PayeRecu>, echange: Parameters<typeof phraseRecu>[1] = null) => clair(phraseRecu(f(x), echange, "24 décembre 2026"));

describe("comment elle est payée", () => {
  test("au livreur, au retrait, au comptoir, en ligne", () => {
    expect(dit({})).toBe("Payé au livreur le 24 décembre 2026.");
    expect(dit({ statut_paiement: "en_attente" })).toBe("À payer à la livraison, en espèces.");
    expect(dit({ statut_paiement: "en_attente", mode_livraison: "retrait" })).toBe("À payer au retrait, au comptoir.");
    expect(dit({ mode_livraison: "retrait", paye_par: "carte", paye_reference: "0412" })).toBe("Payé au retrait par carte (0412) le 24 décembre 2026.");
    expect(dit({ sur_place: true })).toBe("Payé au comptoir en espèces le 24 décembre 2026.");
    expect(dit({ sur_place: true, total_millimes: 0, par_avoir_millimes: 20_000 })).toBe("Réglé au comptoir avec un avoir le 24 décembre 2026.");
    expect(dit({ mode_paiement: "konnect" })).toBe("Payé en ligne.");
  });
  test("plus tard : ce qui est entré, ce qui reste", () => {
    expect(dit(virement(0, 107_000))).toBe("À régler par virement, 30 jours après la livraison.");
    expect(dit(virement(80_000, 27_000))).toBe("À régler par virement, 30 jours après la livraison : 80,000 TND reçus, 27,000 TND restent dus.");
    expect(dit(virement(0, 50_000))).toBe("À régler par virement, 30 jours après la livraison : 50,000 TND.");
    expect(dit(virement(107_000, 0))).toBe("Réglé par virement.");
    expect(dit(virement(80_000, 0))).toBe("80,000 TND reçus par virement, rien ne reste à régler.");
    expect(dit(virement(0, 0))).toBe("Rien ne reste à régler.");
  });
  test("zéro dinar : personne n'a fait de virement", () => {
    expect(dit({ ...virement(0, 0), total_millimes: 0, par_avoir_millimes: 107_000 })).toBe("Réglé avec un avoir.");
    expect(dit({ ...virement(0, 0), total_millimes: 0 })).toBe("Rien à régler.");
    // Pas encore livrée, réglée d'avance avec un avoir : « À payer à la livraison, en espèces ».
    expect(dit({ statut: "expediee", statut_paiement: "en_attente", total_millimes: 0, par_avoir_millimes: 107_000 })).toBe("Réglé avec un avoir.");
    expect(dit({ mode_livraison: "retrait", total_millimes: 0 })).toBe("Rien à payer.");
  });
});

describe("un échange qui coûte moins cher", () => {
  const echange = (mode: string, o: { deduit_millimes?: number; code?: string } = {}) => ({ origine: "CMD-1", rendu: { montant_millimes: 50_000, mode, code: null, ...o } });
  const pasLivre = { total_millimes: 0, statut: "expediee" };
  test("« à rendre » : seulement les espèces que le livreur porte encore", () => {
    expect(dit(pasLivre, echange("especes"))).toBe("Échange de la commande CMD-1 : rien à payer. 50,000 TND à rendre au client en espèces.");
    expect(dit({ total_millimes: 0 }, echange("especes"))).toEndWith("50,000 TND rendus au client en espèces.");
    expect(dit(pasLivre, echange("virement"))).toEndWith("50,000 TND rendus au client par virement.");
    expect(dit(pasLivre, echange("avoir", { code: "K7" }))).toEndWith("50,000 TND rendus au client en avoir (K7).");
    expect(dit({ ...pasLivre, sur_place: true }, echange("especes"))).toContain("rendus au client");
    expect(dit({ ...pasLivre, mode_livraison: "retrait" }, echange("especes"))).toContain("rendus au client");
  });
  test("déduit de ce qu'il devait, en tout ou en partie", () => {
    expect(dit(pasLivre, echange("deduit"))).toBe("Échange de la commande CMD-1 : rien à payer. 50,000 TND d'écart sont déduits de ce qu'il devait encore.");
    expect(ecartRecu(f(pasLivre), echange("especes", { deduit_millimes: 20_000 }))).toEqual({ deduit: 20_000, rendu: 30_000, aPorter: true });
    expect(ecartRecu(f(pasLivre), null)).toEqual({ deduit: 0, rendu: 0, aPorter: false });
  });
  test("le même prix : rien de plus à dire", () => expect(dit(pasLivre, { origine: "CMD-1", rendu: null })).toBe("Échange de la commande CMD-1 : rien à payer."));
});

describe("la dernière ligne, une fois les retours comptés", () => {
  const rendu = (montant_millimes: number, deduit_millimes = 0, mode = "especes") => ({ montant_millimes, deduit_millimes, mode });
  test("rien de rendu : le total suffit", () => expect(ligneFinale(f(), [], 0)).toBeNull());
  test("remboursé : ce qui reste payé", () => expect(ligneFinale(f(), [rendu(50_000)], 0)).toEqual({ libelle: "Reste payé", montant: 57_000 }));
  test("il doit encore : ce qui reste à régler, pas « total moins rendu »", () => {
    expect(ligneFinale(f(virement(80_000, 7_000)), [rendu(20_000, 20_000, "deduit")], 0)).toEqual({ libelle: "Reste à régler", montant: 7_000 });
    expect(ligneFinale(f({ ...virement(20_000, 47_000), total_millimes: 67_000, par_avoir_millimes: 40_000 }), [], 0)).toEqual({ libelle: "Reste à régler", montant: 47_000 });
  });
  test("tout déduit, rien de reçu : un total, pas un paiement", () => {
    expect(ligneFinale(f(virement(0, 0)), [rendu(107_000, 107_000, "deduit")], 0)).toEqual({ libelle: "Total, une fois déduit", montant: 0 });
    expect(ligneFinale(f(virement(80_000, 0)), [rendu(57_000, 27_000)], 0)).toEqual({ libelle: "Reste payé", montant: 50_000 });
  });
  // 107 dus, 30 donnés ; la pièce de l'échange revient et 57 s'en déduisent ici : le reçu ne le disait pas.
  test("ce qu'un échange rapporté depuis a déduit ici compte aussi", () => {
    expect(ligneFinale(f(virement(30_000, 20_000)), [], 0, 57_000)).toEqual({ libelle: "Reste à régler", montant: 20_000 });
    expect(ligneFinale(f(virement(50_000, 0)), [], 0, 57_000)).toEqual({ libelle: "Reste payé", montant: 50_000 });
    expect(ligneFinale(f(virement(0, 0)), [], 0, 107_000)).toEqual({ libelle: "Total, une fois déduit", montant: 0 });
    expect(ligneFinale(f(virement(30_000, 0)), [rendu(20_000, 20_000, "deduit")], 0, 57_000)).toEqual({ libelle: "Reste payé", montant: 30_000 });
  });
  // Un échange à zéro dinar dont la pièce revient : « Reste payé -50,000 » (dernière relecture de la facture simple).
  test("une pièce reçue en échange, rapportée : jamais une somme sous zéro", () => {
    expect(ligneFinale(f({ total_millimes: 0 }), [rendu(50_000)], 50_000)).toBeNull();
    expect(ligneFinale(f({ ...virement(0, 6_000), total_millimes: 6_000 }), [rendu(50_000)], 107_000)).toEqual({ libelle: "Reste à régler", montant: 6_000 });
  });
});
