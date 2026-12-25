import { describe, expect, test } from "bun:test";
import { attendTrop, depuis, lesPlusVieuxDabord, phraseAttente } from "@/lib/gestion/attente";

/** Depuis quand il attend (alpha, Mourad N101). */
const MAINTENANT = new Date("2027-03-01T09:07:00+01:00");
const ilYA = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000).toISOString();

test("depuis quand : minutes, heures, jours", () => {
  expect(depuis(MAINTENANT.toISOString(), MAINTENANT)).toBe("1\u00a0min");
  expect(depuis(ilYA(0.5), MAINTENANT)).toBe("30\u00a0min");
  expect(depuis(ilYA(30), MAINTENANT)).toBe("30\u00a0h");
  expect(depuis(ilYA(21 * 24), MAINTENANT)).toBe("21\u00a0jours");
});

test("la phrase dit qui attend, et quoi", () => {
  expect(phraseAttente(1, ilYA(21 * 24), "votre appel", MAINTENANT)).toBe("Il attend votre appel depuis 21\u00a0jours.");
  expect(phraseAttente(3, ilYA(5), "une réponse", MAINTENANT)).toBe("Le plus ancien attend une réponse depuis 5\u00a0h.");
});

test("trop longtemps : trois jours", () => {
  expect(attendTrop(ilYA(71), MAINTENANT)).toBe(false);
  expect(attendTrop(ilYA(72), MAINTENANT)).toBe(true);
  expect(attendTrop(null, MAINTENANT)).toBe(false);
  expect(attendTrop(undefined, MAINTENANT)).toBe(false);
});

describe("l'ordre du matin", () => {
  const cles = (t: { cle: string }[]) => t.map((x) => x.cle).join(" ");
  test("Leïla, 21 jours, passe de la huitième ligne à la première ; un devis de cinq jours la suit", () => {
    const taches = [{ cle: "a_confirmer" }, { cle: "a_preparer" }, { cle: "en_livraison", alerte: true }, { cle: "devis", attend: ilYA(5 * 24) }, { cle: "sav", attend: ilYA(21 * 24) }, { cle: "avis" }];
    expect(cles(lesPlusVieuxDabord(taches, MAINTENANT))).toBe("sav devis a_confirmer a_preparer en_livraison avis");
  });
  test("les alertes de tête restent en tête", () => {
    expect(cles(lesPlusVieuxDabord([{ cle: "non_recue", alerte: true }, { cle: "a_confirmer" }, { cle: "sav", attend: ilYA(100) }], MAINTENANT))).toBe("non_recue sav a_confirmer");
  });
  test("d'hier : chacun garde sa place", () => {
    const taches = [{ cle: "a_confirmer" }, { cle: "sav", attend: ilYA(20) }, { cle: "avis", attend: null }];
    expect(cles(lesPlusVieuxDabord(taches, MAINTENANT))).toBe("a_confirmer sav avis");
    expect(lesPlusVieuxDabord([{ alerte: true }], MAINTENANT)).toHaveLength(1);
    expect(lesPlusVieuxDabord([], MAINTENANT)).toHaveLength(0);
  });
});
