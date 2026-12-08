import { describe, expect, test } from "bun:test";
import {
  LIMITES_CONSEIL, champDuRefus, conseilNeuf, conseilsDe, contenuConseil, memesConseils, messageConseil, problemesConseil, resumeGoogle,
} from "@/lib/gestion/conseils";

/* Les conseils au backoffice (lib/gestion/conseils.ts, migration …_conseils) :
   ce que l'éditeur de la vitrine tient (des textes, jamais null), les règles
   de la base dites sous le champ avant l'envoi, le message d'un refus. */

const ID = "3f2b1c9e-0000-4000-8000-1234567890ab";

describe("contenuConseil — un conseil lu en base, tel que l'éditeur l'écrit", () => {
  test("les null deviennent des textes vides ; les listes, des listes d'identifiants", () => {
    expect(contenuConseil({
      titre_fr: "Choisir sa valise", chapo_fr: null, corps_fr: "## Le poids", couverture: null, couverture_alt_fr: null, auteur: null,
      produits: [ID, 3, null], rayons: null, meta_titre_fr: null, meta_description_fr: "Court.", publie: true,
    })).toEqual({
      titre_fr: "Choisir sa valise", chapo_fr: "", corps_fr: "## Le poids", couverture: null, couverture_alt_fr: "", auteur: "",
      produits: [ID], rayons: [], meta_titre_fr: "", meta_description_fr: "Court.", publie: true,
    });
  });
  test("une couverture vide est une absence ; rien de lisible : un conseil vide, hors ligne", () => {
    expect(contenuConseil({ couverture: "" }).couverture).toBeNull();
    expect(contenuConseil(null)).toEqual(contenuConseil({}));
    expect(contenuConseil({}).publie).toBe(false);
    expect(contenuConseil("texte").titre_fr).toBe("");
  });
});

describe("conseilsDe — ce que rend public.gestion_conseils, prêt pour l'écran", () => {
  test("chaque conseil : son état en ligne et son brouillon (ou rien), ses dates ; les produits et rayons à lier", () => {
    const g = conseilsDe({
      conseils: [
        { id: ID, slug: "choisir", version: 3, publie_le: "2026-12-08T09:00:00Z", modifie_le: "2026-12-08T09:00:00Z", en_ligne: { titre_fr: "Choisir", publie: true }, brouillon: { titre_fr: "Bien choisir" } },
        { id: "k2", slug: "neuf", version: "x", publie_le: null, modifie_le: "2026-12-08T10:00:00Z", en_ligne: { titre_fr: "Neuf" }, brouillon: null },
      ],
      produits: [{ id: "p1", slug: "valise", nom: "Valise", image: null, publie: true }],
      rayons: [{ id: "r1", slug: "valises", nom: "Valises", actif: true, parent: null }],
    });
    expect(g.conseils[0].en_ligne.publie).toBe(true);
    expect(g.conseils[0].brouillon?.titre_fr).toBe("Bien choisir");
    expect(g.conseils[0].version).toBe(3);
    expect(g.conseils[1]).toMatchObject({ slug: "neuf", version: 1, publie_le: null, brouillon: null });
    expect(g.produits).toHaveLength(1);
    expect(g.rayons[0].slug).toBe("valises");
  });
  test("rien de lisible : des listes vides", () => {
    expect(conseilsDe(null)).toEqual({ conseils: [], produits: [], rayons: [] });
    expect(conseilsDe({ conseils: "x" })).toEqual({ conseils: [], produits: [], rayons: [] });
  });
});

describe("conseilNeuf, memesConseils", () => {
  test("un conseil neuf : son titre (sans espaces au bord), en ligne à la publication, le reste à écrire", () => {
    const c = conseilNeuf("  Choisir sa valise cabine ");
    expect(c).toMatchObject({ titre_fr: "Choisir sa valise cabine", chapo_fr: "", corps_fr: "", publie: true, produits: [], rayons: [] });
  });
  test("deux contenus pareils sont les mêmes ; un mot de plus, non", () => {
    expect(memesConseils(conseilNeuf("A"), conseilNeuf("A"))).toBe(true);
    expect(memesConseils(conseilNeuf("A"), { ...conseilNeuf("A"), chapo_fr: "x" })).toBe(false);
  });
});

describe("problemesConseil — ce que la base refuserait, champ par champ", () => {
  const bon = { ...conseilNeuf("Comment choisir sa valise cabine"), chapo_fr: "Trois chiffres.", corps_fr: "## Le poids" };
  test("un conseil conforme : aucun problème", () => {
    expect(problemesConseil(bon)).toEqual({});
    expect(problemesConseil(bon, "choisir-sa-valise-cabine")).toEqual({});
  });
  test("le titre : deux lettres au moins, cent dix au plus", () => {
    expect(problemesConseil({ ...bon, titre_fr: " V " }).titre).toBe("Un titre, de deux lettres au moins.");
    expect(problemesConseil({ ...bon, titre_fr: "x".repeat(111) }).titre).toBe("110 caractères au plus (il en a 111).");
  });
  test("l'adresse, à la création : sa forme et sa longueur", () => {
    expect(problemesConseil(bon, "Choisir").slug).toContain("Des minuscules sans accent");
    expect(problemesConseil(bon, "a").slug).toBe("De 2 à 80 caractères.");
    expect(problemesConseil(bon, "a".repeat(81)).slug).toBe("De 2 à 80 caractères.");
  });
  test("le chapô, le texte, la description de l'image, l'auteur", () => {
    expect(problemesConseil({ ...bon, chapo_fr: "x".repeat(321) }).chapo).toContain("320 caractères au plus (il en a 321)");
    expect(problemesConseil({ ...bon, corps_fr: "x".repeat(LIMITES_CONSEIL.corps + 1) }).corps).toMatch(/^Texte trop long : 40\s000 signes au plus\.$/u);
    expect(problemesConseil({ ...bon, couverture_alt_fr: "x".repeat(201) }).couverture).toBe("La description de l'image : 200 caractères au plus.");
    expect(problemesConseil({ ...bon, auteur: "S" }).auteur).toContain("Un nom de 2 à 80 caractères");
    expect(problemesConseil({ ...bon, auteur: "x".repeat(81) }).auteur).toContain("ou rien (la boutique signe)");
    expect(problemesConseil({ ...bon, auteur: "   " })).toEqual({});
  });
  test("douze produits, six rayons au plus ; le titre et la description pour Google", () => {
    expect(problemesConseil({ ...bon, produits: Array.from({ length: 13 }, (_, i) => `p${i}`) }).produits).toBe("12 produits au plus.");
    expect(problemesConseil({ ...bon, rayons: Array.from({ length: 7 }, (_, i) => `r${i}`) }).rayons).toBe("6 rayons au plus.");
    expect(problemesConseil({ ...bon, meta_titre_fr: "x".repeat(71) }).seo_titre).toBe("70 caractères au plus.");
    expect(problemesConseil({ ...bon, meta_description_fr: "x".repeat(201) }).seo_description).toBe("200 caractères au plus.");
  });
});

describe("champDuRefus, messageConseil — le refus de la base, dit à l'équipe", () => {
  test("l'indice d'un champ le désigne ; un autre indice, aucun champ", () => {
    expect(champDuRefus("chapo")).toBe("chapo");
    expect(champDuRefus("seo_titre")).toBe("seo_titre");
    expect(champDuRefus("version")).toBeNull();
    expect(champDuRefus(null)).toBeNull();
    expect(champDuRefus(undefined)).toBeNull();
  });
  test("le rôle, la version, le thème : dits en clair ; le reste : le message de la base", () => {
    expect(messageConseil("role", "x")).toBe("Seuls le propriétaire et l'administrateur écrivent les conseils.");
    expect(messageConseil("version", "x")).toContain("modifié entre-temps");
    expect(messageConseil("theme", "x")).toContain("pas encore de thème");
    expect(messageConseil("slug", "Un autre conseil a déjà cette adresse")).toBe("Un autre conseil a déjà cette adresse");
    expect(messageConseil(undefined, "Inconnu")).toBe("Inconnu");
  });
});

describe("resumeGoogle — la description qu'écrit la vitrine sans celle pour Google : le chapô", () => {
  test("court : tel quel, sur une ligne", () => {
    expect(resumeGoogle("  Toutes nos valises\ncabine font 55 cm. ")).toBe("Toutes nos valises cabine font 55 cm.");
  });
  test("long : coupé au mot, avec des points de suspension", () => {
    const r = resumeGoogle(`${"mot ".repeat(60)}fin`);
    expect(r.endsWith("…")).toBe(true);
    expect(r.length).toBeLessThanOrEqual(160);
    expect(r).not.toContain("mo…");
  });
});
