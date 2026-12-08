import { describe, expect, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { Categorie } from "@/lib/catalogue";
import { urlFichier } from "@/lib/photos";
import { conseilLd, descriptionRayon, listeLd, titreGoogle, titreMeta } from "@/lib/seo";
import { themeDeLaBoutique } from "@/lib/theme";
import { t } from "@/lib/i18n";

/* Le contenu pour Google (chantier du référencement du 08/12) : le titre et
   la description écrits « pour Google » d'un rayon, d'une page, d'un
   conseil — vides, la vitrine compose —, et les données structurées d'un
   conseil (Article) et de leur liste (ItemList). Rien d'inventé : une date,
   un auteur, une image que la boutique n'a pas ne sont pas écrits. */

type Surcharge = Omit<Partial<Cadre>, "boutique"> & { boutique?: Partial<Cadre["boutique"]>; logo?: string };
function cadre(s: Surcharge = {}): Cadre {
  const { boutique, logo, ...reste } = s;
  return {
    boutique: { id: "b1", slug: "escale-bagages", nom: "Escale Bagages", langue_defaut: "fr", langues_actives: ["fr"], devise: "TND", hote_principal: "escale.tn", nb_produits: 20, ...boutique },
    reglages: {},
    theme: themeDeLaBoutique({ textes: {}, ...(logo ? { logo_chemin: logo } : {}) }),
    siteVitrine: false,
    livraison: { frais: null, delai: null, delaiJours: null, cod: true, rappel: true },
    ...reste,
  } as unknown as Cadre;
}
const rayon = (c: Partial<Categorie> = {}): Categorie => ({ id: "r1", parent_id: null, slug: "valises-rigides", nom_fr: "Valises rigides", nom_ar: null, ...c });

describe("titreMeta — le titre d'une page dans Google", () => {
  test("celui écrit pour lui, tel quel : le gabarit du site n'y ajoute pas une seconde fois la boutique", () => {
    expect(titreMeta("  Valises rigides : de la cabine à la soute ", "Valises rigides")).toEqual({ absolute: "Valises rigides : de la cabine à la soute" });
  });
  test("rien d'écrit : le sien, que le gabarit complète du nom de la boutique", () => {
    expect(titreMeta(null, "Valises rigides")).toBe("Valises rigides");
    expect(titreMeta(undefined, "Valises rigides")).toBe("Valises rigides");
    expect(titreMeta("   ", "Valises rigides")).toBe("Valises rigides");
  });
});

describe("titreGoogle — ce que l'aperçu du résultat montre au backoffice", () => {
  test("celui écrit pour Google, sinon le titre suivi du nom de la boutique (le gabarit de la vitrine)", () => {
    expect(titreGoogle(" Malles de voyage ", "Malles", "Escale Bagages")).toBe("Malles de voyage");
    expect(titreGoogle(null, "Malles", "Escale Bagages")).toBe("Malles | Escale Bagages");
    expect(titreGoogle(null, "Malles", "Escale Bagages")).toBe(t.seo.gabaritTitre("Escale Bagages").replace("%s", "Malles"));
  });
});

describe("descriptionRayon — la description d'un rayon dans Google", () => {
  test("celle écrite pour Google d'abord", () => {
    expect(descriptionRayon(cadre(), rayon({ meta_description_fr: " Coque rigide, de 55 à 82 cm. ", description_fr: "x".repeat(60) }))).toBe("Coque rigide, de 55 à 82 cm.");
  });
  test("sinon la sienne, quand elle dit quelque chose (50 caractères au moins)", () => {
    const longue = "Coque rigide, quatre roues : de la cabine à la très grande soute.";
    expect(descriptionRayon(cadre(), rayon({ description_fr: longue, meta_description_fr: null }))).toBe(longue);
  });
  test("sinon une phrase propre au rayon et à la boutique, qui ne promet que ce qu'elle offre", () => {
    expect(descriptionRayon(cadre(), rayon({ description_fr: "Coque rigide." })))
      .toBe("Valises rigides chez Escale Bagages : Coque rigide. Prix en dinars, paiement à la livraison partout en Tunisie.");
    expect(descriptionRayon(cadre({ siteVitrine: true }), rayon())).toBe("Valises rigides chez Escale Bagages.");
    expect(descriptionRayon(cadre({ livraison: { frais: null, delai: null, delaiJours: null, cod: false, rappel: false } }), rayon()))
      .toBe("Valises rigides chez Escale Bagages. Prix en dinars, livraison partout en Tunisie.");
  });
});

const CONSEIL = {
  slug: "choisir-sa-valise-cabine", titre: "Comment choisir sa valise cabine", description: "Toutes nos valises cabine font 55 cm de haut.",
  couverture: "escale-bagages/accueil/ouverture-valises-2000.webp", auteur: null, publie_le: "2026-12-08T09:00:00+00:00", modifie_le: "2026-12-09T09:00:00+00:00",
};

describe("conseilLd — un conseil pour les moteurs (schema.org/Article)", () => {
  test("son titre, sa description, sa couverture, ses dates, son adresse, sa langue", () => {
    const ld = conseilLd(cadre(), CONSEIL)!;
    expect(ld["@type"]).toBe("Article");
    expect(ld.headline).toBe(CONSEIL.titre);
    expect(ld.description).toBe(CONSEIL.description);
    expect(ld.image).toEqual([urlFichier(CONSEIL.couverture)]);
    expect(ld.datePublished).toBe(CONSEIL.publie_le);
    expect(ld.dateModified).toBe(CONSEIL.modifie_le);
    expect(ld.url).toBe("https://escale.tn/conseils/choisir-sa-valise-cabine");
    expect(ld.mainEntityOfPage).toEqual({ "@type": "WebPage", "@id": "https://escale.tn/conseils/choisir-sa-valise-cabine" });
    expect(ld.inLanguage).toBe("fr");
    expect(ld.mentions).toBeUndefined();
  });
  test("signé par personne : l'auteur est la boutique ; l'éditeur, toujours la boutique, avec son logo s'il y en a un", () => {
    const ld = conseilLd(cadre({ logo: "escale-bagages/marque/logo.webp" }), CONSEIL)!;
    expect(ld.author).toEqual({ "@type": "Organization", name: "Escale Bagages", url: "https://escale.tn/" });
    expect(ld.publisher).toEqual({ "@type": "Organization", name: "Escale Bagages", url: "https://escale.tn/", logo: { "@type": "ImageObject", url: urlFichier("escale-bagages/marque/logo.webp") } });
    expect((conseilLd(cadre(), CONSEIL)!.publisher as Record<string, unknown>).logo).toBeUndefined();
  });
  test("signé : l'auteur est une personne", () => {
    expect(conseilLd(cadre(), { ...CONSEIL, auteur: "Sami" })!.author).toEqual({ "@type": "Person", name: "Sami" });
  });
  test("sans couverture ni description : rien d'écrit à leur place", () => {
    const ld = conseilLd(cadre(), { ...CONSEIL, couverture: null, description: "" })!;
    expect("image" in ld).toBe(false);
    expect("description" in ld).toBe(false);
  });
  test("les produits dont il parle : nommés, avec leur adresse", () => {
    expect(conseilLd(cadre(), CONSEIL, [{ nom: "Valise rigide Turenne 2.0", slug: "valise-rigide-turenne-2-0" }])!.mentions)
      .toEqual([{ "@type": "Product", name: "Valise rigide Turenne 2.0", url: "https://escale.tn/produit/valise-rigide-turenne-2-0" }]);
  });
  test("une boutique sans domaine ne se référence pas encore : rien", () => {
    expect(conseilLd(cadre({ boutique: { hote_principal: null } }), CONSEIL)).toBeNull();
  });
});

describe("listeLd — la liste des conseils (schema.org/ItemList)", () => {
  test("chaque conseil, à sa place, avec son adresse", () => {
    expect(listeLd(cadre(), "Conseils", [{ nom: "A", chemin: "/conseils/a" }, { nom: "B", chemin: "/conseils/b" }])).toEqual({
      "@context": "https://schema.org", "@type": "ItemList", name: "Conseils", numberOfItems: 2,
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "A", url: "https://escale.tn/conseils/a" },
        { "@type": "ListItem", position: 2, name: "B", url: "https://escale.tn/conseils/b" },
      ],
    });
  });
  test("vide, ou sans domaine : rien", () => {
    expect(listeLd(cadre(), "Conseils", [])).toBeNull();
    expect(listeLd(cadre({ boutique: { hote_principal: null } }), "Conseils", [{ nom: "A", chemin: "/conseils/a" }])).toBeNull();
  });
});

describe("les libellés des conseils", () => {
  test("la liste se décrit par la boutique et les titres de ses conseils, rien d'autre", () => {
    expect(t.seo.conseilsDescription("Escale Bagages", ["Comment choisir sa valise cabine"])).toBe("Escale Bagages — un conseil : « Comment choisir sa valise cabine ».");
    expect(t.seo.conseilsDescription("DEWALT Tunisie", ["A", "B"])).toBe("DEWALT Tunisie — 2 conseils : « A », « B ».");
  });
  test("la carte et la signature d'un conseil", () => {
    expect(t.conseils.chapo("Escale Bagages")).toBe("Choisir, utiliser, entretenir : les conseils de la boutique Escale Bagages.");
    expect(t.conseils.minutes(2)).toBe("2 min de lecture");
    expect(t.conseils.par("Sami")).toBe("Par Sami");
    expect(t.conseils.publieLe("8 décembre 2026")).toBe("Publié le 8 décembre 2026");
    expect(t.conseils.misAJour("9 décembre 2026")).toBe("Mis à jour le 9 décembre 2026");
  });
});
