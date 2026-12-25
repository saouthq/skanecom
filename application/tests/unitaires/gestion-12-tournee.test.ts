import { describe, expect, test } from "bun:test";
import { aEncaisser, bilanLot, ceQuiManque, lienTournee, messagesTournee, ordreTournee, plusAPorter, pourquoiRien, pretsAPartir, type ColisTournee } from "@/lib/gestion/tournee";
import { messageReprise, repriseEnTournee } from "@/lib/gestion/reprise";

/* La tournée du livreur en message (lib/gestion/tournee.ts) : pour qui n'a pas d'imprimante. */

const colis = (c: Partial<ColisTournee>): ColisTournee => ({
  numero: "CHE-2026-00008", nom: "Yasmine Trabelsi", telephone: "+21655666777", ligne1: "12 rue des Jasmins", ligne2: null,
  code_postal: "2080", ville: "Ariana", gouvernorat: "Ariana", note_client: null, statut_paiement: "en_attente", total: 64_000, ...c,
});
const LE = new Date("2026-12-28T08:00:00Z");
const lu = (x: string) => x.replace(/[\u00a0\u202f]/g, " ");

describe("la tournée du livreur", () => {
  test("annulée ou refusée depuis : plus rien à porter ; livrée ou en route, son bordereau se réimprime", () => {
    expect(["annulee", "refusee", "confirmee", "expediee", "livree"].filter((statut) => plusAPorter({ statut }))).toEqual(["annulee", "refusee"]);
  });

  // Mourad N097 : « 8 colis · 594,600 TND », dont un dont la pièce était encore à Sfax ; la liste n'en remettait que 7.
  test("un colis à qui il manque une pièce n'est ni compté, ni dans le total ; il est nommé à part", () => {
    const { prets, attendent } = pretsAPartir([
      colis({ total: 551_100 }),
      { ...colis({ numero: "KHE-2027-00032", total: 43_500 }), attend: "1 pièce à « Magasin Sfax »" },
      { ...colis({ numero: "KHE-2027-00033", total: 10_000 }), attend: null, attend_arrivage: true },
    ]);
    expect(lu(messagesTournee("Kheireddine", prets, LE)[0])).toContain("1 colis, 551,100 TND à encaisser");
    expect(attendent.map((c) => `${c.numero} ${ceQuiManque(c)}`)).toEqual(["KHE-2027-00032 attend 1 pièce à « Magasin Sfax »", "KHE-2027-00033 attend son arrivage"]);
  });

  test("qui, où, à quel numéro, combien, et le total à rapporter", () => {
    const [m, ...suite] = messagesTournee("Chez Nadia", [
      colis({ note_client: " Sonner deux fois,\n la sonnette est faible " }),
      colis({ numero: "CHE-2026-00009", nom: "Karim", ville: "La Marsa", code_postal: null, gouvernorat: "Tunis", ligne2: "Appt 3", total: 194_000 }),
    ], LE);
    expect(suite).toEqual([]);
    expect(lu(m)).toBe([
      "Chez Nadia, tournée du lundi 28 décembre\n2 colis, 258,000 TND à encaisser",
      "1. Yasmine Trabelsi\n+216 55 666 777\n12 rue des Jasmins, 2080 Ariana\nNote : Sonner deux fois, la sonnette est faible\nÀ encaisser : 64,000 TND\nCommande CHE-2026-00008",
      "2. Karim\n+216 55 666 777\n12 rue des Jasmins, Appt 3, La Marsa (Tunis)\nÀ encaisser : 194,000 TND\nCommande CHE-2026-00009",
      "Total à rapporter : 258,000 TND",
    ].join("\n\n"));
  });

  test("une seule consigne : ce que la boutique dit au livreur remplace la note du client (alpha, Mourad N075)", () => {
    const [m] = messagesTournee("Chez Nadia", [colis({ consigne: "Appeler avant de monter.", note_client: "2e étage" })], LE);
    expect(lu(m)).toContain("2080 Ariana\nÀ savoir : Appeler avant de monter.\nÀ encaisser");
    expect(lu(m)).not.toContain("2e étage");
  });

  test("pourquoi rien : l'échange à zéro dinar d'abord, même pour qui règle plus tard", () => {
    const pro = colis({ total: 0, echange: true, reglement: { moyen: "virement" } });
    expect(pourquoiRien(pro)).toBe("echange");
    expect(messagesTournee("Chez Nadia", [pro], LE)[0]).toContain("Échange : rien à encaisser");
    expect(pourquoiRien({ ...pro, total: 12_000 })).toBe("plus_tard");
    expect(pourquoiRien(colis({ total: 12_000, echange: true }))).toBeNull();
    expect(pourquoiRien(colis({ statut_paiement: "paye", reglement: {} }))).toBe("paye");
  });

  test("un colis déjà payé ne se fait pas payer deux fois", () => {
    expect(aEncaisser(colis({ statut_paiement: "paye" }))).toBe(0);
    const [m] = messagesTournee("Chez Nadia", [colis({ statut_paiement: "paye" })], LE);
    expect(m).toContain("1 colis, rien à encaisser");
    expect(m).toContain("Déjà payé : rien à encaisser");
    expect(m).not.toContain("Total à rapporter");
  });
  test("il règle la boutique plus tard, ou c'est un échange : rien à demander, et la pièce à reprendre est dite", () => {
    const [m] = messagesTournee("Chez Nadia", [
      colis({ numero: "NAD-1", reglement: { moyen: "cheque", delai: 30 } }),
      colis({ numero: "NAD-2", total: 0, echange: true, a_reprendre: "1 × Robe Yasmine · M" }),
      colis({ numero: "NAD-3", total: 0 }),
    ], LE);
    expect(m).toContain("3 colis, rien à encaisser");
    expect(m).toContain("Il règle la boutique : rien à encaisser");
    expect(m).toContain("Échange : rien à encaisser\nÀ reprendre au client : 1 × Robe Yasmine · M. Sans elle, ne pas remettre le colis.");
    expect(m).toContain("\nRien à encaisser\n");
  });

  test("un échange contre moins cher : ce qu'il rend au client est dit, et déduit de ce qu'il rapporte (Slim S018)", () => {
    const [m] = messagesTournee("Chez Nadia", [colis({ numero: "NAD-1" }), colis({ numero: "NAD-2", total: 0, echange: true, a_rendre: 20_000 })], LE);
    expect(lu(m)).toContain("2 colis, 64,000 TND à encaisser, 20,000 TND à rendre");
    expect(lu(m)).toContain("À RENDRE AU CLIENT : 20,000 TND, en espèces. Rien à encaisser.");
    expect(lu(m)).toContain("Total à rapporter : 44,000 TND (64,000 TND moins 20,000 TND rendus)");
  });
  test("une reprise : rien à livrer, et son argent confié au départ, sans toucher à ce qu'il rapporte (Slim S031)", () => {
    const reprise = repriseEnTournee({
      numero: "NAD-9", cree_le: "2026-12-27T10:00:00Z", raison: "avis", a_rendre_millimes: 95_000, consigne: "Passer après 17 h", auteur: null,
      pieces: [{ ligne_id: "l", nom: "Plaid", libelle: null, sku: "PLA", quantite: 1 }], nom: "Zohra", telephone: "+21620000002", commande_par: null,
      ligne1: "1 rue de Rome", ligne2: null, ville: "Tunis", gouvernorat: "Tunis", code_postal: null,
    });
    const [m] = messagesTournee("Chez Nadia", [colis({ numero: "NAD-1" }), reprise], LE);
    expect(lu(m)).toContain("1 colis et 1 reprise, 64,000 TND à encaisser, 95,000 TND à rendre");
    expect(lu(m)).toContain("Zohra (à reprendre, rien à livrer)\n+216 20 000 002\n1 rue de Rome, Tunis\nÀ savoir : Passer après 17 h\nÀ RENDRE AU CLIENT : 95,000 TND, en espèces. Rien à encaisser.\nÀ reprendre au client : 1 × Plaid. Sans elle, ne pas rendre l'argent.");
    expect(lu(m)).toContain("Total à rapporter : 64,000 TND\nÀ prendre à la boutique avant de partir : 95,000 TND, pour ce qui est à rendre");
    const [seule] = messagesTournee("Chez Nadia", [{ ...reprise, a_rendre: 0 }], LE);
    expect(lu(seule)).toContain("1 reprise, rien à encaisser");
    expect(lu(seule)).toContain("À reprendre au client : 1 × Plaid.\n");
    expect(seule).not.toContain("À prendre à la boutique");
  });
  test("il rend plus qu'il n'encaisse : l'argent à prendre avant de partir", () => {
    const [m] = messagesTournee("Chez Nadia", [colis({ total: 0, echange: true, a_rendre: 20_000 })], LE);
    expect(lu(m)).toContain("À prendre à la boutique avant de partir : 20,000 TND, pour ce qui est à rendre");
    expect(m).not.toContain("Total à rapporter");
  });
  test("un cadeau : qui a commandé, à appeler si personne ne répond", () => {
    const [m] = messagesTournee("Chez Nadia", [colis({ commande_par: { nom: "Hajer", telephone: "+21698123456" } })], LE);
    expect(lu(m)).toContain("Commandé par Hajer, +216 98 123 456");
  });

  test("les colis d'une même ville se suivent", () => {
    const o = ordreTournee([
      colis({ numero: "3", gouvernorat: "Tunis", ville: "La Marsa" }), colis({ numero: "2", gouvernorat: "Ariana", ville: "Ariana" }),
      colis({ numero: "4", gouvernorat: "Tunis", ville: "Carthage" }), colis({ numero: "1", gouvernorat: "Ariana", ville: "Ariana" }),
      colis({ numero: "5", gouvernorat: null, ville: "Ici" }), colis({ numero: "6", gouvernorat: null, ville: "Ici" }),
    ]);
    expect(o.map((c) => c.numero)).toEqual(["5", "6", "1", "2", "4", "3"]);
  });

  test("une longue tournée part en plusieurs messages, sans couper un colis", () => {
    const vingt = Array.from({ length: 20 }, (_, i) => colis({ numero: `CHE-2026-${String(i + 1).padStart(5, "0")}` }));
    const ms = messagesTournee("Chez Nadia", vingt, LE);
    expect(ms.length).toBeGreaterThan(1);
    expect(ms.every((m) => m.length < 2_000)).toBe(true);
    expect(ms[1].startsWith("Chez Nadia, tournée, suite")).toBe(true);
    expect(ms[0]).toContain(`(message 1 sur ${ms.length})`);
    // Chaque colis une fois, et le total une seule fois, à la fin.
    expect(ms.join("\n").match(/^Commande /gm)).toHaveLength(20);
    expect(ms.filter((m) => m.includes("Total à rapporter"))).toEqual([ms.at(-1)!]);
    expect(lu(ms.at(-1)!)).toContain("Total à rapporter : 1 280,000 TND");
  });

  test("rien à livrer : aucun message ; le lien laisse choisir le livreur", () => {
    expect(messagesTournee("Chez Nadia", [])).toEqual([]);
    expect(lienTournee("a b\nc")).toBe("https://wa.me/?text=a%20b%0Ac");
  });
});

describe("les refus d'une reprise", () => {
  test("dits pour l'équipe ; sans phrase à nous, celle de la base ; jamais rien", () => {
    expect(messageReprise("lignes", "x")).toBe("Indiquez au moins une pièce à reprendre.");
    expect(messageReprise("inconnu", "Le bol est déjà revenu.")).toBe("Le bol est déjà revenu.");
    expect(messageReprise(undefined, "")).toContain("Réessayez");
  });
});

describe("le bilan d'un geste groupé", () => {
  const lisible = (t: string | null) => (t ?? "").replace(/[\u00a0\u202f]/g, " ");
  test("le point du livreur redit la somme qu'il doit remettre (R4)", () => {
    expect(lisible(bilanLot({ fait: "lot-livrer", n: "8", recevoir: "557100" }))).toBe("8 colis livrés, 557,100 TND à recevoir du livreur.");
  });
  test("rien à recevoir, ou une adresse trafiquée : pas de somme inventée", () => {
    expect(bilanLot({ fait: "lot-livrer", n: "1" })).toBe("1 colis livré.");
    expect(bilanLot({ fait: "lot-livrer", n: "2", recevoir: "-5" })).toBe("2 colis livrés.");
    expect(bilanLot({ fait: "lot-livrer", n: "0", recevoir: "557100" })).toBe("Aucun colis marqué livré.");
  });
  test("remis au livreur ; ceux laissés de côté sont nommés", () => {
    expect(bilanLot({ fait: "lot-expedier", n: "1" })).toBe("1 commande remise au livreur.");
    expect(bilanLot({ fait: "lot-expedier", n: "0", ignorees: "K-1,K-2", attendent: "K-3" }))
      .toBe("Aucune commande remise au livreur. Laissées de côté (elles avaient bougé entre-temps, ou ne vont pas au livreur) : K-1, K-2. Pas partie, des pièces sont encore dans un autre magasin : K-3.");
  });
  // Mourad N088 : le jour choisi pour le lot ne vaut que pour les colis déjà partis ce jour-là.
  test("partis après le jour choisi : toujours en route, et nommés", () => {
    expect(bilanLot({ fait: "lot-livrer", n: "2", partis: "K-4" })).toBe("2 colis livrés. Toujours en route, partie après le jour choisi : K-4. Un départ noté en retard se corrige depuis sa fiche.");
    expect(bilanLot({ fait: "lot-livrer", n: "0", partis: "K-4,K-5" })).toBe("Aucun colis marqué livré. Toujours en route, parties après le jour choisi : K-4, K-5. Un départ noté en retard se corrige depuis leur fiche.");
  });
  test("pas de geste : rien", () => expect(bilanLot({})).toBeNull());
});
