import { describe, expect, test } from "bun:test";
import { TRESORERIE, argentDesLivreurs, compteDuVersement, ditFraisProposes, ecartTrenteJours, etatVersement, joursDepuis, lisBordereau, messageEncaissement, nomTransporteur, numerosColles, pasUnMontant, refusDuVersement, ditSansEncaisser } from "@/lib/gestion/encaissements";

/* L'argent des livreurs : le nom d'un transporteur, l'ancienneté d'un colis
   à recevoir, qui tient la trésorerie, et les mots des refus. */

describe("nomTransporteur", () => {
  test("le nom saisi est rendu tel quel", () => {
    expect(nomTransporteur("Aramex")).toBe("Aramex");
    expect(nomTransporteur("First Delivery Tunisie")).toBe("First Delivery Tunisie");
  });

  test("sans transporteur saisi : « Transporteur non précisé »", () => {
    expect(nomTransporteur(null)).toBe("Transporteur non précisé");
  });
});

describe("joursDepuis : les jours écoulés, jamais négatifs", () => {
  const maintenant = Date.parse("2026-12-05T12:00:00Z");

  test("sans date : 0", () => {
    expect(joursDepuis(null, maintenant)).toBe(0);
    expect(joursDepuis("", maintenant)).toBe(0);
  });

  test("les jours du calendrier de Tunis : livré hier soir, « il y a 1 j » dès ce matin (bêta, Slim S020)", () => {
    expect(joursDepuis("2026-12-05T08:00:00Z", maintenant)).toBe(0);
    expect(joursDepuis("2026-12-04T12:00:01Z", maintenant)).toBe(1);
    // 23 h 30 à Tunis le 4, 0 h 30 le 5 : la veille, puis le jour même.
    expect(joursDepuis("2026-12-04T22:30:00Z", maintenant)).toBe(1);
    expect(joursDepuis("2026-12-04T23:30:00Z", maintenant)).toBe(0);
    expect(joursDepuis("2026-11-21T12:00:00Z", maintenant)).toBe(14);
  });

  test("une date à venir donne 0, pas un nombre négatif", () => {
    expect(joursDepuis("2026-12-10T00:00:00Z", maintenant)).toBe(0);
  });

  test("le décalage horaire écrit dans la date est respecté", () => {
    expect(joursDepuis("2026-12-04T13:00:00+01:00", maintenant)).toBe(1);
  });

  test("très ancien : un an fait 365 jours", () => {
    expect(joursDepuis("2025-12-05T12:00:00Z", maintenant)).toBe(365);
  });

  test("sans « maintenant », la date du jour sert", () => {
    expect(joursDepuis(new Date(Date.now() - 3 * 86_400_000 - 1000).toISOString())).toBe(3);
  });
});

describe("argentDesLivreurs : la ligne d'Aujourd'hui", () => {
  const maintenant = Date.parse("2027-02-05T12:00:00Z");
  const g = (nombre: number, total_millimes: number, jour: string | null) => ({ nombre, total_millimes, plus_ancienne: jour && `2027-${jour}T10:00:00Z` });
  const dit = (...groupes: ReturnType<typeof g>[]) => argentDesLivreurs(groupes, (m) => (m / 1000).toFixed(3).replace(".", ","), maintenant);
  test("rien chez eux : pas de ligne", () => expect(dit()).toBeNull());
  test("ce qu'ils doivent, et ce qui traîne", () => {
    expect(dit(g(1, 64_000, "02-01"))).toEqual({ nombre: 1, titre: "Argent chez les livreurs", alerte: false, detail: "64,000 TND pour 1 colis livré : à rapprocher au prochain versement." });
    expect(dit(g(2, 64_000, "01-10"), g(1, 10_000, "02-01"))).toEqual({ nombre: 3, titre: "Argent chez les livreurs", alerte: true, detail: "74,000 TND pour 3 colis livrés · le plus ancien attend depuis 26 jours : réclamez le versement." });
  });
  // Un échange rendu, livré il y a trois semaines : elle disait « −24,900 TND, réclamez le versement » (alpha, Nadia N111).
  test("quand c'est la boutique qui doit, rien ne se réclame", () => {
    expect(dit(g(1, -24_900, "01-10"))).toEqual({ nombre: 1, titre: "Compte avec les livreurs", alerte: false, detail: "Vous leur devez 24,900 TND, à déduire de leurs prochains colis." });
  });
  // Un échange où il a rendu autant qu'il a touché : trois semaines après, il n'y a rien à réclamer.
  test("des colis qui se compensent : rien à réclamer, même anciens", () => {
    expect(dit(g(2, 0, "01-10"))).toMatchObject({ alerte: false, detail: "0,000 TND pour 2 colis livrés : à rapprocher au prochain versement." });
  });
  test("l'un doit, à l'autre on doit : chacun son compte", () => {
    expect(dit(g(1, 100_000, "02-01"), g(1, -24_900, "01-10"))).toMatchObject({ nombre: 1, alerte: false, detail: "100,000 TND pour 1 colis livré : à rapprocher au prochain versement. Et vous devez 24,900 TND à un autre livreur, à déduire de ses prochains colis." });
    expect(dit(g(1, 100_000, "02-01"), g(1, -20_000, null), g(1, -4_900, null))?.detail).toEndWith("Et vous devez 24,900 TND à d'autres livreurs, à déduire de leurs prochains colis.");
  });
});

describe("qui tient la trésorerie", () => {
  test("le propriétaire, l'administrateur et la comptabilité enregistrent et annulent un versement", () => {
    expect(TRESORERIE).toEqual(["proprietaire", "admin", "comptable"]);
  });
});

describe("messageEncaissement : les mots des refus", () => {
  test("chaque indice connu a sa phrase", () => {
    expect(messageEncaissement("role", "x")).toBe("Seuls le propriétaire et l'administrateur enregistrent l'argent reçu.");
    expect(messageEncaissement("commandes", "x")).toBe("Cochez les colis que couvre ce versement.");
    expect(messageEncaissement("montant", "x")).toBe("Le montant reçu est illisible.");
    expect(messageEncaissement("date", "x")).toBe("La date du versement ne peut être ni dans le futur, ni il y a plus d'un an.");
    expect(messageEncaissement("deja", "x")).toContain("déjà été rapproché");
    expect(messageEncaissement("transporteur", "x")).toBe("Un de ces colis est passé par un autre livreur.");
    expect(messageEncaissement("commande", "x")).toBe("Un de ces colis n'est plus à recevoir : la liste est à jour.");
    expect(messageEncaissement("versement", "x")).toBe("Ce versement a déjà été annulé.");
    expect(messageEncaissement("texte", "x")).toBe("La référence (80 caractères) ou la note (500) est trop longue.");
  });

  test("un indice inconnu rend le message brut ; sans message, « L'enregistrement a échoué. »", () => {
    expect(messageEncaissement("autre", "Brut")).toBe("Brut");
    expect(messageEncaissement(undefined, "Brut")).toBe("Brut");
    expect(messageEncaissement(undefined, "")).toBe("L'enregistrement a échoué.");
  });
});

describe("compteDuVersement : ce que le livreur garde, ce qu'il doit rendre", () => {
  test("ses frais par colis dits une fois : l'écart ne montre plus que l'argent qui manque (bêta, Slim S013)", () => {
    expect(compteDuVersement(200_000, 3, 7_000, 179_000)).toEqual({ frais: 21_000, aRendre: 179_000, ecart: 0 });
    expect(compteDuVersement(200_000, 3, 7_000, 170_000)).toEqual({ frais: 21_000, aRendre: 179_000, ecart: -9_000 });
  });
  test("sans frais dits : l'écart se compte sur l'attendu", () => {
    expect(compteDuVersement(200_000, 3, null, 195_000)).toEqual({ frais: 0, aRendre: 200_000, ecart: -5_000 });
  });
  test("rien de reçu encore : pas d'écart", () => {
    expect(compteDuVersement(200_000, 3, 7_000, null).ecart).toBeNull();
  });
  test("des frais plus grands que ce qu'il a encaissé : on les lui doit, ils ne s'effacent pas", () => {
    expect(compteDuVersement(5_000, 1, 7_000, 0)).toEqual({ frais: 7_000, aRendre: -2_000, ecart: null });
  });
  test("cinq courses à 5 dont trois sans rien à encaisser, et 8 de retour : le compte est bon sans tricher (Nadia N109, Mourad N096)", () => {
    expect(compteDuVersement(100_000, 5, 5_000, 67_000, 8_000)).toEqual({ frais: 33_000, aRendre: 67_000, ecart: 0 });
    expect(compteDuVersement(100_000, 5, null, 90_000, 8_000)).toEqual({ frais: 8_000, aRendre: 92_000, ecart: -2_000 });
  });
  test("il a rendu plus qu'il n'a touché : pas d'écart, et ses frais s'ajoutent à ce qu'on lui doit (alpha, Nadia N102)", () => {
    expect(compteDuVersement(-24_900, 1, 5_000, 0)).toEqual({ frais: 5_000, aRendre: -29_900, ecart: null });
    expect(compteDuVersement(-24_900, 1, null, null)).toEqual({ frais: 0, aRendre: -24_900, ecart: null });
  });
});

describe("numerosColles : le bordereau du livreur, collé tel quel", () => {
  test("chaque numéro une fois, quelle que soit la casse", () => {
    expect(numerosColles("cmd-2026-00012 payé ; CMD-2026-00013\nCMD-2026-00012")).toEqual(["CMD-2026-00012", "CMD-2026-00013"]);
    expect(numerosColles("rien ici, 20 123 456")).toEqual([]);
  });
  test("un rang plus long n'est jamais coupé en un autre numéro (facture simple relue, 24/12)", () => {
    expect(numerosColles("CMD-2026-100000 CMD-2026-1000000")).toEqual(["CMD-2026-100000", "CMD-2026-1000000"]);
  });
  test("un préfixe avec un chiffre, comme la console l'accepte", () => {
    expect(numerosColles("KBL3-2026-00007")).toEqual(["KBL3-2026-00007"]);
  });
});

describe("lisBordereau : les numéros courts comptent, et rien ne se perd sans le dire (alpha, Mourad N102)", () => {
  const liste = ["KHE-2027-00030", "KHE-2027-00031", "KHE-2027-00033", "KHE-2027-00036", "KHE-2026-00040", "KHE-2027-00040"];
  const vide = { trouves: [], courts: [], inconnus: [], ambigus: [], perdus: [] };

  test("« 36 », « 00031;00033 » : cochés, et l'écran dit ce qu'il en a compris", () => {
    expect(lisBordereau("KHE-2027-00030\n00031;00033\n36\nKHE-2027-99999", liste)).toEqual({
      ...vide,
      trouves: ["KHE-2027-00030", "KHE-2027-00031", "KHE-2027-00033", "KHE-2027-00036"],
      courts: [["00031", "KHE-2027-00031"], ["00033", "KHE-2027-00033"], ["36", "KHE-2027-00036"]],
      inconnus: ["KHE-2027-99999"],
    });
    expect(lisBordereau("N° 31 et 33, 2027-00036", liste).trouves).toEqual(["KHE-2027-00036", "KHE-2027-00031", "KHE-2027-00033"]);
  });
  test("un numéro court absent de la liste, ou porté par deux colis, se dit", () => {
    expect(lisBordereau("36 40 77", liste)).toEqual({ ...vide, trouves: ["KHE-2027-00036"], courts: [["36", "KHE-2027-00036"]], inconnus: ["77"], ambigus: ["40"] });
    expect(lisBordereau("2027-00040, 2025-00001", liste)).toEqual({ ...vide, trouves: ["KHE-2027-00040"], courts: [["2027-00040", "KHE-2027-00040"]], inconnus: ["2025-00001"] });
  });
  test("une quantité, un téléphone, un montant ou une date ne cochent jamais un colis", () => {
    expect(lisBordereau("KHE-2027-00030\t31\tMohamed\t20 123 456\t85,000", liste)).toEqual({ ...vide, trouves: ["KHE-2027-00030"] });
    expect(lisBordereau("KHE-2027-00030 36 85,000 DT", liste)).toEqual({ ...vide, trouves: ["KHE-2027-00030"] });
    expect(lisBordereau("Le 01/03/2027, +216 20 123 456 : 1 250,000\n2027-03-01 · 36 dinars", liste)).toEqual(vide);
    expect(lisBordereau("", liste)).toEqual(vide);
  });
  test("des zéros de tête ne trompent pas, même au milieu d'une phrase", () => {
    expect(lisBordereau("00036 Mohamed, Sousse 4000, 85,000", liste)).toEqual({ ...vide, trouves: ["KHE-2027-00036"], courts: [["00036", "KHE-2027-00036"]] });
  });
  test("une ligne où un nombre reste sans être compris revient à l'écran, telle quelle", () => {
    expect(lisBordereau("KHE-2027-00030\n 36   Mohamed\t85,000 \nMerci", liste)).toEqual({ ...vide, trouves: ["KHE-2027-00030"], perdus: ["36 Mohamed 85,000"] });
    // Des chiffres collés à des lettres : ni lus, ni passés sous silence.
    expect(lisBordereau("KHE202700030\nx36", liste)).toEqual({ ...vide, perdus: ["KHE202700030", "x36"] });
  });
});

describe("etatVersement : ce qui se lit au journal", () => {
  const montant = (m: number) => `${m / 1000} TND`;
  const v = (x: Partial<Parameters<typeof etatVersement>[0]>) => etatVersement({ ecart_millimes: 0, manque_millimes: 0, solde_le: null, annule_le: null, ...x }, montant);
  test("il manque de l'argent : c'est ce qui se dit d'abord (S025)", () => {
    expect(v({ ecart_millimes: -9_000, manque_millimes: 9_000 })).toEqual({ texte: "Il manque 9 TND", ton: "rouge" });
  });
  test("le compte y est", () => {
    expect(v({}).ton).toBe("vert");
  });
  test("un écart qu'on n'attend plus ; un trop-perçu, un manque ancien", () => {
    expect(v({ ecart_millimes: -9_000, solde_le: "2026-12-05" })).toEqual({ texte: "-9 TND, plus attendus", ton: "" });
    expect(v({ ecart_millimes: 2_000 })).toEqual({ texte: "+2 TND", ton: "bleu" });
    expect(v({ ecart_millimes: -2_000 })).toEqual({ texte: "-2 TND", ton: "rouge" });
  });
  test("ses frais dits après coup, sans tarif par colis : ce qui reste est un écart, plus des frais à noter (Mourad N096)", () => {
    expect(v({ ecart_millimes: -2_000, frais_colis_millimes: null, autres_frais_millimes: 8_000 })).toEqual({ texte: "-2 TND", ton: "rouge" });
  });
  test("ses frais jamais notés : ce qu'il a retenu n'est pas un manque (Mourad R6)", () => {
    expect(v({ ecart_millimes: -9_000, frais_colis_millimes: null })).toEqual({ texte: "9 TND retenus, frais non notés", ton: "" });
    expect(v({ ecart_millimes: -9_000, frais_colis_millimes: 0 }).ton).toBe("rouge");
  });
  test("annulé passe avant le reste", () => {
    expect(v({ annule_le: "2026-12-05", manque_millimes: 9_000 }).texte).toContain("nnulé");
  });
});

describe("ecartTrenteJours : ce qui manque, et ce qui ne se sait pas (alpha, Mourad R6)", () => {
  const montant = (m: number) => `${m / 1000}`;
  const dit = (t: Partial<Parameters<typeof ecartTrenteJours>[0]>) => ecartTrenteJours({ nombre: 4, recu_millimes: 1_000_000, frais_millimes: 0, ecart_millimes: 0, ...t }, montant);
  test("trois anciens versements sans frais notés, un quatrième juste : rien n'a manqué, 33 se disent à part", () => {
    expect(dit({ frais_millimes: 56_000, ecart_millimes: -33_000, sans_frais: 3, ecart_sans_frais_millimes: -33_000 }))
      .toEqual({ millimes: 0, dit: "rien n'a manqué · leurs frais : 56 · et 33 retenus sur 3 versements où leurs frais n'étaient pas notés" });
    expect(dit({ frais_millimes: 56_000, ecart_millimes: -14_000, sans_frais: 1, ecart_sans_frais_millimes: -9_000 }))
      .toEqual({ millimes: -5_000, dit: "ce qui a manqué, en dehors de leurs frais · leurs frais : 56 · et 9 retenus sur un versement où leurs frais n'étaient pas notés" });
  });
  test("tous les frais notés", () => {
    expect(dit({ frais_millimes: 56_000, sans_frais: 0, ecart_sans_frais_millimes: 0 })).toEqual({ millimes: 0, dit: "rien n'a manqué · leurs frais : 56" });
    expect(dit({ frais_millimes: 56_000, ecart_millimes: 2_000, sans_frais: 0 }).dit).toStartWith("reçu en plus de l'attendu");
  });
  test("aucun frais noté : comme avant", () => {
    expect(dit({ ecart_millimes: -9_000 })).toEqual({ millimes: -9_000, dit: "retenu par les livreurs (frais, colis manquants)" });
    expect(dit({ ecart_millimes: 9_000, sans_frais: 4 }).dit).toBe("reçu en plus de l'attendu");
    expect(dit({ sans_frais: 4 }).dit).toBe("rien de retenu");
  });
});

describe("le versement qui explique (alpha, Nadia N115)", () => {
  const montant = (m: number) => (m / 1000).toFixed(3).replace(".", ",");
  test("le prix proposé compte tous les colis portés, et dit d'où il vient", () => {
    const f = { par_colis: 5000, dit: 5500, le: "2027-02-08", nombre: 10, oublies: 1, total: 55000 };
    expect(ditFraisProposes(f, montant)).toMatch(/^Le 8 février( 2027)?, il a gardé 55,000 pour 11 colis, dont 1 sans rien à encaisser : 5,000 chacun\.$/);
    expect(ditFraisProposes({ ...f, par_colis: 5500, oublies: 0 }, montant)).toBeNull();
    expect(ditFraisProposes(null, montant)).toBeNull();
  });
  test("un bouton gris dit pourquoi", () => {
    const vide = { garde: "", autres: "", recu: "" };
    expect(refusDuVersement(vide)).toBeNull();
    expect(refusDuVersement({ garde: "5,", autres: "8.500", recu: "1 051,5" })).toBeNull();
    expect(refusDuVersement({ ...vide, garde: "abc", recu: "12" })).toBe("« abc » n'est pas un montant : écrivez ce qu'il garde par colis comme 5 ou 5,500.");
    expect(refusDuVersement({ ...vide, garde: "-5" })).toBe("Ce qu'il garde par colis ne peut pas être négatif : mettez 0 s'il ne garde rien.");
    expect(refusDuVersement({ ...vide, garde: "5", autres: "-156" })).toContain("Il vous a versé plus, pour un colis perdu par exemple ? Comptez-le dans le montant reçu.");
    expect(refusDuVersement({ ...vide, recu: "− 20" })).toBe("Le montant reçu ne peut pas être négatif.");
    expect(refusDuVersement({ ...vide, recu: "mille" })).toBe("« mille » n'est pas un montant : écrivez ce que vous avez reçu comme 895,500.");
  });
  test("la même lecture pour un règlement", () => {
    expect(pasUnMontant("", "non", "x")).toBeNull();
    expect(pasUnMontant("12-5", "non", "un montant comme 12,500")).toBe("« 12-5 » n'est pas un montant : écrivez un montant comme 12,500.");
  });
});

describe("un colis porté sans rien à encaisser (alpha, Mourad N103)", () => {
  test("« rapporté » ne se dit que d'un colis revenu", () => {
    expect(ditSansEncaisser({ motif: "refuse", revenu: true })).toBe("refusé, rapporté");
    expect(ditSansEncaisser({ motif: "refuse", revenu: false })).toBe("refusé, pas encore rapporté");
    expect(ditSansEncaisser({ motif: "refuse", revenu: null })).toBe("refusé");
  });
  test("les autres disent pourquoi, comme avant", () => {
    expect(ditSansEncaisser({ motif: "en_ligne" })).toBe("déjà payée en ligne");
    expect(ditSansEncaisser({})).toBe("échange ou remplacement, sans rien à payer");
  });
});
