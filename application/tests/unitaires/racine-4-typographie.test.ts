import { describe, expect, test } from "bun:test";
import { enPhrase, typographie, chezBoutique } from "@/lib/typographie";

/* La typographie française à l'affichage : une espace fine insécable (U+202F)
   avant « ? ! ; : » » et après « « ». */

const FINE = " ";
const INSECABLE = " ";

describe("typographie : l'espace fine insécable avant les signes doubles", () => {
  test("« Prix ? » : l'espace ordinaire avant le point d'interrogation devient une fine insécable", () => {
    expect(typographie("Prix ?")).toBe(`Prix${FINE}?`);
  });

  test("le point d'exclamation, le point-virgule et les deux-points reçoivent la même espace", () => {
    expect(typographie("Soldes !")).toBe(`Soldes${FINE}!`);
    expect(typographie("Livraison ; retour")).toBe(`Livraison${FINE}; retour`);
    expect(typographie("Livraison : 48 h")).toBe(`Livraison${FINE}: 48${INSECABLE}h`);
  });

  test("les guillemets « » : une fine après l'ouvrant, une fine avant le fermant", () => {
    expect(typographie("« Bonjour »")).toBe(`«${FINE}Bonjour${FINE}»`);
  });

  test("une espace insécable ordinaire (U+00A0) est remplacée par la fine", () => {
    expect(typographie(`Quoi${INSECABLE}?`)).toBe(`Quoi${FINE}?`);
    expect(typographie(`«${INSECABLE}Valise${INSECABLE}»`)).toBe(`«${FINE}Valise${FINE}»`);
  });

  test("plusieurs espaces avant le signe n'en font plus qu'une, fine", () => {
    expect(typographie("Vraiment   ?")).toBe(`Vraiment${FINE}?`);
    expect(typographie(`Vraiment ${INSECABLE} !`)).toBe(`Vraiment${FINE}!`);
    expect(typographie("«   Cabine")).toBe(`«${FINE}Cabine`);
  });

  test("sans espace avant le signe, rien n'est ajouté (« Quoi? » reste tel quel)", () => {
    expect(typographie("Quoi?")).toBe("Quoi?");
    expect(typographie("«Valise»")).toBe("«Valise»");
  });

  test("une adresse et une heure ne sont pas touchées (« https://maymar.tn », « 10:30 »)", () => {
    expect(typographie("https://maymar.tn")).toBe("https://maymar.tn");
    expect(typographie("Ouvert de 10:30 à 19:00")).toBe("Ouvert de 10:30 à 19:00");
  });

  test("un saut de ligne ou une tabulation avant le signe n'est pas une espace à remplacer", () => {
    expect(typographie("Quoi\n?")).toBe("Quoi\n?");
    expect(typographie("Quoi\t?")).toBe("Quoi\t?");
  });

  test("une fine déjà posée reste telle quelle", () => {
    expect(typographie(`Prix${FINE}?`)).toBe(`Prix${FINE}?`);
  });

  test("appliquée deux fois, elle donne le même texte (idempotente)", () => {
    const une = typographie("« Bonjour » : prix ? oui ! non ;");
    expect(typographie(une)).toBe(une);
  });

  test("un texte vide reste vide, un texte sans signe reste identique, accents compris", () => {
    expect(typographie("")).toBe("");
    expect(typographie("Valise cabine légère, à roulettes")).toBe("Valise cabine légère, à roulettes");
  });

  test("un nombre ne se sépare pas de son unité : « 18 V », « 2,8 kg », « 5 Ah », « 15 % », « 1 669 TND »", () => {
    expect(typographie("Perceuse-visseuse 18 V : comment la choisir")).toBe(`Perceuse-visseuse 18${INSECABLE}V${FINE}: comment la choisir`);
    expect(typographie("de 2,8 à 4,9 kg")).toBe(`de 2,8 à 4,9${INSECABLE}kg`);
    expect(typographie("5 Ah, 15 % et 1 669 TND")).toBe(`5${INSECABLE}Ah, 15${INSECABLE}% et 1${FINE}669${INSECABLE}TND`);
  });

  test("les milliers : « 34 000 coups » garde son nombre entier ; un mot long après un nombre reste libre", () => {
    expect(typographie("34 000 coups par minute")).toBe(`34${FINE}000 coups par minute`);
    expect(typographie("Livré en 4 jours")).toBe("Livré en 4 jours");
    expect(typographie("En 2026 1234 fois")).toBe("En 2026 1234 fois");
    expect(typographie("55 cm2")).toBe("55 cm2");
  });

  test("toutes les occurrences d'une phrase sont traitées", () => {
    expect(typographie("Une question ? Deux questions ? Trois !")).toBe(`Une question${FINE}? Deux questions${FINE}? Trois${FINE}!`);
  });
});

describe("enPhrase", () => {
  test("un point final s'il manque, jamais deux", () => {
    expect(enPhrase("Échange sous 3 jours")).toBe("Échange sous 3 jours.");
    for (const x of ["Sous 3 jours.", "Promis !", "« Sous 3 jours. »", ""]) expect(enPhrase(x)).toBe(x);
  });
});

test("« chez Nadia » une seule fois, quand la boutique s'appelle déjà « Chez Nadia »", () => {
  expect(chezBoutique("Maison Selma")).toBe("chez Maison Selma");
  expect(chezBoutique("Chez Nadia")).toBe("chez Nadia");
  expect(chezBoutique(" CHEZ Nadia")).toBe("chez Nadia");
  expect(chezBoutique("Au Bon Coin")).toBe("au Bon Coin");
  expect(chezBoutique("À la Bonne Heure")).toBe("à la Bonne Heure");
  // Un nom qui commence par ces lettres sans être ces mots garde son « chez ».
  expect(chezBoutique("Chezelle")).toBe("chez Chezelle");
  expect(chezBoutique("Aurore")).toBe("chez Aurore");
});
