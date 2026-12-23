import { expect, test } from "bun:test";
import { ADRESSE_VIDE, adresseDe, champRefuse, memeAdresse } from "@/lib/correction";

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
});
