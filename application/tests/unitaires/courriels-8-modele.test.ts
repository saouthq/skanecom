import { describe, expect, test } from "bun:test";
import { PILES, echappe, melange, rendre, type Contenu, type Marque } from "@/lib/courriels/modele";

/* La mise en page unique des e-mails : l'échappement, le mélange des teintes
   (aucune couleur calculée par la messagerie), et ce que rendre() écrit en
   HTML et en texte : l'en-tête, le récapitulatif, les encarts, le code, le
   bouton (seulement vers une adresse web), le pied. */

const marque = (p: Partial<Marque> = {}): Marque => ({
  nom: "Maymar",
  site: "https://maymar.tn",
  logo: null,
  couleurs: {
    fond: "#FAF8F5", surface: "#FFFFFF", surface2: "#F2EEE8", filet: "#E7E2DA",
    encre: "#141414", encreDoux: "#5F5A53", accent: "#7A5A3A",
  },
  bouton: { fond: "#141414", texte: "#FFFFFF" },
  angle: 4,
  titres: "serif",
  capitales: false,
  contact: null,
  ...p,
});

const contenu = (p: Partial<Contenu> = {}): Contenu => ({
  sujet: "Commande CMD-2026-00042 reçue — Maymar",
  apercu: "Merci !",
  titre: "Merci, votre commande est reçue",
  paragraphes: ["Votre commande est bien arrivée."],
  notes: [],
  raison: "Vous recevez cet e-mail parce que vous avez commandé sur Maymar.",
  ...p,
});

describe("echappe — rien de l'extérieur n'entre tel quel dans le HTML", () => {
  test("les cinq caractères dangereux sont remplacés par leurs entités", () => {
    expect(echappe(`<a href="x" title='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  });
  test("les accents, l'arabe et les espaces passent tels quels", () => {
    expect(echappe("Café Élise · مايمار  ")).toBe("Café Élise · مايمار  ");
  });
  test("une entité déjà écrite est échappée à nouveau (on montre le texte, pas l'entité)", () => {
    expect(echappe("&amp;")).toBe("&amp;amp;");
  });
  test("une chaîne vide reste vide", () => {
    expect(echappe("")).toBe("");
  });
});

describe("PILES — les polices de repli, posées dans des attributs style", () => {
  test("aucune pile ne contient de guillemet double (il fermerait l'attribut style)", () => {
    for (const pile of Object.values(PILES)) expect(pile.includes('"')).toBe(false);
  });
  test("chaque pile finit par une famille générique", () => {
    expect(PILES.serif.endsWith("serif")).toBe(true);
    expect(PILES.sans.endsWith("sans-serif")).toBe(true);
    expect(PILES.chiffres.endsWith("monospace")).toBe(true);
  });
});

describe("melange — la teinte mêlée ici, pas par la messagerie", () => {
  test("la part 1 rend la première couleur, la part 0 la seconde", () => {
    expect(melange("#000000", "#ffffff", 1)).toBe("#000000");
    expect(melange("#000000", "#ffffff", 0)).toBe("#ffffff");
  });
  test("à moitié, noir et blanc donnent le gris #808080 (127,5 arrondi à 128)", () => {
    expect(melange("#000000", "#FFFFFF", 0.5)).toBe("#808080");
  });
  test("8 % d'un accent sur le blanc donne une teinte très claire", () => {
    // 0,08 × 0 + 0,92 × 255 = 234,6 → 235 (eb)
    expect(melange("#000000", "#ffffff", 0.08)).toBe("#ebebeb");
  });
  test("la forme courte #RGB est comprise", () => {
    expect(melange("#f00", "#000", 1)).toBe("#ff0000");
    expect(melange("#fff", "#000000", 0.5)).toBe("#808080");
  });
  test("le dièse est facultatif et les espaces autour sont ignorés", () => {
    expect(melange(" ff0000 ", "#0000ff", 1)).toBe("#ff0000");
  });
  test("une couleur illisible rend la seconde telle quelle", () => {
    expect(melange("rouge", "#123456", 0.5)).toBe("#123456");
    expect(melange("#123456", "bleu", 0.5)).toBe("bleu");
    expect(melange("#12345", "#ABCDEF", 0.5)).toBe("#ABCDEF");
  });
  test("le résultat est toujours en minuscules sur sept caractères", () => {
    const x = melange("#ABCDEF", "#123456", 0.3);
    expect(x).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("rendre — l'enveloppe du HTML", () => {
  test("un document HTML complet, en français, clair seulement", () => {
    const { html } = rendre(marque(), contenu());
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain('<html lang="fr">');
    expect(html).toContain('<meta name="color-scheme" content="light">');
    expect(html.trim().endsWith("</html>")).toBe(true);
  });
  test("le sujet est rendu tel quel, mais échappé dans la balise title", () => {
    const c = rendre(marque(), contenu({ sujet: "Soldes <-50 %> & plus" }));
    expect(c.sujet).toBe("Soldes <-50 %> & plus");
    expect(c.html).toContain("<title>Soldes &lt;-50 %&gt; &amp; plus</title>");
  });
  test("l'aperçu est caché en tête du corps, échappé", () => {
    const { html } = rendre(marque(), contenu({ apercu: "Merci <3" }));
    expect(html).toContain('<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Merci &lt;3');
  });
  test("le fond de la page et la bordure haute de la carte prennent les couleurs de la marque", () => {
    const { html } = rendre(marque(), contenu());
    expect(html).toContain("background:#FAF8F5;");
    expect(html).toContain("border-top:3px solid #7A5A3A;");
  });
});

describe("rendre — l'en-tête : le logo, ou le nom", () => {
  test("sans logo, le nom est composé et renvoie au site (adresse normalisée)", () => {
    const { html } = rendre(marque(), contenu());
    expect(html).toContain('<a href="https://maymar.tn/" style="text-decoration:none;color:#141414;"><span');
    expect(html).toContain(">Maymar</span></a>");
  });
  test("en capitales, le nom de l'en-tête est en majuscules françaises (accents gardés)", () => {
    const { html, texte } = rendre(marque({ nom: "Café Élise", capitales: true }), contenu());
    expect(html).toContain(">CAFÉ ÉLISE</span>");
    expect(html).toContain("letter-spacing:2px");
    // Le pied et la version texte gardent le nom tel qu'écrit.
    expect(texte.split("\n")[0]).toBe("Café Élise");
  });
  test("un nom avec des balises est échappé, jamais interprété", () => {
    const { html } = rendre(marque({ nom: "<script>alert(1)</script>" }), contenu());
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
  test("un logo en image a 30 px de haut et une largeur d'après sa proportion", () => {
    const { html } = rendre(marque({ logo: { url: "https://fichiers.skanecom.tn/maymar/logo.png", ratio: 5 } }), contenu());
    expect(html).toContain('<img src="https://fichiers.skanecom.tn/maymar/logo.png" width="150" height="30" alt="Maymar"');
  });
  test("la largeur du logo est bornée à 220 px (proportion très allongée)", () => {
    const { html } = rendre(marque({ logo: { url: "https://f.tn/l.png", ratio: 100 } }), contenu());
    expect(html).toContain('width="220" height="30"');
  });
  test("un logo très étroit garde au moins une demi-hauteur de large (15 px)", () => {
    const { html } = rendre(marque({ logo: { url: "https://f.tn/l.png", ratio: 0.1 } }), contenu());
    expect(html).toContain('width="15" height="30"');
  });
  test("un logo dont l'adresse n'est pas web (javascript:) est écarté : le nom le remplace", () => {
    const { html } = rendre(marque({ logo: { url: "javascript:alert(1)", ratio: 4 } }), contenu());
    expect(html).not.toContain("<img");
    expect(html).not.toContain("javascript:");
    expect(html).toContain(">Maymar</span>");
  });
  test("un site qui n'est pas une adresse web n'est jamais mis en lien", () => {
    const { html } = rendre(marque({ site: "javascript:alert(1)" }), contenu());
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<a href");
  });
  test("sans site, ni l'en-tête ni le pied ne sont des liens", () => {
    const { html } = rendre(marque({ site: null }), contenu());
    expect(html).not.toContain("<a href");
  });
});

describe("rendre — les angles et les titres", () => {
  test("l'angle est borné entre 0 et 16 px", () => {
    expect(rendre(marque({ angle: 40 }), contenu()).html).toContain("border-radius:16px;");
    expect(rendre(marque({ angle: -3 }), contenu()).html).toContain("border-radius:0px;");
    expect(rendre(marque({ angle: 10 }), contenu()).html).toContain("border-radius:10px;");
  });
  test("des titres à empattements : Georgia en 32 px", () => {
    const { html } = rendre(marque({ titres: "serif" }), contenu());
    expect(html).toContain(`font:400 32px/1.15 ${PILES.serif}`);
    expect(html).toContain(".c-titre { font-size: 28px !important; }");
  });
  test("des titres sans empattements : la pile système en 26 px gras", () => {
    const { html } = rendre(marque({ titres: "sans" }), contenu());
    expect(html).toContain(`font:800 26px/1.2 ${PILES.sans}`);
    expect(html).toContain(".c-titre { font-size: 23px !important; }");
  });
  test("le titre est échappé", () => {
    const { html } = rendre(marque(), contenu({ titre: "Prix « 189,000 TND » & <b>" }));
    expect(html).toContain("Prix « 189,000 TND » &amp; &lt;b&gt;</h1>");
  });
});

describe("rendre — les paragraphes", () => {
  test("un retour à la ligne dans un paragraphe devient <br> (la signature d'une lettre)", () => {
    const { html } = rendre(marque(), contenu({ paragraphes: ["Bonne journée,\nL'équipe Maymar"] }));
    expect(html).toContain("Bonne journée,<br>L&#39;équipe Maymar</p>");
  });
  test("chaque paragraphe est un <p>, dans l'ordre", () => {
    const { html } = rendre(marque(), contenu({ paragraphes: ["Premier", "Second"] }));
    expect(html.indexOf(">Premier</p>")).toBeLessThan(html.indexOf(">Second</p>"));
  });
});

describe("rendre — le récapitulatif d'une commande", () => {
  const recapitulatif: Contenu["recapitulatif"] = {
    lignes: [
      { nom: "Valise cabine", detail: "Noir", quantite: 2, montant: "178,000 TND" },
      { nom: "Sac <cuir>", detail: null, quantite: 1, montant: "89,000 TND" },
    ],
    totaux: [
      { libelle: "Sous-total", montant: "267,000 TND" },
      { libelle: "Total", montant: "274,000 TND", fort: true },
    ],
  };
  test("chaque ligne porte son détail et sa quantité, le montant à droite", () => {
    const { html } = rendre(marque(), contenu({ recapitulatif }));
    expect(html).toContain("Valise cabine<br>");
    expect(html).toContain(">Noir · × 2</span>");
    expect(html).toContain(">× 1</span>");
    expect(html).toContain("Sac &lt;cuir&gt;");
    expect(html).toContain(">178,000 TND</td>");
  });
  test("le total fort est en gras, les autres en retrait", () => {
    const { html } = rendre(marque(), contenu({ recapitulatif }));
    expect(html).toMatch(/font:700 16px\/1\.4[^"]*color:#141414;">Total<\/td>/);
    expect(html).toMatch(/font:400 14px\/1\.4[^"]*color:#5F5A53;">Sous-total<\/td>/);
  });
  test("la version texte écrit « 2 × Valise cabine (Noir) — 178,000 TND » puis les totaux", () => {
    const { texte } = rendre(marque(), contenu({ recapitulatif }));
    expect(texte).toContain("2 × Valise cabine (Noir) — 178,000 TND\n1 × Sac <cuir> — 89,000 TND\nSous-total : 267,000 TND\nTotal : 274,000 TND\n");
  });
  test("sans récapitulatif, aucun tableau de lignes", () => {
    const { html } = rendre(marque(), contenu());
    expect(html).not.toContain("× ");
  });
});

describe("rendre — les encarts teintés", () => {
  test("le fond de l'encart est 8 % de l'accent sur la surface, mêlé ici", () => {
    const m = marque({ couleurs: { ...marque().couleurs, accent: "#000000", surface: "#FFFFFF" } });
    const { html } = rendre(m, contenu({ encarts: [{ titre: "Livraison", lignes: ["Amel B."] }] }));
    expect(html).toContain("background:#ebebeb;");
    expect(html).not.toContain("color-mix");
  });
  test("titre et lignes sont échappés ; la version texte écrit « Titre : » puis les lignes", () => {
    const { html, texte } = rendre(marque(), contenu({ encarts: [{ titre: "Paiement", lignes: ["À la livraison, en espèces : 274,000 TND.", "<rien>"] }] }));
    expect(html).toContain(">Paiement</p>");
    expect(html).toContain("&lt;rien&gt;</p>");
    expect(texte).toContain("Paiement :\nÀ la livraison, en espèces : 274,000 TND.\n<rien>\n");
  });
  test("une liste d'encarts vide n'écrit rien", () => {
    const sans = rendre(marque(), contenu()).html;
    expect(rendre(marque(), contenu({ encarts: [] })).html).toBe(sans);
  });
});

describe("rendre — le code", () => {
  test("le code est écrit en grand, sa légende dessous, avec une bordure à 28 % de l'accent", () => {
    const m = marque({ couleurs: { ...marque().couleurs, accent: "#000000", surface: "#FFFFFF" } });
    const { html, texte } = rendre(m, contenu({ code: "482913", codeLegende: "À usage unique" }));
    expect(html).toContain('letter-spacing:12px;color:#141414;padding-left:12px;">482913</span>');
    expect(html).toContain(">À usage unique</p>");
    // 0,28 × 0 + 0,72 × 255 = 183,6 → 184 (b8)
    expect(html).toContain("border:1px solid #b8b8b8;");
    expect(texte).toContain("\n482913\nÀ usage unique\n\n");
  });
  test("un code sans légende n'écrit pas de légende", () => {
    const { texte } = rendre(marque(), contenu({ code: "123456", notes: ["Consigne"] }));
    expect(texte).toContain("\n123456\n\nConsigne\n");
  });
});

describe("rendre — le bouton et le lien de secours", () => {
  test("un bouton vers une adresse web : un lien plein, son libellé et une flèche", () => {
    const { html, texte } = rendre(marque(), contenu({ bouton: { libelle: "Voir ma commande", url: "https://maymar.tn/compte" } }));
    expect(html).toContain('<a href="https://maymar.tn/compte" style="display:block;');
    expect(html).toContain(">Voir ma commande&nbsp;&rarr;</a>");
    expect(html).toContain("background:#141414;");
    expect(texte).toContain("Voir ma commande : https://maymar.tn/compte\n");
  });
  test("les & de l'adresse sont échappés dans l'attribut href", () => {
    const { html } = rendre(marque(), contenu({ bouton: { libelle: "Suivre", url: "https://maymar.tn/suivi?a=1&b=2" } }));
    expect(html).toContain('href="https://maymar.tn/suivi?a=1&amp;b=2"');
  });
  test("un bouton vers « javascript: » ou une adresse illisible n'est pas écrit, ni en HTML ni en texte", () => {
    for (const url of ["javascript:alert(1)", "data:text/html,x", "pas une adresse", "/compte"]) {
      const { html, texte } = rendre(marque({ site: null }), contenu({ bouton: { libelle: "Cliquez", url }, lienSecours: "Le bouton ne s'ouvre pas ?" }));
      expect(html).not.toContain("Cliquez");
      expect(html).not.toContain("Le bouton ne s");
      expect(texte).not.toContain("Cliquez");
    }
  });
  test("le lien de secours redonne l'adresse en clair sous le bouton", () => {
    const { html } = rendre(marque(), contenu({
      bouton: { libelle: "Choisir mon mot de passe", url: "https://app.skanecom.tn/bienvenue?jeton=abc" },
      lienSecours: "Le bouton ne s'ouvre pas ?",
    }));
    expect(html).toContain(">Le bouton ne s&#39;ouvre pas ?</p>");
    expect(html).toContain('style="color:#5F5A53;">https://app.skanecom.tn/bienvenue?jeton=abc</a>');
  });
  test("sans bouton, le lien de secours n'est pas écrit", () => {
    const { html } = rendre(marque(), contenu({ lienSecours: "Le bouton ne s'ouvre pas ?" }));
    expect(html).not.toContain("Le bouton ne s");
  });
});

describe("rendre — les notes et le pied", () => {
  test("les notes sont écrites sous un filet, dans l'ordre", () => {
    const { html, texte } = rendre(marque(), contenu({ notes: ["Ce lien ne sert qu'une fois.", "Ignorez ce message."] }));
    expect(html).toContain("border-top:1px solid #E7E2DA;");
    expect(html.indexOf("Ce lien ne sert")).toBeLessThan(html.indexOf("Ignorez ce message."));
    expect(texte).toContain("Ce lien ne sert qu'une fois.\n\nIgnorez ce message.\n\n—");
  });
  test("sans notes, aucun filet de notes", () => {
    expect(rendre(marque(), contenu()).html).not.toContain("padding-top:20px;border-top");
  });
  test("le pied porte le nom (en lien vers le site), le contact et la raison", () => {
    const { html } = rendre(marque({ contact: "Téléphone +216 71 234 567" }), contenu());
    expect(html).toContain('<a href="https://maymar.tn/" style="color:#141414;text-decoration:none;">Maymar</a></p>');
    expect(html).toContain(">Téléphone +216 71 234 567</p>");
    expect(html).toContain(">Vous recevez cet e-mail parce que vous avez commandé sur Maymar.</p>");
  });
  test("le lien de désinscription d'une adresse web est écrit en pied, souligné", () => {
    const url = "https://maymar.tn/lettre?j=abc&a=desinscrire";
    const { html, texte } = rendre(marque(), contenu({ desinscription: { texte: "Ne plus recevoir cette lettre", url } }));
    expect(html).toContain('<a href="https://maymar.tn/lettre?j=abc&amp;a=desinscrire" style="color:#5F5A53;text-decoration:underline;">Ne plus recevoir cette lettre</a>');
    expect(texte).toContain(`Ne plus recevoir cette lettre : ${url}`);
  });
  test("un lien de désinscription qui n'est pas web n'est pas mis en lien", () => {
    const { html } = rendre(marque(), contenu({ desinscription: { texte: "Ne plus recevoir", url: "javascript:alert(1)" } }));
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("Ne plus recevoir");
  });
  test("« propulsé par » est écrit en petit, d'une encre douce fondue à 75 % dans le fond", () => {
    const { html, texte } = rendre(marque(), contenu({ propulse: "Boutique propulsée par SkanEcom" }));
    expect(html).toContain(`color:${melange("#5F5A53", "#FAF8F5", 0.75)};">Boutique propulsée par SkanEcom</p>`);
    expect(texte.endsWith("Boutique propulsée par SkanEcom")).toBe(true);
  });
});

describe("rendre — la version texte, toujours présente", () => {
  test("l'ordre : nom, titre, paragraphes, bouton, notes, tiret, contact, raison", () => {
    const { texte } = rendre(marque({ contact: "WhatsApp +216 20 123 456" }), contenu({
      paragraphes: ["Un.", "Deux."],
      bouton: { libelle: "Voir", url: "https://maymar.tn/compte" },
      notes: ["Note."],
    }));
    expect(texte).toBe([
      "Maymar", "",
      "Merci, votre commande est reçue", "",
      "Un.", "", "Deux.", "",
      "Voir : https://maymar.tn/compte", "",
      "Note.", "",
      "—",
      "WhatsApp +216 20 123 456",
      "Vous recevez cet e-mail parce que vous avez commandé sur Maymar.",
    ].join("\n"));
  });
  test("le texte n'est pas échappé (ce n'est pas du HTML)", () => {
    const { texte } = rendre(marque({ nom: "A & B" }), contenu({ titre: "<Bienvenue>" }));
    expect(texte.startsWith("A & B\n\n<Bienvenue>\n")).toBe(true);
  });
});
