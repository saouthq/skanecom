import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Ce que SkanEcom écrit à un commerçant sur son compte et sa boutique : la
   double authentification réinitialisée, l'adresse qui change, la boutique
   suspendue, fermée, rouverte, effacée. L'envoi est simulé ; rien ne sort. */

const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
type Envoye = { a: string; nom: string; sujet: string; nature?: string; boutique?: string | null };
let envoyes: Envoye[] = [];
mock.module("@/lib/courriels/envoi", () => ({ ...vraiEnvoi, envoyer: async (e: Envoye) => { envoyes.push(e); return { ok: true }; } }));
const m = await import("@/lib/courriels/plateforme");
afterAll(() => { mock.module("@/lib/courriels/envoi", () => vraiEnvoi); });
beforeEach(() => { envoyes = []; });

const CONTACT = { email: "bonjour@skanecom.test", telephone: null, whatsapp: null };
const AUCUN = { email: null, telephone: null, whatsapp: null };
const RIEN_EN_COURS = { a_confirmer: 0, a_preparer: 0, en_route: 0, total: 0, plus_ancienne: null, sav: 0, devis: 0 };
const B = { nom: "Atelier Jasmin", message: null, enCours: RIEN_EN_COURS, lien: "https://app.test/gestion/jasmin" };
/** Le lien doit être dans les deux versions, HTML et texte seul. */
const porte = (c: { html: string; texte: string }, x: string) => c.html.includes(x) && c.texte.includes(x);

describe("le compte", () => {
  test("double authentification réinitialisée : le lien, et où nous joindre si ce n'est pas vous", () => {
    const c = m.courrielDoubleAuthReinitialisee("https://app.test/retour?j=1", CONTACT);
    expect(porte(c, "https://app.test/retour?j=1")).toBe(true);
    expect(c.texte).toContain("bonjour@skanecom.test");
    expect(m.courrielDoubleAuthReinitialisee("https://app.test/x", AUCUN).texte).toContain("en répondant à cet e-mail");
  });
  test("aux autres propriétaires : qui, sans le lien", () => {
    const c = m.courrielDoubleAuthCollegue("vendeuse@jasmin.test", CONTACT);
    expect(c.sujet).toContain("vendeuse@jasmin.test");
    expect(c.texte).not.toContain("https://app.test");
  });
  test("une adresse qui change : chacune confirme, et l'ancienne apprend la fin", () => {
    const ancienne = m.courrielAdresseAncienne("neuve@jasmin.test", "https://app.test/a", CONTACT);
    expect(porte(ancienne, "https://app.test/a") && porte(ancienne, "neuve@jasmin.test")).toBe(true);
    expect(porte(m.courrielAdresseNouvelle("https://app.test/n"), "https://app.test/n")).toBe(true);
    expect(m.courrielAdresseChangee("neuve@jasmin.test", AUCUN).texte).toContain("Une question ? Répondez à cet e-mail.");
    expect(m.courrielAdresseChangee("neuve@jasmin.test", CONTACT).texte).toContain("neuve@jasmin.test");
  });
  test("la boîte est perdue, SkanEcom a autorisé : l'ancienne adresse l'apprend, avec où nous joindre ; la nouvelle confirme seule", () => {
    const autorisee = m.courrielAdresseAutorisee("neuve@jasmin.test", CONTACT);
    expect(porte(autorisee, "neuve@jasmin.test")).toBe(true);
    expect(autorisee.texte).toContain("bonjour@skanecom.test");
    expect(m.courrielAdresseNouvelle("https://app.test/n", true).texte).not.toBe(m.courrielAdresseNouvelle("https://app.test/n").texte);
  });
  test("une adresse déjà prise : le bouton seulement si l'on sait où elle se connecte", () => {
    expect(porte(m.courrielAdressePrise("https://app.test/connexion"), "https://app.test/connexion")).toBe(true);
    expect(m.courrielAdressePrise(null).texte).not.toContain("connexion :");
  });
});

describe("les conditions de service", () => {
  const C = { nom: "Atelier Jasmin", version: 2, changements: "Le préavis passe à 30 jours.\nLes sauvegardes sont décrites.", lien: "https://app.test/gestion/jasmin/conditions" };
  test("une nouvelle version : ce qui change, où la lire, et l'ancienne qui reste à relire", () => {
    const c = m.courrielConditions(C, CONTACT);
    expect(c.sujet).toBe("Les conditions de service de SkanEcom changent");
    expect(porte(c, C.lien) && porte(c, "Le préavis passe à 30 jours.")).toBe(true);
    expect(c.texte).toContain("La version que vous aviez acceptée reste à relire");
  });
  test("elle n'a jamais rien signé : la version 2 est sa première, rien n'a changé pour elle (alpha, console N103)", () => {
    const c = m.courrielConditions({ ...C, deja_signe: false }, CONTACT);
    expect(c.sujet).toBe("Les conditions de service de SkanEcom sont à lire");
    expect(c.texte).not.toContain("préavis");
    expect(c.texte).not.toContain("aviez acceptée");
    expect(m.courrielConditions({ ...C, deja_signe: true }, CONTACT).sujet).toContain("changent");
  });
  test("la première : rien n'a « changé »", () => {
    const c = m.courrielConditions({ ...C, version: 1, changements: null }, AUCUN);
    expect(c.sujet).toContain("sont à lire");
    expect(c.texte).not.toContain("aviez acceptée");
  });
});

describe("sa facture SkanEcom", () => {
  const F = { nom: "Atelier Jasmin", numero: "FAC-2027-001", date: "2027-01-01", echeance: "2027-01-16", devise: "TND", reste: "50.000", objet: "Abonnement — janvier 2027", lien: "https://app.test/gestion/jasmin/abonnement" };
  const paiement = { titulaire: "SkanEcom SARL", banque: "STB", rib: "10006035183598478831" };
  test("combien, avant quand, où payer, et le numéro à écrire dans le motif", () => {
    const c = m.courrielFacture({ ...F, paiement }, CONTACT);
    expect(c.sujet.replace(/\s/g, " ")).toBe("Votre facture SkanEcom FAC-2027-001 : 50,000 TND");
    expect(c.texte).toContain("au plus tard le 16 janvier 2027");
    for (const x of ["10 006 0351835984788 31", "Motif du virement : FAC-2027-001", F.lien]) expect(porte(c, x)).toBe(true);
  });
  test("sans RIB réglé : à qui le demander ; sans échéance : pas de date inventée", () => {
    const c = m.courrielFacture({ ...F, echeance: null, paiement: null }, CONTACT);
    expect(c.texte).toContain("Demandez-nous comment, à bonjour@skanecom.test.");
    expect(c.texte).not.toContain("au plus tard");
    expect(m.courrielFacture({ ...F, paiement: null }, AUCUN).texte).toContain("Répondez à cet e-mail : nous vous dirons comment.");
  });
});

describe("la boutique", () => {
  test("suspendue : la raison, le mot de SkanEcom, ce qui attend encore", () => {
    const c = m.courrielSuspendue({ ...B, motif: "Abonnement impayé", message: "Appelez-nous.\nMerci.", enCours: { ...RIEN_EN_COURS, a_confirmer: 3, total: 3 } }, CONTACT);
    expect(c.sujet).toBe("La vitrine d'Atelier Jasmin est suspendue");
    for (const x of ["Raison : abonnement impayé.", "Appelez-nous.", "Merci.", "3 commandes à confirmer"]) expect(c.texte).toContain(x);
    expect(m.courrielSuspendue({ ...B, motif: "Autre raison" }, CONTACT).texte).not.toContain("Le mot de SkanEcom");
  });
  test("fermée : la date, et de quoi reprendre ses données avant", () => {
    const c = m.courrielFermee({ ...B, effacerAvant: "2027-01-01" }, CONTACT);
    expect(c.sujet).toContain("avant le 1er janvier 2027");
    expect(porte(c, B.lien)).toBe(true);
  });
  test("ouverte pour la première fois : l'adresse à envoyer, et quoi faire ce jour-là", () => {
    const c = m.courrielOuverte({ ...B, vitrine: "https://atelier-jasmin.tn" }, CONTACT);
    expect(c.sujet).toBe("C'est ouvert : Atelier Jasmin est en ligne");
    expect(c.texte).toContain("à vos clients : atelier-jasmin.tn");
    expect(porte(c, B.lien)).toBe(true);
    expect(m.courrielOuverte({ ...B, vitrine: null }, CONTACT).texte).not.toContain("Son adresse");
  });
  test("rouverte", () => expect(m.courrielRouverte(B, CONTACT).sujet).toBe("Atelier Jasmin est de nouveau ouverte"));
  test("les rappels : déjà téléchargées ou pas, et le dernier jour", () => {
    const rappel = (jours: number, exportLe: string | null) => m.courrielRappelEffacement({ nom: B.nom, effacerAvant: "2027-03-23", jours, exportLe, lien: B.lien }, CONTACT);
    expect(rappel(30, null).texte).toContain("Il reste 30 jours");
    expect(rappel(30, null).texte).toContain("vous ne les avez pas encore téléchargées");
    expect(rappel(7, "2027-02-02T10:00:00Z").texte).toContain("déjà téléchargées, le 2 février 2027");
    expect(rappel(1, null).texte).toContain("Dernier jour pour vos données");
  });
  test("effacée : ce qui est parti, ce que nous gardons", () => {
    expect(m.courrielEffacee({ nom: B.nom }, CONTACT).texte).toContain("sans le nom des acheteurs");
  });
  test("envoyé au nom de SkanEcom, hors du quota de la boutique", async () => {
    expect(await m.envoyerDeSkanEcom("patron@jasmin.test", m.courrielEffacee({ nom: B.nom }, CONTACT))).toEqual({ ok: true });
    expect(envoyes).toHaveLength(1);
    expect(envoyes[0]).toMatchObject({ a: "patron@jasmin.test", nom: "SkanEcom", nature: "equipe" });
    expect(envoyes[0].boutique).toBeUndefined();
  });
});
