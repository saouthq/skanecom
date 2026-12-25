import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PhotosEnLot, photosQuiManquent, type LotPhotos } from "@/components/console/import/PhotosEnLot";
import { ecartesDits, rapprocher, resteAEnvoyer, type FichierPhoto, type ProduitReference } from "@/lib/console/photos-import";
import { ecranFerme } from "@/lib/gestion/roles";

/* Les photos en lot, ouvertes au commerçant (console N104) : dix articles importés, puis dix fiches à ouvrir. Les
   photos d'un téléphone n'ont pas de nom utile : on dit pour quel article, sous chacune. */

const article = (id: string, nom: string, photos = 0): ProduitReference => ({
  id, nom, slug: id, publie: true, photos, variantes: [{ id: `${id}-v`, sku: id.toUpperCase(), libelle: null }],
});
const VASE = article("vase-1", "Vase en grès");
const LAMPE = article("lampe-2", "Lampe à poser", 3);
const fichiers = (...noms: string[]): FichierPhoto[] => noms.map((chemin, i) => ({ chemin, taille: 1000 + i }));

describe("l'article dit à la main", () => {
  const photos = fichiers("IMG_2041.jpg", "VASE-1.jpg", "IMG_2042.jpg");
  test("sans rien dire, les photos du téléphone attendent", () => {
    const r = rapprocher(photos, [VASE, LAMPE], false);
    expect(r.sansProduit).toEqual([0, 2]);
    expect(r.groupes.map((g) => g.envoyer.map((e) => e.index))).toEqual([[1]]);
  });
  test("dites pour le vase, elles viennent après celle que son nom place", () => {
    const r = rapprocher(photos, [VASE, LAMPE], false, { 0: "vase-1", 2: "vase-1" });
    expect(r.sansProduit).toEqual([]);
    expect(r.groupes[0].envoyer.map((e) => e.index)).toEqual([1, 0, 2]);
  });
  test("un article qui a déjà des photos : celle qu'on lui choisit part, celle que son nom place attend", () => {
    const r = rapprocher(fichiers("LAMPE-2.jpg", "IMG_1.jpg"), [VASE, LAMPE], false, { 1: "lampe-2" });
    expect(r.groupes[0].envoyer.map((e) => e.index)).toEqual([1]);
    expect(r.groupes[0].gardees).toEqual([0]);
  });
  test("jamais plus de douze photos par article ; un article disparu ne compte pas", () => {
    const plein = article("plein", "Plein", 11);
    const r = rapprocher(fichiers("a.jpg", "b.jpg", "c.jpg"), [plein], false, { 0: "plein", 1: "plein", 2: "parti" });
    expect([r.groupes[0].envoyer.length, r.groupes[0].enTrop, r.sansProduit]).toEqual([1, [1], [2]]);
  });
});

describe("un envoi coupé au milieu se reprend", () => {
  const photos = fichiers("IMG_1.jpg", "VASE-1-2.jpg", "VASE-1.jpg", "IMG_2.jpg", "VASE-1-3.jpg", "IMG_3.jpg");
  const choix = { 0: "lampe-2", 5: "lampe-2" };
  const r = rapprocher(photos, [VASE, LAMPE], false, choix);
  const nomsDe = (x: { envoyer: { index: number }[] } | undefined, dans: FichierPhoto[]) => x?.envoyer.map((e) => dans[e.index].chemin);

  test("la lampe et la première du vase sont parties, puis le réseau coupe : rien n'est à rechoisir", () => {
    expect(r.groupes.map((g) => g.envoyer.map((e) => e.index))).toEqual([[0, 5], [2, 1, 4]]);
    const suite = resteAEnvoyer(photos, r, choix, new Set([0, 5, 2]));
    expect(suite.fichiers.map((f) => f.chemin)).toEqual(["VASE-1-2.jpg", "VASE-1-3.jpg", "IMG_2.jpg"]);
    // Le vase a maintenant une photo : la suite part quand même, dans l'ordre, et celle qui attendait attend encore.
    const encore = rapprocher(suite.fichiers, [{ ...VASE, photos: 1 }, { ...LAMPE, photos: 5 }], false, { ...suite.places, ...suite.choix });
    expect(encore.groupes.map((g) => nomsDe(g, suite.fichiers))).toEqual([["VASE-1-2.jpg", "VASE-1-3.jpg"]]);
    expect(encore.sansProduit).toEqual([2]);
  });
  test("coupé dès la première : l'article dit à la main reste dit à la main", () => {
    const suite = resteAEnvoyer(photos, r, choix, new Set());
    expect(suite.fichiers).toHaveLength(6);
    expect(suite.choix).toEqual({ 0: "lampe-2", 1: "lampe-2" });
    expect(suite.places).toEqual({ 2: "vase-1", 3: "vase-1", 4: "vase-1" });
  });
  test("tout est parti : rien à reprendre ; ce qui était laissé de côté exprès ne revient pas", () => {
    const deja = rapprocher(fichiers("LAMPE-2.jpg", "VASE-1.jpg"), [VASE, LAMPE], false);
    expect(resteAEnvoyer(fichiers("LAMPE-2.jpg", "VASE-1.jpg"), deja, {}, new Set([1])).fichiers).toEqual([]);
  });
  test("reprise, une photo garde sa version : la photo du bleu ne passe pas à tout l'article", () => {
    const veste: ProduitReference = { ...article("veste", "Veste"), variantes: [{ id: "v-n", sku: "VES-N", libelle: "Noir" }, { id: "v-b", sku: "VES-B", libelle: "Bleu" }] };
    const g = rapprocher(fichiers("VES-B-2.jpg", "IMG_9.jpg"), [{ ...veste, photos: 1 }], false, { 0: "veste", 1: "veste" }).groupes[0];
    expect(g.envoyer).toEqual([{ index: 0, varianteId: "v-b", libelle: "Bleu" }, { index: 1, varianteId: null, libelle: null }]);
  });
});

describe("ce qui n'est pas une photo se dit", () => {
  test("une photo d'iPhone en HEIC : pourquoi elle ne part pas, et quoi faire", () => {
    expect(ecartesDits(["IMG_2041.HEIC"])).toBe("Un fichier laissé de côté : IMG_2041.HEIC. Seules les photos JPEG, PNG ou WebP se déposent ; une photo d'iPhone (HEIC) s'enregistre d'abord en JPEG.");
    expect(ecartesDits(["a/tarifs.xlsx", "a/1.gif"])).toBe("2 fichiers laissés de côté : tarifs.xlsx, 1.gif. Seules les photos JPEG, PNG ou WebP se déposent.");
    expect(ecartesDits(["1.gif", "2.gif", "3.gif", "4.gif"])).toContain("4 fichiers laissés de côté : 1.gif, 2.gif, 3.gif et 1 autre.");
    expect(ecartesDits(["1.gif", "2.gif", "3.gif", "4.gif", "5.gif"])).toContain("3.gif et 2 autres.");
  });
  test("les fichiers du système : pas un mot", () => {
    expect(ecartesDits(["photos/", "photos/.DS_Store", "__MACOSX/photos/._a.heic", "photos/Thumbs.db", "desktop.ini"])).toBeNull();
  });
});

describe("l'écran, chez le commerçant", () => {
  const lot = (l: Partial<LotPhotos>): LotPhotos => ({ id: "l1", cree_le: "2027-02-08T09:00:00Z", qui: "rim@exemple.tn", photos: 2, produits: 1, retire_le: null, retire_par: null, ...l });
  const rendu = (lots: LotPhotos[], produits = [VASE]) =>
    renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as AppRouterInstance },
      createElement(PhotosEnLot, { base: "/gestion/rim/produits/importer/photos", produits, lots, nomDe: () => "Rim" })));
  test("un envoi se retire, à l'adresse de la boutique, sous le nom de qui l'a fait", () => {
    const html = rendu([lot({})]);
    expect(html).toContain('action="/gestion/rim/produits/importer/photos/retirer"');
    expect(html).toContain("2 photos · 1 article");
    expect(html).toContain("· Rim");
    expect(html).toContain("Les 2 photos de cet envoi quitteront son article.");
  });
  test("un envoi retiré ne se retire plus ; un catalogue vide n'a rien à recevoir", () => {
    expect(rendu([lot({ retire_le: "2027-02-08T10:00:00Z", retire_par: "rim@exemple.tn" })])).not.toContain("Oui, retirer");
    expect(rendu([], [])).not.toContain("t-pi-import");
  });
  test("combien d'articles attendent leur photo", () => {
    expect(photosQuiManquent([VASE, LAMPE], "")).toStartWith("2 articles, dont 1 sans photo.");
    expect(photosQuiManquent([LAMPE], "")).toStartWith("1 article, tous avec leur photo.");
    expect(photosQuiManquent([], "Rien encore.")).toBe("Rien encore.");
  });
  test("fermé au rôle Magasin, comme l'import", () => {
    expect(ecranFerme({ role: "vendeur", restreint: false }, "/gestion/rim/produits/importer/photos")).toBe("organisation");
    expect(ecranFerme({ role: "admin", restreint: false }, "/gestion/rim/produits/importer/photos")).toBeNull();
  });
});
