import { describe, expect, test } from "bun:test";
import {
  choixDeClair, choixEnClair, groupesAlertes, messageImport, nomRefusees, optionsDuFormulaire, phraseAnnulation, phraseBilan, refuseesCsv, reponseModele,
  type AnnulationImport, type BilanImport,
} from "@/lib/console/import-ecran";

/* L'import, côté écran (lib/console/import-ecran.ts) : les choix, les phrases, les lignes refusées. */

const bilan = (b: Partial<BilanImport>) => ({ produits_nouveaux: 0, changees: 0, inchangees: 0, refusees: 0, etat: "brouillon", ...b }) as BilanImport;
const annulation = (a: Partial<AnnulationImport>) => ({ articles_retires: 0, declinaisons_retirees: 0, remis: 0, stocks_rendus: 0, rayons_retires: 0, gardes_total: 0, gardes: [], ...a }) as AnnulationImport;

describe("optionsDuFormulaire", () => {
  const lis = (champs: Record<string, string>) => optionsDuFormulaire((n) => champs[n] ?? "");
  test("sans rien choisir : en brouillon, les rayons se créent, les fiches se gardent", () => {
    expect(lis({})).toEqual({ etat: "brouillon", lieu: null, rayons: "creer", fiches: "garder" });
  });
  test("chaque choix ; une case des rayons décochée se lit à sa trace", () => {
    const lieu = "11111111-2222-3333-4444-555555555555";
    expect(lis({ etat: "vitrine", lieu, rayons_vus: "1", fiches: "1", suivre_achats: "1" })).toEqual({ etat: "vitrine", lieu, rayons: "ignorer", fiches: "remplacer", suivre_achats: true });
    expect(lis({ etat: "autre", lieu: "x", rayons_vus: "1", rayons: "1" })).toEqual({ etat: "brouillon", lieu: null, rayons: "creer", fiches: "garder" });
  });
});

describe("les phrases", () => {
  test("le bilan d'un import", () => {
    expect(phraseBilan(bilan({ produits_nouveaux: 55, refusees: 3 }))).toBe("C'est importé : 55 nouveaux articles en brouillon. 3 lignes refusées : corrigez-les et redéposez-les.");
    expect(phraseBilan(bilan({ produits_nouveaux: 1, etat: "vitrine", changees: 1, inchangees: 2 }))).toBe("C'est importé : 1 nouvel article en vitrine, 1 référence mise à jour, 2 références déjà à jour.");
    expect(phraseBilan(bilan({ changees: 2 }))).toBe("C'est importé : 2 références mises à jour.");
    expect(phraseBilan(bilan({ deja: true }))).toBe("Ce fichier était déjà importé, rien n'est passé deux fois : rien à changer.");
  });
  test("ce qu'une annulation a défait, et ce qui reste", () => {
    expect(phraseAnnulation(annulation({ articles_retires: 2, declinaisons_retirees: 1, remis: 1, stocks_rendus: 3, rayons_retires: 1, gardes_total: 1 })))
      .toBe("Import annulé : 2 articles retirés, 1 déclinaison retirée, 1 référence remise comme avant, 3 stocks repris, 1 rayon retiré. 1 article a bougé depuis et reste tel quel.");
    expect(phraseAnnulation(annulation({}))).toBe("Import annulé : rien à défaire.");
  });
});

describe("groupesAlertes", () => {
  test("les signalements par sorte, avec le nombre que la base a compté", () => {
    const l = (ligne: number, motif: string, nombre: number) => ({ ligne, reference: "", produit: null, motifs: [motif], nombre });
    const g = groupesAlertes([
      l(9, "Vendu 3,500 TTC, sous son prix d'achat (4,000 HT)", 1), l(4, "Code-barres « 1 » sur 7 lignes : laissé de côté", 7), l(5, "Code-barres « 1 » sur 7 lignes : laissé de côté", 7),
      l(6, "Le code-barres « 2 » est déjà celui de la référence « X » : laissé de côté", 2), l(2, "Même nom que la ligne 1 : deux articles séparés", 900), l(3, "Une phrase nouvelle", 1),
      { ligne: 8, reference: "", produit: null, motifs: [] },
    ]);
    expect(g.map((x) => [x.titre, x.nombre, x.lignes.length])).toEqual([
      ["Vendus sous leur prix d'achat", 1, 1], ["Code-barres laissé de côté", 9, 3], ["Même nom qu'une autre référence", 900, 1], ["Autres signalements", 2, 2],
    ]);
  });
});

describe("les lignes refusées, à corriger et à redéposer", () => {
  test("les colonnes d'origine, et le motif au bout", () => {
    expect(refuseesCsv({ entetes: ["CODE", "NOM"], lignes: [{ cellules: ["A1", "Vis; bois", "12"], motifs: ["Prix manquant", "En double"] }, { cellules: null, motifs: ["?"] }] }))
      .toBe("\uFEFFCODE;NOM;;Motif du refus\r\nA1;\"Vis; bois\";12;\"Prix manquant ; En double\"\r\n;;;?\r\n");
  });
  test("un fichier sans noms de colonnes en reçoit", () => {
    expect(refuseesCsv({ entetes: null, lignes: [{ cellules: ["A1", null], motifs: ["x"] }] })).toBe("\uFEFFColonne 1;Colonne 2;Motif du refus\r\nA1;;x\r\n");
  });
  test("le nom du fichier, sans accent ni guillemet", () => {
    expect(nomRefusees("Liste \"été\" n°2.xlsx")).toBe("Liste-ete-n2-a-corriger.csv");
    expect(nomRefusees("حقائب.csv")).toBe("catalogue-a-corriger.csv");
  });
});

describe("messageImport", () => {
  test("une phrase de la base passe telle quelle, une erreur technique jamais", () => {
    expect(messageImport({ hint: "role", code: "42501", message: "Rôle insuffisant" })).toBe("Seuls le propriétaire et les administrateurs importent un fichier.");
    expect(messageImport({ code: "57014" })).toContain("Découpez-le en deux");
    expect(messageImport({ code: "23514", message: "Le fichier est vide." })).toBe("Le fichier est vide.");
    expect(messageImport({ code: "23514", message: "new row violates check constraint" })).toContain("n'a pas abouti");
    expect(messageImport({ code: "23505", message: "duplicate key" })).toContain("n'a pas abouti");
  });
});

test("les colonnes choisies passent par l'adresse, et en reviennent", () => {
  expect(choixDeClair(choixEnClair(["reference", "lieu:1", "axe"]))).toEqual(["reference", "lieu:1", "axe"]);
  expect(choixDeClair(undefined)).toEqual([]);
});

test("le modèle se télécharge en UTF-8 annoncé", async () => {
  const r = reponseModele();
  expect(r.headers.get("content-disposition")).toContain("modele-catalogue-skanecom.csv");
  expect([...new Uint8Array(await r.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
});
