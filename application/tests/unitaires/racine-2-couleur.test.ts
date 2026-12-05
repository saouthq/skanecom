import { describe, expect, test } from "bun:test";
import { contraste, estFoncee, estHex, luminance, melange, plusLisible, versContraste } from "@/lib/couleur";

describe("estHex : une couleur s'écrit #RRGGBB", () => {
  test("six chiffres hexadécimaux, en capitales ou non", () => {
    expect(estHex("#FFFFFF")).toBe(true);
    expect(estHex("#1a2b3c")).toBe(true);
  });
  test("la forme courte, sans dièse, avec transparence ou un nom est refusée", () => {
    expect(estHex("#FFF")).toBe(false);
    expect(estHex("FFFFFF")).toBe(false);
    expect(estHex("#FFFFFF80")).toBe(false);
    expect(estHex("red")).toBe(false);
    expect(estHex("#GGGGGG")).toBe(false);
    expect(estHex(" #FFFFFF")).toBe(false);
  });
  test("ce qui n'est pas une chaîne est refusé", () => {
    expect(estHex(null)).toBe(false);
    expect(estHex(undefined)).toBe(false);
    expect(estHex(0xffffff)).toBe(false);
    expect(estHex({})).toBe(false);
  });
});

describe("melange : b mélangé à a, pour une part de 0 à 1", () => {
  test("part 0 : a ; part 1 : b", () => {
    expect(melange("#112233", "#AABBCC", 0)).toBe("#112233");
    expect(melange("#112233", "#AABBCC", 1)).toBe("#AABBCC");
  });
  test("moitié noir, moitié blanc : #808080 (127,5 arrondi au-dessus)", () => {
    expect(melange("#000000", "#FFFFFF", 0.5)).toBe("#808080");
  });
  test("le résultat est toujours en capitales", () => {
    expect(melange("#abcdef", "#abcdef", 0.3)).toBe("#ABCDEF");
  });
  test("une part hors de 0..1 reste bornée à 00..FF", () => {
    expect(melange("#808080", "#FFFFFF", 3)).toBe("#FFFFFF");
    expect(melange("#808080", "#FFFFFF", -3)).toBe("#000000");
  });
  test("chaque canal se mélange séparément", () => {
    expect(melange("#FF0000", "#0000FF", 0.5)).toBe("#800080");
  });
});

describe("luminance relative (WCAG)", () => {
  test("noir 0, blanc 1", () => {
    expect(luminance("#000000")).toBe(0);
    expect(luminance("#FFFFFF")).toBeCloseTo(1, 10);
  });
  test("le vert pèse plus que le rouge, qui pèse plus que le bleu", () => {
    expect(luminance("#00FF00")).toBeCloseTo(0.7152, 4);
    expect(luminance("#FF0000")).toBeCloseTo(0.2126, 4);
    expect(luminance("#0000FF")).toBeCloseTo(0.0722, 4);
  });
  test("la partie linéaire des valeurs très sombres (≤ 0,03928)", () => {
    // 10/255 = 0,0392… : sous le seuil, divisé par 12,92.
    expect(luminance("#0A0A0A")).toBeCloseTo(10 / 255 / 12.92, 8);
  });
  test("la casse ne change rien", () => {
    expect(luminance("#abcdef")).toBe(luminance("#ABCDEF"));
  });
});

describe("contraste : de 1 à 21", () => {
  test("noir sur blanc : 21", () => {
    expect(contraste("#000000", "#FFFFFF")).toBeCloseTo(21, 10);
  });
  test("une couleur sur elle-même : 1", () => {
    expect(contraste("#3366CC", "#3366CC")).toBe(1);
  });
  test("l'ordre des deux couleurs ne change rien", () => {
    expect(contraste("#3366CC", "#FFFFFF")).toBe(contraste("#FFFFFF", "#3366CC"));
  });
  test("le gris #767676 sur blanc atteint tout juste 4,5 (AA)", () => {
    expect(contraste("#767676", "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(contraste("#777777", "#FFFFFF")).toBeLessThan(4.5);
  });
});

describe("estFoncee : sous la luminance du gris moyen (0,18)", () => {
  test("noir, bleu nuit : foncés ; blanc, jaune : clairs", () => {
    expect(estFoncee("#000000")).toBe(true);
    expect(estFoncee("#1B2A4A")).toBe(true);
    expect(estFoncee("#FFFFFF")).toBe(false);
    expect(estFoncee("#FFD400")).toBe(false);
  });
  test("la limite passe entre #757575 et #777777", () => {
    expect(estFoncee("#757575")).toBe(true);
    expect(estFoncee("#777777")).toBe(false);
  });
});

describe("versContraste : pousser une couleur jusqu'au contraste voulu", () => {
  test("une couleur qui l'atteint déjà est rendue telle quelle (même casse)", () => {
    expect(versContraste("#000000", "#FFFFFF", 4.5)).toBe("#000000");
    expect(versContraste("#1a1a1a", "#ffffff", 7)).toBe("#1a1a1a");
  });
  test("sur fond clair, elle est poussée vers le noir par pas de 5 %", () => {
    // #777777 donne 4,48 sur blanc ; à 5 % vers le noir : #717171, 4,88.
    const r = versContraste("#777777", "#FFFFFF", 4.5);
    expect(r).toBe("#717171");
    expect(contraste(r, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
  test("sur fond foncé, elle est poussée vers le blanc", () => {
    const r = versContraste("#555555", "#111111", 4.5);
    expect(luminance(r)).toBeGreaterThan(luminance("#555555"));
    expect(contraste(r, "#111111")).toBeGreaterThanOrEqual(4.5);
  });
  test("le résultat est le premier pas qui suffit, pas un pas de trop", () => {
    const r = versContraste("#C08040", "#FFFFFF", 4.5);
    expect(contraste(r, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    // Le pas précédent (5 % de moins vers le noir) ne suffisait pas.
    const parts = Array.from({ length: 20 }, (_, i) => (i + 1) * 0.05);
    const k = parts.findIndex((p) => melange("#C08040", "#000000", p) === r);
    expect(k).toBeGreaterThan(0);
    expect(contraste(melange("#C08040", "#000000", parts[k - 1]), "#FFFFFF")).toBeLessThan(4.5);
  });
  test("un contraste impossible rend le noir (fond clair) ou le blanc (fond foncé)", () => {
    expect(versContraste("#808080", "#FFFFFF", 22)).toBe("#000000");
    expect(versContraste("#808080", "#000000", 22)).toBe("#FFFFFF");
  });
  test("le contraste maximal (21) sur blanc s'obtient au noir pur", () => {
    expect(versContraste("#3366CC", "#FFFFFF", 21)).toBe("#000000");
  });
});

describe("plusLisible : la candidate qui se lit le mieux sur le fond", () => {
  test("sur blanc, le noir l'emporte ; sur noir, le blanc", () => {
    expect(plusLisible("#FFFFFF", ["#FFFFFF", "#000000", "#777777"])).toBe("#000000");
    expect(plusLisible("#000000", ["#000000", "#FFFFFF", "#777777"])).toBe("#FFFFFF");
  });
  test("à égalité, la première proposée est gardée", () => {
    expect(plusLisible("#808080", ["#123456", "#123456"])).toBe("#123456");
    expect(plusLisible("#FFFFFF", ["#000000", "#000000"])).toBe("#000000");
  });
  test("une seule candidate : elle", () => {
    expect(plusLisible("#FFFFFF", ["#EEEEEE"])).toBe("#EEEEEE");
  });
});
