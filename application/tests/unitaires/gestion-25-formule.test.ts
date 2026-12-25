import { describe, expect, test } from "bun:test";
import { horsFormule } from "@/lib/gestion/formule";

/* Nadia N111 : « Allumer « Précommandes sur arrivage » » menait à une case que sa formule n'ouvre pas. */
describe("une fonction éteinte : à portée de clic, ou pas", () => {
  test("la formule l'ouvre : rien à dire, le lien l'allume", () => {
    expect(horsFormule({ "vitrine.lettre": { nom: "Pro" } }, "catalogue.precommandes")).toBeNull();
  });
  test("elle ne l'ouvre pas : laquelle l'ouvre", () => {
    expect(horsFormule({ "catalogue.precommandes": { nom: "Pro" } }, "catalogue.precommandes")).toBe("Cela vient avec la formule Pro, pas avec la vôtre.");
  });
  test("aucune ne l'ouvre : SkanEcom, sur demande", () => {
    expect(horsFormule({ "catalogue.precommandes": null }, "catalogue.precommandes")).toBe("Votre formule ne l'ouvre pas : SkanEcom le fait sur demande.");
  });
});
