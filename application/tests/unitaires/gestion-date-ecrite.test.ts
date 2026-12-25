import { describe, expect, test } from "bun:test";
import { datePassee, datesEcrites, finEcrite, textesDe } from "@/lib/gestion/date-ecrite";

/* « −25 % sur les hauts, jusqu'au 28 février inclus », en grand sur l'accueil le 1er mars, les prix déjà remontés
   (alpha, clients N076, console N114). La date se lit quand on l'écrit, et chaque matin ensuite. */

const LE_20 = "2027-02-20";
const LE_1ER = "2027-03-01";

describe("au moment d'écrire : jusqu'à quand ce texte vaut", () => {
  const fin = (texte: string, jour = LE_20) => { const f = finEcrite(texte, jour); return f && [f.mots, f.jour]; };
  test("les façons de dire une fin", () => {
    expect(fin("−25 % sur les hauts, jusqu'au 28 février inclus")).toEqual(["jusqu'au 28 février", "2027-02-28"]);
    for (const [texte, jour] of [
      ["jusqu’au dimanche 28 février", "2027-02-28"], ["Jusqu'au 28/02", "2027-02-28"], ["jusqu'au 28.02.2027", "2027-02-28"], ["jusqu'au 28 févr.", "2027-02-28"],
      ["Du 20 au 28 février", "2027-02-28"], ["Soldes, fin le 28 février", "2027-02-28"], ["L'offre se termine le 1er mars", "2027-03-01"], ["Dernier jour : 28 février", "2027-02-28"],
      ["Livraison offerte jusqu'à fin mars", "2027-03-31"], ["Déstockage jusqu'à la fin du mois de février", "2027-02-28"], ["Offre du 5 au 9 mars, puis jusqu'au 15 mars", "2027-03-15"],
    ]) expect([texte, fin(texte)?.[1] ?? null]).toEqual([texte, jour]);
  });
  test("sans année, une fin écrite loin devant n'est pas celle de l'an passé", () => {
    for (const [texte, le, jour] of [
      ["Jusqu'au 31 août", LE_20, "2027-08-31"], ["Jusqu'au 30 septembre", LE_20, "2027-09-30"], ["Jusqu'au 31 décembre", "2027-06-01", "2027-12-31"], ["Jusqu'au 15 janvier", "2026-12-20", "2027-01-15"],
      // Oubliée en vitrine : elle reste passée.
      ["Jusqu'au 31 décembre", "2027-01-04", "2026-12-31"], ["Jusqu'au 28 février", "2027-05-15", "2027-02-28"],
    ]) expect([texte, le, fin(texte, le)?.[1]]).toEqual([texte, le, jour]);
  });
  test("un jour sans fin, des pouces, une plage de tailles : rien à proposer", () => {
    for (const texte of ["Nouvelle collection le 5 mars", "Raccords du 1/2 au 3/4", "Du 36 au 40-42", "Ouvert du lundi au samedi", "Depuis le 3 mars 2019", ""]) expect([texte, fin(texte)]).toEqual([texte, null]);
  });
  test("une date déjà passée se dit aussi : c'est à l'écran de le signaler", () => {
    expect(fin("Jusqu'au 28 février", LE_1ER)).toEqual(["Jusqu'au 28 février", "2027-02-28"]);
  });
});

describe("le matin : la date passée que la vitrine dit encore", () => {
  const passee = (texte: string, jour = LE_1ER) => datePassee(texte, jour)?.jour ?? null;
  test("le 1er mars, « jusqu'au 28 février inclus » est passé ; le 28, pas encore", () => {
    expect(passee("−25 % sur les hauts, jusqu'au 28 février inclus")).toBe("2027-02-28");
    expect(passee("−25 % sur les hauts, jusqu'au 28 février inclus", "2027-02-28")).toBeNull();
    expect(passee("Livraison offerte jusqu'à fin février")).toBe("2027-02-28");
  });
  test("un jour annoncé et passé : « arrivage le 15 février » ; une histoire, non", () => {
    expect(passee("Le nouvel arrivage est là le 15 février")).toBe("2027-02-15");
    expect(passee("Depuis le 15 février, on livre à Djerba")).toBeNull();
    expect(passee("Maison fondée le 15 février")).toBeNull();
    expect(passee("Notre première vente, le 12 mai 2019")).toBeNull();
    // Une fin à venir : le texte est encore juste, quel que soit le jour qu'il raconte.
    expect(passee("Arrivés le 15 février, à −20 % jusqu'au 10 mars")).toBeNull();
    expect(passee("Le 10 mars, nouvelle collection")).toBeNull();
  });
  test("toutes les dates d'un texte, dans l'ordre, chacune une fois", () => {
    expect(datesEcrites("Du 1er au 5 mars, fin le 9 mars ; vente privée le 12 mars 2027", LE_1ER)).toEqual([
      { mots: "au 5 mars", jour: "2027-03-05", fin: true }, { mots: "fin le 9 mars", jour: "2027-03-09", fin: true }, { mots: "le 12 mars 2027", jour: "2027-03-12", fin: false },
    ]);
  });
});

test("les mots d'un bloc : sans la description de ses photos, ni ses champs vides", () => {
  expect(textesDe({ titre_fr: " Soldes ", chapo_fr: "", image_alt_fr: "Jusqu'au 1er mai", cta_fr: "Voir" })).toBe("Soldes · Voir");
  expect(textesDe(undefined)).toBe("");
});
