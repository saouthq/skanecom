import { afterAll, describe, expect, test } from "bun:test";
import type { Image, Produit, Variante } from "@/lib/catalogue";

/* La base publique des fichiers est lue au chargement du module
   (NEXT_PUBLIC_FICHIERS_URL). Posée ici avant l'import d'une instance propre
   à ce fichier (l'adresse du module suivie d'une question) : « @/lib/photos »
   a pu être chargé avant, dans le même processus, sans base, et les essais
   sur la base (jeuDePhoto) étaient alors sautés sans bruit. */
const ENV = "NEXT_PUBLIC_FICHIERS_URL";
const envAvant = process.env[ENV];
process.env[ENV] ??= "https://fichiers.maymar.tn/";
const CHEMIN = new URL("../../src/lib/photos.ts", import.meta.url).pathname;
const photos = (await import(`${CHEMIN}?base-posee`)) as typeof import("@/lib/photos");
const {
  AXES_SANS_ALLURE,
  LARGEUR_MIN_DOUBLEE,
  PHOTO_DE_DECLINAISON,
  cheminDeDeclinaison,
  cheminDemi,
  couleurSansPhoto,
  imageDeDeclinaison,
  jeuDePhoto,
  nomsDePhoto,
  photoSurvol,
  photosDeLaFiche,
  photosProduit,
  urlFichier,
  urlPhoto,
} = photos;
const BASE = urlFichier("x").slice(0, -2);

afterAll(() => {
  if (envAvant === undefined) delete process.env[ENV];
  else process.env[ENV] = envAvant;
});

const image = (chemin: string, variante_id: string | null = null, alt_fr: string | null = null): Image => ({ chemin, variante_id, alt_fr, alt_ar: null });
const variante = (id: string, options: Record<string, string>, sur: Partial<Variante> = {}): Variante => ({
  id,
  sku: id.toUpperCase(),
  options,
  prix_millimes: 189_000,
  prix_barre_millimes: null,
  stock: 3,
  faible: false,
  poids_grammes: null,
  image_chemin: null,
  ...sur,
});
const produit = (images: Image[], variantes: Variante[] = [], nom_fr: string | null = "Polo piqué"): Produit =>
  ({ id: "p1", slug: "polo", nom_fr, nom_ar: null, images, variantes }) as unknown as Produit;

describe("urlFichier — l'adresse publique d'un fichier", () => {
  test("la base publique ne finit jamais par une barre", () => {
    expect(BASE.endsWith("/")).toBe(false);
  });

  test("un chemin de la boutique devient l'adresse <base>/<chemin>", () => {
    expect(urlFichier("maymar/valise-1200.webp")).toBe(`${BASE}/maymar/valise-1200.webp`);
  });

  test("les barres de tête du chemin ne se doublent pas", () => {
    expect(urlFichier("//maymar/x.webp")).toBe(`${BASE}/maymar/x.webp`);
  });

  test("une adresse complète (http, https) est rendue telle quelle", () => {
    expect(urlFichier("https://cdn.exemple.tn/a.jpg")).toBe("https://cdn.exemple.tn/a.jpg");
    expect(urlFichier("http://127.0.0.1:54321/a.jpg")).toBe("http://127.0.0.1:54321/a.jpg");
  });
});

describe("nomsDePhoto / cheminDemi — la photo et sa sœur à mi-largeur", () => {
  test("une photo de 1200 px s'appelle kilim-1200, sa sœur kilim-600", () => {
    expect(nomsDePhoto("maymar/kilim", 1200, "webp")).toEqual({ photo: "maymar/kilim-1200.webp", demi: "maymar/kilim-600.webp" });
  });

  test("une largeur impaire : la sœur prend la moitié arrondie en dessous", () => {
    expect(nomsDePhoto("k", 1201, "jpg").demi).toBe("k-600.jpg");
  });

  test("le chemin de la sœur se retrouve depuis celui de la photo", () => {
    expect(cheminDemi("maymar/kilim-1200.webp")).toBe("maymar/kilim-600.webp");
    expect(cheminDemi("maymar/a-b-c-2000.jpeg")).toBe("maymar/a-b-c-1000.jpeg");
  });

  test("ce que nomsDePhoto nomme, cheminDemi le retrouve", () => {
    for (const largeur of [480, 481, 999, 1200, 1999, 2000]) {
      const n = nomsDePhoto("b/x", largeur, "webp");
      expect(cheminDemi(n.photo)).toBe(n.demi);
    }
  });

  test("l'extension garde sa casse : .JPG reste .JPG", () => {
    expect(cheminDemi("b/photo-1600.JPG")).toBe("b/photo-800.JPG");
  });

  test("toutes les extensions d'image servies : webp, jpg, jpeg, png, avif", () => {
    for (const ext of ["webp", "jpg", "jpeg", "png", "avif"]) expect(cheminDemi(`b/x-1000.${ext}`)).toBe(`b/x-500.${ext}`);
    expect(cheminDemi("b/x-1000.gif")).toBeNull();
  });

  test("sous 480 px, pas de sœur (inutile)", () => {
    expect(LARGEUR_MIN_DOUBLEE).toBe(480);
    expect(cheminDemi("b/x-479.webp")).toBeNull();
    expect(cheminDemi("b/x-480.webp")).toBe("b/x-240.webp");
  });

  test("un nom tiré au hasard (12 hexadécimaux, sans tiret) n'a jamais de sœur", () => {
    expect(cheminDemi("maymar/3fa9c2e1b07d.webp")).toBeNull();
  });

  test("seuls trois ou quatre chiffres disent une largeur", () => {
    expect(cheminDemi("b/x-12.webp")).toBeNull();
    expect(cheminDemi("b/x-12000.webp")).toBeNull();
  });
});

describe("jeuDePhoto — le srcset d'une photo de nos fichiers", () => {
  test.skipIf(!BASE)("une photo qui dit sa largeur : la sœur puis la photo, chacune avec sa largeur", () => {
    expect(jeuDePhoto(`${BASE}/maymar/kilim-1200.webp`)).toBe(`${BASE}/maymar/kilim-600.webp 600w, ${BASE}/maymar/kilim-1200.webp 1200w`);
  });

  test.skipIf(!BASE)("une photo de nos fichiers qui ne dit pas sa largeur : pas de srcset", () => {
    expect(jeuDePhoto(`${BASE}/maymar/3fa9c2e1b07d.webp`)).toBeUndefined();
    expect(jeuDePhoto(`${BASE}/maymar/x-300.webp`)).toBeUndefined();
  });

  test("une photo venue d'ailleurs n'a jamais de srcset (sa sœur n'existe pas)", () => {
    expect(jeuDePhoto("https://ailleurs.example/kilim-1200.webp")).toBeUndefined();
  });

  test.skipIf(!BASE)("une adresse qui commence comme la base sans en être (base + suffixe) n'est pas à nous", () => {
    expect(jeuDePhoto(`${BASE}-pirate/kilim-1200.webp`)).toBeUndefined();
  });
});

describe("AXES_SANS_ALLURE — les axes qui ne changent pas l'allure d'une pièce", () => {
  test("taille, pointure, dimension(s), diamètre, longueur, capacité, poids… sans souci de casse ni d'accent", () => {
    for (const axe of ["taille", "Taille", "pointure", "dimension", "Dimensions", "diametre", "Diamètre", "longueur", "largeur", "capacite", "Capacité", "contenance", "volume", "poids", "quantité", "conditionnement", "format"]) {
      expect(AXES_SANS_ALLURE.test(axe)).toBe(true);
    }
  });

  test("la couleur, le motif, la matière changent l'allure", () => {
    for (const axe of ["couleur", "coloris", "motif", "matiere", "taille-couleur"]) expect(AXES_SANS_ALLURE.test(axe)).toBe(false);
  });
});

describe("couleurSansPhoto — « Rouge ou Bleu, la même photo » (clients N056)", () => {
  const bleu = variante("bleu", { couleur: "Bleu", taille: "S" });
  const rouge = variante("rouge", { couleur: "Rouge", taille: "S" });
  test("plusieurs couleurs, une photo commune : la fiche le dit", () => {
    expect(couleurSansPhoto(produit([image("a.webp")], [bleu, rouge]), rouge)).toBe(true);
  });
  test("la couleur a sa photo, une seule couleur, pas de photo du tout, ou pas de couleur : rien", () => {
    expect(couleurSansPhoto(produit([image("a.webp"), image("r.webp", "rouge")], [bleu, rouge]), rouge)).toBe(false);
    expect(couleurSansPhoto(produit([image("a.webp"), image("r.webp", "rouge")], [bleu, rouge]), bleu)).toBe(true);
    expect(couleurSansPhoto(produit([image("a.webp")], [bleu, variante("m", { couleur: "Bleu", taille: "M" })]), bleu)).toBe(false);
    expect(couleurSansPhoto(produit([], [bleu, rouge]), rouge)).toBe(false);
    expect(couleurSansPhoto(produit([image("a.webp")], [variante("s", { taille: "S" }), variante("m", { taille: "M" })]), variante("s", { taille: "S" }))).toBe(false);
  });
  test("la description de la photo nomme la couleur choisie : rien ; une autre : la fiche le dit", () => {
    const dite = [image("a.webp", null, "Pull en coton Bleu, porté")];
    expect(couleurSansPhoto(produit(dite, [bleu, rouge]), bleu)).toBe(false);
    expect(couleurSansPhoto(produit(dite, [bleu, rouge]), rouge)).toBe(true);
  });
});

describe("imageDeDeclinaison — la photo attitrée d'une déclinaison", () => {
  const bleuS = variante("bleu-s", { couleur: "Bleu marine", taille: "S" });
  const bleuM = variante("bleu-m", { couleur: "Bleu marine", taille: "M" });
  const rougeM = variante("rouge-m", { couleur: "Rouge", taille: "M" });
  const commune = image("maymar/polo.webp");
  const photoBleu = image("maymar/polo-bleu.webp", "bleu-s");

  test("la photo attitrée à la déclinaison elle-même d'abord", () => {
    const propre = image("maymar/polo-bleu-m.webp", "bleu-m");
    expect(imageDeDeclinaison(produit([commune, photoBleu, propre], [bleuS, bleuM]), bleuM)).toBe(propre);
  });

  test("sinon celle d'une sœur de même allure : même couleur, autre taille", () => {
    expect(imageDeDeclinaison(produit([commune, photoBleu], [bleuS, bleuM, rougeM]), bleuM)).toBe(photoBleu);
  });

  test("une sœur d'une autre couleur ne prête pas sa photo", () => {
    expect(imageDeDeclinaison(produit([commune, photoBleu], [bleuS, bleuM, rougeM]), rougeM)).toBeUndefined();
  });

  test("une déclinaison qui ne varie que par la taille n'emprunte aucune photo (la commune prend le relais)", () => {
    const s = variante("s", { taille: "S" });
    const m = variante("m", { taille: "M" });
    expect(imageDeDeclinaison(produit([image("x.webp", "s")], [s, m]), m)).toBeUndefined();
  });

  test("une photo attitrée à une déclinaison inconnue du produit n'est pas prêtée", () => {
    expect(imageDeDeclinaison(produit([image("x.webp", "fantome")], [bleuM]), bleuM)).toBeUndefined();
  });

  test("tous les traits d'allure doivent concorder (couleur ET motif)", () => {
    const a = variante("a", { couleur: "Bleu", motif: "Rayé", taille: "S" });
    const b = variante("b", { couleur: "Bleu", motif: "Uni", taille: "M" });
    const c = variante("c", { couleur: "Bleu", motif: "Rayé", taille: "L" });
    const photoA = image("a.webp", "a");
    expect(imageDeDeclinaison(produit([photoA], [a, b, c]), b)).toBeUndefined();
    expect(imageDeDeclinaison(produit([photoA], [a, b, c]), c)).toBe(photoA);
  });

  test("un produit sans photos ni déclinaisons connues : rien", () => {
    expect(imageDeDeclinaison({ id: "p" } as unknown as Produit, bleuM)).toBeUndefined();
  });
});

describe("cheminDeDeclinaison — le chemin de la photo d'une déclinaison", () => {
  test("la photo portée par la déclinaison elle-même d'abord", () => {
    const v = variante("bleu-m", { couleur: "Bleu" }, { image_chemin: "maymar/porte.webp" });
    expect(cheminDeDeclinaison(produit([image("maymar/autre.webp", "bleu-m")], [v]), v)).toBe("maymar/porte.webp");
  });

  test("sinon la photo attitrée (la sienne ou celle d'une sœur)", () => {
    const s = variante("s", { couleur: "Bleu", taille: "S" });
    const m = variante("m", { couleur: "Bleu", taille: "M" });
    expect(cheminDeDeclinaison(produit([image("maymar/bleu.webp", "s")], [s, m]), m)).toBe("maymar/bleu.webp");
  });

  test("rien d'attitré : rien", () => {
    const v = variante("v", { couleur: "Bleu" });
    expect(cheminDeDeclinaison(produit([image("maymar/commune.webp")], [v]), v)).toBeUndefined();
  });
});

describe("urlPhoto — la photo de tête d'un produit", () => {
  test("sans photo : rien (la niche dit « photo à venir »)", () => {
    expect(urlPhoto(produit([]))).toBeNull();
    expect(urlPhoto({ id: "p", nom_fr: "X" } as unknown as Produit)).toBeNull();
  });

  test("la première photo commune du produit, avec son texte alternatif", () => {
    const p = produit([image("maymar/rouge.webp", "rouge-m"), image("maymar/commune.webp", null, "Polo vu de face")]);
    expect(urlPhoto(p)).toEqual({ src: urlFichier("maymar/commune.webp"), alt: "Polo vu de face" });
  });

  test("sans texte alternatif, le nom du produit en tient lieu", () => {
    expect(urlPhoto(produit([image("maymar/commune.webp")]))!.alt).toBe("Polo piqué");
  });

  test("sans photo commune, la première photo du produit", () => {
    const p = produit([image("maymar/rouge.webp", "rouge-m"), image("maymar/bleu.webp", "bleu-m")]);
    expect(urlPhoto(p)!.src).toBe(urlFichier("maymar/rouge.webp"));
  });

  test("la photo portée par la déclinaison choisie passe devant, avec le nom du produit pour texte", () => {
    const v = variante("bleu-m", { couleur: "Bleu" }, { image_chemin: "maymar/porte.webp" });
    expect(urlPhoto(produit([image("maymar/commune.webp", null, "Face")], [v]), v)).toEqual({ src: urlFichier("maymar/porte.webp"), alt: "Polo piqué" });
  });

  test("la photo attitrée à la déclinaison choisie passe devant la commune", () => {
    const v = variante("bleu-m", { couleur: "Bleu" });
    const p = produit([image("maymar/commune.webp"), image("maymar/bleu.webp", "bleu-m", "Polo bleu")], [v]);
    expect(urlPhoto(p, v)).toEqual({ src: urlFichier("maymar/bleu.webp"), alt: "Polo bleu" });
  });

  test("une déclinaison sans photo attitrée : la commune", () => {
    const v = variante("rouge-m", { couleur: "Rouge" });
    const p = produit([image("maymar/commune.webp"), image("maymar/bleu.webp", "bleu-m")], [v]);
    expect(urlPhoto(p, v)!.src).toBe(urlFichier("maymar/commune.webp"));
    expect(urlPhoto(p, null)!.src).toBe(urlFichier("maymar/commune.webp"));
  });

  test("le nom en arabe sert quand le français manque", () => {
    const p = { ...produit([image("maymar/c.webp")], [], null), nom_ar: "حقيبة" } as Produit;
    expect(urlPhoto(p)!.alt).toBe("حقيبة");
  });
});

describe("photosProduit / photoSurvol — la galerie et la photo du survol", () => {
  test("la galerie montre toutes les photos, dans l'ordre, chacune avec son texte", () => {
    const p = produit([image("maymar/a.webp", null, "Face"), image("maymar/b.webp", "v1")]);
    expect(photosProduit(p)).toEqual([
      { src: urlFichier("maymar/a.webp"), alt: "Face" },
      { src: urlFichier("maymar/b.webp"), alt: "Polo piqué" },
    ]);
  });

  test("un produit sans photos : une galerie vide", () => {
    expect(photosProduit({ id: "p" } as unknown as Produit)).toEqual([]);
  });

  test("la fiche s'ouvre sur la photo de la déclinaison présélectionnée, les autres dans leur ordre", () => {
    const platine = variante("v1", { couleur: "Platine" }, { stock: 0 });
    const ivoire = variante("v2", { couleur: "Ivoire" });
    const p = produit([image("v/platine.webp", "v1"), image("v/dos.webp"), image("v/rose.webp", "v3"), image("v/ivoire.webp", "v2")], [platine, ivoire]);
    expect(photosDeLaFiche(p, ivoire).map((x) => x.src)).toEqual(
      ["v/ivoire.webp", "v/platine.webp", "v/dos.webp", "v/rose.webp"].map(urlFichier),
    );
    // Les mêmes photos, toutes : seule la tête change.
    expect(new Set(photosDeLaFiche(p, ivoire))).toEqual(new Set(photosProduit(p)));
  });

  test("déjà en tête, sans photo à elle, ou sans présélection : l'ordre du backoffice", () => {
    const platine = variante("v1", { couleur: "Platine" });
    const p = produit([image("v/platine.webp", "v1"), image("v/dos.webp")], [platine]);
    expect(photosDeLaFiche(p, platine)).toEqual(photosProduit(p));
    expect(photosDeLaFiche(p, variante("v9", { couleur: "Noir" }))).toEqual(photosProduit(p));
    expect(photosDeLaFiche(p, null)).toEqual(photosProduit(p));
    // La photo portée par la déclinaison elle-même, absente de la galerie : rien ne bouge.
    expect(photosDeLaFiche(p, variante("v8", {}, { image_chemin: "v/ailleurs.webp" }))).toEqual(photosProduit(p));
  });

  test("le survol révèle la deuxième photo commune, sans texte (décorative)", () => {
    const p = produit([image("maymar/a.webp"), image("maymar/bleu.webp", "v1"), image("maymar/dos.webp")]);
    expect(photoSurvol(p)).toEqual({ src: urlFichier("maymar/dos.webp"), alt: "" });
  });

  test("une seule photo commune : pas de survol", () => {
    expect(photoSurvol(produit([image("maymar/a.webp"), image("maymar/bleu.webp", "v1")]))).toBeNull();
    expect(photoSurvol({ id: "p" } as unknown as Produit)).toBeNull();
  });

  test("l'événement de la galerie a son nom", () => {
    expect(PHOTO_DE_DECLINAISON).toBe("skanecom:photo-declinaison");
  });
});
