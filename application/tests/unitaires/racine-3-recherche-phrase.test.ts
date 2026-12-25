import { describe, expect, test } from "bun:test";
import { budgetSeul, coffretAOffrir, comprendre, occasionDe, parleDePrix, porteLeMot, prixIncertain, neDitQueLesSoldes, motsUtiles, neNommeRien, nomme, normalise, type ContexteRecherche } from "@/lib/recherche-phrase";

/* « valise cabine noire à moins de 200 dinars » devient : le rayon Valises,
   la taille Cabine 55 cm, la couleur Noir, au plus 200 TND. Ne se comprend
   que ce que la boutique a : ses rayons, les valeurs de ses déclinaisons. */

const boutique: ContexteRecherche = {
  rayons: [
    { slug: "valises", nom: "Valises" },
    { slug: "sacs-a-dos", nom: "Sacs à dos" },
    { slug: "linge", nom: "Linge de maison" },
  ],
  axes: [
    { cle: "taille", nom: "Taille", valeurs: ["Cabine 55 cm", "Soute M", "Soute L"] },
    { cle: "couleur", nom: "Couleur", valeurs: ["Noir", "Bleu marine", "Gris", "Blanc"] },
  ],
};

describe("normalise — la phrase ramenée à sa plus simple écriture", () => {
  test("minuscules et sans accents", () => {
    expect(normalise("ÉCRU Été À Noël")).toBe("ecru ete a noel");
  });

  test("l'apostrophe typographique devient droite et détache le mot qui suit", () => {
    expect(normalise("L’été d'Aïcha")).toBe("l' ete d' aicha");
  });

  test("la ponctuation autre que , . ' - devient une espace, les espaces se resserrent", () => {
    expect(normalise("  valise !!  (cabine) ?? ")).toBe("valise cabine");
  });

  test("les chiffres, la virgule et le point des montants sont gardés", () => {
    expect(normalise("199,5 DT")).toBe("199,5 dt");
    expect(normalise("Sous-siège")).toBe("sous-siege");
  });

  test("une phrase vide reste vide", () => {
    expect(normalise("")).toBe("");
    expect(normalise("   ")).toBe("");
  });

  test("la virgule et le point collés à un mot sont de la ponctuation (« valise, noire. »)", () => {
    expect(normalise("Valise, noire.")).toBe("valise noire");
    expect(normalise("cabine,noire")).toBe("cabine noire");
    // Entre deux chiffres, ils restent : c'est un montant.
    expect(normalise("moins de 199,5. Noire")).toBe("moins de 199,5 noire");
    expect(normalise("199.5")).toBe("199.5");
  });
});

describe("comprendre — une phrase ponctuée", () => {
  test("« valise cabine, noire. » se comprend comme la même phrase sans ponctuation", () => {
    const c = comprendre("valise cabine, noire.", boutique)!;
    expect(c.rayon).toBe("valises");
    expect(c.options).toEqual({ taille: ["Cabine 55 cm"], couleur: ["Noir"] });
    expect(c.reste).toBe("");
    expect(comprendre("valise, cabine", boutique)!.rayon).toBe("valises");
  });

  test("le montant décimal suivi d'un point reste lu", () => {
    expect(comprendre("valise à moins de 199,5.", boutique)!.prixMax).toBe(199.5);
  });

  test("la virgule après un montant le termine : « moins de 200, 4 roues » ne lit pas 2004", () => {
    const ctx: ContexteRecherche = { ...boutique, axes: [...boutique.axes, { cle: "roues", nom: "Roues", valeurs: ["2 roues", "4 roues"] }] };
    const c = comprendre("valise moins de 200, 4 roues", ctx)!;
    expect(c.prixMax).toBe(200);
    expect(c.options).toEqual({ roues: ["4 roues"] });
    expect(c.morceaux).toContainEqual({ genre: "prix", libelle: "200 TND au plus" });
    expect(c.reste).toBe("");
    expect(comprendre("valise moins de 150, 55 cm", boutique)!.prixMax).toBe(150);
    expect(comprendre("entre 100 et 200, 4 roues", ctx)).toMatchObject({ prixMin: 100, prixMax: 200, options: { roues: ["4 roues"] } });
    expect(comprendre("valise <200, 4 roues", ctx)!.prixMax).toBe(200);
  });
});

describe("comprendre — la phrase type", () => {
  test("« valise cabine noire à moins de 200 dinars » : rayon, taille, couleur, plafond", () => {
    expect(comprendre("Valise cabine noire à moins de 200 dinars", boutique)).toEqual({
      rayon: "valises",
      options: { taille: ["Cabine 55 cm"], couleur: ["Noir"] },
      prixMin: null,
      prixMax: 200,
      enStock: false,
      promo: false,
      reste: "",
      morceaux: [
        { genre: "rayon", libelle: "Valises" },
        { genre: "prix", libelle: "200 TND au plus" },
        { genre: "option", libelle: "Taille Cabine 55 cm" },
        { genre: "option", libelle: "Couleur Noir" },
      ],
    });
  });

  test("une phrase dont rien n'est compris rend null (cherchée mot pour mot, comme avant)", () => {
    expect(comprendre("bonjour", boutique)).toBeNull();
    expect(comprendre("", boutique)).toBeNull();
    expect(comprendre("valise", { rayons: [], axes: [] })).toBeNull();
  });

  test("« soldes » : ce qui a un prix barré, avec ce que la phrase dit d'autre (clients N061)", () => {
    const c = comprendre("valises en soldes", boutique)!;
    expect([c.promo, c.rayon, c.reste]).toEqual([true, "valises", ""]);
    expect(comprendre("soldes d'hiver", boutique)).toMatchObject({ promo: true, reste: "" });
    expect(comprendre("Promo", boutique)!.morceaux).toEqual([{ genre: "promo", libelle: "En promotion" }]);
    // Le rayon « Soldes » de la boutique passe avant.
    expect(comprendre("soldes", { rayons: [{ slug: "soldes", nom: "Soldes" }], axes: [] })).toMatchObject({ promo: false, rayon: "soldes" });
    for (const p of ["soldes", "Soldes d'hiver", "vos promos"]) expect(neDitQueLesSoldes(p)).toBe(true);
    for (const p of ["valises en soldes", "hiver", ""]) expect(neDitQueLesSoldes(p)).toBe(false);
  });

  test("« tube pvc 32 » : une matière n'est pas la marque « Pvc Tunisie », et 32 se cherche (clients N060)", () => {
    const ctx = { rayons: [{ slug: "tubes", nom: "Tubes" }], axes: [{ cle: "marque", nom: "Marque", valeurs: ["Pvc Tunisie", "Bosch"] }] };
    expect(comprendre("tube pvc 32", ctx)).toMatchObject({ rayon: "tubes", options: {}, reste: "pvc 32" });
    expect(comprendre("tube pvc tunisie", ctx)!.options).toEqual({ marque: ["Pvc Tunisie"] });
    expect(comprendre("tube bosch", ctx)!.options).toEqual({ marque: ["Bosch"] });
  });

  test("les mots non compris restent, cherchés en texte ; les mots vides et les chiffres seuls tombent", () => {
    const c = comprendre("je cherche une valise noire rigide de 4 roues", boutique)!;
    expect(c.rayon).toBe("valises");
    expect(c.reste).toBe("rigide roues");
  });
});

describe("comprendre — les accords", () => {
  test("« noire », « noirs » et « Noir » se retrouvent", () => {
    for (const mot of ["noire", "noirs", "noires", "NOIR"]) {
      expect(comprendre(mot, boutique)!.options).toEqual({ couleur: ["Noir"] });
    }
  });

  test("« grises » et « Gris », « blanche » et « Blanc » se retrouvent", () => {
    expect(comprendre("grises", boutique)!.options).toEqual({ couleur: ["Gris"] });
    expect(comprendre("blanche", boutique)!.options).toEqual({ couleur: ["Blanc"] });
    expect(comprendre("blanches", boutique)!.options).toEqual({ couleur: ["Blanc"] });
  });

  test("le singulier trouve le rayon au pluriel : « valise » → Valises", () => {
    expect(comprendre("valise", boutique)!.rayon).toBe("valises");
  });

  test("un mot tronqué ne coche pas une valeur : « gri » ne coche pas Gris, « noi » ne coche pas Noix", () => {
    expect(comprendre("gri", boutique)).toBeNull();
    const ctx: ContexteRecherche = { rayons: [], axes: [{ cle: "couleur", nom: "Couleur", valeurs: ["Noir", "Noix", "Gris"] }] };
    expect(comprendre("noi", ctx)).toBeNull();
    expect(comprendre("noix", ctx)!.options).toEqual({ couleur: ["Noix"] });
    expect(comprendre("gris", ctx)!.options).toEqual({ couleur: ["Gris"] });
  });

  test("une valeur au féminin se retrouve par son masculin : « grand » → Grande, « huilé » → Huilée", () => {
    const ctx: ContexteRecherche = {
      rayons: [],
      axes: [
        { cle: "format", nom: "Format", valeurs: ["Petite", "Grande"] },
        { cle: "finition", nom: "Finition", valeurs: ["Huilée", "Vernie"] },
        { cle: "couleur", nom: "Couleur", valeurs: ["Noire", "Blanche"] },
      ],
    };
    expect(comprendre("grand", ctx)!.options).toEqual({ format: ["Grande"] });
    expect(comprendre("petites", ctx)!.options).toEqual({ format: ["Petite"] });
    expect(comprendre("plateau huilé", ctx)).toMatchObject({ options: { finition: ["Huilée"] }, reste: "plateau" });
    expect(comprendre("verni", ctx)!.options).toEqual({ finition: ["Vernie"] });
    expect(comprendre("noir", ctx)!.options).toEqual({ couleur: ["Noire"] });
    expect(comprendre("blanc", ctx)!.options).toEqual({ couleur: ["Blanche"] });
  });

  test("un mot tronqué ne trouve pas un rayon : « valis » ne donne pas Valises", () => {
    expect(comprendre("valis", boutique)).toBeNull();
    expect(comprendre("valises", boutique)!.rayon).toBe("valises");
    const ctx: ContexteRecherche = { rayons: [{ slug: "bijoux", nom: "Bijoux" }], axes: [] };
    expect(comprendre("bijou", ctx)!.rayon).toBe("bijoux");
  });
});

describe("comprendre — les rayons", () => {
  test("le nom entier d'un rayon de plusieurs mots : « linge de maison »", () => {
    const c = comprendre("linge de maison blanc", boutique)!;
    expect(c.rayon).toBe("linge");
    expect(c.options).toEqual({ couleur: ["Blanc"] });
    expect(c.morceaux[0]).toEqual({ genre: "rayon", libelle: "Linge de maison" });
  });

  test("le premier mot d'un rayon suffit s'il ne désigne que lui : « sac » → Sacs à dos", () => {
    expect(comprendre("sac bleu marine", boutique)!.rayon).toBe("sacs-a-dos");
  });

  test("un premier mot partagé par deux rayons ne choisit ni l'un ni l'autre", () => {
    const ctx: ContexteRecherche = {
      rayons: [
        { slug: "sacs-a-dos", nom: "Sacs à dos" },
        { slug: "sacs-voyage", nom: "Sacs de voyage" },
      ],
      axes: [],
    };
    expect(comprendre("sac", ctx)).toBeNull();
    expect(comprendre("sacs de voyage", ctx)!.rayon).toBe("sacs-voyage");
  });

  test("le nom le plus long l'emporte (« Linge de maison » avant « Linge »)", () => {
    const ctx: ContexteRecherche = {
      rayons: [
        { slug: "linge", nom: "Linge" },
        { slug: "linge-maison", nom: "Linge de maison" },
      ],
      axes: [],
    };
    expect(comprendre("linge de maison", ctx)!.rayon).toBe("linge-maison");
    expect(comprendre("linge", ctx)!.rayon).toBe("linge");
  });

  test("un seul rayon est retenu", () => {
    const c = comprendre("valise sac", boutique)!;
    expect(c.morceaux.filter((m) => m.genre === "rayon")).toHaveLength(1);
  });
});

describe("comprendre — les valeurs des déclinaisons", () => {
  test("la valeur entière de plusieurs mots : « bleu marine »", () => {
    expect(comprendre("bleu marine", boutique)!.options).toEqual({ couleur: ["Bleu marine"] });
  });

  test("le premier mot d'une valeur suffit s'il n'en désigne qu'une : « cabine » → Cabine 55 cm", () => {
    expect(comprendre("cabine", boutique)!.options).toEqual({ taille: ["Cabine 55 cm"] });
  });

  test("un premier mot partagé (« soute » : M et L) ne choisit rien ; la valeur entière, si", () => {
    expect(comprendre("soute", boutique)).toBeNull();
    expect(comprendre("soute m", boutique)!.options).toEqual({ taille: ["Soute M"] });
  });

  test("une valeur qui commence par un nombre ne se devine pas par ce nombre", () => {
    const ctx: ContexteRecherche = { rayons: [], axes: [{ cle: "capacite", nom: "Capacité", valeurs: ["40 L"] }] };
    expect(comprendre("40", ctx)).toBeNull();
    expect(comprendre("40 l", ctx)!.options).toEqual({ capacite: ["40 L"] });
  });

  test("plusieurs valeurs d'un même axe se cumulent", () => {
    expect(comprendre("noir ou gris", boutique)!.options).toEqual({ couleur: ["Noir", "Gris"] });
  });

  test("un mot déjà pris par le rayon n'est pas repris par une valeur", () => {
    const ctx: ContexteRecherche = { rayons: [{ slug: "noir", nom: "Noir" }], axes: [{ cle: "couleur", nom: "Couleur", valeurs: ["Noir"] }] };
    const c = comprendre("noir", ctx)!;
    expect(c.rayon).toBe("noir");
    expect(c.options).toEqual({});
  });
});

describe("comprendre — les prix", () => {
  const prix = (phrase: string) => {
    const c = comprendre(phrase, { rayons: [], axes: [] });
    return c && [c.prixMin, c.prixMax];
  };

  test("les plafonds : moins de, sous, max, maximum, pas plus de, jusqu'à, inférieur à", () => {
    for (const p of ["moins de 300", "sous 300", "max 300", "maximum 300", "pas plus de 300", "jusqu'à 300", "jusqu’à 300", "inférieur à 300"]) {
      expect(prix(p)).toEqual([null, 300]);
    }
  });

  test("les planchers : plus de, à partir de, au moins, minimum, supérieur à", () => {
    for (const p of ["plus de 50", "à partir de 50", "au moins 50", "min 50", "minimum 50", "supérieur à 50"]) {
      expect(prix(p)).toEqual([50, null]);
    }
  });

  test("une fourchette « entre … et … », dans n'importe quel ordre", () => {
    expect(prix("entre 100 et 300 dinars")).toEqual([100, 300]);
    expect(prix("entre 300 et 100")).toEqual([100, 300]);
  });

  test("un plancher et un plafond dans la même phrase font une fourchette", () => {
    expect(prix("plus de 100 et pas plus de 300 dt")).toEqual([100, 300]);
  });

  test("un plancher au-dessus du plafond est remis dans l'ordre", () => {
    expect(prix("plus de 300 et moins de 100")).toEqual([100, 300]);
  });

  test("les écritures du montant : 200dt, 200 tnd, 200 d, 1 200, 199,5", () => {
    expect(prix("moins de 200dt")).toEqual([null, 200]);
    expect(prix("moins de 200 tnd")).toEqual([null, 200]);
    expect(prix("moins de 200 d")).toEqual([null, 200]);
    expect(prix("moins de 1 200 dinars")).toEqual([null, 1200]);
    expect(prix("moins de 12 500 dt")).toEqual([null, 12500]);
    // Au millime : un article à 200 n'est pas « à moins de 199,5 ».
    expect(prix("moins de 199,5")).toEqual([null, 199.5]);
    expect(prix("moins de 49,900 dt")).toEqual([null, 49.9]);
  });

  test("le morceau affiché dit la borne : « 200 TND au plus », « 50 TND au moins », « 100 à 300 TND »", () => {
    expect(comprendre("moins de 200", boutique)!.morceaux).toEqual([{ genre: "prix", libelle: "200 TND au plus" }]);
    expect(comprendre("plus de 50", boutique)!.morceaux).toEqual([{ genre: "prix", libelle: "50 TND au moins" }]);
    expect(comprendre("entre 100 et 300", boutique)!.morceaux).toEqual([{ genre: "prix", libelle: "100 à 300 TND" }]);
  });

  test("le montant compris ne reste pas dans le texte cherché", () => {
    expect(comprendre("valise rigide moins de 200 dinars", boutique)!.reste).toBe("rigide");
  });

  test("les formes voisines que l'on tape : dessous, budget, après le montant, la devise seule (clients N075)", () => {
    for (const p of ["en dessous de 50", "au-dessous de 50 dt", "moins que 50", "budget 50", "budget de 50 dinars", "50 max", "50 dt maximum", "50 dinars ou moins", "50 dt au plus", "50 dinars", "maxi 50", "- de 50"]) {
      expect([p, prix(p)]).toEqual([p, [null, 50]]);
    }
    for (const p of ["au-dessus de 100", "dès 100", "100 dt minimum", "100 dinars et plus", "100 ou plus", "mini 100"]) {
      expect([p, prix(p)]).toEqual([p, [100, null]]);
    }
    for (const p of ["de 50 à 100 dinars", "50 à 100 dt", "50-100 dt", "de 50 à 100", "50-100", "entre 50 dt et 100 dt"]) {
      expect([p, prix(p)]).toEqual([p, [50, 100]]);
    }
  });

  test("un montant écrit en lettres, là où un prix se dit (clients N082)", () => {
    for (const [p, attendu] of [
      ["moins de cinquante", [null, 50]], ["Moins de cinquante dinars", [null, 50]], ["cent vingt dinars", [null, 120]], ["jusqu'à mille deux cents", [null, 1200]],
      ["pas plus de quatre-vingts", [null, 80]], ["moins de quatre-vingt-dix-neuf", [null, 99]], ["moins de vingt et un", [null, 21]], ["à partir de deux cents", [200, null]],
      ["entre trente et soixante", [30, 60]], ["entre 30 et cent vingt dt", [30, 120]], ["moins de deux mille", [null, 2000]],
      ["cinquante max", [null, 50]], ["cinquante dinars maximum", [null, 50]], ["cent ou moins", [null, 100]], ["deux cents et plus", [200, null]],
      ["de trente à cinquante dinars", [30, 50]], ["trente à cinquante dinars", [30, 50]], ["moins de cinq dinars", [null, 5]],
    ] as const) expect([p, prix(p)]).toEqual([p, [...attendu]]);
    // Dans un nom, ou devant une unité, les mêmes mots ne sont pas un prix.
    for (const p of ["quatre roues", "Mille et une nuits", "jouet moins de deux ans", "valise neuf", "un tee-shirt à porter sous une veste", "gilet sous un manteau", "moins de deux"]) expect([p, parleDePrix(p)]).toEqual([p, false]);
  });

  test("« 50 », « cinquante » tout court : un budget, sauf trop petit ou accompagné", () => {
    for (const [p, lu] of [["50", "moins de 50"], [" cinquante ", "moins de 50"], ["120", "moins de 120"], ["5", null], ["neuf", null], ["50 cm", null], ["robe 50", null], ["2026-12", null], ["", null]] as const) expect([p, budgetSeul(p)]).toEqual([p, lu]);
  });

  test("« max » et « mini » sont aussi des noms, « 38-40 » une taille : ce prix-là se vérifie d'abord (lib/recherche.ts)", () => {
    for (const p of ["air max 90", "iphone 17 pro max 256", "ipad mini 7", "iphone 13 mini", "anker 737 max", "38-40", "1234-56"]) expect([p, prixIncertain(p)]).toEqual([p, true]);
    for (const p of ["max 90", "50 max", "robe moins de 90", "robe <90", "robe dès 90", "robe max 90 dt", "robe 90 dt max", "robe maximum 90", "robe 50-100 dt", "robe", "de 50 à 100 dinars"]) expect([p, prixIncertain(p)]).toEqual([p, false]);
  });

  test("un nombre suivi d'une unité n'est pas un prix : kilos, watts, centimètres, ans, pour cent", () => {
    for (const p of ["valise moins de 10 kg", "perceuse plus de 500 w", "moins de 55 cm", "jouet moins de 3 ans", "plus de 1 200 watts", "disjoncteur moins de 16 a",
      "entre 50 et 100 cm", "vis de 4 à 5", "tube 32", "perceuse 18 v max", "au moins 20 %", "moins de 50%"]) {
      expect([p, prix(p)?.slice(0, 2) ?? null]).toEqual([p, null]);
      expect(parleDePrix(p)).toBe(false);
    }
    expect(comprendre("valise moins de 10 kg", boutique)).toMatchObject({ rayon: "valises", prixMax: null });
    // La virgule sépare deux nombres : 200, puis 125 mm.
    expect(prix("meuleuse moins de 200, 125 mm")).toEqual([null, 200]);
  });

  test("le montant se lit comme les prix de la boutique", () => {
    expect(comprendre("moins de 49,9", boutique)!.morceaux[0].libelle).toBe("49,900 TND au plus");
    expect(comprendre("moins de 1200", boutique)!.morceaux[0].libelle.replace(/\s/g, " ")).toBe("1 200 TND au plus");
  });

  test("« pas cher » n'est pas un prix : ces mots sont simplement vides", () => {
    expect(comprendre("valise pas chère", boutique)).toMatchObject({ prixMin: null, prixMax: null, reste: "" });
  });

  test("les signes : « valise <200 » donne un plafond, « >50 » un plancher", () => {
    const c = comprendre("valise <200", boutique)!;
    expect(c.prixMax).toBe(200);
    expect(c.morceaux).toContainEqual({ genre: "prix", libelle: "200 TND au plus" });
    expect(c.reste).toBe("");
    for (const p of ["<300", "< 300", "<=300", "≤ 300"]) expect(prix(p)).toEqual([null, 300]);
    for (const p of [">50", "> 50", ">=50", "≥ 50"]) expect(prix(p)).toEqual([50, null]);
    expect(prix(">50 <300 dt")).toEqual([50, 300]);
  });

  test("un signe sans montant derrière n'est pas un prix", () => {
    expect(comprendre("valise < noire", boutique)).toMatchObject({ prixMin: null, prixMax: null, reste: "" });
  });
});

describe("comprendre — le stock", () => {
  test("« en stock », « disponible(s) », « dispo » : seulement ce qui est en stock", () => {
    for (const p of ["valise en stock", "valises disponibles", "valise disponible", "valise dispo"]) {
      const c = comprendre(p, boutique)!;
      expect(c.enStock).toBe(true);
      expect(c.morceaux).toContainEqual({ genre: "stock", libelle: "En stock" });
      expect(c.reste).toBe("");
    }
  });

  test("le stock seul suffit à comprendre la phrase", () => {
    expect(comprendre("dispo", { rayons: [], axes: [] })).toMatchObject({ enStock: true, rayon: null, morceaux: [{ genre: "stock", libelle: "En stock" }] });
  });

  test("l'ordre des morceaux : le rayon d'abord, puis prix, stock, options", () => {
    const c = comprendre("sac à dos bleu marine dispo moins de 90 dt", boutique)!;
    expect(c.morceaux.map((m) => m.genre)).toEqual(["rayon", "prix", "stock", "option"]);
  });
});

describe("neNommeRien — une question sans rien à chercher", () => {
  test("des mots vides, de question, ou les deux", () => {
    for (const q of ["la", "l'", "comment la choisir", "Quel est le meilleur prix ?", "avez-vous"]) expect([q, neNommeRien(q)]).toEqual([q, true]);
  });
  test("un nom, un chiffre, une autre écriture : il y a quelque chose à chercher", () => {
    for (const q of ["comment choisir la valise", "taille 38", "حقيبة", ""]) expect([q, neNommeRien(q)]).toEqual([q, false]);
  });
});

describe("motsUtiles — ce qu'une question nomme", () => {
  test("les mots vides et les mots de question tombent, le reste garde sa forme", () => {
    expect(motsUtiles("comment choisir une valise cabine")).toBe("valise cabine");
    expect(motsUtiles("Je cherche un sac à dos, pas trop cher ?")).toBe("sac dos");
    expect(motsUtiles("avez-vous l'Étui rigide")).toBe("Étui rigide");
    expect(motsUtiles("quelle est la meilleure perceuse")).toBe("perceuse");
  });
  test("rien à retirer, ou rien qui reste : rien à essayer de plus", () => {
    expect(motsUtiles("valise cabine")).toBeNull();
    expect(motsUtiles("comment choisir ?")).toBeNull();
    expect(motsUtiles("")).toBeNull();
  });
});

describe("nomme — une pièce qui porte ce nom", () => {
  test("tous les mots cherchés sont dans le nom, au pluriel et sans accent aussi", () => {
    expect(nomme("Valise cabine business", "valise cabine")).toBe(true);
    expect(nomme("Valise cabine business", "Valises cabine")).toBe(true);
    expect(nomme("Étui à lunettes", "etui lunette")).toBe(true);
  });
  test("un mot absent, ou rien de cherché : non", () => {
    expect(nomme("Valise rigide ABS", "valise cabine")).toBe(false);
    expect(nomme("Valise rigide ABS", "")).toBe(false);
  });
});

describe("occasionDe — un cadeau, le ramadan, l'aïd (clients N075)", () => {
  const rayons = [
    { slug: "robes", nom: "Robes" }, { slug: "fete", nom: "Tenues de fête" }, { slug: "coffrets", nom: "Coffrets" },
    { slug: "electricite", nom: "Coffrets électriques" }, { slug: "offrir", nom: "Idées à offrir" },
  ];
  const noms = (phrase: string) => occasionDe(phrase)!.rayons(rayons).map((r) => r.slug);

  test("« cadeau » mène d'abord aux coffrets, « ramadan » aux tenues de fête ; jamais aux coffrets électriques", () => {
    expect(noms("cadeau")).toEqual(["coffrets", "offrir"]);
    expect(noms("Ramadan")).toEqual(["fete", "coffrets", "offrir"]);
    expect(noms("cadeau aïd")).toEqual(["coffrets", "offrir", "fete"]);
  });

  test("les mots qui l'entourent tombent, ce qu'elle dit d'autre reste", () => {
    expect(occasionDe("idée cadeau pour elle")).toMatchObject({ mots: ["cadeau"], reste: "" });
    expect(occasionDe("cadeau femme")).toMatchObject({ mots: ["cadeau"], reste: "femme" });
    expect(occasionDe("Aïd el-Kebir")).toMatchObject({ mots: ["aid"], nom: "aïd", reste: "" });
    expect(occasionDe("robe rouge")).toBeNull();
  });

  test("un coffret à offrir, pas un coffret d'embouts ; « aïd » entier, pas dans « plaid » ni « aide »", () => {
    expect(coffretAOffrir("Coffret découverte, trois parfums")).toBe(true);
    expect(coffretAOffrir("Coffret d'embouts de vissage 32 pièces")).toBe(false);
    expect(coffretAOffrir("Meuleuse, en coffret")).toBe(false);
    expect(porteLeMot("Tapis de l'Aïd", ["aid"])).toBe(true);
    expect(porteLeMot("Plaid en laine", ["aid"])).toBe(false);
  });
});
