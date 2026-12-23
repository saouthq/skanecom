import { describe, expect, test } from "bun:test";
import {
  FILTRES_VIDES,
  cheminFiltres,
  depuisFormulaire,
  estCanonique,
  litSegments,
  nombre,
  nombreFiltresActifs,
  puces,
  rayonDe,
  triSql,
  versCriteres,
  type Filtres,
} from "@/lib/filtres";

const f = (x: Partial<Filtres>): Filtres => ({ ...FILTRES_VIDES, options: {}, ...x });
const libelles = {
  enStock: "En stock",
  prix: (min: number | null, max: number | null) => `${min ?? "…"}–${max ?? "…"} TND`,
};

describe("nombre : un entier positif lu dans une adresse ou un champ", () => {
  test("un entier se lit tel quel", () => {
    expect(nombre("12")).toBe(12);
    expect(nombre("0")).toBe(0);
  });
  test("une décimale est tronquée vers le bas", () => {
    expect(nombre("12.9")).toBe(12);
  });
  test("vide, null, undefined : null", () => {
    expect(nombre("")).toBeNull();
    expect(nombre(null)).toBeNull();
    expect(nombre(undefined)).toBeNull();
  });
  test("négatif, texte, infini : null", () => {
    expect(nombre("-1")).toBeNull();
    expect(nombre("abc")).toBeNull();
    expect(nombre("Infinity")).toBeNull();
    expect(nombre("12abc")).toBeNull();
  });
  test("les espaces autour sont tolérés", () => {
    expect(nombre(" 40 ")).toBe(40);
  });
});

describe("litSegments : l'adresse d'une liste filtrée", () => {
  test("l'exemple de l'en-tête se lit entièrement", () => {
    const lu = litSegments(["couleur=Noir~Gris", "taille=Cabine%2055%20cm", "prix=100-300", "stock", "tri=prix-asc", "page=2"]);
    expect(lu).toEqual({
      options: { couleur: ["Gris", "Noir"], taille: ["Cabine 55 cm"] },
      enStock: true,
      minDinars: 100,
      maxDinars: 300,
      tri: "prix-asc",
      page: 2,
    });
  });
  test("sans segment : les filtres vides", () => {
    expect(litSegments(undefined)).toEqual(FILTRES_VIDES);
    expect(litSegments([])).toEqual(FILTRES_VIDES);
  });
  test("les axes sont triés, les valeurs triées à la française et dédoublonnées", () => {
    const lu = litSegments(["taille=M~L~M", "couleur=Écru~Bleu~ Bleu "]);
    expect(Object.keys(lu.options)).toEqual(["couleur", "taille"]);
    expect(lu.options.couleur).toEqual(["Bleu", "Écru"]);
    expect(lu.options.taille).toEqual(["L", "M"]);
  });
  test("le même axe écrit deux fois réunit ses valeurs", () => {
    expect(litSegments(["couleur=Noir", "couleur=Gris"]).options.couleur).toEqual(["Gris", "Noir"]);
  });
  test("un axe aux valeurs toutes vides disparaît", () => {
    expect(litSegments(["couleur=~ ~"]).options).toEqual({});
  });
  test("un axe mal formé (capitales, accents, trop long) est ignoré", () => {
    expect(litSegments(["Couleur=Noir", "matière=Cuir", `${"a".repeat(41)}=x`]).options).toEqual({});
  });
  test("six axes au plus, vingt valeurs au plus par axe", () => {
    const axes = ["a", "b", "c", "d", "e", "f", "g", "h"].map((x) => `${x}=v`);
    expect(Object.keys(litSegments(axes).options)).toEqual(["a", "b", "c", "d", "e", "f"]);
    const valeurs = Array.from({ length: 30 }, (_, i) => `v${String(i).padStart(2, "0")}`).join("~");
    expect(litSegments([`couleur=${valeurs}`]).options.couleur).toHaveLength(20);
  });
  test("un prix à l'envers est remis dans l'ordre", () => {
    const lu = litSegments(["prix=300-100"]);
    expect([lu.minDinars, lu.maxDinars]).toEqual([100, 300]);
  });
  test("une borne de prix peut manquer", () => {
    expect(litSegments(["prix=-300"])).toMatchObject({ minDinars: null, maxDinars: 300 });
    expect(litSegments(["prix=100-"])).toMatchObject({ minDinars: 100, maxDinars: null });
    expect(litSegments(["prix=abc-xyz"])).toMatchObject({ minDinars: null, maxDinars: null });
  });
  test("un tri inconnu revient au tri par défaut (nouveautés)", () => {
    expect(litSegments(["tri=hasard"]).tri).toBe("nouveautes");
    for (const t of ["prix-asc", "prix-desc", "nom"] as const) expect(litSegments([`tri=${t}`]).tri).toBe(t);
  });
  test("la page est bornée de 1 à 500", () => {
    expect(litSegments(["page=0"]).page).toBe(1);
    expect(litSegments(["page=-3"]).page).toBe(1);
    expect(litSegments(["page=abc"]).page).toBe(1);
    expect(litSegments(["page=9999"]).page).toBe(500);
    expect(litSegments(["page=3.7"]).page).toBe(3);
  });
  test("« stock » seul coche « en stock »", () => {
    expect(litSegments(["stock"]).enStock).toBe(true);
  });
  test("un encodage cassé (%E0) est lu tel quel, sans erreur", () => {
    expect(() => litSegments(["couleur=%E0"])).not.toThrow();
    expect(litSegments(["couleur=%E0"]).options.couleur).toEqual(["%E0"]);
  });
  test("un segment sans « = » autre que stock est ignoré", () => {
    expect(litSegments(["n-importe-quoi"])).toEqual(FILTRES_VIDES);
  });
});

describe("cheminFiltres : une seule adresse par liste", () => {
  test("sans filtre : la base seule", () => {
    expect(cheminFiltres("/catalogue", FILTRES_VIDES)).toBe("/catalogue");
  });
  test("l'exemple de l'en-tête, dans l'ordre canonique", () => {
    expect(
      cheminFiltres("/catalogue", f({
        options: { taille: ["Cabine 55 cm"], couleur: ["Noir", "Gris"] },
        enStock: true,
        minDinars: 100,
        maxDinars: 300,
        tri: "prix-asc",
        page: 2,
      })),
    ).toBe("/catalogue/couleur=Gris~Noir/taille=Cabine%2055%20cm/prix=100-300/stock/tri=prix-asc/page=2");
  });
  test("le tri par défaut et la page 1 sont omis", () => {
    expect(cheminFiltres("/catalogue", f({ tri: "nouveautes", page: 1, enStock: true }))).toBe("/catalogue/stock");
  });
  test("une borne absente laisse son côté vide", () => {
    expect(cheminFiltres("/catalogue", f({ minDinars: 50 }))).toBe("/catalogue/prix=50-");
    expect(cheminFiltres("/catalogue", f({ maxDinars: 80 }))).toBe("/catalogue/prix=-80");
  });
  test("un prix de 0 dinar est une borne, pas une absence", () => {
    expect(cheminFiltres("/catalogue", f({ minDinars: 0, maxDinars: 50 }))).toBe("/catalogue/prix=0-50");
  });
  test("les accents et barres obliques d'une valeur sont encodés", () => {
    expect(cheminFiltres("/categorie/valises", f({ options: { couleur: ["Écru/Beige"] } }))).toBe("/categorie/valises/couleur=%C3%89cru%2FBeige");
  });
  test("lire puis réécrire une adresse canonique la rend inchangée", () => {
    const adresse = "/catalogue/couleur=Gris~Noir/taille=Cabine%2055%20cm/prix=100-300/stock/tri=prix-desc/page=4";
    const segments = adresse.split("/").slice(2);
    expect(cheminFiltres("/catalogue", litSegments(segments))).toBe(adresse);
  });
  test("réécrire est idempotent", () => {
    const une = cheminFiltres("/catalogue", f({ options: { couleur: ["b", "a", "a"] }, minDinars: 9, maxDinars: 2 }));
    const deux = cheminFiltres("/catalogue", litSegments(une.split("/").slice(2)));
    expect(deux).toBe(une);
    expect(une).toBe("/catalogue/couleur=a~b/prix=2-9");
  });
});

describe("estCanonique : les segments reçus sont-ils déjà la forme unique ?", () => {
  test("une adresse canonique l'est", () => {
    const segs = ["couleur=Gris~Noir", "stock"];
    expect(estCanonique("/catalogue", segs, litSegments(segs))).toBe(true);
  });
  test("des valeurs dans le désordre ne le sont pas", () => {
    const segs = ["couleur=Noir~Gris"];
    expect(estCanonique("/catalogue", segs, litSegments(segs))).toBe(false);
  });
  test("une page 1 écrite ne l'est pas (elle s'omet)", () => {
    const segs = ["page=1"];
    expect(estCanonique("/catalogue", segs, litSegments(segs))).toBe(false);
  });
  test("sans segment, la base seule l'est", () => {
    expect(estCanonique("/catalogue", undefined, FILTRES_VIDES)).toBe(true);
    expect(estCanonique("/catalogue", [], FILTRES_VIDES)).toBe(true);
  });
  test("encodé ou déjà décodé, un segment se compare pareil", () => {
    const filtres = litSegments(["taille=Cabine%2055%20cm"]);
    expect(estCanonique("/catalogue", ["taille=Cabine%2055%20cm"], filtres)).toBe(true);
    expect(estCanonique("/catalogue", ["taille=Cabine 55 cm"], filtres)).toBe(true);
  });
  test("un segment en trop ne l'est pas", () => {
    expect(estCanonique("/catalogue", ["stock", "stock"], litSegments(["stock", "stock"]))).toBe(false);
  });
});

describe("depuisFormulaire : les paramètres envoyés à /filtrer", () => {
  test("les axes a.<axe>, le stock, les bornes et le tri", () => {
    const p = new URLSearchParams("a.couleur=Noir&a.couleur=Gris&a.taille=L&stock=1&min=50&max=200&tri=prix-desc");
    expect(depuisFormulaire(p)).toEqual({
      options: { couleur: ["Gris", "Noir"], taille: ["L"] },
      enStock: true,
      minDinars: 50,
      maxDinars: 200,
      tri: "prix-desc",
      page: 1,
    });
  });
  test("un formulaire vide donne les filtres vides", () => {
    expect(depuisFormulaire(new URLSearchParams(""))).toEqual(FILTRES_VIDES);
  });
  test("seul stock=1 coche « en stock »", () => {
    expect(depuisFormulaire(new URLSearchParams("stock=0")).enStock).toBe(false);
    expect(depuisFormulaire(new URLSearchParams("stock=1")).enStock).toBe(true);
  });
  test("des bornes inversées, négatives ou vides sont corrigées", () => {
    expect(depuisFormulaire(new URLSearchParams("min=300&max=100"))).toMatchObject({ minDinars: 100, maxDinars: 300 });
    expect(depuisFormulaire(new URLSearchParams("min=-5&max="))).toMatchObject({ minDinars: null, maxDinars: null });
  });
  test("un tri inconnu revient aux nouveautés", () => {
    expect(depuisFormulaire(new URLSearchParams("tri=pire")).tri).toBe("nouveautes");
  });
  test("une valeur vide d'un axe est écartée", () => {
    expect(depuisFormulaire(new URLSearchParams("a.couleur=&a.couleur=Noir")).options).toEqual({ couleur: ["Noir"] });
  });
  test("un paramètre inconnu est ignoré", () => {
    expect(depuisFormulaire(new URLSearchParams("couleur=Noir&page=3")).options).toEqual({});
  });
  test("une tranche cochée sans script (valeurs liées par « ~ ») est dépliée", () => {
    const p = new URLSearchParams("a.puissance=1300~1500~1700&a.puissance=2000");
    expect(depuisFormulaire(p).options).toEqual({ puissance: ["1300", "1500", "1700", "2000"] });
    expect(cheminFiltres("/catalogue", depuisFormulaire(p))).toBe("/catalogue/puissance=1300~1500~1700~2000");
  });
});

describe("versCriteres : les critères de public.liste_produits", () => {
  test("les dinars deviennent des millimes", () => {
    expect(versCriteres(f({ minDinars: 100, maxDinars: 300 }))).toEqual({ prix_min: 100_000, prix_max: 300_000 });
  });
  test("sans filtre : aucun critère", () => {
    expect(versCriteres(FILTRES_VIDES)).toEqual({});
  });
  test("le rayon, les options et le stock passent quand ils sont posés", () => {
    expect(versCriteres(f({ options: { couleur: ["Noir"] }, enStock: true }), "valises")).toEqual({
      rayon: "valises",
      options: { couleur: ["Noir"] },
      en_stock: true,
    });
  });
  test("une borne à 0 dinar reste un critère (0 millime)", () => {
    expect(versCriteres(f({ minDinars: 0 }))).toEqual({ prix_min: 0 });
  });
  test("un rayon vide n'est pas un critère", () => {
    expect(versCriteres(FILTRES_VIDES, "")).toEqual({});
  });
});

describe("triSql et nombreFiltresActifs", () => {
  test("le tri passe tel quel à la base", () => {
    expect(triSql(f({ tri: "nom" }))).toBe("nom");
  });
  test("chaque valeur cochée compte, le stock compte un, le prix compte un", () => {
    expect(nombreFiltresActifs(FILTRES_VIDES)).toBe(0);
    expect(nombreFiltresActifs(f({ options: { couleur: ["Gris", "Noir"], taille: ["L"] } }))).toBe(3);
    expect(nombreFiltresActifs(f({ enStock: true }))).toBe(1);
    expect(nombreFiltresActifs(f({ minDinars: 10, maxDinars: 90 }))).toBe(1);
    expect(nombreFiltresActifs(f({ maxDinars: 90 }))).toBe(1);
  });
  test("le tri et la page ne sont pas des filtres", () => {
    expect(nombreFiltresActifs(f({ tri: "prix-asc", page: 3 }))).toBe(0);
  });
});

describe("puces : chaque filtre actif se retire d'un geste", () => {
  const actifs = f({ options: { couleur: ["Gris", "Noir"] }, enStock: true, minDinars: 100, maxDinars: 300, tri: "prix-asc", page: 3 });

  test("une puce par valeur, puis le prix, puis le stock", () => {
    expect(puces("/catalogue", actifs, libelles).map((p) => p.libelle)).toEqual(["Gris", "Noir", "100–300 TND", "En stock"]);
  });
  test("chaque puce mène à la même liste sans ce critère, page 1, tri gardé", () => {
    const [gris, noir, prix, stock] = puces("/catalogue", actifs, libelles);
    expect(gris.url).toBe("/catalogue/couleur=Noir/prix=100-300/stock/tri=prix-asc");
    expect(noir.url).toBe("/catalogue/couleur=Gris/prix=100-300/stock/tri=prix-asc");
    expect(prix.url).toBe("/catalogue/couleur=Gris~Noir/stock/tri=prix-asc");
    expect(stock.url).toBe("/catalogue/couleur=Gris~Noir/prix=100-300/tri=prix-asc");
  });
  test("retirer la dernière valeur d'un axe retire l'axe", () => {
    const [seule] = puces("/catalogue", f({ options: { taille: ["L"] } }), libelles);
    expect(seule.url).toBe("/catalogue");
  });
  test("un libellé de valeur peut être fourni (« Taille : L »)", () => {
    const [p] = puces("/catalogue", f({ options: { taille: ["L"] } }), { ...libelles, valeur: (cle, v) => `${cle} : ${v}` });
    expect(p.libelle).toBe("taille : L");
  });
  test("une seule borne de prix fait aussi sa puce", () => {
    const liste = puces("/catalogue", f({ maxDinars: 50 }), libelles);
    expect(liste).toEqual([{ libelle: "…–50 TND", url: "/catalogue" }]);
  });
  test("sans filtre : aucune puce", () => {
    expect(puces("/catalogue", FILTRES_VIDES, libelles)).toEqual([]);
  });
});

test("rayonDe : le rayon d'une liste, lu dans son adresse (N012)", () => {
  expect(rayonDe("/categorie/valises")).toBe("valises");
  expect(rayonDe("/catalogue")).toBeUndefined();
});
