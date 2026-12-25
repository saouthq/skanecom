import { expect, test } from "bun:test";
import { ADRESSE_VIDE, adresseDe, autreLieu, champRefuse, champsDe, CHAMPS_VIDES, memeAdresse, memesChamps, phraseNouveauTotal } from "@/lib/correction";

test("ce que la base rend devient des champs : jamais null", () => {
  expect(adresseDe(null)).toEqual(ADRESSE_VIDE);
  expect(adresseDe({ nom: "Hichem", ligne1: "12 rue de Rome", ligne2: null, ville: "Sfax", gouvernorat: "sfax", code_postal: null }))
    .toEqual({ nom: "Hichem", ligne1: "12 rue de Rome", ligne2: "", ville: "Sfax", gouvernorat: "sfax", code_postal: "" });
});

test("la même adresse, aux espaces près : rien à proposer", () => {
  const a = adresseDe({ nom: "Hichem", ligne1: "12 rue de Rome", ville: "Sfax", gouvernorat: "sfax" });
  expect(memeAdresse(a, { ...a, ligne1: " 12 rue de Rome " })).toBe(true);
  expect(memeAdresse(a, { ...a, nom: "Hichem T." })).toBe(false);
});

test("un refus montre son champ, ou aucun", () => {
  expect(champRefuse("ligne1")).toBe("ligne1");
  expect(champRefuse("confirmee")).toBeNull();
  // Un chiffre de travers, ou un numéro que la base refuse : le même champ (bêta, Slim S018).
  expect([champRefuse("telephone"), champRefuse("telephone_refuse"), champRefuse("recoit_nom"), champRefuse("telephone_suivi")]).toEqual(["telephone", "telephone", "recoit_nom", null]);
});

test("les téléphones se corrigent comme on les lit ; celui qui reçoit, vide si c'est la même personne", () => {
  expect(champsDe(null)).toEqual(CHAMPS_VIDES);
  const c = champsDe({ nom: "Hajer", telephone: "+21698204517", ligne1: "1 rue de Rome", ville: "Tunis", gouvernorat: "tunis" });
  expect([c.telephone, c.recoit_nom, c.recoit_telephone]).toEqual(["+216 98 204 517", "", ""]);
  const cadeau = champsDe({ nom: "Hajer", telephone: "+21698204517", recoit_nom: "Zohra", recoit_telephone: "+21655310882" });
  expect([cadeau.recoit_nom, cadeau.recoit_telephone]).toEqual(["Zohra", "+216 55 310 882"]);
  expect(memesChamps(c, { ...c, nom: " Hajer " })).toBe(true);
  expect(memesChamps(c, { ...c, recoit_nom: "Zohra" })).toBe(false);
});

test("un autre lieu peut corriger le carnet ; un nom ou un numéro, non (bêta, Hajer H033)", () => {
  const c = champsDe({ nom: "Hajer", telephone: "+21698204517", ligne1: "1 rue de Rome", ville: "Tunis", gouvernorat: "tunis" });
  expect(autreLieu(c, { ...c, nom: "Hajer M." })).toBe(false);
  expect(autreLieu(c, { ...c, ligne1: "3 rue de Rome" })).toBe(true);
});

test("le nouveau total dit qui le règle ; un virement convenu n'est jamais payé par celui qui reçoit (clients N082)", () => {
  const dit = (total: number, c: Partial<Parameters<typeof phraseNouveauTotal>[1]> = {}) => phraseNouveauTotal(total, { connu: true, autre: false, convenu: false, ...c }).replace(/[\u00a0\u202f]/g, " ");
  expect(dit(238_550)).toBe("Vous paierez 238,550 TND.");
  expect(dit(238_550, { autre: true })).toBe("La personne qui reçoit paiera 238,550 TND au livreur.");
  expect(dit(238_550, { autre: true, convenu: true })).toBe("Vous paierez 238,550 TND.");
  // « C'est moi qui paie », coché à la commande : on lui annonçait que la personne qui reçoit paierait (clients N074 et N082).
  expect(dit(33_500, { autre: true, luiPaie: true })).toBe("Vous payez 33,500 TND avant l'envoi : passez à la boutique, ou attendez son appel pour convenir du moyen.");
  expect(dit(33_500, { autre: true, luiPaie: true, convenu: true })).toBe("Vous paierez 33,500 TND.");
  // Au suivi sans compte, on ne sait pas qui reçoit ; un avoir qui couvre tout ne laisse rien à payer.
  expect(dit(238_550, { connu: false })).toBe("Le total passe à 238,550 TND.");
  expect(dit(0, { autre: true })).toBe("Le total passe à 0,000 TND.");
});
