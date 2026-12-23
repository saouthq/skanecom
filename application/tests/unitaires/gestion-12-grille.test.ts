import { describe, expect, test } from "bun:test";
import { changementsGrille, collage, kilosChamp, montantChamp, phraseGrille } from "@/lib/gestion/grille";

/* La saisie en série (lib/gestion/grille.ts) : seules les cases changées partent. */

const A = "11111111-2222-3333-4444-555555555555", B = "11111111-2222-3333-4444-666666666666";
const lis = (champs: Record<string, string>) => changementsGrille(Object.entries(champs));

describe("changementsGrille", () => {
  test("rien de changé : rien ne part, même réécrit autrement", () => {
    expect(lis({ [`a.${A}`]: "189000|175000||2600|19|P-1", [`prix.${A}`]: "189", [`pro.${A}`]: "175,000", [`achat.${A}`]: "", [`poids.${A}`]: "2,6", [`tva.${A}`]: "19", filtre: "x" })).toEqual({ lignes: [], fautes: [] });
  });
  test("chaque case changée, avec sa valeur d'avant ; vidée, elle vaut rien", () => {
    expect(lis({ [`a.${A}`]: "189000|175000||2600|19|P-1", [`prix.${A}`]: "199,500", [`pro.${A}`]: "", [`achat.${A}`]: "120", [`poids.${A}`]: "800 g", [`tva.${A}`]: "",
      [`a.${B}`]: "1000|||||P-2", [`prix.${B}`]: "1", [`tva.${B}`]: "7" }).lignes).toEqual([
      { id: A, avant: { prix: 189000, pro: 175000, achat: null, poids: 2600, tva: 19 }, prix: 199500, pro: null, achat: 120000, poids: 800, tva: null },
      { id: B, avant: { tva: null }, tva: 7 },
    ]);
  });
  test("une colonne absente de l'écran ne se change pas", () => {
    expect(lis({ [`a.${A}`]: "189000|175000|120000||19|P-1", [`prix.${A}`]: "190" }).lignes).toEqual([{ id: A, avant: { prix: 189000 }, prix: 190000 }]);
  });
  test("ce qui ne se lit pas est nommé avec sa référence", () => {
    const r = lis({ [`a.${A}`]: "1000|||||P|1", [`prix.${A}`]: "cher", [`pro.${A}`]: "?", [`achat.${A}`]: "-4", [`poids.${A}`]: "lourd", [`tva.${A}`]: "18" });
    expect(r.lignes).toEqual([]);
    expect(r.fautes).toEqual(["« P|1 » : prix de vente illisible (« cher »)", "« P|1 » : prix pro illisible (« ? »)", "« P|1 » : prix d'achat illisible (« -4 »)", "« P|1 » : poids illisible (« lourd »)", "« P|1 » : TVA illisible (« 18 »)"]);
  });
});

test("les cases, comme on les tape", () => {
  expect([montantChamp(189000), montantChamp(4570), montantChamp(50), montantChamp(null)]).toEqual(["189,000", "4,570", "0,050", ""]);
  expect([kilosChamp(2600), kilosChamp(80), kilosChamp(null)]).toEqual(["2,6", "0,08", ""]);
});

test("ce qui a été enregistré", () => {
  expect(phraseGrille({ changes: 1, barres_tombes: 0 })).toBe("1 article enregistré.");
  expect(phraseGrille({ changes: 3, barres_tombes: 1 })).toBe("3 articles enregistrés. 1 prix barré retiré : le nouveau prix le rejoint.");
  expect(phraseGrille({ changes: 3, barres_tombes: 2 })).toBe("3 articles enregistrés. 2 prix barrés retirés : le nouveau prix les rejoint.");
});

test("une colonne d'Excel collée d'un coup ; une seule valeur se colle comme d'habitude", () => {
  expect(collage("4,5\r\n7\r\n")).toEqual([["4,5"], ["7"]]);
  expect(collage("4,5\t3\n7\t\n")).toEqual([["4,5", "3"], ["7", ""]]);
  expect(collage("4,5")).toBeNull();
  expect(collage("4,5\n")).toBeNull();
});
