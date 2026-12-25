import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Une facture en retard se relance, une facture à ne pas payer le dit, une boutique ferme à une date (alpha,
   console N108, N112, N116 ; mourad N066) : les règles, les phrases et les e-mails. L'envoi et la base sont simulés. */

const vraiService = { ...(await import("@/lib/console/service")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
let rpc: (nom: string) => { data: unknown; error?: { message: string } | null } = () => ({ data: null });
let envois: { a: string; sujet: string; texte: string }[] = [];
mock.module("@/lib/console/service", () => ({ ...vraiService, clientService: () => ({ rpc: async (n: string) => ({ error: null, ...rpc(n) }) }) }));
mock.module("@/lib/courriels/envoi", () => ({ ...vraiEnvoi, envoyer: async (m: { a: string; sujet: string; texte: string }) => { envois.push(m); return { ok: true }; } }));
const R = await import("@/lib/console/relance");
const D = await import("@/lib/console/depart");
const S = await import("@/lib/console/depart-serveur");
const C = await import("@/lib/courriels/plateforme");
const { prochaineFactureDite } = await import("@/lib/console/payer");
const { motifPourLui, nomsEnListe } = await import("@/lib/console/libelles");
afterAll(() => { mock.module("@/lib/console/service", () => vraiService); mock.module("@/lib/courriels/envoi", () => vraiEnvoi); });
beforeEach(() => { rpc = () => ({ data: null }); envois = []; });

const K = { email: null, telephone: "+21671000000", whatsapp: null };
const MAINTENANT = Date.parse("2027-02-08T10:00:00Z");
const PAIEMENT = { titulaire: "SkanEcom SARL", banque: "Banque d'essai", rib: "10006035183598478831" };
const f = (numero: string | null, echeance: string | null, reste: string, x: object = {}) => ({ numero, datePiece: "2026-12-01", echeance, devise: "TND", netAPayer: reste, reste, ...x });

describe("ce qui est échu", () => {
  test("au millime, la plus vieille d'abord ; ni l'avenir, ni « ne la payez pas », ni une autre devise", () => {
    expect(R.echues([
      f("FAC-2027-009", "2027-02-01", "59.310"), f("FAC-2026-005", "2026-12-07", "236.810"), f("A", "2027-02-08", "10.000"), f("B", "2027-03-01", "10.000"),
      f("C", "2026-12-07", "10.000", { consigne: { genre: "ne_pas_payer" } }), f("D", "2026-12-07", "10.000", { devise: "EUR" }), f(null, "2026-12-07", "10.000"), f("E", null, "10.000"), f("F", "2026-12-07", "0.000"),
      f("G", "2026-12-07", "10.000", { dite_payee: { le: "2027-02-08", moyen: "virement" } }),
    ], MAINTENANT)).toEqual({ total: 296120, factures: [
      { numero: "FAC-2026-005", reste: 236810, echeance: "2026-12-07", jours: 63 }, { numero: "FAC-2027-009", reste: 59310, echeance: "2027-02-01", jours: 7 }] });
    expect(R.echues([f("X", "2027-03-01", "10.000")], MAINTENANT)).toBeNull();
  });
});

describe("le message, à relire", () => {
  test("une facture : le montant, la date, le RIB et le motif", () => {
    const m = R.messageRelance({ nom: "Dar Zitouna", contact: "Sonia", echu: R.echues([f("FAC-2026-005", "2026-12-07", "236.810")], MAINTENANT)!, paiement: PAIEMENT });
    expect(m.sujet).toBe("Votre facture SkanEcom FAC-2026-005 : 236,810 TND");
    expect(m.texte).toStartWith("Bonjour Sonia,\n\nLa facture FAC-2026-005 de Dar Zitouna, 236,810 TND, était à payer pour le 7 décembre 2026.");
    expect(m.texte).toContain("Par virement : SkanEcom SARL, Banque d'essai, RIB 10 006 0351835984788 31. Écrivez « FAC-2026-005 » dans le motif.");
  });
  test("plusieurs factures : chacune, puis le total ; sans RIB ni nom, elle ne l'invente pas", () => {
    const m = R.messageRelance({ nom: "Dar Zitouna", contact: null, echu: R.echues([f("A", "2026-12-07", "236.810"), f("B", "2027-02-01", "59.310")], MAINTENANT)!, paiement: null });
    expect(m.sujet).toBe("Vos factures SkanEcom : 296,120 TND");
    expect(m.texte).toStartWith("Bonjour,\n");
    expect(m.texte).toContain("- A : 236,810 TND, à payer pour le 7 décembre 2026\n- B : 59,310 TND");
    expect(m.texte).toContain("En tout : 296,120 TND.");
    expect(m.texte).toContain("Répondez à ce message : nous vous dirons comment régler.");
    expect(R.messageRelance({ nom: "A", contact: null, echu: R.echues([f("A", "2026-12-07", "1.000"), f("B", "2026-12-08", "1.000")], MAINTENANT)!, paiement: { ...PAIEMENT, banque: null } }).texte)
      .toContain("Par virement : SkanEcom SARL, RIB 10 006 0351835984788 31. Écrivez « A et B » dans le motif.");
  });
  test("la relance notée se redit : aujourd'hui, hier, le 1er", () => {
    expect(R.relanceDite({ le: "2027-02-08T08:00:00Z", canal: "email", par: "Skander" }, MAINTENANT)).toBe("Relancée aujourd'hui par e-mail (Skander)");
    expect(R.relanceDite({ le: "2027-02-07T08:00:00Z", canal: "appel", par: null }, MAINTENANT)).toBe("Relancée hier au téléphone");
    expect(R.relanceDite({ le: "2027-02-01T08:00:00Z", canal: "whatsapp", par: null }, MAINTENANT)).toBe("Relancée le 1er février par WhatsApp");
  });
  test("l'e-mail part tel que relu, avec le chemin vers ses factures", () => {
    const m = C.courrielRelance({ sujet: "Votre facture", texte: "Bonjour,\n\nIl reste 236,810 TND.\n\nSkanEcom", lien: "https://b.test/abonnement" }, K);
    expect(m.sujet).toBe("Votre facture");
    expect(m.texte).toContain("Il reste 236,810 TND.");
    expect(m.texte).toContain("https://b.test/abonnement");
    expect(C.courrielRelance({ sujet: "S", texte: "Une seule ligne.", lien: "https://b.test" }, K).texte).toContain("Une seule ligne.");
    expect(C.courrielRelance({ sujet: "S", texte: "", lien: "https://b.test" }, K).sujet).toBe("S");
  });
});

describe("à ne pas payer, à payer plus tard (alpha, mourad N066)", () => {
  test("ce que lit le commerçant", () => {
    expect(R.consigneDite(null, null)).toBeNull();
    expect(R.consigneDite({ genre: "ne_pas_payer", mot: "Elle est en double." }, null)).toBe("Ne la payez pas : SkanEcom s'en occupe. « Elle est en double. »");
    expect(R.consigneDite({ genre: "repoussee" }, "2027-03-15")).toBe("SkanEcom a repoussé son échéance au 15 mars 2027.");
    expect(R.consigneDite({ genre: "repoussee" }, null)).toBe("SkanEcom a repoussé son échéance.");
  });
  test("ce qu'on lui écrit, à relire : ne pas payer, plus tard, finalement oui (alpha, console N124)", () => {
    const m = { nom: "Dar Zitouna", contact: "Mourad Khelil, patron", numero: "FAC-2026-005", reste: "236.810", devise: null };
    const non = R.messageConsigne({ ...m, consigne: { genre: "ne_pas_payer", mot: "Elle est en double." }, echeance: null });
    expect(non.sujet).toBe("Ne payez pas la facture FAC-2026-005");
    expect(non.texte.replace(/\u00a0/g, " ")).toBe("Bonjour Mourad Khelil,\n\nLa facture FAC-2026-005 de Dar Zitouna, 236,810 TND : ne la payez pas, SkanEcom s'en occupe.\n\nElle est en double.\n\nSkanEcom");
    const tard = R.messageConsigne({ ...m, contact: null, consigne: { genre: "repoussee" }, echeance: "2027-03-15" });
    expect(tard.sujet).toBe("Facture FAC-2026-005 : vous avez jusqu'au 15 mars 2027");
    expect(tard.texte).toStartWith("Bonjour,\n\nLa facture");
    expect(tard.texte).toContain("vous avez jusqu'au 15 mars 2027 pour la payer.");
    const oui = R.messageConsigne({ ...m, consigne: null, echeance: null, deja: true });
    expect(oui.sujet).toBe("Facture FAC-2026-005 : à payer, finalement");
    expect(oui.texte).toContain("est de nouveau à payer. Nous vous avions dit d'attendre.");
  });
  test("un second mot sur la même facture le dit dans son sujet : les deux se ressemblaient", () => {
    const r = R.messageConsigne({ nom: "Dar Zitouna", contact: null, numero: "FAC-2026-005", reste: "236.810", devise: "TND", consigne: { genre: "ne_pas_payer", mot: "En double, pas offerte." }, echeance: null, deja: true });
    expect(r.sujet).toBe("Rectification : ne payez pas la facture FAC-2026-005");
    expect(r.texte).toContain("Ce message remplace le précédent au sujet de cette facture.");
  });
});

describe("il dit avoir payé (alpha, console N123)", () => {
  test("le moyen, le jour, la référence", () => {
    expect(R.payeeDite({ le: "2027-02-08", moyen: "virement", reference: "VIR 8841" })).toBe("payée par virement le 8 février 2027 (VIR 8841)");
    expect(R.payeeDite({ le: "2027-02-01", moyen: "especes" })).toBe("payée en espèces le 1er février 2027");
    expect(R.payeeDite({ le: "2027-02-01", moyen: "autre", reference: null })).toBe("payée le 1er février 2027");
    expect(R.commentPayee({ le: "2027-02-08", moyen: "cheque", reference: null })).toBe("par chèque le 8 février 2027");
  });
});

test("on salue une personne, pas son rôle (alpha, console N128 : « Bonjour Mourad Khelil, patron, »)", () => {
  expect(R.sansRole("Mourad Khelil, patron")).toBe("Mourad Khelil");
  expect(R.sansRole("Sonia (comptable)")).toBe("Sonia");
  expect(R.sansRole("Amel Ben-Salah - gérante")).toBe("Amel Ben-Salah");
  expect(R.sansRole("Karim / magasin")).toBe("Karim");
  expect(R.sansRole("  ")).toBeNull();
  expect(R.sansRole(null)).toBeNull();
  expect(R.sansRole(", patron")).toBe(", patron");
  const echu = R.echues([f("A", "2026-12-07", "1.000")], MAINTENANT)!;
  expect(R.messageRelance({ nom: "A", contact: "Mourad Khelil, patron", echu, paiement: null }).texte).toStartWith("Bonjour Mourad Khelil,\n");
});

test("la première facture passée ne se tait plus, chez le commerçant (alpha, console N112)", () => {
  const J = "2027-02-08";
  expect(prochaineFactureDite({ prochaine_le: null, premiere_passee: "2027-02-01" }, J)).toBe("Votre première facture était prévue le 1er février 2027 : elle n'est pas encore partie. Vous n'avez rien à payer d'ici là ; SkanEcom vous écrit dès qu'elle part.");
  expect(prochaineFactureDite(null, J)).toBe("Aucune facture programmée pour l'instant : SkanEcom vous dira la date avant.");
  expect(prochaineFactureDite({ prochaine_le: "2027-02-01" }, J)).toBe("Votre facture du 1er février 2027 n'est pas encore partie : SkanEcom vous écrit dès qu'elle l'est.");
  expect(prochaineFactureDite({ prochaine_le: "2027-02-08" }, J)).toBe("Prochaine facture le 8 février 2027.");
  expect(prochaineFactureDite({ prochaine_le: "2027-03-01", convenue: true }, J)).toBe("Première facture le 1er mars 2027.");
});

test("la facture écrite dit que le timbre est dedans (alpha, console N118)", () => {
  const x = { nom: "Dar Zitouna", numero: "FAC-2027-001", date: "2027-02-01", echeance: "2027-02-15", reste: "237.810", objet: null, paiement: null, lien: "https://b.test" };
  expect(C.courrielFacture({ ...x, devise: "TND" }, K).texte).toContain("Cette somme comprend la TVA et le timbre fiscal de l'État (1,000 TND) : vous n'avez rien à ajouter.");
  expect(C.courrielFacture({ ...x, devise: "EUR" }, K).texte).not.toContain("timbre");
});

describe("fermer à une date (alpha, console N116)", () => {
  const RIEN = { a_confirmer: 0, a_preparer: 0, en_route: 0, total: 0, plus_ancienne: null, sav: 0, devis: 0 };
  test("ce qui reste en route se compte en dinars, et la phrase rassure", () => {
    const e = { ...RIEN, en_route: 12, en_route_millimes: 405700 };
    expect(D.enCoursDit(e)).toEqual(["12 colis en route (405,700 TND à encaisser)"]);
    expect(D.prevueDite("2027-02-28", D.enCoursDit(e))).toBe("C'est noté : elle ferme le 28 février 2027 au soir. Son équipe le lit en tête de son backoffice ; d'ici là, elle vend comme d'habitude, et vous pouvez annuler. En ce moment : 12 colis en route (405,700 TND à encaisser).");
    expect(D.prevueDite("2027-02-28", [])).toEndWith("vous pouvez annuler.");
  });
  test("le ticket que le commerçant ouvre est reconnaissable, et demande son dernier jour", () => {
    const u = new URL(D.demandeArret("dar-zitouna", "Dar Zitouna"), "https://b.test");
    expect(u.pathname).toBe("/gestion/dar-zitouna/assistance/nouveau");
    expect(u.searchParams.get("sujet")).toBe(D.SUJET_ARRET);
    expect(u.searchParams.get("categorie")).toBe("abonnement");
    expect(u.searchParams.get("texte")).toContain("Mon dernier jour :");
  });
  test("les e-mails : prévue, annulée", () => {
    const m = C.courrielFermeturePrevue({ nom: "Dar Zitouna", le: "2027-02-28", message: "Comme convenu.", enCours: { ...RIEN, en_route: 1 }, lien: "https://b.test" }, K);
    expect(m.sujet).toBe("Dar Zitouna fermera le 28 février 2027 au soir");
    for (const x of ["Jusque-là, rien ne change", "Comme convenu.", "1 colis en route"]) expect(m.texte).toContain(x);
    expect(C.courrielFermetureAnnulee({ nom: "Dar Zitouna", lien: "https://b.test" }, K).texte).toContain("La fermeture de Dar Zitouna est annulée.");
  });
  test("le soir passé, la tâche écrit l'e-mail de fermeture ; une erreur de la base se dit", async () => {
    const b = { boutique_id: "b1", slug: "dar", nom: "Dar", message: null, effacer_avant: "2027-05-29", en_cours: RIEN };
    rpc = (n) => (n === "fermetures_du_jour" ? { data: [{ ...b, courriels: ["a@x.tn"] }, { ...b, slug: "muette", courriels: [] }] } : { data: null });
    expect(await S.fermerCellesDuJour()).toBe(2);
    expect(envois.map((e) => [e.a, e.sujet])).toEqual([["a@x.tn", "Dar est fermée : reprenez vos données avant le 29 mai 2027"]]);
    rpc = () => ({ data: null });
    expect(await S.fermerCellesDuJour()).toBe(0);
    rpc = () => ({ data: null, error: { message: "verrou" } });
    expect(S.fermerCellesDuJour()).rejects.toThrow("verrou");
  });
});

test("« Autre raison » ne se montre pas au commerçant (alpha, console N118)", () => {
  expect(motifPourLui("autre")).toBeNull();
  expect(motifPourLui(null)).toBeNull();
  expect(motifPourLui("impaye")).toBe("Abonnement impayé");
  expect(motifPourLui("nouveau")).toBe("nouveau");
  const m = C.courrielSuspendue({ nom: "Dar", motif: null, message: "Appelez-nous.", enCours: { a_confirmer: 0, a_preparer: 0, en_route: 0, total: 0, plus_ancienne: null, sav: 0, devis: 0 }, lien: "https://b.test" }, K);
  expect(m.texte).not.toContain("Raison");
  expect(m.texte).toContain("Appelez-nous.");
});

test("deux « Dar Zitouna » se distinguent dans une liste (alpha, console N118)", () => {
  const l = [{ nom: "Dar Zitouna", slug: "dar-zitouna" }, { nom: "Dar Zitouna", slug: "demo-dar-zitouna", demonstration: true }, { nom: "Khelil", slug: "khelil" }, { nom: "khelil ", slug: "khelil-2" }];
  expect(l.map(nomsEnListe(l))).toEqual(["Dar Zitouna", "Dar Zitouna (démonstration)", "Khelil · khelil", "khelil  · khelil-2"]);
});
