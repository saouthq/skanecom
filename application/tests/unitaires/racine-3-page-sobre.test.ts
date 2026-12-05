import { describe, expect, test } from "bun:test";
import { echappe, htmlSobre } from "@/lib/page-sobre";

/* La page sobre : adresse inconnue, boutique bientôt ouverte, fermée. Rien
   du visiteur n'y entre tel quel. */

describe("echappe — rien du visiteur n'entre tel quel dans le HTML", () => {
  test("les cinq caractères dangereux deviennent des entités numériques", () => {
    expect(echappe(`<a href="x" title='y'>&</a>`)).toBe("&#60;a href=&#34;x&#34; title=&#39;y&#39;&#62;&#38;&#60;/a&#62;");
  });

  test("un texte ordinaire, accents et arabe compris, est rendu tel quel", () => {
    expect(echappe("Dar Alia — l'été")).toBe("Dar Alia — l&#39;été");
    expect(echappe("دار علياء")).toBe("دار علياء");
  });

  test("une chaîne vide reste vide", () => {
    expect(echappe("")).toBe("");
  });

  test("échapper deux fois échappe l'esperluette de la première fois (à n'appliquer qu'une fois)", () => {
    expect(echappe(echappe("<"))).toBe("&#38;#60;");
  });
});

describe("htmlSobre — la page", () => {
  test("une page HTML complète, en français, fermée aux moteurs", () => {
    const html = htmlSobre("Adresse inconnue", "<h1>Rien ici</h1>");
    expect(html.startsWith("<!doctype html><html lang=\"fr\">")).toBe(true);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(html.endsWith("</main></body></html>")).toBe(true);
  });

  test("le titre est échappé", () => {
    expect(htmlSobre("<script>alert(1)</script>", "")).toContain("<title>&#60;script&#62;alert(1)&#60;/script&#62;</title>");
  });

  test("le corps, déjà échappé par l'appelant, est posé tel quel dans <main>", () => {
    expect(htmlSobre("T", "<h1>Bientôt</h1><p class=\"etat\">Fermée</p>")).toContain("<main><h1>Bientôt</h1><p class=\"etat\">Fermée</p></main>");
  });

  test("le mode sombre est suivi", () => {
    const html = htmlSobre("T", "");
    expect(html).toContain("color-scheme:light dark");
    expect(html).toContain("@media (prefers-color-scheme:dark)");
  });

  test("sans nom de boutique, pas d'initiale", () => {
    expect(htmlSobre("T", "")).not.toContain('class="initiale"');
  });

  test("l'initiale de la boutique, en majuscule, sans les espaces de tête", () => {
    expect(htmlSobre("T", "", "  maymar")).toContain('<span class="initiale" aria-hidden="true">M</span>');
    expect(htmlSobre("T", "", "élodie")).toContain('<span class="initiale" aria-hidden="true">É</span>');
  });

  test("une initiale dangereuse est échappée", () => {
    expect(htmlSobre("T", "", "<b>")).toContain('<span class="initiale" aria-hidden="true">&#60;</span>');
  });

  test("l'initiale précède le corps dans <main>", () => {
    expect(htmlSobre("T", "<h1>x</h1>", "Dar Alia")).toContain('<main><span class="initiale" aria-hidden="true">D</span><h1>x</h1></main>');
  });
});
