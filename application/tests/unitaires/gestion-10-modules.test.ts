import { describe, expect, test } from "bun:test";
import { lienModule, phraseModule } from "@/lib/gestion/modules";

/* Les modules à terminer : un module activé par SkanEcom qui attend encore
   quelque chose de la boutique — où le régler, et la phrase qui le dit. */

describe("lienModule — où la boutique règle ce qui manque", () => {
  test("le retrait en magasin : la page Livraison, à la section du retrait", () => {
    expect(lienModule("maymar", "retrait_magasin")).toBe("/gestion/maymar/reglages/livraison#t-retrait");
  });

  test("le conseil WhatsApp : la page Contact", () => {
    expect(lienModule("maymar", "conseil_whatsapp")).toBe("/gestion/maymar/reglages/contact");
  });

  test("le paiement en ligne : la page Paiement", () => {
    expect(lienModule("maymar", "paiement_en_ligne")).toBe("/gestion/maymar/reglages/paiement");
  });

  test("SkanFact : son propre écran, hors des réglages", () => {
    expect(lienModule("dar-alia", "skanfact")).toBe("/gestion/dar-alia/skanfact");
  });

  test("un autre module : l'accueil des réglages", () => {
    expect(lienModule("maymar", "avis")).toBe("/gestion/maymar/reglages");
    expect(lienModule("maymar", "")).toBe("/gestion/maymar/reglages");
  });
});

describe("phraseModule — « Retrait en magasin : il manque l'adresse et la ville du magasin »", () => {
  test("le libellé du module, puis ce qui manque", () => {
    expect(phraseModule({ module: "retrait_magasin", libelle: "Retrait en magasin", manque: "l'adresse et la ville du magasin" }))
      .toBe("Retrait en magasin : il manque l'adresse et la ville du magasin");
  });

  test("un autre module, un autre manque", () => {
    expect(phraseModule({ module: "conseil_whatsapp", libelle: "Conseil sur WhatsApp", manque: "le numéro WhatsApp" }))
      .toBe("Conseil sur WhatsApp : il manque le numéro WhatsApp");
  });
});
