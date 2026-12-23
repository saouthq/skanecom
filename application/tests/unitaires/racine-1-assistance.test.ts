import { describe, expect, test } from "bun:test";
import {
  CATEGORIES, ETAT_BOUTIQUE, ETAT_CONSOLE, LIBELLE_CATEGORIE, cheminCapture, delai, phraseEvenement,
  type EtatTicket,
} from "@/lib/assistance";

const ETATS: EtatTicket[] = ["ouvert", "en_cours", "attente", "resolu"];

describe("les catégories d'un ticket", () => {
  test("quatre catégories, dans l'ordre du formulaire : problème, question, idée, abonnement", () => {
    expect(CATEGORIES.map((c) => c.cle)).toEqual(["probleme", "question", "idee", "abonnement"]);
  });

  test("chaque catégorie a un libellé, un nom court et une aide non vides", () => {
    for (const c of CATEGORIES) {
      expect(c.libelle.trim().length).toBeGreaterThan(0);
      expect(c.court.trim().length).toBeGreaterThan(0);
      expect(c.aide.trim().length).toBeGreaterThan(0);
    }
  });

  test("le libellé d'une catégorie est son nom court : « probleme » → « Problème »", () => {
    expect(LIBELLE_CATEGORIE).toEqual({ probleme: "Problème", question: "Question", idee: "Idée", abonnement: "Abonnement" });
  });
});

describe("l'état d'un ticket, dit à chaque côté", () => {
  test("chaque état a un libellé et une classe des deux côtés", () => {
    for (const e of ETATS) {
      expect(ETAT_BOUTIQUE[e].libelle.length).toBeGreaterThan(0);
      expect(ETAT_CONSOLE[e].libelle.length).toBeGreaterThan(0);
    }
  });

  test("la couleur d'un état est la même pour la boutique et pour SkanEcom", () => {
    for (const e of ETATS) expect(ETAT_BOUTIQUE[e].classe).toBe(ETAT_CONSOLE[e].classe);
  });

  test("un ticket en attente dit à la boutique que c'est à elle de répondre", () => {
    expect(ETAT_BOUTIQUE.attente.libelle).toBe("À vous de répondre");
    expect(ETAT_CONSOLE.attente.libelle).toBe("Attend la boutique");
  });

  test("un ticket ouvert est « Envoyé » pour la boutique et « Nouveau » pour SkanEcom", () => {
    expect(ETAT_BOUTIQUE.ouvert.libelle).toBe("Envoyé");
    expect(ETAT_CONSOLE.ouvert.libelle).toBe("Nouveau");
  });
});

describe("phraseEvenement — une étape de la vie du ticket, écrite dans le fil", () => {
  test("SkanEcom prend un ticket : la boutique lit « SkanEcom », sans le nom de l'agent", () => {
    expect(phraseEvenement({ evenement: "pris", cote: "skanecom", auteur: "Amel" }, "boutique")).toBe("SkanEcom a pris le ticket en charge");
  });

  test("SkanEcom prend un ticket : la console lit le nom de l'agent suivi de « (SkanEcom) »", () => {
    expect(phraseEvenement({ evenement: "pris", cote: "skanecom", auteur: "Amel" }, "skanecom")).toBe("Amel (SkanEcom) a pris le ticket en charge");
  });

  test("côté console, un agent sans nom reste « SkanEcom »", () => {
    expect(phraseEvenement({ evenement: "resolu", cote: "skanecom", auteur: null }, "skanecom")).toBe("SkanEcom a marqué le ticket résolu");
  });

  test("un membre de la boutique est nommé, quel que soit le lecteur", () => {
    const m = { evenement: "rouvert" as const, cote: "boutique" as const, auteur: "Sami Ben Ali" };
    expect(phraseEvenement(m, "boutique")).toBe("Sami Ben Ali a rouvert le ticket");
    expect(phraseEvenement(m, "skanecom")).toBe("Sami Ben Ali a rouvert le ticket");
    expect(phraseEvenement({ ...m, evenement: "efface" }, "boutique")).toBe("Message effacé par SkanEcom");
  });

  test("un membre de la boutique sans nom devient « La boutique »", () => {
    expect(phraseEvenement({ evenement: "resolu", cote: "boutique", auteur: null }, "skanecom")).toBe("La boutique a marqué le ticket résolu");
  });

  test("un message ordinaire (sans événement) n'a pas de phrase", () => {
    expect(phraseEvenement({ evenement: null, cote: "boutique", auteur: "Sami" }, "boutique")).toBe("");
  });
});

describe("cheminCapture — le chemin d'une capture d'écran jointe", () => {
  test("le chemin est rangé dans le dossier assistance de la boutique, avec un nom de 32 caractères", () => {
    expect(cheminCapture("maymar", "png")).toMatch(/^maymar\/assistance\/c-[0-9a-f]{32}\.png$/);
  });

  test("l'extension demandée est gardée telle quelle", () => {
    expect(cheminCapture("maymar", "webp").endsWith(".webp")).toBe(true);
    expect(cheminCapture("maymar", "jpg").endsWith(".jpg")).toBe(true);
  });

  test("deux captures n'ont jamais le même nom (il ne se devine pas)", () => {
    const noms = new Set(Array.from({ length: 200 }, () => cheminCapture("maymar", "png")));
    expect(noms.size).toBe(200);
  });

  test("le nom ne contient aucun tiret de l'UUID d'origine", () => {
    const nom = cheminCapture("dar-alia", "png").split("/")[2];
    expect(nom.slice(2, 34)).not.toContain("-");
  });
});

describe("delai — un délai entre deux instants, « 35 min », « 3 h », « 2 j »", () => {
  const T0 = "2026-12-05T08:00:00.000Z";
  const plus = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();
  const MIN = 60_000;
  const H = 60 * MIN;

  test("moins de trente secondes s'écrit « moins d'une minute »", () => {
    expect(delai(T0, plus(29_000))).toBe("moins d'une minute");
  });

  test("le même instant s'écrit « moins d'une minute »", () => {
    expect(delai(T0, T0)).toBe("moins d'une minute");
  });

  test("une fin avant le début (horloges décalées) ne donne jamais un délai négatif", () => {
    expect(delai(T0, plus(-5 * H))).toBe("moins d'une minute");
  });

  test("trente secondes s'arrondissent à « 1 min »", () => {
    expect(delai(T0, plus(30_000))).toBe("1 min");
  });

  test("35 minutes s'écrivent « 35 min »", () => {
    expect(delai(T0, plus(35 * MIN))).toBe("35 min");
  });

  test("59 minutes restent en minutes, 60 passent en heures : « 1 h »", () => {
    expect(delai(T0, plus(59 * MIN))).toBe("59 min");
    expect(delai(T0, plus(60 * MIN))).toBe("1 h");
  });

  test("les heures s'arrondissent : 89 min → « 1 h », 90 min → « 2 h »", () => {
    expect(delai(T0, plus(89 * MIN))).toBe("1 h");
    expect(delai(T0, plus(90 * MIN))).toBe("2 h");
  });

  test("jusqu'à 47 heures on compte en heures : « 47 h »", () => {
    expect(delai(T0, plus(47 * H))).toBe("47 h");
  });

  test("48 heures passent en jours : « 2 j »", () => {
    expect(delai(T0, plus(48 * H))).toBe("2 j");
  });

  test("les jours s'arrondissent : 60 h → « 3 j », 10 jours → « 10 j »", () => {
    expect(delai(T0, plus(60 * H))).toBe("3 j");
    expect(delai(T0, plus(240 * H))).toBe("10 j");
  });

  test("les instants avec fuseau sont comparés en temps réel : 10 h à Tunis = 9 h UTC", () => {
    expect(delai("2026-12-05T09:00:00Z", "2026-12-05T10:35:00+01:00")).toBe("35 min");
  });
});
