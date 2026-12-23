import { describe, expect, test } from "bun:test";
import { GENRES_SKANFACT, GESTES_SKANFACT, ecranSkanFact, nomEnvoi } from "@/lib/gestion/skanfact-libelles";

/* Les mots de la facturation SkanFact du commerçant, et le lien vers
   l'écran d'une pièce dans SkanFact (seulement un chemin relatif). */

describe("les genres de pièces et les gestes de la clé", () => {
  test("facture, paiement à la livraison, retour (avoir)", () => {
    expect(GENRES_SKANFACT).toEqual({ facture: "Facture", paiement: "Paiement à la livraison", retour: "Retour (avoir)" });
  });

  test("un chèque ou un virement reçu à échéance n'est pas « à la livraison »", () => {
    expect(nomEnvoi("paiement", "reglement-1")).toBe("Règlement reçu");
    expect(nomEnvoi("paiement", "livraison")).toBe("Paiement à la livraison");
    expect(nomEnvoi("retour", "reglement-1")).toBe("Retour (avoir)");
  });

  test("les gestes que la clé de la boutique doit porter, en mots", () => {
    expect(GESTES_SKANFACT["ventes.boutique.facturer"]).toBe("facturer les commandes de la boutique");
    expect(GESTES_SKANFACT["ventes.pieces.voir"]).toBe("voir les pièces de vente");
  });
});

describe("ecranSkanFact : le lien vers l'écran d'une pièce", () => {
  const URL_SF = "https://skanfact.tn";

  test("un chemin relatif s'ajoute à l'adresse de SkanFact", () => {
    expect(ecranSkanFact(URL_SF, "/ventes/factures/F-2026-0042")).toBe("https://skanfact.tn/ventes/factures/F-2026-0042");
    expect(ecranSkanFact(URL_SF, "/")).toBe("https://skanfact.tn/");
  });

  test("un chemin « //hôte » (une autre adresse déguisée) est refusé", () => {
    expect(ecranSkanFact(URL_SF, "//evil.example/f")).toBeNull();
  });

  test("une adresse complète ou un chemin sans « / » est refusé", () => {
    expect(ecranSkanFact(URL_SF, "https://evil.example/f")).toBeNull();
    expect(ecranSkanFact(URL_SF, "javascript:alert(1)")).toBeNull();
    expect(ecranSkanFact(URL_SF, "ventes/factures/1")).toBeNull();
  });

  test("sans adresse de SkanFact ou sans chemin : aucun lien", () => {
    expect(ecranSkanFact(null, "/ventes/factures/1")).toBeNull();
    expect(ecranSkanFact("", "/ventes/factures/1")).toBeNull();
    expect(ecranSkanFact(URL_SF, null)).toBeNull();
    expect(ecranSkanFact(URL_SF, undefined)).toBeNull();
    expect(ecranSkanFact(URL_SF, "")).toBeNull();
  });
});
