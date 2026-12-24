import { describe, expect, test } from "bun:test";
import { DEVISE, dinarsVersMillimes, formateMontant, formatePrix, millimesVersDinars, prixDecimal, ancienPrixCarte, valeurRendue } from "@/lib/prix";

/* Le dinar a trois décimales, toujours écrites ; la virgule pour les
   décimales, l'espace insécable (U+00A0) pour les milliers. */
const NBSP = " ";

describe("formateMontant — millimes vers « 189,000 »", () => {
  test("un montant de 189000 millimes s'écrit 189,000", () => {
    expect(formateMontant(189000)).toBe("189,000");
  });

  test("les millimes s'écrivent toujours, même à zéro (« 189,000 », jamais « 189 »)", () => {
    expect(formateMontant(5000)).toBe("5,000");
    expect(formateMontant(0)).toBe("0,000");
  });

  test("les millimes gardent leurs trois chiffres : 1 millime s'écrit 0,001 et 50 millimes 0,050", () => {
    expect(formateMontant(1)).toBe("0,001");
    expect(formateMontant(50)).toBe("0,050");
    expect(formateMontant(189500)).toBe("189,500");
    expect(formateMontant(999)).toBe("0,999");
  });

  test("les milliers sont séparés par une espace insécable : 1249000 → 1 249,000", () => {
    expect(formateMontant(1249000)).toBe(`1${NBSP}249,000`);
  });

  test("un montant de mille dinars pile s'écrit 1 000,000", () => {
    expect(formateMontant(1_000_000)).toBe(`1${NBSP}000,000`);
  });

  test("le séparateur des milliers n'est jamais une espace ordinaire ni l'espace fine", () => {
    const texte = formateMontant(1249000);
    expect(texte).not.toContain(" ");
    expect(texte).not.toContain(" ");
  });

  test("un très grand montant se groupe par trois : 1234567890 millimes → 1 234 567,890", () => {
    expect(formateMontant(1_234_567_890)).toBe(`1${NBSP}234${NBSP}567,890`);
  });

  test("moins de mille dinars : aucun séparateur de milliers", () => {
    expect(formateMontant(999_999)).toBe("999,999");
  });

  test("un montant négatif (un avoir, une remise) porte le vrai signe moins U+2212", () => {
    expect(formateMontant(-5000)).toBe("−5,000");
    expect(formateMontant(-1249000)).toBe(`−1${NBSP}249,000`);
  });

  test("un montant non entier est arrondi au millime le plus proche", () => {
    expect(formateMontant(189000.4)).toBe("189,000");
    expect(formateMontant(189000.6)).toBe("189,001");
    expect(formateMontant(999.5)).toBe("1,000");
  });

  test("aucune dérive de flottant : 0,1 + 0,2 dinar font 0,300", () => {
    expect(formateMontant(100 + 200)).toBe("0,300");
  });
});

describe("formatePrix — le prix complet en texte brut", () => {
  test("la devise s'écrit « TND », le code ISO", () => {
    expect(DEVISE).toBe("TND");
  });

  test("un prix de 189000 millimes s'écrit « 189,000 TND »", () => {
    expect(formatePrix(189000)).toBe("189,000 TND");
  });

  test("un prix de plus de mille dinars garde l'espace insécable des milliers", () => {
    expect(formatePrix(1249000)).toBe(`1${NBSP}249,000 TND`);
  });

  test("un prix nul s'écrit 0,000 TND", () => {
    expect(formatePrix(0)).toBe("0,000 TND");
  });
});

describe("prixDecimal — la valeur pour schema.org (un point, trois décimales)", () => {
  test("189000 millimes deviennent « 189.000 »", () => {
    expect(prixDecimal(189000)).toBe("189.000");
  });

  test("les millimes restent exacts : 1249500 → « 1249.500 », 5 → « 0.005 »", () => {
    expect(prixDecimal(1249500)).toBe("1249.500");
    expect(prixDecimal(5)).toBe("0.005");
    expect(prixDecimal(1005)).toBe("1.005");
  });

  test("ni espace ni virgule : le format lu par les moteurs", () => {
    expect(prixDecimal(1_234_567_890)).toBe("1234567.890");
  });

  test("zéro s'écrit « 0.000 »", () => {
    expect(prixDecimal(0)).toBe("0.000");
  });

  test("pour tout montant entier de millimes, la valeur décimale relue redonne le montant", () => {
    for (const m of [1, 9, 10, 99, 101, 999, 1001, 12_345, 189_999, 9_999_999]) {
      expect(Math.round(Number(prixDecimal(m)) * 1000)).toBe(m);
    }
  });
});

describe("dinarsVersMillimes / millimesVersDinars — les bornes d'un filtre", () => {
  test("200 dinars saisis valent 200000 millimes", () => {
    expect(dinarsVersMillimes(200)).toBe(200_000);
  });

  test("une saisie décimale est arrondie au millime : 199,5 dinars → 199500", () => {
    expect(dinarsVersMillimes(199.5)).toBe(199_500);
    expect(dinarsVersMillimes(0.001)).toBe(1);
  });

  test("zéro dinar vaut zéro millime", () => {
    expect(dinarsVersMillimes(0)).toBe(0);
  });

  test("189000 millimes donnent 189 dinars entiers", () => {
    expect(millimesVersDinars(189_000)).toBe(189);
  });

  test("la conversion n'arrondit pas : c'est l'appelant qui choisit le sens de la borne", () => {
    expect(millimesVersDinars(189_400)).toBe(189.4);
    expect(millimesVersDinars(1_249_999)).toBe(1249.999);
  });

  test("aller-retour : des dinars entiers redeviennent les mêmes dinars", () => {
    for (const d of [0, 1, 59, 189, 1249, 25_000]) expect(millimesVersDinars(dinarsVersMillimes(d))).toBe(d);
  });

  test("les bornes pré-remplies (Filtres.tsx : Math.floor pour le minimum, Math.ceil pour le maximum) gardent les prix extrêmes dans la fourchette", () => {
    // Le moins cher du rayon coûte 189,500 TND : la borne basse est 189, pas 190.
    expect(Math.floor(millimesVersDinars(189_500))).toBe(189);
    // Le plus cher coûte 189,400 TND : la borne haute est 190, pas 189.
    expect(Math.ceil(millimesVersDinars(189_400))).toBe(190);
    // Un prix rond en dinars reste tel quel dans les deux sens.
    expect(Math.floor(millimesVersDinars(189_000))).toBe(189);
    expect(Math.ceil(millimesVersDinars(189_000))).toBe(189);
  });
});

describe("ancienPrixCarte : l'ancien prix à barrer sur une carte", () => {
  test("celui du prix affiché, le plus bas", () => {
    expect(ancienPrixCarte([{ prix_millimes: 101_000, prix_barre_millimes: 119_000 }, { prix_millimes: 140_000, prix_barre_millimes: 160_000 }])).toBe(119_000);
    expect(ancienPrixCarte([{ prix_millimes: 101_000, prix_barre_millimes: 119_000 }, { prix_millimes: 101_000, prix_barre_millimes: 125_000 }])).toBe(125_000);
  });
  test("jamais celui d'une autre version, ni un prix barré qui n'est pas plus haut", () => {
    expect(ancienPrixCarte([{ prix_millimes: 101_000 }, { prix_millimes: 140_000, prix_barre_millimes: 160_000 }])).toBeNull();
    expect(ancienPrixCarte([{ prix_millimes: 101_000, prix_barre_millimes: 101_000 }])).toBeNull();
    expect(ancienPrixCarte([])).toBeNull();
  });
});

describe("valeurRendue : ce que valent les pièces qui reviennent, comme la base", () => {
  test("la ligne entière revient à son prix, au millime près", () => {
    expect(valeurRendue({ valeur: 23_333, quantite: 2, deja: 0 }, 2)).toBe(23_333);
    expect(valeurRendue({ valeur: 34_501, quantite: 3, deja: 0 }, 3)).toBe(34_501);
  });
  test("pièce par pièce, la dernière porte le reste", () => {
    expect([0, 1].map((deja) => valeurRendue({ valeur: 23_333, quantite: 2, deja }, 1))).toEqual([11_666, 11_667]);
    expect([0, 1, 2].map((deja) => valeurRendue({ valeur: 34_501, quantite: 3, deja }, 1))).toEqual([11_500, 11_500, 11_501]);
  });
  test("rien ne revient, ou une ligne sans pièce : zéro", () => {
    expect(valeurRendue({ valeur: 23_333, quantite: 2, deja: 1 }, 0)).toBe(0);
    expect(valeurRendue({ valeur: 0, quantite: 0, deja: 0 }, 1)).toBe(0);
  });
});
