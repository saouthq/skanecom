import { describe, expect, test } from "bun:test";
import { avancement, ecartEnorme, estRecent, faitDe, joursDemandes, parRayon, phraseCodeLu, quandCompte, sommeFeuille, type LigneFeuille } from "@/lib/gestion/inventaire";

/* Un inventaire dit ce qui a été compté (alpha, Mourad N091) : sur la ligne, à deux, et sur la feuille du comptable. */

const MIDI = new Date("2027-02-08T12:00:00+01:00");
const nomDe = (qui: string) => (qui === "bilel@example.tn" ? "Bilel" : qui);

describe("ce que la ligne dit de son dernier comptage", () => {
  test("aujourd'hui, l'heure ; avant, le jour ; une autre année, l'année", () => {
    expect(quandCompte("2027-02-08T08:16:00Z", MIDI)).toEqual({ phrase: "à 09:16", court: "09:16" });
    expect(quandCompte("2027-02-01T08:16:00Z", MIDI).phrase).toBe("le 1er février");
    expect(quandCompte("2026-12-31T08:16:00Z", MIDI).phrase).toBe("le 31 décembre 2026");
    // 23 h 30 en temps universel : déjà le lendemain à Tunis.
    expect(quandCompte("2027-02-07T23:30:00Z", MIDI).phrase).toBe("à 00:30");
  });
  test("« Compté à 09:16 par Bilel : 75 », ou rien si jamais comptée", () => {
    expect(faitDe({ compte: 75, compte_le: "2027-02-08T08:16:00Z", compte_par: "bilel@example.tn" }, nomDe, MIDI)).toEqual({ phrase: "Compté à 09:16 par Bilel : 75", court: "09:16", recent: true, par: "Bilel" });
    expect(faitDe({ compte: 0, compte_le: "2027-01-08T08:16:00Z", compte_par: null }, nomDe, MIDI)).toMatchObject({ phrase: "Compté le 8 janvier : 0", recent: false, par: "" });
    expect(faitDe({}, nomDe, MIDI)).toBeUndefined();
  });
  test("à deux : qui a compté combien, et ce qui reste", () => {
    const f = (par: string, le: string) => faitDe({ compte: 1, compte_le: le, compte_par: par }, nomDe, MIDI);
    const r = avancement([f("Mourad", "2027-02-08T08:00:00Z"), f("bilel@example.tn", "2027-02-08T08:01:00Z"), f("bilel@example.tn", "2027-02-07T08:01:00Z"), f("Mourad", "2027-01-02T08:00:00Z"), undefined]);
    expect(r).toEqual({ comptees: 3, reste: 2, par: [["Bilel", 2], ["Mourad", 1]] });
    expect(estRecent("2027-02-01T10:59:00Z", MIDI)).toBe(false);
  });
});

test("un écart énorme se relit avant de partir, un écart ordinaire non", () => {
  expect(ecartEnorme(110, 1)).toBe(true);     // « Corriger 2 écarts (−109 pièces) » partait d'un clic
  expect(ecartEnorme(12, 120)).toBe(true);
  expect(ecartEnorme(20, 10)).toBe(true);
  expect(ecartEnorme(0, 12)).toBe(true);
  expect(ecartEnorme(400, 350)).toBe(true);
  for (const [a, c] of [[75, 74], [20, 11], [3, 0], [0, 9], [400, 360], [5, 5]]) expect(ecartEnorme(a, c)).toBe(false);
});

test("un code lu que l'écran n'a pas : inconnu, ou d'un autre rayon", () => {
  expect(phraseCodeLu("619", null, "pas dans ce rayon")).toBe("« 619 » : aucun article ne porte ce code.");
  expect(phraseCodeLu("619", { nom: "Gant de maçon L", rayon: "Protection" }, "pas dans ce rayon")).toBe("Gant de maçon L : pas dans ce rayon, il est rangé dans « Protection ».");
  expect(phraseCodeLu("619", { nom: "Gant de maçon L", rayon: null }, "pas dans ces colis")).toBe("Gant de maçon L : pas dans ces colis.");
  expect(phraseCodeLu("619", undefined, "pas dans ce rayon")).toBe("« 619 » : pas dans ce rayon.");
});

describe("la feuille d'inventaire", () => {
  const l = (x: Partial<LigneFeuille>): LigneFeuille => ({ rayon: "Peinture", produit_id: "p", produit: "Peinture", declinaison: null, reference: "R", code_barres: null, lieu: null, attendu: 0, compte: 0, ecart: 0,
    compte_le: "2027-02-08T08:16:00Z", compte_par: null, vente: 0, valeur_vente: 0, valeur_ecart: 0, ...x });
  const lignes = [
    l({ attendu: 75, compte: 74, ecart: -1, vente: 25_000, valeur_vente: 1_850_000, achat: 14_517, valeur_achat: 1_074_258, valeur_ecart: -14_517 }),
    l({ attendu: 10, compte: 12, ecart: 2, vente: 9_000, valeur_vente: 108_000, achat: 5_000, valeur_achat: 60_000, valeur_ecart: 10_000, prix_du_jour: true }),
    l({ rayon: null, attendu: 3, compte: 3, vente: 4_000, valeur_vente: 12_000, achat: null, valeur_achat: null, valeur_ecart: null }),
  ];
  test("les totaux, au millime : ce qui manque d'un côté, ce qui est en trop de l'autre", () => {
    const s = sommeFeuille(lignes, true);
    expect(s).toEqual({ versions: 3, pieces: 89, attendu: 88, valeur: 1_134_258, justes: 1, manque: 1, valeur_manque: 14_517, trop: 2, valeur_trop: 10_000, sans_prix: 1, prix_du_jour: 1 });
    expect(s.attendu + s.trop - s.manque).toBe(s.pieces);
  });
  test("sans suivi des achats, au prix de vente, et rien n'est dit « sans prix »", () => {
    expect(sommeFeuille(lignes, false)).toMatchObject({ valeur: 1_970_000, sans_prix: 0, prix_du_jour: 0 });
  });
  test("rayon par rayon, dans l'ordre", () => {
    expect(parRayon(lignes).map((g) => [g.nom, g.lignes.length])).toEqual([["Peinture", 2], ["Sans rayon", 1]]);
  });
  test("les jours demandés : à l'endroit, jamais dans l'avenir, jamais inventés", () => {
    expect(joursDemandes("2027-02-07", "2027-02-08", "2027-02-08")).toEqual({ du: "2027-02-07", au: "2027-02-08" });
    expect(joursDemandes("2027-02-08", "2027-02-07", "2027-02-08")).toEqual({ du: "2027-02-07", au: "2027-02-08" });
    expect(joursDemandes("2027-02-07", undefined, "2027-02-08")).toEqual({ du: "2027-02-07", au: "2027-02-07" });
    expect(joursDemandes("2027-02-30", "2027-03-01", "2027-02-08")).toEqual({ du: null, au: null });
    expect(joursDemandes("2027-13-45", "demain", "2027-02-08")).toEqual({ du: null, au: null });
  });
});
