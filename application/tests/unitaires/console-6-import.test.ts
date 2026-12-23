import { describe, expect, test } from "bun:test";
import {
  codeAbime,
  LIMITE_LIGNES,
  lisLignes,
  millimes,
  modeleCsv,
  referenceProposee,
  sansAccents,
  slug,
  valeurCaracteristique,
  type AttributImport,
} from "@/lib/console/import";
import { rapproche, trouveEntete, type Cible } from "@/lib/console/import-colonnes";

/* L'import de catalogue (lib/console/import.ts) : du tableur du client aux
   lignes que la base vérifie. Le tableau est écrit ici comme un CSV « ; ». */

const tableau = (texte: string) => texte.trim().split("\n").map((l) => l.split(";"));

/** Le tableau lu avec les colonnes proposées d'office ; `choix` : ce que le commerçant corrige, par nom de colonne. */
function lit(lignes: string[][], attributs: AttributImport[] = [], choix: Record<string, Cible> = {}, lieux: { id: string; nom: string }[] = []) {
  const entete = trouveEntete(lignes);
  const colonnes = rapproche(lignes, entete, { attributs, lieux }).map((c) => (choix[c.nom] ? { ...c, cible: choix[c.nom] } : c));
  return lisLignes(lignes, entete, colonnes, attributs);
}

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

/* Le cahier d'une commerçante, recopié : ni référence, ni code-barres (alpha, nadia N071). */
describe("un fichier sans référence", () => {
  const CAHIER = tableau(`Article;Taille;Couleur;Prix;Quantité;Rayon
Foulard soie motifs;;Rouge;35,000;4;Accessoires
Foulard soie motifs;;Bleu;35,000;3;Accessoires
Ceinture cuir tressée;80;;42dt;2;Accessoires > Ceintures
Bonnet laine;;;gratuit;2;Accessoires
;;;12;1;`);

  test("il passe tel quel : les tailles et les couleurs font des versions, chaque ligne a une référence proposée", () => {
    const r = lit(CAHIER);
    expect(r.erreurs).toEqual([]);
    expect(r.axes.map((a) => a.cle)).toEqual(["taille", "couleur"]);
    expect(r.lignes.map((l) => [l.reference, l.reference_proposee])).toEqual([
      ["", "FOULARD-SOIE-MOTIFS-ROU"], ["", "FOULARD-SOIE-MOTIFS-BLE"], ["", "CEINTURE-CUIR-TRESSEE-80"], ["", "BONNET-LAINE"], ["", null],
    ]);
    expect(r.lignes[0]).toMatchObject({ produit: "Foulard soie motifs", options: { couleur: "Rouge" }, prix_millimes: 35_000, stock: 4 });
    expect(r.lignes[2]).toMatchObject({ options: { taille: "80" }, prix_millimes: 42_000 });
    expect(r.lignes[3].erreurs).toEqual(["Prix illisible : « gratuit » (écrivez par exemple 189,000)"]);
    expect(r.lignes[4].erreurs).toEqual(["Ni nom ni code-barres : on ne sait pas de quel article il s'agit"]);
  });

  test("un fichier qui a des références garde sa règle : une ligne sans la sienne est refusée", () => {
    const r = lit(tableau("Référence;Article;Prix\nA-1;Sac;10\n;Divers;1"));
    expect(r.lignes[1]).toMatchObject({ reference_proposee: null, erreurs: ["Référence manquante"] });
  });

  test("un libraire : l'ISBN est le code-barres et la référence, tirets ôtés ; abîmé par Excel, la ligne est refusée avec le geste", () => {
    const r = lit(tableau(`ISBN;Titre;Auteur;Éditeur;Prix public TTC
978-9973-19-001-1;L'Été des hirondelles;Leïla Mansour;Éditions du Phare;22,000
9,78997E+12;Dictionnaire de poche;Collectif;Éditions du Phare;28,000
9789970000000;Atlas;Collectif;Éditions du Phare;28,000
;Carnet ligné A5;;Papeterie du Lac;6,500`));
    expect(r.lignes[0]).toMatchObject({ code_barres: "9789973190011", reference_proposee: "9789973190011", marque: "Éditions du Phare", caracteristiques: { auteur: "Leïla Mansour" }, erreurs: [] });
    expect(r.lignes[1].erreurs).toEqual([expect.stringMatching(/^Code-barres « 9,78997E\+12 » abîmé par Excel : dans Excel, passez la colonne en « Texte »/)]);
    expect(r.lignes[2].erreurs).toHaveLength(1);
    expect(r.lignes[3]).toMatchObject({ code_barres: null, reference_proposee: "CARNET-LIGNE-A5", erreurs: [] });
  });

  test("dans la colonne des références aussi", () => {
    expect(lit(tableau("Référence;Titre;Prix\n9,78997E+12;Dictionnaire;28")).lignes[0].erreurs).toEqual([expect.stringContaining("abîmée par Excel")]);
  });
});

describe("codeAbime", () => {
  test("la notation d'un tableur, ou des zéros à la place des derniers chiffres", () => {
    expect(["9,78E+12", "9.78997E12", "9789970000000", " 3,2 E+12"].map(codeAbime)).toEqual([true, true, true, true]);
    // (celui-ci finit par des zéros, mais sa clé tombe juste : c'est un vrai code)
    expect(["9789973190011", "6191000000000", "VAL-1E", "", "6190300000003"].map(codeAbime)).toEqual([false, true, false, false, false]);
  });
});

describe("referenceProposee", () => {
  test("le nom, puis trois lettres par version ; sans lettre latine, REF", () => {
    expect(referenceProposee("Valise cabine", ["Gris", "", "Noir mat"])).toBe("VALISE-CABINE-GRI-NOI");
    expect(referenceProposee("حقيبة", [])).toBe("REF");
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

describe("lisLignes — les colonnes choisies", () => {
  test("les noms usuels sont reconnus, accents, majuscules et soulignés indifférents", () => {
    const r = lit(tableau(`
DÉSIGNATION;SKU;EAN;Prix TTC (TND);Ancien prix;Qté;Catégorie;Marque;Descriptif;Poids (g);En ligne
Valise;V-1;6191234500016;189;220;3;Bagages;Delsey;Robuste;2600;oui`));
    expect(r.erreurs).toEqual([]);
    expect(r.axes).toEqual([]);
    const l = r.lignes[0];
    expect(l).toMatchObject({
      produit: "Valise", reference: "V-1", code_barres: "6191234500016", prix_millimes: 189_000, prix_barre_millimes: 220_000,
      stock: 3, stock_a_vendre: false, marque: "Delsey", description: "Robuste", poids_grammes: 2600, publie: true, erreurs: [], alertes: [],
    });
    expect(l.rayon).toEqual([{ nom: "Bagages", slug: "bagages" }]);
  });

  test("les lignes de titre et les lignes blanches sont sautées, la ligne garde son numéro de tableur", () => {
    const r = lit([["Quincaillerie Khelil, liste des articles"], ["", ""], ["Produit", "Référence", "Prix"], ["", ""], ["Sac", "S-1", "10"]]);
    expect(r.lignes).toHaveLength(1);
    expect(r.lignes[0].ligne).toBe(5);
  });

  test("une couleur fait une version ; une colonne inconnue est ignorée, sauf si on la choisit", () => {
    const t = tableau("Produit;Référence;Prix;Couleur;Emplacement;Taille de l'article\nSac;S-1;10;Noir;A12;M");
    expect(lit(t).axes).toEqual([{ cle: "couleur", label: "Couleur", position: 0 }]);
    expect(lit(t).lignes[0].options).toEqual({ couleur: "Noir" });
    const r = lit(t, [], { "Taille de l'article": "axe" });
    expect(r.axes).toEqual([{ cle: "couleur", label: "Couleur", position: 0 }, { cle: "taille_de_l_article", label: "Taille de l'article", position: 1 }]);
    expect(r.lignes[0].options).toEqual({ couleur: "Noir", taille_de_l_article: "M" });
  });

  test("« Déclinaison : Taille » (le modèle, l'export) se reconnaît toute seule", () => {
    const r = lit(tableau("Produit;Référence;Prix;Déclinaison : Taille\nSac;S-1;10;M"));
    expect(r.axes).toEqual([{ cle: "taille", label: "Taille", position: 0 }]);
  });

  test("deux déclinaisons du même nom, ou sans lettre : refusées", () => {
    const r = lit(tableau("Produit;Référence;Prix;Couleur;couleur;!!!\nSac;S-1;10;Noir;Noir;x"), [], { Couleur: "axe", couleur: "axe", "!!!": "axe" });
    expect(r.erreurs).toEqual(["La colonne de versions « couleur » est illisible, ou choisie deux fois.", "La colonne de versions « !!! » est illisible, ou choisie deux fois."]);
    expect(r.lignes).toEqual([]);
  });

  test("six déclinaisons au plus par article ; un catalogue entier peut en compter davantage", () => {
    const choix = { A: "axe", B: "axe", C: "axe", D: "axe", E: "axe", F: "axe", G: "axe" };
    const r = lit(tableau("Produit;Référence;Prix;A;B;C;D;E;F;G\nSac;S-1;10;1;2;3;4;5;6;7\nVis;V-1;10;;;;;;;9"), [], choix);
    expect(r.erreurs).toEqual([]);
    expect(r.lignes.map((l) => l.erreurs)).toEqual([["Six colonnes de versions au plus pour un article (taille, couleur…)"], []]);
    const noms = Array.from({ length: 31 }, (_, i) => `Axe${i}`);
    expect(lit([["Produit", "Référence", "Prix", ...noms], ["a", "b", "1"]], [], Object.fromEntries(noms.map((n) => [n, "axe"]))).erreurs).toEqual(["Trente colonnes de versions au plus dans un fichier ; vous en avez choisi 31."]);
  });

  test("sans article sous les noms de colonnes, on le dit", () => {
    expect(lit(tableau("Produit;Référence;Prix")).erreurs).toEqual(["Aucun article sous la ligne des noms de colonnes."]);
  });

  test("un fichier sans noms de colonnes : la première ligne est un article", () => {
    const t = tableau("ART1;Vis;4,500\nART2;Clou;2,000");
    const colonnes = rapproche(t, -1, { attributs: [], lieux: [] }).map((c, i) => ({ ...c, cible: ["reference", "produit", "prix"][i] }));
    expect(colonnes.map((c) => c.nom)).toEqual(["Colonne 1", "Colonne 2", "Colonne 3"]);
    const r = lisLignes(t, -1, colonnes);
    expect(r.lignes.map((l) => [l.ligne, l.reference, l.prix_millimes])).toEqual([[1, "ART1", 4500], [2, "ART2", 2000]]);
  });

  test("un fichier « référence + une colonne » : le reste reste vide, la base ne change que ça", () => {
    const r = lit(tableau("Référence;Poids (kg)\nART1;2,6"));
    expect(r.erreurs).toEqual([]);
    expect(r.lignes[0]).toMatchObject({ reference: "ART1", poids_grammes: 2600, produit: "", produit_slug: "", prix_millimes: null, stock: null, erreurs: [], alertes: [] });
  });
});

describe("lisLignes — les cellules", () => {
  const lis = (entetes: string, ...lignes: string[]) => lit(tableau([entetes, ...lignes].join("\n")));

  test("les lignes vides sont sautées, une ligne courte ne plante pas", () => {
    const r = lit([["Produit", "Référence", "Prix", "Couleur"], ["", "", "", ""], ["Sac", "S-1", "10"]], [], { Couleur: "axe" });
    expect(r.lignes).toHaveLength(1);
    expect(r.lignes[0].options).toEqual({});
  });

  test("sans référence, la ligne est refusée ; un nom ou un prix absent, la base seule en juge (l'article est peut-être déjà là)", () => {
    const r = lis("Produit;Référence;Prix;Marque", ";;;", "Sac;;;", ";S-1;12;Delsey", "Sac;S-2;;");
    // (la première est vide : sautée)
    expect(r.lignes).toHaveLength(3);
    expect(r.lignes.map((l) => l.erreurs)).toEqual([["Référence manquante"], [], []]);
  });

  test("un prix négatif est dit négatif", () => {
    const r = lis("Produit;Référence;Prix", "Sac;S-1;-4", "Sac;S-2;−4");
    expect(r.lignes[0].erreurs).toEqual(["Prix négatif : « -4 », le prix doit être positif"]);
    expect(r.lignes[1].erreurs).toEqual(["Prix négatif : « −4 », le prix doit être positif"]);
    expect(r.lignes[0].prix_millimes).toBeNull();
  });

  test("un prix illisible donne un exemple", () => {
    const r = lis("Produit;Référence;Prix", "Sac;S-1;gratuit");
    expect(r.lignes[0].erreurs).toEqual(["Prix illisible : « gratuit » (écrivez par exemple 189,000)"]);
  });

  test("le prix barré : lu en millimes, ou illisible et laissé de côté", () => {
    const r = lis("Produit;Référence;Prix;Prix barré", "Sac;S-1;10;12,500", "Sac;S-2;10;beaucoup", "Sac;S-3;10;");
    expect(r.lignes[0].prix_barre_millimes).toBe(12_500);
    expect(r.lignes[1].erreurs).toEqual([]);
    expect(r.lignes[1].alertes).toEqual(["Prix barré illisible : « beaucoup », laissé de côté"]);
    expect(r.lignes[2].prix_barre_millimes).toBeNull();
  });

  test("prix HT, prix pro et prix d'achat : en millimes, chacun à sa place", () => {
    const r = lis("Produit;Référence;PV HT;Prix pro;PA HT", "Sac;S-1;10;9,500;4,2", "Sac;S-2;?;?;?");
    expect(r.lignes[0]).toMatchObject({ prix_millimes: null, prix_ht_millimes: 10_000, prix_pro_millimes: 9500, prix_achat_millimes: 4200 });
    expect(r.lignes[1].erreurs).toEqual(["Prix illisible : « ? » (écrivez par exemple 189,000)"]);
    expect(r.lignes[1].alertes).toEqual(["Prix pro illisible : « ? », laissé de côté", "Prix d'achat illisible : « ? », laissé de côté"]);
  });

  test("la TVA : 19, « 19 % », 0,19, exonéré ; un autre taux est laissé de côté", () => {
    const r = lis("Produit;Référence;Prix;TVA", "A;1;1;19", "A;2;1;19 %", "A;3;1;0,07", "A;4;1;Exonéré", "A;5;1;", "A;6;1;18", "A;7;1;TVA 13%", "A;8;1;%");
    expect(r.lignes.map((l) => l.tva)).toEqual([19, 19, 7, 0, null, null, 13, null]);
    expect(r.lignes.map((l) => l.alertes.length)).toEqual([0, 0, 0, 0, 0, 1, 0, 0]);
    expect(r.lignes[5].alertes).toEqual(["TVA « 18 » : les taux sont 19, 13, 7 et 0, laissée de côté"]);
  });

  test("le stock : « 1 000 » vaut mille, « 12,0 » douze ; négatif il compte zéro, et le dit", () => {
    const r = lis("Produit;Référence;Prix;Stock", "A;1;1;1 000", "A;2;1;12,0", "A;3;1;12,5", "A;4;1;-3", "A;5;1;", "A;6;1;٣");
    expect(r.lignes.map((l) => l.stock)).toEqual([1000, 12, null, 0, null, 3]);
    expect(r.lignes[2].alertes).toEqual(["Stock illisible : « 12,5 », un nombre entier de pièces est attendu"]);
    expect(r.lignes[3].alertes).toEqual(["Stock négatif (-3) : compté zéro, à recompter"]);
    expect(r.lignes.flatMap((l) => l.erreurs)).toEqual([]);
  });

  test("« Stock à vendre » (notre export) dit ce qui reste, sans les pièces promises", () => {
    const r = lis("Référence;Stock à vendre", "A1;7");
    expect(r.lignes[0]).toMatchObject({ stock: 7, stock_a_vendre: true });
  });

  test("une colonne de stock par lieu", () => {
    const r = lit(tableau("Référence;Stock : Magasin Sfax;Stock : Dépôt\nA1;3;-1\nA2;x;\n"), [], {}, [{ id: "l-1", nom: "Magasin Sfax" }, { id: "l-2", nom: "Dépôt" }]);
    expect(r.lignes[0]).toMatchObject({ stock: null, stock_lieux: { "l-1": 3, "l-2": 0 }, alertes: ["Stock négatif (Stock : Dépôt) : -1, compté zéro"] });
    expect(r.lignes[1]).toMatchObject({ stock_lieux: {}, alertes: ["Stock illisible (Stock : Magasin Sfax) : « x », laissé de côté"] });
  });

  test("l'alerte de stock, entre 0 et 10 000", () => {
    const r = lis("Référence;Stock mini", "A1;5", "A2;-1", "A3;beaucoup");
    expect(r.lignes.map((l) => l.seuil)).toEqual([5, null, null]);
    expect(r.lignes[1].alertes).toEqual(["Alerte de stock illisible : « -1 »"]);
  });

  test("le code-barres : espaces ôtés, « .0 » d'un tableur ôté, notation scientifique refusée", () => {
    const r = lis("Produit;Référence;Prix;EAN", "A;1;1;6191 2345 00016", "A;2;1;3220610012345.0", "A;3;1;3,22061E+12", "A;4;1;12", "A;5;1;");
    expect(r.lignes[0].code_barres).toBe("6191234500016");
    expect(r.lignes[1].code_barres).toBe("3220610012345");
    expect(r.lignes[2].code_barres).toBeNull();
    expect(r.lignes[2].alertes).toEqual([expect.stringMatching(/^Code-barres « 3,22061E\+12 » abîmé par Excel, laissé de côté : .*« Texte »/)]);
    expect(r.lignes[3].alertes).toEqual(["Code-barres illisible : « 12 » (4 à 40 chiffres ou lettres), laissé de côté"]);
    expect(r.lignes[4].code_barres).toBeNull();
    expect(r.lignes.flatMap((l) => l.erreurs)).toEqual([]);
  });

  test("la ligne « TOTAL » au bas d'un état de caisse n'est pas un article", () => {
    const r = lis("Référence;Produit;Prix", "A;Vis;1", "TOTAL;3000 ARTICLES;", ";Sous-total;", "TOTAL;Huile Total 5W40;45");
    expect(r.lignes.map((l) => l.reference)).toEqual(["A", "TOTAL"]);
  });

  test("la référence : « 1001.0 » d'un tableur se lit 1001", () => {
    expect(lis("Produit;Référence;Prix", "Sac;1001.0;1").lignes[0].reference).toBe("1001");
  });

  test("famille et sous-famille : un seul chemin de rayon", () => {
    const r = lis("Produit;Référence;Prix;Famille;Sous-famille", "A;1;1;Outillage;Perceuses", "B;2;1;Outillage;outillage", "C;3;1;;Perceuses", "D;4;1;A > B > C;D");
    expect(r.lignes.map((l) => l.rayon.map((x) => x.nom))).toEqual([["Outillage", "Perceuses"], ["Outillage"], ["Perceuses"], ["A", "B", "C"]]);
  });

  test("le rayon : trois niveaux au plus, les niveaux vides ignorés", () => {
    const r = lis("Produit;Référence;Prix;Rayon", "A;1;1;Outillage > > Perceuses", "A;2;1;A > B > C > D", "A;3;1;!!! > Perceuses", "A;4;1;");
    expect(r.lignes[0].rayon).toEqual([{ nom: "Outillage", slug: "outillage" }, { nom: "Perceuses", slug: "perceuses" }]);
    expect(r.lignes[0].erreurs).toEqual([]);
    expect(r.lignes[1].rayon.map((x) => x.nom)).toEqual(["A", "B", "C"]);
    expect(r.lignes[1].alertes).toEqual(["Rayon : trois niveaux au plus (Bagages > Valises > Cabine), pas « A > B > C > D »"]);
    expect(r.lignes[2].alertes).toEqual(["Rayon illisible : « !!! > Perceuses »"]);
    expect(r.lignes[2].rayon).toEqual([]);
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

  /* Le contrôle de la base (private.import_preparer) : une adresse de rayon n'a qu'un parent, l'adresse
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

  test("le poids : l'unité de la cellule l'emporte sur celle de la colonne", () => {
    const r = lis("Produit;Référence;Prix;Poids", "A;1;1;500", "A;2;1;500 g", "A;3;1;850", "A;4;1;lourd", "A;5;1;", "A;6;1;1,5 kg");
    expect(r.lignes.map((l) => l.poids_grammes)).toEqual([500, 500, 850, null, null, 1500]);
    expect(r.lignes[3].alertes).toEqual(["Poids illisible : « lourd », laissé de côté"]);
    expect(lis("Référence;Poids (kg)", "A;800 g").lignes[0].poids_grammes).toBe(800);
    const k = lis("Produit;Référence;Prix;Poids (kg)", "A;1;1;2,6", "A;2;1;0.35");
    expect(k.lignes.map((l) => l.poids_grammes)).toEqual([2600, 350]);
  });

  test("publié : oui, non, x, 1, vrai… ; vide ne dit rien ; autre chose est signalé", () => {
    const r = lis("Produit;Référence;Prix;Publié", "A;1;1;Oui", "A;2;1;NON", "A;3;1;x", "A;4;1;0", "A;5;1;Vrai", "A;6;1;", "A;7;1;peut-être");
    expect(r.lignes.map((l) => l.publie)).toEqual([true, false, true, false, true, null, null]);
    expect(r.lignes[6].alertes).toEqual(["Publié : « oui » ou « non », pas « peut-être »"]);
    expect(lis("Référence;En vente", "A;non").lignes[0].en_vente).toBe(false);
  });

  test("marque et description : vides, elles restent null (un import partiel n'efface rien)", () => {
    const r = lis("Produit;Référence;Prix;Marque;Description", "A;1;1;;", "A;2;1;Delsey;Coque ABS");
    expect(r.lignes[0]).toMatchObject({ marque: null, description: null });
    expect(r.lignes[1]).toMatchObject({ marque: "Delsey", description: "Coque ABS" });
  });

  test("les longueurs sont bornées : nom 200, référence 64, marque et option 80, description 5000", () => {
    const r = lit([
      ["Produit", "Référence", "Prix", "Marque", "Description", "Couleur"],
      ["n".repeat(300), "r".repeat(100), "1", "m".repeat(100), "d".repeat(6000), "c".repeat(100)],
    ], [], { Couleur: "axe" });
    const l = r.lignes[0];
    expect(l.produit).toHaveLength(200);
    expect(l.reference).toHaveLength(64);
    expect(l.marque).toHaveLength(80);
    expect(l.description).toHaveLength(5000);
    expect(l.options.couleur).toHaveLength(80);
  });

  test("l'adresse du produit vient de son nom, à défaut de sa référence", () => {
    const r = lis("Produit;Référence;Prix", "Valise à roulettes;V-1;1", "!!!;VAL-55-NOIR;1", "حقيبة;!!;1");
    expect(r.lignes.map((l) => l.produit_slug)).toEqual(["valise-a-roulettes", "val-55-noir", "article-4"]);
  });

  test("un même nom, une même adresse, la casse n'y change rien ; deux noms différents n'en partagent jamais une", () => {
    const long = "Vis à bois tête fraisée empreinte torx acier zingué blanc sachet de cent pièces longueur ";
    const r = lis("Produit;Référence;Prix", "Clé 13;A;1", "CLÉ 13;B;1", "Clé-13;C;1", `${long}40;D;1`, `${long}50;E;1`);
    const s = r.lignes.map((l) => l.produit_slug);
    expect(s.slice(0, 3)).toEqual(["cle-13", "cle-13", "cle-13-2"]);
    expect(s[4]).not.toBe(s[3]);
    expect(s.every((x) => x.length <= 80)).toBe(true);
  });

  test("l'adresse de la fiche (un export repris) est gardée si elle en est une", () => {
    const r = lis("Référence;Adresse de la fiche;Prix", "A;valise-bleue;1", "B;Pas une adresse;1");
    expect(r.lignes.map((l) => l.adresse)).toEqual(["valise-bleue", ""]);
  });

  test(`au-delà de ${LIMITE_LIGNES} lignes, l'import s'arrête et demande de découper`, () => {
    const t: string[][] = [["Produit", "Référence", "Prix"]];
    for (let i = 0; i < LIMITE_LIGNES + 3; i++) t.push(["Sac", `S-${i}`, "10"]);
    const r = lit(t);
    expect(r.lignes).toHaveLength(LIMITE_LIGNES);
    expect(r.erreurs).toEqual(["Plus de 5\u202f000 lignes : découpez le fichier en plusieurs."]);
  });
});

describe("lisLignes — les caractéristiques de la boutique", () => {
  test("« Puissance (W) », « Puissance en W » ou la clé elle-même désignent la caractéristique", () => {
    for (const nom of ["Puissance", "Puissance (W)", "Puissance W", "Puissance en W", "puissance"]) {
      const r = lit([["Produit", "Référence", "Prix", nom], ["Perceuse", "P-1", "100", "710 W"]], [PUISSANCE]);
      expect(r.axes).toEqual([]);
      expect(r.lignes[0].caracteristiques).toEqual({ puissance: "710" });
    }
  });

  test("une clé à souligné se reconnaît écrite avec des espaces", () => {
    const r = lit([["Produit", "Référence", "Prix", "TENSION NOMINALE"], ["Perceuse", "P-1", "100", "230"]], [TENSION]);
    expect(r.lignes[0].caracteristiques).toEqual({ tension_nominale: "230" });
  });

  test("un nombre illisible est signalé, la cellule vide ne dit rien", () => {
    const r = lit([["Produit", "Référence", "Prix", "Puissance"], ["Perceuse", "P-1", "100", "forte"], ["Perceuse 2", "P-2", "100", ""]], [PUISSANCE]);
    expect(r.lignes[0].alertes).toEqual(["« Puissance » : un nombre est attendu, pas « forte »"]);
    expect(r.lignes[1].alertes).toEqual([]);
    expect(r.lignes[1].caracteristiques).toEqual({});
  });

  test("un texte réduit à son unité ne remplit rien et ne se plaint pas", () => {
    const r = lit([["Produit", "Référence", "Prix", "Stockage"], ["Téléphone", "T-1", "900", "Go"]], [STOCKAGE]);
    expect(r.lignes[0]).toMatchObject({ caracteristiques: {}, erreurs: [], alertes: [] });
  });

  test("« 710 W » et « 710 » sur deux lignes d'un article : la même valeur, elle reste à la fiche technique", () => {
    const r = lit([["Produit", "Référence", "Prix", "Puissance"], ["Perceuse", "P-1", "100", "710 W"], ["Perceuse", "P-2", "100", "710"]], [PUISSANCE]);
    expect(r.axes).toEqual([]);
    expect(r.lignes.map((l) => l.caracteristiques)).toEqual([{ puissance: "710" }, { puissance: "710" }]);
  });

  test("une caractéristique qui change d'une ligne à l'autre d'un article le décline", () => {
    const r = lit([
      ["Produit", "Référence", "Prix", "Stockage"],
      ["iPhone 15", "IP-128", "3000", "128 Go"],
      ["iPhone 15", "IP-256", "3500", "256 Go"],
      ["Galaxy", "GA-1", "2000", ""],
    ], [STOCKAGE]);
    expect(r.erreurs).toEqual([]);
    expect(r.axes).toEqual([{ cle: "stockage", label: "Stockage", position: 0 }]);
    expect(r.lignes.map((l) => l.options.stockage)).toEqual(["128 Go", "256 Go", undefined]);
    expect(r.lignes.every((l) => Object.keys(l.caracteristiques).length === 0)).toBe(true);
  });
});

describe("modeleCsv", () => {
  test("le modèle à télécharger se relit sans une erreur, et dit ce qu'il montre", () => {
    const csv = modeleCsv();
    expect(csv.endsWith("\r\n")).toBe(true);
    const r = lit(csv.split("\r\n").filter(Boolean).map((l) => l.split(";")));
    expect(r.erreurs).toEqual([]);
    expect(r.axes).toEqual([{ cle: "taille", label: "Taille", position: 0 }]);
    expect(r.lignes.flatMap((l) => [...l.erreurs, ...l.alertes])).toEqual([]);
    const [a, b, c] = r.lignes;
    expect(a).toMatchObject({
      ligne: 2, produit: "Perceuse à percussion 750 W", produit_slug: "perceuse-a-percussion-750-w", reference: "PER-750", code_barres: "6191234500016",
      prix_millimes: 189_000, prix_achat_millimes: 128_500, tva: 19, stock: 12, marque: "Bosch", poids_grammes: 2600, publie: null, options: {},
    });
    expect(a.rayon).toEqual([{ nom: "Outillage", slug: "outillage" }, { nom: "Perceuses", slug: "perceuses" }]);
    expect([b.options, c.options]).toEqual([{ taille: "9" }, { taille: "10" }]);
    expect(c.produit_slug).toBe(b.produit_slug);
  });
});
