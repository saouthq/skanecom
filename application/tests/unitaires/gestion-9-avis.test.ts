import { describe, expect, test } from "bun:test";
import { CLASSES_STATUT_AVIS, FILTRES_AVIS, LIBELLES_STATUT_AVIS, PEUT_MODERER, messageAvis, type StatutAvis } from "@/lib/gestion/avis";

/* Les avis au backoffice : filtres, libellés et pastilles des statuts, qui
   modère, et les mots des refus. */

const STATUTS: StatutAvis[] = ["en_attente", "publie", "ecarte"];

describe("les filtres de l'écran des avis", () => {
  test("trois filtres, dans l'ordre : à relire, publiés, écartés", () => {
    expect(FILTRES_AVIS.map((f) => f.cle)).toEqual(["a_moderer", "publies", "ecartes"]);
  });

  test("le filtre « à relire » porte le même mot que le statut en attente", () => {
    expect(FILTRES_AVIS[0].libelle).toBe(LIBELLES_STATUT_AVIS.en_attente);
    expect(FILTRES_AVIS[0].libelle).toBe("À relire");
  });

  test("chaque filtre a une phrase pour la liste vide, qui dit d'où viennent les avis", () => {
    for (const f of FILTRES_AVIS) expect(f.vide.length).toBeGreaterThan(0);
    expect(FILTRES_AVIS[0].vide).toContain("« Mes commandes »");
  });
});

describe("statuts : libellés et pastilles", () => {
  test("chaque statut a un libellé et une pastille", () => {
    for (const s of STATUTS) {
      expect(LIBELLES_STATUT_AVIS[s].length).toBeGreaterThan(0);
      expect(CLASSES_STATUT_AVIS[s].startsWith("ui-etat")).toBe(true);
    }
    expect(Object.keys(LIBELLES_STATUT_AVIS).sort()).toEqual([...STATUTS].sort());
    expect(Object.keys(CLASSES_STATUT_AVIS).sort()).toEqual([...STATUTS].sort());
  });

  test("à relire en ambre, publié en vert, écarté neutre", () => {
    expect(CLASSES_STATUT_AVIS.en_attente).toContain("ui-etat-ambre");
    expect(CLASSES_STATUT_AVIS.publie).toContain("ui-etat-vert");
    expect(CLASSES_STATUT_AVIS.ecarte).toBe("ui-etat");
    expect(LIBELLES_STATUT_AVIS).toEqual({ en_attente: "À relire", publie: "Publié", ecarte: "Écarté" });
  });
});

describe("qui modère", () => {
  test("seuls le propriétaire et l'administrateur publient, écartent et répondent", () => {
    expect(PEUT_MODERER).toEqual(["proprietaire", "admin"]);
    expect(PEUT_MODERER).not.toContain("confirmateur");
    expect(PEUT_MODERER).not.toContain("preparateur");
  });
});

describe("messageAvis : les mots des refus", () => {
  test("un rôle refusé : la parole publique revient à la direction", () => {
    expect(messageAvis("role", "x")).toBe("Votre rôle dans l'équipe ne permet pas ce geste : ce que la boutique publie revient à la direction.");
  });

  test("le module coupé", () => {
    expect(messageAvis("module", "x")).toBe("Le module des avis n'est pas actif pour cette boutique.");
  });

  test("un indice inconnu ou absent rend le message brut", () => {
    expect(messageAvis(undefined, "Brut")).toBe("Brut");
    expect(messageAvis("autre", "Brut")).toBe("Brut");
    expect(messageAvis(undefined, "")).toBe("");
  });
});
