import { describe, expect, test } from "bun:test";
import {
  EXTENSIONS_PHOTO,
  PHOTOS_MAX,
  aIgnorer,
  cibleDe,
  cle,
  indexer,
  rapprocher,
  sansRang,
  type FichierPhoto,
  type ProduitReference,
} from "@/lib/console/photos-import";

/* Les photos à l'import (lib/console/photos-import.ts) : rapprocher un
   dossier de photos du catalogue, par référence, adresse ou nom. */

const produit = (id: string, nom: string, slug: string, skus: (string | [string, string | null])[], photos = 0): ProduitReference => ({
  id, nom, slug, publie: true, photos,
  variantes: skus.map((s, i) => (Array.isArray(s) ? { id: `${id}-v${i}`, sku: s[0], libelle: s[1] } : { id: `${id}-v${i}`, sku: s, libelle: null })),
});

const VALISE = produit("p1", "Valise rigide 4 roues", "valise-rigide-4-roues", [["VAL-55-NOIR", "Noir · Cabine"], ["VAL-55-BLEU", "Bleu · Cabine"]]);
const PERCEUSE = produit("p2", "Perceuse à percussion 18 V", "perceuse-percussion-18-v", ["DCD791-KIT"]);
const SAC = produit("p3", "Sac à dos", "sac-a-dos", ["SAC-1"], 3);

const fichiers = (...chemins: string[]): FichierPhoto[] => chemins.map((chemin, i) => ({ chemin, taille: 1000 + i }));

describe("cle", () => {
  test("« DCD791-KIT (2) » → « dcd791-kit-2 »", () => {
    expect(cle("DCD791-KIT (2)")).toBe("dcd791-kit-2");
  });
  test("« Perceuse à percussion 18 V » → « perceuse-a-percussion-18-v »", () => {
    expect(cle("Perceuse à percussion 18 V")).toBe("perceuse-a-percussion-18-v");
  });
  test("majuscules, accents, espaces et ponctuation ne comptent pas", () => {
    expect(cle("  Été__2026 !! ")).toBe(cle("ete 2026"));
    expect(cle("...")).toBe("");
  });
});

describe("sansRang", () => {
  test("« val-55-noir-2 » → base « val-55-noir », rang 2", () => {
    expect(sansRang("val-55-noir-2")).toEqual({ base: "val-55-noir", rang: 2 });
  });
  test("« DCD791-KIT (3) », « photo_01 », « Sac 007 », « a.4 » : le numéro d'ordre, zéros de tête ôtés", () => {
    expect(sansRang("DCD791-KIT (3)")).toEqual({ base: "dcd791-kit", rang: 3 });
    expect(sansRang("DCD791-KIT(3)")).toEqual({ base: "dcd791-kit", rang: 3 });
    expect(sansRang("photo_01")).toEqual({ base: "photo", rang: 1 });
    expect(sansRang("Sac 007")).toEqual({ base: "sac", rang: 7 });
    expect(sansRang("a.4")).toEqual({ base: "a", rang: 4 });
  });
  test("pas de numéro d'ordre, ou trois chiffres : null", () => {
    expect(sansRang("valise")).toBeNull();
    expect(sansRang("12")).toBeNull();
    expect(sansRang("photo-100")).toBeNull();
  });
  test("une base sans lettre ni chiffre : null", () => {
    expect(sansRang("!!-2")).toBeNull();
  });
});

describe("aIgnorer", () => {
  test("une photo JPEG, PNG ou WebP passe, quelle que soit la casse", () => {
    for (const c of ["a.jpg", "a.JPEG", "dossier/a.png", "a.webp"]) expect(aIgnorer(c)).toBe(false);
  });
  test("autre chose qu'une photo, un fichier caché, un dossier système ou un dossier seul : écarté", () => {
    for (const c of ["a.gif", "a.heic", "notes.txt", ".DS_Store", "dossier/._a.jpg", "__MACOSX/VAL/a.jpg", "dossier/"]) expect(aIgnorer(c)).toBe(true);
  });
  test("les extensions reconnues", () => {
    expect(EXTENSIONS_PHOTO.test("x.jpe")).toBe(false);
    expect(EXTENSIONS_PHOTO.test("x.jpg")).toBe(true);
  });
});

describe("indexer", () => {
  test("une référence mène à sa déclinaison quand le produit en a plusieurs", () => {
    const i = indexer([VALISE]);
    expect(i.get("val-55-noir")).toEqual({ produit: VALISE, varianteId: "p1-v0", libelle: "Noir · Cabine" });
  });
  test("une référence unique mène au produit, sans déclinaison attitrée", () => {
    const i = indexer([PERCEUSE]);
    expect(i.get("dcd791-kit")).toEqual({ produit: PERCEUSE, varianteId: null, libelle: null });
  });
  test("le produit se trouve aussi par son adresse et par son nom", () => {
    const i = indexer([PERCEUSE]);
    expect(i.get("perceuse-percussion-18-v")?.produit).toBe(PERCEUSE);
    expect(i.get("perceuse-a-percussion-18-v")?.produit).toBe(PERCEUSE);
  });
  test("un nom porté par deux produits ne mène à aucun", () => {
    const a = produit("a", "Valise", "valise-a", ["A"]);
    const b = produit("b", "Valise", "valise-b", ["B"]);
    const i = indexer([a, b]);
    expect(i.get("valise")).toBeUndefined();
    expect(i.get("valise-a")?.produit).toBe(a);
  });
  test("une référence l'emporte sur un nom ou une adresse identique", () => {
    const a = produit("a", "Sac", "sac-a", ["X"]);
    const b = produit("b", "Autre", "autre", ["SAC"]);
    expect(indexer([a, b]).get("sac")?.produit).toBe(b);
  });
  test("références, adresses et noms vides ne sont pas indexés", () => {
    const i = indexer([produit("v", "!!!", "", ["", "--"])]);
    expect(i.size).toBe(0);
  });
});

describe("cibleDe", () => {
  const index = indexer([VALISE, PERCEUSE]);

  test("le nom du fichier tel quel : rang 0", () => {
    expect(cibleDe("DCD791-KIT.jpg", index)).toEqual({ cible: index.get("dcd791-kit")!, rang: 0 });
  });
  test("puis sans son numéro d'ordre : « DCD791-KIT (3).jpg » est la 3e", () => {
    expect(cibleDe("photos/DCD791-KIT (3).JPG", index)?.rang).toBe(3);
    expect(cibleDe("VAL-55-BLEU-2.webp", index)).toEqual({ cible: index.get("val-55-bleu")!, rang: 2 });
  });
  test("puis le nom du dossier : un dossier par référence, son rang est sa place dans le dossier (calculée par rapprocher)", () => {
    expect(cibleDe("VAL-55-NOIR/2.jpg", index)).toEqual({ cible: index.get("val-55-noir")!, rang: null });
    expect(cibleDe("VAL-55-NOIR/face.jpg", index)?.rang).toBeNull();
    expect(cibleDe("Perceuse à percussion 18 V/vue-1.png", index)?.cible.produit).toBe(PERCEUSE);
  });
  test("un dossier numéroté (« DCD791-KIT (2) ») mène encore à sa référence", () => {
    expect(cibleDe("DCD791-KIT (2)/3.jpg", index)).toEqual({ cible: index.get("dcd791-kit")!, rang: null });
  });
  test("le nom du fichier l'emporte sur celui du dossier", () => {
    expect(cibleDe("DCD791-KIT/VAL-55-NOIR.jpg", index)?.cible.varianteId).toBe("p1-v0");
  });
  test("rien de connu : null", () => {
    expect(cibleDe("vacances/plage.jpg", index)).toBeNull();
    expect(cibleDe("!!!.jpg", index)).toBeNull();
    expect(cibleDe("", index)).toBeNull();
  });
});

describe("rapprocher", () => {
  test("chaque photo part vers son produit, dans l'ordre de ses rangs", () => {
    const f = fichiers("VAL-55-NOIR-3.jpg", "VAL-55-NOIR.jpg", "VAL-55-BLEU-2.jpg", "DCD791-KIT.jpg");
    const r = rapprocher(f, [VALISE, PERCEUSE], false);
    expect(r.sansProduit).toEqual([]);
    expect(r.ignores).toEqual([]);
    // Triés par nom de produit, à la française : Perceuse avant Valise.
    expect(r.groupes.map((g) => g.produit.id)).toEqual(["p2", "p1"]);
    expect(r.groupes[1].envoyer).toEqual([
      { index: 1, varianteId: "p1-v0", libelle: "Noir · Cabine" },
      { index: 2, varianteId: "p1-v1", libelle: "Bleu · Cabine" },
      { index: 0, varianteId: "p1-v0", libelle: "Noir · Cabine" },
    ]);
  });

  test("dans un dossier, l'ordre des noms, numéros compris (2 avant 10)", () => {
    const f = fichiers("VAL-55-NOIR/vue 10.jpg", "VAL-55-NOIR/vue 2.jpg", "VAL-55-NOIR/arriere.jpg", "VAL-55-NOIR/avant.jpg");
    // arriere, avant, vue 2, vue 10 : l'ordre alphabétique, les nombres lus comme des nombres.
    expect(rapprocher(f, [VALISE], false).groupes[0].envoyer.map((e) => e.index)).toEqual([2, 3, 1, 0]);
  });

  test("les fichiers à écarter et les doublons (même nom, même taille) sont ignorés", () => {
    const f: FichierPhoto[] = [
      { chemin: "DCD791-KIT.jpg", taille: 500 },
      { chemin: "copie/DCD791-KIT.jpg", taille: 500 },
      { chemin: "DCD791-KIT.jpg", taille: 501 },
      { chemin: ".DS_Store", taille: 10 },
      { chemin: "lisez-moi.txt", taille: 10 },
    ];
    const r = rapprocher(f, [PERCEUSE], false);
    expect(r.ignores).toEqual([1, 3, 4]);
    expect(r.groupes[0].envoyer.map((e) => e.index)).toEqual([0, 2]);
  });

  test("une photo sans produit est mise à part", () => {
    const r = rapprocher(fichiers("plage.jpg", "DCD791-KIT.jpg"), [PERCEUSE], false);
    expect(r.sansProduit).toEqual([0]);
    expect(r.groupes).toHaveLength(1);
  });

  test("sans « compléter », un produit qui a déjà des photos les garde : un second envoi ne double rien", () => {
    const r = rapprocher(fichiers("SAC-1.jpg", "SAC-1-2.jpg"), [SAC], false);
    expect(r.groupes).toEqual([{ produit: SAC, envoyer: [], gardees: [0, 1], enTrop: [] }]);
  });

  test("avec « compléter », un produit qui a déjà des photos en reçoit jusqu'à douze en tout", () => {
    const f = fichiers(...Array.from({ length: 12 }, (_, i) => `SAC-1-${i + 1}.jpg`));
    const g = rapprocher(f, [SAC], true).groupes[0];
    expect(g.envoyer).toHaveLength(PHOTOS_MAX - 3);
    expect(g.enTrop).toEqual([9, 10, 11]);
    expect(g.gardees).toEqual([]);
  });

  test("au-delà des douze photos d'un produit, le reste est en trop", () => {
    const f = fichiers(...Array.from({ length: 14 }, (_, i) => `DCD791-KIT-${i + 1}.jpg`));
    const g = rapprocher(f, [PERCEUSE], false).groupes[0];
    expect(PHOTOS_MAX).toBe(12);
    expect(g.envoyer).toHaveLength(12);
    expect(g.enTrop).toEqual([12, 13]);
  });

  test("un produit déjà plein (12 photos) : tout est en trop, même en complétant", () => {
    const plein = produit("p9", "Plein", "plein", ["PL"], 12);
    const g = rapprocher(fichiers("PL.jpg"), [plein], true).groupes[0];
    expect(g.envoyer).toEqual([]);
    expect(g.enTrop).toEqual([0]);
  });

  test("aucun fichier : un rapport vide", () => {
    expect(rapprocher([], [VALISE], true)).toEqual({ groupes: [], sansProduit: [], ignores: [] });
  });

  const VAL55 = produit("p5", "Valise 55", "valise-55", ["VAL-55"]);
  const ordre = (f: FichierPhoto[], g = rapprocher(f, [VAL55], false).groupes[0]) => g.envoyer.map((e) => f[e.index].chemin);

  test("dans un dossier par référence, les noms d'appareil photo partent dans l'ordre du dossier", () => {
    // Avant la correction : IMG_1300, IMG_1301, IMG_1298, IMG_1299 (rang lu sur les deux derniers chiffres).
    const f = fichiers("VAL-55/IMG_1298.jpg", "VAL-55/IMG_1299.jpg", "VAL-55/IMG_1300.jpg", "VAL-55/IMG_1301.jpg");
    expect(ordre(f)).toEqual(["VAL-55/IMG_1298.jpg", "VAL-55/IMG_1299.jpg", "VAL-55/IMG_1300.jpg", "VAL-55/IMG_1301.jpg"]);
    // Les noms horodatés d'un téléphone, d'un jour au suivant, déposés dans le désordre.
    const t = fichiers("VAL-55/IMG_20261206_000004.jpg", "VAL-55/IMG_20261205_235959.jpg", "VAL-55/IMG_20261205_101602.jpg", "VAL-55/IMG_20261205_101559.jpg");
    expect(ordre(t)).toEqual([
      "VAL-55/IMG_20261205_101559.jpg", "VAL-55/IMG_20261205_101602.jpg", "VAL-55/IMG_20261205_235959.jpg", "VAL-55/IMG_20261206_000004.jpg",
    ]);
  });

  test("au-delà de douze photos dans un dossier, ce sont les dernières du dossier qui sont en trop", () => {
    const f = fichiers(...Array.from({ length: 14 }, (_, i) => `VAL-55/IMG_${1290 + i}.jpg`));
    const g = rapprocher(f, [VAL55], false).groupes[0];
    expect(g.enTrop.map((i) => f[i].chemin)).toEqual(["VAL-55/IMG_1302.jpg", "VAL-55/IMG_1303.jpg"]);
    expect(ordre(f, g)[0]).toBe("VAL-55/IMG_1290.jpg");
  });

  test("un dossier par déclinaison : la 1re photo de chaque dossier avant la 2e, comme « -2 » à côté de la référence", () => {
    const f = fichiers("VAL-55-NOIR/IMG_1301.jpg", "VAL-55-NOIR/IMG_1299.jpg", "VAL-55-BLEU/IMG_0007.jpg", "VAL-55-BLEU/IMG_0008.jpg", "VAL-55-NOIR.jpg");
    const g = rapprocher(f, [VALISE], false).groupes[0];
    // La photo nommée d'après la référence (rang 0), puis Bleu 1, Noir 1, Bleu 2, Noir 2.
    expect(g.envoyer.map((e) => f[e.index].chemin)).toEqual([
      "VAL-55-NOIR.jpg", "VAL-55-BLEU/IMG_0007.jpg", "VAL-55-NOIR/IMG_1299.jpg", "VAL-55-BLEU/IMG_0008.jpg", "VAL-55-NOIR/IMG_1301.jpg",
    ]);
  });
});
