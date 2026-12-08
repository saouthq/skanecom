import { describe, expect, test } from "bun:test";
import { COTE_MAX, EMPLACEMENTS, REGLES, defautImage, imagesDuTheme, sectionsParDefaut, type Emplacement } from "@/lib/console/images-marque";
import { STRUCTURES, themeDeLaBoutique } from "@/lib/theme";

/* Le logo et les images de la marque : les règles de chaque emplacement
   (taille minimale, sens, forme), revérifiées par le serveur, et les images
   lues dans un thème tel que la base le rend. */

const ESP = " ";

describe("defautImage — ce qui ne va pas dans une image, ou null", () => {
  test("une icône d'onglet de 40 × 40 px est trop petite : 48 px au moins", () => {
    expect(defautImage("favicon", 40, 40)).toBe("Image trop petite (40 × 40 px) : icône d'onglet demande 48 px au moins sur son plus grand côté.");
  });

  test("le minimum s'écrit à la française (« 1 200 px »)", () => {
    expect(defautImage("ouverture", 1000, 600)).toBe(`Image trop petite (1000 × 600 px) : photo d'ouverture demande 1${ESP}200 px au moins sur son plus grand côté.`);
  });

  test("seul le plus grand côté compte pour la finesse", () => {
    expect(defautImage("recit", 1000, 300)).toBeNull();
    expect(defautImage("recit", 300, 1000)).toBeNull();
    expect(defautImage("recit", 999, 999)).not.toBeNull();
  });

  test("tout juste au minimum : accepté", () => {
    for (const e of Object.keys(REGLES) as Emplacement[]) {
      const r = REGLES[e];
      const [l, h] = r.forme === "portrait" ? [Math.round(r.minimum * 0.75), r.minimum] : r.forme === "carre" ? [r.minimum, r.minimum] : [r.minimum, Math.round(r.minimum / 2)];
      expect(defautImage(e, l, h)).toBeNull();
    }
  });

  test("le cadrage pour téléphone doit être plus haut que large (un carré est refusé)", () => {
    expect(defautImage("ouverture_portrait", 1600, 1000)).toBe("Le cadrage pour téléphone est en hauteur : cette image (1600 × 1000 px) est plus large que haute.");
    expect(defautImage("ouverture_portrait", 1200, 1200)).not.toBeNull();
    expect(defautImage("ouverture_portrait", 1000, 1600)).toBeNull();
  });

  test("au-delà de 6 000 px, une image non réduite est refusée", () => {
    expect(defautImage("ouverture", 6001, 3000)).toBe(`Image trop grande (6001 × 3000 px) : 6${ESP}000 px au plus.`);
    expect(defautImage("ouverture", 6000, 3000)).toBeNull();
  });

  test("l'icône d'onglet est carrée, à 20 % près (0,8 à 1,25)", () => {
    expect(defautImage("favicon", 256, 205)).toBeNull();
    expect(defautImage("favicon", 256, 320)).toBeNull();
    expect(defautImage("favicon", 256, 200)).toBe("L'icône d'onglet est carrée : cette image fait 256 × 200 px.");
    expect(defautImage("favicon", 200, 256)).not.toBeNull();
  });

  test("un logo plus de 20 fois plus large que haut (ou 5 fois plus haut que large) est trop allongé", () => {
    expect(defautImage("logo", 2100, 100)).toBe("Ce logo est trop allongé (2100 × 100 px) : recadrez-le au plus près du dessin.");
    expect(defautImage("logo", 100, 501)).not.toBeNull();
    expect(defautImage("logo", 2000, 100)).toBeNull();
    expect(defautImage("logo", 240, 240)).toBeNull();
  });

  test("l'image source (avant préparation) n'est jugée que sur sa finesse et son sens", () => {
    // Trop grande, pas carrée, trop allongée : le navigateur réduira, complétera, rognera.
    expect(defautImage("ouverture", 8000, 4000, true)).toBeNull();
    expect(defautImage("favicon", 800, 300, true)).toBeNull();
    expect(defautImage("logo", 4000, 100, true)).toBeNull();
    // Mais une source trop petite, ou couchée pour le téléphone, reste refusée.
    expect(defautImage("favicon", 30, 30, true)).not.toBeNull();
    expect(defautImage("ouverture_portrait", 2000, 1500, true)).not.toBeNull();
  });

  test("une image de 0 × 0 px est trop petite", () => {
    expect(defautImage("logo", 0, 0)).toStartWith("Image trop petite (0 × 0 px)");
  });
});

describe("REGLES et EMPLACEMENTS", () => {
  test("la console propose six emplacements, le lookbook, la bannière, le partenaire et la couverture d'un conseil restent au backoffice", () => {
    expect(EMPLACEMENTS).toEqual(["logo", "monogramme", "favicon", "ouverture", "ouverture_portrait", "recit"]);
    expect(Object.keys(REGLES).sort()).toEqual([...EMPLACEMENTS, "lookbook", "banniere", "partenaire", "conseil"].sort());
  });

  test("les tracés sont le logo, le monogramme et l'icône ; le reste est photo", () => {
    const traces = (Object.keys(REGLES) as Emplacement[]).filter((e) => REGLES[e].genre === "trace");
    expect(traces).toEqual(["logo", "monogramme", "favicon"]);
  });

  test("chaque minimum tient dans la boîte où l'image est réduite, et sous le côté maximal", () => {
    for (const r of Object.values(REGLES)) {
      expect(r.minimum).toBeLessThanOrEqual(Math.max(r.boite.largeur, r.boite.hauteur));
      expect(Math.max(r.boite.largeur, r.boite.hauteur)).toBeLessThanOrEqual(COTE_MAX);
    }
  });

  test("chaque emplacement dit son geste réussi", () => {
    expect(REGLES.logo.fait).toBe("Logo enregistré");
    expect(REGLES.favicon.fait).toBe("Icône enregistrée");
    for (const r of Object.values(REGLES)) expect(r.fait.length).toBeGreaterThan(0);
  });
});

describe("imagesDuTheme — les images d'un thème tel que la base le rend", () => {
  test("un thème complet : logo, monogramme, icône, photo d'ouverture (et son cadrage) et photo du récit", () => {
    const t = {
      code: "editorial", version: "7",
      logo_chemin: "maymar/marque/logo-ab12.png", logo_ratio: "4.2", logo_mode: "image",
      monogramme_chemin: "maymar/marque/monogramme-cd34.png", favicon_chemin: "maymar/marque/favicon-ef56.png",
      sections: [
        { type: "hero", image: { chemin: "maymar/marque/ouverture-1.webp", chemin_portrait: "maymar/marque/ouverture-portrait-1.webp" }, textes: { image_alt_fr: "Valises alignées" } },
        { type: "selection", textes: {} },
        { type: "editorial", image: { chemin: "maymar/marque/recit-1.webp" }, textes: {} },
      ],
    };
    expect(imagesDuTheme(t)).toEqual({
      version: 7,
      logo: { chemin: "maymar/marque/logo-ab12.png", ratio: 4.2, mode: "image" },
      monogramme: "maymar/marque/monogramme-cd34.png",
      favicon: "maymar/marque/favicon-ef56.png",
      ouverture: { chemin: "maymar/marque/ouverture-1.webp", portrait: "maymar/marque/ouverture-portrait-1.webp", alt: "Valises alignées" },
      recit: { chemin: "maymar/marque/recit-1.webp", portrait: null, alt: "" },
    });
  });

  test("un logo sans ratio lisible prend 5 ; un mode inconnu est « masque » (monochrome)", () => {
    const i = imagesDuTheme({ version: 1, logo_chemin: "l.png", logo_ratio: "n'importe", logo_mode: "couleurs", sections: [] });
    expect(i.logo).toEqual({ chemin: "l.png", ratio: 5, mode: "masque" });
    expect(imagesDuTheme({ version: 1, logo_chemin: "l.png", logo_ratio: 0, sections: [] }).logo!.ratio).toBe(5);
  });

  test("sans chemin, pas de logo, de monogramme ni d'icône (un chemin non textuel ne compte pas)", () => {
    const i = imagesDuTheme({ version: 2, logo_chemin: null, monogramme_chemin: 12, sections: [] });
    expect(i).toMatchObject({ logo: null, monogramme: null, favicon: null });
  });

  test("un accueil sans section d'ouverture ni de récit : null pour chacune (pas d'emplacement à montrer)", () => {
    const i = imagesDuTheme({ version: 2, sections: [{ type: "selection" }, null, { type: "avis" }] });
    expect(i.ouverture).toBeNull();
    expect(i.recit).toBeNull();
  });

  test("une section d'ouverture sans image : l'emplacement existe, vide", () => {
    expect(imagesDuTheme({ version: 2, sections: [{ type: "hero" }] }).ouverture).toEqual({ chemin: null, portrait: null, alt: "" });
  });

  test("sans sections enregistrées, l'accueil par défaut du gabarit éditorial a une ouverture et un récit", () => {
    const i = imagesDuTheme({ code: "editorial", version: 3 });
    expect(i.ouverture).toEqual({ chemin: null, portrait: null, alt: "" });
    expect(i.recit).toEqual({ chemin: null, portrait: null, alt: "" });
  });

  test("sans sections enregistrées, le gabarit technique n'a pas de récit", () => {
    const i = imagesDuTheme({ code: "technique", version: 3 });
    expect(i.ouverture).not.toBeNull();
    expect(i.recit).toBeNull();
  });

  test("une version absente se lit NaN (illisible), pas zéro", () => {
    expect(imagesDuTheme({ sections: [] }).version).toBeNaN();
  });

  test("un thème « monoproduit » sans sections propres ne montre pas de photo d'ouverture : sa vitrine n'en a pas", () => {
    const brut = { code: "monoproduit", version: 1 };
    const vitrine = themeDeLaBoutique(brut).sections.map((s) => s.type);
    expect(vitrine).not.toContain("hero");
    expect(imagesDuTheme(brut).ouverture).toBeNull();
    // Le récit, lui, est bien sur sa vitrine.
    expect(vitrine).toContain("editorial");
    expect(imagesDuTheme(brut).recit).toEqual({ chemin: null, portrait: null, alt: "" });
  });

  test("sans sections enregistrées, chaque structure montre les emplacements que sa vitrine affiche, ni plus ni moins", () => {
    for (const code of STRUCTURES) {
      const vitrine = themeDeLaBoutique({ code }).sections.map((s) => s.type);
      const i = imagesDuTheme({ code, version: 1 });
      expect([code, i.ouverture !== null]).toEqual([code, vitrine.includes("hero")]);
      expect([code, i.recit !== null]).toEqual([code, vitrine.includes("editorial")]);
    }
  });

  test("l'accueil par défaut envoyé à la base (photo déposée sur un accueil pas encore composé) est celui de la structure, pas celui du gabarit", () => {
    // Sinon la base écrirait l'accueil éditorial (hero, rayons…) à la place de la page de vente.
    expect(sectionsParDefaut("monoproduit").map((s) => s.type)).toEqual(["piece", "editorial", "avis", "questions"]);
    for (const code of STRUCTURES) {
      expect(sectionsParDefaut(code).map((s) => s.type)).toEqual(themeDeLaBoutique({ code }).sections.map((s) => s.type));
    }
  });
});
