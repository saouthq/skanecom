import { describe, expect, test } from "bun:test";
import {
  attributsDuStyle, cheminDePartage, CLES_STYLE, definitionDe, elementsNumerotes, feuilleDuTheme, gabaritDe, GABARITS,
  JETONS_COULEUR, MAX_DIAPOS, MAX_ENTREES, MAX_PARTENAIRES, pilePolice, POLICES_INFO, POLICES_TEXTE, POLICES_TITRES,
  RATIOS_PHOTO, REGLAGES_STYLE, STRUCTURES, structureDe, styleConseille, styleSur, texte, themeDeLaBoutique, type Section,
  type Style, type Theme,
} from "@/lib/theme";

/* Le thème d'une boutique : son gabarit, sa structure, et ce qu'elle règle
   par-dessus — chaque valeur revérifiée avant d'être écrite dans la feuille
   <style> (défense en profondeur). */

const FINE = " ";
const sections = (s: unknown[]) => themeDeLaBoutique({ code: "editorial", sections: s }).sections;
const url = (chemin: string) => `https://fichiers.skanecom.tn/${chemin}`;

describe("gabaritDe et structureDe : le code lu en base", () => {
  test("« technique », l'ancien « catalogue_technique » et la structure « commerce » mènent au gabarit technique", () => {
    expect(gabaritDe("technique")).toBe("technique");
    expect(gabaritDe("catalogue_technique")).toBe("technique");
    expect(gabaritDe("commerce")).toBe("technique");
  });

  test("tout le reste (bento, immersif, studio, inconnu, vide) mène à l'éditorial", () => {
    for (const code of ["editorial", "bento", "immersif", "monoproduit", "studio", "mode", "", null, undefined, 3]) {
      expect(gabaritDe(code)).toBe("editorial");
    }
  });

  test("les structures sont gardées telles quelles ; les gabarits et anciens noms donnent leur gabarit", () => {
    for (const s of ["bento", "immersif", "commerce", "monoproduit", "studio"] as const) expect(structureDe(s)).toBe(s);
    expect(structureDe("technique")).toBe("technique");
    expect(structureDe("catalogue_technique")).toBe("technique");
    expect(structureDe("inconnu")).toBe("editorial");
    expect(structureDe(null)).toBe("editorial");
  });

  test("les listes publiques : deux gabarits, sept structures", () => {
    expect(GABARITS).toEqual(["editorial", "technique"]);
    expect(STRUCTURES).toHaveLength(7);
    for (const s of STRUCTURES) expect(structureDe(s)).toBe(s);
  });
});

describe("les polices", () => {
  test("onze familles en titres ; en texte courant, seulement les lisibles", () => {
    expect(POLICES_TITRES).toHaveLength(11);
    expect(POLICES_TEXTE).toEqual(["archivo", "instrument-sans", "manrope", "dm-sans", "plex-sans"]);
    for (const p of POLICES_TEXTE) expect(POLICES_TITRES).toContain(p);
  });

  test("chaque police a sa pile CSS, qui commence par sa variable et nomme sa famille", () => {
    for (const p of POLICES_INFO) {
      const pile = pilePolice(p.valeur);
      expect(pile.startsWith(`var(--font-${p.valeur}`)).toBe(true);
      expect(pile).toContain(`"${p.nom}"`);
    }
  });
});

describe("styleSur : le style lu en base, réglage par réglage", () => {
  const defaut = definitionDe("editorial").style;

  test("rien de lisible : le style du gabarit", () => {
    expect(styleSur(null, defaut)).toEqual(defaut);
    expect(styleSur("ronds", defaut)).toEqual(defaut);
    expect(styleSur(["ronds"], defaut)).toEqual(defaut);
  });

  test("une valeur de la liste est prise ; une valeur hors liste laisse le choix du gabarit", () => {
    const s = styleSur({ coins: "ronds", boutons: "arrondis", mode: "sombre", animations: 1, galerie: "vedette" }, defaut);
    expect(s.coins).toBe("ronds");
    expect(s.boutons).toBe(defaut.boutons);
    expect(s.mode).toBe("sombre");
    expect(s.animations).toBe(defaut.animations);
    expect(s.galerie).toBe("vedette");
  });

  test("le style par défaut n'est jamais modifié en place", () => {
    const copie = { ...defaut };
    styleSur({ coins: "ronds" }, defaut);
    expect(defaut).toEqual(copie);
  });

  test("les clés inconnues sont ignorées", () => {
    expect(Object.keys(styleSur({ couleur: "rouge" }, defaut)).sort()).toEqual([...CLES_STYLE].sort());
  });
});

describe("attributsDuStyle : les attributs posés sur <html>", () => {
  test("un attribut data-<réglage> par réglage du style", () => {
    const style = definitionDe("technique").style;
    const a = attributsDuStyle(style);
    expect(Object.keys(a)).toHaveLength(CLES_STYLE.length);
    expect(a["data-coins"]).toBe("doux");
    expect(a["data-casse"]).toBe("majuscules");
    expect(a["data-teinte"]).toBe("accent");
    expect(a["data-photos"]).toBe("1-1");
  });
});

describe("styleConseille et definitionDe : ce que chaque structure conseille", () => {
  test("le Bento reprend l'éditorial avec des coins ronds et des boutons en pilule", () => {
    const s = styleConseille("bento");
    expect(s.coins).toBe("ronds");
    expect(s.boutons).toBe("pilule");
    expect(s.photos).toBe(definitionDe("editorial").style.photos);
  });

  test("le Commerce reprend le technique, en casse normale et en grille serrée", () => {
    const s = styleConseille("commerce");
    expect(s.teinte).toBe("accent");
    expect(s.casse).toBe("normale");
    expect(s.densite).toBe("serree");
    expect(s.coins).toBe("arrondis");
  });

  test("un gabarit sans conseil propre garde son style", () => {
    expect(styleConseille("technique")).toEqual(definitionDe("technique").style);
    expect(styleConseille("editorial")).toEqual(definitionDe("editorial").style);
  });

  test("chaque style conseillé ne contient que des valeurs admises", () => {
    for (const s of STRUCTURES) {
      const style = styleConseille(s);
      for (const cle of CLES_STYLE) expect((REGLAGES_STYLE[cle] as readonly string[]).includes(style[cle])).toBe(true);
    }
  });

  test("l'accueil par défaut suit la structure (le Studio finit par « contact », le Monoproduit commence par la pièce)", () => {
    expect(definitionDe("studio").sections.at(-1)?.type).toBe("contact");
    expect(definitionDe("monoproduit").sections[0].type).toBe("piece");
    expect(definitionDe("editorial").sections.map((s) => s.type)).toEqual(["hero", "rayons", "selection", "editorial", "engagements"]);
    expect(definitionDe("technique").sections.map((s) => s.type)).toEqual(["hero", "rayons", "selection", "engagements"]);
  });

  test("les couleurs et les polices viennent du gabarit de la structure", () => {
    expect(definitionDe("commerce").couleurs).toEqual(definitionDe("technique").couleurs);
    expect(definitionDe("bento").polices).toEqual(definitionDe("editorial").polices);
  });
});

describe("themeDeLaBoutique : le thème effectif", () => {
  test("rien en base : l'éditorial par défaut, sans logo ni textes", () => {
    const t = themeDeLaBoutique(null);
    expect(t.code).toBe("editorial");
    expect(t.structure).toBe("editorial");
    expect(t.couleurs.fond).toBe("#FAF8F5");
    expect(t.logo).toBeNull();
    expect(t.monogramme).toBeNull();
    expect(t.favicon).toBeNull();
    expect(t.textes).toEqual({});
    expect(t.sections).toEqual(definitionDe("editorial").sections);
    expect(themeDeLaBoutique(undefined)).toEqual(t);
  });

  test("une structure : le gabarit de ses composants et la structure choisie", () => {
    const t = themeDeLaBoutique({ code: "commerce" });
    expect(t.code).toBe("technique");
    expect(t.structure).toBe("commerce");
    expect(t.sections).toEqual(definitionDe("commerce").sections);
  });

  test("une couleur au format #RRGGBB est prise ; toute autre forme est ignorée (le défaut reste)", () => {
    const t = themeDeLaBoutique({
      couleurs: { accent: "#0a7d5c", encre: "#FFF", fond: "red", surface: "#000000;}body{display:none", filet: 12, inconnu: "#123456" },
    });
    expect(t.couleurs.accent).toBe("#0a7d5c");
    expect(t.couleurs.encre).toBe("#141414");
    expect(t.couleurs.fond).toBe("#FAF8F5");
    expect(t.couleurs.surface).toBe("#FFFFFF");
    expect(t.couleurs.filet).toBe("#E7E2DA");
    expect(Object.keys(t.couleurs)).toEqual([...JETONS_COULEUR]);
  });

  test("les polices : toute famille en titres ; en texte, seulement une famille lisible", () => {
    const t = themeDeLaBoutique({ polices: { titres: "syne", texte: "syne" } });
    expect(t.polices.titres).toBe("syne");
    expect(t.polices.texte).toBe("instrument-sans");
    const u = themeDeLaBoutique({ polices: { titres: "Comic Sans", texte: "manrope" } });
    expect(u.polices.titres).toBe("instrument-serif");
    expect(u.polices.texte).toBe("manrope");
  });

  test("les angles suivent les coins choisis, pas ceux du gabarit", () => {
    expect(themeDeLaBoutique({ code: "technique", style: { coins: "ronds" } }).angles).toEqual({ net: "10px", doux: "14px", carte: "24px", bloc: "32px", arc: "22px" });
    expect(themeDeLaBoutique({ code: "bento" }).angles.carte).toBe("24px");
    expect(themeDeLaBoutique({ code: "editorial" }).angles.carte).toBe("0px");
  });

  test("chaque angle porte son unité (jamais « 0 » nu)", () => {
    for (const coins of REGLAGES_STYLE.coins) {
      for (const v of Object.values(themeDeLaBoutique({ style: { coins } }).angles)) expect(v).toMatch(/^\d+px$/);
    }
  });

  test("le logo : un chemin sûr, son mode (masque par défaut) et son rapport", () => {
    const t = themeDeLaBoutique({ logo_chemin: "maymar/marque/logo.svg", logo_ratio: 3.2 });
    expect(t.logo).toEqual({ chemin: "maymar/marque/logo.svg", mode: "masque", ratio: 3.2 });
    expect(themeDeLaBoutique({ logo_chemin: "maymar/logo.png", logo_mode: "image", logo_ratio: "2" }).logo).toEqual({ chemin: "maymar/logo.png", mode: "image", ratio: 2 });
  });

  test("un rapport de logo absent, illisible ou hors de 0,2 à 20 vaut 5", () => {
    for (const r of [undefined, "large", 0.1, 21, -1, Number.POSITIVE_INFINITY]) {
      expect(themeDeLaBoutique({ logo_chemin: "m/logo.png", logo_ratio: r }).logo?.ratio).toBe(5);
    }
    expect(themeDeLaBoutique({ logo_chemin: "m/logo.png", logo_ratio: 0.2 }).logo?.ratio).toBe(0.2);
    expect(themeDeLaBoutique({ logo_chemin: "m/logo.png", logo_ratio: 20 }).logo?.ratio).toBe(20);
  });

  test("un chemin de fichier qui remonte, absolu, en capitales ou porteur d'une adresse est refusé", () => {
    for (const chemin of ["../autre/logo.png", "maymar/../x.png", "/maymar/logo.png", "Maymar/logo.png", "https://evil.com/x.png", "maymar/logo.png\"); x", "", 42]) {
      expect(themeDeLaBoutique({ logo_chemin: chemin }).logo).toBeNull();
    }
  });

  test("le monogramme et la favicon : des chemins sûrs, sinon null", () => {
    const t = themeDeLaBoutique({ monogramme_chemin: "maymar/m.svg", favicon_chemin: "../f.ico" });
    expect(t.monogramme).toBe("maymar/m.svg");
    expect(t.favicon).toBeNull();
  });

  test("les textes de la marque : seulement les valeurs en texte", () => {
    expect(themeDeLaBoutique({ textes: { resume_fr: "Valises", n: 3, vide: "", x: null } }).textes).toEqual({ resume_fr: "Valises", vide: "" });
    expect(themeDeLaBoutique({ textes: ["a"] }).textes).toEqual({});
  });
});

describe("les sections de l'accueil", () => {
  test("pas une liste : l'accueil par défaut de la structure", () => {
    expect(themeDeLaBoutique({ code: "studio", sections: "hero" }).sections).toEqual(definitionDe("studio").sections);
  });

  test("une liste vide : aucun bloc (le commerçant a tout retiré)", () => {
    expect(sections([])).toEqual([]);
  });

  test("les entrées illisibles et les types inconnus sont ignorés, l'ordre est gardé", () => {
    expect(sections([null, 3, "hero", { type: "carrousel" }, { type: "rayons" }, { type: "marques", textes: { titre_fr: "Nos marques" } }])).toEqual([
      { type: "rayons", textes: {} },
      { type: "marques", textes: { titre_fr: "Nos marques" } },
    ]);
  });

  test("l'ouverture : image (et son cadrage portrait), lien interne, alignement « fin »", () => {
    expect(sections([{ type: "hero", textes: { titre_fr: "Été" }, image: { chemin: "m/h.jpg", chemin_portrait: "m/h-p.jpg", detouree: true }, lien: "/categorie/valises", alignement: "fin" }])).toEqual([
      { type: "hero", textes: { titre_fr: "Été" }, image: { chemin: "m/h.jpg", portrait: "m/h-p.jpg", detouree: true }, lien: "/categorie/valises", alignement: "fin" },
    ]);
  });

  test("l'ouverture sans image sûre, avec un alignement inconnu : ni image ni alignement", () => {
    expect(sections([{ type: "hero", image: { chemin: "../x.jpg" }, alignement: "centre" }])).toEqual([{ type: "hero", textes: {} }]);
  });

  test("« détourée » n'est vrai que pour true ; un portrait douteux est omis", () => {
    expect(sections([{ type: "editorial", image: { chemin: "m/e.jpg", chemin_portrait: "/abs.jpg", detouree: "oui" } }])).toEqual([
      { type: "editorial", textes: {}, image: { chemin: "m/e.jpg", detouree: false } },
    ]);
  });

  test("un lien vers une autre origine ou un schéma est refusé ; seul un chemin de la boutique passe", () => {
    for (const lien of ["//evil.com", "https://evil.com", "javascript:alert(1)", "/a/../b", "categorie", "/a b", "/a\"b"]) {
      expect(sections([{ type: "editorial", lien }])).toEqual([{ type: "editorial", textes: {} }]);
    }
    expect(sections([{ type: "editorial", lien: "/catalogue/marque=delsey" }])[0]).toMatchObject({ lien: "/catalogue/marque=delsey" });
  });

  test("la sélection : 8 pièces par défaut, de 1 à 24, arrondi ; rayon par son slug ; tri « nouveautés » seulement", () => {
    expect(sections([{ type: "selection" }])).toEqual([{ type: "selection", textes: {}, nombre: 8 }]);
    expect(sections([{ type: "selection", nombre: 0 }])[0]).toMatchObject({ nombre: 1 });
    expect(sections([{ type: "selection", nombre: 99 }])[0]).toMatchObject({ nombre: 24 });
    expect(sections([{ type: "selection", nombre: 6.6 }])[0]).toMatchObject({ nombre: 7 });
    expect(sections([{ type: "selection", nombre: "12" }])[0]).toMatchObject({ nombre: 8 });
    expect(sections([{ type: "selection", rayon: "valises-cabine", tri: "nouveautes", lien: "/nouveautes" }])[0]).toEqual({
      type: "selection", textes: {}, nombre: 8, rayon: "valises-cabine", lien: "/nouveautes", tri: "nouveautes",
    });
    expect(sections([{ type: "selection", rayon: "Valises Cabine", tri: "prix" }])[0]).toEqual({ type: "selection", textes: {}, nombre: 8 });
  });

  test("les avis : 6 par défaut, de 1 à 12", () => {
    expect(sections([{ type: "avis" }])[0]).toEqual({ type: "avis", textes: {}, nombre: 6 });
    expect(sections([{ type: "avis", nombre: 40 }])[0]).toMatchObject({ nombre: 12 });
    expect(sections([{ type: "avis", nombre: -3 }])[0]).toMatchObject({ nombre: 1 });
  });

  test("les questions : 5 par défaut, de 1 à 12 ; la page par son slug (60 signes au plus)", () => {
    expect(sections([{ type: "questions" }])[0]).toEqual({ type: "questions", textes: {}, nombre: 5 });
    expect(sections([{ type: "questions", nombre: 13, page: "questions-frequentes" }])[0]).toEqual({ type: "questions", textes: {}, nombre: 12, page: "questions-frequentes" });
    expect(sections([{ type: "questions", page: "a".repeat(61) }])[0]).not.toHaveProperty("page");
    expect(sections([{ type: "questions", page: "a".repeat(60) }])[0]).toHaveProperty("page");
    expect(sections([{ type: "questions", page: "--" }])[0]).not.toHaveProperty("page");
  });

  test("le lookbook : six points au plus, chacun sur la photo (0 à 100 %) et vers une pièce par son slug", () => {
    const points = [
      { x: 0, y: 100, produit: "valise-a" },
      { x: 50.5, y: 20, produit: "valise-b" },
      { x: -1, y: 20, produit: "hors-photo" },
      { x: 10, y: 101, produit: "hors-photo" },
      { x: "10", y: 10, produit: "texte" },
      { x: 10, y: 10, produit: "Pas Un Slug" },
      null,
      ...Array.from({ length: 6 }, (_, i) => ({ x: i, y: i, produit: `p${i}` })),
    ];
    const [s] = sections([{ type: "lookbook", image: { chemin: "m/look.jpg" }, points }]);
    expect(s.type).toBe("lookbook");
    const pts = (s as Extract<Section, { type: "lookbook" }>).points;
    expect(pts).toHaveLength(6);
    expect(pts.slice(0, 2)).toEqual([{ x: 0, y: 100, produit: "valise-a" }, { x: 50.5, y: 20, produit: "valise-b" }]);
    expect(sections([{ type: "lookbook" }])).toEqual([{ type: "lookbook", textes: {}, points: [] }]);
  });

  test("la pièce de la saison : le produit par son slug, sinon aucun", () => {
    expect(sections([{ type: "piece", produit: "valise-cabine-55" }])[0]).toEqual({ type: "piece", textes: {}, produit: "valise-cabine-55" });
    expect(sections([{ type: "piece", produit: "../x" }])[0]).toEqual({ type: "piece", textes: {} });
  });

  test("les bannières : cinq au plus, chacune ses textes, sa photo sûre et son lien", () => {
    const diapos = [
      { textes: { titre_fr: "Soldes" }, image: { chemin: "m/b1.jpg" }, lien: "/soldes" },
      "pas une diapo",
      { image: { chemin: "../b.jpg" }, lien: "https://evil.com" },
      ...Array.from({ length: 6 }, (_, i) => ({ textes: { titre_fr: `B${i}` } })),
    ];
    const [s] = sections([{ type: "bannieres", diapos }]);
    const d = (s as Extract<Section, { type: "bannieres" }>).diapos;
    expect(d).toHaveLength(MAX_DIAPOS);
    expect(d[0]).toEqual({ textes: { titre_fr: "Soldes" }, image: { chemin: "m/b1.jpg", detouree: false }, lien: "/soldes" });
    expect(d[1]).toEqual({ textes: {} });
    expect(sections([{ type: "bannieres", diapos: "x" }])).toEqual([{ type: "bannieres", textes: {}, diapos: [] }]);
  });

  test("les entrées : seulement les portes avec photo et lien, quatre au plus ; moins de deux, pas de section", () => {
    const porte = (i: number) => ({ textes: { titre_fr: `Porte ${i}` }, image: { chemin: `m/p${i}.jpg` }, lien: `/categorie/p${i}` });
    const [s] = sections([{ type: "entrees", diapos: [porte(1), { image: { chemin: "m/x.jpg" } }, porte(2), porte(3), porte(4), porte(5)] }]);
    const d = (s as Extract<Section, { type: "entrees" }>).diapos;
    expect(d).toHaveLength(MAX_ENTREES);
    expect(d.map((x) => x.lien)).toEqual(["/categorie/p1", "/categorie/p2", "/categorie/p3", "/categorie/p4"]);
    expect(sections([{ type: "entrees", diapos: [porte(1), { textes: {}, lien: "/x" }] }])).toEqual([]);
  });

  test("les partenaires : seulement ceux qui ont un logo, douze au plus ; aucun, pas de section", () => {
    const logo = (i: number) => ({ textes: { nom_fr: `Marque ${i}` }, image: { chemin: `m/l${i}.png` } });
    const [s] = sections([{ type: "partenaires", diapos: [{ textes: { nom_fr: "Sans logo" } }, ...Array.from({ length: 14 }, (_, i) => logo(i))] }]);
    const d = (s as Extract<Section, { type: "partenaires" }>).diapos;
    expect(d).toHaveLength(MAX_PARTENAIRES);
    expect(d[0].textes.nom_fr).toBe("Marque 0");
    expect(sections([{ type: "partenaires", diapos: [{ textes: { nom_fr: "Sans logo" } }] }])).toEqual([]);
  });

  test("« comment_ca_marche », l'ancien nom, devient « engagements »", () => {
    expect(sections([{ type: "comment_ca_marche", textes: { titre_fr: "Comment ça marche" } }])).toEqual([{ type: "engagements", textes: { titre_fr: "Comment ça marche" } }]);
    expect(sections([{ type: "engagements" }])).toEqual([{ type: "engagements", textes: {} }]);
  });

  test("les sections du Studio : services (image et lien), contact (image), étapes, texte", () => {
    expect(sections([
      { type: "services", image: { chemin: "m/s.jpg" }, lien: "/contact" },
      { type: "contact", image: { chemin: "m/c.jpg" }, lien: "/ignore" },
      { type: "etapes", textes: { e1_titre_fr: "Écouter" } },
      { type: "texte" },
    ])).toEqual([
      { type: "services", textes: {}, image: { chemin: "m/s.jpg", detouree: false }, lien: "/contact" },
      { type: "contact", textes: {}, image: { chemin: "m/c.jpg", detouree: false } },
      { type: "etapes", textes: { e1_titre_fr: "Écouter" } },
      { type: "texte", textes: {} },
    ]);
    expect(sections([{ type: "services" }, { type: "contact" }])).toEqual([{ type: "services", textes: {} }, { type: "contact", textes: {} }]);
  });
});

describe("texte : le texte d'une section dans la langue voulue", () => {
  const textes = { titre_fr: "Nos valises ?", titre_ar: "حقائبنا ؟", accroche_ar: "مرحبا", vide_fr: "" };

  test("en français, la typographie française est appliquée", () => {
    expect(texte(textes, "titre")).toBe(`Nos valises${FINE}?`);
  });

  test("en arabe, le texte arabe tel quel (pas d'espace fine)", () => {
    expect(texte(textes, "titre", "", "ar")).toBe("حقائبنا ؟");
  });

  test("repli sur l'autre langue, puis sur le défaut fourni", () => {
    expect(texte(textes, "accroche")).toBe("مرحبا");
    expect(texte({ titre_fr: "Valises" }, "titre", "", "ar")).toBe("Valises");
    expect(texte(textes, "absent", "Par défaut : oui")).toBe(`Par défaut${FINE}: oui`);
    expect(texte(textes, "absent")).toBe("");
  });

  test("un texte vide compte comme absent", () => {
    expect(texte(textes, "vide", "Repli")).toBe("Repli");
  });
});

describe("elementsNumerotes : les services et les étapes du Studio", () => {
  test("ceux qui ont un titre, dans l'ordre, avec leur rang d'origine et leur texte", () => {
    const t = { s1_titre_fr: "Conseil", s1_texte_fr: "On vous écoute.", s3_titre_fr: "Pose", s2_texte_fr: "Sans titre : ignoré" };
    expect(elementsNumerotes(t, "s", 6)).toEqual([
      { n: 1, titre: "Conseil", texte: "On vous écoute." },
      { n: 3, titre: "Pose", texte: "" },
    ]);
  });

  test("au-delà du maximum, rien n'est lu", () => {
    expect(elementsNumerotes({ e6_titre_fr: "Sixième" }, "e", 5)).toEqual([]);
    expect(elementsNumerotes({ e5_titre_fr: "Cinquième" }, "e", 5)).toEqual([{ n: 5, titre: "Cinquième", texte: "" }]);
  });

  test("les préfixes ne se mélangent pas (services « s », étapes « e »)", () => {
    expect(elementsNumerotes({ s1_titre_fr: "Service" }, "e", 5)).toEqual([]);
  });
});

describe("cheminDePartage : la photo d'un lien partagé", () => {
  const theme = (s: Section[]) => ({ ...themeDeLaBoutique(null), sections: s }) as Theme;

  test("la première photo de l'accueil, l'ouverture d'ordinaire", () => {
    expect(cheminDePartage(theme([
      { type: "rayons", textes: {} },
      { type: "hero", textes: {}, image: { chemin: "m/hero.jpg" } },
      { type: "editorial", textes: {}, image: { chemin: "m/edito.jpg" } },
    ]))).toBe("m/hero.jpg");
  });

  test("une section image sans photo est sautée", () => {
    expect(cheminDePartage(theme([{ type: "hero", textes: {} }, { type: "editorial", textes: {}, image: { chemin: "m/e.jpg" } }]))).toBe("m/e.jpg");
  });

  test("aucune photo : null", () => {
    expect(cheminDePartage(themeDeLaBoutique(null))).toBeNull();
  });
});

describe("feuilleDuTheme : la feuille de variables du layout", () => {
  test("l'éditorial par défaut : toutes ses variables, dans l'ordre, et les polices arabes sous [dir=rtl]", () => {
    const f = feuilleDuTheme(themeDeLaBoutique(null), url);
    expect(f.startsWith(":root{--theme-fond:#FAF8F5;--theme-surface:#FFFFFF;--theme-surface-2:#F2EEE8;")).toBe(true);
    expect(f).toContain("--theme-radius-net:0px;--theme-radius-doux:0px;--theme-radius-carte:0px;--theme-radius-bloc:0px;--theme-radius-arc:0px");
    expect(f).toContain(`--theme-font-display:${pilePolice("instrument-serif")}`);
    expect(f).toContain(`--theme-font-texte:${pilePolice("instrument-sans")}`);
    expect(f).toContain("--theme-ratio-carte:4 / 5");
    expect(f).toContain("color-scheme:only light");
    expect(f).toContain('[dir="rtl"]{--theme-font-display:var(--font-reem-kufi)');
    expect(f).toContain("--theme-font-texte:var(--font-plex-arabic)");
    expect(f).not.toContain("--theme-logo");
  });

  test("chaque jeton devient une variable à tirets (surface_2 → --theme-surface-2)", () => {
    const f = feuilleDuTheme(themeDeLaBoutique(null), url);
    for (const j of JETONS_COULEUR) expect(f).toContain(`--theme-${j.replace("_", "-")}:#`);
    expect(f).not.toMatch(/--theme-[a-z]+_/);
  });

  test("éditorial : bouton à l'encre, texte du bouton sur le fond (contraste suffisant)", () => {
    const f = feuilleDuTheme(themeDeLaBoutique(null), url);
    expect(f).toContain("--theme-bouton:#141414;--theme-sur-bouton:#FAF8F5;--theme-bouton-trait:#141414;--theme-sur-accent:#FFFFFF");
  });

  test("technique : bouton jaune, texte encre dessus ; au trait, l'encre (le jaune ne se lit pas sur le fond)", () => {
    const f = feuilleDuTheme(themeDeLaBoutique({ code: "technique" }), url);
    expect(f).toContain("--theme-bouton:#FFB800;--theme-sur-bouton:#111214;--theme-bouton-trait:#111214;--theme-sur-accent:#000000");
    expect(f).toContain("--theme-ratio-carte:1 / 1");
  });

  test("mode sombre : « only dark » (Chrome n'inverse plus la palette)", () => {
    expect(feuilleDuTheme(themeDeLaBoutique({ style: { mode: "sombre" } }), url)).toContain("color-scheme:only dark");
  });

  test("le logo et le monogramme : leur adresse construite par la fonction donnée, et le rapport du logo", () => {
    const f = feuilleDuTheme(themeDeLaBoutique({ logo_chemin: "maymar/logo.svg", logo_ratio: 4, monogramme_chemin: "maymar/m.svg" }), url);
    expect(f).toContain('--theme-logo:url("https://fichiers.skanecom.tn/maymar/logo.svg");--theme-logo-ratio:4');
    expect(f).toContain('--theme-monogramme:url("https://fichiers.skanecom.tn/maymar/m.svg")');
  });

  test("une couleur douteuse n'atteint jamais la feuille", () => {
    const f = feuilleDuTheme(themeDeLaBoutique({ couleurs: { fond: "#000;}</style><script>" } }), url);
    expect(f).not.toContain("<script>");
    expect(f).toContain("--theme-fond:#FAF8F5");
  });

  test("les polices choisies sont écrites avec leur pile", () => {
    const f = feuilleDuTheme(themeDeLaBoutique({ polices: { titres: "bodoni-moda", texte: "dm-sans" } }), url);
    expect(f).toContain(`--theme-font-display:${pilePolice("bodoni-moda")}`);
    expect(f).toContain(`--theme-font-texte:${pilePolice("dm-sans")}`);
  });

  test("le format des photos des cartes suit le réglage", () => {
    for (const photos of REGLAGES_STYLE.photos) {
      const style: Partial<Style> = { photos };
      expect(feuilleDuTheme(themeDeLaBoutique({ style }), url)).toContain(`--theme-ratio-carte:${RATIOS_PHOTO[photos]}`);
    }
  });
});
