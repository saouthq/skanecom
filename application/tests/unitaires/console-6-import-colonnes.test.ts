import { describe, expect, test } from "bun:test";
import { strToU8, zipSync } from "fflate";
import { lisLignes, type AttributImport } from "@/lib/console/import";
import { cleEntete, colonnesChoisies, GROUPES_CHAMPS, libelleCible, manques, nouvellesCaracteristiques, rapproche, trouveEntete, type Cible, type Colonne } from "@/lib/console/import-colonnes";
import { litTableur } from "@/lib/console/tableur";

/* « Vos colonnes » (lib/console/import-colonnes.ts) : les fichiers d'une caisse rapprochés du catalogue. */

const RIEN = { attributs: [] as AttributImport[], lieux: [] as { id: string; nom: string }[] };
const cibles = (noms: string[], exemples: string[] = [], contexte = RIEN) => rapproche([noms, exemples], 0, contexte).map((c) => c.cible);
const une = (nom: string, exemple = "x", contexte = RIEN) => rapproche([[nom], [exemple]], 0, contexte)[0];

/* Le fichier d'un quincaillier, tel que sa caisse le sort : noms en capitales, latin-1, « ; », fins de ligne
   Windows, un double, un prix absent, un code-barres tronqué, un stock négatif, une ligne sans code. */
const CAISSE = [
  "CODE ART;DESIGNATION;FAMILLE;PV TTC;PA HT;QTE;CODE BARRE;TVA",
  "ART1007;Vis bois 4x40 (boîte 200);Visserie;45,000;33,281;60;6191234100712;19",
  "ART1035;Boulon M8x40 zingué;Visserie;12,500;6,991;5;103512;19",
  "ART1063;Interrupteur va-et-vient blanc;Électricité;45,000;27,448;5;6191234106312;7",
  "ART1035;Boulon M8x40 zingué;Visserie;12,500;6,991;5;103512;19",
  "ART1084;Ampoule LED 9W E27;Électricité;;2,100;12;;19",
  "ART1210;Pince multiprise 250;Outillage;28,900;17,340;-3;6191234121012;19",
  ";Article divers;;1,000;;;;",
];

describe("les deux fichiers d'un quincaillier", () => {
  test("le CSV en latin-1 : tout se reconnaît, les accents sont justes, seule la ligne sans code est refusée ici", () => {
    const t = litTableur(Uint8Array.from(`${CAISSE.join("\r\n")}\r\n`, (c) => c.charCodeAt(0)));
    expect(trouveEntete(t)).toBe(0);
    const colonnes = rapproche(t, 0, RIEN);
    expect(colonnes.map((c) => c.cible)).toEqual(["reference", "produit", "rayon", "prix", "prix_achat", "stock", "code_barres", "tva"]);
    expect(colonnes.every((c) => c.reconnue)).toBe(true);
    expect(colonnes[1].exemples).toEqual(["Vis bois 4x40 (boîte 200)", "Boulon M8x40 zingué", "Interrupteur va-et-vient blanc"]);
    const r = lisLignes(t, 0, colonnes);
    expect(r.axes).toEqual([]);
    expect(r.lignes).toHaveLength(7);
    expect(r.lignes.map((l) => l.erreurs)).toEqual([[], [], [], [], [], [], ["Référence manquante"]]);
    expect(r.lignes[2]).toMatchObject({ rayon: [{ nom: "Électricité", slug: "electricite" }], prix_millimes: 45_000, prix_achat_millimes: 27_448, tva: 7, stock: 5 });
    expect(r.lignes[5]).toMatchObject({ stock: 0, alertes: ["Stock négatif (-3) : compté zéro, à recompter"] });
  });

  test("le classeur Excel : un titre et une ligne vide au-dessus des noms de colonnes, prix au point", () => {
    const cellule = (v: string, c: number, l: number) => {
      const ou = `${String.fromCharCode(65 + c)}${l}`;
      return /^-?[\d.]+$/.test(v) ? `<c r="${ou}"><v>${v}</v></c>` : `<c r="${ou}" t="inlineStr"><is><t>${v}</t></is></c>`;
    };
    const rangs = CAISSE.map((l, i) => `<row r="${i + 3}">${l.replace(/(\d),(\d)/g, "$1.$2").split(";").map((v, c) => (v ? cellule(v, c, i + 3) : "")).join("")}</row>`).join("");
    const feuille = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>LISTE DES ARTICLES AU 23/12</t></is></c></row><row r="2"/>${rangs}</sheetData></worksheet>`;
    const t = litTableur(zipSync({ "xl/worksheets/sheet1.xml": strToU8(feuille) }));
    expect(trouveEntete(t)).toBe(2);
    const colonnes = rapproche(t, 2, RIEN);
    expect(colonnes.map((c) => c.cible)).toEqual(["reference", "produit", "rayon", "prix", "prix_achat", "stock", "code_barres", "tva"]);
    const r = lisLignes(t, 2, colonnes);
    expect(r.lignes[0]).toMatchObject({ ligne: 4, reference: "ART1007", prix_millimes: 45_000, prix_achat_millimes: 33_281, code_barres: "6191234100712" });
  });
});

describe("cleEntete", () => {
  test("minuscules, sans accent, point, souligné ni devise", () => {
    expect(cleEntete("P.V. T.T.C (TND)")).toBe("pv ttc");
    expect(cleEntete("Désignation_article")).toBe("designation article");
    expect(cleEntete("N° article")).toBe("n article");
    expect(cleEntete("Taux TVA %")).toBe("taux tva %");
    expect(cleEntete("  Prix  (DT) ")).toBe("prix");
  });
});

describe("trouveEntete", () => {
  test("la ligne dont on reconnaît le plus de noms, même sous des lignes de titre", () => {
    expect(trouveEntete([["Société X"], ["Stock"], ["Réf", "Désignation", "PV"], ["A", "B", "1"]])).toBe(2);
  });
  test("un seul nom reconnu suffit quand la ligne n'a que deux colonnes", () => {
    expect(trouveEntete([["Réf", "Truc"], ["A", "B"]])).toBe(0);
  });
  test("aucun nom connu : la première ligne la plus remplie, si elle est faite de mots", () => {
    expect(trouveEntete([["Liste"], ["Machin", "Chose", "Truc"], ["A", "2", "3"]])).toBe(1);
  });
  test("des nombres dans cette ligne : le fichier n'a pas de noms de colonnes", () => {
    expect(trouveEntete([["ART1", "Vis", "4,500"], ["ART2", "Clou", "2,000"]])).toBe(-1);
  });
  test("un fichier vide", () => {
    expect(trouveEntete([])).toBe(0);
    expect(trouveEntete([["", ""]])).toBe(0);
  });
});

describe("rapproche", () => {
  test("les noms d'une caisse, d'un grossiste, d'un site", () => {
    expect(cibles(["Réf. article", "Libellé", "Prix public TTC", "Qté en stock", "Gencod", "Sous-famille", "P.A. HT"])).toEqual(["reference", "produit", "prix", "stock", "code_barres", "sous_rayon", "prix_achat"]);
    expect(cibles(["SKU", "Nom du produit", "PV HT", "Prix revendeur", "Ancien prix", "Seuil d'alerte", "En vitrine", "En vente", "Taux TVA"]))
      .toEqual(["reference", "produit", "prix_ht", "prix_pro", "prix_barre", "seuil", "publie", "en_vente", "tva"]);
  });

  test("une colonne inconnue est ignorée, jamais devinée ; une taille est une version, une dimension se signale", () => {
    expect(une("Emplacement")).toEqual({ index: 0, nom: "Emplacement", cible: "ignorer", exemples: ["x"], reconnue: false });
    expect(une("Pointure")).toMatchObject({ cible: "axe", axe: "Pointure", reconnue: true });
    expect(une("Dimensions")).toMatchObject({ cible: "ignorer", reconnue: false, note: expect.stringContaining("L'acheteur doit-il la choisir") });
    expect(une("Remise libraire HT", "14,300")).toMatchObject({ cible: "ignorer", reconnue: false, note: expect.stringContaining("Prix d'achat HT") });
  });

  test("ce qui change d'une ligne à l'autre d'un même article est proposé comme version", () => {
    const lis = (b: string) => rapproche([["Produit", "Contenance"], ["Huile", "250 ml"], ["Huile", b]], 0, RIEN)[1];
    expect(lis("500 ml")).toMatchObject({ cible: "axe", axe: "Contenance", reconnue: true });
    expect(lis("250 ml")).toMatchObject({ cible: "ignorer", reconnue: false });
  });

  test("les colonnes d'un libraire : tout se reconnaît, l'auteur devient une nouvelle caractéristique", () => {
    const noms = ["ISBN", "Titre", "Auteur", "Éditeur", "Rayon", "Prix public TTC", "TVA", "Qté", "Poids (g)", "Nombre de pages"];
    const c = rapproche([noms, ["9789973190011", "L'Été", "L. Mansour", "Du Phare", "Romans", "22,000", "0", "6", "320", "210"]], 0, RIEN);
    expect(c.map((x) => x.cible)).toEqual(["code_barres", "produit", "car+", "marque", "rayon", "prix", "tva", "stock", "poids_g", "car+"]);
    expect(c[0].note).toContain("Sert aussi de référence");
    expect(c[2].nouvelle).toEqual({ cle: "auteur", label: "Auteur", unite: null, type: "texte" });
    expect(c[3].note).toContain("par éditeur");
    expect(c[9].nouvelle).toMatchObject({ cle: "nombre_de_pages", type: "nombre" });
    // La boutique l'a déjà : c'est la sienne.
    expect(une("Auteur", "L. Mansour", { ...RIEN, attributs: [{ cle: "auteur", label: "Auteur", unite: null, type: "texte" }] }).cible).toBe("car:auteur");
    expect(une("Caractéristique : Puissance (W)", "750")).toMatchObject({ cible: "car+", nouvelle: { cle: "puissance", label: "Puissance", unite: "W", type: "nombre" } });
  });

  test("les colonnes de notre export", () => {
    const lieux = [{ id: "l1", nom: "Magasin Sfax" }];
    expect(une("Déclinaison : Couleur", "Noir")).toMatchObject({ cible: "axe", axe: "Couleur", reconnue: true });
    expect(une("Stock : Magasin Sfax", "3", { ...RIEN, lieux })).toMatchObject({ cible: "lieu:l1", reconnue: true });
    expect(une("Stock à vendre", "3").cible).toBe("stock_a_vendre");
    expect(une("Adresse de la fiche", "x").cible).toBe("adresse");
    expect(une("Photos (adresses)", "https://…")).toMatchObject({ cible: "ignorer", reconnue: true, note: expect.stringContaining("photos") });
    expect(une("Motif du refus")).toMatchObject({ cible: "ignorer", reconnue: true });
  });

  test("une quantité par magasin se range dans son lieu, au nom près", () => {
    const lieux = [{ id: "s", nom: "Magasin Sfax" }, { id: "g", nom: "Magasin Gabès" }, { id: "d", nom: "Dépôt" }];
    const lis = (...noms: string[]) => cibles(["Réf", ...noms], [], { ...RIEN, lieux });
    expect(lis("QTE SFAX", "QTE GABES", "Stock dépôt")).toEqual(["reference", "lieu:s", "lieu:g", "lieu:d"]);
    expect(lis("Quantité à Sfax", "Stock du magasin Gabès", "QTE")).toEqual(["reference", "lieu:s", "lieu:g", "ignorer"]);
    // « Magasin » seul en désigne deux, « Tunis » aucun : on demande.
    expect(rapproche([["Stock Tunis"], ["3"]], 0, { ...RIEN, lieux })[0]).toMatchObject({ cible: "ignorer", reconnue: false, note: expect.stringContaining("lequel") });
    expect(lis("QTE VENDUE", "Stock mini", "Stock à")).toEqual(["reference", "ignorer", "seuil", "ignorer"]);
  });

  test("les mêmes colonnes dans une boutique à un seul stock : elles s'additionnent", () => {
    const t = [["Réf", "QTE SFAX", "QTE GABES"], ["A", "3", "4"], ["B", "-3", "1"], ["C", "", ""], ["D", "x", "2"]];
    const c = rapproche(t, 0, RIEN);
    expect(c.map((x) => x.cible)).toEqual(["reference", "stock", "stock"]);
    expect(c[1].note).toContain("s'additionnent");
    expect(typeof colonnesChoisies(c, () => null, RIEN)).toBe("object");
    expect(lisLignes(t, 0, c).lignes.map((l) => l.stock)).toEqual([7, 0, null, 2]);
    expect(cibles(["Réf", "Stock", "QTE SFAX"])).toEqual(["reference", "stock", "ignorer"]);
  });

  test("un prix d'achat TTC ne se prend pas pour un prix HT", () => {
    expect(une("PA TTC", "10")).toMatchObject({ cible: "ignorer", note: expect.stringContaining("hors taxe") });
  });

  test("deux colonnes pour le même champ : la plus sûre le garde, l'autre le dit", () => {
    const [a, b] = rapproche([["Prix", "PV TTC", "Réf"], ["1", "2", "A"]], 0, RIEN);
    expect(a).toMatchObject({ cible: "ignorer", note: "« PV TTC » donne déjà cette information." });
    expect(b.cible).toBe("prix");
  });

  test("« Article » à côté de « Désignation » est le code, quand rien d'autre ne l'est", () => {
    expect(cibles(["Article", "Désignation", "Prix"])).toEqual(["reference", "produit", "prix"]);
    expect(cibles(["Code article", "Article", "Prix"])).toEqual(["reference", "produit", "prix"]);
  });

  test("TTC et HT ensemble : le TTC suffit ; le total s'efface devant le stock par lieu", () => {
    expect(cibles(["Réf", "PV HT", "PV TTC"])).toEqual(["reference", "ignorer", "prix"]);
    expect(cibles(["Réf", "Stock", "Stock : Dépôt"], ["A", "5", "2"], { ...RIEN, lieux: [{ id: "d", nom: "Dépôt" }] })).toEqual(["reference", "ignorer", "lieu:d"]);
    expect(cibles(["Réf", "Poids (kg)", "Poids (g)"])).toEqual(["reference", "poids_kg", "ignorer"]);
  });

  test("« Poids » sans unité : les kilos ou les grammes selon les valeurs, et on le dit", () => {
    expect(une("Poids", "0,5")).toMatchObject({ cible: "poids_kg", note: expect.stringContaining("kilos") });
    expect(une("Poids", "500")).toMatchObject({ cible: "poids_g", note: expect.stringContaining("grammes") });
    expect(une("Poids", "750 kg").cible).toBe("poids_kg");
    expect(une("Poids", "?").cible).toBe("poids_g");
  });

  test("des lignes plus longues que les noms : une colonne sans nom se montre avec ses exemples ; vide, elle disparaît", () => {
    const c = rapproche([["Réf", "", ""], ["A", "", "truc"], ["B", "", "truc"], ["C", "", "chose"], ["D", "", "bidule"], ["E", "", "machin"]], 0, RIEN);
    expect(c.map((x) => [x.index, x.nom, x.exemples])).toEqual([[0, "Réf", ["A", "B", "C"]], [2, "Colonne 3", ["truc", "chose", "bidule"]]]);
  });

  test("une caractéristique qui varie dans un même article devient une déclinaison, sinon elle reste à la fiche", () => {
    const stockage: AttributImport = { cle: "stockage", label: "Stockage", unite: "Go", type: "texte" };
    const lis = (b: string) => rapproche([["Réf", "Produit", "Stockage"], ["1", "iPhone", "128 Go"], ["2", "iphone", b], ["3", "", "64"]], 0, { attributs: [stockage], lieux: [] })[2];
    expect(lis("256 Go")).toMatchObject({ cible: "axe", axe: "Stockage", note: expect.stringContaining("Change d'une ligne") });
    expect(lis("128")).toMatchObject({ cible: "car:stockage" });
    expect(une("Stockage (Go)", "128", { attributs: [stockage], lieux: [] }).cible).toBe("car:stockage");
  });
});

describe("colonnesChoisies", () => {
  const contexte = { attributs: [{ cle: "puissance", label: "Puissance", unite: "W", type: "nombre" as const }], lieux: [{ id: "l1", nom: "Dépôt" }] };
  const proposees = rapproche([["Réf", "Nom", "Prix", "Coloris"], ["A", "Sac", "10", "Noir"]], 0, contexte);
  const choisis = (choix: Record<number, Cible>) => colonnesChoisies(proposees, (i) => choix[i] ?? null, contexte);

  test("ce qui n'est pas renvoyé garde la proposition, une cible inconnue aussi", () => {
    expect((choisis({}) as Colonne[]).map((c) => c.cible)).toEqual(["reference", "produit", "prix", "axe"]);
    expect((choisis({ 3: "n'importe quoi" }) as Colonne[])[3].cible).toBe("axe");
  });
  test("une déclinaison prend le nom de sa colonne ; quittée, elle ne le garde pas", () => {
    expect((choisis({ 3: "axe" }) as Colonne[])[3]).toMatchObject({ cible: "axe", axe: "Coloris" });
    expect((choisis({ 3: "marque" }) as Colonne[])[3].axe).toBeUndefined();
    expect((choisis({ 3: "car:puissance" }) as Colonne[])[3].cible).toBe("car:puissance");
    expect((choisis({ 3: "lieu:l1" }) as Colonne[])[3].cible).toBe("lieu:l1");
  });
  test("deux colonnes pour le même champ, pas de référence, rien d'autre que la référence : une phrase", () => {
    expect(choisis({ 3: "produit" })).toBe("« Nom » et « Coloris » sont toutes les deux « Nom de l'article » : gardez-en une, ignorez l'autre.");
    // Sans référence, le nom suffit ; sans l'un ni l'autre, non.
    expect((choisis({ 0: "ignorer" }) as Colonne[]).map((c) => c.cible)).toEqual(["ignorer", "produit", "prix", "axe"]);
    expect(choisis({ 0: "ignorer", 1: "ignorer" })).toContain("Il manque ce qui désigne chaque article");
    expect(choisis({ 1: "ignorer", 2: "ignorer", 3: "ignorer" })).toContain("Seule la référence est choisie");
    expect(choisis({ 0: "ignorer", 2: "ignorer", 3: "ignorer" })).toContain("Seul le nom est choisi");
    expect(choisis({ 0: "code_barres", 1: "ignorer", 2: "ignorer", 3: "ignorer" })).toContain("Seul le code-barres est choisi");
    expect(choisis({ 2: "poids_kg", 3: "poids_g" })).toContain("Le poids est choisi deux fois");
  });
});

describe("une nouvelle caractéristique", () => {
  const contexte = { attributs: [{ cle: "matiere", label: "Matière", unite: null, type: "texte" as const }], lieux: [] };
  const choisit = (noms: string[], choix: Record<number, Cible>) => colonnesChoisies(rapproche([noms, noms.map(() => "x")], 0, contexte), (i) => choix[i] ?? null, contexte);

  test("elle naît de sa colonne ; une que la boutique a déjà reste la sienne", () => {
    const c = choisit(["Réf", "Origine", "Matière"], { 1: "car+", 2: "car+" }) as Colonne[];
    expect(c[1]).toMatchObject({ cible: "car+", nouvelle: { cle: "origine", label: "Origine" } });
    expect(c[2]).toMatchObject({ cible: "car:matiere", nouvelle: undefined });
    expect(nouvellesCaracteristiques(c)).toEqual([{ cle: "origine", label: "Origine", unite: null, type: "texte" }]);
  });
  test("deux fois la même, un nom sans lettre latine, plus de douze : une phrase", () => {
    expect(choisit(["Réf", "Origine", "origine"], { 1: "car+", 2: "car+" })).toContain("sont toutes les deux « Origine »".replace("Origine", "origine"));
    expect(choisit(["Réf", "اللون"], { 1: "car+" })).toContain("lettres latines");
    const noms = ["Réf", ...Array.from({ length: 13 }, (_, i) => `Truc ${i}`)];
    expect(choisit(noms, Object.fromEntries(noms.slice(1).map((_, i) => [i + 1, "car+"])))).toContain("Douze nouvelles caractéristiques au plus");
  });
});

describe("libelleCible et manques", () => {
  test("chaque choix a son nom", () => {
    const contexte = { attributs: [{ cle: "puissance", label: "Puissance", unite: "W", type: "nombre" as const }], lieux: [{ id: "l1", nom: "Dépôt" }] };
    expect(["ignorer", "stock_a_vendre", "adresse", "lieu:l1", "lieu:x", "car:puissance", "car:x", "car+", "prix", "inconnue"].map((c) => libelleCible(c, contexte))).toEqual(
      ["Ignorer cette colonne", "Stock à vendre", "Adresse de la fiche", "Stock : Dépôt", "Stock : un lieu", "Puissance", "Caractéristique", "Nouvelle caractéristique", "Prix de vente TTC", "inconnue"]);
    expect(GROUPES_CHAMPS.flatMap((g) => g.champs).every((c) => c.libelle)).toBe(true);
  });

  test("ce que le fichier ne porte pas, et ce que ça change", () => {
    const pour = (...noms: string[]) => manques(rapproche([noms, noms.map(() => "1")], 0, { ...RIEN, lieux: [{ id: "d", nom: "Dépôt" }] }));
    expect(pour("Réf", "Poids (kg)")[0]).toBe("Sans le nom ni le prix de vente, seuls les articles déjà au catalogue se mettent à jour : une référence nouvelle sera refusée.");
    expect(pour("Réf", "Nom", "PV", "Stock : Dépôt", "Rayon", "PA HT", "TVA", "EAN")).toEqual(["Pas dans ce fichier : le poids, la description. Rien ne se perd au catalogue ; vous compléterez sur les fiches, ou par un second fichier avec la référence."]);
    expect(pour("Réf", "Nom", "PV", "Stock", "Rayon", "PA HT", "TVA", "EAN", "Poids (g)", "Description")).toEqual([]);
    // Sans référence : on dit d'où viendra la sienne, et que le même fichier ne double rien.
    expect(pour("Nom", "PV")[0]).toContain("rien n'est créé deux fois");
    expect(pour("Nom", "PV")[1]).toEndWith("ou par un second fichier.");
    expect(pour("ISBN", "Titre", "PV")[0]).toContain("le code-barres en tient lieu");
  });
});
