import { describe, expect, test } from "bun:test";
import { annuleeFaite, causesPour, ceQuIlLira, colisAnnules, type Cause, type Colis } from "@/lib/gestion/annuler-partie";
import { lectures } from "@/lib/gestion/annuler-partie-lu";

/* Annuler une commande déjà partie (alpha, Nadia N108) : ce n'est pas un refus, et ce que le client lira se
   montre avant le geste, avec les mots de sa page. */

describe("causesPour — ce qu'on peut cocher", () => {
  test("partie : quatre raisons ; prête au magasin : rien ne s'est perdu en route", () => {
    expect(causesPour(false).map((c) => c.cle)).toEqual(["jamais_arrivee", "perdue", "client", "autre"]);
    expect(causesPour(true).map((c) => c.cle)).toEqual(["client", "autre"]);
  });
});

describe("ceQuIlLira — la phrase, avant d'appuyer", () => {
  const lit = (cause: Cause | "", colis: Colis | "" = "", motif = "", plus = {}) => ceQuIlLira(lectures({ payee: false, regle_millimes: 0, retrait: false, ...plus }), cause, colis, motif)?.replace(/[\u00a0\u202f]/g, " ") ?? null;
  test("rien tant que la raison n'est pas dite", () => {
    expect(lit("")).toBeNull();
    expect(lit("autre", "", " . ")).toBeNull();
  });
  test("il n'a rien payé : il ne doit rien ; « refusez-le » tant que le colis peut encore arriver", () => {
    expect(lit("jamais_arrivee", "revient")).toBe("Annulée : le colis n'est jamais arrivé. Vous ne devez rien. Si le colis arrive quand même, refusez-le.");
    expect(lit("jamais_arrivee", "revenu")).toBe("Annulée : le colis n'est jamais arrivé. Vous ne devez rien.");
    expect(lit("perdue", "perdu")).toBe("Annulée : le colis s'est perdu ou abîmé en route. Vous ne devez rien.");
    expect(lit("client", "revenu")).toBe("Annulée, comme vous l'avez demandé. Vous ne devez rien.");
    // Il n'en voulait plus, et le livreur l'a perdu : il n'y a plus rien à refuser.
    expect(lit("client", "perdu")).toBe("Annulée, comme vous l'avez demandé. Vous ne devez rien.");
    expect(lit("autre", "revient", "Zone non desservie. ")).toBe("La boutique l'a annulée, après son départ. Vous ne devez rien. Si le colis arrive quand même, refusez-le. Motif : Zone non desservie.");
    expect(lit("autre", "perdu", "Aramex ne le retrouve pas")).toBe("Annulée : le colis s'est perdu ou abîmé en route. Vous ne devez rien. Motif : Aramex ne le retrouve pas.");
  });
  test("une avance réglée, ou payée en ligne : l'argent lui revient, on ne dit pas « rien »", () => {
    expect(lit("perdue", "perdu", "", { regle_millimes: 20_000 })).toBe("Annulée : le colis s'est perdu ou abîmé en route. Vous aviez déjà réglé 20,000 TND : la boutique vous rend cet argent.");
    expect(lit("client", "revenu", "", { payee: true })).toBe("Annulée, comme vous l'avez demandé. Elle est déjà payée : la boutique vous rembourse.");
  });
  test("payée avec un avoir, ou reçue par quelqu'un d'autre : la fiche annonce ce qu'il lira (relecture du 25/12)", () => {
    expect(lit("perdue", "perdu", "", { avoir_millimes: 107_000, code: "AVOIR-7K2" })).toBe("Annulée : le colis s'est perdu ou abîmé en route. Vous ne devez rien. Les 107,000 TND de votre avoir AVOIR-7K2 sont revenus dessus : vous pouvez les dépenser à nouveau.");
    // Son avoir ne se dépense plus : la fiche ne le promet pas.
    expect(lit("perdue", "perdu", "", { avoir_millimes: 107_000, avoir_arrete: true, code: "AVOIR-7K2" })).toEndWith("Les 107,000 TND de votre avoir AVOIR-7K2 sont revenus dessus, mais il n'est plus valable : demandez à la boutique.");
    expect(lit("jamais_arrivee", "revient", "", { autre_recoit: true })).toEndWith("Si le colis arrive quand même, la personne qui reçoit doit le refuser : prévenez-la.");
  });
  test("prête au magasin : rien n'est en route", () => {
    expect(lit("client", "", "", { retrait: true })).toBe("Annulée, à votre demande : rien ne vous sera livré ni demandé.");
    expect(lit("autre", "", "Pièce tachée", { retrait: true, regle_millimes: 20_000 })).toBe("Annulée par la boutique : elle ne vous sera pas livrée. Vous aviez déjà réglé 20,000 TND : la boutique vous rend cet argent. Motif : Pièce tachée.");
    expect(lit("client", "", "", { retrait: true, payee: true })).toBe("Annulée, à votre demande : elle ne vous sera pas livrée. Vous l'aviez payée en ligne : la boutique vous rembourse.");
  });
});

describe("après le geste, et dans les chiffres", () => {
  test("le message suit le sort du colis", () => {
    expect([annuleeFaite("revient"), annuleeFaite("perdu"), annuleeFaite("revenu"), annuleeFaite(null)]).toEqual(["annuler-revient", "annuler-perdu", "annuler", "annuler"]);
  });
  test("comptés à part des refus, les perdus dits", () => {
    expect(colisAnnules(1)).toBe("1 colis annulé en route");
    expect(colisAnnules(1, 1)).toBe("1 colis annulé en route, perdu");
    expect(colisAnnules(3)).toBe("3 colis annulés en route");
    expect(colisAnnules(3, 1)).toBe("3 colis annulés en route, dont 1 perdu");
    expect(colisAnnules(3, 2)).toBe("3 colis annulés en route, dont 2 perdus");
    expect(colisAnnules(2, 2)).toBe("2 colis annulés en route, perdus");
  });
});
