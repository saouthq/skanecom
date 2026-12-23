import { describe, expect, test } from "bun:test";
import {
  ETATS_CODE, PEUT_PROMOUVOIR, TYPES_CODE, conditionsDe, jourLisible, messagePartage, messagePrixBarres, messagePromotions, offreDe, pluriel,
  type CodePromo, type EtatCode,
  jourDeTunis, jusquA, lignesDeSoldes, phraseCodes,
} from "@/lib/gestion/promotions";

/* Les promotions : codes promo (ce qu'ils offrent, leurs conditions, le
   message à partager) et prix barrés d'un rayon. */

const NBSP = " ";
const lisible = (s: string) => s.replace(/[  ]/g, " ");
const MAINTENANT = new Date("2026-12-05T10:00:00Z");

function code(c: Partial<CodePromo> = {}): CodePromo {
  return {
    id: "c1", code: "BIENVENUE", type: "pourcentage", valeur: 10, minimum_millimes: 0, debut: null, fin: null, debut_jour: null, fin_jour: null,
    limite_utilisations: null, une_fois_par_client: false, actif: true, etat: "actif", note: null, utilisations: 0, remises_millimes: 0,
    ventes_millimes: 0, encaisse_millimes: 0, derniere_utilisation: null, a_servi: false, cree_le: "2026-11-01T10:00:00Z", cree_par: null,
    ...c,
  };
}

describe("les constantes de l'écran", () => {
  test("un code est un prix : propriétaire et administrateur seulement", () => {
    expect(PEUT_PROMOUVOIR).toEqual(["proprietaire", "admin"]);
  });

  test("trois types de code : pourcentage, montant, livraison offerte", () => {
    expect(TYPES_CODE.map((t) => t.cle)).toEqual(["pourcentage", "montant", "livraison"]);
    for (const t of TYPES_CODE) expect(t.aide.endsWith(".")).toBe(true);
  });

  test("chaque état a son libellé et sa pastille", () => {
    const etats: EtatCode[] = ["actif", "programme", "termine", "epuise", "coupe"];
    for (const e of etats) {
      expect(ETATS_CODE[e].libelle.length).toBeGreaterThan(0);
      expect(ETATS_CODE[e].classe).toMatch(/^ui-etat/);
    }
    expect(ETATS_CODE.programme.libelle).toBe("Programmé");
    expect(ETATS_CODE.epuise.libelle).toBe("Épuisé");
  });
});

describe("jourLisible — « 12 octobre », l'année si ce n'est pas celle en cours", () => {
  test("un jour de l'année en cours, sans l'année", () => {
    expect(jourLisible("2026-10-12", MAINTENANT)).toBe("12 octobre");
  });

  test("un jour d'une autre année, avec l'année", () => {
    expect(jourLisible("2027-01-05", MAINTENANT)).toBe("5 janvier 2027");
    expect(jourLisible("2025-12-31", MAINTENANT)).toBe("31 décembre 2025");
  });

  test("le jour est lu tel quel, sans glisser d'un fuseau à l'autre : le 1er reste le 1er", () => {
    expect(jourLisible("2026-03-01", MAINTENANT)).toBe("1er mars");
    expect(jourLisible("2026-12-31", MAINTENANT)).toBe("31 décembre");
  });
});

describe("offreDe — ce que le code offre, en grand", () => {
  test("un pourcentage : « −10 % »", () => {
    expect(offreDe({ type: "pourcentage", valeur: 10 })).toBe("−10 %");
  });

  test("un montant en millimes : « −20,000 TND »", () => {
    expect(offreDe({ type: "montant", valeur: 20000 })).toBe("−20,000 TND");
    expect(offreDe({ type: "montant", valeur: 1_500_000 })).toBe(`−1${NBSP}500,000 TND`);
  });

  test("un montant sans valeur se lit zéro plutôt que de casser", () => {
    expect(offreDe({ type: "montant", valeur: null })).toBe("−0,000 TND");
  });

  test("la livraison offerte", () => {
    expect(offreDe({ type: "livraison", valeur: null })).toBe("Livraison offerte");
  });
});

describe("conditionsDe — dans l'ordre où l'acheteur les rencontre", () => {
  test("sans rien : « sans condition »", () => {
    expect(conditionsDe(code(), MAINTENANT)).toEqual(["sans condition"]);
  });

  test("un minimum d'achat en dinars", () => {
    expect(conditionsDe(code({ minimum_millimes: 150000 }), MAINTENANT)).toEqual(["dès 150,000 TND d'achat"]);
  });

  test("une fois par client", () => {
    expect(conditionsDe(code({ une_fois_par_client: true }), MAINTENANT)).toEqual(["une fois par client"]);
  });

  test("une période : du premier au dernier jour", () => {
    expect(conditionsDe(code({ debut_jour: "2026-12-01", fin_jour: "2026-12-31" }), MAINTENANT)).toEqual(["du 1er décembre au 31 décembre"]);
  });

  test("une période qui déborde sur l'année suivante dit l'année de la fin", () => {
    expect(conditionsDe(code({ debut_jour: "2026-12-20", fin_jour: "2027-01-10" }), MAINTENANT)).toEqual(["du 20 décembre au 10 janvier 2027"]);
  });

  test("une fin seule : « jusqu'au … » ; un début seul : « à partir du … »", () => {
    expect(conditionsDe(code({ fin_jour: "2026-12-24" }), MAINTENANT)).toEqual(["jusqu'au 24 décembre"]);
    expect(conditionsDe(code({ debut_jour: "2026-12-26" }), MAINTENANT)).toEqual(["à partir du 26 décembre"]);
  });

  test("une limite d'utilisations : « 1 utilisation au plus », « 50 utilisations au plus »", () => {
    expect(conditionsDe(code({ limite_utilisations: 1 }), MAINTENANT)).toEqual(["1 utilisation au plus"]);
    expect(conditionsDe(code({ limite_utilisations: 50 }), MAINTENANT)).toEqual(["50 utilisations au plus"]);
  });

  test("une grande limite groupe ses milliers : « 1 000 utilisations au plus »", () => {
    expect(conditionsDe(code({ limite_utilisations: 1000 }), MAINTENANT).map(lisible)).toEqual(["1 000 utilisations au plus"]);
  });

  test("une limite à zéro (non fixée) ne s'affiche pas", () => {
    expect(conditionsDe(code({ limite_utilisations: 0 }), MAINTENANT)).toEqual(["sans condition"]);
  });

  test("tout ensemble, dans l'ordre : minimum, une fois, période, limite", () => {
    expect(conditionsDe(code({ minimum_millimes: 99000, une_fois_par_client: true, debut_jour: "2026-12-01", fin_jour: "2026-12-31", limite_utilisations: 200 }), MAINTENANT))
      .toEqual(["dès 99,000 TND d'achat", "une fois par client", "du 1er décembre au 31 décembre", "200 utilisations au plus"]);
  });
});

describe("messagePartage — le message pour WhatsApp ou une story", () => {
  test("un pourcentage : « -10 % sur votre commande » avec un trait d'union simple (lisible partout)", () => {
    expect(messagePartage(code(), "Maymar", null, MAINTENANT)).toBe("Maymar : -10 % sur votre commande avec le code BIENVENUE.");
  });

  test("un montant : « -20,000 TND sur votre commande »", () => {
    expect(messagePartage(code({ type: "montant", valeur: 20000, code: "MOINS20" }), "Maymar", null, MAINTENANT))
      .toBe("Maymar : -20,000 TND sur votre commande avec le code MOINS20.");
  });

  test("la livraison offerte", () => {
    expect(messagePartage(code({ type: "livraison", valeur: null, code: "LIVRAISON" }), "Maymar", null, MAINTENANT))
      .toBe("Maymar : la livraison offerte avec le code LIVRAISON.");
  });

  test("le minimum et la date de fin entre parenthèses, puis l'adresse de la boutique", () => {
    expect(messagePartage(code({ minimum_millimes: 200000, fin_jour: "2026-12-31", une_fois_par_client: true, limite_utilisations: 10 }), "Maymar", "https://maymar.tn", MAINTENANT))
      .toBe("Maymar : -10 % sur votre commande avec le code BIENVENUE (dès 200,000 TND d'achat, jusqu'au 31 décembre). https://maymar.tn");
  });

  test("seule la date de fin compte parmi les dates (le début n'est pas annoncé)", () => {
    expect(messagePartage(code({ debut_jour: "2026-12-10" }), "Maymar", null, MAINTENANT)).toBe("Maymar : -10 % sur votre commande avec le code BIENVENUE.");
  });
});

describe("messagePromotions et messagePrixBarres — les refus de la base", () => {
  test("codes promo : rôle, module, code disparu", () => {
    expect(messagePromotions("role", "x")).toContain("un code promo est un prix, il revient à la direction");
    expect(messagePromotions("module", "x")).toBe("Les codes promo ne sont pas ouverts pour cette boutique : SkanEcom les ouvre sur demande.");
    expect(messagePromotions("introuvable", "x")).toBe("Ce code n'existe plus dans cette boutique.");
    expect(messagePromotions("code", "Ce code existe déjà")).toBe("Ce code existe déjà");
    expect(messagePromotions(undefined, "Erreur")).toBe("Erreur");
  });

  test("prix barrés : rôle, module, opération disparue, opération déjà terminée", () => {
    expect(messagePrixBarres("role", "x")).toContain("des prix barrés sont des prix, ils reviennent à la direction");
    expect(messagePrixBarres("module", "x")).toBe("Les promotions ne sont pas ouvertes pour cette boutique : SkanEcom les ouvre sur demande.");
    expect(messagePrixBarres("introuvable", "x")).toBe("Cette opération n'existe plus dans cette boutique.");
    expect(messagePrixBarres("etat", "x")).toBe("Cette opération est déjà terminée : ses prix ont été rendus.");
    expect(messagePrixBarres("rayon", "Rayon vide")).toBe("Rayon vide");
    expect(messagePrixBarres(undefined, "Erreur")).toBe("Erreur");
  });
});

describe("pluriel — « 1 déclinaison », « 12 déclinaisons »", () => {
  test("un et zéro au singulier, deux et plus au pluriel (usage français)", () => {
    expect(pluriel(0, "déclinaison")).toBe("0 déclinaison");
    expect(pluriel(1, "déclinaison")).toBe("1 déclinaison");
    expect(pluriel(2, "déclinaison")).toBe("2 déclinaisons");
    expect(pluriel(12, "produit")).toBe("12 produits");
  });

  test("un pluriel irrégulier se donne en troisième argument", () => {
    expect(pluriel(3, "rayon principal", "rayons principaux")).toBe("3 rayons principaux");
    expect(pluriel(1, "rayon principal", "rayons principaux")).toBe("1 rayon principal");
  });

  test("les milliers sont groupés à la française : « 1 500 déclinaisons »", () => {
    expect(lisible(pluriel(1500, "déclinaison"))).toBe("1 500 déclinaisons");
    expect(pluriel(1500, "déclinaison")).toMatch(/^1[  ]500 /);
  });
});

describe("le dernier jour d'une opération", () => {
  test("en toutes lettres ; le jour même, « ce soir, minuit »", () => {
    // 23 h 30 à Tunis, le 30 : à Greenwich, 22 h 30.
    const soir = new Date("2026-12-30T22:30:00Z");
    expect(jusquA("2026-12-31", soir)).toBe("jusqu'au 31 décembre inclus");
    expect(jusquA("2026-12-30", soir)).toBe("jusqu'à ce soir, minuit");
    expect(jusquA("2027-01-02", soir)).toBe("jusqu'au 2 janvier 2027 inclus");
  });
  test("le jour est celui de Tunis : une heure avant minuit à Greenwich, on est déjà le lendemain", () => {
    expect(jourDeTunis(new Date("2026-12-31T22:59:59Z"))).toBe("2026-12-31");
    expect(jourDeTunis(new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01");
  });
});

describe("l'aperçu d'une opération (bêta, Slim S032, S034)", () => {
  const ligne = (nom: string, avant: number, apres: number, achat: number | null, tva: number | null = null) =>
    ({ produit_id: nom, nom, avant, apres, versions: 1, achat, tva });
  test("la marge qui reste, hors taxe quand le taux est connu ; ce qui se vend à perte d'abord", () => {
    const vues = lignesDeSoldes({
      declinaisons: 3, deja_soldees: 0, produits: 3, achats: true, codes: [],
      lignes: [ligne("Nappe", 40000, 28000, 14000), ligne("Foulard", 14000, 11900, 10500, 19), ligne("Trousse", 9000, 6300, null)],
    });
    expect(vues.map((l) => l.nom)).toEqual(["Foulard", "Nappe", "Trousse"]);
    // 11,900 TTC à 19 % : 10,000 hors taxe, moins cher que les 10,500 payés.
    expect(vues[0]).toMatchObject({ taux: -5, perte: true });
    expect(vues[1]).toMatchObject({ taux: 50, perte: false });
    expect(vues[2]).toMatchObject({ taux: null, perte: false });
  });
  test("un code s'ajoute au prix baissé : le total, pas l'addition", () => {
    expect(lisible(phraseCodes([{ code: "MERCI10", type: "pourcentage", valeur: 10 }], 30)))
      .toBe("Le code MERCI10 (−10 %) s'ajoute à ces prix : −30 % puis −10 %, cela fait −37 % pour votre client.");
    const deux = lisible(phraseCodes([{ code: "MOINS5", type: "montant", valeur: 5000 }, { code: "VIP20", type: "pourcentage", valeur: 20 }], 50));
    expect(deux).toBe("Les codes MOINS5 (−5,000 TND) et VIP20 (−20 %) s'ajoutent à ces prix : −50 % puis −20 %, cela fait −60 % pour votre client.");
    expect(lisible(phraseCodes([{ code: "MOINS5", type: "montant", valeur: 5000 }], 50))).toBe("Le code MOINS5 (−5,000 TND) s'ajoute à ces prix.");
    const cinq = ["A", "B", "C", "D", "E"].map((c) => ({ code: c, type: "montant" as const, valeur: 1000 }));
    expect(lisible(phraseCodes(cinq, 50))).toContain("et 2 autres s'ajoutent");
    expect(lisible(phraseCodes(cinq.slice(0, 4), 50))).toContain("et un autre s'ajoutent");
    const pourcent = [10, 25].map((valeur) => ({ code: `P${valeur}`, type: "pourcentage" as const, valeur }));
    expect(lisible(phraseCodes(pourcent, 20))).toContain("−20 % puis −25 %, cela fait −40 %");
  });
});
