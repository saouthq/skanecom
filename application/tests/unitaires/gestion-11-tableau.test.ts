import { describe, expect, test } from "bun:test";
import { calculConfirmation, colisRefuses, reperes, DIRECTION, delta, ditLivrees, duree, pourcent, ventilation, type ArgentLivre } from "@/lib/gestion/tableau";

/* Le tableau de bord : qui le lit, les pourcentages à la française, les
   durées (espaces insécables), les évolutions d'une période à l'autre et la
   ventilation de l'argent livré. */

const INS = "\u00a0";
// Devant « % », Intl met une espace insécable : U+00A0 ou U+202F selon la version d'ICU du moteur.
const pc = (n: string) => new RegExp(`^${n}[\\u00a0\\u202f]%$`);

describe("DIRECTION : qui lit le tableau de bord", () => {
  test("le propriétaire, l'administrateur et la lecture seule ; pas les employés", () => {
    expect(DIRECTION).toEqual(["proprietaire", "admin", "lecture"]);
    expect(DIRECTION).not.toContain("confirmateur");
    expect(DIRECTION).not.toContain("preparateur");
  });
});

describe("pourcent : des pourcentages à la française", () => {
  test("0,724 → « 72 % », arrondi à l'unité, espace insécable avant « % »", () => {
    expect(pourcent(0.724)).toMatch(pc("72"));
    expect(pourcent(0.725)).toMatch(pc("73"));
    expect(pourcent(0)).toMatch(pc("0"));
    expect(pourcent(1)).toMatch(pc("100"));
  });

  test("au-delà de 100 % et en négatif, le nombre reste juste", () => {
    expect(pourcent(1.5)).toMatch(pc("150"));
    expect(pourcent(-0.12)).toMatch(pc("-12"));
  });

  test("sans valeur : un tiret cadratin", () => {
    expect(pourcent(null)).toBe("—");
    expect(pourcent(undefined)).toBe("—");
  });
});

describe("colisRefuses : un colis perdu n'est pas revenu (nadia N095)", () => {
  test("refusés, dont perdus", () => {
    expect([colisRefuses(1), colisRefuses(8), colisRefuses(8, 1), colisRefuses(9, 2)]).toEqual(["1 colis refusé", "8 colis refusés", "8 colis refusés, dont 1 perdu", "9 colis refusés, dont 2 perdus"]);
  });
  test("tous perdus", () => expect([colisRefuses(1, 1), colisRefuses(3, 3)]).toEqual(["1 colis perdu", "3 colis perdus"]));
});

describe("calculConfirmation : le taux se refait avec ce qui est écrit dessous (nadia N102)", () => {
  test("les commandes confirmées en arrivant sont dites, pas comptées", () => {
    // Fin de séance : 41 confirmées sur 52, 3 à confirmer, 4 saisies au téléphone. 37 sur 45, 82 %.
    expect(calculConfirmation({ recues: 52, confirmees: 41, a_confirmer: 3, confirmees_d_emblee: 4 })).toEqual(["37 confirmées sur 45 traitées", "sans compter 4 confirmées en arrivant"]);
    expect(calculConfirmation({ recues: 3, confirmees: 1, a_confirmer: 2, confirmees_d_emblee: 0 })).toEqual(["1 confirmée sur 1 traitée"]);
  });
  test("rien à confirmer : le nombre seul", () => {
    expect(calculConfirmation({ recues: 2, confirmees: 2, a_confirmer: 0, confirmees_d_emblee: 2 })).toEqual(["2 confirmées"]);
    expect(calculConfirmation({ recues: 0, confirmees: 0, a_confirmer: 0 })).toEqual(["0 confirmée"]);
  });
});

describe("duree : des minutes en mots courts", () => {
  test("sous l'heure : « 45 min », jamais « 0 min »", () => {
    expect(duree(45)).toBe(`45${INS}min`);
    expect(duree(1)).toBe(`1${INS}min`);
    expect(duree(0)).toBe(`1${INS}min`);
    expect(duree(0.3)).toBe(`1${INS}min`);
    expect(duree(59)).toBe(`59${INS}min`);
  });

  test("de une à 48 heures : « 2 h 10 », minutes sur deux chiffres", () => {
    expect(duree(130)).toBe(`2${INS}h${INS}10`);
    expect(duree(65)).toBe(`1${INS}h${INS}05`);
    expect(duree(2879)).toBe(`47${INS}h${INS}59`);
  });

  test("une heure ronde : « 2 h », sans « 00 »", () => {
    expect(duree(60)).toBe(`1${INS}h`);
    expect(duree(120)).toBe(`2${INS}h`);
  });

  test("à partir de 48 heures : en jours arrondis (3000 min → « 2 j »)", () => {
    expect(duree(2880)).toBe(`2${INS}j`);
    expect(duree(3000)).toBe(`2${INS}j`);
    expect(duree(5040)).toBe(`4${INS}j`);
    expect(duree(10 * 1440)).toBe(`10${INS}j`);
  });

  test("le nombre ne se sépare jamais de son unité : aucune espace ordinaire", () => {
    for (const m of [1, 45, 65, 130, 3000]) expect(duree(m)).not.toContain(" ");
  });

  test("une durée non entière est arrondie avant d'être découpée : jamais « 1 h 60 » ni « 60 min »", () => {
    expect(duree(119.6)).toBe(`2${INS}h`);
    expect(duree(59.6)).toBe(`1${INS}h`);
    expect(duree(119.4)).toBe(`1${INS}h${INS}59`);
    expect(duree(59.4)).toBe(`59${INS}min`);
    expect(duree(2879.6)).toBe(`2${INS}j`);
  });
});

describe("delta : l'évolution d'un chiffre d'une période à l'autre", () => {
  test("relative : 100 → 112 se lit « 12 % » en hausse", () => {
    expect(delta(112, 100)).toEqual({ sens: 1, texte: "12 %" });
  });

  test("relative : 100 → 97 se lit « 3 % » en baisse (la valeur absolue, le sens dit la flèche)", () => {
    expect(delta(97, 100)).toEqual({ sens: -1, texte: "3 %" });
  });

  test("moins d'un demi-pour-cent d'écart : « stable »", () => {
    expect(delta(100.4, 100)).toEqual({ sens: 0, texte: "stable" });
    expect(delta(100, 100)).toEqual({ sens: 0, texte: "stable" });
  });

  test("le double se lit « 100 % », de 0 vers rien « 100 % » en baisse", () => {
    expect(delta(200, 100)).toEqual({ sens: 1, texte: "100 %" });
    expect(delta(0, 50)).toEqual({ sens: -1, texte: "100 %" });
  });

  test("la période précédente à 0 : pas d'évolution relative (division par zéro)", () => {
    expect(delta(12, 0)).toBeNull();
  });

  test("une valeur manquante d'un côté ou de l'autre : rien", () => {
    expect(delta(null, 10)).toBeNull();
    expect(delta(10, null)).toBeNull();
    expect(delta(undefined, 10)).toBeNull();
    expect(delta(10, undefined)).toBeNull();
  });

  test("en points pour un taux : 0,70 → 0,75 se lit « 5 pts »", () => {
    expect(delta(0.75, 0.7, true)).toEqual({ sens: 1, texte: "5 pts" });
    expect(delta(0.6, 0.72, true)).toEqual({ sens: -1, texte: "12 pts" });
  });

  test("un seul point : « 1 pt », au singulier", () => {
    expect(delta(0.31, 0.3, true)).toEqual({ sens: 1, texte: "1 pt" });
    expect(delta(0.3, 0.31, true)).toEqual({ sens: -1, texte: "1 pt" });
  });

  test("en points, un écart de moins d'un demi-point : « stable »", () => {
    expect(delta(0.304, 0.3, true)).toEqual({ sens: 0, texte: "stable" });
  });

  test("en points, une période précédente à 0 se compare quand même", () => {
    expect(delta(0.2, 0, true)).toEqual({ sens: 1, texte: "20 pts" });
  });
});

describe("ventilation : où est l'argent livré", () => {
  const argent = (autres: Partial<ArgentLivre> = {}): ArgentLivre => ({
    livre_millimes: 500000, recu_millimes: 300000, chez_livreurs_millimes: 150000, retenu_millimes: 50000, rembourse_millimes: 20000, ...autres,
  });

  test("reçu, chez les livreurs, retenu, rendu : dans cet ordre", () => {
    expect(ventilation(argent())).toEqual([
      ["Reçu", 320000],
      ["Chez les livreurs", 150000],
      ["Retenu par les livreurs", 50000],
      ["Rendu aux clients", -20000],
    ]);
  });

  test("ce que les professionnels ont encore à régler a sa ligne", () => {
    expect(ventilation(argent({ a_regler_millimes: 74000 }))[2]).toEqual(["À régler par les professionnels", 74000]);
  });

  test("ses frais dits au versement : une ligne pour eux, une pour ce qui manque (bêta, Slim S013)", () => {
    expect(ventilation(argent({ dont_frais_millimes: 42000 })).slice(2, 4)).toEqual([["Frais des livreurs", 42000], ["Manque aux versements", 8000]]);
    expect(ventilation(argent({ dont_frais_millimes: 50000 })).map(([l]) => l)).not.toContain("Manque aux versements");
    expect(ventilation(argent({ dont_frais_millimes: 52000 }))[3]).toEqual(["Reçu en trop", -2000]);
  });

  test("une traite pas encore portée à la banque n'est pas reçue (alpha, Mourad R5)", () => {
    const v = ventilation(argent({ a_porter_millimes: 250000 }));
    expect(v.slice(0, 2)).toEqual([["Reçu", 70000], ["Chèques et traites à porter à la banque", 250000]]);
    expect(v.reduce((s, [, m]) => s + m, 0)).toBe(500000);
  });

  test("des versements sans frais notés : ce qu'ils ont retenu n'est pas un manque (alpha, Mourad R6)", () => {
    const v = ventilation(argent({ dont_frais_millimes: 17000, retenu_sans_detail_millimes: 33000 }));
    expect(v.slice(2, 4)).toEqual([["Frais des livreurs", 17000], ["Retenu, frais non notés", 33000]]);
    expect(ventilation(argent({ dont_frais_millimes: 10000, retenu_sans_detail_millimes: 33000 }))[4]).toEqual(["Manque aux versements", 7000]);
    expect(ventilation(argent({ retenu_sans_detail_millimes: 50000 }))[2]).toEqual(["Retenu par les livreurs", 50000]);
  });

  test("les lignes font le livré : le reçu est ce qui est entré, le rendu en ressort (15,500 livrés dont 4,900 rendus)", () => {
    expect(ventilation(argent()).reduce((s, [, m]) => s + m, 0)).toBe(500000);
    expect(ventilation(argent({ livre_millimes: 10600, recu_millimes: 10600, chez_livreurs_millimes: 0, retenu_millimes: 0, rembourse_millimes: 4900 })))
      .toEqual([["Reçu", 15500], ["Rendu aux clients", -4900]]);
  });

  test("ce qui est nul n'est pas listé", () => {
    expect(ventilation(argent({ chez_livreurs_millimes: 0, retenu_millimes: 0, rembourse_millimes: 0 }))).toEqual([["Reçu", 300000]]);
  });

  test("un avoir n'est pas de l'argent : dépensé, rendu ou déduit, il se lit à part de « Reçu »", () => {
    // Livré 150 : 50 en argent et 100 d'avoir ; revenus 180, dont 100 en avoir et 30 déduits d'une dette.
    const v = ventilation(argent({ livre_millimes: 150000, recu_millimes: 150000, chez_livreurs_millimes: 0, retenu_millimes: 0, rembourse_millimes: 180000,
      par_avoir_millimes: 100000, rendu_avoir_millimes: 100000, deduit_millimes: 30000 }));
    expect(v).toContainEqual(["Payé avec un avoir", 100000]);
    expect(v).toContainEqual(["Rendu en avoir", -100000]);
    expect(v).toContainEqual(["Rendu aux clients", -50000]);
    expect(v[0]).toEqual(["Reçu", 200000]);
    expect(v.reduce((s, [, m]) => s + m, 0)).toBe(150000);
  });
  // Le livreur porte la pièce à 50 et rend 57 : « Rendu aux clients −57 » et « Chez les livreurs −57 », deux fois la même somme.
  test("l'écart que le livreur a avancé se lit chez lui, pas une seconde fois dans le rendu", () => {
    expect(ventilation(argent({ livre_millimes: 50000, recu_millimes: 107000, chez_livreurs_millimes: -57000, retenu_millimes: 0, rembourse_millimes: 57000, remis_livreur_millimes: 57000 })))
      .toEqual([["Reçu", 107000], ["Chez les livreurs", -57000]]);
  });
  test("la pièce d'un échange rapportée un autre mois que la vente : ce qui s'est déduit a sa ligne, et le compte tombe juste", () => {
    const vente = ventilation(argent({ livre_millimes: 50000, recu_millimes: 0, chez_livreurs_millimes: 0, retenu_millimes: 0, rembourse_millimes: 0, a_regler_millimes: 50000, deduit_ici_millimes: 57000, deduit_millimes: 0 }));
    expect(vente).toContainEqual(["Déduit depuis, après un échange", 57000]);
    const retour = ventilation(argent({ recu_millimes: 0, chez_livreurs_millimes: 0, retenu_millimes: 0, rembourse_millimes: 57000, deduit_ici_millimes: 0, deduit_millimes: 57000 }));
    expect(retour).toContainEqual(["Déduit de ventes d'avant", -57000]);
    expect(retour.map(([l]) => l)).not.toContain("Rendu aux clients");
    // Le même mois : rien à dire de plus.
    expect(ventilation(argent({ rembourse_millimes: 57000, deduit_ici_millimes: 57000, deduit_millimes: 57000 })).filter(([l]) => l.startsWith("Déduit"))).toEqual([]);
  });
  test("le livré lui-même n'est pas une ligne de la ventilation", () => {
    expect(ventilation(argent()).map(([l]) => l)).not.toContain("Livré");
  });

  test("un montant négatif (une correction) reste visible", () => {
    expect(ventilation(argent({ recu_millimes: -1000, chez_livreurs_millimes: 0, retenu_millimes: 0, rembourse_millimes: 0 }))).toEqual([["Reçu", -1000]]);
  });

  test("tout à zéro, ou rien : une liste vide", () => {
    expect(ventilation(argent({ recu_millimes: 0, chez_livreurs_millimes: 0, retenu_millimes: 0, rembourse_millimes: 0 }))).toEqual([]);
    expect(ventilation(undefined)).toEqual([]);
  });
});

test("reperes : les jours nommés sous le graphique", () => {
  expect(reperes(7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(reperes(30)).toEqual([0, 7, 14, 21, 29]);
  expect(reperes(90)).toEqual([0, 30, 60, 89]);
});

// Dix-sept d'un côté, dix-neuf de l'autre : les deux de plus étaient des échanges (alpha, Nadia N115).
test("commandes livrées et échanges : les mêmes mots partout", () => {
  expect(ditLivrees(17, 2)).toBe("17 commandes livrées et 2 échanges");
  expect(ditLivrees(17, 2, "vente")).toBe("17 ventes et 2 échanges");
  expect(ditLivrees(1)).toBe("1 commande livrée");
  expect(ditLivrees(0, 1)).toBe("1 échange");
  expect(ditLivrees(0)).toBe("0 commande livrée");
  expect(ditLivrees(3010, undefined, "vente").replace(/[\u00a0\u202f]/g, " ")).toBe("3 010 ventes");
});
