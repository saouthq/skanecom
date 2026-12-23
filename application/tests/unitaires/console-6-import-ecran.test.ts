import { describe, expect, test } from "bun:test";
import {
  changementsDits, choixDeClair, choixEnClair, colonneDouteuse, groupesAlertes, messageImport, nomRefusees, optionsDuFormulaire, phraseAnnulation, phraseBilan, refuseesCsv, reponseModele, resumeChangements,
  type AnnulationImport, type BilanImport, type ChangementsImport,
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
      .toBe("Import annulé : 2 articles retirés, 1 version retirée, 1 référence remise comme avant, 3 stocks repris, 1 rayon retiré. 1 article a bougé depuis et reste tel quel.");
    expect(phraseAnnulation(annulation({}))).toBe("Import annulé : rien à défaire.");
  });
});

describe("ce qui change sur des articles déjà là", () => {
  test("chaque valeur, avant et après, avec son écart ; un prix qui tombe de moitié se voit", () => {
    expect(changementsDits({ prix: [412_750, 398_000], barre: [500_000, null], stock: [7, 6], poids: [2_600, 180], tva: [7, 19], versions: [{}, { taille: "38", couleur: "Noir" }] })).toEqual([
      { cle: "prix", libelle: "Prix de vente", avant: "412,750", apres: "398,000", ecart: "−4 %" },
      { cle: "barre", libelle: "Prix barré", avant: "500,000", apres: "rien" },
      { cle: "tva", libelle: "TVA", avant: "7 %", apres: "19 %" },
      { cle: "stock", libelle: "Stock", avant: "7", apres: "6" },
      { cle: "poids", libelle: "Poids", avant: "2,6 kg", apres: "180 g", ecart: "−93 %" },
      { cle: "versions", libelle: "Version", avant: "une seule", apres: "38, Noir" },
    ]);
    expect(changementsDits({ prix: [229_000, 13_900] })[0]).toMatchObject({ fort: true, ecart: "−94 %" });
    expect(changementsDits({ prix: [10_000, 20_000], achat: [null, 5_000], versions: [null, null] }).map((c) => [c.avant, c.apres, c.fort])).toEqual([["10,000", "20,000", true], ["rien", "5,000", undefined], ["une seule", "une seule", undefined]]);
  });

  const c = (par: ChangementsImport["par"], forts = 0): ChangementsImport => ({ total: 1, pareils: 0, forts, par, lignes: [] });
  const p = (montent = 0, baissent = 0, neufs = 0, tombent = 0) => ({ montent, baissent, neufs, tombent });
  test("le résumé : combien montent, combien baissent", () => {
    expect(resumeChangements(c({ prix: p(300, 112), achat: p(0, 0, 2), barre: p(0, 0, 0, 1), stock: p(1, 1), poids: p(5) })))
      .toEqual(["412 prix de vente : 300 montent, 112 baissent", "2 prix d'achat : 2 s'ajoutent", "1 prix barré : 1 disparaît", "2 stocks : 1 monte, 1 baisse"]);
    expect(resumeChangements(c({ prix: p(0, 0, 1, 2) }))).toEqual(["3 prix de vente : 1 s'ajoute, 2 disparaissent"]);
  });
  test("une colonne douteuse : un tiers des prix double, ou tombe de moitié", () => {
    expect(colonneDouteuse(c({ prix: p(4, 5) }, 3))).toBe(true);
    expect(colonneDouteuse(c({ prix: p(4, 6) }, 3))).toBe(false);
    expect(colonneDouteuse(c({ prix: p(1, 1) }, 2))).toBe(false);
    expect(colonneDouteuse(c({ stock: p(1) }))).toBe(false);
    expect(colonneDouteuse(undefined)).toBe(false);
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
