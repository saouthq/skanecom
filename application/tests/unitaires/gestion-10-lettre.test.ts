import { describe, expect, test } from "bun:test";
import { PEUT_ECRIRE_LETTRE, PEUT_RETIRER, messageCampagne, messageLettre } from "@/lib/gestion/lettre";

/* La lettre d'information au backoffice : qui retire une adresse, qui
   écrit et envoie, et les refus de la base dits pour l'équipe. */

describe("les rôles de la lettre", () => {
  test("retirer une adresse et exporter la liste : propriétaire et administrateur seulement", () => {
    expect(PEUT_RETIRER).toEqual(["proprietaire", "admin"]);
  });

  test("écrire et envoyer la lettre : propriétaire et administrateur seulement (ni confirmation, ni préparation, ni lecture)", () => {
    expect(PEUT_ECRIRE_LETTRE).toEqual(["proprietaire", "admin"]);
    for (const r of ["confirmateur", "preparateur", "lecture"]) expect(PEUT_ECRIRE_LETTRE).not.toContain(r as never);
  });
});

describe("messageLettre — les refus de la liste des inscrits", () => {
  test("un rôle insuffisant : on dit qui peut retirer une adresse", () => {
    expect(messageLettre("role", "permission denied")).toBe("Seuls le propriétaire et l'administrateur retirent une adresse.");
  });

  test("une adresse déjà retirée : un collègue l'a peut-être fait", () => {
    expect(messageLettre("inconnu", "no_data_found")).toBe("Cette adresse n'est plus inscrite : un collègue l'a peut-être déjà retirée.");
  });

  test("un autre refus, ou sans indice : le message de la base tel quel", () => {
    expect(messageLettre("autre", "Boutique introuvable")).toBe("Boutique introuvable");
    expect(messageLettre(undefined, "Erreur inattendue")).toBe("Erreur inattendue");
    expect(messageLettre(undefined, "")).toBe("");
  });
});

describe("messageCampagne — les refus de l'écriture et de l'envoi", () => {
  test("un rôle insuffisant : on dit qui écrit et envoie la lettre", () => {
    expect(messageCampagne("role", "permission denied")).toBe("Seuls le propriétaire et l'administrateur écrivent et envoient la lettre.");
  });

  test("les refus de la base sont des phrases sans point : on les termine d'un point", () => {
    const cas: [string, string][] = [
      ["sujet", "Le sujet : de 3 à 120 caractères"],
      ["texte", "Lettre trop longue (5 000 caractères au plus)"],
      ["lien", "Le lien doit commencer par https://"],
      ["lien_libelle", "Le texte du bouton : de 2 à 40 caractères"],
      ["nombre", "Dix brouillons au plus : envoyez-en ou supprimez-en un"],
      ["trop", "Une lettre par jour au plus"],
      ["inscrits", "Personne n'est encore inscrit à votre lettre"],
      ["quota", "Le quota du mois ne suffit pas"],
      ["volume", "Trop d'inscrits pour un envoi"],
      ["boutique", "La boutique n'est pas ouverte : la lettre partira quand elle le sera"],
      ["campagne", "Seul un brouillon se supprime"],
    ];
    for (const [indice, message] of cas) expect(messageCampagne(indice, message)).toBe(`${message}.`);
  });

  test("un refus inconnu ou sans indice garde le message de la base, sans point ajouté", () => {
    expect(messageCampagne("reseau", "Délai dépassé")).toBe("Délai dépassé");
    expect(messageCampagne(undefined, "Erreur inattendue")).toBe("Erreur inattendue");
  });
});
