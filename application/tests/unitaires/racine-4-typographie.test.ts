import { describe, expect, test } from "bun:test";
import { typographie } from "@/lib/typographie";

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
    expect(typographie("Livraison : 48 h")).toBe(`Livraison${FINE}: 48 h`);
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
    expect(typographie("Valise cabine légère, 55 cm")).toBe("Valise cabine légère, 55 cm");
  });

  test("toutes les occurrences d'une phrase sont traitées", () => {
    expect(typographie("Une question ? Deux questions ? Trois !")).toBe(`Une question${FINE}? Deux questions${FINE}? Trois${FINE}!`);
  });
});
