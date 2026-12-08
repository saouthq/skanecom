import { describe, expect, test } from "bun:test";
import { FORME_SLUG, LIMITES, SLUGS_RESERVES, problemesPage, slugDe } from "@/lib/pages-forme";

/* Les règles de la base (pages_boutique, migration 43) dites dans l'éditeur
   AVANT l'envoi, champ par champ. */

describe("slugDe — l'adresse tirée du titre", () => {
  test("« À propos de nous » → « a-propos-de-nous »", () => {
    expect(slugDe("À propos de nous")).toBe("a-propos-de-nous");
  });

  test("les accents tombent, les ligatures s'écrivent en deux lettres", () => {
    expect(slugDe("Été à Noël")).toBe("ete-a-noel");
    expect(slugDe("Cœur d'Œuvre")).toBe("coeur-d-oeuvre");
    expect(slugDe("Ex æquo, Æsop")).toBe("ex-aequo-aesop");
    expect(slugDe("Straße")).toBe("strasse");
  });

  test("l'apostrophe, droite ou typographique, sépare les mots", () => {
    expect(slugDe("L'été")).toBe("l-ete");
    expect(slugDe("L’été")).toBe("l-ete");
  });

  test("la ponctuation et les espaces répétés font un seul tiret, jamais en tête ni en queue", () => {
    expect(slugDe("  Questions   fréquentes (FAQ) !  ")).toBe("questions-frequentes-faq");
    expect(slugDe("--Livraison & retours--")).toBe("livraison-retours");
  });

  test("les chiffres restent", () => {
    expect(slugDe("Garantie 2 ans")).toBe("garantie-2-ans");
  });

  test("un titre sans lettre latine (en arabe) ne donne aucune adresse : elle est alors demandée", () => {
    expect(slugDe("من نحن")).toBe("");
    expect(problemesPage({ titre: "من نحن", slug: slugDe("من نحن"), corps: "" }).slug).toBe("L'adresse de la page est attendue.");
  });

  test("soixante caractères au plus, sans tiret pendant après la coupe", () => {
    const s = slugDe(`${"x".repeat(59)} yz`);
    expect(s).toBe("x".repeat(59));
    expect(slugDe("mot ".repeat(30)).length).toBeLessThanOrEqual(LIMITES.slug.max);
  });

  test("l'adresse tirée d'un titre a toujours la forme qu'attend la base", () => {
    for (const titre of ["À propos de nous", "L’été 2026 : nos nouveautés !", "Œuvres & co.", "a".repeat(100)]) {
      expect(FORME_SLUG.test(slugDe(titre))).toBe(true);
    }
  });
});

describe("FORME_SLUG — la forme d'une adresse", () => {
  test("des minuscules sans accent, des chiffres, des tirets simples entre les mots", () => {
    for (const s of ["a-propos", "faq", "garantie-2-ans", "x1"]) expect(FORME_SLUG.test(s)).toBe(true);
  });

  test("ni majuscule, ni accent, ni tiret en tête, en queue ou doublé, ni espace, ni barre", () => {
    for (const s of ["A-propos", "été", "-faq", "faq-", "a--b", "a b", "a/b", "a_b", ""]) expect(FORME_SLUG.test(s)).toBe(false);
  });
});

describe("problemesPage — ce que la base refuserait, champ par champ", () => {
  const bonne = { titre: "À propos", slug: "a-propos", corps: "Notre histoire." };

  test("une page conforme : aucun problème", () => {
    expect(problemesPage(bonne)).toEqual({});
  });

  test("un titre d'une lettre (espaces non comptés) est refusé", () => {
    expect(problemesPage({ ...bonne, titre: "  A  " }).titre).toBe("Un titre, de deux lettres au moins.");
    expect(problemesPage({ ...bonne, titre: "" }).titre).toBe("Un titre, de deux lettres au moins.");
    expect(problemesPage({ ...bonne, titre: "Ab" }).titre).toBeUndefined();
  });

  test("un titre de plus de 80 caractères est refusé, avec son compte", () => {
    expect(problemesPage({ ...bonne, titre: "a".repeat(80) }).titre).toBeUndefined();
    expect(problemesPage({ ...bonne, titre: "a".repeat(81) }).titre).toBe("80 caractères au plus (il en a 81).");
  });

  test("les espaces autour du titre ne comptent pas dans la limite", () => {
    expect(problemesPage({ ...bonne, titre: `  ${"a".repeat(80)}  ` }).titre).toBeUndefined();
  });

  test("une adresse vide (ou faite d'espaces) est demandée", () => {
    expect(problemesPage({ ...bonne, slug: "   " }).slug).toBe("L'adresse de la page est attendue.");
  });

  test("une adresse mal formée est expliquée par l'exemple", () => {
    expect(problemesPage({ ...bonne, slug: "À-propos" }).slug).toBe("Des minuscules sans accent, des chiffres et des tirets (« a-propos »).");
  });

  test("une adresse d'un seul caractère, ou de plus de 60, est refusée", () => {
    expect(problemesPage({ ...bonne, slug: "a" }).slug).toBe("De 2 à 60 caractères.");
    expect(problemesPage({ ...bonne, slug: "a".repeat(61) }).slug).toBe("De 2 à 60 caractères.");
    expect(problemesPage({ ...bonne, slug: "a".repeat(60) }).slug).toBeUndefined();
  });

  test("les adresses que la vitrine sert déjà sont refusées, avec la raison", () => {
    for (const s of SLUGS_RESERVES) {
      expect(problemesPage({ ...bonne, slug: s }).slug).toBe(`« /${s} » est déjà une page de la boutique : choisissez une autre adresse.`);
    }
  });

  test("les adresses réservées couvrent le catalogue, la commande, le compte et les pages légales", () => {
    for (const s of ["catalogue", "produit", "commande", "compte", "mentions-legales", "conditions-de-vente", "api"]) {
      expect(SLUGS_RESERVES).toContain(s);
    }
  });

  test("l'adresse est lue sans ses espaces autour", () => {
    expect(problemesPage({ ...bonne, slug: "  a-propos  " }).slug).toBeUndefined();
  });

  test("un texte de plus de 20 000 signes est refusé, la limite écrite à la française", () => {
    expect(problemesPage({ ...bonne, corps: "a".repeat(LIMITES.corps) }).corps).toBeUndefined();
    expect(problemesPage({ ...bonne, corps: "a".repeat(LIMITES.corps + 1) }).corps).toMatch(/^Texte trop long : 20\s000 signes au plus\.$/u);
  });

  test("plusieurs champs en cause : chacun a son message", () => {
    expect(Object.keys(problemesPage({ titre: "", slug: "", corps: "a".repeat(20_001) })).sort()).toEqual(["corps", "slug", "titre"]);
  });

  test("le titre et le texte se comptent en caractères, comme en base (char_length) : un émoji vaut un", () => {
    expect(problemesPage({ ...bonne, titre: "😀".repeat(41) }).titre).toBeUndefined();
    expect(problemesPage({ ...bonne, titre: `🧳 ${"a".repeat(78)}` }).titre).toBeUndefined();
    expect(problemesPage({ ...bonne, titre: "😀".repeat(81) }).titre).toBe("80 caractères au plus (il en a 81).");
    expect(problemesPage({ ...bonne, titre: "😀" }).titre).toBe("Un titre, de deux lettres au moins.");
    expect(problemesPage({ ...bonne, corps: `${"a".repeat(LIMITES.corps - 1)}🚚` }).corps).toBeUndefined();
    expect(problemesPage({ ...bonne, corps: `${"a".repeat(LIMITES.corps)}🚚` }).corps).toMatch(/^Texte trop long/);
  });
});

describe("SLUGS_RESERVES — les adresses que la vitrine sert déjà", () => {
  test("/conseils est à la vitrine (la liste des conseils) : une page ne la prend pas", () => {
    expect(SLUGS_RESERVES).toContain("conseils");
    expect(problemesPage({ titre: "Nos conseils", slug: "conseils", corps: "" }).slug).toBe("« /conseils » est déjà une page de la boutique : choisissez une autre adresse.");
  });
  test("les mêmes que la base (contrainte pages_slug_libre) : le panier, les favoris, la lettre…", () => {
    for (const s of ["panier", "favoris", "stats", "alerte-retour", "lettre"]) expect(SLUGS_RESERVES).toContain(s);
  });
});
