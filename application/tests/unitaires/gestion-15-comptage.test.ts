import { describe, expect, test } from "bun:test";
import { apresEnvoi, cleComptage, ecritComptage, garde, litComptage, litVus, oublie, phraseARecompter, reprend } from "@/lib/gestion/comptage";
import { QUANTITE, quantiteIllisible, saisieQuantite } from "@/lib/gestion/quantite";
import { jourDeStock, nomDuJour } from "@/lib/gestion/stock-au";

/* L'inventaire de Mourad (alpha, N068) : un comptage qui survit à la page, une quantité qui ne ment pas,
   et le stock au 31 décembre. */

const T = Date.UTC(2027, 0, 4, 9, 0);
const JOUR = 86_400_000;

describe("une quantité tapée", () => {
  test("ce qui n'est pas un nombre entier reste tel quel, et se dit faux", () => {
    for (const t of ["2,5", "2.5", "-3", "douze", "6191234567890"]) {
      expect(QUANTITE.test(saisieQuantite(t))).toBe(false);
      expect(quantiteIllisible(saisieQuantite(t))).toBe(true);
    }
    expect(saisieQuantite("2,5")).toBe("2,5");
  });
  test("les espaces et les chiffres arabes se lisent", () => {
    expect(saisieQuantite(" 1 200 ")).toBe("1200");
    expect(saisieQuantite("٢٥")).toBe("25");
    expect(quantiteIllisible("")).toBe(false);
    expect(quantiteIllisible(undefined)).toBe(false);
  });
});

describe("le comptage gardé sur l'appareil", () => {
  const lignes = [{ variante_id: "a", attendu: 5 }, { variante_id: "b", attendu: 2 }, { variante_id: "c", attendu: 9 }];
  const compte = () => garde(garde({ cases: {} }, "a", "5", 5, T), "b", "1", 2, T + 60_000);

  test("compté, fermé, repris", () => {
    const c = litComptage(ecritComptage(compte()), T + JOUR);
    expect(reprend(c, lignes)).toEqual({ comptes: { a: "5", b: "1" }, bouge: [], le: T + 60_000 });
  });
  test("le stock d'un article a bougé depuis : il est à recompter", () => {
    expect(reprend(compte(), [{ variante_id: "a", attendu: 4 }, ...lignes.slice(1)])).toEqual({ comptes: { b: "1" }, bouge: ["a"], le: T + 60_000 });
  });
  test("vidée ou illisible, une case ne se garde pas", () => {
    expect(Object.keys(garde(compte(), "a", "", 5, T).cases)).toEqual(["b"]);
    expect(Object.keys(garde(compte(), "a", "2,5", 5, T).cases)).toEqual(["b"]);
  });
  test("enregistré : ce qui est parti s'efface, le reste (un autre rayon) se garde", () => {
    const c = { ...garde(compte(), "z", "7", 7, T), envoi: ["a", "b"] };
    expect(Object.keys(apresEnvoi(c, "ok").cases)).toEqual(["z"]);
    // Refusé, ou page rouverte sans réponse : rien ne se perd.
    expect(Object.keys(apresEnvoi(c, "erreur").cases)).toEqual(["a", "b", "z"]);
    expect(Object.keys(apresEnvoi(c, null).cases)).toEqual(["a", "b", "z"]);
    // « ok » resté dans l'adresse, et un nouveau comptage commencé : il n'est pas effacé.
    expect(Object.keys(apresEnvoi(compte(), "ok").cases)).toEqual(["a", "b"]);
  });
  test("l'envoi parti avant que la page ne se ferme se relit avec le comptage", () => {
    const c = { ...compte(), envoi: ["a"] };
    expect(litComptage(ecritComptage(c), T + JOUR).envoi).toEqual(["a"]);
    expect(litComptage(JSON.stringify({ ...c, envoi: ["a", 3, null] }), T + JOUR).envoi).toEqual(["a"]);
  });
  test("au bout d'une semaine, ou abîmé : oublié", () => {
    expect(litComptage(ecritComptage(compte()), T + 8 * JOUR)).toEqual({ cases: {} });
    for (const brut of [null, "", "{", "[]", "{\"cases\":{\"a\":[\"2,5\",1,1]}}", "{\"cases\":3}"]) expect(litComptage(brut, T).cases).toEqual({});
  });
  test("rien à garder : la clé s'efface", () => {
    expect(ecritComptage(oublie(compte(), ["a", "b"]))).toBeNull();
    expect(cleComptage("bou", null)).not.toBe(cleComptage("bou", "sfax"));
  });
});

describe("le stock à une date", () => {
  test("d'office, la fin du mois dernier ; les jours qu'on demande, sans doublon", () => {
    expect(jourDeStock(undefined, "2027-01-04")).toEqual({ le: "2026-12-31", choix: [{ le: "2026-12-31", libelle: "31 décembre 2026" }, { le: "2027-01-04", libelle: "Aujourd'hui" }] });
    expect(jourDeStock(undefined, "2026-12-23").choix.map((c) => c.le)).toEqual(["2026-11-30", "2025-12-31", "2026-12-23"]);
  });
  test("un jour qui n'existe pas, ou à venir : la fin du mois dernier", () => {
    expect(jourDeStock("2026-02-28", "2027-01-04").le).toBe("2026-02-28");
    for (const d of ["2026-02-30", "2027-01-05", "hier", "26-12-31"]) expect(jourDeStock(d, "2027-01-04").le).toBe("2026-12-31");
  });
  test("le premier du mois", () => { expect(nomDuJour("2027-01-01")).toBe("1er janvier 2027"); });
});

test("ce que l'écran attendait part avec le comptage ; illisible, il ne dit rien", () => {
  expect(litVus('{"a":15,"b":0,"c":2.5,"d":"7","e":1e9}')).toEqual({ a: 15, b: 0 });
  for (const faux of [null, undefined, "", "{", "[1]", "3"]) expect(litVus(faux)).toBeNull();
});

test("vendue pendant qu'on comptait : la phrase nomme ce qui est à recompter", () => {
  expect(phraseARecompter([])).toBe("");
  expect(phraseARecompter(["Casque chantier"])).toBe("À recompter, son stock a bougé pendant le comptage : Casque chantier.");
  expect(phraseARecompter(["A", "B"])).toBe("À recompter, leur stock a bougé pendant le comptage : A, B.");
  expect(phraseARecompter(["A", "B", "C", "D", "E"])).toBe("À recompter, leur stock a bougé pendant le comptage : A, B, C, D et 1 autre.");
  expect(phraseARecompter(["A", "B", "C", "D", "E", "F"])).toContain(" et 2 autres.");
});
