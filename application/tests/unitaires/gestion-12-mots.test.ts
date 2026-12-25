import { describe, expect, test } from "bun:test";
import { compteVersions, enNombre, groupesDeStock, pluriel, titreVersions } from "@/lib/gestion/mots";

/* Les mots de tous les jours : ce qui change d'une pièce à l'autre se dit par son nom, pas « déclinaison ». */

describe("les mots de ce qui change", () => {
  test("le pluriel d'un nom qu'une boutique a pu inventer", () => {
    expect(pluriel("Taille")).toBe("tailles");
    expect(pluriel(" Coloris ")).toBe("coloris");
    expect(pluriel("Métal")).toBe("métaux");
    expect(pluriel("Dimensions")).toBe("dimensions");
  });

  test("le compte : par son nom quand une seule chose change, « version » sinon", () => {
    expect(compteVersions(["Taille"], 3)).toBe("3 tailles");
    expect(compteVersions(["Taille"], 1)).toBe("1 taille");
    expect(enNombre(3010)).toBe("3\u202f010");
    expect(compteVersions(["Taille", "Couleur"], 6)).toBe("6 versions");
    expect(compteVersions([], 1)).toBe("1 version");
  });

  test("le titre : « Tailles et couleurs », dans cet ordre", () => {
    expect(titreVersions(["Couleur", "Taille"])).toBe("Tailles et couleurs");
    expect(titreVersions(["Diamètre"])).toBe("Diamètres");
    expect(titreVersions(["Taille", "Couleur", "Matière"])).toBe("Tailles, couleurs et matières");
    expect(titreVersions([" ", ""])).toBe("Versions");
  });
});

describe("groupesDeStock : les cases du stock, comme on compte", () => {
  test("sans taille ni couleur : une seule case", () => {
    expect(groupesDeStock([], [{ cle: "v1", valeurs: [] }])).toEqual([{ titre: null, cases: [{ cle: "v1", libelle: "Pièces" }] }]);
  });

  test("une seule chose change : une rangée", () => {
    expect(groupesDeStock(["Couleur"], [{ cle: "a", valeurs: ["Noir"] }, { cle: "b", valeurs: ["Beige"] }]))
      .toEqual([{ titre: null, cases: [{ cle: "a", libelle: "Noir" }, { cle: "b", libelle: "Beige" }] }]);
  });

  test("tailles et couleurs : une rangée par couleur, les tailles côte à côte", () => {
    const pieces = ["S", "M"].flatMap((t) => ["Noir", "Beige"].map((c) => ({ cle: `${t}|${c}`, valeurs: [t, c] })));
    expect(groupesDeStock(["Taille", "Couleur"], pieces)).toEqual([
      { titre: "Noir", cases: [{ cle: "S|Noir", libelle: "S" }, { cle: "M|Noir", libelle: "M" }] },
      { titre: "Beige", cases: [{ cle: "S|Beige", libelle: "S" }, { cle: "M|Beige", libelle: "M" }] },
    ]);
  });

  test("ni taille ni pointure : la dernière chose qui change fait les colonnes ; une valeur manquante reste vide", () => {
    expect(groupesDeStock(["Couleur", "Matière"], [{ cle: "x", valeurs: ["Noir"] }])).toEqual([{ titre: "Noir", cases: [{ cle: "x", libelle: "" }] }]);
  });
});

describe("ce que ce fichier entraîne dans le navigateur", () => {
  test("aucun texte de la vitrine : les écrans du commerçant le lisent, et resteraient lourds pour rien", async () => {
    const vus = new Set<string>();
    const suivre = async (chemin: string) => {
      if (vus.has(chemin)) return;
      vus.add(chemin);
      const texte = await Bun.file(new URL(`../../src/lib/${chemin}.ts`, import.meta.url)).text();
      for (const [, cible] of texte.matchAll(/^(?:import|export)(?! type)[^"]*from "@\/lib\/([^"]+)"/gm)) await suivre(cible);
    };
    await suivre("gestion/mots");
    expect([...vus]).toEqual(["gestion/mots", "axes"]);
  });
});
