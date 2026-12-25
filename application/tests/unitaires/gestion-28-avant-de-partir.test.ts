import { describe, expect, test } from "bun:test";
import { typographie } from "@/lib/typographie";
import { arriveDepuis, attendEncore, dansLeLot, debut, lisAvantDePartir, phraseAvant, quiRepond, type AvantDePartir } from "@/lib/gestion/avant-de-partir";

/* Avant d'expédier (alpha, clients N072) : Mongi avait posé une question, Karim demandé un appel, et leurs colis
   étaient partis sans un mot. L'écran le dit au-dessus du bouton, sans rien bloquer. */

const LE_8 = new Date("2027-02-08T09:00:00Z");
const x = (de: Partial<AvantDePartir>): AvantDePartir => ({
  numero: "CHE-2027-00049", nom: "Mongi Ferjani", cle: "d1", genre: "message", message: "Puis-je ouvrir le paquet avant de payer ?", le: "2027-02-08T08:21:00Z",
  appele_le: null, repondu_le: null, au_livreur: false, ...de,
});
const karim = (de: Partial<AvantDePartir> = {}) => x({ numero: "CHE-2027-00048", nom: "Karim", cle: "appel:CHE-2027-00048", genre: "appel", message: "Appelez-moi.", ...de });
const lit = (a: AvantDePartir) => phraseAvant(a, LE_8).replace(/[\u00a0\u202f]/g, " ");

describe("phraseAvant — qui, et ce qui attend", () => {
  test("ce qu'il a écrit, et que personne n'a lu", () => {
    expect(lit(x({}))).toBe("Mongi vous a écrit, et personne ne lui a répondu.");
    expect(lit(x({ genre: "relance" }))).toBe("Mongi vous a écrit, et personne ne lui a répondu.");
    expect(lit(x({ genre: "a_annuler" }))).toBe("Mongi demande d'annuler cette commande.");
    expect(lit(x({ genre: "a_corriger" }))).toBe("Mongi demande de corriger cette commande : rien n'est encore changé.");
    expect(lit(x({ genre: "correction" }))).toBe("Mongi a corrigé sa commande : vérifiez l'étiquette du colis.");
  });
  test("l'appel demandé, et ce qui a été noté depuis", () => {
    expect(lit(karim())).toBe("Karim a demandé qu'on l'appelle. Aucun appel n'est noté depuis.");
    expect(lit(karim({ appele_le: "2027-02-08T08:17:00Z" }))).toBe("Karim a demandé qu'on l'appelle. Appel noté aujourd'hui à 09:17.");
    expect(lit(karim({ repondu_le: "2027-02-07T08:17:00Z" }))).toBe("Karim a demandé qu'on l'appelle. Vous lui avez répondu par écrit hier à 09:17.");
    expect(lit(karim({ au_livreur: true }))).toBe("Karim a demandé qu'on l'appelle. C'est dit au livreur.");
  });
});

describe("attendEncore — le bouton dit « quand même »", () => {
  test("un message ouvert, un appel que personne n'a noté ; pas ce qui est fait", () => {
    expect([x({}), karim(), karim({ appele_le: "2027-02-08T08:17:00Z" }), karim({ repondu_le: "2027-02-08T08:17:00Z" }), karim({ au_livreur: true })].map(attendEncore)).toEqual([true, true, false, false, false]);
  });
});

describe("un cadeau que l'acheteur voulait payer lui-même, et rien n'est payé", () => {
  const cadeau = (autre_recoit: boolean) => x({ numero: "CHE-2027-00050", nom: "Karim Ayadi", cle: "je_paie:CHE-2027-00050", genre: "je_paie", message: null, montant_millimes: 40_000, autre_recoit });
  test("qui paierait à la porte, et combien ; le bouton dit « quand même »", () => {
    expect(lit(cadeau(true))).toBe("Karim veut payer ce cadeau avant l'envoi, et aucun paiement n'est noté. Le livreur demandera 40,000 TND à la personne qui reçoit.");
    expect(lit(cadeau(false))).toBe("Karim veut payer ce cadeau avant l'envoi, et aucun paiement n'est noté. Ce sera au livreur : 40,000 TND.");
    expect(attendEncore(cadeau(true))).toBe(true);
  });
  test("ce que le client a écrit, puis ces cadeaux ; une base d'avant, sans la fonction : le reste s'affiche", async () => {
    const appels: [string, object][] = [];
    const base = (rend: Record<string, unknown>) => ({ rpc: async (nom: string, args: object) => { appels.push([nom, args]); return { data: rend[nom] ?? null }; } });
    const lus = await lisAvantDePartir(base({ gestion_avant_de_partir: [x({})], gestion_cadeaux_a_payer: [cadeau(true)] }), "b", ["CHE-2027-00049", "CHE-2027-00050"]);
    expect(lus.map((a) => a.genre)).toEqual(["message", "je_paie"]);
    expect(appels).toEqual(["gestion_avant_de_partir", "gestion_cadeaux_a_payer"].map((n) => [n, { p_boutique_id: "b", p_numeros: ["CHE-2027-00049", "CHE-2027-00050"] }]));
    expect(await lisAvantDePartir(base({}), "b", [])).toEqual([]);
  });
});

describe("arriveDepuis — un message arrivé pendant que l'écran était ouvert", () => {
  test("montré, ou déjà fait : rien à dire", () => {
    expect(arriveDepuis([], [])).toBeNull();
    expect(arriveDepuis([x({}), karim({ appele_le: "2027-02-08T08:17:00Z" })], ["d1"])).toBeNull();
  });
  test("un, deux, cinq clients", () => {
    expect(arriveDepuis([x({})], [])).toBe("Rien n'est parti : Mongi Ferjani (CHE-2027-00049) vient d'écrire. Lisez son message, puis recommencez.");
    expect(arriveDepuis([x({}), x({ cle: "d2" }), karim()], [])).toBe("Rien n'est parti : Mongi Ferjani (CHE-2027-00049), Karim (CHE-2027-00048) viennent d'écrire. Lisez leurs messages, puis recommencez.");
    const cinq = ["1", "2", "3", "4", "5"].map((n) => x({ numero: n, nom: `C${n}`, cle: n }));
    expect(arriveDepuis(cinq, [])).toContain("C1 (1), C2 (2), C3 (3) et 2 autres viennent");
    expect(arriveDepuis(cinq.slice(1), [])).toContain("et 1 autre viennent");
  });
});

describe("debut — le début d'un long message, coupé entre deux mots", () => {
  test("court, entier ; long, coupé", () => {
    expect(debut("Bonjour")).toBe("Bonjour");
    expect(debut("Bonjour, je voudrais une robe", 15)).toBe("Bonjour, je…");
  });
});

describe("dansLeLot — vingt colis cochés, et une seule question", () => {
  test("ce qui attend d'abord ; l'appel que le livreur lit sur l'étiquette n'y est pas", () => {
    const livreur = karim({ cle: "a1", message: "Appelez avant de passer svp", au_livreur: true });
    const appele = karim({ cle: "a2", appele_le: "2027-02-08T08:17:00Z" });
    expect(dansLeLot([livreur, appele, x({ message: " Bonjour " })], LE_8).map((d) => [d.cle, d.message, d.attend])).toEqual([["d1", "Bonjour", true], ["a2", "Appelez-moi.", false]]);
    expect(dansLeLot([x({ message: null })], LE_8)[0].message).toBeNull();
  });
});

test("celui qui ne peut pas répondre sait à qui le montrer (alpha, Mourad N105)", () => {
  expect(quiRepond("message")).toBe(typographie("Lui répondre revient à qui confirme les commandes : montrez-lui ce message."));
  expect(quiRepond("a_annuler")).toBe(typographie("L'annuler revient à qui confirme les commandes : montrez-lui cette demande."));
  expect(quiRepond("a_corriger")).toBe(typographie("La corriger revient à qui confirme les commandes : montrez-lui cette demande."));
});
