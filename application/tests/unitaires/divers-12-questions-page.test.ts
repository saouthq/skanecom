import { describe, expect, test } from "bun:test";
import { corpsDeQuestions, liensDe, questionsDe } from "@/lib/questions-page";

/* Une page de questions : ses signes (« ### ») restent dans le texte gardé, l'éditeur ne les montre pas. */

const CORPS = "Tout est ici.\n\n### Comment payer ?\nÀ la livraison.\n\nEn espèces.\n\n## Quels délais ?\n- 2 jours\n- 4 jours";

describe("questionsDe et corpsDeQuestions", () => {
  test("une question, sa réponse ; ce qui précède, à part", () => {
    expect(questionsDe(CORPS)).toEqual({
      avant: "Tout est ici.",
      questions: [
        { niveau: "###", question: "Comment payer ?", reponse: "À la livraison.\n\nEn espèces." },
        { niveau: "##", question: "Quels délais ?", reponse: "- 2 jours\n- 4 jours" },
      ],
    });
  });

  test("l'aller-retour ne change rien au texte", () => {
    expect(corpsDeQuestions(questionsDe(CORPS))).toBe(CORPS);
    expect(corpsDeQuestions(questionsDe(CORPS.replace(/\n/g, "\r\n")))).toBe(CORPS);
    expect(corpsDeQuestions(questionsDe(""))).toBe("");
  });

  test("une question pas encore écrite ne laisse pas de signe ; sans titre mais répondue, elle reste ; sur deux lignes, elle n'en fait qu'une", () => {
    expect(corpsDeQuestions({ avant: "", questions: [{ niveau: "###", question: "", reponse: "" }] })).toBe("");
    expect(questionsDe("###\nRien.").questions).toEqual([{ niveau: "###", question: "", reponse: "Rien." }]);
    expect(corpsDeQuestions({ avant: "", questions: [{ niveau: "###", question: "Et si\nje refuse ?", reponse: "Rien." }] })).toBe("### Et si je refuse ?\nRien.");
  });
});

test("les liens d'une réponse, dits en clair", () => {
  expect(liensDe("Voir [Suivre ma commande](/suivi), ou [nous écrire](mailto:a@b.tn).")).toEqual([
    { texte: "Suivre ma commande", adresse: "/suivi" }, { texte: "nous écrire", adresse: "mailto:a@b.tn" },
  ]);
  expect(liensDe("Rien ici (vraiment) [non].")).toEqual([]);
});
