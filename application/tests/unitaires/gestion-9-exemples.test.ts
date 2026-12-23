import { describe, expect, test } from "bun:test";
import { referenceProposee } from "@/lib/gestion/catalogue";
import { exemplesProduit, metierDe } from "@/lib/gestion/exemples";
import { STRUCTURES } from "@/lib/theme";

/* Les exemples du formulaire « Nouveau produit », dans le métier de la
   boutique : reconnu par ses rayons (deux en commun), sinon par sa structure. */

describe("metierDe : le métier reconnu à ses rayons", () => {
  test("sans rayon, ou un seul rayon en commun : aucun métier", () => {
    expect(metierDe([])).toBeNull();
    expect(metierDe(["femme"])).toBeNull();
    expect(metierDe(["femme", "promotions", "nouveautes"])).toBeNull();
  });

  test("deux rayons en commun suffisent", () => {
    expect(metierDe(["femme", "homme"])).toBe("mode");
    expect(metierDe(["colliers", "bagues"])).toBe("bijoux");
    expect(metierDe(["valises-cabine", "valises-soute", "autre"])).toBe("bagages");
    expect(metierDe(["huiles-d-olive", "epices-et-harissa"])).toBe("alimentation");
    expect(metierDe(["quincaillerie", "jardin"])).toBe("outillage");
    expect(metierDe(["decoration", "luminaires"])).toBe("maison");
    expect(metierDe(["parfums", "maquillage"])).toBe("beaute");
    expect(metierDe(["smartphones", "tablettes"])).toBe("high_tech");
  });

  test("un rayon partagé (« accessoires ») compte pour chaque métier : le plus de rayons communs l'emporte", () => {
    expect(metierDe(["accessoires", "femme"])).toBe("mode");
    expect(metierDe(["accessoires", "smartphones", "audio"])).toBe("high_tech");
  });

  test("à égalité, le premier métier de la liste l'emporte (mode avant bijoux)", () => {
    expect(metierDe(["femme", "homme", "colliers", "bagues"])).toBe("mode");
  });

  test("l'adresse doit être exacte (pas de majuscules ni d'accents)", () => {
    expect(metierDe(["Femme", "Homme"])).toBeNull();
  });
});

describe("exemplesProduit : par structure", () => {
  test("l'éditorial (et toute structure inconnue) garde la valise du généraliste", () => {
    for (const code of ["editorial", "inconnu", null, undefined, 42]) {
      const e = exemplesProduit(code);
      expect(e.nom).toBe("Valise rigide ABS 4 roues");
      expect(e.sku).toBe("VAL-ABS");
      expect(e.skuDeclinaison).toBe("VAL-ABS-CAB-NOI");
    }
  });

  test("l'immersif : la mode (une robe en lin)", () => {
    expect(exemplesProduit("immersif")).toMatchObject({ nom: "Robe longue en lin", axes: ["Taille", "Couleur", "Matière"], skuDeclinaison: "ROB-LIN-S-ECR" });
  });

  test("technique et commerce : l'outillage (une perceuse)", () => {
    for (const code of ["technique", "commerce", "catalogue_technique"]) {
      expect(exemplesProduit(code)).toMatchObject({ nom: "Perceuse-visseuse sans fil 18 V", sku: "PER-18V", skuDeclinaison: "PER-18V-MAC-6MM" });
    }
  });

  test("le bento : la maison (une bougie) ; le monoproduit : la beauté (un sérum) ; le studio : le sur-mesure (une table)", () => {
    expect(exemplesProduit("bento")).toMatchObject({ nom: "Bougie parfumée en pot", skuDeclinaison: "BOU-POT-FLE-PET" });
    expect(exemplesProduit("monoproduit")).toMatchObject({ nom: "Sérum à l'huile de figue de Barbarie", skuDeclinaison: "SER-FIG-30M-NEU" });
    expect(exemplesProduit("studio")).toMatchObject({ nom: "Table basse sur mesure", skuDeclinaison: "TAB-MES-CHE-HUI" });
  });

  test("chaque structure a trois axes et trois listes de valeurs non vides", () => {
    for (const code of STRUCTURES) {
      const e = exemplesProduit(code);
      expect(e.axes).toHaveLength(3);
      expect(e.valeurs).toHaveLength(3);
      for (const v of e.valeurs) expect(v.split(",").every((x) => x.trim().length > 0)).toBe(true);
    }
  });
});

describe("exemplesProduit : le métier l'emporte sur la structure", () => {
  test("une bijouterie en immersif ne lit plus « Robe longue en lin »", () => {
    expect(exemplesProduit("immersif", ["colliers", "bracelets"])).toMatchObject({ nom: "Bracelet jonc en argent", sku: "BRA-JON", skuDeclinaison: "BRA-JON-S-ARG" });
  });

  test("le high-tech en commerce ne lit plus la perceuse", () => {
    expect(exemplesProduit("commerce", ["smartphones", "audio"])).toMatchObject({ nom: "Écouteurs sans fil", skuDeclinaison: "ECO-SF-NOI-STA" });
  });

  test("une épicerie fine lit l'huile d'olive de Sfax", () => {
    expect(exemplesProduit("editorial", ["huiles-d-olive", "dattes-et-fruits-secs"])).toMatchObject({ nom: "Huile d'olive extra vierge", skuDeclinaison: "HUI-OLV-50C-SFA" });
  });

  test("les métiers qui reprennent une structure en reprennent l'exemple", () => {
    expect(exemplesProduit("technique", ["femme", "homme"]).nom).toBe(exemplesProduit("immersif").nom);
    expect(exemplesProduit("technique", ["valises-cabine", "sacs-a-dos"]).nom).toBe(exemplesProduit("editorial").nom);
    expect(exemplesProduit("editorial", ["cuisine-et-table", "rangement"]).nom).toBe(exemplesProduit("bento").nom);
    expect(exemplesProduit("editorial", ["cheveux", "coffrets"]).nom).toBe(exemplesProduit("monoproduit").nom);
    expect(exemplesProduit("editorial", ["outillage-a-main", "protection"]).nom).toBe(exemplesProduit("technique").nom);
  });

  test("une libraire, une boutique pour enfants, un électroménager, une parapharmacie ont leurs exemples (alpha, 28/12)", () => {
    expect(exemplesProduit("editorial", ["romans", "jeunesse", "papeterie"]).nom).toBe("Le Petit Prince");
    expect(exemplesProduit("bento", ["bebe", "fille", "garcon"]).nom).toBe("Pyjama en coton");
    expect(exemplesProduit("technique", ["froid", "lavage", "cuisson"]).nom).toBe("Réfrigérateur combiné");
    expect(exemplesProduit("monoproduit", ["visage", "corps", "solaires", "hygiene"]).nom).toBe("Crème solaire visage");
  });

  test("un seul rayon reconnu ne suffit pas : la structure décide", () => {
    expect(exemplesProduit("bento", ["colliers"]).nom).toBe("Bougie parfumée en pot");
  });
});

describe("la référence d'exemple est le vrai calcul", () => {
  test("elle vaut referenceProposee(base, première valeur des deux premiers axes)", () => {
    for (const code of STRUCTURES) {
      const e = exemplesProduit(code);
      const premiere = (l: string) => l.split(",")[0].trim();
      expect(e.skuDeclinaison).toBe(referenceProposee(e.sku, [premiere(e.valeurs[0]), premiere(e.valeurs[1])]));
      expect(e.skuDeclinaison.startsWith(`${e.sku}-`)).toBe(true);
    }
  });

  test("l'objet rendu est neuf : le modifier ne change pas les exemples suivants", () => {
    const e = exemplesProduit("editorial");
    e.nom = "Modifié";
    expect(exemplesProduit("editorial").nom).toBe("Valise rigide ABS 4 roues");
  });
});
