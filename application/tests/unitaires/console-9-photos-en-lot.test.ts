import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PhotosEnLot, photosQuiManquent, type LotPhotos } from "@/components/console/import/PhotosEnLot";
import { rapprocher, type FichierPhoto, type ProduitReference } from "@/lib/console/photos-import";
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
