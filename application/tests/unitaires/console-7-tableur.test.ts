import { describe, expect, test } from "bun:test";
import { strToU8, zipSync, type Zippable } from "fflate";
import { litCsv, litTableur, litXlsx } from "@/lib/console/tableur";

/* La lecture d'un tableur pour l'import du catalogue (lib/console/tableur.ts) :
   un .xlsx est une archive zip de fichiers XML, fabriquée ici à la main (comme
   Excel, LibreOffice ou Google Sheets l'écrivent), ou un .csv. */

const CLASSEUR_SIMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="Produits" sheetId="1" r:id="rId1"/></sheets></workbook>`;
const RELATIONS_SIMPLES = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

const feuille = (lignes: string) => `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${lignes}</sheetData></worksheet>`;
const partagees = (textes: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${textes.length}">${textes.map((t) => `<si>${t}</si>`).join("")}</sst>`;

function xlsx(fichiers: Record<string, string | Uint8Array>): Uint8Array {
  const z: Zippable = {};
  for (const [nom, contenu] of Object.entries(fichiers)) z[nom] = typeof contenu === "string" ? strToU8(contenu) : contenu;
  return zipSync(z);
}

const classeur = (sheet1: string, sst?: string[], autres: Record<string, string> = {}) => xlsx({
  "[Content_Types].xml": "<Types/>",
  "xl/workbook.xml": CLASSEUR_SIMPLE,
  "xl/_rels/workbook.xml.rels": RELATIONS_SIMPLES,
  "xl/worksheets/sheet1.xml": feuille(sheet1),
  ...(sst ? { "xl/sharedStrings.xml": partagees(sst) } : {}),
  ...autres,
});

describe("litXlsx — les valeurs de la première feuille", () => {
  test("chaînes partagées et nombres, la première ligne étant celle des en-têtes", () => {
    const octets = classeur(
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>`
      + `<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>189000</v></c></row>`,
      ["<t>Nom</t>", "<t>Prix (millimes)</t>", "<t>Valise cabine</t>"],
    );
    expect(litXlsx(octets)).toEqual([["Nom", "Prix (millimes)"], ["Valise cabine", "189000"]]);
  });

  test("une chaîne en ligne (inlineStr), y compris un texte enrichi en plusieurs morceaux", () => {
    const octets = classeur(
      `<row r="1"><c r="A1" t="inlineStr"><is><t>Sac à dos</t></is></c>`
      + `<c r="B1" t="inlineStr"><is><r><rPr><b/></rPr><t>Cuir </t></r><r><t xml:space="preserve">véritable</t></r></is></c></row>`,
    );
    expect(litXlsx(octets)).toEqual([["Sac à dos", "Cuir véritable"]]);
  });

  test("un texte enrichi dans les chaînes partagées est recollé", () => {
    const octets = classeur(`<row r="1"><c r="A1" t="s"><v>0</v></c></row>`, ["<r><t>Grand </t></r><r><rPr><i/></rPr><t>format</t></r>"]);
    expect(litXlsx(octets)).toEqual([["Grand format"]]);
  });

  test("un booléen s'écrit oui ou non", () => {
    const octets = classeur(`<row r="1"><c r="A1" t="b"><v>1</v></c><c r="B1" t="b"><v>0</v></c></row>`);
    expect(litXlsx(octets)).toEqual([["oui", "non"]]);
  });

  test("le résultat d'une formule est lu, pas la formule", () => {
    const octets = classeur(
      `<row r="1"><c r="A1"><f>B1*1000</f><v>189000</v></c><c r="B1" t="str"><f>CONCAT("a";"b")</f><v>ab</v></c>`
      + `<c r="C1" t="e"><f>1/0</f><v>#DIV/0!</v></c></row>`,
    );
    expect(litXlsx(octets)).toEqual([["189000", "ab", "#DIV/0!"]]);
  });

  test("les entités XML sont rendues : &amp; &lt; &gt; &quot; &apos; et les codes numériques", () => {
    const octets = classeur(
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="str"><v>a &amp; b</v></c></row>`,
      ["<t>Tom &amp; Co &lt;3 &gt; &quot;x&quot; l&apos;été &#233;t&#xE9; &#X41;&#x1F9F3;</t>"],
    );
    expect(litXlsx(octets)).toEqual([[`Tom & Co <3 > "x" l'été été A🧳`, "a & b"]]);
  });

  test("une entité inconnue reste telle quelle", () => {
    const octets = classeur(`<row r="1"><c r="A1" t="s"><v>0</v></c></row>`, ["<t>a&nbsp;b &amp;amp;</t>"]);
    expect(litXlsx(octets)).toEqual([["a&nbsp;b &amp;"]]);
  });

  test("une entité numérique hors d'Unicode (&#99999999;, &#x110000;) est ignorée, l'import continue", () => {
    expect(litXlsx(classeur(`<row r="1"><c r="A1" t="s"><v>0</v></c></row>`, ["<t>a&#x110000;b</t>"]))).toEqual([["ab"]]);
    const octets = classeur(`<row r="1"><c r="A1" t="s"><v>0</v></c></row>`, ["<t>a&#99999999;b</t>"]);
    expect(litXlsx(octets)).toEqual([["ab"]]);
  });

  test("une colonne sautée laisse une cellule vide à sa place (A, C → A, vide, C)", () => {
    const octets = classeur(`<row r="1"><c r="A1"><v>1</v></c><c r="C1"><v>3</v></c></row>`);
    expect(litXlsx(octets)).toEqual([["1", "", "3"]]);
  });

  test("les colonnes au-delà de Z se comptent comme dans Excel (AA = 27e, AB = 28e)", () => {
    const octets = classeur(`<row r="1"><c r="AB1"><v>x</v></c></row>`);
    const [ligne] = litXlsx(octets);
    expect(ligne).toHaveLength(28);
    expect(ligne[27]).toBe("x");
    expect(ligne.slice(0, 27).every((c) => c === "")).toBe(true);
  });

  test("une ligne sautée par Excel garde son numéro : les erreurs citent la ligne du tableur", () => {
    const octets = classeur(`<row r="1"><c r="A1"><v>1</v></c></row><row r="4"><c r="A4"><v>4</v></c></row>`);
    expect(litXlsx(octets)).toEqual([["1"], [], [], ["4"]]);
  });

  test("une ligne vide écrite <row></row> compte aussi", () => {
    const octets = classeur(`<row r="1"><c r="A1"><v>1</v></c></row><row r="2" ht="20" customHeight="1"></row><row r="3"><c r="A3"><v>3</v></c></row>`);
    expect(litXlsx(octets)).toEqual([["1"], [], ["3"]]);
  });

  test("une ligne vide auto-fermante (<row/>) en fin de feuille est lue comme vide", () => {
    const octets = classeur(`<row r="1"><c r="A1"><v>1</v></c></row><row r="2" ht="20" customHeight="1"/>`);
    expect(litXlsx(octets)).toEqual([["1"], []]);
  });

  test("une ligne vide auto-fermante (<row r=\"2\"/>) au milieu garde son numéro, et la suivante le sien", () => {
    const octets = classeur(`<row r="1"><c r="A1"><v>1</v></c></row><row r="2"/><row r="3"><c r="A3"><v>3</v></c></row>`);
    // Avant la correction : [["1"], ["3"]] — la ligne 3 du tableur était rendue comme la ligne 2.
    expect(litXlsx(octets)).toEqual([["1"], [], ["3"]]);
  });

  test("plusieurs lignes vides auto-fermantes, mises en forme, ne décalent aucune ligne", () => {
    const octets = classeur(
      `<row r="1"><c r="A1"><v>1</v></c></row><row r="2" ht="30" customHeight="1"/><row r="3" spans="1:3"/>`
      + `<row r="4"><c r="A4"><v>4</v></c></row><row r="5"><c r="A5"><v>5</v></c></row>`,
    );
    expect(litXlsx(octets)).toEqual([["1"], [], [], ["4"], ["5"]]);
  });

  test("sans numéro de ligne ni référence de cellule, l'ordre d'écriture fait foi", () => {
    const octets = classeur(`<row><c><v>a</v></c><c><v>b</v></c></row><row><c><v>c</v></c></row>`);
    expect(litXlsx(octets)).toEqual([["a", "b"], ["c"]]);
  });

  test("une cellule vide, ou sans valeur, est une chaîne vide", () => {
    const octets = classeur(`<row r="1"><c r="A1" s="1"/><c r="B1" t="s"></c><c r="C1"><v>x</v></c></row>`);
    expect(litXlsx(octets)).toEqual([["", "", "x"]]);
  });

  test("un indice de chaîne partagée qui n'existe pas donne une cellule vide", () => {
    const octets = classeur(`<row r="1"><c r="A1" t="s"><v>7</v></c></row>`, ["<t>seule</t>"]);
    expect(litXlsx(octets)).toEqual([[""]]);
  });

  test("les espaces autour d'une valeur sont ôtés, ceux du milieu gardés", () => {
    const octets = classeur(`<row r="1"><c r="A1" t="inlineStr"><is><t xml:space="preserve">  Valise   cabine  </t></is></c></row>`);
    expect(litXlsx(octets)).toEqual([["Valise   cabine"]]);
  });

  test("une balise <t/> vide ne casse rien", () => {
    const octets = classeur(`<row r="1"><c r="A1" t="inlineStr"><is><t/></is></c><c r="B1"><v>2</v></c></row>`);
    expect(litXlsx(octets)).toEqual([["", "2"]]);
  });

  test("les accents et l'arabe passent intacts", () => {
    const octets = classeur(`<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>`, ["<t>Bijouterie Ériché</t>", "<t>حقيبة سفر</t>"]);
    expect(litXlsx(octets)).toEqual([["Bijouterie Ériché", "حقيبة سفر"]]);
  });

  test("une feuille sans ligne donne un tableau vide", () => {
    expect(litXlsx(classeur(""))).toEqual([]);
  });
});

describe("litXlsx — la première feuille dans l'ordre des onglets", () => {
  const deuxFeuilles = (relations: string, workbook?: string) => xlsx({
    "xl/workbook.xml": workbook ?? `<workbook xmlns:r="r"><sheets><sheet name="Catalogue" sheetId="2" r:id="rId7"/><sheet name="Notes" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": relations,
    "xl/worksheets/sheet1.xml": feuille(`<row r="1"><c r="A1" t="inlineStr"><is><t>notes</t></is></c></row>`),
    "xl/worksheets/sheet2.xml": feuille(`<row r="1"><c r="A1" t="inlineStr"><is><t>catalogue</t></is></c></row>`),
  });

  test("le premier onglet est lu même s'il n'est pas sheet1.xml", () => {
    const rels = `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Type="x" Target="worksheets/sheet2.xml"/></Relationships>`;
    expect(litXlsx(deuxFeuilles(rels))).toEqual([["catalogue"]]);
  });

  test("une cible absolue (« /xl/worksheets/… ») est aussi suivie", () => {
    const rels = `<Relationships><Relationship Id="rId7" Target="/xl/worksheets/sheet2.xml"/></Relationships>`;
    expect(litXlsx(deuxFeuilles(rels))).toEqual([["catalogue"]]);
  });

  test("une cible relative en « ./ » est aussi suivie", () => {
    const rels = `<Relationships><Relationship Id="rId7" Target="./worksheets/sheet2.xml"/></Relationships>`;
    expect(litXlsx(deuxFeuilles(rels))).toEqual([["catalogue"]]);
  });

  test("l'attribut Target écrit avant l'attribut Id est aussi reconnu", () => {
    const rels = `<Relationships><Relationship Target="worksheets/sheet2.xml" Type="x" Id="rId7"/></Relationships>`;
    expect(litXlsx(deuxFeuilles(rels))).toEqual([["catalogue"]]);
  });

  test("une relation introuvable : sheet1.xml par défaut", () => {
    const rels = `<Relationships><Relationship Id="rId9" Target="worksheets/sheet2.xml"/></Relationships>`;
    expect(litXlsx(deuxFeuilles(rels))).toEqual([["notes"]]);
  });

  test("sans classeur ni relations : sheet1.xml par défaut", () => {
    const octets = xlsx({ "xl/worksheets/sheet1.xml": feuille(`<row r="1"><c r="A1"><v>42</v></c></row>`) });
    expect(litXlsx(octets)).toEqual([["42"]]);
  });

  test("sans aucune feuille lisible : une erreur en français", () => {
    const octets = xlsx({ "xl/workbook.xml": CLASSEUR_SIMPLE, "docProps/app.xml": "<Properties/>" });
    expect(() => litXlsx(octets)).toThrow("Aucune feuille lisible dans ce classeur.");
  });

  test("la feuille pointée par le classeur absente : une erreur, pas une autre feuille", () => {
    const rels = `<Relationships><Relationship Id="rId7" Target="worksheets/sheet9.xml"/></Relationships>`;
    expect(() => litXlsx(deuxFeuilles(rels))).toThrow("Aucune feuille lisible dans ce classeur.");
  });

  test("une archive qui dépasse 50 Mo une fois décompressée est refusée (bombe zip)", () => {
    const enorme = new Uint8Array(50 * 1024 * 1024 + 1);
    const octets = zipSync({ "xl/worksheets/sheet1.xml": enorme }, { level: 1 });
    expect(octets.length).toBeLessThan(1024 * 1024);
    expect(() => litXlsx(octets)).toThrow("Fichier trop volumineux une fois décompressé.");
  });

  test("les fichiers inutiles de l'archive ne comptent pas dans la limite", () => {
    const octets = xlsx({
      "xl/media/image1.png": new Uint8Array(50 * 1024 * 1024 + 1),
      "xl/worksheets/sheet1.xml": feuille(`<row r="1"><c r="A1"><v>1</v></c></row>`),
    });
    expect(litXlsx(octets)).toEqual([["1"]]);
  });
});

describe("litCsv — virgule ou point-virgule", () => {
  test("des cellules séparées par des virgules", () => {
    expect(litCsv("nom,prix\nValise,189000\n")).toEqual([["nom", "prix"], ["Valise", "189000"]]);
  });

  test("Excel en français exporte en point-virgule : il est reconnu sur la première ligne", () => {
    expect(litCsv("nom;prix;description\nValise;189,000;Grande, rigide\n")).toEqual([
      ["nom", "prix", "description"], ["Valise", "189,000", "Grande, rigide"],
    ]);
  });

  test("à égalité, le point-virgule l'emporte : « Vis;4,500 » est une ligne d'Excel en français", () => {
    expect(litCsv("Vis;4,500\nClou;2,000\n")).toEqual([["Vis", "4,500"], ["Clou", "2,000"]]);
  });

  test("les guillemets protègent séparateurs et retours à la ligne, et se doublent", () => {
    const csv = `nom,description\n"Valise ""Cabine""","Rigide, 4 roues\nGarantie 2 ans"\n`;
    expect(litCsv(csv)).toEqual([["nom", "description"], ['Valise "Cabine"', "Rigide, 4 roues\nGarantie 2 ans"]]);
  });

  test("fins de ligne Windows (CRLF) et anciennes (CR) sont reconnues", () => {
    expect(litCsv("a,b\r\nc,d\r\n")).toEqual([["a", "b"], ["c", "d"]]);
    expect(litCsv("a,b\rc,d")).toEqual([["a", "b"], ["c", "d"]]);
  });

  test("la marque d'ordre des octets (BOM) d'Excel est ôtée", () => {
    expect(litCsv("﻿nom;prix\nValise;1")).toEqual([["nom", "prix"], ["Valise", "1"]]);
  });

  test("les espaces autour d'une cellule sont ôtés", () => {
    expect(litCsv("  nom ,  prix  \n Valise , 1 ")).toEqual([["nom", "prix"], ["Valise", "1"]]);
  });

  test("une dernière ligne sans retour final est lue", () => {
    expect(litCsv("a,b\nc,d")).toEqual([["a", "b"], ["c", "d"]]);
  });

  test("un séparateur en fin de ligne laisse une dernière cellule vide", () => {
    expect(litCsv("a,b,\n")).toEqual([["a", "b", ""]]);
    expect(litCsv("a,")).toEqual([["a", ""]]);
  });

  test("une ligne vide au milieu reste une ligne (une seule cellule vide)", () => {
    expect(litCsv("a\n\nb\n")).toEqual([["a"], [""], ["b"]]);
  });

  test("un texte vide ne donne aucune ligne", () => {
    expect(litCsv("")).toEqual([]);
    expect(litCsv("﻿")).toEqual([]);
  });

  test("les accents et l'arabe passent intacts", () => {
    expect(litCsv("Catégorie;Nom\nBagages;حقيبة")).toEqual([["Catégorie", "Nom"], ["Bagages", "حقيبة"]]);
  });

  test("un guillemet jamais refermé garde la suite du fichier dans la cellule", () => {
    expect(litCsv('a,"b\nc')).toEqual([["a", "b\nc"]]);
  });
});

describe("litTableur — le lecteur choisi selon le contenu, pas le nom du fichier", () => {
  test("une archive zip (« PK ») est lue comme un .xlsx", () => {
    const octets = classeur(`<row r="1"><c r="A1" t="inlineStr"><is><t>Nom</t></is></c></row>`);
    expect([octets[0], octets[1]]).toEqual([0x50, 0x4b]);
    expect(litTableur(octets)).toEqual([["Nom"]]);
  });

  test("tout le reste est lu comme un CSV en UTF-8", () => {
    expect(litTableur(new TextEncoder().encode("nom;prix\nThé à la menthe;4500"))).toEqual([["nom", "prix"], ["Thé à la menthe", "4500"]]);
  });

  test("un CSV qui commence par « P » sans « K » reste un CSV", () => {
    expect(litTableur(new TextEncoder().encode("Prix,Nom\n1,a"))).toEqual([["Prix", "Nom"], ["1", "a"]]);
  });

  test("un fichier vide ne donne aucune ligne", () => {
    expect(litTableur(new Uint8Array())).toEqual([]);
  });

  test("un faux .xlsx (« PK » puis n'importe quoi) lève une erreur, que l'import rapporte", () => {
    expect(() => litTableur(new Uint8Array([0x50, 0x4b, 1, 2, 3, 4]))).toThrow();
  });

  test("un CSV en latin-1 de Windows garde ses accents, son œ et son euro", () => {
    const octets = new Uint8Array([0x4e, 0x6f, 0x6d, 0x3b, 0x9c, 0x75, 0x66, 0x0a, 0xc9, 0x6c, 0xe9, 0x3b, 0x80]);
    expect(litTableur(octets)).toEqual([["Nom", "œuf"], ["Élé", "€"]]);
  });

  test("« Texte Unicode » d'Excel (UTF-16, dans les deux sens), séparé par des tabulations", () => {
    const petit = [0xff, 0xfe], grand = [0xfe, 0xff];
    for (const c of "Réf\tNom\nA\tعلبة") { const n = c.charCodeAt(0); petit.push(n & 255, n >> 8); grand.push(n >> 8, n & 255); }
    expect(litTableur(new Uint8Array(petit))).toEqual([["Réf", "Nom"], ["A", "علبة"]]);
    expect(litTableur(new Uint8Array(grand))).toEqual([["Réf", "Nom"], ["A", "علبة"]]);
  });

  test("un vieux .xls, un PDF, une image : on dit quoi faire", () => {
    expect(() => litTableur(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow("ancien fichier Excel");
    expect(() => litTableur(new TextEncoder().encode("%PDF-1.7 …"))).toThrow("Ce n'est pas un tableau");
    expect(() => litTableur(new Uint8Array([0x89, 0x50, 0x00, 0x01]))).toThrow("Ce n'est pas un tableau");
  });
});

describe("litCsv — le séparateur", () => {
  test("celui qui revient autant de fois sur le plus de lignes : la virgule des prix n'en est pas un", () => {
    expect(litCsv("Liste, au 23/12\nA;Vis;4,500\nB;Clou;2,000\nC;Écrou;1,000")[1]).toEqual(["A", "Vis", "4,500"]);
    expect(litCsv("Réf\tPrix\nA\t4,500\nB\t2,000")).toEqual([["Réf", "Prix"], ["A", "4,500"], ["B", "2,000"]]);
  });
  test("« sep=; », la ligne qu'Excel lit, annonce le séparateur et garde sa place", () => {
    expect(litCsv("sep=;\r\nRéf;Prix\r\nA;1,5")).toEqual([[""], ["Réf", "Prix"], ["A", "1,5"]]);
  });
});

describe("litXlsx — un code-barres gardé en nombre", () => {
  test("ses chiffres reviennent tant qu'ils y sont tous", () => {
    expect(litTableur(classeur(`<row r="1"><c r="A1"><v>6.191234100712E12</v></c><c r="B1"><v>1.5E-3</v></c></row>`))).toEqual([["6191234100712", "1.5E-3"]]);
  });
});
