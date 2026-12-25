import { describe, expect, test } from "bun:test";
import { problemesReglages, photosDe, type ContenuApparence } from "@/lib/apparence";
import type { CadreBrut } from "@/lib/boutique";
import { finDeSection, gardeLaSuite, problemesAccueil, sectionMasquee, suiteDepuis, versBase, type AccueilGestion, type SectionBrute } from "@/lib/gestion/accueil";
import { dernierJourDe, estUnJour, jourLisible, jourTunis, lendemain } from "@/lib/jours";
import { definitionDe, estFini, sectionsDuJour, themeDeLaBoutique, type Section } from "@/lib/theme";

/* Les blocs datés (alpha, Nadia N104) : une promotion quitte l'accueil et l'annonce le lendemain de son dernier
   jour, et l'ouverture dit sa suite, sans que personne ne touche à rien. */

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { cadreDe } = await import("@/lib/boutique");

const LE_31 = new Date("2027-01-31T20:00:00Z"); // 21 h à Tunis, le dernier jour
const LE_1ER = new Date("2027-01-31T23:30:00Z"); // minuit et demi à Tunis, le lendemain
const defaut = definitionDe("editorial").sections;

describe("les jours", () => {
  test("le jour est celui de Tunis, pas celui du serveur", () => {
    expect(jourTunis(LE_31)).toBe("2027-01-31");
    expect(jourTunis(LE_1ER)).toBe("2027-02-01");
    expect(jourTunis()).toMatch(/^20\d\d-\d\d-\d\d$/);
  });
  test("un jour qui existe, et rien d'autre", () => {
    for (const v of ["2027-01-31", "2028-02-29"]) expect(estUnJour(v)).toBe(true);
    for (const v of ["2027-02-30", "2027-13-01", "0002-01-31", "31/01/2027", "", null, 20270131]) expect(estUnJour(v)).toBe(false);
  });
  test("« 31 janvier », l'année si elle change ; le dernier jour d'une promotion qui finit à minuit", () => {
    expect(jourLisible("2027-01-31", LE_31)).toBe("31 janvier");
    expect(jourLisible("2028-03-01", LE_31)).toBe("1er mars 2028");
    expect(jourLisible(`${new Date().getUTCFullYear()}-05-02`)).toBe("2 mai");
    expect(dernierJourDe("2027-01-31T23:00:00+00:00")).toBe("2027-01-31");
  });
});

describe("sectionsDuJour — l'accueil d'aujourd'hui", () => {
  const photo = { chemin: "nadia/accueil/robe.webp" };
  const promo: Section = { type: "hero", textes: { titre_fr: "−20 % sur les robes" }, image: photo, lien: "/categorie/robes", alignement: "fin", jusquau: "2027-01-31" };
  const rayons: Section = { type: "rayons", textes: {} };

  test("le dernier jour est compris ; le lendemain, le bloc s'en va et le suivant prend sa place", () => {
    const recit: Section = { type: "editorial", textes: { titre_fr: "Soldes" }, jusquau: "2027-01-31" };
    expect(estFini(recit, "2027-01-31")).toBe(false);
    expect(sectionsDuJour([recit, rayons], "2027-01-31", defaut)).toEqual([recit, rayons]);
    expect(sectionsDuJour([recit, rayons], "2027-02-01", defaut)).toEqual([rayons]);
    // Dans l'aperçu de l'éditeur, il garde son rang, vide.
    expect(sectionsDuJour([recit, rayons], "2027-02-01", defaut, true)).toEqual([{ type: "texte", textes: {} }, rayons]);
  });

  test("l'ouverture dit sa suite : ses textes, son lien, sa photo ou la même", () => {
    const apres = { textes: { titre_fr: "La collection d'hiver" }, lien: "/nouveautes" };
    expect(sectionsDuJour([{ ...promo, apres }, rayons], "2027-02-01", defaut)[0])
      .toEqual({ type: "hero", textes: apres.textes, image: photo, lien: "/nouveautes", alignement: "fin" });
    const autre = { chemin: "nadia/accueil/hiver.webp" };
    expect(sectionsDuJour([{ ...promo, apres: { ...apres, image: autre } }], "2027-02-01", defaut)[0]).toEqual({ type: "hero", textes: apres.textes, image: autre, lien: "/nouveautes" });
  });

  test("sans suite, la même photo sans un mot de la promotion : le nom de la boutique en tête, jamais un trou", () => {
    expect(sectionsDuJour([promo], "2027-02-01", defaut)).toEqual([{ type: "hero", textes: {}, image: photo, alignement: "fin" }]);
    const { image: _image, alignement: _a, ...nue } = promo;
    void _image; void _a;
    expect(sectionsDuJour([nue], "2027-02-01", defaut)).toEqual([{ type: "hero", textes: {} }]);
  });

  test("une bannière finie quitte la bande ; la dernière emporte la bande ; plus rien : l'accueil de la structure", () => {
    const vieille = { textes: { titre_fr: "Soldes" }, jusquau: "2027-01-31" }, neuve = { textes: { titre_fr: "Printemps" } };
    const bande = (diapos: Extract<Section, { type: "bannieres" }>["diapos"]): Section => ({ type: "bannieres", textes: {}, diapos });
    expect(sectionsDuJour([bande([vieille, neuve])], "2027-02-01", defaut)).toEqual([bande([neuve])]);
    expect(sectionsDuJour([bande([vieille]), rayons], "2027-02-01", defaut)).toEqual([rayons]);
    expect(sectionsDuJour([bande([vieille])], "2027-02-01", defaut)).toBe(defaut);
    const entiere = bande([vieille, neuve]);
    expect(sectionsDuJour([entiere], "2027-01-31", defaut)[0]).toBe(entiere);
    expect(sectionsDuJour([bande([])], "2027-02-01", defaut)).toEqual([bande([])]);
  });

  test("lus de la base : une date illisible ne compte pas, la suite est relue comme l'ouverture", () => {
    const lues = themeDeLaBoutique({ code: "editorial", sections: [
      { type: "hero", textes: { titre_fr: "Soldes" }, jusquau: "2027-01-31", apres: { textes: { titre_fr: "Hiver" }, lien: "/nouveautes", image: { chemin: "nadia/accueil/hiver.webp" } } },
      { type: "texte", textes: { titre_fr: "A" }, jusquau: "bientôt" },
      { type: "bannieres", diapos: [{ textes: { titre_fr: "B" }, jusquau: "2027-01-31" }, { textes: { titre_fr: "C" }, jusquau: "hier" }] },
      { type: "hero", textes: {}, jusquau: "2027-01-31", apres: {} },
    ] }).sections;
    expect(lues[0]).toEqual({ type: "hero", textes: { titre_fr: "Soldes" }, jusquau: "2027-01-31", apres: { textes: { titre_fr: "Hiver" }, lien: "/nouveautes", image: { chemin: "nadia/accueil/hiver.webp", detouree: false } } });
    expect(lues[1]).toEqual({ type: "texte", textes: { titre_fr: "A" } });
    expect((lues[2] as Extract<Section, { type: "bannieres" }>).diapos.map((d) => d.jusquau)).toEqual(["2027-01-31", undefined]);
    expect(lues[3]).toEqual({ type: "hero", textes: {}, jusquau: "2027-01-31", apres: { textes: {} } });
  });
});

describe("cadreDe — l'accueil et l'annonce du jour", () => {
  const brut = (reglages: Record<string, unknown>, sections: unknown[]): CadreBrut => ({
    boutique: { id: "b1", slug: "chez-nadia", nom: "Chez Nadia", langue_defaut: "fr", langues_actives: ["fr"], devise: "TND", hote_principal: null, nb_produits: 12 },
    configuration: { reglages, modules: [] }, theme: { code: "immersif", sections } as CadreBrut["theme"], categories: [], zones: [], tranches_poids: null,
  });
  test("l'annonce part le lendemain de son dernier jour, l'ouverture finie dit sa suite", () => {
    const b = brut({ "vitrine.annonce": "−20 % jusqu'à dimanche", "vitrine.annonce_jusquau": "2027-01-31" }, [{ type: "hero", textes: { titre_fr: "Soldes" }, jusquau: "2027-01-31", apres: { textes: { titre_fr: "Hiver" } } }]);
    const avant = cadreDe(b, false, "2027-01-31"), apres = cadreDe(b, false, "2027-02-01");
    expect(avant.annonce).toBe("−20 % jusqu'à dimanche");
    expect(apres.annonce).toBeNull();
    expect(avant.theme.sections[0].textes.titre_fr).toBe("Soldes");
    expect(apres.theme.sections[0].textes.titre_fr).toBe("Hiver");
    // Une date effacée : l'annonce reste.
    expect(cadreDe(brut({ "vitrine.annonce": "Bonjour", "vitrine.annonce_jusquau": "" }, []), false, "2027-02-01").annonce).toBe("Bonjour");
  });
});

describe("au backoffice — la date et la suite", () => {
  const hero = (x: Partial<SectionBrute>): SectionBrute => ({ cle: "s0", type: "hero", ...x });
  const infos = { code: "editorial", rayons: [], pages: [], avis: { actif: true, montrables: 9 }, marques: 9, produits: 9, en_avant: 0, catalogue: [] } as unknown as AccueilGestion;

  test("versBase envoie la date, et la suite de l'ouverture nettoyée ; sans date, la suite ne part pas", () => {
    expect(versBase([hero({ textes: { titre_fr: "Soldes" }, jusquau: "2027-01-31", apres: { textes: { titre_fr: " Hiver ", chapo_fr: "" }, lien: "/nouveautes", image: { chemin: "n/accueil/h.webp" } } })]))
      .toEqual([{ type: "hero", textes: { titre_fr: "Soldes" }, jusquau: "2027-01-31", apres: { textes: { titre_fr: "Hiver" }, lien: "/nouveautes", image: { chemin: "n/accueil/h.webp" } } }]);
    expect(versBase([hero({ jusquau: "2027-01-31", apres: { textes: { titre_fr: " " } } })])).toEqual([{ type: "hero", jusquau: "2027-01-31" }]);
    expect(versBase([hero({ jusquau: "", apres: { textes: { titre_fr: "Hiver" } } })])).toEqual([{ type: "hero" }]);
    expect(versBase([{ type: "texte", jusquau: "2027-01-31", apres: { textes: { titre_fr: "x" } } }])).toEqual([{ type: "texte", jusquau: "2027-01-31" }]);
    expect(versBase([{ type: "bannieres", diapos: [{ textes: { titre_fr: "A" }, jusquau: "2027-01-31" }] }])).toEqual([{ type: "bannieres", diapos: [{ textes: { titre_fr: "A" }, jusquau: "2027-01-31" }] }]);
  });
  test("ce que la base refuserait ne part pas", () => {
    for (const s of [
      hero({ jusquau: "2027-02-30" }), hero({ jusquau: "2027-01-31", apres: { lien: "//ailleurs" } }), hero({ jusquau: "2027-01-31", apres: { image: { chemin: "../x" } } }),
      { type: "bannieres", diapos: [{ jusquau: "demain" }] }, { type: "entrees", diapos: [{ jusquau: "2027-01-31" }] },
    ] as SectionBrute[]) expect(versBase([s])).toBeNull();
    expect(problemesAccueil([hero({ jusquau: "0002-01-31" })]).parSection.s0).toBe("Un dernier jour est illisible : choisissez-le de nouveau.");
    expect(problemesAccueil([hero({ jusquau: "2027-01-31", apres: { textes: { titre_fr: "x".repeat(601) } } })]).parSection.s0).toStartWith("Un texte dépasse");
    expect(problemesReglages({ "vitrine.annonce_jusquau": "demain" })["vitrine.annonce_jusquau"]).toBe("Choisissez un jour du calendrier.");
    expect(problemesReglages({ "vitrine.annonce_jusquau": "2027-01-31" })).toEqual({});
  });

  test("suiteDepuis reprend ce que l'ouverture en ligne disait avant ; rien si elle n'a pas changé ou finissait déjà", () => {
    const enLigne = [hero({ textes: { titre_fr: "Hiver" }, lien: "/nouveautes", image: { chemin: "n/h.webp" } })];
    expect(suiteDepuis(hero({ textes: { titre_fr: "Soldes" }, image: { chemin: "n/s.webp" } }), enLigne)).toEqual({ textes: { titre_fr: "Hiver" }, lien: "/nouveautes", image: { chemin: "n/h.webp" } });
    expect(suiteDepuis(hero({ textes: { titre_fr: "Soldes" }, image: { chemin: "n/h.webp" } }), enLigne)).toEqual({ textes: { titre_fr: "Hiver" }, lien: "/nouveautes" });
    expect(suiteDepuis(hero({}), [hero({ image: { chemin: "n/h.webp" } })])).toEqual({ textes: {}, image: { chemin: "n/h.webp" } });
    expect(suiteDepuis(enLigne[0], enLigne)).toBeUndefined();
    expect(suiteDepuis(hero({ textes: { titre_fr: "x" } }), [{ ...enLigne[0], jusquau: "2027-01-31" }])).toBeUndefined();
    expect(suiteDepuis(hero({}), null)).toBeUndefined();
  });
  test("« Ne garder que cette suite » : la promotion et sa date partent, la photo reste si la suite n'en a pas", () => {
    expect(gardeLaSuite(hero({ textes: { titre_fr: "Soldes" }, lien: "/x", image: { chemin: "n/s.webp" }, jusquau: "2027-01-31", apres: { textes: { titre_fr: "Hiver" }, lien: "/nouveautes" } })))
      .toEqual({ cle: "s0", type: "hero", textes: { titre_fr: "Hiver" }, lien: "/nouveautes", image: { chemin: "n/s.webp" } });
    expect(gardeLaSuite(hero({ jusquau: "2027-01-31", apres: { image: { chemin: "n/h.webp" } } }))).toEqual({ cle: "s0", type: "hero", textes: {}, image: { chemin: "n/h.webp" } });
    expect(gardeLaSuite(hero({ jusquau: "2027-01-31" }))).toEqual({ cle: "s0", type: "hero", textes: {} });
  });

  test("le plan dit ce que la date fait : jusqu'à quand, finie, et ce que les clients voient", () => {
    const recit: SectionBrute = { type: "texte", textes: { titre_fr: "Soldes" }, jusquau: "2027-01-31" };
    expect(finDeSection(recit, LE_31)).toBe("Jusqu'au 31 janvier");
    expect(sectionMasquee(recit, infos, "editorial", [], LE_31)).toBeNull();
    expect(finDeSection(recit, LE_1ER)).toBeNull();
    expect(sectionMasquee(recit, infos, "editorial", [], LE_1ER)).toBe("Finie le 31 janvier : vos clients ne la voient plus.");
    expect(finDeSection(hero({ jusquau: "2027-01-31" }), LE_1ER)).toBe("Finie le 31 janvier : vos clients voient la suite.");
    expect(sectionMasquee(hero({ jusquau: "2027-01-31" }), infos, "editorial", [], LE_1ER)).toBeNull();
    expect(finDeSection(hero({}))).toBeNull();
    const d = (jusquau?: string) => ({ textes: { titre_fr: "A" }, ...(jusquau ? { jusquau } : {}) });
    expect(sectionMasquee({ type: "bannieres", diapos: [d("2027-01-31")] }, infos, "editorial", [], LE_1ER)).toBe("Masquée : le dernier jour de toutes ses bannières est passé.");
    expect(sectionMasquee({ type: "bannieres", diapos: [d("2027-01-31"), d()] }, infos, "editorial", [], LE_1ER)).toBeNull();
  });
  test("les photos de la suite comptent parmi celles de l'accueil (on ne les efface pas du dépôt)", () => {
    const c = { sections: [hero({ image: { chemin: "n/s.webp" }, apres: { image: { chemin: "n/h.webp", chemin_portrait: "n/hp.webp" } } })] } as unknown as ContenuApparence;
    expect(photosDe(c)).toEqual(["n/s.webp", "n/h.webp", "n/hp.webp"]);
  });
});

test("la suite prend la place le lendemain du dernier jour, d'un mois ou d'une année à l'autre", () => {
  expect([lendemain("2027-01-31"), lendemain("2027-12-31"), lendemain("2028-02-28")]).toEqual(["2027-02-01", "2028-01-01", "2028-02-29"]);
});
