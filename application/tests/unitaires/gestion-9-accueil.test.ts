import { describe, expect, test } from "bun:test";
import {
  BIBLIOTHEQUE, CHEMIN_PHOTO_ACCUEIL, CHEMIN_PHOTO_CONSEIL, EMPLACEMENTS_ACCUEIL, LONGUEUR_TEXTE, MAX_DIAPOS, MAX_POINTS, MAX_SECTIONS, TYPES,
  entreeDe, messageAccueil, nouvelleSection, problemesAccueil, sectionMasquee, titreParDefaut, versBase,
  type AccueilGestion, type SectionBrute,
} from "@/lib/gestion/accueil";
import { MAX_ENTREES, MAX_ETAPES, MAX_PARTENAIRES, MAX_SERVICES, STRUCTURES, type TypeSection } from "@/lib/theme";

/* Le composeur de l'accueil (backoffice) : la bibliothèque des sections, la
   forme envoyée à la base et ses contrôles, ce que la vitrine masquera. */

type Infos = Pick<AccueilGestion, "code" | "rayons" | "pages" | "avis" | "marques" | "produits" | "en_avant" | "catalogue">;
const infos = (autres: Partial<Infos> = {}): Infos => ({
  code: "editorial", rayons: [], pages: [], avis: { actif: true, montrables: 0 }, marques: 0, produits: 0, en_avant: 0, catalogue: [], ...autres,
});

describe("CHEMIN_PHOTO_CONSEIL : les couvertures de conseils que le backoffice retire du dépôt", () => {
  const re = CHEMIN_PHOTO_CONSEIL("escale-bagages");
  test("une couverture déposée par l'éditeur : la sienne", () => {
    expect(re.test("escale-bagages/conseils/photo-0123456789ab.webp")).toBe(true);
    expect(re.test("escale-bagages/conseils/photo-0123456789ab.jpg")).toBe(true);
  });
  test("ni une photo de l'accueil, ni celle d'une autre boutique, ni une photo de démonstration", () => {
    expect(re.test("escale-bagages/accueil/photo-0123456789ab.webp")).toBe(false);
    expect(re.test("dar-alia/conseils/photo-0123456789ab.webp")).toBe(false);
    expect(re.test("escale-bagages/accueil/ouverture-valises-2000.webp")).toBe(false);
  });
  test("une adresse de boutique bizarre ne casse pas le motif", () => {
    expect(CHEMIN_PHOTO_CONSEIL("a.b*c").test("abc/conseils/photo-0123456789ab.png")).toBe(true);
  });
});

describe("CHEMIN_PHOTO_ACCUEIL : les seules photos que le backoffice retire du dépôt", () => {
  const re = CHEMIN_PHOTO_ACCUEIL("dar-alia");

  test("une photo déposée par le backoffice (12 chiffres hexadécimaux, webp/jpg/png) se reconnaît", () => {
    expect(re.test("dar-alia/accueil/photo-0123456789ab.webp")).toBe(true);
    expect(re.test("dar-alia/accueil/photo-abcdefabcdef.jpg")).toBe(true);
    expect(re.test("dar-alia/accueil/photo-000000000000.png")).toBe(true);
  });

  test("une photo de la console (sous marque/) ou du jeu de démo n'est jamais retirée", () => {
    expect(re.test("dar-alia/marque/photo-0123456789ab.webp")).toBe(false);
    expect(re.test("demo/accueil/photo-0123456789ab.webp")).toBe(false);
    expect(re.test("autre-boutique/accueil/photo-0123456789ab.webp")).toBe(false);
  });

  test("un nom de fichier hors gabarit ne se reconnaît pas (longueur, majuscules, extension, préfixe)", () => {
    expect(re.test("dar-alia/accueil/photo-0123456789a.webp")).toBe(false);
    expect(re.test("dar-alia/accueil/photo-0123456789abc.webp")).toBe(false);
    expect(re.test("dar-alia/accueil/photo-0123456789AB.webp")).toBe(false);
    expect(re.test("dar-alia/accueil/photo-0123456789ab.gif")).toBe(false);
    expect(re.test("dar-alia/accueil/photo-0123456789ab.webp.exe")).toBe(false);
    expect(re.test("x/dar-alia/accueil/photo-0123456789ab.webp")).toBe(false);
  });

  test("les caractères spéciaux d'un identifiant d'adresse sont retirés : le point ne devient pas un joker", () => {
    const piege = CHEMIN_PHOTO_ACCUEIL("a.b");
    expect(piege.test("axb/accueil/photo-0123456789ab.webp")).toBe(false);
    expect(piege.test("ab/accueil/photo-0123456789ab.webp")).toBe(true);
    expect(CHEMIN_PHOTO_ACCUEIL(".*").test("tout/accueil/photo-0123456789ab.webp")).toBe(false);
  });
});

describe("la bibliothèque des sections", () => {
  test("l'ordre de la bibliothèque contient chaque type de section une fois et une seule", () => {
    expect(new Set(TYPES).size).toBe(TYPES.length);
    expect([...TYPES].sort()).toEqual(Object.keys(BIBLIOTHEQUE).sort());
    expect(TYPES[0]).toBe("hero");
  });

  test("chaque section a un nom et un résumé, et ses champs de texte ont des clés uniques", () => {
    for (const type of TYPES) {
      const e = BIBLIOTHEQUE[type];
      expect(e.nom.length).toBeGreaterThan(0);
      expect(e.resume.length).toBeGreaterThan(0);
      const cles = e.textes.map((c) => c.cle);
      expect(new Set(cles).size).toBe(cles.length);
    }
  });

  test("les engagements n'ont aucun texte : ils sont tirés des réglages", () => {
    expect(BIBLIOTHEQUE.engagements.textes).toEqual([]);
  });

  test("les services ont six éléments numérotés (titre et texte), plus le surtitre, le titre, le chapô et le lien", () => {
    const cles = BIBLIOTHEQUE.services.textes.map((c) => c.cle);
    expect(cles.length).toBe(4 + 2 * MAX_SERVICES);
    expect(cles).toContain("s1_titre");
    expect(cles).toContain(`s${MAX_SERVICES}_texte`);
    expect(cles).not.toContain(`s${MAX_SERVICES + 1}_titre`);
    expect(cles.at(-1)).toBe("cta");
  });

  test("le premier service dit qu'un service sans titre ne s'affiche pas (au masculin)", () => {
    const s1 = BIBLIOTHEQUE.services.textes.find((c) => c.cle === "s1_titre")!;
    expect(s1.libelle).toBe("Service 1 — titre");
    expect(s1.aide).toBe("Vide : ce service ne s'affiche pas.");
    expect(BIBLIOTHEQUE.services.textes.find((c) => c.cle === "s2_titre")!.aide).toBeUndefined();
    expect(BIBLIOTHEQUE.services.textes.find((c) => c.cle === "s1_texte")!.long).toBe(true);
  });

  test("la première étape le dit au féminin : « cette étape »", () => {
    const e1 = BIBLIOTHEQUE.etapes.textes.find((c) => c.cle === "e1_titre")!;
    expect(e1.libelle).toBe("Étape 1 — titre");
    expect(e1.aide).toBe("Vide : cette étape ne s'affiche pas.");
    expect(BIBLIOTHEQUE.etapes.textes.map((c) => c.cle)).toContain(`e${MAX_ETAPES}_texte`);
    expect(BIBLIOTHEQUE.etapes.textes.length).toBe(2 + 2 * MAX_ETAPES);
  });

  test("les résumés annoncent les mêmes bornes que celles contrôlées (bannières, entrées, partenaires)", () => {
    expect(MAX_DIAPOS).toBe(5);
    expect(BIBLIOTHEQUE.bannieres.resume).toContain("Une à cinq");
    expect(MAX_ENTREES).toBe(4);
    expect(BIBLIOTHEQUE.entrees.resume).toContain("Deux à quatre");
    expect(MAX_PARTENAIRES).toBe(12);
    expect(BIBLIOTHEQUE.partenaires.resume).toContain("douze au plus");
    expect(MAX_POINTS).toBe(6);
  });

  test("les emplacements de photo du backoffice sont sept, sans doublon : les six de l'accueil, et la couverture d'un conseil", () => {
    expect(EMPLACEMENTS_ACCUEIL).toEqual(["ouverture", "ouverture_portrait", "recit", "lookbook", "banniere", "partenaire", "conseil"]);
  });
});

describe("entreeDe : la section telle que la structure la montre", () => {
  test("en Monoproduit, la pièce de la saison devient « Le produit en vente », ses champs inchangés", () => {
    const e = entreeDe("piece", "monoproduit");
    expect(e.nom).toBe("Le produit en vente");
    expect(e.resume).toContain("La page de vente");
    expect(e.textes).toBe(BIBLIOTHEQUE.piece.textes);
    expect(e.unique).toBe(true);
    // La bibliothèque elle-même n'est pas touchée.
    expect(BIBLIOTHEQUE.piece.nom).toBe("La pièce de la saison");
  });

  test("au Studio, la sélection devient « Réalisations à la une » et les rayons « Domaines »", () => {
    expect(entreeDe("selection", "studio").nom).toBe("Réalisations à la une");
    expect(entreeDe("rayons", "studio").nom).toBe("Domaines");
    expect(entreeDe("rayons", "studio").unique).toBe(true);
    expect(BIBLIOTHEQUE.selection.nom).toBe("Sélection de produits");
  });

  test("ailleurs, l'entrée est celle de la bibliothèque, telle quelle", () => {
    expect(entreeDe("piece", "editorial")).toBe(BIBLIOTHEQUE.piece);
    expect(entreeDe("selection", "bento")).toBe(BIBLIOTHEQUE.selection);
    expect(entreeDe("rayons", "technique")).toBe(BIBLIOTHEQUE.rayons);
    expect(entreeDe("hero", "studio")).toBe(BIBLIOTHEQUE.hero);
  });
});

describe("titreParDefaut : le titre que la vitrine montre quand la section n'a pas le sien", () => {
  test("les rayons : « Nos rayons » en technique et commerce, « Les rayons » au Bento, « Nos domaines » au Studio, sinon « Les collections »", () => {
    expect(titreParDefaut("rayons", "technique")).toBe("Nos rayons");
    expect(titreParDefaut("rayons", "commerce")).toBe("Nos rayons");
    expect(titreParDefaut("rayons", "bento")).toBe("Les rayons");
    expect(titreParDefaut("rayons", "studio")).toBe("Nos domaines");
    expect(titreParDefaut("rayons", "editorial")).toBe("Les collections");
    expect(titreParDefaut("rayons", "immersif")).toBe("Les collections");
  });

  test("la sélection : « Les nouveautés » si elle trie ainsi, sinon selon la structure", () => {
    expect(titreParDefaut("selection", "editorial", "nouveautes")).toBe("Les nouveautés");
    expect(titreParDefaut("selection", "technique", "nouveautes")).toBe("Les nouveautés");
    expect(titreParDefaut("selection", "technique")).toBe("Les références du moment");
    expect(titreParDefaut("selection", "commerce", "selection")).toBe("Les références du moment");
    expect(titreParDefaut("selection", "studio")).toBe("Réalisations");
    expect(titreParDefaut("selection", "bento")).toBe("La sélection");
    expect(titreParDefaut("selection", "editorial", "selection")).toBe("La sélection");
  });

  test("au Studio, une sélection triée par nouveautés annonce « Réalisations » (le titre que la vitrine Studio montre, quel que soit le tri), pas « Les nouveautés »", () => {
    expect(titreParDefaut("selection", "studio", "nouveautes")).toBe("Réalisations");
    expect(titreParDefaut("selection", "studio", "selection")).toBe("Réalisations");
  });

  test("les engagements : « Commander, simplement » en technique, « Nos engagements » ailleurs", () => {
    expect(titreParDefaut("engagements", "technique")).toBe("Commander, simplement");
    expect(titreParDefaut("engagements", "commerce")).toBe("Commander, simplement");
    expect(titreParDefaut("engagements", "editorial")).toBe("Nos engagements");
  });

  test("les autres titres fixes, quelle que soit la structure", () => {
    for (const code of STRUCTURES) {
      expect(titreParDefaut("hero", code)).toBe("Le nom de la boutique");
      expect(titreParDefaut("services", code)).toBe("Ce que nous faisons");
      expect(titreParDefaut("etapes", code)).toBe("Notre méthode");
      expect(titreParDefaut("contact", code)).toBe("Parlons de votre projet.");
      expect(titreParDefaut("avis", code)).toBe("Ce qu'en disent nos clients");
      expect(titreParDefaut("questions", code)).toBe("Vos questions");
      expect(titreParDefaut("marques", code)).toBe("Les marques");
      expect(titreParDefaut("partenaires", code)).toBe("Nos partenaires");
      expect(titreParDefaut("lookbook", code)).toBe("Le lookbook");
    }
  });

  test("le titre par défaut des partenaires est celui que leur aide annonce", () => {
    const aide = BIBLIOTHEQUE.partenaires.textes.find((c) => c.cle === "titre")!.aide!;
    expect(aide).toContain(`« ${titreParDefaut("partenaires", "editorial")} »`);
  });

  test("les sections sans titre par défaut rendent une chaîne vide", () => {
    for (const type of ["editorial", "texte", "entrees", "bannieres", "piece"] as TypeSection[]) {
      expect(titreParDefaut(type, "editorial")).toBe("");
    }
  });
});

describe("nouvelleSection : une section neuve, prête à régler", () => {
  test("la sélection montre huit produits, les avis six, les questions cinq", () => {
    expect(nouvelleSection("selection", "k1")).toEqual({ cle: "k1", type: "selection", textes: {}, nombre: 8 });
    expect(nouvelleSection("avis", "k2")).toEqual({ cle: "k2", type: "avis", textes: {}, nombre: 6 });
    expect(nouvelleSection("questions", "k3")).toEqual({ cle: "k3", type: "questions", textes: {}, nombre: 5 });
  });

  test("les services et la méthode arrivent avec un premier élément à remplacer", () => {
    expect(nouvelleSection("services", "s").textes).toEqual({ s1_titre_fr: "Votre premier service", s1_texte_fr: "Ce que vous faites, pour qui, comment." });
    expect(nouvelleSection("etapes", "e").textes).toEqual({ e1_titre_fr: "La rencontre", e1_texte_fr: "Ce qui se passe au premier rendez-vous." });
  });

  test("le lookbook part sans point, les bannières et partenaires avec une diapo, les entrées avec deux", () => {
    expect(nouvelleSection("lookbook", "l").points).toEqual([]);
    expect(nouvelleSection("bannieres", "b").diapos).toEqual([{ textes: {} }]);
    expect(nouvelleSection("partenaires", "p").diapos).toEqual([{ textes: {} }]);
    expect(nouvelleSection("entrees", "n").diapos).toEqual([{ textes: {} }, { textes: {} }]);
  });

  test("les autres types partent avec des textes vides", () => {
    expect(nouvelleSection("hero", "h")).toEqual({ cle: "h", type: "hero", textes: {} });
    expect(nouvelleSection("contact", "c")).toEqual({ cle: "c", type: "contact", textes: {} });
  });

  test("toute section neuve est acceptée telle quelle par versBase (la base ne la refusera pas)", () => {
    for (const type of TYPES) {
      expect(versBase([nouvelleSection(type, "x")])).not.toBeNull();
    }
  });

  test("deux sections neuves ne partagent pas leurs textes (aucun objet commun)", () => {
    const a = nouvelleSection("services", "a");
    const b = nouvelleSection("services", "b");
    a.textes!.s1_titre_fr = "Modifié";
    expect(b.textes!.s1_titre_fr).toBe("Votre premier service");
  });
});

describe("versBase : la forme envoyée à la base", () => {
  test("la clé locale est retirée, les textes nettoyés (espaces, retours à la ligne), les vides retirés", () => {
    const sortie = versBase([{ cle: "a1", type: "hero", textes: { titre_fr: "  Bienvenue\r\nà Tunis  ", chapo_fr: "   ", cta_ar: "تسوّق", etiquette_fr: "a\rb" } }]);
    expect(sortie).toEqual([{ type: "hero", textes: { titre_fr: "Bienvenue\nà Tunis", cta_ar: "تسوّق", etiquette_fr: "a\nb" } }]);
  });

  test("une section sans aucun texte ne porte pas la clé textes", () => {
    expect(versBase([{ type: "engagements" }])).toEqual([{ type: "engagements" }]);
    expect(versBase([{ type: "texte", textes: { titre_fr: "" } }])).toEqual([{ type: "texte" }]);
  });

  test("une liste vide donne une liste vide ; l'ordre des sections est gardé", () => {
    expect(versBase([])).toEqual([]);
    expect(versBase([{ type: "texte" }, { type: "hero" }, { type: "contact" }])!.map((s) => s.type)).toEqual(["texte", "hero", "contact"]);
  });

  test("un type inconnu ou une section absente : null (la base refuserait)", () => {
    expect(versBase([{ type: "inconnu" as TypeSection }])).toBeNull();
    expect(versBase([null as unknown as SectionBrute])).toBeNull();
    expect(versBase([{ type: "" as TypeSection }])).toBeNull();
  });

  test("un type hérité du prototype (« constructor », « toString ») : null, comme un type inconnu (la base refuserait)", () => {
    expect(versBase([{ type: "constructor" as TypeSection }])).toBeNull();
    expect(versBase([{ type: "toString" as TypeSection }])).toBeNull();
  });

  test("une clé de texte qui n'est pas en _fr ou _ar, ou une valeur qui n'est pas un texte : null", () => {
    expect(versBase([{ type: "texte", textes: { titre: "x" } }])).toBeNull();
    expect(versBase([{ type: "texte", textes: { titre_en: "x" } }])).toBeNull();
    expect(versBase([{ type: "texte", textes: { Titre_fr: "x" } }])).toBeNull();
    expect(versBase([{ type: "texte", textes: { "1titre_fr": "x" } }])).toBeNull();
    expect(versBase([{ type: "texte", textes: { titre_fr: 3 as unknown as string } }])).toBeNull();
  });

  describe("l'image", () => {
    test("un chemin du dépôt est gardé, avec son cadrage portrait et le détourage s'ils sont posés", () => {
      const s = versBase([{ type: "hero", image: { chemin: "dar-alia/accueil/photo-0123456789ab.webp", chemin_portrait: "dar-alia/accueil/photo-ba9876543210.webp", detouree: true } }]);
      expect(s![0].image).toEqual({ chemin: "dar-alia/accueil/photo-0123456789ab.webp", chemin_portrait: "dar-alia/accueil/photo-ba9876543210.webp", detouree: true });
    });

    test("un cadrage portrait douteux est simplement omis ; detouree: false n'est pas envoyé", () => {
      const s = versBase([{ type: "editorial", image: { chemin: "a/b.jpg", chemin_portrait: "../x.jpg", detouree: false } }]);
      expect(s![0].image).toEqual({ chemin: "a/b.jpg" });
      expect(versBase([{ type: "editorial", image: { chemin: "a/b.jpg", chemin_portrait: "/abs.jpg" } }])![0].image).toEqual({ chemin: "a/b.jpg" });
    });

    test("un chemin qui remonte (..), absolu, en majuscules ou qui n'est pas un texte : null", () => {
      expect(versBase([{ type: "hero", image: { chemin: "a/../b.jpg" } }])).toBeNull();
      expect(versBase([{ type: "hero", image: { chemin: "/a/b.jpg" } }])).toBeNull();
      expect(versBase([{ type: "hero", image: { chemin: "A/b.jpg" } }])).toBeNull();
      expect(versBase([{ type: "hero", image: { chemin: "" } }])).toBeNull();
      expect(versBase([{ type: "hero", image: { chemin: 12 as unknown as string } }])).toBeNull();
    });
  });

  test("le nombre de pièces : un entier de 1 à 24", () => {
    expect(versBase([{ type: "selection", nombre: 1 }])![0].nombre).toBe(1);
    expect(versBase([{ type: "selection", nombre: 24 }])![0].nombre).toBe(24);
    for (const n of [0, -1, 25, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(versBase([{ type: "selection", nombre: n }])).toBeNull();
    }
  });

  test("un lien reste dans la boutique : un chemin, jamais une autre origine ni une remontée", () => {
    expect(versBase([{ type: "editorial", lien: "/categorie/valises-cabine" }])![0].lien).toBe("/categorie/valises-cabine");
    expect(versBase([{ type: "editorial", lien: "/" }])![0].lien).toBe("/");
    expect(versBase([{ type: "editorial", lien: "" }])![0]).toEqual({ type: "editorial" });
    for (const lien of ["https://exemple.tn", "//exemple.tn", "/a/../b", "categorie/x", "/recherche?q=valise", "/a b", "javascript:alert(1)"]) {
      expect(versBase([{ type: "editorial", lien }])).toBeNull();
    }
  });

  test("le rayon ne se règle que sur une sélection, par un identifiant d'adresse", () => {
    expect(versBase([{ type: "selection", rayon: "valises-cabine" }])![0].rayon).toBe("valises-cabine");
    expect(versBase([{ type: "selection", rayon: "" }])![0]).toEqual({ type: "selection" });
    expect(versBase([{ type: "selection", rayon: "Valises" }])).toBeNull();
    expect(versBase([{ type: "selection", rayon: "valises--cabine" }])).toBeNull();
    expect(versBase([{ type: "hero", rayon: "valises" }])).toBeNull();
  });

  test("l'alignement ne se règle que sur l'ouverture ; « debut » est le défaut et n'est pas envoyé", () => {
    expect(versBase([{ type: "hero", alignement: "fin" }])![0].alignement).toBe("fin");
    expect(versBase([{ type: "hero", alignement: "debut" }])![0]).toEqual({ type: "hero" });
    expect(versBase([{ type: "hero", alignement: "centre" as "fin" }])).toBeNull();
    expect(versBase([{ type: "texte", alignement: "fin" }])).toBeNull();
  });

  test("le tri ne se règle que sur une sélection ; « selection » est le défaut et n'est pas envoyé", () => {
    expect(versBase([{ type: "selection", tri: "nouveautes" }])![0].tri).toBe("nouveautes");
    expect(versBase([{ type: "selection", tri: "selection" }])![0]).toEqual({ type: "selection" });
    expect(versBase([{ type: "selection", tri: "prix" as "selection" }])).toBeNull();
    expect(versBase([{ type: "rayons", tri: "nouveautes" }])).toBeNull();
  });

  test("la page de questions : un identifiant d'adresse de 60 caractères au plus, sur une section questions", () => {
    expect(versBase([{ type: "questions", page: "livraison-et-retours" }])![0].page).toBe("livraison-et-retours");
    expect(versBase([{ type: "questions", page: "" }])![0]).toEqual({ type: "questions" });
    expect(versBase([{ type: "questions", page: "a".repeat(60) }])![0].page).toBe("a".repeat(60));
    expect(versBase([{ type: "questions", page: "a".repeat(61) }])).toBeNull();
    expect(versBase([{ type: "questions", page: "Livraison" }])).toBeNull();
    expect(versBase([{ type: "texte", page: "faq" }])).toBeNull();
  });

  describe("les points du lookbook", () => {
    test("arrondis au dixième de pour cent, dans l'ordre", () => {
      const s = versBase([{ type: "lookbook", points: [{ x: 12.345, y: 67.891, produit: "robe-lin" }, { x: 0, y: 100, produit: "sac" }] }]);
      expect(s![0].points).toEqual([{ x: 12.3, y: 67.9, produit: "robe-lin" }, { x: 0, y: 100, produit: "sac" }]);
    });

    test("aucun point : la clé n'est pas envoyée", () => {
      expect(versBase([{ type: "lookbook", points: [] }])![0]).toEqual({ type: "lookbook" });
    });

    test(`${MAX_POINTS} points au plus`, () => {
      const p = { x: 50, y: 50, produit: "robe" };
      expect(versBase([{ type: "lookbook", points: Array(MAX_POINTS).fill(p) }])![0].points).toHaveLength(MAX_POINTS);
      expect(versBase([{ type: "lookbook", points: Array(MAX_POINTS + 1).fill(p) }])).toBeNull();
    });

    test("un point hors de la photo, non numérique, sans produit lisible, ou hors d'un lookbook : null", () => {
      for (const p of [{ x: -0.1, y: 5, produit: "a" }, { x: 100.1, y: 5, produit: "a" }, { x: 5, y: -1, produit: "a" }, { x: 5, y: 101, produit: "a" },
        { x: Number.NaN, y: 5, produit: "a" }, { x: "5" as unknown as number, y: 5, produit: "a" }, { x: 5, y: 5, produit: "Robe" }, null]) {
        expect(versBase([{ type: "lookbook", points: [p as { x: number; y: number; produit: string }] }])).toBeNull();
      }
      expect(versBase([{ type: "hero", points: [] }])).toBeNull();
      expect(versBase([{ type: "lookbook", points: "x" as unknown as [] }])).toBeNull();
    });
  });

  test("le produit ne se choisit que sur la pièce de la saison", () => {
    expect(versBase([{ type: "piece", produit: "valise-cabine-55" }])![0].produit).toBe("valise-cabine-55");
    expect(versBase([{ type: "piece", produit: "" }])![0]).toEqual({ type: "piece" });
    expect(versBase([{ type: "piece", produit: "Valise" }])).toBeNull();
    expect(versBase([{ type: "selection", produit: "valise" }])).toBeNull();
  });

  describe("les diapos (bannières, partenaires, entrées)", () => {
    const diapo = { textes: { titre_fr: " Soldes " }, image: { chemin: "b/accueil/photo-0123456789ab.webp" }, lien: "/categorie/soldes" };

    test("chaque diapo garde ses textes nettoyés, son image et son lien", () => {
      expect(versBase([{ type: "bannieres", diapos: [diapo] }])![0].diapos).toEqual([
        { textes: { titre_fr: "Soldes" }, image: { chemin: "b/accueil/photo-0123456789ab.webp" }, lien: "/categorie/soldes" },
      ]);
    });

    test("une diapo vide reste une diapo vide (sa place est gardée)", () => {
      expect(versBase([{ type: "bannieres", diapos: [{ textes: {} }, { textes: { titre_fr: "  " }, lien: "" }] }])![0].diapos).toEqual([{}, {}]);
    });

    test("le cadrage portrait d'une diapo est gardé s'il est sûr, omis sinon", () => {
      const ok = versBase([{ type: "bannieres", diapos: [{ image: { chemin: "a/b.webp", chemin_portrait: "a/c.webp" } }] }]);
      expect((ok![0].diapos as Record<string, unknown>[])[0].image).toEqual({ chemin: "a/b.webp", chemin_portrait: "a/c.webp" });
      const douteux = versBase([{ type: "bannieres", diapos: [{ image: { chemin: "a/b.webp", chemin_portrait: "a/../c.webp" } }] }]);
      expect((douteux![0].diapos as Record<string, unknown>[])[0].image).toEqual({ chemin: "a/b.webp" });
    });

    test("bannières : de une à cinq", () => {
      expect(versBase([{ type: "bannieres", diapos: [] }])).toBeNull();
      expect(versBase([{ type: "bannieres", diapos: Array(MAX_DIAPOS).fill({}) }])).not.toBeNull();
      expect(versBase([{ type: "bannieres", diapos: Array(MAX_DIAPOS + 1).fill({}) }])).toBeNull();
    });

    test("entrées : de deux à quatre", () => {
      expect(versBase([{ type: "entrees", diapos: [{}] }])).toBeNull();
      expect(versBase([{ type: "entrees", diapos: [{}, {}] }])).not.toBeNull();
      expect(versBase([{ type: "entrees", diapos: Array(MAX_ENTREES).fill({}) }])).not.toBeNull();
      expect(versBase([{ type: "entrees", diapos: Array(MAX_ENTREES + 1).fill({}) }])).toBeNull();
    });

    test("partenaires : de un à douze logos", () => {
      expect(versBase([{ type: "partenaires", diapos: [{}] }])).not.toBeNull();
      expect(versBase([{ type: "partenaires", diapos: Array(MAX_PARTENAIRES).fill({}) }])).not.toBeNull();
      expect(versBase([{ type: "partenaires", diapos: Array(MAX_PARTENAIRES + 1).fill({}) }])).toBeNull();
    });

    test("des diapos sur une autre section, ou qui ne sont pas une liste : null", () => {
      expect(versBase([{ type: "hero", diapos: [{}] }])).toBeNull();
      expect(versBase([{ type: "bannieres", diapos: {} as unknown as [] }])).toBeNull();
    });

    test("une diapo illisible (absente, non objet, texte mal nommé, image ou lien douteux) : null", () => {
      expect(versBase([{ type: "bannieres", diapos: [null as unknown as {}] }])).toBeNull();
      expect(versBase([{ type: "bannieres", diapos: ["x" as unknown as {}] }])).toBeNull();
      expect(versBase([{ type: "bannieres", diapos: [{ textes: { titre: "x" } }] }])).toBeNull();
      expect(versBase([{ type: "bannieres", diapos: [{ image: { chemin: "../x.webp" } }] }])).toBeNull();
      expect(versBase([{ type: "bannieres", diapos: [{ lien: "https://ailleurs.tn" }] }])).toBeNull();
      expect(versBase([{ type: "bannieres", diapos: [{ lien: "//ailleurs.tn" }] }])).toBeNull();
      expect(versBase([{ type: "bannieres", diapos: [{ lien: "/a/../b" }] }])).toBeNull();
    });
  });

  test("une seule section illisible rend toute la liste illisible", () => {
    expect(versBase([{ type: "hero" }, { type: "selection", nombre: 99 }])).toBeNull();
  });

  test("versBase est idempotent : ce qu'il rend, relu, donne la même forme", () => {
    const entree: SectionBrute[] = [
      { cle: "a", type: "hero", textes: { titre_fr: " Titre " }, alignement: "fin", image: { chemin: "a/b.webp" } },
      { cle: "b", type: "selection", nombre: 4, tri: "nouveautes", rayon: "valises", lien: "/catalogue" },
      { cle: "c", type: "lookbook", image: { chemin: "a/c.webp" }, points: [{ x: 33.33, y: 66.66, produit: "robe" }] },
      { cle: "d", type: "entrees", diapos: [{ image: { chemin: "a/d.webp" }, lien: "/x" }, { textes: { titre_ar: "باب" } }] },
    ];
    const une = versBase(entree)!;
    expect(versBase(une as unknown as SectionBrute[])).toEqual(une);
  });
});

describe("problemesAccueil : ce qui empêche d'enregistrer", () => {
  test("un accueil sans section ne s'enregistre pas", () => {
    expect(problemesAccueil([])).toEqual({ general: "L'accueil garde une section au moins.", parSection: {} });
  });

  test(`plus de ${MAX_SECTIONS} sections : refusé`, () => {
    const s = (n: number) => Array.from({ length: n }, (_, i) => ({ cle: `k${i}`, type: "texte" as const }));
    expect(problemesAccueil(s(MAX_SECTIONS))).toEqual({ parSection: {} });
    expect(problemesAccueil(s(MAX_SECTIONS + 1)).general).toBe("12 sections au plus.");
  });

  test(`un texte de plus de ${LONGUEUR_TEXTE} caractères (espaces de bord retirés) est signalé sur sa section`, () => {
    const juste = "é".repeat(LONGUEUR_TEXTE);
    expect(problemesAccueil([{ cle: "a", type: "texte", textes: { texte_fr: `   ${juste}   ` } }])).toEqual({ parSection: {} });
    const r = problemesAccueil([{ cle: "a", type: "texte", textes: { texte_fr: `${juste}x` } }, { cle: "b", type: "hero", textes: { titre_fr: "Court" } }]);
    expect(r.parSection).toEqual({ a: "Un texte dépasse 600 caractères : raccourcissez-le." });
    expect(r.general).toBeUndefined();
  });

  test("le texte trop long d'une diapo est signalé sur sa section", () => {
    const r = problemesAccueil([{ cle: "ban", type: "bannieres", diapos: [{ textes: { titre_fr: "ok" } }, { textes: { titre_ar: "ب".repeat(601) } }] }]);
    expect(Object.keys(r.parSection)).toEqual(["ban"]);
  });

  test("les problèmes de section restent signalés même quand l'accueil est trop long", () => {
    const sections = Array.from({ length: 13 }, (_, i) => ({ cle: `k${i}`, type: "texte" as const, textes: i === 3 ? { texte_fr: "x".repeat(700) } : {} }));
    const r = problemesAccueil(sections);
    expect(r.general).toBe("12 sections au plus.");
    expect(Object.keys(r.parSection)).toEqual(["k3"]);
  });
});

describe("sectionMasquee : pourquoi la vitrine ne montrera pas une section", () => {
  const rayon = (slug: string, produits: number, parent: string | null = null) => ({ slug, nom: slug, parent, produits });

  describe("les rayons", () => {
    test("en éditorial, il faut deux rayons de premier niveau garnis (un sous-rayon ne compte pas)", () => {
      const s: SectionBrute = { type: "rayons" };
      expect(sectionMasquee(s, infos())).toBe("Masquée : il faut deux rayons qui ont des produits publiés (0 aujourd'hui).");
      expect(sectionMasquee(s, infos({ rayons: [rayon("femme", 3), rayon("robes", 3, "femme"), rayon("homme", 0)] })))
        .toBe("Masquée : il faut deux rayons qui ont des produits publiés (1 aujourd'hui).");
      expect(sectionMasquee(s, infos({ rayons: [rayon("femme", 3), rayon("homme", 1)] }))).toBeNull();
    });

    test("en technique, un rayon garni suffit", () => {
      const s: SectionBrute = { type: "rayons" };
      expect(sectionMasquee(s, infos({ code: "technique" }))).toBe("Masquée : aucun rayon n'a encore de produit publié.");
      expect(sectionMasquee(s, infos({ code: "technique", rayons: [rayon("perceuses", 0)] }))).toBe("Masquée : aucun rayon n'a encore de produit publié.");
      expect(sectionMasquee(s, infos({ code: "technique", rayons: [rayon("perceuses", 1)] }))).toBeNull();
    });
  });

  test("les avis : le module actif et deux avis montrables", () => {
    const s: SectionBrute = { type: "avis" };
    expect(sectionMasquee(s, infos({ avis: { actif: false, montrables: 10 } }))).toBe("Masquée : le module des avis n'est pas actif.");
    expect(sectionMasquee(s, infos({ avis: { actif: true, montrables: 1 } })))
      .toBe("Masquée : il faut deux avis publiés de 4 ou 5 étoiles avec un texte (1 aujourd'hui).");
    expect(sectionMasquee(s, infos({ avis: { actif: true, montrables: 2 } }))).toBeNull();
  });

  test("les questions : une page publiée, ou celle choisie publiée", () => {
    const pages = [{ slug: "faq", titre: "FAQ", publie: true }, { slug: "brouillon", titre: "B", publie: false }];
    expect(sectionMasquee({ type: "questions" }, infos())).toBe("Masquée : aucune page de questions publiée (écran Pages).");
    expect(sectionMasquee({ type: "questions" }, infos({ pages: [pages[1]] }))).toBe("Masquée : aucune page de questions publiée (écran Pages).");
    expect(sectionMasquee({ type: "questions" }, infos({ pages }))).toBeNull();
    expect(sectionMasquee({ type: "questions", page: "faq" }, infos({ pages }))).toBeNull();
    expect(sectionMasquee({ type: "questions", page: "brouillon" }, infos({ pages }))).toBe("Masquée : cette page de questions n'est pas publiée.");
    expect(sectionMasquee({ type: "questions", page: "disparue" }, infos({ pages }))).toBe("Masquée : cette page de questions n'est pas publiée.");
  });

  test("les marques : deux au moins dans le catalogue", () => {
    expect(sectionMasquee({ type: "marques" }, infos({ marques: 1 }))).toBe("Masquée : il faut deux marques au moins dans le catalogue (1 aujourd'hui).");
    expect(sectionMasquee({ type: "marques" }, infos({ marques: 2 }))).toBeNull();
  });

  test("récit et texte : masqués sans titre ni texte (le surtitre seul ne suffit pas)", () => {
    for (const type of ["editorial", "texte"] as const) {
      expect(sectionMasquee({ type }, infos())).toBe("Masquée tant qu'elle n'a ni titre ni texte.");
      expect(sectionMasquee({ type, textes: { etiquette_fr: "Savoir-faire", titre_fr: "   " } }, infos())).toBe("Masquée tant qu'elle n'a ni titre ni texte.");
      expect(sectionMasquee({ type, textes: { texte_ar: "نص" } }, infos())).toBeNull();
      expect(sectionMasquee({ type, textes: { titre_fr: "Notre atelier" } }, infos())).toBeNull();
    }
  });

  test("le lookbook : une photo, et un point sur une pièce encore publiée", () => {
    const catalogue = [{ slug: "robe-lin", nom: "Robe", image: null }];
    expect(sectionMasquee({ type: "lookbook" }, infos({ catalogue }))).toBe("Masquée tant qu'elle n'a pas de photo.");
    const photo = { chemin: "a/b.webp" };
    expect(sectionMasquee({ type: "lookbook", image: photo }, infos({ catalogue }))).toBe("La photo paraît seule : posez un point sur une pièce portée.");
    expect(sectionMasquee({ type: "lookbook", image: photo, points: [{ x: 1, y: 1, produit: "retiree" }] }, infos({ catalogue })))
      .toBe("La photo paraît seule : posez un point sur une pièce portée.");
    expect(sectionMasquee({ type: "lookbook", image: photo, points: [{ x: 1, y: 1, produit: "retiree" }, { x: 2, y: 2, produit: "robe-lin" }] }, infos({ catalogue }))).toBeNull();
  });

  test("les partenaires : un logo au moins", () => {
    expect(sectionMasquee({ type: "partenaires" }, infos())).toBe("Masquée tant qu'aucun partenaire n'a de logo.");
    expect(sectionMasquee({ type: "partenaires", diapos: [{ textes: {} }] }, infos())).toBe("Masquée tant qu'aucun partenaire n'a de logo.");
    expect(sectionMasquee({ type: "partenaires", diapos: [{}, { image: { chemin: "a/l.png" } }] }, infos())).toBeNull();
  });

  test("les entrées : deux au moins avec leur photo ET leur lien", () => {
    const pleine = { image: { chemin: "a/e.webp" }, lien: "/categorie/soiree" };
    expect(sectionMasquee({ type: "entrees" }, infos())).toBe("Masquée tant que deux entrées au moins n'ont pas leur photo et leur lien.");
    expect(sectionMasquee({ type: "entrees", diapos: [pleine, { image: { chemin: "a/f.webp" } }] }, infos()))
      .toBe("Masquée tant que deux entrées au moins n'ont pas leur photo et leur lien.");
    expect(sectionMasquee({ type: "entrees", diapos: [pleine, { ...pleine, lien: "/categorie/bureau" }] }, infos())).toBeNull();
  });

  test("les bannières : une photo ou un titre non vide", () => {
    expect(sectionMasquee({ type: "bannieres" }, infos())).toBe("Masquée tant qu'aucune bannière n'a de photo ni de titre.");
    expect(sectionMasquee({ type: "bannieres", diapos: [{ textes: { titre_fr: "   " } }] }, infos())).toBe("Masquée tant qu'aucune bannière n'a de photo ni de titre.");
    expect(sectionMasquee({ type: "bannieres", diapos: [{}, { textes: { titre_fr: "Soldes d'été" } }] }, infos())).toBeNull();
    expect(sectionMasquee({ type: "bannieres", diapos: [{ image: { chemin: "a/b.webp" } }] }, infos())).toBeNull();
  });

  test("services et méthode : un élément titré au moins (« aucun service », « aucune étape »)", () => {
    expect(sectionMasquee({ type: "services" }, infos())).toBe("Masquée tant qu'aucun service n'a de titre.");
    expect(sectionMasquee({ type: "services", textes: { s1_texte_fr: "Texte seul", s2_titre_fr: "  " } }, infos())).toBe("Masquée tant qu'aucun service n'a de titre.");
    expect(sectionMasquee({ type: "services", textes: { e1_titre_fr: "Une étape" } }, infos())).toBe("Masquée tant qu'aucun service n'a de titre.");
    expect(sectionMasquee({ type: "services", textes: { s3_titre_fr: "Conception" } }, infos())).toBeNull();
    expect(sectionMasquee({ type: "etapes" }, infos())).toBe("Masquée tant qu'aucune étape n'a de titre.");
    expect(sectionMasquee({ type: "etapes", textes: { e2_titre_ar: "اللقاء" } }, infos())).toBeNull();
  });

  test("la pièce de la saison : une pièce choisie et encore publiée (en Monoproduit, la première mise en avant suffit)", () => {
    const catalogue = [{ slug: "serum", nom: "Sérum", image: null }];
    expect(sectionMasquee({ type: "piece" }, infos({ catalogue }))).toBe("Masquée tant qu'aucune pièce n'est choisie.");
    expect(sectionMasquee({ type: "piece" }, infos({ catalogue }), "editorial")).toBe("Masquée tant qu'aucune pièce n'est choisie.");
    expect(sectionMasquee({ type: "piece" }, infos({ catalogue }), "monoproduit")).toBeNull();
    expect(sectionMasquee({ type: "piece", produit: "ancien" }, infos({ catalogue }), "monoproduit")).toBe("Masquée : cette pièce n'est plus publiée.");
    expect(sectionMasquee({ type: "piece", produit: "serum" }, infos({ catalogue }))).toBeNull();
  });

  test("la sélection : prévient quand rien n'est publié, ou quand son rayon est vide", () => {
    const rayons = [rayon("valises", 0), rayon("sacs", 4)];
    rayons[0].nom = "Valises";
    expect(sectionMasquee({ type: "selection" }, infos({ produits: 0 }))).toBe("Aucun produit publié : la vitrine dit « Le catalogue arrive » (une fois).");
    expect(sectionMasquee({ type: "selection", rayon: "valises" }, infos({ produits: 4, rayons }))).toBe("Masquée : le rayon « Valises » n'a pas encore de produit publié.");
    expect(sectionMasquee({ type: "selection", rayon: "sacs" }, infos({ produits: 4, rayons }))).toBeNull();
    expect(sectionMasquee({ type: "selection", rayon: "inconnu" }, infos({ produits: 4, rayons }))).toBeNull();
    expect(sectionMasquee({ type: "selection" }, infos({ produits: 4, rayons }))).toBeNull();
  });

  test("deux rangées de tout le catalogue qui montreraient les mêmes articles : la seconde est masquée (bêta, Slim S005)", () => {
    const repetee = "Masquée : elle montrerait les mêmes articles que la rangée du dessus. Choisissez-lui un rayon, ou mettez des articles en avant (sur leur fiche).";
    const premiere: SectionBrute = { type: "selection" }, nouveautes: SectionBrute = { type: "selection", tri: "nouveautes" };
    expect(sectionMasquee(nouveautes, infos({ produits: 8 }), undefined, [premiere])).toBe(repetee);
    // Trente articles, aucun en avant : « La sélection » montre déjà les derniers arrivés.
    expect(sectionMasquee(nouveautes, infos({ produits: 30 }), undefined, [premiere])).toBe(repetee);
    // Six en avant : deux rangées différentes. Mais pas avec un catalogue de neuf articles.
    expect(sectionMasquee(nouveautes, infos({ produits: 30, en_avant: 6 }), undefined, [premiere])).toBeNull();
    expect(sectionMasquee(nouveautes, infos({ produits: 9, en_avant: 6 }), undefined, [premiere])).toBe(repetee);
    // La première rangée, ou une rangée d'un rayon : jamais.
    expect(sectionMasquee(premiere, infos({ produits: 8 }), undefined, [])).toBeNull();
    expect(sectionMasquee(nouveautes, infos({ produits: 8 }), undefined, [{ type: "selection", rayon: "robes" }])).toBeNull();
    expect(sectionMasquee({ ...nouveautes, rayon: "robes" }, infos({ produits: 8 }), undefined, [premiere])).toBeNull();
  });

  test("au Studio, une sélection sans produit publié est simplement masquée — l'accueil Studio ne dit pas « Le catalogue arrive »", () => {
    const studio = sectionMasquee({ type: "selection" }, infos({ produits: 0 }), "studio");
    expect(studio).toBe("Masquée : aucun produit n'est encore publié.");
    expect(studio).not.toContain("Le catalogue arrive");
    // Les autres structures montrent bien l'état vide à la place de la sélection.
    for (const code of ["editorial", "bento", "immersif", "technique"] as const) {
      expect(sectionMasquee({ type: "selection" }, infos({ produits: 0 }), code)).toBe("Aucun produit publié : la vitrine dit « Le catalogue arrive » (une fois).");
    }
  });

  test("l'ouverture, les engagements et le contact ne sont jamais masqués", () => {
    for (const type of ["hero", "engagements", "contact"] as const) expect(sectionMasquee({ type }, infos())).toBeNull();
  });
});

describe("messageAccueil : le mot à l'équipe pour un refus de la base", () => {
  test("chaque indice connu a sa phrase", () => {
    expect(messageAccueil("role", "x")).toBe("Seuls le propriétaire et l'administrateur composent l'accueil.");
    expect(messageAccueil("version", "x")).toContain("rechargez la page");
    expect(messageAccueil("vide", "x")).toBe("L'accueil garde une section au moins.");
    expect(messageAccueil("theme", "x")).toBe("La boutique n'a pas encore de thème : SkanEcom le pose à sa mise en place.");
  });

  test("une section refusée : le motif de la base, sans son préfixe technique", () => {
    expect(messageAccueil("section", "themes.sections : une seule section de contact par accueil"))
      .toBe("Une section n'a pas été acceptée (une seule section de contact par accueil).");
    expect(messageAccueil("section", "autre motif")).toBe("Une section n'a pas été acceptée (autre motif).");
  });

  test("un indice inconnu ou absent : le message brut", () => {
    expect(messageAccueil(undefined, "Erreur réseau")).toBe("Erreur réseau");
    expect(messageAccueil("inconnu", "Brut")).toBe("Brut");
  });
});
