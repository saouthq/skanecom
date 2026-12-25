import { describe, expect, test } from "bun:test";
import { compareClient, ficheARecopier, numeroMontre } from "@/lib/console/bon-client";
import { aVirer, lignesPaiement, phraseAVirer, ribLisible, timbreDit, toutCompris } from "@/lib/console/payer";
import { changementsJournal } from "@/lib/console/journal";

/* La bonne fiche SkanFact (alpha, console N072, nadia N087), et où payer SkanEcom (console N073). */

const CIN = { genre: "cin" as const, fin: "915" };

describe("compareClient : est-ce bien son client SkanFact ?", () => {
  test("le même matricule, écrit autrement", () => {
    expect(compareClient("1234567/A/M/000", { matricule: "1234567 a m 000", piece: null }).sien).toBe("oui");
  });
  test("un autre matricule : non, avec les deux numéros", () => {
    const c = compareClient("7654321B/A/000", { matricule: "1234567A/M/000", piece: null });
    expect(c.sien).toBe("non");
    expect(c.phrase).toContain("7654321B/A/000");
    expect(c.phrase).toContain("1234567A/M/000");
  });
  test("l'homonyme de Nadia : sa carte finit par 236, celle de Nadia par 915", () => {
    const c = compareClient("07451236", { matricule: null, piece: CIN });
    expect(c.sien).toBe("non");
    expect(c.phrase).toContain("finissant par 236");
    expect(c.phrase).toContain("finissant par 915");
    expect(c.phrase).toContain("homonyme");
    expect(c.phrase).not.toContain("07451236");
  });
  test("la bonne carte, par sa fin", () => expect(compareClient("0 845 1915", { matricule: null, piece: CIN }).sien).toBe("oui"));
  test("un matricule n'est pas une carte d'identité, même s'il finit pareil", () => {
    expect(compareClient("1234567A/M/915", { matricule: null, piece: CIN }).sien).toBe("non");
  });
  test("le matricule passe avant la pièce", () => {
    expect(compareClient("1234567A/M/000", { matricule: "1234567A/M/000", piece: CIN }).sien).toBe("oui");
  });
  test("rien à comparer : on ne sait pas, et on le dit", () => {
    expect(compareClient(null, { matricule: "1234567A/M/000", piece: null }).sien).toBe("inconnu");
    expect(compareClient("", { matricule: null, piece: CIN }).mot).toBe("Sans numéro dans SkanFact");
    const rien = compareClient("07451236", { matricule: null, piece: null });
    expect([rien.sien, rien.mot]).toEqual(["inconnu", ""]);
    expect(rien.phrase).toContain("seul le nom");
  });
  test("le numéro montré : un matricule en entier, une pièce par sa fin", () => {
    expect(numeroMontre(" 1234567A/M/000 ")).toBe("1234567A/M/000");
    expect(numeroMontre("07451236")).toBe("numéro finissant par 236");
    expect(numeroMontre(null)).toBeNull();
  });
});

describe("sa fiche, à recopier dans SkanFact", () => {
  const valeurs = (l: ReturnType<typeof ficheARecopier>) => Object.fromEntries(l.map((x) => [x.nom, x.valeur]));
  const contact = { nom: "Sami Ben Salah", telephone: "+21620123456", email: "sami@exemple.tn", adresse: "Sousse" };
  test("les mentions légales d'abord, la fiche du client pour ce qui manque", () => {
    expect(valeurs(ficheARecopier({ nom: "Chez Sami", matricule: "1234567A/M/000", piece: null, contact,
      mentions: { "legal.raison_sociale": "Ben Salah SARL", "legal.adresse": " 12 rue de Marseille, 1000 Tunis ", "legal.email": "" } }))).toEqual({
      "Raison sociale": "Ben Salah SARL", "Matricule fiscal": "1234567A/M/000", Adresse: "12 rue de Marseille, 1000 Tunis",
      Téléphone: "+21620123456", "E-mail": "sami@exemple.tn",
    });
  });
  test("sans matricule : le nom de la pièce d'identité, et où lire son numéro", () => {
    const l = ficheARecopier({ nom: "Chez Nadia", matricule: null, piece: { genre: "cin", fin: "915", nom: "Nadia Gharbi" }, contact: null, mentions: { "legal.raison_sociale": "Chez Nadia" } });
    expect(l[0]).toEqual({ nom: "Raison sociale", valeur: "Nadia Gharbi" });
    expect(l[1].valeur).toBeNull();
    expect(l[1].manque).toContain("CIN finissant par 915");
  });
  test("rien de donné : le nom de la boutique, et ce qui manque est dit", () => {
    const l = ficheARecopier({ nom: "Dar Alia", matricule: null, piece: null, contact: null, mentions: {} });
    expect(l[0].valeur).toBe("Dar Alia");
    expect(l.slice(1).every((x) => x.valeur === null && x.manque)).toBe(true);
  });
});

describe("où payer SkanEcom", () => {
  const P = { titulaire: "SkanEcom SARL", banque: null, rib: "10006035183598478831" };
  test("le RIB se lit comme sur le relevé", () => expect(ribLisible(P.rib)).toBe("10 006 0351835984788 31"));
  test("les lignes de l'e-mail, avec le motif", () => {
    expect(lignesPaiement({ ...P, banque: "STB" }, "FAC-2027-001")).toEqual(["Titulaire : SkanEcom SARL", "Banque : STB", "RIB : 10 006 0351835984788 31", "Motif du virement : FAC-2027-001"]);
    expect(lignesPaiement(P)).toHaveLength(2);
  });
  test("au journal : l'ancien compte et le nouveau", () => {
    expect(changementsJournal({ action: "plateforme.paiement", cible: null, avant: {}, apres: P })).toEqual(["aucun → SkanEcom SARL, 10 006 0351835984788 31"]);
  });
});

describe("la somme à virer, timbre fiscal compris (console N090, nadia N096)", () => {
  const PRO = { formule: "Pro", prix: 199_000, ttc: 236_810, periode: "mois" as const };
  const NADIA = { formule: null, prix: 40_336, ttc: 48_000, ttc_fixe: true, periode: null };
  test("un dinar par facture, et rien sur ce qui ne se facture pas", () => {
    expect(aVirer(236_810)).toBe(237_810);
    expect(aVirer(0)).toBe(0);
  });
  test("sur l'écran Abonnement : la facture de Khelil, et les 49 promis à Nadia", () => {
    expect(timbreDit(PRO)).toBe("Avec le timbre fiscal de l'État (1,000 TND), chaque facture demande 237,810 TND.");
    expect(timbreDit(NADIA)).toContain("chaque facture demande 49,000 TND");
    expect(timbreDit({ prix: 49_000 })).toContain("59,310 TND");
  });
  test("facturée au trimestre : on dit le timbre, sans inventer la somme", () => {
    expect(timbreDit({ ...PRO, periode: "trimestre" })).toBe("Le timbre fiscal de l'État (1,000 TND) s'ajoute à chaque facture.");
    expect(phraseAVirer({ ...PRO, periode: "annee" })).toEndWith("(236,810 TND avec la TVA), plus 1,000 TND de timbre fiscal par facture");
  });
  test("l'invitation : le prix, puis ce qu'il faudra virer", () => {
    expect(phraseAVirer(PRO)).toBe("Formule Pro, 199,000 TND HT par mois (236,810 TND avec la TVA), soit 237,810 TND à virer avec le timbre fiscal");
    expect(phraseAVirer(NADIA)).toBe("Sur mesure, 48,000 TND TTC par mois (dont 40,336 TND HT), soit 49,000 TND à virer avec le timbre fiscal");
  });
  test("gratuit, ou prix pas fixé : pas de timbre", () => {
    expect(timbreDit({ prix: 0, ttc: 0 })).toBeNull();
    expect(timbreDit({ prix: null })).toBeNull();
    expect(timbreDit(null)).toBeNull();
    expect(phraseAVirer(null)).toBeNull();
    expect(phraseAVirer({ formule: "Offerte", prix: 0 })).toBe("Formule Offerte, 0,000 TND HT par mois (0,000 TND avec la TVA)");
    expect(toutCompris(0)).toBeNull();
  });
  test("à côté d'un prix hors taxe", () => expect(toutCompris(99_000)).toBe("118,810\u00a0TND à payer, TVA et timbre fiscal compris"));
});
