import { describe, expect, test } from "bun:test";
import { habitDe, metierDe, ordreDesDemos } from "@/lib/site-habillage";
import type { DemoSite } from "@/lib/site";

/* Ce que l'ouverture du site de SkanEcom reprend d'une démonstration
   (lib/site-habillage.ts) : son métier, sa lettre, ses photos, et l'ordre où
   la page les présente. */

const demo = (slug: string, structure: string | null, apparence?: unknown): DemoSite => ({ slug, nom: slug, hote: `${slug}.localhost`, structure, apparence });

describe("le métier, lu dans le titre pour les moteurs", () => {
  test("ce qui suit le nom, jusqu'à la virgule, avec sa capitale", () => {
    expect(metierDe("Maison Selma — prêt-à-porter, paiement à la livraison", "Maison Selma")).toBe("Prêt-à-porter");
    expect(metierDe("Escale Bagages — valises et sacs de voyage", "Escale Bagages")).toBe("Valises et sacs de voyage");
  });
  test("sans la ville ni la manière", () => {
    expect(metierDe("Atelier Ocre — architecture d'intérieur à Tunis", "Atelier Ocre")).toBe("Architecture d'intérieur");
    expect(metierDe("Dar Alia — maison et décoration faites main, paiement à la livraison", "Dar Alia")).toBe("Maison et décoration");
  });
  test("sans titre, ou un titre sans tiret : le nom de la boutique", () => {
    expect(metierDe(undefined, "Quincaillerie du Sud")).toBe("Quincaillerie du Sud");
    expect(metierDe("Quincaillerie du Sud", "Quincaillerie du Sud")).toBe("Quincaillerie du Sud");
  });
});

describe("la tenue d'une démonstration", () => {
  test("sa lettre, ses photos, celle du téléphone", () => {
    const h = habitDe(demo("selma", "immersif", {
      code: "immersif", polices: { titres: "bodoni-moda", texte: "dm-sans" }, textes: { seo_titre_fr: "Selma — robes, à Tunis", resume_fr: "Des robes." },
      photos: [{ chemin: "selma/a-2000.webp", portrait: "selma/ap-1200.webp", alt: "Une robe" }, { chemin: "selma/b-1200.webp" }],
    }));
    expect(h.metier).toBe("Robes");
    expect(h.resume).toBe("Des robes.");
    expect(h.variables["--h-titres"]).toContain("Bodoni Moda");
    expect(h.variables["--h-axes"]).toBe('"opsz" 20');
    expect(h.photos.map((p) => p.src.replace(/^.*\/selma\//, ""))).toEqual(["a-2000.webp", "b-1200.webp"]);
    expect(h.portrait?.src).toContain("selma/ap-1200.webp");
    expect(h.photos[0].alt).toBe("Une robe");
  });
  test("rien de lisible, ou un chemin étrange : pas de photo, la page tient", () => {
    for (const a of [undefined, null, 3, { photos: "non" }, { photos: [{ chemin: "../secret" }, { chemin: 4 }, {}] }]) {
      const h = habitDe(demo("x", null, a));
      expect(h.photos).toEqual([]);
      expect(h.portrait).toBeNull();
      expect(h.metier).toBe("x");
    }
  });
});

describe("l'ordre des démonstrations", () => {
  test("un modèle de chaque d'abord, les jumeaux ensuite ; un modèle inconnu en dernier des siens", () => {
    const l = [demo("alia", "bento"), demo("quinc", "commerce"), demo("tarab", "commerce"), demo("selma", "immersif"), demo("neuve", "autre")];
    expect(ordreDesDemos(l).map((d) => d.slug)).toEqual(["selma", "alia", "quinc", "neuve", "tarab"]);
  });
});
