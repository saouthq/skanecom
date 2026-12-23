import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { zipSync, strToU8 } from "fflate";

/* Un document joint à un ticket (alpha, console N008) : reconnu à ses octets,
   chiffré avant d'être déposé, rendu en téléchargement. Et la pièce d'identité
   d'un commerçant sans matricule (nadia N076). Le dépôt et la base sont
   simulés, et rendus à la fin. */

const vraiFichiers = { ...(await import("@/lib/gestion/fichiers")) };
const vraiService = { ...(await import("@/lib/console/service")) };
const depot = new Map<string, Uint8Array>();
let notes: Record<string, unknown>[] = [];
let refus: string | null = null;
mock.module("@/lib/gestion/fichiers", () => ({
  ...vraiFichiers,
  deposerFichier: async (c: string, corps: ArrayBuffer) => { depot.set(c, new Uint8Array(corps)); },
  lireFichier: async (c: string) => depot.get(c) ?? null,
}));
mock.module("@/lib/console/service", () => ({ ...vraiService, clientService: () => ({ rpc: async (_: string, x: Record<string, unknown>) => { notes.push(x); return { data: null, error: refus ? { message: refus } : null }; } }) }));
const { deposeCapture, nomDeDocument, rendreDocument, typeDocument } = await import("@/lib/assistance-serveur");
const { contexteDocument, poidsLisible } = await import("@/lib/assistance");
const { chiffrerOctets, dechiffrerOctets } = await import("@/lib/gestion/chiffre");
const { contexteIdentite, estPiece, lisNumero, pieceDite } = await import("@/lib/identite");
const avant = process.env.SKANFACT_CHIFFRE;
const erreurs = spyOn(console, "error").mockImplementation(() => {});
afterAll(() => {
  mock.module("@/lib/gestion/fichiers", () => vraiFichiers); mock.module("@/lib/console/service", () => vraiService); erreurs.mockRestore();
  if (avant === undefined) delete process.env.SKANFACT_CHIFFRE; else process.env.SKANFACT_CHIFFRE = avant;
});
beforeEach(() => { depot.clear(); notes = []; refus = null; process.env.SKANFACT_CHIFFRE = btoa(String.fromCharCode(...new Uint8Array(32).fill(7))); });

const o = (s: string) => new TextEncoder().encode(s);
const xlsx = (plus: Record<string, Uint8Array> = {}) => zipSync({ "[Content_Types].xml": strToU8("<x/>"), "xl/workbook.xml": strToU8("<x/>"), ...plus });

describe("reconnaître un document à ce qu'il contient", () => {
  test("PDF, Excel, CSV (en UTF-8, avec sa marque, ou en UTF-16)", () => {
    expect(typeDocument(o("%PDF-1.7"), "n'importe")).toEqual({ type: "pdf" });
    expect(typeDocument(xlsx(), "tarif.csv")).toEqual({ type: "xlsx" });
    expect(typeDocument(o("réf;prix\n1;2"), "Tarif.CSV")).toEqual({ type: "csv" });
    expect(typeDocument(o("\uFEFFréf;prix"), "tarif.csv")).toEqual({ type: "csv" });
    expect(typeDocument(new Uint8Array([0xff, 0xfe, 0x41, 0x00]), "tarif.txt")).toEqual({ type: "csv" });
  });
  test("ce qui se déguise est refusé, en disant quoi faire", () => {
    const e = (x: Uint8Array, n: string) => (typeDocument(x, n) as { erreur: string }).erreur;
    expect(e(xlsx({ "xl/vbaProject.bin": o("x") }), "tarif.xlsx")).toContain("macros");
    expect(e(zipSync({ "a.txt": o("x") }), "tarif.xlsx")).toContain("On joint une image");
    expect(e(new Uint8Array([0x50, 0x4b, 1, 2, 3]), "tarif.xlsx")).toContain("abîmé");
    expect(e(new Uint8Array([0xd0, 0xcf, 0x11]), "tarif.xls")).toContain(".xlsx");
    expect(e(o("  <html><script>"), "tarif.csv")).toContain("On joint une image");
    expect(e(new Uint8Array([0x4d, 0x5a, 0, 1]), "tarif.csv")).toContain("On joint une image");
    expect(e(o("réf;prix"), "tarif.exe")).toContain("On joint une image");
  });
  test("son nom, sans rien qui trompe un en-tête ou un dossier", () => {
    expect(nomDeDocument('C:\\Bureau\\Tarif "été".csv.exe', "csv")).toBe("Tarif été .csv.csv");
    expect(nomDeDocument("../../.csv", "csv")).toBe("fichier.csv");
  });
  test("son poids se lit", () => {
    expect([1, 900, 34 * 1024, 2.13 * 1024 * 1024].map(poidsLisible)).toEqual(["1 octet", "900 octets", "34 Ko", "2,1 Mo"]);
  });
});

describe("déposé chiffré, rendu en téléchargement", () => {
  test("aller et retour : le dépôt ne contient jamais le fichier en clair", async () => {
    const r = (await deposeCapture("maymar", new File([o("réf;prix d'achat\n1;12,500")], "Tarif été.csv"))) as { chemin: string };
    expect(r.chemin).toMatch(/^maymar\/assistance\/f-[0-9a-f]{32}\.csv$/);
    expect(notes).toEqual([{ p_slug: "maymar", p_chemin: r.chemin, p_nom: "Tarif été.csv", p_poids: 26 }]);
    expect(new TextDecoder().decode(depot.get(r.chemin))).not.toContain("prix");
    const rep = await rendreDocument({ chemin: r.chemin, nom: "Tarif été.csv" });
    expect(await rep.text()).toContain("prix d'achat");
    expect(rep.headers.get("x-content-type-options")).toBe("nosniff");
    expect(rep.headers.get("content-disposition")).toBe("attachment; filename=\"Tarif ete.csv\"; filename*=UTF-8''Tarif%20%C3%A9t%C3%A9.csv");
    expect(rep.headers.get("cache-control")).toContain("no-store");
  });
  test("introuvable, ou recopié sous un autre nom : rien ne s'ouvre", async () => {
    expect((await rendreDocument(null)).status).toBe(404);
    expect((await rendreDocument({ chemin: "maymar/assistance/f-x.csv", nom: "x.csv" })).status).toBe(404);
    const chiffre = (await chiffrerOctets(o("secret"), contexteDocument("maymar/assistance/f-a.csv")))!;
    depot.set("maymar/assistance/f-b.csv", chiffre);
    expect((await rendreDocument({ chemin: "maymar/assistance/f-b.csv", nom: "b.csv" })).status).toBe(404);
  });
  test("la base refuse : rien n'est déposé, et le message le dit", async () => {
    refus = "Fichier refusé";
    expect(await deposeCapture("maymar", new File([o("%PDF-1.7")], "a.pdf"))).toEqual({ erreur: "Le dépôt du fichier a échoué : recommencez dans un instant, ou envoyez le message sans lui." });
    expect(depot.size).toBe(0);
  });
  test("sans le secret du serveur, rien ne se chiffre ni ne se déchiffre", async () => {
    delete process.env.SKANFACT_CHIFFRE;
    expect(await chiffrerOctets(o("x"), "c")).toBeNull();
    expect(await dechiffrerOctets(new Uint8Array(40), "c")).toBeNull();
  });
});

describe("la pièce d'identité d'un commerçant sans matricule", () => {
  test("une CIN compte huit chiffres, une autre pièce de six à vingt caractères", () => {
    expect(lisNumero("cin", "0 123 45 67")).toEqual({ numero: "01234567" });
    expect(lisNumero("cin", "1234567")).toEqual({ erreur: "Une CIN compte 8 chiffres." });
    expect(lisNumero("passeport", " ab 123456 ")).toEqual({ numero: "AB123456" });
    expect("erreur" in lisNumero("sejour", "é")).toBe(true);
  });
  test("on n'en dit que la fin", () => {
    expect(pieceDite({ genre: "cin", fin: "678" })).toBe("CIN se terminant par 678");
    expect([estPiece("cin"), estPiece("permis"), estPiece("toString")]).toEqual([true, false, false]);
    expect(contexteIdentite("b1")).toBe("identite:b1");
  });
});
