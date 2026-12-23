import { strFromU8, unzipSync } from "fflate";

/* ============================================================================
   LECTURE D'UN TABLEUR — .xlsx (Excel, LibreOffice, Google Sheets) ou .csv.

   Pas de bibliothèque de tableur : un .xlsx est une archive zip de fichiers
   XML, et l'import n'a besoin que des VALEURS de la première feuille. On
   décompresse (fflate, qui tourne dans un Worker) et on lit les cellules :
   chaînes partagées, chaînes en ligne, nombres, booléens, résultats de
   formule. Mise en forme, dates et fusions sont ignorées.

   Un .csv vient d'une caisse, d'un vieil Excel, d'un site : virgule,
   point-virgule ou tabulation, en UTF-8, en latin-1 (« Ã‰lectricitÃ© » ne doit
   jamais paraître) ou en UTF-16 (« Texte Unicode » d'Excel).

   Sortie : un tableau de lignes, chaque ligne un tableau de textes. Des lignes
   de titre peuvent précéder les en-têtes (lib/console/import-colonnes.ts les
   trouve).
   ========================================================================== */

export type Lignes = string[][];

/** Le poids d'un fichier accepté, et la phrase qui le dit au-delà. */
export const POIDS_FICHIER_MAX = 5 * 1024 * 1024;
export const FICHIER_TROP_LOURD = "Fichier trop lourd : 5 Mo au plus. Ne gardez que la feuille des articles, sans images, ou découpez-le.";

const LIMITE_OCTETS_DECOMPRESSES = 50 * 1024 * 1024;

function entites(texte: string): string {
  return texte.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    const k = e.toLowerCase();
    if (k === "amp") return "&";
    if (k === "lt") return "<";
    if (k === "gt") return ">";
    if (k === "quot") return '"';
    if (k === "apos") return "'";
    const code = k.startsWith("#x") ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    // Un code hors d'Unicode (au-delà de U+10FFFF) est ignoré comme les autres entités illisibles :
    // String.fromCodePoint lèverait et ferait échouer tout l'import.
    return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** Le texte d'un <si> ou d'un <is> : tous ses <t>, y compris ceux d'un texte
 *  enrichi (<r><t>…</t></r>). */
function texteDe(xml: string): string {
  let sortie = "";
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) sortie += entites(m[1] ?? "");
  return sortie;
}

/** « AB12 » → 27 (colonnes numérotées à partir de 0). */
function colonne(reference: string): number {
  const lettres = /^[A-Z]+/.exec(reference)?.[0] ?? "A";
  let n = 0;
  for (const c of lettres) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

export function litXlsx(octets: Uint8Array): Lignes {
  let taille = 0;
  const fichiers = unzipSync(octets, {
    filter: (f) => {
      const utile = f.name === "xl/workbook.xml" || f.name === "xl/_rels/workbook.xml.rels" ||
        f.name === "xl/sharedStrings.xml" || f.name.startsWith("xl/worksheets/sheet");
      if (utile) taille += f.originalSize;
      if (taille > LIMITE_OCTETS_DECOMPRESSES) throw new Error("Fichier trop volumineux une fois décompressé.");
      return utile;
    },
  });
  const lire = (nom: string) => (fichiers[nom] ? strFromU8(fichiers[nom]) : null);

  // La première feuille du classeur, dans l'ordre des onglets.
  const classeur = lire("xl/workbook.xml");
  const relations = lire("xl/_rels/workbook.xml.rels");
  let cheminFeuille = "xl/worksheets/sheet1.xml";
  const premiere = classeur ? /<sheet\b[^>]*\br:id="([^"]+)"/.exec(classeur)?.[1] : undefined;
  if (premiere && relations) {
    const cible = new RegExp(`<Relationship\\b[^>]*\\bId="${premiere}"[^>]*\\bTarget="([^"]+)"`).exec(relations)?.[1]
      ?? new RegExp(`<Relationship\\b[^>]*\\bTarget="([^"]+)"[^>]*\\bId="${premiere}"`).exec(relations)?.[1];
    if (cible) cheminFeuille = cible.startsWith("/") ? cible.slice(1) : `xl/${cible.replace(/^\.\//, "")}`;
  }
  const feuille = lire(cheminFeuille);
  if (!feuille) throw new Error("Aucune feuille lisible dans ce classeur.");

  const partagees: string[] = [];
  const sst = lire("xl/sharedStrings.xml");
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) partagees.push(texteDe(m[1]));

  const lignes: Lignes = [];
  // Une ligne vide peut s'écrire <row r="2"/> : ses attributs s'arrêtent au premier « /> » ou « > »
  // (comme pour les cellules), sinon elle avalait la ligne suivante, qui remontait d'un numéro.
  for (const rang of feuille.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const attributs = rang[1] ?? "";
    const numero = Number(/\br="(\d+)"/.exec(attributs)?.[1] ?? lignes.length + 1);
    const cellules: string[] = [];
    for (const c of (rang[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attr = c[1];
      const ref = /\br="([A-Z]+\d+)"/.exec(attr)?.[1];
      const type = /\bt="([^"]+)"/.exec(attr)?.[1] ?? "n";
      const contenu = c[2] ?? "";
      const v = /<v>([\s\S]*?)<\/v>/.exec(contenu)?.[1];
      let valeur = "";
      if (type === "s" && v !== undefined) valeur = partagees[Number(v)] ?? "";
      else if (type === "inlineStr") valeur = texteDe(contenu);
      else if (type === "b") valeur = v === "1" ? "oui" : "non";
      // Un code-barres gardé en nombre (« 6.191234100712E12 ») : ses chiffres, tant qu'ils y sont tous.
      else if (v !== undefined && type === "n" && /e/i.test(v) && Number.isSafeInteger(Number(v))) valeur = String(Number(v));
      else if (v !== undefined) valeur = entites(v);
      cellules[ref ? colonne(ref) : cellules.length] = valeur;
    }
    // Les lignes vides sautées par Excel gardent leur numéro : les erreurs
    // citent la ligne telle que l'utilisateur la voit dans son tableur.
    while (lignes.length < numero - 1) lignes.push([]);
    lignes.push(Array.from(cellules, (x) => (x ?? "").trim()));
  }
  return lignes;
}

/** Le séparateur d'un CSV : celui qui revient autant de fois sur le plus de lignes (un titre au-dessus des
 *  en-têtes n'en a pas). Le point-virgule et la tabulation passent d'abord : un prix s'écrit « 4,500 », et la
 *  virgule serait sur toutes les lignes. */
function separateurDe(texte: string): string {
  // (les cellules entre guillemets d'abord : une description y va à la ligne, avec ses virgules)
  const lignes = texte.slice(0, 200_000).replace(/"[^"]*"/g, "").split(/\r\n|\n|\r/, 60).filter((l) => l.trim() !== "");
  const regularite = (signe: string) => {
    const comptes = new Map<number, number>();
    for (const l of lignes) {
      const n = l.split(signe).length - 1;
      if (n > 0) comptes.set(n, (comptes.get(n) ?? 0) + 1);
    }
    return Math.max(0, ...comptes.values());
  };
  const [point, tabulation, virgule] = [regularite(";"), regularite("\t"), regularite(",")];
  const [signe, sur] = tabulation > point ? ["\t", tabulation] : [";", point];
  return sur > 0 && (sur * 2 >= lignes.length || sur >= virgule) ? signe : ",";
}

/** CSV : virgule, point-virgule (Excel en français) ou tabulation, guillemets
 *  doublés, retours à la ligne dans une cellule entre guillemets. */
export function litCsv(texte: string): Lignes {
  let sansBom = texte.replace(/^﻿/, "");
  // « sep=; » : la ligne qu'Excel lit pour connaître le séparateur ; elle garde sa place, vide.
  const annonce = /^"?sep=(.)"?(?=\r|\n)/i.exec(sansBom);
  if (annonce) sansBom = sansBom.slice(annonce[0].length);
  const separateur = annonce?.[1] ?? separateurDe(sansBom);
  const lignes: Lignes = [];
  let ligne: string[] = [];
  let cellule = "";
  let entre = false;
  for (let i = 0; i < sansBom.length; i++) {
    const c = sansBom[i];
    if (entre) {
      if (c === '"' && sansBom[i + 1] === '"') { cellule += '"'; i++; }
      else if (c === '"') entre = false;
      else cellule += c;
    } else if (c === '"') entre = true;
    else if (c === separateur) { ligne.push(cellule.trim()); cellule = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && sansBom[i + 1] === "\n") i++;
      ligne.push(cellule.trim()); lignes.push(ligne); ligne = []; cellule = "";
    } else cellule += c;
  }
  if (cellule !== "" || ligne.length > 0) { ligne.push(cellule.trim()); lignes.push(ligne); }
  return lignes;
}

/* Les 32 signes que Windows ajoute au latin-1 (€, œ, les apostrophes courbes). Écrits ici : le décodeur
   « windows-1252 » de l'hébergeur (Workers) n'est pas garanti, et les confondait avec du latin-1. */
const WINDOWS_1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

/** Les octets d'un fichier texte → son texte : UTF-8 s'il en est, sinon le latin-1 de Windows (une caisse, un
 *  vieil Excel), où chaque octet est une lettre ; UTF-16 s'il s'annonce. */
export function decode(octets: Uint8Array): string {
  if (octets[0] === 0xff && octets[1] === 0xfe) return new TextDecoder("utf-16le").decode(octets);
  if (octets[0] === 0xfe && octets[1] === 0xff) return new TextDecoder("utf-16be").decode(octets);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(octets);
  } catch {
    let texte = "";
    for (const o of octets) texte += o >= 0x80 && o < 0xa0 ? WINDOWS_1252[o - 0x80] : String.fromCharCode(o);
    return texte;
  }
}

/** Le bon lecteur selon le contenu (un .xlsx commence par « PK », la
 *  signature zip), pas selon le nom du fichier. */
export function litTableur(octets: Uint8Array): Lignes {
  if (octets[0] === 0x50 && octets[1] === 0x4b) return litXlsx(octets);
  // L'ancien .xls (avant 2007), un PDF, une image : on dit quoi faire, au lieu de lire du bruit.
  if (octets[0] === 0xd0 && octets[1] === 0xcf) throw new Error("C'est un ancien fichier Excel (.xls). Ouvrez-le, puis « Enregistrer sous » : Classeur Excel (.xlsx)");
  const texte = decode(octets);
  if (texte.startsWith("%PDF") || texte.slice(0, 2000).includes("\u0000")) throw new Error("Ce n'est pas un tableau : il faut un fichier Excel (.xlsx) ou CSV");
  return litCsv(texte);
}
