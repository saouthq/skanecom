import { describe, expect, test } from "bun:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { blocs, BlocsRendus, Enrichi, enLigne, questions, typographie } from "@/lib/texte-riche";

/* Le texte d'une page écrit au backoffice : paragraphes, intertitres
   (## / ###), listes (- • * ou 1. 1)), gras, italique et liens sûrs.
   Le rendu est vérifié en HTML statique (react-dom/server). */

const FINE = " ";
const html = (noeuds: ReturnType<typeof enLigne>) => renderToStaticMarkup(createElement(Fragment, null, ...noeuds));

describe("blocs : le découpage du texte", () => {
  test("un texte vide ou fait de lignes vides ne donne aucun bloc", () => {
    expect(blocs("")).toEqual([]);
    expect(blocs("\n\n   \n")).toEqual([]);
  });

  test("une ligne vide sépare deux paragraphes ; des lignes qui se suivent en font un seul", () => {
    expect(blocs("Première ligne\nsuite du même paragraphe\n\nSecond paragraphe")).toEqual([
      { genre: "p", texte: "Première ligne suite du même paragraphe" },
      { genre: "p", texte: "Second paragraphe" },
    ]);
  });

  test("les fins de ligne Windows (\\r\\n) et anciennes (\\r) sont comprises", () => {
    expect(blocs("Un\r\n\r\nDeux\rTrois")).toEqual([
      { genre: "p", texte: "Un" },
      { genre: "p", texte: "Deux Trois" },
    ]);
  });

  test("« ## » fait un intertitre h2, « ### » un h3 ; « # » seul ou « #### » restent du texte", () => {
    expect(blocs("## Livraison\n### Délais\n# Pas un titre\n\n#### Pas plus")).toEqual([
      { genre: "h2", texte: "Livraison" },
      { genre: "h3", texte: "Délais" },
      { genre: "p", texte: "# Pas un titre" },
      { genre: "p", texte: "#### Pas plus" },
    ]);
  });

  test("« ##Collé » sans espace n'est pas un intertitre", () => {
    expect(blocs("##Collé")).toEqual([{ genre: "p", texte: "##Collé" }]);
  });

  test("un intertitre ferme le paragraphe en cours, même sans ligne vide", () => {
    expect(blocs("Intro\n## Titre\nSuite")).toEqual([
      { genre: "p", texte: "Intro" },
      { genre: "h2", texte: "Titre" },
      { genre: "p", texte: "Suite" },
    ]);
  });

  test("des puces « - », « • » ou « * » font une liste à puces", () => {
    expect(blocs("- Valise cabine\n• Valise soute\n* Sac")).toEqual([
      { genre: "ul", items: ["Valise cabine", "Valise soute", "Sac"] },
    ]);
  });

  test("« 1. » ou « 2) » font une liste numérotée ; trois chiffres, non", () => {
    expect(blocs("1. Commander\n2) Payer à la livraison\n12. Recevoir")).toEqual([
      { genre: "ol", items: ["Commander", "Payer à la livraison", "Recevoir"] },
    ]);
    expect(blocs("100. Pas une liste")).toEqual([{ genre: "p", texte: "100. Pas une liste" }]);
  });

  test("« *italique* » en début de ligne n'est pas une puce", () => {
    expect(blocs("*Nouveau* : la valise cabine")).toEqual([{ genre: "p", texte: `*Nouveau*${FINE}: la valise cabine` }]);
  });

  test("une liste à puces suivie d'une liste numérotée fait deux listes", () => {
    expect(blocs("- a\n- b\n1. un\n2. deux")).toEqual([
      { genre: "ul", items: ["a", "b"] },
      { genre: "ol", items: ["un", "deux"] },
    ]);
  });

  test("un paragraphe suivi d'une liste, puis d'un texte : trois blocs dans l'ordre", () => {
    expect(blocs("Ce qui est compris :\n- la housse\n- le cadenas\nEt rien d'autre.")).toEqual([
      { genre: "p", texte: `Ce qui est compris${FINE}:` },
      { genre: "ul", items: ["la housse", "le cadenas"] },
      { genre: "p", texte: "Et rien d'autre." },
    ]);
  });

  test("une ligne vide ferme la liste", () => {
    expect(blocs("- a\n\n- b")).toEqual([
      { genre: "ul", items: ["a"] },
      { genre: "ul", items: ["b"] },
    ]);
  });

  test("les espaces en début et fin de ligne sont ôtés", () => {
    expect(blocs("   ## Titre   \n   texte   ")).toEqual([
      { genre: "h2", texte: "Titre" },
      { genre: "p", texte: "texte" },
    ]);
  });

  test("la typographie française est appliquée à l'affichage (espace fine avant « ? »)", () => {
    expect(blocs("## Une question ?\nOui !")).toEqual([
      { genre: "h2", texte: `Une question${FINE}?` },
      { genre: "p", texte: `Oui${FINE}!` },
    ]);
  });

  test("la typographie est réexportée telle quelle", () => {
    expect(typographie("« a »")).toBe(`«${FINE}a${FINE}»`);
  });
});

describe("enLigne : gras, italique et liens", () => {
  test("un texte sans mise en forme reste un seul morceau de texte", () => {
    expect(enLigne("Valise cabine 55 cm")).toEqual(["Valise cabine 55 cm"]);
    expect(enLigne("")).toEqual([]);
  });

  test("**gras** devient <strong>, *italique* devient <em>", () => {
    expect(html(enLigne("Une **valise** vraiment *légère*."))).toBe("Une <strong>valise</strong> vraiment <em>légère</em>.");
  });

  test("« * pas italique* » (espace après l'astérisque) reste du texte", () => {
    expect(html(enLigne("2 * 3 = 6 *"))).toBe("2 * 3 = 6 *");
  });

  test("un lien vers une page de la boutique reste dans la boutique (même onglet)", () => {
    expect(html(enLigne("Voir [le catalogue](/catalogue)"))).toBe('Voir <a href="/catalogue">le catalogue</a>');
  });

  test("un chemin avec filtre et ancre est admis", () => {
    expect(html(enLigne("[Noir](/produit/valise?couleur=noir#avis)"))).toBe('<a href="/produit/valise?couleur=noir#avis">Noir</a>');
  });

  test("un lien https s'ouvre dans un nouvel onglet, sans transmettre la page d'origine", () => {
    expect(html(enLigne("[notre Instagram](https://www.instagram.com/maison.selma)"))).toBe(
      '<a href="https://www.instagram.com/maison.selma" target="_blank" rel="noopener noreferrer">notre Instagram</a>',
    );
  });

  test("une adresse http est admise aussi, normalisée (barre finale)", () => {
    expect(html(enLigne("[site](http://maymar.tn)"))).toBe('<a href="http://maymar.tn/" target="_blank" rel="noopener noreferrer">site</a>');
  });

  test("mailto: ouvre la messagerie, dans le même onglet", () => {
    expect(html(enLigne("[écrivez-nous](mailto:contact@maymar.tn)"))).toBe('<a href="mailto:contact@maymar.tn">écrivez-nous</a>');
  });

  test("tel: avec un numéro tunisien (+216 et 8 chiffres, ou 8 chiffres seuls) devient un lien d'appel", () => {
    expect(html(enLigne("[appelez](tel:+21671234567)"))).toBe('<a href="tel:+21671234567">appelez</a>');
    expect(html(enLigne("[appelez](tel:71234567)"))).toBe('<a href="tel:71234567">appelez</a>');
  });

  test("tel: trop court (moins de six chiffres) n'est pas un lien", () => {
    expect(html(enLigne("[appelez](tel:+216)"))).toBe("appelez");
  });

  test("« [appelez](tel:+216 71 234 567) » (numéro écrit avec des espaces) devient un lien d'appel, espaces ôtés", () => {
    expect(html(enLigne("[appelez](tel:+216 71 234 567)"))).toBe('<a href="tel:+21671234567">appelez</a>');
    expect(html(enLigne("[appelez](TEL:71 234 567)"))).toBe('<a href="TEL:71234567">appelez</a>');
    expect(html(enLigne("[appelez](tel:+216\u00a071\u00a0234\u00a0567)"))).toBe('<a href="tel:+21671234567">appelez</a>');
  });

  test("le texte d'une page passe par la typographie sans casser un numéro espacé", () => {
    expect(renderToStaticMarkup(createElement(Enrichi, { source: "Une question ? [Appelez-nous](tel:+216 71 234 567)." }))).toContain('<a href="tel:+21671234567">Appelez-nous</a>');
  });

  test("tel: espacé mais de moins de six chiffres n'est pas un lien", () => {
    expect(html(enLigne("[appelez](tel:1 2 3 4)"))).toBe("appelez");
  });

  test("un lien javascript:, data: ou vers une autre origine (« //… ») reste du texte", () => {
    expect(html(enLigne("[clic](javascript:alert(1))"))).not.toContain("<a");
    expect(html(enLigne("[clic](data:text/html,x)"))).toBe("clic");
    expect(html(enLigne("[clic](//evil.com/x)"))).toBe("clic");
    expect(html(enLigne("[clic](ftp://maymar.tn/x)"))).toBe("clic");
  });

  test("une adresse avec une espace n'est pas un lien : le texte est gardé tel quel", () => {
    expect(html(enLigne("[a](/x y)"))).toBe("[a](/x y)");
  });

  test("le HTML tapé est échappé, jamais interprété", () => {
    expect(html(enLigne("<script>alert(1)</script> **<b>gras</b>**"))).toBe("&lt;script&gt;alert(1)&lt;/script&gt; <strong>&lt;b&gt;gras&lt;/b&gt;</strong>");
  });

  test("le texte autour des marques est gardé, dans l'ordre", () => {
    const n = enLigne("avant **gras** milieu *it* après");
    expect(n).toHaveLength(5);
    expect(n[0]).toBe("avant ");
    expect(n[2]).toBe(" milieu ");
    expect(n[4]).toBe(" après");
  });

  test("chaque élément a une clé distincte, préfixée par la clé donnée", () => {
    const n = enLigne("**a** *b* [c](/c)", "p-3") as { key?: string }[];
    const cles = n.filter((x) => typeof x === "object").map((x) => x.key);
    expect(cles).toEqual(["p-3-0", "p-3-1", "p-3-2"]);
  });
});

describe("questions : une page de questions", () => {
  test("chaque intertitre est une question, ce qui suit sa réponse ; le texte d'avant, l'introduction", () => {
    const q = questions("Nos réponses.\n\n## Livrez-vous partout ?\nOui, dans les 24 gouvernorats.\n\n### Paiement ?\n- à la livraison\n- par carte");
    expect(q.intro).toEqual([{ genre: "p", texte: "Nos réponses." }]);
    expect(q.questions).toEqual([
      { question: `Livrez-vous partout${FINE}?`, reponse: [{ genre: "p", texte: "Oui, dans les 24 gouvernorats." }] },
      { question: `Paiement${FINE}?`, reponse: [{ genre: "ul", items: ["à la livraison", "par carte"] }] },
    ]);
  });

  test("sans intertitre : tout est introduction, aucune question", () => {
    expect(questions("Un texte.\n\nUn autre.")).toEqual({
      intro: [{ genre: "p", texte: "Un texte." }, { genre: "p", texte: "Un autre." }],
      questions: [],
    });
  });

  test("une question sans réponse garde une réponse vide", () => {
    expect(questions("## Seule ?").questions).toEqual([{ question: `Seule${FINE}?`, reponse: [] }]);
  });
});

describe("Enrichi et BlocsRendus : le rendu HTML", () => {
  test("un texte complet devient des balises sémantiques dans un conteneur à la classe donnée", () => {
    const rendu = renderToStaticMarkup(createElement(Enrichi, { source: "## Livraison\nPartout en **Tunisie**.\n\n- rapide\n- suivie\n\n1. commander\n\n### Retours\nSous 7 jours.", className: "page-texte" }));
    expect(rendu).toBe(
      '<div class="page-texte"><h2>Livraison</h2><p>Partout en <strong>Tunisie</strong>.</p><ul><li>rapide</li><li>suivie</li></ul><ol><li>commander</li></ol><h3>Retours</h3><p>Sous 7 jours.</p></div>',
    );
  });

  test("sans classe, le conteneur n'en porte pas", () => {
    expect(renderToStaticMarkup(createElement(Enrichi, { source: "Bonjour" }))).toBe("<div><p>Bonjour</p></div>");
  });

  test("la mise en forme en ligne est rendue dans les intertitres et les puces", () => {
    const rendu = renderToStaticMarkup(createElement(BlocsRendus, { blocs: blocs("## *Nouveau*\n- [voir](/nouveautes)"), cle: "x" }));
    expect(rendu).toBe('<h2><em>Nouveau</em></h2><ul><li><a href="/nouveautes">voir</a></li></ul>');
  });

  test("aucun bloc : rien n'est rendu", () => {
    expect(renderToStaticMarkup(createElement(BlocsRendus, { blocs: [], cle: "x" }))).toBe("");
  });
});
