import { describe, expect, test } from "bun:test";
import { compareClient, numeroMontre } from "@/lib/console/bon-client";
import { lignesPaiement, ribLisible } from "@/lib/console/payer";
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
