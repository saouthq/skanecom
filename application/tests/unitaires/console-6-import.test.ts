import { describe, expect, test } from "bun:test";
import {
  LIMITE_LIGNES,
  lisLignes,
  messageLigneImport,
  millimes,
  modeleCsv,
  sansAccents,
  slug,
  valeurCaracteristique,
  type AttributImport,
} from "@/lib/console/import";

/* L'import de catalogue (lib/console/import.ts) : du tableur du client aux
   lignes que la base vérifie. Le tableau est écrit ici comme un CSV « ; ». */

const tableau = (texte: string) => texte.trim().split("\n").map((l) => l.split(";"));

const PUISSANCE: AttributImport = { cle: "puissance", label: "Puissance", unite: "W", type: "nombre" };
const STOCKAGE: AttributImport = { cle: "stockage", label: "Stockage", unite: "Go", type: "texte" };
const TENSION: AttributImport = { cle: "tension_nominale", label: "Tension nominale", unite: null, type: "nombre" };

describe("sansAccents", () => {
  test("les accents tombent, les lettres restent", () => {
    expect(sansAccents("Référence à côté, ÉLÉGANCE, Ça")).toBe("Reference a cote, ELEGANCE, Ca");
  });
  test("les ligatures se décomposent : « Œuf » donne « Oeuf », pas « uf »", () => {
    expect(sansAccents("Œuf")).toBe("Oeuf");
    expect(sansAccents("cœur")).toBe("coeur");
    expect(sansAccents("Æsop et ex æquo")).toBe("Aesop et ex aequo");
    expect(sansAccents("Straße")).toBe("Strasse");
  });
  test("un texte vide reste vide", () => {
    expect(sansAccents("")).toBe("");
  });
});

describe("slug", () => {
  test("un nom de produit devient son adresse", () => {
    expect(slug("Perceuse à percussion 18 V")).toBe("perceuse-a-percussion-18-v");
    expect(slug("Œuf & Cœur")).toBe("oeuf-coeur");
  });
  test("ni tiret en tête, ni tiret en fin, ni tirets doublés", () => {
    expect(slug("  --Valise!!  rigide--  ")).toBe("valise-rigide");
  });
  test("coupé à 80 caractères par défaut, sans tiret final après la coupe", () => {
    expect(slug("a".repeat(100))).toHaveLength(80);
    expect(slug("abc def", 4)).toBe("abc");
  });
  test("un texte sans lettre ni chiffre n'a pas d'adresse", () => {
    expect(slug("!!! ???")).toBe("");
    expect(slug("")).toBe("");
  });
});

describe("millimes — un prix en dinars lu en millimes", () => {
  test("189 s'écrit 189000 millimes", () => {
    expect(millimes("189")).toBe(189_000);
  });
  test("189,000 (virgule décimale) vaut 189 dinars", () => {
    expect(millimes("189,000")).toBe(189_000);
  });
  test("189.5 (point décimal) vaut 189,500 TND", () => {
    expect(millimes("189.5")).toBe(189_500);
  });
  test("« 1 234,500 TND » : espaces de milliers et devise ôtés", () => {
    expect(millimes("1 234,500 TND")).toBe(1_234_500);
  });
  test("les espaces insécables (fines ou non) séparent aussi les milliers", () => {
    expect(millimes("1 234,5")).toBe(1_234_500);
    expect(millimes("1 234,5")).toBe(1_234_500);
  });
  test("point de milliers et virgule décimale : le dernier signe est la décimale", () => {
    expect(millimes("1.234,500")).toBe(1_234_500);
    expect(millimes("1,234.500")).toBe(1_234_500);
  });
  test("DT, d.t., dinar(s) et د.ت sont ôtés comme TND", () => {
    expect(millimes("189 DT")).toBe(189_000);
    expect(millimes("189 d.t.")).toBe(189_000);
    expect(millimes("12 dinars")).toBe(12_000);
    expect(millimes("1 dinar")).toBe(1_000);
    expect(millimes("45 د.ت")).toBe(45_000);
  });
  test("« 25, » laissé en route se lit 25 dinars", () => {
    expect(millimes("25,")).toBe(25_000);
    expect(millimes("25.")).toBe(25_000);
  });
  test("les chiffres arabes d'un téléphone se lisent (١٨٩٫٥ → 189,500 TND)", () => {
    expect(millimes("١٨٩٫٥")).toBe(189_500);
  });
  test("le millime est arrondi juste : 1.005 donne 1005, pas 1004", () => {
    expect(millimes("1.005")).toBe(1005);
    expect(millimes("0,001")).toBe(1);
    expect(millimes("0")).toBe(0);
  });
  test("une cellule vide ou la seule devise ne disent rien (null)", () => {
    expect(millimes("")).toBeNull();
    expect(millimes("   ")).toBeNull();
    expect(millimes("TND")).toBeNull();
  });
  test("un texte, un nombre négatif ou deux points de milliers sont illisibles (NaN)", () => {
    expect(millimes("gratuit")).toBeNaN();
    expect(millimes("-4")).toBeNaN();
    expect(millimes("1.234.567")).toBeNaN();
    expect(millimes("1,234,500")).toBeNaN();
  });
});

describe("valeurCaracteristique", () => {
  test("un nombre perd son unité : « 710 W » → 710", () => {
    expect(valeurCaracteristique("710 W", PUISSANCE)).toBe("710");
    expect(valeurCaracteristique("710w", PUISSANCE)).toBe("710");
  });
  test("un nombre s'écrit avec un point, sans espace de milliers", () => {
    expect(valeurCaracteristique("1 200 W", PUISSANCE)).toBe("1200");
    expect(valeurCaracteristique("1 200", PUISSANCE)).toBe("1200");
    expect(valeurCaracteristique("3,5", PUISSANCE)).toBe("3.5");
    expect(valeurCaracteristique("-12", PUISSANCE)).toBe("-12");
  });
  test("un nombre illisible, trop long ou trop précis rend undefined", () => {
    expect(valeurCaracteristique("douze", PUISSANCE)).toBeUndefined();
    expect(valeurCaracteristique("1.23456", PUISSANCE)).toBeUndefined();
    expect(valeurCaracteristique("1234567890", PUISSANCE)).toBeUndefined();
  });
  test("une unité aux caractères spéciaux est ôtée telle quelle (m³, l/100)", () => {
    expect(valeurCaracteristique("2,5 m³", { cle: "volume", label: "Volume", unite: "m³", type: "nombre" })).toBe("2.5");
    expect(valeurCaracteristique("6 l/100", { cle: "conso", label: "Conso", unite: "l/100", type: "nombre" })).toBe("6");
    expect(valeurCaracteristique("7 (x)", { cle: "x", label: "X", unite: "(x)", type: "nombre" })).toBe("7");
  });
  test("sans unité, un nombre reste lu", () => {
    expect(valeurCaracteristique(" 230 ", TENSION)).toBe("230");
  });
  test("un texte garde ses mots, espaces resserrés, unité finale ôtée, 80 caractères au plus", () => {
    const couleur: AttributImport = { cle: "finition", label: "Finition", unite: null, type: "texte" };
    expect(valeurCaracteristique("  Noir   mat  ", couleur)).toBe("Noir mat");
    expect(valeurCaracteristique("128 Go", STOCKAGE)).toBe("128");
    expect(valeurCaracteristique("x".repeat(120), couleur)).toHaveLength(80);
  });
});

describe("lisLignes — en-têtes", () => {
  test("un fichier vide ou blanc est dit vide", () => {
    expect(lisLignes([]).erreurs).toEqual(["Le fichier est vide."]);
    expect(lisLignes([["", " "], []]).erreurs).toEqual(["Le fichier est vide."]);
  });

  test("les en-têtes usuels sont reconnus, accents, majuscules et soulignés indifférents", () => {
    const r = lisLignes(tableau(`
DÉSIGNATION;SKU;EAN;Prix TTC (TND);Ancien prix;Qté;Catégorie;Marque;Descriptif;Poids (g);En ligne
Valise;V-1;6191234500016;189;220;3;Bagages;Delsey;Robuste;2600;oui`));
    expect(r.erreurs).toEqual([]);
    expect(r.axes).toEqual([]);
    const l = r.lignes[0];
    expect(l).toMatchObject({
      produit: "Valise", reference: "V-1", code_barres: "6191234500016", prix_millimes: 189_000, prix_barre_millimes: 220_000,
      stock: 3, marque: "Delsey", description: "Robuste", poids_grammes: 2600, publie: true,
    });
    expect(l.rayon).toEqual([{ nom: "Bagages", slug: "bagages" }]);
  });

  test("« Nom_du_produit » se lit « nom du produit »", () => {
    const r = lisLignes(tableau("Nom_du_produit;Ref;Prix\nSac;S-1;10"));
    expect(r.erreurs).toEqual([]);
    expect(r.lignes[0].produit).toBe("Sac");
  });

  test("les lignes blanches avant les en-têtes sont sautées, la ligne garde son numéro de tableur", () => {
    const r = lisLignes([["", ""], ["Produit", "Référence", "Prix"], ["", ""], ["Sac", "S-1", "10"]]);
    expect(r.lignes).toHaveLength(1);
    expect(r.lignes[0].ligne).toBe(4);
  });

  test("produit, référence et prix sont obligatoires", () => {
    const r = lisLignes(tableau("Marque;Stock\nDelsey;3"));
    expect(r.erreurs).toEqual([
      "Colonne obligatoire absente : « produit ».",
      "Colonne obligatoire absente : « reference ».",
      "Colonne obligatoire absente : « prix ».",
    ]);
    expect(r.lignes).toEqual([]);
  });

  test("la même colonne deux fois est refusée", () => {
    const r = lisLignes(tableau("Produit;Référence;Prix;Prix TTC\nSac;S-1;10;10"));
    expect(r.erreurs).toEqual(["La colonne « Prix TTC » apparaît deux fois."]);
  });

  test("un axe en double ou un en-tête sans lettre est refusé", () => {
    const r = lisLignes(tableau("Produit;Référence;Prix;Couleur;couleur;!!!\nSac;S-1;10;Noir;Noir;x"));
    expect(r.erreurs).toEqual(["Colonne « couleur » illisible ou en double.", "Colonne « !!! » illisible ou en double."]);
    expect(r.axes).toEqual([{ cle: "couleur", label: "Couleur", position: 0 }]);
  });

  test("toute autre colonne est un axe de variante, clé en [a-z0-9_]", () => {
    const r = lisLignes(tableau("Produit;Référence;Prix;Couleur;Taille de l'article; ;Conditionnement\nSac;S-1;10;Noir;M;;Lot de 2"));
    expect(r.axes).toEqual([
      { cle: "couleur", label: "Couleur", position: 0 },
      { cle: "taille_de_l_article", label: "Taille de l'article", position: 1 },
      { cle: "conditionnement", label: "Conditionnement", position: 2 },
    ]);
    expect(r.lignes[0].options).toEqual({ couleur: "Noir", taille_de_l_article: "M", conditionnement: "Lot de 2" });
  });

  test("six axes au plus : un septième est refusé, liste à l'appui", () => {
    const r = lisLignes(tableau("Produit;Référence;Prix;A;B;C;D;E;F;G\nSac;S-1;10;1;2;3;4;5;6;7"));
    expect(r.erreurs).toEqual(["Six axes de variante au plus (couleur, taille…) ; ce fichier en a 7 : A, B, C, D, E, F, G."]);
    expect(r.lignes).toEqual([]);
    expect(r.axes).toHaveLength(7);
  });

  test("sans ligne de produit sous les en-têtes, on le dit", () => {
    expect(lisLignes(tableau("Produit;Référence;Prix")).erreurs).toEqual(["Aucune ligne de produit sous les en-têtes."]);
  });
});

describe("lisLignes — les cellules", () => {
  const lis = (entetes: string, ...lignes: string[]) => lisLignes(tableau([entetes, ...lignes].join("\n")));

  test("les lignes vides sont sautées, une ligne courte ne plante pas", () => {
    const r = lisLignes([["Produit", "Référence", "Prix", "Couleur"], ["", "", "", ""], ["Sac", "S-1", "10"]]);
    expect(r.lignes).toHaveLength(1);
    expect(r.lignes[0].options).toEqual({});
  });

  test("nom, référence et prix manquants sont dits ligne par ligne", () => {
    const r = lis("Produit;Référence;Prix", ";;", "Sac;;");
    // (la première est vide : sautée)
    expect(r.lignes).toHaveLength(1);
    expect(r.lignes[0].erreurs).toEqual(["Référence manquante", "Prix manquant"]);
    const s = lis("Produit;Référence;Prix;Marque", ";S-1;12;Delsey");
    expect(s.lignes[0].erreurs).toEqual(["Nom du produit manquant"]);
  });

  test("un prix négatif est dit négatif, sans « Prix manquant » en plus", () => {
    const r = lis("Produit;Référence;Prix", "Sac;S-1;-4", "Sac;S-2;−4");
    expect(r.lignes[0].erreurs).toEqual(["Prix négatif : « -4 » — le prix doit être positif"]);
    expect(r.lignes[1].erreurs).toEqual(["Prix négatif : « −4 » — le prix doit être positif"]);
    expect(r.lignes[0].prix_millimes).toBeNull();
  });

  test("un prix illisible donne un exemple, sans « Prix manquant » en plus", () => {
    const r = lis("Produit;Référence;Prix", "Sac;S-1;gratuit");
    expect(r.lignes[0].erreurs).toEqual(["Prix illisible : « gratuit » (écrivez par exemple 189,000)"]);
  });

  test("le prix barré : lu en millimes, ou illisible", () => {
    const r = lis("Produit;Référence;Prix;Prix barré", "Sac;S-1;10;12,500", "Sac;S-2;10;beaucoup", "Sac;S-3;10;");
    expect(r.lignes[0].prix_barre_millimes).toBe(12_500);
    expect(r.lignes[1].erreurs).toEqual(["Prix barré illisible : « beaucoup »"]);
    expect(r.lignes[2].prix_barre_millimes).toBeNull();
  });

  test("le stock est un entier positif ; « 1 000 » vaut mille, « 12,0 » vaut douze", () => {
    const r = lis("Produit;Référence;Prix;Stock", "A;1;1;1 000", "A;2;1;12,0", "A;3;1;12,5", "A;4;1;-3", "A;5;1;", "A;6;1;٣");
    expect(r.lignes.map((l) => l.stock)).toEqual([1000, 12, null, null, null, 3]);
    expect(r.lignes[2].erreurs).toEqual(["Stock : un nombre entier positif est attendu, pas « 12,5 »"]);
    expect(r.lignes[3].erreurs).toEqual(["Stock : un nombre entier positif est attendu, pas « -3 »"]);
  });

  test("le code-barres : espaces ôtés, « .0 » d'un tableur ôté, notation scientifique refusée", () => {
    const r = lis("Produit;Référence;Prix;EAN", "A;1;1;6191 2345 00016", "A;2;1;3220610012345.0", "A;3;1;3,22061E+12", "A;4;1;12", "A;5;1;");
    expect(r.lignes[0].code_barres).toBe("6191234500016");
    expect(r.lignes[1].code_barres).toBe("3220610012345");
    expect(r.lignes[2].code_barres).toBeNull();
    expect(r.lignes[2].erreurs).toEqual(["Code-barres « 3,22061E+12 » : le tableur l'a arrondi. Passez la colonne en « Texte » et recollez les codes"]);
    expect(r.lignes[3].erreurs).toEqual(["Code-barres illisible : « 12 » (4 à 40 chiffres ou lettres)"]);
    expect(r.lignes[4].code_barres).toBeNull();
    expect(r.lignes[4].erreurs).toEqual([]);
  });

  test("le rayon : trois niveaux au plus, les niveaux vides ignorés", () => {
    const r = lis("Produit;Référence;Prix;Rayon", "A;1;1;Outillage > > Perceuses", "A;2;1;A > B > C > D", "A;3;1;!!! > Perceuses", "A;4;1;");
    expect(r.lignes[0].rayon).toEqual([{ nom: "Outillage", slug: "outillage" }, { nom: "Perceuses", slug: "perceuses" }]);
    expect(r.lignes[0].erreurs).toEqual([]);
    expect(r.lignes[1].rayon.map((x) => x.nom)).toEqual(["A", "B", "C"]);
    expect(r.lignes[1].erreurs).toEqual(["Rayon : trois niveaux au plus (Bagages > Valises > Cabine), pas « A > B > C > D »"]);
    expect(r.lignes[2].erreurs).toEqual(["Rayon illisible : « !!! > Perceuses »"]);
    expect(r.lignes[3].rayon).toEqual([]);
  });

  test("le même sous-rayon sous deux parents : le premier garde son adresse, le suivant y ajoute son parent", () => {
    const r = lis("Produit;Référence;Prix;Rayon",
      "Mocassin F;F-1;1;Femme > Mocassins", "Mocassin H;H-1;1;Homme > Mocassins", "Mocassin H2;H-2;1;Homme > Mocassins", "Mocassin F2;F-2;1;Femme > Mocassins");
    expect(r.lignes.map((l) => l.rayon[1].slug)).toEqual(["mocassins", "mocassins-homme", "mocassins-homme", "mocassins"]);
    expect(r.lignes.map((l) => l.rayon[0].slug)).toEqual(["femme", "homme", "homme", "femme"]);
  });

  test("trois parents différents à deux niveaux : trois adresses distinctes", () => {
    const r = lis("Produit;Référence;Prix;Rayon", "A;1;1;Femme > Mocassins", "B;2;1;Homme > Mocassins", "C;3;1;Enfant > Mocassins");
    expect(r.lignes.map((l) => l.rayon[1].slug)).toEqual(["mocassins", "mocassins-homme", "mocassins-enfant"]);
  });

  /* Le contrôle de la base (console_preparer_import) : une adresse de rayon n'a qu'un parent, l'adresse
     de l'élément précédent du chemin. Rejoué ici : les adresses qui en ont plusieurs. */
  const adressesAPlusieursParents = (lignes: ReturnType<typeof lisLignes>["lignes"]) => {
    const parents = new Map<string, Set<string>>();
    for (const l of lignes) l.rayon.forEach((r, i) => {
      if (!parents.has(r.slug)) parents.set(r.slug, new Set());
      parents.get(r.slug)!.add(i === 0 ? "" : l.rayon[i - 1].slug);
    });
    return [...parents].filter(([, p]) => p.size > 1).map(([s]) => s);
  };

  test("à trois niveaux, « Mocassins » sous trois « Chaussures » différentes : trois adresses distinctes, l'import passe", () => {
    const r = lis("Produit;Référence;Prix;Rayon",
      "Mocassin F;F-1;100;Femme > Chaussures > Mocassins", "Mocassin H;H-1;100;Homme > Chaussures > Mocassins",
      "Mocassin E;E-1;100;Enfant > Chaussures > Mocassins", "Mocassin E2;E-2;100;Enfant > Chaussures > Mocassins");
    // Avant la correction : « mocassins-chaussures » sous « chaussures-homme » ET sous « chaussures-enfant ».
    expect(r.lignes.map((l) => l.rayon.map((x) => x.slug))).toEqual([
      ["femme", "chaussures", "mocassins"],
      ["homme", "chaussures-homme", "mocassins-chaussures-homme"],
      ["enfant", "chaussures-enfant", "mocassins-chaussures-enfant"],
      ["enfant", "chaussures-enfant", "mocassins-chaussures-enfant"],
    ]);
    // Les noms, eux, restent ceux du fichier.
    expect(r.lignes.map((l) => l.rayon[2].nom)).toEqual(["Mocassins", "Mocassins", "Mocassins", "Mocassins"]);
    expect(adressesAPlusieursParents(r.lignes)).toEqual([]);
  });

  test("une adresse de sous-rayon déjà prise sous un autre parent reçoit un numéro, jamais un doublon", () => {
    // Un nom de 60 caractères : y ajouter le parent ne change rien une fois coupé à 60.
    const long = "Mocassins en cuir veritable cousus main semelle gomme souple";
    expect(slug(long, 60)).toHaveLength(60);
    const r = lis("Produit;Référence;Prix;Rayon",
      `A;1;1;Femme > ${long}`, `B;2;1;Homme > ${long}`, `C;3;1;Enfant > ${long}`, `D;4;1;Homme > ${long}`);
    const adresses = r.lignes.map((l) => l.rayon[1].slug);
    expect(adresses[0]).toBe(slug(long, 60));
    expect(adresses[1]).toBe(`${slug(long, 58)}-2`);
    expect(adresses[2]).toBe(`${slug(long, 58)}-3`);
    expect(adresses[3]).toBe(adresses[1]);
    expect(adresses.every((a) => a.length <= 60 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(a))).toBe(true);
    expect(adressesAPlusieursParents(r.lignes)).toEqual([]);
  });

  test("le poids : grammes par défaut, kilos si l'en-tête ou la cellule le dit", () => {
    const r = lis("Produit;Référence;Prix;Poids", "A;1;1;500", "A;2;1;500 g", "A;3;1;1,5 kg", "A;4;1;lourd", "A;5;1;");
    expect(r.lignes.map((l) => l.poids_grammes)).toEqual([500, 500, 1500, null, null]);
    expect(r.lignes[3].erreurs).toEqual(["Poids illisible : « lourd »"]);
    const k = lis("Produit;Référence;Prix;Poids (kg)", "A;1;1;2,6", "A;2;1;0.35");
    expect(k.lignes.map((l) => l.poids_grammes)).toEqual([2600, 350]);
  });

  test("publié : oui, non, x, 1, vrai… ; vide ne dit rien ; autre chose est refusé", () => {
    const r = lis("Produit;Référence;Prix;Publié", "A;1;1;Oui", "A;2;1;NON", "A;3;1;x", "A;4;1;0", "A;5;1;Vrai", "A;6;1;", "A;7;1;peut-être");
    expect(r.lignes.map((l) => l.publie)).toEqual([true, false, true, false, true, null, null]);
    expect(r.lignes[6].erreurs).toEqual(["Publié : « oui » ou « non », pas « peut-être »"]);
  });

  test("marque et description : vides, elles restent null (un import partiel n'efface rien)", () => {
    const r = lis("Produit;Référence;Prix;Marque;Description", "A;1;1;;", "A;2;1;Delsey;Coque ABS");
    expect(r.lignes[0]).toMatchObject({ marque: null, description: null });
    expect(r.lignes[1]).toMatchObject({ marque: "Delsey", description: "Coque ABS" });
  });

  test("les longueurs sont bornées : nom 200, référence 64, marque et option 80, description 5000", () => {
    const r = lisLignes([
      ["Produit", "Référence", "Prix", "Marque", "Description", "Couleur"],
      ["n".repeat(300), "r".repeat(100), "1", "m".repeat(100), "d".repeat(6000), "c".repeat(100)],
    ]);
    const l = r.lignes[0];
    expect(l.produit).toHaveLength(200);
    expect(l.reference).toHaveLength(64);
    expect(l.marque).toHaveLength(80);
    expect(l.description).toHaveLength(5000);
    expect(l.options.couleur).toHaveLength(80);
  });

  test("l'adresse du produit vient de son nom, à défaut de sa référence", () => {
    const r = lis("Produit;Référence;Prix", "Valise à roulettes;V-1;1", "!!!;VAL-55-NOIR;1");
    expect(r.lignes[0].produit_slug).toBe("valise-a-roulettes");
    expect(r.lignes[1].produit_slug).toBe("val-55-noir");
  });

  test(`au-delà de ${LIMITE_LIGNES} lignes, l'import s'arrête et demande de découper`, () => {
    const t: string[][] = [["Produit", "Référence", "Prix"]];
    for (let i = 0; i < LIMITE_LIGNES + 3; i++) t.push(["Sac", `S-${i}`, "10"]);
    const r = lisLignes(t);
    expect(r.lignes).toHaveLength(LIMITE_LIGNES);
    expect(r.erreurs).toEqual([`Plus de ${LIMITE_LIGNES} lignes : découpez le fichier.`]);
  });
});

describe("lisLignes — les caractéristiques de la boutique", () => {
  test("« Puissance (W) », « Puissance en W » ou la clé elle-même désignent la caractéristique", () => {
    for (const entete of ["Puissance", "Puissance (W)", "Puissance W", "Puissance en W", "puissance"]) {
      const r = lisLignes([["Produit", "Référence", "Prix", entete], ["Perceuse", "P-1", "100", "710 W"]], [PUISSANCE]);
      expect(r.axes).toEqual([]);
      expect(r.caracteristiques).toEqual([PUISSANCE]);
      expect(r.lignes[0].caracteristiques).toEqual({ puissance: "710" });
    }
  });

  test("une clé à souligné se reconnaît écrite avec des espaces", () => {
    const r = lisLignes([["Produit", "Référence", "Prix", "TENSION NOMINALE"], ["Perceuse", "P-1", "100", "230"]], [TENSION]);
    expect(r.lignes[0].caracteristiques).toEqual({ tension_nominale: "230" });
  });

  test("un nombre illisible est dit, la cellule vide ne dit rien", () => {
    const r = lisLignes([["Produit", "Référence", "Prix", "Puissance"], ["Perceuse", "P-1", "100", "forte"], ["Perceuse", "P-2", "100", ""]], [PUISSANCE]);
    expect(r.lignes[0].erreurs).toEqual(["« Puissance » : un nombre est attendu, pas « forte »"]);
    expect(r.lignes[1].erreurs).toEqual([]);
    expect(r.lignes[1].caracteristiques).toEqual({});
  });

  test("un texte réduit à son unité ne remplit rien et ne se plaint pas", () => {
    const r = lisLignes([["Produit", "Référence", "Prix", "Stockage"], ["Téléphone", "T-1", "900", "Go"]], [STOCKAGE]);
    expect(r.lignes[0].caracteristiques).toEqual({});
    expect(r.lignes[0].erreurs).toEqual([]);
  });

  test("la même caractéristique deux fois est refusée", () => {
    const r = lisLignes([["Produit", "Référence", "Prix", "Puissance", "Puissance (W)"], ["P", "1", "1", "1", "1"]], [PUISSANCE]);
    expect(r.erreurs).toEqual(["La colonne « Puissance (W) » apparaît deux fois."]);
  });

  test("« 710 W » et « 710 » sur deux lignes d'un produit : la même valeur, la caractéristique reste", () => {
    const r = lisLignes([
      ["Produit", "Référence", "Prix", "Puissance"],
      ["Perceuse", "P-1", "100", "710 W"],
      ["Perceuse", "P-2", "100", "710"],
    ], [PUISSANCE]);
    expect(r.axes).toEqual([]);
    expect(r.caracteristiques).toEqual([PUISSANCE]);
    expect(r.lignes.map((l) => l.caracteristiques)).toEqual([{ puissance: "710" }, { puissance: "710" }]);
  });

  test("une caractéristique qui change d'une ligne à l'autre d'un produit devient un axe de variante", () => {
    const r = lisLignes([
      ["Produit", "Référence", "Prix", "Couleur", "Stockage"],
      ["iPhone 15", "IP-128", "3000", "Noir", "128 Go"],
      ["iPhone 15", "IP-256", "3500", "Noir", "256 Go"],
      ["Galaxy", "GA-1", "2000", "Bleu", "128 Go"],
    ], [STOCKAGE]);
    expect(r.erreurs).toEqual([]);
    expect(r.caracteristiques).toEqual([]);
    expect(r.axes).toEqual([{ cle: "couleur", label: "Couleur", position: 0 }, { cle: "stockage", label: "Stockage", position: 1 }]);
    expect(r.lignes.map((l) => l.options.stockage)).toEqual(["128 Go", "256 Go", "128 Go"]);
    expect(r.lignes.every((l) => Object.keys(l.caracteristiques).length === 0)).toBe(true);
  });

  test("devenue axe, une caractéristique numérique ne se plaint plus de ses valeurs non numériques", () => {
    const r = lisLignes([
      ["Produit", "Référence", "Prix", "Puissance"],
      ["Perceuse", "P-1", "100", "710 W"],
      ["Perceuse", "P-2", "120", "forte"],
    ], [PUISSANCE]);
    expect(r.axes.map((a) => a.cle)).toEqual(["puissance"]);
    expect(r.lignes[1].erreurs).toEqual([]);
    expect(r.lignes[1].options).toEqual({ puissance: "forte" });
  });

  test("avec déjà six axes, une caractéristique qui varie reste une caractéristique", () => {
    const r = lisLignes([
      ["Produit", "Référence", "Prix", "A", "B", "C", "D", "E", "F", "Puissance"],
      ["Perceuse", "P-1", "100", "1", "1", "1", "1", "1", "1", "710"],
      ["Perceuse", "P-2", "100", "2", "2", "2", "2", "2", "2", "800"],
    ], [PUISSANCE]);
    expect(r.axes).toHaveLength(6);
    expect(r.caracteristiques).toEqual([PUISSANCE]);
    expect(r.lignes.map((l) => l.caracteristiques.puissance)).toEqual(["710", "800"]);
  });

  test("une caractéristique écrite sous sa clé et sous son nom dans deux colonnes est en double", () => {
    const couleurAttr: AttributImport = { cle: "teinte", label: "Couleur", unite: null, type: "texte" };
    const r = lisLignes([
      ["Produit", "Référence", "Prix", "Teinte", "Couleur"],
      ["Sac", "S-1", "10", "Noir", "Noir"],
    ], [couleurAttr]);
    expect(r.erreurs).toEqual(["La colonne « Couleur » apparaît deux fois."]);
  });

  test("une caractéristique qui varie mais dont la clé d'axe est déjà prise reste une caractéristique", () => {
    const couleurAttr: AttributImport = { cle: "teinte", label: "Couleur", unite: null, type: "texte" };
    const r = lisLignes([
      // « Couleur ! » n'est pas le nom de la caractéristique : c'est un axe, de clé « couleur ».
      ["Produit", "Référence", "Prix", "Teinte", "Couleur !"],
      ["Sac", "S-1", "10", "Noir", "Noir"],
      ["Sac", "S-2", "10", "Bleu", "Bleu"],
    ], [couleurAttr]);
    expect(r.erreurs).toEqual([]);
    expect(r.axes).toEqual([{ cle: "couleur", label: "Couleur !", position: 0 }]);
    expect(r.caracteristiques).toEqual([couleurAttr]);
    expect(r.lignes.map((l) => l.caracteristiques.teinte)).toEqual(["Noir", "Bleu"]);
  });
});

describe("modeleCsv", () => {
  test("le modèle à télécharger : en-têtes et deux exemples, fins de ligne Windows", () => {
    const csv = modeleCsv();
    expect(csv.endsWith("\r\n")).toBe(true);
    const lignes = csv.split("\r\n").filter(Boolean);
    expect(lignes).toHaveLength(3);
    expect(lignes[0]).toBe("Produit;Référence;Code-barres;Prix;Prix barré;Stock;Rayon;Marque;Description;Poids (kg);Couleur;Taille");
  });

  test("le modèle se relit sans une erreur, et dit ce qu'il montre", () => {
    const r = lisLignes(modeleCsv().split("\r\n").filter(Boolean).map((l) => l.split(";")));
    expect(r.erreurs).toEqual([]);
    expect(r.axes).toEqual([{ cle: "couleur", label: "Couleur", position: 0 }, { cle: "taille", label: "Taille", position: 1 }]);
    expect(r.lignes.map((l) => l.erreurs)).toEqual([[], []]);
    const [a, b] = r.lignes;
    expect(a).toMatchObject({
      ligne: 2, produit: "Valise rigide 4 roues", produit_slug: "valise-rigide-4-roues", reference: "VAL-55-NOIR",
      code_barres: "6191234500016", prix_millimes: 189_000, prix_barre_millimes: null, stock: 12, marque: "Maymar",
      description: "Coque ABS, roues 360°", poids_grammes: 2600, publie: null, options: { couleur: "Noir", taille: "Cabine 55 cm" },
    });
    expect(a.rayon).toEqual([{ nom: "Bagages", slug: "bagages" }, { nom: "Valises", slug: "valises" }]);
    expect(b).toMatchObject({ ligne: 3, prix_millimes: 259_000, prix_barre_millimes: 289_000, stock: 6, description: null, poids_grammes: 3400 });
  });
});

describe("messageLigneImport", () => {
  test("deux lignes sans option qui les distingue : on dit quoi faire", () => {
    expect(messageLigneImport("Même combinaison () que la ligne 2")).toBe(
      "Le même produit qu'à la ligne 2, sans option qui les distingue : ajoutez une colonne d'option (Taille, Couleur…) et remplissez-la, ou fusionnez les deux lignes.",
    );
    expect(messageLigneImport("Même combinaison (  ) que la ligne 14 (référence X)")).toContain("à la ligne 14,");
  });
  test("deux lignes aux mêmes options : l'une est en double", () => {
    expect(messageLigneImport("Même combinaison (couleur: Noir, taille: M) que la ligne 7")).toBe(
      "Le même produit, avec les mêmes options (couleur: Noir, taille: M), qu'à la ligne 7 : une des deux lignes est en double.",
    );
  });
  test("tout autre message passe tel quel", () => {
    expect(messageLigneImport("Prix manquant")).toBe("Prix manquant");
    expect(messageLigneImport("")).toBe("");
  });
});
