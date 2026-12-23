import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { AvisProduit } from "@/lib/avis";
import type { Cadre } from "@/lib/boutique";
import type { Liste, Produit, Variante } from "@/lib/catalogue";
import { FILTRES_VIDES, type Filtres } from "@/lib/filtres";
import { urlFichier } from "@/lib/photos";
import {
  assistantsAutorises, attributDe, boutiqueLd, cheminDeclinaison, codeDeValidation, critereSeul, descriptionBoutique, echappeXml, filLd,
  fluxOuvert, fraisPour, gtinDe, idDeGroupe, indexable, type Ld, marqueDe, offreLd, pageFiltree, paginee, partageFiche, balisesProduit, produitLd, racineDe,
  ROBOTS_IA, scriptLd, seReference, SEUIL_PAGE_FILTREE, texteBrut, titreBoutique, validations,
} from "@/lib/seo";
import { themeDeLaBoutique } from "@/lib/theme";
import { mergeMetadata, renderMetadataToHtml } from "vinext/shims/metadata";

/* Le référencement : ce que la vitrine dit d'elle aux moteurs et aux
   assistants. Règle du module : rien d'inventé — une information que la
   boutique n'a pas réglée n'est pas écrite. Montants en millimes, prix
   schema.org en dinars à trois décimales. */

const FINE = "\u202f";
const envAvant = process.env.NEXT_PUBLIC_SANS_INDEX;
afterAll(() => {
  if (envAvant === undefined) delete process.env.NEXT_PUBLIC_SANS_INDEX;
  else process.env.NEXT_PUBLIC_SANS_INDEX = envAvant;
});
beforeEach(() => {
  delete process.env.NEXT_PUBLIC_SANS_INDEX;
});

/* ---- Une boutique, un produit, une liste ------------------------------------ */

type Surcharge = Omit<Partial<Cadre>, "boutique"> & { boutique?: Partial<Cadre["boutique"]>; textes?: Record<string, string>; logo?: string };
function cadre(s: Surcharge = {}): Cadre {
  const { boutique, textes, logo, ...reste } = s;
  return {
    boutique: { id: "b1", slug: "maymar", nom: "Maymar", langue_defaut: "fr", langues_actives: ["fr"], devise: "TND", hote_principal: "maymar.tn", nb_produits: 40, ...boutique },
    reglages: {},
    theme: themeDeLaBoutique({ textes: textes ?? {}, ...(logo ? { logo_chemin: logo } : {}) }),
    apercu: false,
    demonstration: false,
    siteVitrine: false,
    prixMasques: false,
    livraison: { frais: null, delai: null, delaiJours: null, cod: true, rappel: true },
    fraisMillimes: 7000,
    seuilGratuiteMillimes: null,
    reseaux: [],
    telephone: null,
    whatsapp: null,
    email: null,
    retrait: null,
    magasins: [],
    ...reste,
  } as unknown as Cadre;
}

const variante = (v: Partial<Variante> = {}): Variante => ({
  id: "v1", sku: "VAL-55-NOIR", options: {}, prix_millimes: 189000, prix_barre_millimes: null, stock: 4, faible: false,
  poids_grammes: 2100, image_chemin: null, ...v,
});

const produit = (p: Partial<Produit> = {}): Produit => ({
  id: "p1", slug: "valise-cabine-55", nom_fr: "Valise cabine 55 cm", nom_ar: null,
  description_fr: "## Points forts\n- **Légère** : 2,1 kg\n- Roues 360°", description_ar: null,
  marque: "Delsey", mis_en_avant: false, position: 1, created_at: "2026-11-01T10:00:00Z", meta_titre_fr: null, meta_description_fr: null,
  categorie: { id: "c1", parent_id: null, slug: "valises", nom_fr: "Valises", nom_ar: null },
  options: [], variantes: [variante()],
  images: [{ chemin: "maymar/valise-noire.jpg", variante_id: null, alt_fr: null, alt_ar: null }, { chemin: "maymar/valise-dos.jpg", variante_id: null, alt_fr: null, alt_ar: null }],
  caracteristiques: [], ...p,
});

const liste = (total: number, axes: Liste["facettes"]["axes"] = []): Liste => ({
  total, page: 1, par_page: 24, produits: [], facettes: { axes, options: {}, rayons: [], prix: null },
});

const filtres = (f: Partial<Filtres> = {}): Filtres => ({ ...FILTRES_VIDES, ...f });

const avisDe = (n: number, moyenne: number | null = 4.5): AvisProduit => ({
  total: n, moyenne, repartition: { 1: 0, 2: 0, 3: 0, 4: 0, 5: n },
  avis: Array.from({ length: n }, (_, i) => ({
    id: `a${i}`, note: 5, texte: i === 0 ? "Très bonne valise" : null, auteur: `Amel B${i}.`, variante_libelle: null,
    cree_le: `2026-11-0${(i % 9) + 1}T14:30:00+01:00`, reponse: null, repondu_le: null,
  })),
});

/* ---- L'adresse et l'indexation ---------------------------------------------- */

describe("racineDe : l'adresse publique de la boutique", () => {
  test("« maymar.tn » → https://maymar.tn, sans barre finale", () => {
    expect(racineDe(cadre())).toBe("https://maymar.tn");
  });

  test("sans domaine : null", () => {
    expect(racineDe(cadre({ boutique: { hote_principal: null } }))).toBeNull();
  });
});

describe("indexable : la boutique se référence-t-elle ?", () => {
  test("une vraie boutique sur son domaine : oui", () => {
    expect(indexable(cadre())).toBe(true);
  });

  test("jamais l'aperçu d'un brouillon", () => {
    expect(indexable(cadre({ apercu: true }))).toBe(false);
  });

  test("jamais une boutique de démonstration", () => {
    expect(indexable(cadre({ demonstration: true }))).toBe(false);
  });

  test("jamais sur une adresse workers.dev", () => {
    expect(indexable(cadre({ boutique: { hote_principal: "dar-alia.skanecom.workers.dev" } }))).toBe(false);
  });

  test("jamais sur un environnement d'essai entier (NEXT_PUBLIC_SANS_INDEX=1), même sous un vrai domaine", () => {
    process.env.NEXT_PUBLIC_SANS_INDEX = "1";
    expect(indexable(cadre())).toBe(false);
    process.env.NEXT_PUBLIC_SANS_INDEX = "0";
    expect(indexable(cadre())).toBe(true);
  });
});

describe("seReference : la même règle hors de toute page (la tâche IndexNow)", () => {
  test("une vraie boutique sur son domaine : oui", () => {
    expect(seReference({ hote: "maymar.tn", demonstration: false })).toBe(true);
  });

  test("jamais une démonstration, jamais workers.dev, jamais un environnement d'essai", () => {
    expect(seReference({ hote: "maymar.tn", demonstration: true })).toBe(false);
    expect(seReference({ hote: "dar-alia.exemple.workers.dev", demonstration: false })).toBe(false);
    process.env.NEXT_PUBLIC_SANS_INDEX = "1";
    expect(seReference({ hote: "maymar.tn", demonstration: false })).toBe(false);
  });
});

/* ---- Le titre et la description -------------------------------------------- */

describe("titreBoutique : le titre dans Google", () => {
  test("celui du commerçant (seo.titre) d'abord", () => {
    expect(titreBoutique(cadre({ reglages: { "seo.titre": "Maymar — valises à Tunis" }, textes: { seo_titre_fr: "Console" } }))).toBe("Maymar — valises à Tunis");
  });

  test("à défaut, celui de la marque (console), avec la typographie française", () => {
    expect(titreBoutique(cadre({ reglages: { "seo.titre": "" }, textes: { seo_titre_fr: "Maymar : bagages" } }))).toBe(`Maymar${FINE}: bagages`);
  });

  test("à défaut, le nom de la boutique", () => {
    expect(titreBoutique(cadre({ reglages: { "seo.titre": null } }))).toBe("Maymar");
  });
});

describe("descriptionBoutique : la description dans Google", () => {
  test("celle du commerçant, puis celle de la marque, puis le résumé", () => {
    expect(descriptionBoutique(cadre({ reglages: { "seo.description": "Valises Delsey." }, textes: { seo_description_fr: "x", resume_fr: "y" } }))).toBe("Valises Delsey.");
    expect(descriptionBoutique(cadre({ textes: { seo_description_fr: "Bagages de voyage.", resume_fr: "y" } }))).toBe("Bagages de voyage.");
    expect(descriptionBoutique(cadre({ textes: { resume_fr: "Le voyage, léger." } }))).toBe("Le voyage, léger.");
  });

  test("à défaut, une phrase composée avec le nom de la boutique", () => {
    expect(descriptionBoutique(cadre())).toBe("Maymar : stock réel, prix en dinars, paiement à la livraison partout en Tunisie.");
  });

  test("un site vitrine (pas de commande en ligne) sans description réglée ne promet ni livraison ni paiement", () => {
    const d = descriptionBoutique(cadre({ siteVitrine: true }));
    expect(d).toBe("Maymar : le catalogue en ligne. Pour commander, contactez la boutique.");
    expect(d).not.toContain("livraison");
  });

  test("une boutique sans paiement à la livraison (paiement.cod_actif = false) promet la livraison, pas le paiement à la livraison", () => {
    const d = descriptionBoutique(cadre({ livraison: { frais: null, delai: null, delaiJours: null, cod: false, rappel: true } }));
    expect(d).toBe("Maymar : stock réel, prix en dinars, livraison partout en Tunisie.");
    expect(d).not.toContain("paiement à la livraison");
  });
});

/* ---- Les listes filtrées devenues pages ------------------------------------- */

describe("critereSeul : une liste filtrée par un seul critère", () => {
  test("aucun filtre : pas de critère", () => {
    expect(critereSeul(filtres())).toBeNull();
  });

  test("une marque seule, première page, ordre par défaut : ce critère", () => {
    expect(critereSeul(filtres({ options: { marque: ["STANLEY"] } }))).toEqual({ cle: "marque", valeur: "STANLEY" });
  });

  test("un axe vide ne compte pas", () => {
    expect(critereSeul(filtres({ options: { marque: ["STANLEY"], couleur: [] } }))).toEqual({ cle: "marque", valeur: "STANLEY" });
  });

  test("deux valeurs, ou deux axes : pas de page", () => {
    expect(critereSeul(filtres({ options: { marque: ["STANLEY", "DEWALT"] } }))).toBeNull();
    expect(critereSeul(filtres({ options: { marque: ["STANLEY"], couleur: ["noir"] } }))).toBeNull();
  });

  test("« en stock », un prix (même 0), une autre page ou un autre tri : pas de page", () => {
    const options = { marque: ["STANLEY"] };
    expect(critereSeul(filtres({ options, enStock: true }))).toBeNull();
    expect(critereSeul(filtres({ options, minDinars: 0 }))).toBeNull();
    expect(critereSeul(filtres({ options, maxDinars: 500 }))).toBeNull();
    expect(critereSeul(filtres({ options, page: 2 }))).toBeNull();
    expect(critereSeul(filtres({ options, tri: "prix-asc" }))).toBeNull();
  });
});

describe("pageFiltree : la page d'une liste filtrée", () => {
  const couleur = { cle: "couleur", label_fr: "Couleur", label_ar: null };
  const puissance = { cle: "puissance", label_fr: "Puissance", label_ar: null, unite: "W", type: "nombre" as const };

  test("une marque dans un rayon : « Perceuses STANLEY », et sa description", () => {
    const p = pageFiltree(cadre({ boutique: { nom: "Comptoir" } }), filtres({ options: { marque: ["STANLEY"] } }), liste(7), "Perceuses", 30);
    expect(p).toEqual({
      titre: "Perceuses STANLEY",
      description: "Perceuses STANLEY chez Comptoir : 7 produits, stock réel. Prix en dinars, paiement à la livraison partout en Tunisie.",
    });
  });

  test("une marque sur tout le catalogue : le nom de la marque seul", () => {
    expect(pageFiltree(cadre(), filtres({ options: { marque: ["Delsey"] } }), liste(5), null, 40)?.titre).toBe("Delsey");
  });

  test("un autre critère dans un rayon : « Valises cabine — Noir »", () => {
    expect(pageFiltree(cadre(), filtres({ options: { couleur: ["Noir"] } }), liste(6, [couleur]), "Valises cabine", 20)?.titre).toBe("Valises cabine — Noir");
  });

  test("un autre critère sur tout le catalogue : « Couleur : Noir » ; sans axe connu, la valeur seule", () => {
    expect(pageFiltree(cadre(), filtres({ options: { couleur: ["Noir"] } }), liste(6, [couleur]), null, 20)?.titre).toBe("Couleur : Noir");
    expect(pageFiltree(cadre(), filtres({ options: { couleur: ["Noir"] } }), liste(6), null, 20)?.titre).toBe("Noir");
  });

  test("une valeur numérique s'écrit à la française, avec son unité (« 1 400 W »)", () => {
    expect(pageFiltree(cadre(), filtres({ options: { puissance: ["1400"] } }), liste(4, [puissance]), "Perceuses", 20)?.titre).toBe(`Perceuses — 1${FINE}400\u00a0W`);
  });

  test("sans paiement à la livraison, la description dit « livraison » seulement", () => {
    const c = cadre({ livraison: { frais: null, delai: null, delaiJours: null, cod: false, rappel: true } });
    expect(pageFiltree(c, filtres({ options: { marque: ["Delsey"] } }), liste(5), null, 40)?.description).toBe("Delsey chez Maymar : 5 produits, stock réel. Prix en dinars, livraison partout en Tunisie.");
  });

  test(`au seuil (${SEUIL_PAGE_FILTREE} produits) la page se référence ; en dessous, non`, () => {
    const f = filtres({ options: { marque: ["Delsey"] } });
    expect(pageFiltree(cadre(), f, liste(SEUIL_PAGE_FILTREE), null, 40)).not.toBeNull();
    expect(pageFiltree(cadre(), f, liste(SEUIL_PAGE_FILTREE - 1), null, 40)).toBeNull();
  });

  test("un filtre qui ne retire rien (autant que le corpus) n'est pas une page", () => {
    const f = filtres({ options: { marque: ["Delsey"] } });
    expect(pageFiltree(cadre(), f, liste(12), null, 12)).toBeNull();
    expect(pageFiltree(cadre(), f, liste(12), null, 13)).not.toBeNull();
  });

  test("réglage coupé (seo.pages_filtres = non), site vitrine, ou plusieurs critères : pas de page", () => {
    const f = filtres({ options: { marque: ["Delsey"] } });
    // Les deux valeurs du choix, sur la même liste : « auto » (le défaut) la référence, « non » pas.
    expect(pageFiltree(cadre({ reglages: { "seo.pages_filtres": "auto" } }), f, liste(8), null, 40)).not.toBeNull();
    expect(pageFiltree(cadre({ reglages: { "seo.pages_filtres": "non" } }), f, liste(8), null, 40)).toBeNull();
    expect(pageFiltree(cadre({ siteVitrine: true }), f, liste(8), null, 40)).toBeNull();
    expect(pageFiltree(cadre(), filtres({ options: { marque: ["Delsey", "Samsonite"] } }), liste(8), null, 40)).toBeNull();
  });
});

describe("paginee : les pages 2 et suivantes d'une liste", () => {
  const premiere = { titre: "Valises", description: "Valises chez Maymar. Prix en dinars, paiement à la livraison partout en Tunisie." };

  test("la première page ne change pas", () => {
    expect(paginee(premiere, 1)).toBe(premiere);
  });

  test("page 2 : « — page 2 » au titre et à la description (le point final cède la place)", () => {
    expect(paginee(premiere, 2)).toEqual({
      titre: "Valises — page 2",
      description: "Valises chez Maymar. Prix en dinars, paiement à la livraison partout en Tunisie — page 2",
    });
  });

  test("chaque page de la liste a son titre et sa description à elle", () => {
    const pages = [1, 2, 3, 12].map((n) => paginee(premiere, n));
    expect(new Set(pages.map((p) => p.titre)).size).toBe(4);
    expect(new Set(pages.map((p) => p.description)).size).toBe(4);
    expect(pages[3].titre).toBe("Valises — page 12");
  });

  test("une page de marque garde son titre (« Perceuses STANLEY — page 2 »)", () => {
    const page = pageFiltree(cadre({ boutique: { nom: "Comptoir" } }), filtres({ options: { marque: ["STANLEY"] } }), liste(30), "Perceuses", 60)!;
    expect(paginee(page, 2).titre).toBe("Perceuses STANLEY — page 2");
    expect(paginee(page, 2).description).toBe("Perceuses STANLEY chez Comptoir : 30 produits, stock réel. Prix en dinars, paiement à la livraison partout en Tunisie — page 2");
  });
});

/* ---- Validation de propriété, marque, flux, robots -------------------------- */

describe("codeDeValidation : le code collé depuis Google ou Bing", () => {
  test("la balise entière est acceptée : on en garde le contenu", () => {
    expect(codeDeValidation('<meta name="google-site-verification" content="AbC-123_xyz" />')).toBe("AbC-123_xyz");
    expect(codeDeValidation("<meta name='msvalidate.01' content='0F1E2D3C' />")).toBe("0F1E2D3C");
    expect(codeDeValidation('<meta CONTENT = "  abc  " name="x">')).toBe("abc");
  });

  test("le code seul est gardé, sans ses espaces", () => {
    expect(codeDeValidation("  AbC-123  ")).toBe("AbC-123");
    expect(codeDeValidation("")).toBe("");
  });
});

describe("validations : les balises de validation de propriété", () => {
  test("aucune réglée : rien", () => {
    expect(validations(cadre())).toBeUndefined();
    expect(validations(cadre({ reglages: { "seo.google_verification": "", "seo.bing_verification": null } }))).toBeUndefined();
  });

  test("Google seul, Bing seul (msvalidate.01), ou les deux", () => {
    expect(validations(cadre({ reglages: { "seo.google_verification": "g1" } }))).toEqual({ google: "g1" });
    expect(validations(cadre({ reglages: { "seo.bing_verification": "b1" } }))).toEqual({ other: { "msvalidate.01": "b1" } });
    expect(validations(cadre({ reglages: { "seo.google_verification": "g1", "seo.bing_verification": "b1" } }))).toEqual({ google: "g1", other: { "msvalidate.01": "b1" } });
  });
});

describe("marqueDe : la marque d'un produit", () => {
  test("la sienne, sans espaces autour", () => {
    expect(marqueDe(cadre({ reglages: { "seo.marque_boutique": "Maymar" } }), "  Delsey ")).toBe("Delsey");
  });

  test("à défaut, celle de la boutique quand elle vend sa propre marque", () => {
    const c = cadre({ reglages: { "seo.marque_boutique": "Maymar" } });
    expect(marqueDe(c, null)).toBe("Maymar");
    expect(marqueDe(c, undefined)).toBe("Maymar");
    expect(marqueDe(c, "   ")).toBe("Maymar");
  });

  test("aucune dite : null (rien d'inventé)", () => {
    expect(marqueDe(cadre(), null)).toBeNull();
    expect(marqueDe(cadre(), "")).toBeNull();
  });
});

describe("attributDe : la propriété Google d'un axe de déclinaison ou d'une ligne de fiche technique", () => {
  test("couleur, coloris, teinte → color ; taille, pointure → size ; matière, composition → material ; motif, imprimé → pattern", () => {
    expect(["couleur", "coloris", "teinte"].map((c) => attributDe(c, ""))).toEqual(["color", "color", "color"]);
    expect(["taille", "pointure"].map((c) => attributDe(c, ""))).toEqual(["size", "size"]);
    expect([attributDe("", "Matière"), attributDe("", "Matériau"), attributDe("", "Composition")]).toEqual(["material", "material", "material"]);
    expect([attributDe("motif", ""), attributDe("", "Imprimé")]).toEqual(["pattern", "pattern"]);
  });

  test("par la clé ou par le libellé, accents et majuscules ôtés", () => {
    expect(attributDe("teinte_principale", "Teinte")).toBe("color");
    expect(attributDe("x", "Pointure EU")).toBe("size");
  });

  test("les autres axes (stockage, contenance, version, puissance) n'ont pas de propriété : null", () => {
    expect(["stockage", "contenance", "version", "puissance"].map((c) => attributDe(c, c))).toEqual([null, null, null, null]);
  });
});

describe("idDeGroupe et cheminDeclinaison : le groupe et ses déclinaisons", () => {
  test("l'identifiant du groupe : l'adresse de la fiche, 50 caractères au plus (le même dans le flux)", () => {
    expect(idDeGroupe("valise-cabine-55")).toBe("valise-cabine-55");
    expect(idDeGroupe("x".repeat(80))).toHaveLength(50);
  });

  test("l'adresse qui ouvre une déclinaison : ?declinaison=<id>, encodée", () => {
    expect(cheminDeclinaison("valise-cabine-55", "0b5e-v1")).toBe("/produit/valise-cabine-55?declinaison=0b5e-v1");
    expect(cheminDeclinaison("x", "a b&c")).toBe("/produit/x?declinaison=a%20b%26c");
  });
});

describe("fluxOuvert et assistantsAutorises", () => {
  test("le flux Google est publié seulement si le réglage vaut vrai (pas « true » en texte) et hors prix masqués", () => {
    expect(fluxOuvert(cadre({ reglages: { "seo.flux_google": true } }))).toBe(true);
    expect(fluxOuvert(cadre({ reglages: { "seo.flux_google": "true" } }))).toBe(false);
    expect(fluxOuvert(cadre())).toBe(false);
    expect(fluxOuvert(cadre({ reglages: { "seo.flux_google": true }, prixMasques: true }))).toBe(false);
  });

  test("les robots des assistants sont bienvenus par défaut ; refusés seulement sur « refuser »", () => {
    expect(assistantsAutorises(cadre())).toBe(true);
    expect(assistantsAutorises(cadre({ reglages: { "seo.robots_ia": "autoriser" } }))).toBe(true);
    expect(assistantsAutorises(cadre({ reglages: { "seo.robots_ia": "refuser" } }))).toBe(false);
  });

  test("la liste des robots d'assistants : sans doublon, avec ceux d'OpenAI, d'Anthropic et de Google", () => {
    expect(new Set(ROBOTS_IA).size).toBe(ROBOTS_IA.length);
    for (const r of ["GPTBot", "ClaudeBot", "Google-Extended", "PerplexityBot", "CCBot"]) expect(ROBOTS_IA).toContain(r);
  });
});

/* ---- Le texte pour XML et pour les moteurs ---------------------------------- */

describe("echappeXml : du texte sûr dans le flux et le plan du site", () => {
  test("les cinq caractères réservés sont échappés, l'esperluette d'abord", () => {
    expect(echappeXml(`Valise "Cabine" <55> & sac d'été`)).toBe("Valise &quot;Cabine&quot; &lt;55&gt; &amp; sac d&apos;été");
  });

  test("les caractères de commande refusés par XML sont retirés ; tabulation et sauts de ligne gardés", () => {
    expect(echappeXml("a\u0000b\u0008c\u000Bd\u000Ce\u001Ff\tg\nh\ri")).toBe("abcdef\tg\nh\ri");
  });

  test("les accents et l'arabe passent tels quels", () => {
    expect(echappeXml("Été à Sfax — حقيبة")).toBe("Été à Sfax — حقيبة");
  });
});

describe("texteBrut : une description sans sa mise en forme", () => {
  test("vide, null ou absent : texte vide", () => {
    expect(texteBrut(null)).toBe("");
    expect(texteBrut(undefined)).toBe("");
    expect(texteBrut("")).toBe("");
  });

  test("intertitres, puces, gras et liens sont ôtés ; les lignes vides répétées n'en font qu'une", () => {
    expect(texteBrut("## Titre\r\n\r\n\r\n- puce  un\n* puce deux\n• trois\n**gras** et [lien](https://maymar.tn) fin")).toBe("Titre\npuce un\npuce deux\ntrois\ngras et lien fin");
  });

  test("les espaces et tabulations répétées n'en font qu'une, et les bords sont nettoyés", () => {
    expect(texteBrut("  Valise \t\t cabine   légère  ")).toBe("Valise cabine légère");
  });

  test("tronquée à la longueur voulue, à la fin d'un mot, avec « … »", () => {
    expect(texteBrut("un deux trois quatre", 10)).toBe("un deux…");
    expect(texteBrut("un deux trois quatre", 10).length).toBeLessThanOrEqual(10);
  });

  test("un texte de la longueur exacte n'est pas tronqué", () => {
    expect(texteBrut("abcdefghij", 10)).toBe("abcdefghij");
  });

  test("un seul mot trop long est coupé net, « … » compris dans la longueur", () => {
    expect(texteBrut("abcdefghijkl", 5)).toBe("abcd…");
  });

  test("5000 signes par défaut", () => {
    const long = "mot ".repeat(2000);
    const r = texteBrut(long);
    expect(r.length).toBeLessThanOrEqual(5000);
    expect(r.endsWith("mot…")).toBe(true);
  });
});

/* ---- La livraison, les codes-barres, les offres ----------------------------- */

describe("fraisPour : la livraison d'un panier, au tarif fixe", () => {
  test("tarif fixe sans seuil : les frais", () => {
    expect(fraisPour(cadre({ fraisMillimes: 7000 }), 189000)).toBe(7000);
  });

  test("à partir du seuil de gratuité, 0 ; en dessous, les frais", () => {
    const c = cadre({ fraisMillimes: 7000, seuilGratuiteMillimes: 200000 });
    expect(fraisPour(c, 200000)).toBe(0);
    expect(fraisPour(c, 250000)).toBe(0);
    expect(fraisPour(c, 199999)).toBe(7000);
  });

  test("tarif par zone, ou site vitrine : pas de montant à annoncer", () => {
    expect(fraisPour(cadre({ fraisMillimes: null }), 189000)).toBeNull();
    expect(fraisPour(cadre({ siteVitrine: true }), 189000)).toBeNull();
  });

  test("livraison offerte (frais à 0) : 0", () => {
    expect(fraisPour(cadre({ fraisMillimes: 0 }), 1000)).toBe(0);
  });
});

describe("gtinDe : un code-barres qui est un vrai GTIN", () => {
  test("EAN-13, EAN-8, UPC-12 et GTIN-14 à la clé juste sont gardés", () => {
    expect(gtinDe("4006381333931")).toBe("4006381333931");
    expect(gtinDe("96385074")).toBe("96385074");
    expect(gtinDe("036000291452")).toBe("036000291452");
    expect(gtinDe("10012345678902")).toBe("10012345678902");
  });

  test("une clé de contrôle fausse : null", () => {
    expect(gtinDe("4006381333932")).toBeNull();
    expect(gtinDe("10012345678901")).toBeNull();
  });

  test("une longueur qui n'est pas celle d'un GTIN, ou des lettres : null", () => {
    expect(gtinDe("123456789")).toBeNull();
    expect(gtinDe("40063813339311")).toBeNull();
    expect(gtinDe("400638133393A")).toBeNull();
    expect(gtinDe("4006 3813 3393 1")).toBeNull();
  });

  test("les espaces autour sont ôtés ; vide, null ou absent : null", () => {
    expect(gtinDe(" 4006381333931 ")).toBe("4006381333931");
    expect(gtinDe("")).toBeNull();
    expect(gtinDe(null)).toBeNull();
    expect(gtinDe(undefined)).toBeNull();
  });
});

describe("offreLd : l'offre d'une déclinaison", () => {
  test("189000 millimes s'écrivent « 189.000 » en TND, neuve, vendue par la boutique, à son adresse", () => {
    const o = offreLd(cadre(), variante(), "/produit/valise-cabine-55");
    expect(o).toMatchObject({
      "@type": "Offer", sku: "VAL-55-NOIR", url: "https://maymar.tn/produit/valise-cabine-55", price: "189.000", priceCurrency: "TND",
      itemCondition: "https://schema.org/NewCondition", availability: "https://schema.org/InStock",
      seller: { "@type": "Organization", name: "Maymar" },
    });
  });

  test("les millimes ne sont jamais arrondis (1 249 999 millimes → « 1249.999 »)", () => {
    expect(offreLd(cadre(), variante({ prix_millimes: 1249999 }), "/p").price).toBe("1249.999");
    expect(offreLd(cadre(), variante({ prix_millimes: 500 }), "/p").price).toBe("0.500");
  });

  test("sans domaine, pas d'adresse", () => {
    expect(offreLd(cadre({ boutique: { hote_principal: null } }), variante(), "/p")).not.toHaveProperty("url");
  });

  test("en stock dès que le stock couvre la quantité minimale ; épuisé sinon", () => {
    expect(offreLd(cadre(), variante({ stock: 0 }), "/p").availability).toBe("https://schema.org/OutOfStock");
    expect(offreLd(cadre(), variante({ stock: 1 }), "/p").availability).toBe("https://schema.org/InStock");
    expect(offreLd(cadre(), variante({ stock: 5, quantite_min: 6 }), "/p").availability).toBe("https://schema.org/OutOfStock");
    expect(offreLd(cadre(), variante({ stock: 6, quantite_min: 6 }), "/p").availability).toBe("https://schema.org/InStock");
    expect(offreLd(cadre(), variante({ stock: 0, quantite_min: 0 }), "/p").availability).toBe("https://schema.org/OutOfStock");
  });

  test("la livraison au tarif fixe : son prix en dinars, vers la Tunisie", () => {
    expect(offreLd(cadre({ fraisMillimes: 7000 }), variante(), "/p").shippingDetails).toEqual({
      "@type": "OfferShippingDetails",
      shippingDestination: { "@type": "DefinedRegion", addressCountry: "TN" },
      shippingRate: { "@type": "MonetaryAmount", value: "7.000", currency: "TND" },
    });
  });

  test("au-delà du seuil de gratuité, la livraison est annoncée à « 0.000 »", () => {
    const o = offreLd(cadre({ fraisMillimes: 7000, seuilGratuiteMillimes: 150000 }), variante({ prix_millimes: 189000 }), "/p");
    expect((o.shippingDetails as { shippingRate: { value: string } }).shippingRate.value).toBe("0.000");
  });

  test("le délai des zones s'ajoute en jours ; au tarif par zone, le délai seul", () => {
    const livraison = { frais: null, delai: "2 à 4 jours", delaiJours: { min: 2, max: 4 }, cod: true, rappel: true };
    const o = offreLd(cadre({ fraisMillimes: null, livraison }), variante(), "/p");
    expect(o.shippingDetails).toEqual({
      "@type": "OfferShippingDetails",
      shippingDestination: { "@type": "DefinedRegion", addressCountry: "TN" },
      deliveryTime: { "@type": "ShippingDeliveryTime", transitTime: { "@type": "QuantitativeValue", minValue: 2, maxValue: 4, unitCode: "DAY" } },
    });
  });

  test("ni prix ni délai connus : pas de livraison écrite", () => {
    expect(offreLd(cadre({ fraisMillimes: null }), variante(), "/p")).not.toHaveProperty("shippingDetails");
  });

  test("le retour réglé (jours de rétractation) : sa politique, frais à la charge de la boutique ou du client", () => {
    const boutique = offreLd(cadre({ reglages: { "legal.retractation_jours": 7, "legal.retour_frais": "boutique" } }), variante(), "/p");
    expect(boutique.hasMerchantReturnPolicy).toEqual({
      "@type": "MerchantReturnPolicy", applicableCountry: "TN", returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
      merchantReturnDays: 7, returnMethod: "https://schema.org/ReturnByMail", returnFees: "https://schema.org/FreeReturn",
    });
    const client = offreLd(cadre({ reglages: { "legal.retractation_jours": "14", "legal.retour_frais": "client" } }), variante(), "/p");
    expect(client.hasMerchantReturnPolicy).toMatchObject({ merchantReturnDays: 14, returnFees: "https://schema.org/ReturnFeesCustomerResponsibility" });
  });

  test("des frais de retour non dits ne sont pas inventés", () => {
    const o = offreLd(cadre({ reglages: { "legal.retractation_jours": 7 } }), variante(), "/p");
    expect(o.hasMerchantReturnPolicy).not.toHaveProperty("returnFees");
  });

  test("pas de jours de retour (absents, 0, négatifs ou illisibles) : pas de politique écrite", () => {
    for (const j of [undefined, 0, -3, "sept", ""]) {
      expect(offreLd(cadre({ reglages: { "legal.retractation_jours": j } }), variante(), "/p")).not.toHaveProperty("hasMerchantReturnPolicy");
    }
  });
});

/* ---- Le produit, le fil d'Ariane, la boutique ------------------------------- */

describe("produitLd : le produit pour les moteurs", () => {
  test("nom, description sans mise en forme, photos, marque, rayon et référence", () => {
    const ld = produitLd(cadre(), produit());
    expect(ld).toMatchObject({
      "@context": "https://schema.org", "@type": "Product", name: "Valise cabine 55 cm",
      description: "Points forts\nLégère : 2,1 kg\nRoues 360°",
      image: [urlFichier("maymar/valise-noire.jpg"), urlFichier("maymar/valise-dos.jpg")],
      brand: { "@type": "Brand", name: "Delsey" }, category: "Valises", sku: "VAL-55-NOIR",
    });
  });

  test("une seule déclinaison à prix (les autres à 0) : un Product, son offre à l'adresse de la fiche", () => {
    const ld = produitLd(cadre(), produit({ variantes: [variante(), variante({ id: "v2", sku: "VAL-55-ROUGE", prix_millimes: 0 })] }));
    expect(ld["@type"]).toBe("Product");
    const offres = ld.offers as { sku: string; url: string; price: string }[];
    expect(offres.map((o) => o.sku)).toEqual(["VAL-55-NOIR"]);
    expect(offres[0]).toMatchObject({ url: "https://maymar.tn/produit/valise-cabine-55", price: "189.000" });
  });

  test("prix masqués (site vitrine « sur demande ») : aucune offre écrite", () => {
    expect(produitLd(cadre({ prixMasques: true }), produit()).offers).toBeUndefined();
  });

  test("le premier vrai GTIN des déclinaisons ; aucun si les codes sont faux", () => {
    // Une seule déclinaison en vente : la fiche reste un Product (plusieurs : chacune porte le sien, plus bas).
    const p = produit({ variantes: [variante({ code_barres: "123" }), variante({ id: "v2", code_barres: "4006381333931", prix_millimes: 0 })] });
    expect(produitLd(cadre(), p).gtin).toBe("4006381333931");
    expect(produitLd(cadre(), produit({ variantes: [variante({ code_barres: "4006381333932" })] })).gtin).toBeUndefined();
  });

  test("sans marque, sans rayon, sans description, sans déclinaison : rien d'inventé", () => {
    const ld = produitLd(cadre(), produit({ marque: null, categorie: null, description_fr: null, variantes: [], images: [] }));
    expect(ld.brand).toBeUndefined();
    expect(ld.category).toBeUndefined();
    expect(ld.description).toBeUndefined();
    expect(ld.sku).toBeUndefined();
    expect(ld.gtin).toBeUndefined();
    expect(ld.image).toEqual([]);
    expect(ld.offers).toEqual([]);
  });

  test("la marque de la boutique (seo.marque_boutique) quand le produit n'en a pas", () => {
    expect(produitLd(cadre({ reglages: { "seo.marque_boutique": "Maymar" } }), produit({ marque: null })).brand).toEqual({ "@type": "Brand", name: "Maymar" });
  });

  test("aucun avis : ni note ni avis écrits", () => {
    const ld = produitLd(cadre(), produit());
    expect(ld.aggregateRating).toBeUndefined();
    expect(ld.review).toBeUndefined();
    expect(produitLd(cadre(), produit(), avisDe(0)).aggregateRating).toBeUndefined();
    expect(produitLd(cadre(), produit(), avisDe(3, null)).aggregateRating).toBeUndefined();
  });

  test("les avis publiés : la note moyenne sur 5 et leur nombre", () => {
    expect(produitLd(cadre(), produit(), avisDe(3, 4.7)).aggregateRating).toEqual({
      "@type": "AggregateRating", ratingValue: 4.7, reviewCount: 3, bestRating: 5, worstRating: 1,
    });
  });

  test("cinq avis au plus, datés du jour (AAAA-MM-JJ), le texte seulement s'il y en a un", () => {
    const review = produitLd(cadre(), produit(), avisDe(8)).review as Record<string, unknown>[];
    expect(review).toHaveLength(5);
    expect(review[0]).toEqual({
      "@type": "Review", author: { "@type": "Person", name: "Amel B0." }, datePublished: "2026-11-01",
      reviewRating: { "@type": "Rating", ratingValue: 5, bestRating: 5, worstRating: 1 }, reviewBody: "Très bonne valise",
    });
    expect(review[1]).not.toHaveProperty("reviewBody");
  });
});

describe("produitLd : une fiche à plusieurs déclinaisons devient un ProductGroup (variantes de produits, Google)", () => {
  const options = [{ cle: "taille", label_fr: "Taille", label_ar: null }, { cle: "couleur", label_fr: "Couleur", label_ar: null }];
  const decline = (p: Partial<Produit> = {}) => produit({
    options,
    variantes: [
      variante({ id: "v-noir", sku: "VAL-55-NOIR", options: { taille: "Cabine 55 cm", couleur: "Noir" }, code_barres: "4006381333931" }),
      variante({ id: "v-bleu", sku: "VAL-55-BLEU", options: { taille: "Cabine 55 cm", couleur: "Bleu" }, prix_millimes: 199000, stock: 0, image_chemin: "maymar/valise-bleue.jpg" }),
    ],
    ...p,
  });
  const declinaisons = (ld: Ld) => ld.hasVariant as Ld[];

  test("le groupe : ce qui est commun, l'adresse de la fiche, son identifiant (celui du flux), ce qui varie", () => {
    const ld = produitLd(cadre(), decline());
    expect(ld).toMatchObject({
      "@context": "https://schema.org", "@type": "ProductGroup", name: "Valise cabine 55 cm",
      description: "Points forts\nLégère : 2,1 kg\nRoues 360°", url: "https://maymar.tn/produit/valise-cabine-55",
      image: [urlFichier("maymar/valise-noire.jpg"), urlFichier("maymar/valise-dos.jpg")],
      brand: { "@type": "Brand", name: "Delsey" }, category: "Valises", productGroupID: "valise-cabine-55",
      variesBy: ["https://schema.org/size", "https://schema.org/color"],
    });
    // Les offres, la référence et le code-barres sont ceux des déclinaisons, pas du groupe.
    for (const cle of ["offers", "sku", "gtin"]) expect(ld).not.toHaveProperty(cle);
  });

  test("chaque déclinaison : un Product au nom plus précis, sa référence, son GTIN, sa photo, sa taille, sa couleur", () => {
    const [noir, bleu] = declinaisons(produitLd(cadre(), decline()));
    expect(noir).toMatchObject({
      "@type": "Product", name: "Valise cabine 55 cm — Cabine 55 cm, Noir", sku: "VAL-55-NOIR", gtin: "4006381333931",
      image: urlFichier("maymar/valise-noire.jpg"), size: "Cabine 55 cm", color: "Noir",
    });
    expect(bleu).toMatchObject({ name: "Valise cabine 55 cm — Cabine 55 cm, Bleu", sku: "VAL-55-BLEU", color: "Bleu", image: urlFichier("maymar/valise-bleue.jpg") });
    expect(bleu).not.toHaveProperty("gtin");
    expect(noir).not.toHaveProperty("additionalProperty");
  });

  test("l'offre de chaque déclinaison ouvre cette déclinaison (?declinaison=<id>), avec son prix et sa disponibilité", () => {
    const [noir, bleu] = declinaisons(produitLd(cadre(), decline()));
    expect(noir.offers).toMatchObject({
      "@type": "Offer", sku: "VAL-55-NOIR", url: "https://maymar.tn/produit/valise-cabine-55?declinaison=v-noir",
      price: "189.000", priceCurrency: "TND", availability: "https://schema.org/InStock",
    });
    expect(bleu.offers).toMatchObject({ url: "https://maymar.tn/produit/valise-cabine-55?declinaison=v-bleu", price: "199.000", availability: "https://schema.org/OutOfStock" });
  });

  test("la livraison et le retour réglés suivent chaque offre", () => {
    const c = cadre({ fraisMillimes: 7000, reglages: { "legal.retractation_jours": 7 } });
    for (const v of declinaisons(produitLd(c, decline()))) {
      expect(v.offers).toHaveProperty("shippingDetails");
      expect(v.offers).toHaveProperty("hasMerchantReturnPolicy");
    }
  });

  test("seules les déclinaisons à prix sont des variantes ; une seule à prix : la fiche reste un Product", () => {
    const trois = decline({ variantes: [...decline().variantes, variante({ id: "v-or", sku: "VAL-55-OR", options: { taille: "Cabine 55 cm", couleur: "Or" }, prix_millimes: 0 })] });
    expect(declinaisons(produitLd(cadre(), trois)).map((v) => v.sku)).toEqual(["VAL-55-NOIR", "VAL-55-BLEU"]);
    const une = decline({ variantes: [decline().variantes[0], variante({ id: "v-or", sku: "VAL-55-OR", options: { couleur: "Or" }, prix_millimes: 0 })] });
    expect(produitLd(cadre(), une)["@type"]).toBe("Product");
  });

  test("un axe sans propriété schema.org (stockage) : dit en caractéristique, hors de variesBy", () => {
    const telephone = produit({
      nom_fr: "Galaxy S25", options: [{ cle: "stockage", label_fr: "Stockage", label_ar: null }, { cle: "couleur", label_fr: "Couleur", label_ar: null }],
      variantes: [variante({ id: "a", sku: "S25-256-N", options: { stockage: "256 Go", couleur: "Noir" } }), variante({ id: "b", sku: "S25-512-N", options: { stockage: "512 Go", couleur: "Noir" } })],
    });
    const ld = produitLd(cadre(), telephone);
    expect(ld.variesBy).toEqual(["https://schema.org/color"]);
    expect(declinaisons(ld)[0]).toMatchObject({
      name: "Galaxy S25 — 256 Go, Noir", color: "Noir",
      additionalProperty: [{ "@type": "PropertyValue", name: "Stockage", value: "256 Go" }],
    });
  });

  test("aucun axe à propriété : pas de variesBy ; une déclinaison qui ne dit aucun axe se distingue par sa référence", () => {
    const p = produit({
      options: [{ cle: "version", label_fr: "Version", label_ar: null }],
      variantes: [variante({ id: "a", sku: "PRO", options: { version: "Pro" } }), variante({ id: "b", sku: "STD", options: {} })],
    });
    const ld = produitLd(cadre(), p);
    expect(ld).not.toHaveProperty("variesBy");
    expect(declinaisons(ld).map((v) => v.name)).toEqual(["Valise cabine 55 cm — Pro", "Valise cabine 55 cm — STD"]);
    expect(declinaisons(ld)[1]).not.toHaveProperty("additionalProperty");
  });

  test("deux axes de même propriété : le premier la prend, le second est une caractéristique", () => {
    const p = produit({
      options: [{ cle: "couleur", label_fr: "Couleur", label_ar: null }, { cle: "coloris_poignee", label_fr: "Coloris de la poignée", label_ar: null }],
      variantes: [variante({ id: "a", sku: "A", options: { couleur: "Noir", coloris_poignee: "Or" } }), variante({ id: "b", sku: "B", options: { couleur: "Noir", coloris_poignee: "Argent" } })],
    });
    const ld = produitLd(cadre(), p);
    expect(ld.variesBy).toEqual(["https://schema.org/color"]);
    expect(declinaisons(ld)[1]).toMatchObject({ color: "Noir", additionalProperty: [{ "@type": "PropertyValue", name: "Coloris de la poignée", value: "Argent" }] });
  });

  test("les avis réels restent sur le groupe, pas sur les déclinaisons", () => {
    const ld = produitLd(cadre(), decline(), avisDe(2, 4.5));
    expect(ld.aggregateRating).toEqual({ "@type": "AggregateRating", ratingValue: 4.5, reviewCount: 2, bestRating: 5, worstRating: 1 });
    expect(ld.review).toHaveLength(2);
    for (const v of declinaisons(ld)) expect(v).not.toHaveProperty("aggregateRating");
  });

  test("sans domaine : ni adresse du groupe, ni adresse des offres", () => {
    const ld = produitLd(cadre({ boutique: { hote_principal: null } }), decline());
    expect(ld).not.toHaveProperty("url");
    expect(declinaisons(ld)[0].offers).not.toHaveProperty("url");
  });

  test("sans aucune photo, la déclinaison n'en invente pas", () => {
    expect(declinaisons(produitLd(cadre(), decline({ images: [], variantes: decline().variantes.map((v) => ({ ...v, image_chemin: null })) })))[0]).not.toHaveProperty("image");
  });

  test("prix masqués : un Product sans offre, comme avant", () => {
    const ld = produitLd(cadre({ prixMasques: true }), decline());
    expect(ld["@type"]).toBe("Product");
    expect(ld.offers).toBeUndefined();
  });
});

describe("partageFiche et balisesProduit : la fiche partagée se présente comme un produit (Open Graph)", () => {
  const og = { url: "/produit/valise-cabine-55", title: "Valise cabine 55 cm", description: "Valise cabine 55 cm — 189,000 TND." };
  const studio = () => cadre({ theme: themeDeLaBoutique({ code: "studio", textes: {} }) });

  test("l'openGraph de la fiche : le nom de la boutique, la langue, sans type (la page écrit le sien)", () => {
    expect(partageFiche(cadre(), og)).toEqual({ openGraph: { siteName: "Maymar", locale: "fr_TN", ...og } });
  });

  test("og:type « product », au prix le plus bas des déclinaisons en vente, en TND", () => {
    expect(balisesProduit(cadre(), produit({ variantes: [variante({ prix_millimes: 199000 }), variante({ id: "v2", prix_millimes: 0 }), variante({ id: "v3", prix_millimes: 189500 })] }))).toEqual([
      { propriete: "og:type", contenu: "product" },
      { propriete: "product:price:amount", contenu: "189.500" },
      { propriete: "product:price:currency", contenu: "TND" },
    ]);
  });

  test("prix masqués, ou aucune déclinaison à prix : un produit, sans prix", () => {
    expect(balisesProduit(cadre({ prixMasques: true }), produit())).toEqual([{ propriete: "og:type", contenu: "product" }]);
    expect(balisesProduit(cadre(), produit({ variantes: [variante({ prix_millimes: 0 })] }))).toEqual([{ propriete: "og:type", contenu: "product" }]);
  });

  test("une réalisation du Studio reste une page (« website »), sans balise de produit", () => {
    expect(partageFiche(studio(), og).openGraph).toMatchObject({ type: "website", siteName: "Maymar", ...og });
    expect(balisesProduit(studio(), produit())).toEqual([]);
  });

  /* Le HTML des métadonnées (vinext) : l'openGraph de la boutique (layout, « website ») puis celui de la
     fiche, qui le remplace en entier — sans type pour une fiche à vendre : son og:type « product » est
     écrit par la page, en property= (vérifié dans le HTML servi par parcours:seo). */
  const boutique = { title: { default: "Maymar", template: "%s | Maymar" }, openGraph: { type: "website", siteName: "Maymar", locale: "fr_TN", title: "Maymar", description: "Valises." } };
  const ogTypes = (html: string) => [...html.matchAll(/<meta (?:name|property)="og:type" content="([^"]*)"/g)].map((m) => m[1]);

  test("le HTML des métadonnées d'une fiche : aucun og:type (celui de la boutique est remplacé), le titre partagé", () => {
    const html = renderMetadataToHtml(mergeMetadata([boutique, { title: "Valise cabine 55 cm", ...partageFiche(cadre(), og) }]), og.url);
    expect(ogTypes(html)).toEqual([]);
    expect(html).not.toContain('name="og:type"');
    expect(html).toContain('<meta property="og:title" content="Valise cabine 55 cm">');
  });

  test("le HTML d'une réalisation du Studio : un seul og:type, « website »", () => {
    const html = renderMetadataToHtml(mergeMetadata([boutique, { title: "Atelier", ...partageFiche(studio(), og) }]), og.url);
    expect(ogTypes(html)).toEqual(["website"]);
    expect(html).not.toContain("product:price");
  });
});

describe("filLd : le fil d'Ariane", () => {
  test("l'accueil, puis les étapes ; la dernière est la page même, positions à partir de 1", () => {
    const ld = filLd(cadre(), [{ nom: "Valises", href: "/categorie/valises" }, { nom: "Valise cabine 55 cm" }], "/produit/valise-cabine-55");
    expect(ld).toEqual({
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Maymar", item: "https://maymar.tn/" },
        { "@type": "ListItem", position: 2, name: "Valises", item: "https://maymar.tn/categorie/valises" },
        { "@type": "ListItem", position: 3, name: "Valise cabine 55 cm", item: "https://maymar.tn/produit/valise-cabine-55" },
      ],
    });
  });

  test("la dernière étape prend l'adresse de la page, même si elle a un lien", () => {
    const ld = filLd(cadre(), [{ nom: "Valises", href: "/categorie/valises" }], "/categorie/valises/marque=delsey");
    const items = (ld!.itemListElement as { item: string }[]).map((i) => i.item);
    expect(items.at(-1)).toBe("https://maymar.tn/categorie/valises/marque=delsey");
  });

  test("sans étape : l'accueil seul, à l'adresse de la page", () => {
    expect((filLd(cadre(), [], "/")!.itemListElement as unknown[]).length).toBe(1);
  });

  test("sans domaine : pas de fil", () => {
    expect(filLd(cadre({ boutique: { hote_principal: null } }), [{ nom: "Valises" }], "/x")).toBeNull();
  });
});

describe("boutiqueLd : la boutique et son site, sur l'accueil", () => {
  test("une boutique en ligne et son site web, reliés", () => {
    const [b, s] = boutiqueLd(cadre(), "Valises et bagages.");
    expect(b).toEqual({
      "@context": "https://schema.org", "@type": "OnlineStore", "@id": "https://maymar.tn/#boutique",
      name: "Maymar", url: "https://maymar.tn/", description: "Valises et bagages.",
    });
    expect(s).toEqual({
      "@context": "https://schema.org", "@type": "WebSite", "@id": "https://maymar.tn/#site", name: "Maymar",
      url: "https://maymar.tn/", inLanguage: "fr", publisher: { "@id": "https://maymar.tn/#boutique" },
    });
  });

  test("sans domaine : rien", () => {
    expect(boutiqueLd(cadre({ boutique: { hote_principal: null } }), "x")).toEqual([]);
  });

  test("une description vide n'est pas écrite", () => {
    expect(boutiqueLd(cadre(), "")[0]).not.toHaveProperty("description");
  });

  test("le logo de la marque, à son adresse publique", () => {
    const [b] = boutiqueLd(cadre({ logo: "maymar/logo.svg" }), "x");
    expect(b.logo).toBe(urlFichier("maymar/logo.svg"));
    expect(b.image).toBe(urlFichier("maymar/logo.svg"));
  });

  test("les réseaux deviennent sameAs", () => {
    const reseaux = [{ reseau: "instagram" as const, url: "https://www.instagram.com/maymar/", compte: "@maymar" }];
    expect(boutiqueLd(cadre({ reseaux }), "x")[0].sameAs).toEqual(["https://www.instagram.com/maymar/"]);
  });

  test("le service client : téléphone au format international +216, e-mail, Tunisie, langues de la boutique", () => {
    const [b] = boutiqueLd(cadre({ telephone: "216 71 234 567", email: "contact@maymar.tn", boutique: { langues_actives: ["fr", "ar"] } }), "x");
    expect(b.contactPoint).toEqual({
      "@type": "ContactPoint", contactType: "customer service", telephone: "+21671234567", email: "contact@maymar.tn",
      areaServed: "TN", availableLanguage: ["fr", "ar"],
    });
  });

  test("sans téléphone, le numéro WhatsApp le remplace", () => {
    expect((boutiqueLd(cadre({ whatsapp: "21698765432" }), "x")[0].contactPoint as { telephone: string }).telephone).toBe("+21698765432");
  });

  test("un e-mail seul : un point de contact sans téléphone", () => {
    expect(boutiqueLd(cadre({ email: "contact@maymar.tn" }), "x")[0].contactPoint).not.toHaveProperty("telephone");
  });

  test("aucun moyen de contact : pas de point de contact", () => {
    expect(boutiqueLd(cadre(), "x")[0]).not.toHaveProperty("contactPoint");
  });

  test("un téléphone de huit chiffres (« 71 234 567 », admis par la base) reçoit l'indicatif : « +21671234567 »", () => {
    const [b] = boutiqueLd(cadre({ telephone: "71 234 567" }), "x");
    expect((b.contactPoint as { telephone: string }).telephone).toBe("+21671234567");
    const [c] = boutiqueLd(cadre({ telephone: "00216 71 234 567" }), "x");
    expect((c.contactPoint as { telephone: string }).telephone).toBe("+21671234567");
  });

  test("plusieurs magasins de retrait : Google les lit un par un ; un seul n'en fait pas une liste", () => {
    const sfax = { id: "s", nom: "Magasin Sfax", adresse: "Route de Tunis", ville: "Sfax", gouvernorat: "Sfax", telephone: null, horaires: null, delai_heures: 2 };
    const gabes = { id: "g", nom: "Magasin Gabès", adresse: "Avenue Farhat Hached", ville: "Gabès", gouvernorat: null, telephone: "+21675270110", horaires: null, delai_heures: 4 };
    const [b] = boutiqueLd(cadre({ retrait: sfax, magasins: [sfax, gabes] }), "x");
    expect(b.address).toEqual({ "@type": "PostalAddress", streetAddress: "Route de Tunis", addressLocality: "Sfax", addressRegion: "Sfax", addressCountry: "TN" });
    expect(b.hasPOS).toEqual([
      { "@type": "Place", name: "Maymar · Magasin Sfax", address: b.address },
      { "@type": "Place", name: "Maymar · Magasin Gabès", telephone: "+21675270110",
        address: { "@type": "PostalAddress", streetAddress: "Avenue Farhat Hached", addressLocality: "Gabès", addressCountry: "TN" } },
    ]);
    expect(boutiqueLd(cadre({ retrait: sfax, magasins: [sfax] }), "x")[0].hasPOS).toBeUndefined();
  });
  test("le magasin de retrait donne l'adresse postale", () => {
    const retrait = { adresse: "12 rue de Marseille", ville: "Tunis", horaires: null, delai_heures: 2 };
    expect(boutiqueLd(cadre({ retrait }), "x")[0].address).toEqual({ "@type": "PostalAddress", streetAddress: "12 rue de Marseille", addressLocality: "Tunis", addressCountry: "TN" });
  });

  test("un site vitrine est un établissement s'il a une adresse, une organisation sinon ; il sert la Tunisie", () => {
    const retrait = { adresse: "12 rue de Marseille", ville: "Tunis", horaires: null, delai_heures: 2 };
    const [avec] = boutiqueLd(cadre({ siteVitrine: true, retrait }), "x");
    const [sans] = boutiqueLd(cadre({ siteVitrine: true }), "x");
    expect(avec["@type"]).toBe("LocalBusiness");
    expect(sans["@type"]).toBe("Organization");
    expect(sans.areaServed).toBe("TN");
  });

  test("la politique de retour est dite pour une boutique en ligne, jamais pour un site vitrine", () => {
    const reglages = { "legal.retractation_jours": 7 };
    expect(boutiqueLd(cadre({ reglages }), "x")[0]).toHaveProperty("hasMerchantReturnPolicy");
    expect(boutiqueLd(cadre({ reglages, siteVitrine: true }), "x")[0]).not.toHaveProperty("hasMerchantReturnPolicy");
  });
});

describe("scriptLd : la balise de données structurées", () => {
  test("le JSON est écrit, « < » échappé : un texte ne peut pas fermer la balise", () => {
    const s = scriptLd({ name: "</script><script>alert(1)</script>" });
    expect(s.__html).not.toContain("<");
    expect(s.__html).toContain("\\u003c/script>");
    expect(JSON.parse(s.__html)).toEqual({ name: "</script><script>alert(1)</script>" });
  });

  test("une liste de blocs est écrite comme un tableau JSON", () => {
    expect(JSON.parse(scriptLd([{ a: 1 }, { b: "é" }]).__html)).toEqual([{ a: 1 }, { b: "é" }]);
  });
});
