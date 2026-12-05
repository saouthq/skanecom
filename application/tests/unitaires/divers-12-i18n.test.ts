import { describe, expect, test } from "bun:test";
import { DIRECTION, LANGUE_ACTIVE, LOCALE, LOCALE_OG, champ, directionDe, localeOgDe, t, type Langue } from "@/lib/i18n";
import { fr } from "@/lib/i18n/fr";

/* La structure i18n : français seul actif en v1, arabe prêt. La langue
   active, le sens d'écriture, les locales (Intl, Open Graph), le catalogue
   de libellés, et `champ()` qui lit les colonnes `_fr` / `_ar` d'une ligne
   de base avec repli sur l'autre langue. */

describe("la langue active — v1 : français seul", () => {
  test("la langue active est le français", () => {
    expect(LANGUE_ACTIVE).toBe("fr");
  });
  test("le sens d'écriture de la langue active est de gauche à droite", () => {
    expect(DIRECTION).toBe("ltr");
  });
  test("les libellés d'interface sont ceux du catalogue français", () => {
    expect(t).toBe(fr);
    expect(t.commun.panier).toBe("Panier");
  });
  test("la locale Intl est fr-TN (formats de nombres et de dates tunisiens)", () => {
    expect(LOCALE).toBe("fr-TN");
    expect(() => new Intl.NumberFormat(LOCALE).format(1249)).not.toThrow();
    expect(new Intl.DateTimeFormat(LOCALE, { timeZone: "Africa/Tunis", month: "long" }).format(new Date("2026-08-10T12:00:00Z"))).toBe("août");
  });
  test("la locale Open Graph s'écrit avec un tiret bas : fr_TN", () => {
    expect(LOCALE_OG).toBe("fr_TN");
  });
});

describe("directionDe — le sens d'écriture d'une langue de boutique", () => {
  test("le français s'écrit de gauche à droite", () => {
    expect(directionDe("fr")).toBe("ltr");
  });
  test("l'arabe s'écrit de droite à gauche", () => {
    expect(directionDe("ar")).toBe("rtl");
  });
  test("une langue inconnue (venue de la base) retombe sur gauche à droite", () => {
    expect(directionDe("en" as Langue)).toBe("ltr");
    expect(directionDe(undefined as unknown as Langue)).toBe("ltr");
  });
});

describe("localeOgDe — la locale Open Graph d'une langue de boutique", () => {
  test("français : fr_TN ; arabe : ar_TN", () => {
    expect(localeOgDe("fr")).toBe("fr_TN");
    expect(localeOgDe("ar")).toBe("ar_TN");
  });
  test("une langue inconnue retombe sur fr_TN", () => {
    expect(localeOgDe("de" as Langue)).toBe("fr_TN");
  });
});

describe("champ — le contenu traduit d'une ligne de base", () => {
  test("la colonne française d'abord", () => {
    expect(champ({ nom_fr: "Valise cabine", nom_ar: "حقيبة مقصورة" }, "nom")).toBe("Valise cabine");
  });
  test("une fiche sans français reste lisible : l'arabe en repli", () => {
    expect(champ({ nom_fr: null, nom_ar: "حقيبة مقصورة" }, "nom")).toBe("حقيبة مقصورة");
  });
  test("un français vide compte comme absent", () => {
    expect(champ({ nom_fr: "", nom_ar: "حقيبة" }, "nom")).toBe("حقيبة");
  });
  test("une valeur qui n'est pas du texte est ignorée", () => {
    expect(champ({ nom_fr: 42, nom_ar: "حقيبة" }, "nom")).toBe("حقيبة");
    expect(champ({ nom_fr: ["Valise"], nom_ar: undefined }, "nom")).toBe("");
  });
  test("ni français ni arabe : une chaîne vide, jamais « undefined »", () => {
    expect(champ({ nom_fr: null, nom_ar: "" }, "nom")).toBe("");
    expect(champ({}, "nom")).toBe("");
  });
  test("une ligne absente (null ou undefined) : une chaîne vide", () => {
    expect(champ(null, "nom")).toBe("");
    expect(champ(undefined, "description")).toBe("");
  });
  test("la colonne lue est celle de la base demandée, pas une autre", () => {
    const ligne = { nom_fr: "Valise", description_fr: "Coque rigide, 4 roues" };
    expect(champ(ligne, "description")).toBe("Coque rigide, 4 roues");
    expect(champ(ligne, "label")).toBe("");
  });
  test("le texte est rendu tel quel : espaces et accents gardés", () => {
    expect(champ({ nom_fr: "  Sac à dos « Médina »  " }, "nom")).toBe("  Sac à dos « Médina »  ");
  });
  test("une colonne sans suffixe de langue n'est pas lue", () => {
    expect(champ({ nom: "Valise" }, "nom")).toBe("");
  });
});
