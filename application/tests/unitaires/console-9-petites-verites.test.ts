import { describe, expect, test } from "bun:test";
import { aDejaSigne } from "@/lib/console/conditions-serveur";
import { fermeesDites, pourquoiFerme } from "@/lib/console/formules";
import { enVitrineDit } from "@/lib/console/import-ecran";
import { colisFinis, tauxRefus } from "@/lib/console/refus";

/* Les petites phrases de la console qui disaient faux (alpha, console N103). */

describe("le taux de refus", () => {
  test("parmi les colis arrivés au bout, sans les ventes au comptoir", () => {
    const x = { refusees: 2, livrees: 14, livres_colis: 4 };
    expect(colisFinis(x)).toBe(6);
    expect(tauxRefus(x)).toBeCloseTo(0.3333, 4);
  });
  test("une réponse d'avant (sans le détail) : les livrées ; aucun colis fini : pas de taux", () => {
    expect(tauxRefus({ refusees: 1, livrees: 9 })).toBe(0.1);
    expect(tauxRefus({ refusees: 0, livrees: 12, livres_colis: 0 })).toBeNull();
  });
});

describe("un module fermé à une boutique", () => {
  const essentiel = { nom: "Essentiel", droits: ["module.sav"] };
  const pro = { nom: "Pro", droits: ["module.sav", "module.devis"] };
  const formules = [essentiel, pro];
  test("en Pro, et le module est dans Pro : on le lui a retiré, on ne lui propose pas Pro", () => {
    expect(pourquoiFerme("module.devis", pro, formules)).toEqual({ titre: "Retiré à cette boutique", aide: "La formule Pro l'ouvre", geste: "Lui rendre et activer" });
  });
  test("sur mesure, tout est ouvert : ce qui est fermé a été retiré", () => {
    expect(pourquoiFerme("module.devis", null, formules)).toMatchObject({ titre: "Retiré à cette boutique", aide: "« Sur mesure » l'ouvre" });
  });
  test("hors de sa formule : la première qui l'ouvre, ou aucune", () => {
    expect(pourquoiFerme("module.devis", essentiel, formules)).toEqual({ titre: "Hors formule", aide: "Vient avec Pro", geste: "Lui ouvrir et activer" });
    expect(pourquoiFerme("module.studio", essentiel, formules).aide).toBe("Aucune formule ne l'ouvre");
  });
  test("dit à la boutique : la formule supérieure, seulement pour ce qu'elle ouvre", () => {
    expect(fermeesDites(["Pro", "Pro", "Pro"])).toBe("3 fonctions viennent avec une formule supérieure");
    expect(fermeesDites(["Pro", null])).toBe("1 fonction vient avec une formule supérieure, 1 autre s'ouvre sur demande");
    expect(fermeesDites(["Pro", null, null])).toBe("1 fonction vient avec une formule supérieure, 2 autres s'ouvrent sur demande");
    // En Pro, un module retiré à elle seule : aucune formule supérieure ne l'attend.
    expect(fermeesDites([null])).toBe("1 fonction s'ouvre sur demande");
    expect(fermeesDites([null, null])).toBe("2 fonctions s'ouvrent sur demande");
  });
});

test("importer en vitrine : une boutique pas encore ouverte n'a personne « dès maintenant »", () => {
  expect(enVitrineDit(true)).toContain("dès maintenant");
  expect(enVitrineDit(false)).toBe("Vos clients les verront à l'ouverture de votre boutique, même sans photo.");
});

test("« ce qui change depuis la version d'avant » : seulement à qui en a signé une autre", () => {
  expect(aDejaSigne([], 2)).toBe(false);
  expect(aDejaSigne([{ version: 2 }], 2)).toBe(false);
  expect(aDejaSigne([{ version: 1 }], 2)).toBe(true);
});
