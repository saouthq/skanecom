import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { decaleJour, deuxPeriodes, echelleRonde, evolutionPosition, periode, verdictIndexation, type JourLu } from "@/lib/search-console-chiffres";
import { assezMesuree, CLES_VITESSE, MESURES_MINIMUM, SEUILS_VITESSE, verdictAppareil, verdictVitesse, vitesseLisible } from "@/lib/vitesse";
import { adresseReferencable, proprieteSearchConsole } from "@/lib/seo";
import {
  bilanReferencement, domaineDe, liaisonSearchConsole, rangees, referencable, vitesseTelephone, type BoutiqueReferencement,
  manquesDits,
} from "@/lib/console/referencement";
import { SECTIONS, lignesJournal, valeursDe, type EtatReglages } from "@/lib/gestion/reglages";

/* Les chiffres de Google, lus (lib/search-console-chiffres.ts) : les sommes
   d'une période, la position pondérée par les apparitions, l'évolution,
   l'indexation. Puis ce que la console en fait pour toutes les boutiques
   (lib/console/referencement.ts), la vitesse en un mot (lib/vitesse.ts), la
   propriété saisie aux Réglages (lib/seo.ts, lib/gestion/reglages.ts). */

const ENV = ["NEXT_PUBLIC_SANS_INDEX", "NEXT_PUBLIC_DOMAINE_BOUTIQUES"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
afterAll(() => {
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
beforeEach(() => {
  delete process.env.NEXT_PUBLIC_SANS_INDEX;
  process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "skanecom.com";
});

const j = (jour: string, clics: number, apparitions: number, position: number | null, nom?: [number, number, number | null]): JourLu =>
  ({ jour, clics, apparitions, position, nom_clics: nom?.[0] ?? null, nom_apparitions: nom?.[1] ?? null, nom_position: nom?.[2] ?? null });

describe("periode — les chiffres de Google entre deux jours", () => {
  test("des sommes, le taux de clic, la position pondérée par les apparitions", () => {
    const p = periode([j("2026-12-01", 2, 20, 5, [1, 4, 2]), j("2026-12-02", 6, 60, 2, [3, 6, 1]), j("2026-12-09", 9, 9, 1)], "2026-12-01", "2026-12-05");
    expect(p).toEqual({ du: "2026-12-01", au: "2026-12-05", jours: 2, clics: 8, apparitions: 80, ctr: 0.1, position: 2.8, nom_clics: 4, nom_apparitions: 10, nom_position: 1.4 });
  });

  test("aucune apparition : ni taux ni position ; le nom jamais relevé : inconnu, pas zéro", () => {
    expect(periode([j("2026-12-01", 0, 0, null)], "2026-12-01", "2026-12-01")).toEqual({
      du: "2026-12-01", au: "2026-12-01", jours: 1, clics: 0, apparitions: 0, ctr: null, position: null, nom_clics: null, nom_apparitions: null, nom_position: null,
    });
    expect(periode([j("2026-12-01", 1, 10, 4, [0, 0, null])], "2026-12-01", "2026-12-01")).toMatchObject({ nom_clics: 0, nom_apparitions: 0, nom_position: null });
  });
});

describe("deuxPeriodes — les 28 derniers jours complets et les 28 d'avant", () => {
  const jours = Array.from({ length: 56 }, (_, i) => j(decaleJour("2026-10-11", i), 1, 10, i < 28 ? 9 : 6));
  test("chaque période, et chaque jour de la dernière", () => {
    const d = deuxPeriodes(jours, "2026-12-05", "2026-10-01");
    expect(d.courante).toMatchObject({ du: "2026-11-08", au: "2026-12-05", jours: 28, clics: 28, position: 6 });
    expect(d.precedente).toMatchObject({ du: "2026-10-11", au: "2026-11-07", jours: 28, position: 9 });
    expect(d.parJour).toHaveLength(28);
    expect(d.parJour[0]).toEqual({ jour: "2026-11-08", clics: 1, apparitions: 10, connu: true });
  });

  test("les 28 jours d'avant pas demandés à Google : on ne compare pas", () => {
    expect(deuxPeriodes(jours, "2026-12-05", "2026-10-20").precedente).toBeNull();
    expect(deuxPeriodes(jours, "2026-12-05", null).precedente).toBeNull();
  });

  test("un jour sans ligne : zéro s'il est suivi, inconnu avant le suivi", () => {
    const d = deuxPeriodes([j("2026-12-05", 3, 30, 4)], "2026-12-05", "2026-12-01", 7);
    expect(d.parJour.map((x) => [x.jour.slice(8), x.clics, x.connu])).toEqual([
      ["29", 0, false], ["30", 0, false], ["01", 0, true], ["02", 0, true], ["03", 0, true], ["04", 0, true], ["05", 3, true],
    ]);
    expect(deuxPeriodes([j("2026-12-05", 3, 30, 4)], "2026-12-05", null, 2).parJour.map((x) => x.connu)).toEqual([false, true]);
  });
});

describe("evolutionPosition — plus petite, c'est mieux", () => {
  test("des places de mieux, de moins bien, stable", () => {
    expect(evolutionPosition(6.8, 8)).toEqual({ sens: 1, texte: "1,2 place de mieux" });
    expect(evolutionPosition(10.5, 8)).toEqual({ sens: -1, texte: "2,5 places de moins bien" });
    expect(evolutionPosition(4.02, 4)).toEqual({ sens: 0, texte: "stable" });
  });
  test("sans l'une des deux : rien", () => {
    expect(evolutionPosition(null, 3)).toBeNull();
    expect(evolutionPosition(3, undefined)).toBeNull();
  });
});

describe("verdictIndexation — ce que veut dire le verdict de Google", () => {
  test("chaque verdict, et l'inconnu", () => {
    expect(verdictIndexation("PASS")).toEqual({ mot: "Dans Google", ton: "vert" });
    expect(verdictIndexation("PARTIAL")).toEqual({ mot: "Dans Google, avec des réserves", ton: "ambre" });
    expect(verdictIndexation("FAIL")).toEqual({ mot: "Refusée par Google", ton: "rouge" });
    expect(verdictIndexation("NEUTRAL")).toEqual({ mot: "Pas dans Google", ton: "ambre" });
    expect(verdictIndexation(null)).toEqual({ mot: "Pas encore vue par Google", ton: "neutre" });
    expect(verdictIndexation("VERDICT_UNSPECIFIED").ton).toBe("neutre");
  });
});

describe("echelleRonde et decaleJour", () => {
  test("le haut d'une échelle : 1, 2 ou 5 fois une puissance de dix", () => {
    expect([0, -3, Number.NaN, 1, 2, 3, 7, 10, 46, 130, 501, 2000].map(echelleRonde)).toEqual([1, 1, 1, 1, 2, 5, 10, 10, 50, 200, 1000, 2000]);
  });
  test("un jour décalé, mois et années franchis", () => {
    expect(decaleJour("2026-12-31", 1)).toBe("2027-01-01");
    expect(decaleJour("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("la vitesse, en un mot (lib/vitesse.ts)", () => {
  test("les seuils publics de Google, et la façon de les écrire", () => {
    expect(SEUILS_VITESSE).toEqual({ lcp: [2500, 4000], inp: [200, 500], cls: [0.1, 0.25] });
    expect(CLES_VITESSE).toEqual(["lcp", "inp", "cls"]);
    expect([vitesseLisible("lcp", 2600), vitesseLisible("inp", 180), vitesseLisible("cls", 0.05)]).toEqual(["2,6 s", "180 ms", "0,05"]);
    expect([verdictVitesse("lcp", 2500), verdictVitesse("lcp", 2501), verdictVitesse("inp", 600), verdictVitesse("cls", 0.25)]).toEqual(["rapide", "moyenne", "lente", "moyenne"]);
  });

  test("assez de pages vues : vingt au moins, et une valeur", () => {
    expect(MESURES_MINIMUM).toBe(20);
    expect([assezMesuree({ n: 20, p75: 1 }), assezMesuree({ n: 19, p75: 1 }), assezMesuree({ n: 50, p75: null }), assezMesuree(null)]).toEqual([true, false, false, false]);
  });

  test("le verdict d'un appareil : la pire des mesures assez fournies", () => {
    expect(verdictAppareil({ lcp: { n: 30, p75: 2000 }, inp: { n: 30, p75: 300 }, cls: { n: 30, p75: 0.3 } })).toEqual({ verdict: "lente", pire: "cls", pages: 30 });
    expect(verdictAppareil({ lcp: { n: 30, p75: 2000 }, inp: { n: 5, p75: 900 }, cls: { n: 30, p75: 0.01 } })).toEqual({ verdict: "rapide", pire: "lcp", pages: 30 });
    expect(verdictAppareil({ lcp: { n: 3, p75: 9000 }, inp: { n: 0, p75: null }, cls: { n: 2, p75: 0.5 } })).toEqual({ verdict: null, pire: null, pages: 3 });
  });
});

/* ---- La console : toutes les boutiques -------------------------------------- */

const VIDE = { n: 0, p75: null };
const boutique = (s: Partial<BoutiqueReferencement> = {}): BoutiqueReferencement => ({
  id: "b1", slug: "maymar", nom: "Maymar", statut: "active", demonstration: false, hote: "maymar.tn", type_domaine: "personnalise", eligible: true,
  google: true, bing: false, flux: true, propriete_forcee: null, rapport_mensuel: false, search_console: null, fiches: { total: 10, pretes: 7 },
  vitesse: { lcp: VIDE, inp: VIDE, cls: VIDE }, ...s,
});
const periode28 = (apparitions: number, clics: number) => ({ du: "2026-11-08", au: "2026-12-05", jours: 28, clics, apparitions, ctr: null, position: null, nom_clics: null, nom_apparitions: null, nom_position: null });

describe("la console → Référencement (lib/console/referencement.ts)", () => {
  test("le domaine : le sien, une adresse de la plateforme, l'aperçu, aucun", () => {
    expect(domaineDe(boutique())).toEqual({ hote: "maymar.tn", vrai: true, libelle: "Son domaine" });
    expect(domaineDe(boutique({ hote: "maymar.skanecom.com", type_domaine: "personnalise" }))).toMatchObject({ vrai: false, libelle: "Adresse de la plateforme" });
    expect(domaineDe(boutique({ type_domaine: "sous_domaine" }))).toMatchObject({ vrai: false, libelle: "Adresse de la plateforme" });
    expect(domaineDe(boutique({ hote: "maymar.exemple.workers.dev" }))).toMatchObject({ vrai: false, libelle: "Adresse de l'aperçu" });
    expect(domaineDe(boutique({ hote: null, type_domaine: null }))).toEqual({ hote: null, vrai: false, libelle: "Aucun domaine" });
  });

  test("référençable : la règle des vitrines (jamais une démonstration), et pourquoi pas", () => {
    expect(referencable(boutique())).toEqual({ oui: true, raison: null });
    expect(referencable(boutique({ demonstration: true }))).toEqual({ oui: false, raison: "Démonstration : jamais référencée" });
    expect(referencable(boutique({ statut: "en_preparation" })).raison).toBe("Pas encore ouverte");
    expect(referencable(boutique({ statut: "suspendue" })).raison).toBe("Suspendue");
    expect(referencable(boutique({ statut: "fermee" })).raison).toBe("Fermée");
    expect(referencable(boutique({ hote: null })).raison).toBe("Sans domaine");
    expect(referencable(boutique({ hote: "x.workers.dev" })).raison).toBe("Adresse de l'aperçu");
    process.env.NEXT_PUBLIC_SANS_INDEX = "1";
    expect(referencable(boutique()).raison).toBe("Environnement d'essai");
  });

  test("la liaison à Search Console, en un mot", () => {
    const sc = (etat: "reliee" | "introuvable" | "erreur", releve_le: string | null = null) =>
      boutique({ search_console: { etat, propriete: null, detail: null, essai_le: null, releve_le, au: null, periode: null } });
    expect(liaisonSearchConsole(boutique())).toEqual({ mot: "Jamais essayée", ton: "neutre" });
    expect(liaisonSearchConsole(sc("reliee"))).toEqual({ mot: "Reliée", ton: "vert" });
    expect(liaisonSearchConsole(sc("erreur"))).toEqual({ mot: "En erreur", ton: "rouge" });
    expect(liaisonSearchConsole(sc("introuvable"))).toEqual({ mot: "Pas ouverte à SkanEcom", ton: "ambre" });
    expect(liaisonSearchConsole(sc("introuvable", "2026-12-01T00:00:00Z"))).toEqual({ mot: "Plus lisible", ton: "ambre" });
  });

  test("la vitesse sur téléphone, en un mot", () => {
    expect(vitesseTelephone(boutique())).toBeNull();
    expect(vitesseTelephone(boutique({ vitesse: { lcp: { n: 40, p75: 3000 }, inp: VIDE, cls: VIDE } }))).toBe("moyenne");
  });

  test("l'ordre : les clientes ouvertes, les autres, puis les démonstrations ; par nom", () => {
    const l = rangees([boutique({ nom: "Zèbre", demonstration: true }), boutique({ nom: "Étoile", statut: "suspendue" }), boutique({ nom: "Bazar" }), boutique({ nom: "Atlas" })]);
    expect(l.map((b) => b.nom)).toEqual(["Atlas", "Bazar", "Étoile", "Zèbre"]);
  });

  test("le haut de la page : référençables, validées, reliées, et ce que Google leur a compté", () => {
    const reliee = (apparitions: number, clics: number) => ({ etat: "reliee" as const, propriete: "sc-domain:x", detail: null, essai_le: null, releve_le: null, au: null, periode: periode28(apparitions, clics) });
    expect(bilanReferencement([
      boutique({ search_console: reliee(500, 20) }),
      boutique({ google: false, search_console: { ...reliee(0, 0), periode: null } }),
      boutique({ search_console: { ...reliee(1, 1), etat: "introuvable" } }),
      boutique({ demonstration: true, search_console: reliee(9999, 999) }),
    ])).toEqual({ referencables: 3, google: 2, reliees: 2, apparitions: 500, clics: 20 });
  });
});

/* ---- La propriété saisie aux Réglages ---------------------------------------- */

describe("seo.search_console_propriete, saisie dans Réglages → Référencement", () => {
  test("mise en forme comme Search Console l'écrit", () => {
    expect(proprieteSearchConsole(" maymar.tn ")).toBe("sc-domain:maymar.tn");
    expect(proprieteSearchConsole("SC-DOMAIN: Maymar.TN")).toBe("sc-domain:maymar.tn");
    expect(proprieteSearchConsole("https://www.maymar.tn")).toBe("https://www.maymar.tn/");
    expect(proprieteSearchConsole("https://WWW.Maymar.tn/boutique")).toBe("https://www.maymar.tn/boutique/");
    expect(proprieteSearchConsole("http://maymar.tn/")).toBe("http://maymar.tn/");
    expect(proprieteSearchConsole("")).toBe("");
    // L'illisible reste tel quel : la base le refuse, et le dit.
    expect(proprieteSearchConsole("https://exa mple")).toBe("https://exa mple");
    expect(proprieteSearchConsole("ma boutique")).toBe("ma boutique");
  });

  test("une adresse de l'aperçu, ou tout un environnement d'essai, ne se référence pas", () => {
    expect([adresseReferencable("maymar.tn"), adresseReferencable(null), adresseReferencable("x.workers.dev")]).toEqual([true, true, false]);
    process.env.NEXT_PUBLIC_SANS_INDEX = "1";
    expect(adresseReferencable("maymar.tn")).toBe(false);
  });

  const formulaire = (champs: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(champs)) f.append(k, v);
    return f;
  };

  test("dans la section Référencement : la propriété mise en forme, le rapport mensuel (éteint décoché)", () => {
    expect(SECTIONS.referencement).toContainEqual({ cle: "seo.search_console_propriete", genre: "propriete" });
    expect(SECTIONS.referencement).toContainEqual({ cle: "seo.rapport_mensuel", genre: "booleen" });
    expect(valeursDe("referencement", formulaire({ "seo.search_console_propriete": "maymar.tn", "champ.seo.rapport_mensuel": "1" }), () => true))
      .toEqual({ "seo.search_console_propriete": "sc-domain:maymar.tn", "seo.rapport_mensuel": false });
    expect(valeursDe("referencement", formulaire({ "seo.rapport_mensuel": "1", "champ.seo.rapport_mensuel": "1" }), () => true))
      .toEqual({ "seo.rapport_mensuel": true });
  });

  test("le journal les nomme", () => {
    const ligne = (cle: string, avant: unknown, apres: unknown) => lignesJournal(
      { le: "2026-12-08T10:00:00Z", action: "reglages.modifier", cible: null, avant: { [cle]: avant }, apres: { [cle]: apres }, auteur: "Amira" } as EtatReglages["journal"][number],
      new Map(), new Map());
    expect(ligne("seo.rapport_mensuel", false, true)[0]).toStartWith("Rapport mensuel de Google");
    expect(ligne("seo.search_console_propriete", "", "sc-domain:maymar.tn")[0]).toStartWith("Propriété Search Console");
  });
});

test("ce qui manque aux fiches, du plus grave au moins grave (alpha, console N115)", () => {
  expect(manquesDits({ total: 19, pretes: 0, manques: { marque: 19, description: 10, photo: 1 } })).toEqual(["1 sans photo", "10 sans description, ou trop courte", "19 sans marque"]);
  expect(manquesDits({ total: 10, pretes: 10, manques: {} })).toEqual([]);
  expect(manquesDits({ total: 10, pretes: 9 })).toEqual([]);
});
