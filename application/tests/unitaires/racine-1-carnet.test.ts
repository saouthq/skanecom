import { describe, expect, test } from "bun:test";
import { livraisonDe, remplirDuCarnet, retireDuCompte, telephoneCourt, type AdresseCarnet } from "@/lib/carnet";

/* Le tunnel rempli par le compte (bêta, Hajer H014, H016). */

const moi = { nom: "Hajer M'barek", telephone: "+21698204517" };
const chezMoi: AdresseCarnet = { nom_destinataire: "Hajer Mbarek", telephone: "+21698204517", ligne1: "21, rue de l'Indépendance", ligne2: "2e étage", ville: "Ezzahra", gouvernorat_code: "ben-arous", code_postal: "2034" };
const chezZohra: AdresseCarnet = { ...chezMoi, nom_destinataire: "Zohra", telephone: "+21655310882", ligne1: "4, rue des Roses", ligne2: null, ville: "Hammam-Lif", code_postal: null };
const vide = { telephone: "", nom: "", ligne1: "", ligne2: "", ville: "", gouvernorat: "", codePostal: "", recoit: "", recoitNom: "", recoitTelephone: "", note: "" };

describe("à qui va une adresse du carnet", () => {
  test("à moi : le même numéro et le même prénom, mon nom comme je l'écris", () => {
    expect(livraisonDe(chezMoi, moi)).toEqual({ nom: "Hajer M'barek", ligne1: "21, rue de l'Indépendance", ligne2: "2e étage", ville: "Ezzahra", gouvernorat: "ben-arous", codePostal: "2034", recoit: "", recoitNom: "", recoitTelephone: "" });
  });
  test("à quelqu'un d'autre : son nom et son numéro, et la commande reste à mon nom", () => {
    expect(livraisonDe(chezZohra, moi)).toMatchObject({ nom: "Hajer M'barek", recoit: "oui", recoitNom: "Zohra", recoitTelephone: "55 310 882", ville: "Hammam-Lif", ligne2: "" });
  });
  test("un autre prénom à mon numéro : il reçoit, et le livreur m'appelle, moi", () => {
    expect(livraisonDe({ ...chezZohra, telephone: moi.telephone }, moi)).toMatchObject({ recoit: "oui", recoitNom: "Zohra", recoitTelephone: "" });
  });
  test("sans fiche encore : le nom de l'adresse est le mien", () => {
    expect(livraisonDe(chezZohra, { nom: null, telephone: null })).toMatchObject({ nom: "Zohra", recoit: "" });
  });
});

describe("à l'ouverture du tunnel", () => {
  test("tout vide : le numéro, le nom et l'adresse par défaut", () => {
    expect(remplirDuCarnet(vide, chezMoi, moi)).toMatchObject({ telephone: "98 204 517", nom: "Hajer M'barek", ligne1: "21, rue de l'Indépendance", gouvernorat: "ben-arous" });
  });
  test("une adresse commencée ne se mêle pas à celle du carnet", () => {
    const c = remplirDuCarnet({ ...vide, ligne1: "8, avenue Bourguiba" }, chezMoi, moi);
    expect(c).toMatchObject({ ligne1: "8, avenue Bourguiba", ligne2: "", ville: "", nom: "Hajer M'barek" });
  });
  test("ce qu'il a tapé reste : un autre numéro, un autre nom", () => {
    expect(remplirDuCarnet({ ...vide, telephone: "20 111 222", nom: "Riadh" }, chezMoi, moi)).toMatchObject({ telephone: "20 111 222", nom: "Riadh" });
  });
  test("un carnet vide : au moins le numéro et le nom du compte", () => {
    expect(remplirDuCarnet(vide, null, moi)).toEqual({ ...vide, telephone: "98 204 517", nom: "Hajer M'barek" });
    expect(remplirDuCarnet(vide, undefined, { nom: null, telephone: null })).toEqual(vide);
  });
  test("le numéro, sans l'indicatif", () => {
    expect(telephoneCourt("+21698204517")).toBe("98 204 517");
    expect(telephoneCourt("+33612345678")).toBe("");
    expect(telephoneCourt(null)).toBe("");
  });
});

describe("un autre client prend la main (« Changer de numéro »)", () => {
  test("ce que le compte d'avant avait rempli s'en va", () => {
    expect(retireDuCompte(remplirDuCarnet({ ...vide, note: "Sonnez" }, chezMoi, moi), [chezMoi, null], moi)).toEqual({ ...vide, note: "Sonnez" });
    expect(retireDuCompte(remplirDuCarnet(vide, chezZohra, moi), [undefined, chezZohra], moi)).toEqual(vide);
  });
  test("ce qui a été tapé reste", () => {
    const tape = { ...vide, telephone: "20 111 222", nom: "Riadh", ligne1: "8, avenue Bourguiba", ville: "Tunis", gouvernorat: "tunis" };
    expect(retireDuCompte(tape, [chezMoi], moi)).toEqual(tape);
  });
  test("une adresse tapée sous le nom du compte : le numéro et le nom s'en vont, l'adresse reste", () => {
    const c = { ...vide, telephone: "98 204 517", nom: "Hajer M'barek", ligne1: "8, avenue Bourguiba", ville: "Tunis" };
    expect(retireDuCompte(c, [chezMoi], moi)).toEqual({ ...vide, ligne1: "8, avenue Bourguiba", ville: "Tunis" });
  });
  test("un compte dont on ne sait rien ne retire rien", () => {
    expect(retireDuCompte({ ...vide, nom: "Riadh" }, [], { nom: null, telephone: null })).toEqual({ ...vide, nom: "Riadh" });
  });
});
