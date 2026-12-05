import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { preparerPhoto } from "@/lib/console/photo-navigateur";
import type { Emplacement } from "@/lib/console/images-marque";

/* Une photo préparée dans le navigateur (lib/console/photo-navigateur.ts).
   Bun n'a ni createImageBitmap ni <canvas> : deux doubles les remplacent, qui
   notent ce qu'on leur demande (dimensions, format, qualité). Les vrais
   globaux sont remis après chaque essai. */

type Bitmap = { width: number; height: number; close: () => void; fermee: boolean };
type Toile = {
  width: number; height: number; contexte: boolean;
  dessins: unknown[][]; demandes: { type: string; qualite: number }[];
  ctx: { imageSmoothingQuality: string; drawImage: (...a: unknown[]) => void } | null;
  getContext: (t: string) => Toile["ctx"];
  toBlob: (r: (b: Blob | null) => void, type: string, qualite: number) => void;
};

const g = globalThis as Record<string, unknown>;
const avant = { createImageBitmap: g.createImageBitmap, document: g.document };
let bitmap: Bitmap;
let toile: Toile;
let options: unknown;
let lecture: "ok" | "illisible";
/** Ce que rend toBlob pour chaque format demandé (null : échec). */
let formats: Record<string, string | null>;

function nouvelleToile(): Toile {
  const t: Toile = {
    width: 0, height: 0, contexte: true, dessins: [], demandes: [], ctx: null,
    getContext: () => (t.contexte ? (t.ctx = { imageSmoothingQuality: "low", drawImage: (...a) => t.dessins.push(a) }) : null),
    toBlob: (r, type, qualite) => {
      t.demandes.push({ type, qualite });
      const rendu = type in formats ? formats[type] : type;
      queueMicrotask(() => r(rendu === null ? null : new Blob(["x"], { type: rendu })));
    },
  };
  return t;
}

function image(width: number, height: number) {
  bitmap = { width, height, fermee: false, close: () => { bitmap.fermee = true; } };
}

const fichier = (nom: string, type = "image/jpeg") => new File(["octets"], nom, { type });

beforeEach(() => {
  image(3000, 2000);
  toile = nouvelleToile();
  options = undefined;
  lecture = "ok";
  formats = {};
  g.createImageBitmap = async (_f: unknown, o: unknown) => {
    options = o;
    if (lecture === "illisible") throw new Error("InvalidStateError");
    return bitmap;
  };
  g.document = { createElement: (tag: string) => (tag === "canvas" ? toile : null) };
});
const remettre = () => {
  for (const [k, v] of Object.entries(avant)) {
    if (v === undefined) delete g[k];
    else g[k] = v;
  }
};
afterEach(remettre);
afterAll(remettre);

describe("preparerPhoto — refus avant tout envoi", () => {
  test("un SVG n'est jamais une photo, par son type ou par son nom", async () => {
    expect(await preparerPhoto(fichier("logo.svg", "image/svg+xml"), "ouverture")).toEqual({ erreur: "Une photo de l'accueil est un JPEG, un PNG ou un WebP." });
    expect(await preparerPhoto(fichier("LOGO.SVG", ""), "recit")).toEqual({ erreur: "Une photo de l'accueil est un JPEG, un PNG ou un WebP." });
    expect(options).toBeUndefined();
  });

  test("un fichier que le navigateur ne sait pas lire est nommé dans le refus", async () => {
    lecture = "illisible";
    expect(await preparerPhoto(fichier("photo.heic", "image/heic"), "ouverture")).toEqual({
      erreur: "« photo.heic » n'est pas une image que le navigateur sait lire.",
    });
  });

  test("trop petite pour son emplacement : refusée, l'image refermée", async () => {
    image(800, 600);
    const r = await preparerPhoto(fichier("petite.jpg"), "ouverture");
    expect(r).toEqual({ erreur: "Image trop petite (800 × 600 px) : photo d'ouverture demande 1 200 px au moins sur son plus grand côté." });
    expect(bitmap.fermee).toBe(true);
    expect(toile.demandes).toEqual([]);
  });

  test("le cadrage pour téléphone doit être en hauteur", async () => {
    image(2000, 1200);
    const r = await preparerPhoto(fichier("paysage.jpg"), "ouverture_portrait");
    expect(r).toEqual({ erreur: "Le cadrage pour téléphone est en hauteur : cette image (2000 × 1200 px) est plus large que haute." });
    expect(bitmap.fermee).toBe(true);
  });

  test("une très grande image n'est pas refusée ici : elle sera réduite", async () => {
    image(9000, 6000);
    const r = await preparerPhoto(fichier("enorme.jpg"), "ouverture");
    expect("blob" in r).toBe(true);
  });
});

describe("preparerPhoto — réduite, redressée, en WebP", () => {
  test("l'orientation de l'appareil est appliquée à la lecture", async () => {
    await preparerPhoto(fichier("p.jpg"), "ouverture");
    expect(options).toEqual({ imageOrientation: "from-image" });
  });

  test("réduite dans la boîte de son emplacement, proportions gardées (4800 × 2400 → 2400 × 1200)", async () => {
    image(4800, 2400);
    const r = await preparerPhoto(fichier("p.jpg"), "ouverture");
    expect([toile.width, toile.height]).toEqual([2400, 1200]);
    expect(toile.dessins).toEqual([[bitmap, 0, 0, 2400, 1200]]);
    expect(toile.ctx?.imageSmoothingQuality).toBe("high");
    expect(bitmap.fermee).toBe(true);
    expect(r).toMatchObject({ nom: "ouverture.webp" });
    expect(toile.demandes).toEqual([{ type: "image/webp", qualite: 0.85 }]);
  });

  test("une image déjà dans la boîte n'est jamais agrandie", async () => {
    image(1200, 1000);
    await preparerPhoto(fichier("p.jpg"), "recit");
    expect([toile.width, toile.height]).toEqual([1200, 1000]);
  });

  test("le plus contraignant des deux côtés décide (logo de partenaire 1000 × 1000 → 300 × 300)", async () => {
    image(1000, 1000);
    await preparerPhoto(fichier("p.png", "image/png"), "partenaire");
    expect([toile.width, toile.height]).toEqual([300, 300]);
  });

  test("une image très allongée garde au moins un pixel de haut", async () => {
    image(6000, 4);
    await preparerPhoto(fichier("p.png", "image/png"), "partenaire");
    expect([toile.width, toile.height]).toEqual([600, 1]);
  });

  test("le blob rendu est celui de la toile, nommé d'après l'emplacement", async () => {
    const r = await preparerPhoto(fichier("IMG_0001.JPG"), "lookbook" as Emplacement);
    if (!("blob" in r)) throw new Error(r.erreur);
    expect(r.blob.type).toBe("image/webp");
    expect(r.nom).toBe("lookbook.webp");
  });
});

describe("preparerPhoto — sans WebP, en JPEG", () => {
  test("un navigateur qui rend un PNG à la place du WebP : JPEG à 0,88", async () => {
    formats = { "image/webp": "image/png" };
    const r = await preparerPhoto(fichier("p.jpg"), "recit");
    expect(toile.demandes).toEqual([{ type: "image/webp", qualite: 0.85 }, { type: "image/jpeg", qualite: 0.88 }]);
    expect(r).toMatchObject({ nom: "recit.jpg" });
    if ("blob" in r) expect(r.blob.type).toBe("image/jpeg");
  });

  test("un WebP qui échoue (null) : JPEG", async () => {
    formats = { "image/webp": null };
    const r = await preparerPhoto(fichier("p.jpg"), "banniere");
    expect(r).toMatchObject({ nom: "banniere.jpg" });
  });

  test("ni WebP ni JPEG : le navigateur ne sait pas préparer la photo", async () => {
    formats = { "image/webp": null, "image/jpeg": null };
    expect(await preparerPhoto(fichier("p.jpg"), "recit")).toEqual({ erreur: "Le navigateur ne sait pas préparer cette photo." });
  });

  test("sans contexte de dessin : même refus, l'image refermée", async () => {
    toile.contexte = false;
    expect(await preparerPhoto(fichier("p.jpg"), "recit")).toEqual({ erreur: "Le navigateur ne sait pas préparer cette photo." });
    expect(bitmap.fermee).toBe(true);
    expect(toile.demandes).toEqual([]);
  });
});
