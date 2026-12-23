import { describe, expect, test } from "bun:test";
import { adresseDite, messageDePartage, messageEtLien } from "@/lib/gestion/partager";

/* « Partager ma boutique » : l'adresse dite, le message prêt, et les deux
   ensemble. */

describe("Partager ma boutique", () => {
  test("l'adresse se dit sans « https:// » ni barre de fin", () => {
    expect(adresseDite("https://chez-nadia.tn/")).toBe("chez-nadia.tn");
    expect(adresseDite("http://chez-nadia.localhost:4200")).toBe("chez-nadia.localhost:4200");
  });
  test("le message prêt nomme la boutique", () => {
    expect(messageDePartage("Chez Nadia")).toBe("La boutique Chez Nadia est en ligne\u00a0! Regardez les articles et commandez depuis votre téléphone.");
  });
  test("le lien suit le message, seul sur sa ligne ; message effacé, le lien seul", () => {
    expect(messageEtLien(" Venez voir ! ", "https://chez-nadia.tn")).toBe("Venez voir !\nhttps://chez-nadia.tn");
    expect(messageEtLien("  ", "https://chez-nadia.tn")).toBe("https://chez-nadia.tn");
  });
});
