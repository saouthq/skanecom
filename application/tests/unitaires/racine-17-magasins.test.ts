import { describe, expect, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { Magasin } from "@/lib/commande";
import { t } from "@/lib/i18n";
import { magasinEnLigne, magasinsDe, pretDans, texteRetrait, villesApresA } from "@/lib/magasins";

/* Les magasins de retrait (…_magasins_retrait) : ceux des lieux de stock, sinon l'adresse des réglages. */

const reglages: Magasin = { adresse: "Route de Tunis, km 3", ville: "Sfax", horaires: null, delai_heures: 4 };
const lieu = (nom: string, ville: string): Magasin => ({ id: nom, nom, adresse: "Avenue Farhat Hached", ville, horaires: null, delai_heures: 2 });
const cadre = (retrait: Magasin | null, magasins: Magasin[] = []) => ({ retrait, magasins, livraison: { rappel: true } }) as unknown as Cadre;

describe("les magasins de retrait", () => {
  test("ceux des lieux, sinon celui des réglages, sinon aucun", () => {
    const sfax = lieu("Magasin Sfax", "Sfax");
    expect(magasinsDe(cadre(sfax, [sfax]))).toEqual([sfax]);
    expect(magasinsDe(cadre(reglages))).toEqual([reglages]);
    expect(magasinsDe(cadre(null))).toEqual([]);
  });
  test("les villes, à la suite d'un « à », chacune une fois", () => {
    expect(villesApresA([])).toBe("");
    expect(villesApresA([{ ville: "Sfax" }])).toBe("Sfax");
    expect(villesApresA([{ ville: "Sfax" }, { ville: "Gabès" }])).toBe("Sfax ou à Gabès");
    expect(villesApresA([{ ville: "Sfax" }, { ville: "Gabès" }, { ville: "Sfax " }, { ville: "Tunis" }])).toBe("Sfax, à Gabès ou à Tunis");
  });
  test("en une ligne, avec son nom s'il en a un", () => {
    expect(magasinEnLigne(lieu("Magasin Gabès", "Gabès"))).toBe("Magasin Gabès, Avenue Farhat Hached, Gabès");
    expect(magasinEnLigne(reglages)).toBe("Route de Tunis, km 3, Sfax");
  });
  test("quand elle est prête : le délai seul, ou ce que le magasin a", () => {
    expect(pretDans(undefined, 4)).toBe("Prête sous 4 heures");
    expect(pretDans(0, 2)).toBe("Tout est sur place : prête sous 2 heures");
    expect(pretDans(1, 48)).toBe("1 article à faire venir : prête sous 2 jours");
    expect(pretDans(3, 1)).toBe("3 articles à faire venir : prête sous 1 heure");
  });
  test("au tunnel : les villes avant de choisir, puis le magasin choisi au récapitulatif", () => {
    expect(t.commande.modeRetraitChoix(villesApresA([{ ville: "Sfax" }, { ville: "Gabès" }]))).toBe("À Sfax ou à Gabès : vous choisissez le magasin.");
    expect(t.commande.retraitChez("Magasin Gabès")).toBe("Retrait · Magasin Gabès");
  });
  test("la phrase de la fiche : le délai des réglages ; avec des lieux, il se lit à la commande", () => {
    expect(texteRetrait(cadre(reglages))).toBe("Gratuit, au magasin de Sfax. Prête sous 4 heures après confirmation.");
    expect(texteRetrait(cadre(null))).toBe("");
    expect(texteRetrait(cadre(null, [lieu("A", "Sfax"), lieu("B", "Gabès")]))).toBe("Gratuit, à Sfax ou à Gabès. Le délai se lit à la commande, selon ce que le magasin a en stock.");
    expect(texteRetrait(cadre(null, [lieu("A", "Sfax"), lieu("B", "Sfax")]))).toStartWith("Gratuit, dans l'un de nos 2 magasins, à Sfax. ");
    expect(texteRetrait(cadre(null, [lieu("A", "Sfax")]))).toStartWith("Gratuit, à Sfax. ");
  });
});
