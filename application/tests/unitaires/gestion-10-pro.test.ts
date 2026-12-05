import { describe, expect, test } from "bun:test";
import { CLASSES_STATUT_PRO, FILTRES_PRO, LIBELLES_STATUT_PRO, PEUT_DECIDER_PRO, messagePro, type StatutPro } from "@/lib/gestion/pro";

/* Les comptes professionnels au backoffice : filtres, statuts, qui décide,
   et les refus de la base. */

const STATUTS: StatutPro[] = ["demande", "valide", "refuse", "retire"];

describe("les filtres de la liste", () => {
  test("demandes, comptes ouverts, refusés ou retirés — dans cet ordre", () => {
    expect(FILTRES_PRO.map((f) => f.cle)).toEqual(["demandes", "valides", "refuses"]);
    expect(FILTRES_PRO.map((f) => f.libelle)).toEqual(["Demandes", "Comptes ouverts", "Refusés ou retirés"]);
  });

  test("chaque filtre a son message de liste vide, une phrase complète", () => {
    for (const f of FILTRES_PRO) expect(f.vide).toMatch(/^Aucun.*\.$/);
  });
});

describe("les statuts d'un compte pro", () => {
  test("chaque statut a son libellé et sa pastille", () => {
    for (const s of STATUTS) {
      expect(LIBELLES_STATUT_PRO[s].length).toBeGreaterThan(0);
      expect(CLASSES_STATUT_PRO[s]).toMatch(/^ui-etat/);
    }
  });

  test("une demande en attente est ambre, un compte ouvert vert, un refus rouge, un retrait neutre", () => {
    expect(LIBELLES_STATUT_PRO.demande).toBe("Demande en attente");
    expect(CLASSES_STATUT_PRO.demande).toContain("ui-etat-ambre");
    expect(LIBELLES_STATUT_PRO.valide).toBe("Compte ouvert");
    expect(CLASSES_STATUT_PRO.valide).toContain("ui-etat-vert");
    expect(LIBELLES_STATUT_PRO.refuse).toBe("Refusée");
    expect(CLASSES_STATUT_PRO.refuse).toContain("ui-etat-rouge");
    expect(LIBELLES_STATUT_PRO.retire).toBe("Retiré");
    expect(CLASSES_STATUT_PRO.retire).toBe("ui-etat");
  });
});

describe("qui décide d'un compte pro", () => {
  test("un compte pro ouvre des prix : propriétaire et administrateur seulement", () => {
    expect(PEUT_DECIDER_PRO).toEqual(["proprietaire", "admin"]);
  });
});

describe("messagePro — les refus de la base", () => {
  test("un rôle insuffisant : un compte professionnel ouvre des prix", () => {
    expect(messagePro("role", "x")).toBe("Votre rôle dans l'équipe ne permet pas ce geste : un compte professionnel ouvre des prix, il revient à la direction.");
  });

  test("un compte changé entre-temps, un module coupé, un client inconnu", () => {
    expect(messagePro("change", "x")).toContain("Le compte a changé entre-temps");
    expect(messagePro("module", "x")).toBe("Le module des comptes professionnels n'est pas actif pour cette boutique.");
    expect(messagePro("client", "x")).toBe("Ce client n'existe pas dans cette boutique.");
  });

  test("un autre refus garde le message de la base", () => {
    expect(messagePro("matricule", "Matricule fiscal illisible")).toBe("Matricule fiscal illisible");
    expect(messagePro(undefined, "Erreur")).toBe("Erreur");
  });
});
