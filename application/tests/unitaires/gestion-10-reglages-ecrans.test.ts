import { describe, expect, test } from "bun:test";
import { GROUPES, groupeDe, lienReglages } from "@/lib/gestion/reglages-ecrans";

/* Les écrans des réglages : une page d'accueil (une tuile par thème), puis
   une page par thème ; chaque section d'enregistrement appartient à un
   thème et l'on y revient à sa hauteur. */

describe("GROUPES — les tuiles de l'accueil des réglages", () => {
  test("treize thèmes, dans l'ordre de l'écran", () => {
    expect(GROUPES.map((g) => g.cle)).toEqual([
      "commandes", "stock", "equipe", "livraison", "paiement", "vitrine", "contact", "service", "publicite", "referencement", "legal", "donnees", "journal",
    ]);
  });

  test("chaque tuile a un titre, une icône et une description d'une ligne", () => {
    for (const g of GROUPES) {
      expect(g.titre.length).toBeGreaterThan(0);
      expect(g.icone.length).toBeGreaterThan(0);
      expect(g.description).not.toContain("\n");
      expect(g.description).toMatch(/[.…]$/);
    }
  });

  test("chaque thème est sa propre section, sauf le service client, fait des sections SAV et avis", () => {
    for (const g of GROUPES.filter((x) => x.cle !== "service")) expect(groupeDe(g.cle)).toBe(g.cle);
    expect(groupeDe("service")).toBeNull();
  });

  test("chaque thème a au moins une section qui y mène", () => {
    const sections = ["commandes", "stock", "equipe", "livraison", "zones", "gouvernorats", "poids", "retrait", "paiement", "konnect", "vitrine",
      "contact", "sav", "avis", "publicite", "referencement", "legal", "donnees", "journal"];
    const atteints = new Set(sections.map(groupeDe));
    for (const g of GROUPES) expect(atteints.has(g.cle)).toBe(true);
  });
});

describe("groupeDe — le thème d'une section", () => {
  test("les sections de la livraison : zones, gouvernorats, poids, retrait", () => {
    for (const s of ["livraison", "zones", "gouvernorats", "poids", "retrait"]) expect(groupeDe(s)).toBe("livraison");
  });

  test("Konnect appartient au paiement ; le SAV et les avis au service client", () => {
    expect(groupeDe("konnect")).toBe("paiement");
    expect(groupeDe("sav")).toBe("service");
    expect(groupeDe("avis")).toBe("service");
  });

  test("une ancre « t-zones » se lit comme la section « zones »", () => {
    expect(groupeDe("t-zones")).toBe("livraison");
    expect(groupeDe("t-konnect")).toBe("paiement");
  });

  test("une section inconnue n'a pas de thème (null : l'accueil)", () => {
    expect(groupeDe("inconnue")).toBeNull();
    expect(groupeDe("")).toBeNull();
    expect(groupeDe("Zones")).toBeNull();
  });
});

describe("lienReglages — l'adresse d'une section, sur la page de son thème", () => {
  test("une section qui est son thème : la page du thème, sans ancre", () => {
    expect(lienReglages("maymar", "legal")).toBe("/gestion/maymar/reglages/legal");
    expect(lienReglages("maymar", "contact")).toBe("/gestion/maymar/reglages/contact");
    expect(lienReglages("maymar", "livraison")).toBe("/gestion/maymar/reglages/livraison");
  });

  test("une section d'un thème : la page du thème, à la hauteur de la section", () => {
    expect(lienReglages("maymar", "zones")).toBe("/gestion/maymar/reglages/livraison#t-zones");
    expect(lienReglages("maymar", "retrait")).toBe("/gestion/maymar/reglages/livraison#t-retrait");
    expect(lienReglages("maymar", "sav")).toBe("/gestion/maymar/reglages/service#t-sav");
    expect(lienReglages("dar-alia", "konnect")).toBe("/gestion/dar-alia/reglages/paiement#t-konnect");
  });

  test("une section inconnue : l'accueil des réglages", () => {
    expect(lienReglages("maymar", "inconnue")).toBe("/gestion/maymar/reglages");
  });
});
