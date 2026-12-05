import { describe, expect, test } from "bun:test";
import { poidsLisible, valeurAvecUnite } from "@/lib/caracteristiques";

// L'espace insécable entre la valeur et son unité ; l'espace fine insécable
// que Intl (fr-FR) pose entre les milliers.
const NBSP = " ";
const FINE = " ";

describe("poidsLisible — un poids tel qu'on le lit", () => {
  test("800 grammes s'écrivent « 800 g »", () => {
    expect(poidsLisible(800)).toBe("800 g");
  });

  test("999 grammes restent en grammes, 1000 passent en kilos : « 1 kg »", () => {
    expect(poidsLisible(999)).toBe("999 g");
    expect(poidsLisible(1000)).toBe("1 kg");
  });

  test("9000 grammes s'écrivent « 9 kg », sans décimale inutile", () => {
    expect(poidsLisible(9000)).toBe("9 kg");
  });

  test("2500 grammes s'écrivent « 2,5 kg », avec la virgule française", () => {
    expect(poidsLisible(2500)).toBe("2,5 kg");
  });

  test("les kilos gardent une seule décimale : 2345 g → « 2,3 kg », 2360 g → « 2,4 kg »", () => {
    expect(poidsLisible(2345)).toBe("2,3 kg");
    expect(poidsLisible(2360)).toBe("2,4 kg");
  });

  test("un poids de plusieurs tonnes groupe ses milliers : 1 234 500 g → « 1 234,5 kg »", () => {
    expect(poidsLisible(1_234_500)).toBe(`1${FINE}234,5 kg`);
  });

  test("zéro gramme s'écrit « 0 g »", () => {
    expect(poidsLisible(0)).toBe("0 g");
  });
});

describe("valeurAvecUnite — la valeur d'une caractéristique, à la française", () => {
  test("sans définition de caractéristique, la valeur reste telle quelle", () => {
    expect(valeurAvecUnite("1400", undefined)).toBe("1400");
  });

  test("un nombre de la base avec son unité : « 1400 » W s'écrit « 1 400 W »", () => {
    expect(valeurAvecUnite("1400", { unite: "W", type: "nombre" })).toBe(`1${FINE}400${NBSP}W`);
  });

  test("le point décimal de la base devient une virgule : « 14.4 » V s'écrit « 14,4 V »", () => {
    expect(valeurAvecUnite("14.4", { unite: "V", type: "nombre" })).toBe(`14,4${NBSP}V`);
  });

  test("l'unité est séparée par une espace insécable, jamais une espace simple", () => {
    const v = valeurAvecUnite("18", { unite: "V", type: "nombre" });
    expect(v).toBe(`18${NBSP}V`);
    expect(v).not.toContain(" ");
  });

  test("quatre décimales au plus : « 0.123456 » s'écrit « 0,1235 »", () => {
    expect(valeurAvecUnite("0.123456", { unite: null, type: "nombre" })).toBe("0,1235");
  });

  test("un nombre négatif garde son signe : « -5 » °C", () => {
    expect(valeurAvecUnite("-5", { unite: "°C", type: "nombre" })).toBe(`-5${NBSP}°C`);
  });

  test("un nombre sans unité est seulement mis en forme : « 2500 » → « 2 500 »", () => {
    expect(valeurAvecUnite("2500", { unite: null, type: "nombre" })).toBe(`2${FINE}500`);
    expect(valeurAvecUnite("2500", { type: "nombre" })).toBe(`2${FINE}500`);
  });

  test("une valeur de type texte n'est jamais reformatée comme un nombre : « 1400 » reste « 1400 »", () => {
    expect(valeurAvecUnite("1400", { unite: "W", type: "texte" })).toBe(`1400${NBSP}W`);
  });

  test("une valeur « nombre » mal formée (virgule, mot) reste telle quelle, unité ajoutée", () => {
    expect(valeurAvecUnite("1,5", { unite: "kg", type: "nombre" })).toBe(`1,5${NBSP}kg`);
    expect(valeurAvecUnite("12-18", { unite: "V", type: "nombre" })).toBe(`12-18${NBSP}V`);
  });

  test("une valeur qui dit déjà son unité ne la reçoit pas une seconde fois : « Environ 15 ml »", () => {
    expect(valeurAvecUnite("Environ 15 ml", { unite: "ml", type: "texte" })).toBe("Environ 15 ml");
  });

  test("l'unité déjà dite est reconnue sans tenir compte de la casse ni des espaces finaux", () => {
    expect(valeurAvecUnite("Environ 15 ML  ", { unite: "ml", type: "texte" })).toBe("Environ 15 ML  ");
  });

  test("l'unité s'accorde au singulier pour une seule unité : « 1 » ans → « 1 an »", () => {
    expect(valeurAvecUnite("1", { unite: "ans", type: "nombre" })).toBe(`1${NBSP}an`);
  });

  test("l'unité s'accorde au singulier pour zéro et pour moins d'une unité : « 0 an », « 0,5 litre »", () => {
    expect(valeurAvecUnite("0", { unite: "ans", type: "nombre" })).toBe(`0${NBSP}an`);
    expect(valeurAvecUnite("0.5", { unite: "litres", type: "nombre" })).toBe(`0,5${NBSP}litre`);
  });

  test("au-delà d'une unité, le pluriel reste : « 2 ans », « 24 heures »", () => {
    expect(valeurAvecUnite("2", { unite: "ans", type: "nombre" })).toBe(`2${NBSP}ans`);
    expect(valeurAvecUnite("24", { unite: "heures", type: "nombre" })).toBe(`24${NBSP}heures`);
  });

  test("chaque unité au pluriel connue a son singulier : jour, heure, pouce, litre, pièce", () => {
    expect(valeurAvecUnite("1", { unite: "jours", type: "nombre" })).toBe(`1${NBSP}jour`);
    expect(valeurAvecUnite("1", { unite: "heures", type: "nombre" })).toBe(`1${NBSP}heure`);
    expect(valeurAvecUnite("1", { unite: "pouces", type: "nombre" })).toBe(`1${NBSP}pouce`);
    expect(valeurAvecUnite("1", { unite: "litres", type: "nombre" })).toBe(`1${NBSP}litre`);
    expect(valeurAvecUnite("1", { unite: "pièces", type: "nombre" })).toBe(`1${NBSP}pièce`);
  });

  test("le singulier se trouve aussi pour une unité saisie en majuscules : « 1 » Ans → « 1 an »", () => {
    expect(valeurAvecUnite("1", { unite: "Ans", type: "nombre" })).toBe(`1${NBSP}an`);
  });

  test("« mois » ne bouge pas au singulier : « 1 mois »", () => {
    expect(valeurAvecUnite("1", { unite: "mois", type: "nombre" })).toBe(`1${NBSP}mois`);
  });

  test("une unité sans singulier connu reste telle quelle pour 1 : « 1 kg »", () => {
    expect(valeurAvecUnite("1", { unite: "kg", type: "nombre" })).toBe(`1${NBSP}kg`);
  });

  test("le singulier vaut aussi pour -1 (valeur absolue)", () => {
    expect(valeurAvecUnite("-1", { unite: "heures", type: "nombre" })).toBe(`-1${NBSP}heure`);
  });

  test("une valeur texte n'est pas accordée : « 1 » ans en texte garde « ans »", () => {
    expect(valeurAvecUnite("1", { unite: "ans", type: "texte" })).toBe(`1${NBSP}ans`);
  });

  test("sans unité et sans type, la valeur reste telle quelle", () => {
    expect(valeurAvecUnite("Lin lavé", {})).toBe("Lin lavé");
    expect(valeurAvecUnite("Lin lavé", { unite: null, type: null })).toBe("Lin lavé");
  });

  test("une valeur vide reste vide, unité comprise seulement si elle est définie", () => {
    expect(valeurAvecUnite("", { unite: null, type: "texte" })).toBe("");
  });
});
