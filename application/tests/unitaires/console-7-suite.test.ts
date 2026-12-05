import { describe, expect, test } from "bun:test";
import { COOKIE_REPRISE_MDP, COOKIE_SUITE, EN_TETE_CHEMIN, EN_TETE_GESTE, suiteSure } from "@/lib/console/suite";

/* Revenir où l'on était après une reconnexion (lib/console/suite.ts) : seule
   une page du backoffice d'une boutique peut servir de « suite », jamais un
   autre site, ni une adresse qui commence par « // ». */

describe("suiteSure — une adresse du backoffice, et rien d'autre", () => {
  test("la page d'une boutique du backoffice est gardée telle quelle", () => {
    expect(suiteSure("/gestion/maymar")).toBe("/gestion/maymar");
    expect(suiteSure("/gestion/maymar/commandes")).toBe("/gestion/maymar/commandes");
    expect(suiteSure("/gestion/dar-alia-2/commandes/1042")).toBe("/gestion/dar-alia-2/commandes/1042");
  });

  test("les paramètres de la page sont gardés (filtre, onglet)", () => {
    expect(suiteSure("/gestion/maymar/commandes?statut=nouvelle&page=2")).toBe("/gestion/maymar/commandes?statut=nouvelle&page=2");
    expect(suiteSure("/gestion/maymar?onglet=stock")).toBe("/gestion/maymar?onglet=stock");
  });

  test("rien, null, undefined ou une chaîne vide : pas de suite", () => {
    expect(suiteSure(null)).toBeNull();
    expect(suiteSure(undefined)).toBeNull();
    expect(suiteSure("")).toBeNull();
  });

  test("une page de la console ou de la vitrine n'est pas une suite", () => {
    expect(suiteSure("/")).toBeNull();
    expect(suiteSure("/boutiques/maymar")).toBeNull();
    expect(suiteSure("/etat")).toBeNull();
    expect(suiteSure("/connexion")).toBeNull();
  });

  test("l'entrée du backoffice sans boutique n'est pas une suite", () => {
    expect(suiteSure("/gestion")).toBeNull();
    expect(suiteSure("/gestion/")).toBeNull();
  });

  test("un autre site, même déguisé, est refusé", () => {
    expect(suiteSure("https://exemple.com/gestion/maymar")).toBeNull();
    expect(suiteSure("//exemple.com/gestion/maymar")).toBeNull();
    expect(suiteSure("/gestion/maymar//exemple.com")).toBeNull();
    expect(suiteSure("/gestion/maymar?suite=https://exemple.com")).toBeNull();
    expect(suiteSure("/\\exemple.com")).toBeNull();
    expect(suiteSure("/gestion/maymar\\commandes")).toBeNull();
  });

  test("un identifiant de boutique en majuscules ou accentué n'est pas reconnu", () => {
    expect(suiteSure("/gestion/Maymar")).toBeNull();
    expect(suiteSure("/gestion/café")).toBeNull();
    expect(suiteSure("/gestion/maymar_tn")).toBeNull();
  });

  test("un espace, une tabulation ou un retour à la ligne rendent l'adresse irrecevable", () => {
    expect(suiteSure("/gestion/maymar/mes commandes")).toBeNull();
    expect(suiteSure("/gestion/maymar\n/commandes")).toBeNull();
    expect(suiteSure("/gestion/maymar?q=a\tb")).toBeNull();
    expect(suiteSure(" /gestion/maymar")).toBeNull();
  });

  test("300 caractères passent, 301 non", () => {
    const base = "/gestion/maymar/commandes?q=";
    const juste = base + "x".repeat(300 - base.length);
    expect(juste).toHaveLength(300);
    expect(suiteSure(juste)).toBe(juste);
    expect(suiteSure(juste + "x")).toBeNull();
  });
});

describe("les noms partagés entre la façade, la connexion et l'entrée du backoffice", () => {
  test("les en-têtes et les cookies ont leur nom fixe, en minuscules", () => {
    expect(EN_TETE_CHEMIN).toBe("x-skanecom-chemin");
    expect(EN_TETE_GESTE).toBe("x-skanecom-geste");
    expect(COOKIE_SUITE).toBe("skanecom_suite");
    expect(COOKIE_REPRISE_MDP).toBe("skanecom_reprise_mdp");
  });
});
