import { describe, expect, test } from "bun:test";
import {
  AUTRES_MOUVEMENTS, FILTRES_CATALOGUE, LIBELLES_MOTIF, MODES_STOCK, PEUT_MODIFIER, PEUT_STOCKER, TRIS_CATALOGUE,
  combinaisons, etatStock, grammesDe, messageCatalogue, poidsChamp, referenceProposee, valeurSaisie,
} from "@/lib/gestion/catalogue";

/* Le catalogue au backoffice : la pastille de stock, la saisie d'une valeur
   technique, les références proposées, les combinaisons des déclinaisons,
   et les mots des refus. */

describe("etatStock : la pastille d'une déclinaison", () => {
  test("au-dessus du seuil : « 12 en stock », en vert", () => {
    expect(etatStock(12, 3)).toEqual({ texte: "12 en stock", classe: "ui-etat ui-etat-point ui-etat-vert" });
    expect(etatStock(1, 0)).toEqual({ texte: "1 en stock", classe: "ui-etat ui-etat-point ui-etat-vert" });
  });

  test("au seuil ou en dessous : « Stock bas · 3 », en ambre", () => {
    expect(etatStock(3, 3)).toEqual({ texte: "Stock bas · 3", classe: "ui-etat ui-etat-point ui-etat-ambre" });
    expect(etatStock(1, 5).texte).toBe("Stock bas · 1");
  });

  test("à zéro ou en dessous : « Épuisée », en rouge", () => {
    expect(etatStock(0, 3)).toEqual({ texte: "Épuisée", classe: "ui-etat ui-etat-point ui-etat-rouge" });
    expect(etatStock(-2, 0).texte).toBe("Épuisée");
  });

  test("un brouillon sans stock attend sa réception : ce n'est pas une alerte", () => {
    expect(etatStock(0, 3, true)).toEqual({ texte: "À recevoir", classe: "ui-etat ui-etat-point" });
    expect(etatStock(-1, 0, true).texte).toBe("À recevoir");
  });

  test("un brouillon qui a du stock se lit comme les autres", () => {
    expect(etatStock(2, 3, true).texte).toBe("Stock bas · 2");
    expect(etatStock(20, 3, true).texte).toBe("20 en stock");
  });
});

describe("le poids d'une pièce : saisi en kg ou en g", () => {
  test("dans l'unité choisie, à la virgule ou au point", () => {
    expect(grammesDe("2,5", "kg")).toBe(2500);
    expect(grammesDe("0.045", "kg")).toBe(45);
    expect(grammesDe("800", "g")).toBe(800);
    expect(grammesDe("1 250", "g")).toBe(1250);
  });
  test("l'unité écrite avec le nombre l'emporte", () => {
    expect(grammesDe("800 g", "kg")).toBe(800);
    expect(grammesDe("25 KG", "g")).toBe(25000);
  });
  test("vide : inconnu (null) ; illisible : NaN", () => {
    expect(grammesDe("  ", "kg")).toBeNull();
    expect(grammesDe("lourd", "kg")).toBeNaN();
    expect(grammesDe("-3", "kg")).toBeNaN();
  });
  test("relu dans son champ : en kg à partir d'un kilo, en grammes dessous", () => {
    expect(poidsChamp(2450)).toEqual({ valeur: "2,45", unite: "kg" });
    expect(poidsChamp(800)).toEqual({ valeur: "800", unite: "g" });
    expect(poidsChamp(0)).toEqual({ valeur: "0", unite: "g" });
    expect(poidsChamp(null)).toEqual({ valeur: "", unite: "kg" });
  });
});

describe("valeurSaisie : un nombre à la française", () => {
  test("un nombre s'écrit avec une virgule (« 14,4 »)", () => {
    expect(valeurSaisie({ type: "nombre", valeur: "14.4" })).toBe("14,4");
    expect(valeurSaisie({ type: "nombre", valeur: "230" })).toBe("230");
    expect(valeurSaisie({ type: "nombre", valeur: "-0.5" })).toBe("-0,5");
  });

  test("un texte reste tel quel, point compris", () => {
    expect(valeurSaisie({ type: "texte", valeur: "IP54 v2.1" })).toBe("IP54 v2.1");
  });

  test("une valeur absente se saisit vide", () => {
    expect(valeurSaisie({ type: "nombre", valeur: null })).toBe("");
    expect(valeurSaisie({ type: "texte", valeur: null })).toBe("");
  });
});

describe("referenceProposee : la base, puis trois lettres par valeur", () => {
  test("« Valise cabine » en Graphite et Noir donne VALISE-CABINE-GRA-NOI (l'exemple du commentaire)", () => {
    expect(referenceProposee("Valise cabine", ["Graphite", "Noir"])).toBe("VALISE-CABINE-GRA-NOI");
  });

  test("les accents tombent, la casse monte", () => {
    expect(referenceProposee("Robe été", ["Écru", "Taille unique"])).toBe("ROBE-ETE-ECR-TAI");
  });

  test("une valeur courte reste courte ; une valeur composée perd ses tirets avant d'être coupée", () => {
    expect(referenceProposee("Robe", ["S"])).toBe("ROBE-S");
    expect(referenceProposee("Valise", ["55 cm"])).toBe("VALISE-55C");
    expect(referenceProposee("Valise", ["Bleu-nuit"])).toBe("VALISE-BLE");
    expect(referenceProposee("Huile", ["50 cl"])).toBe("HUILE-50C");
  });

  test("la base est coupée à 24 caractères, sans tiret final", () => {
    expect(referenceProposee("Perceuse-visseuse sans fil 18 V", [])).toBe("PERCEUSE-VISSEUSE-SANS-F");
    expect(referenceProposee("abcdefghijklmnopqrstuvw x", [])).toBe("ABCDEFGHIJKLMNOPQRSTUVW");
  });

  test("une base vide ou illisible devient REF", () => {
    expect(referenceProposee("", [])).toBe("REF");
    expect(referenceProposee("   ", ["Noir"])).toBe("REF-NOI");
    expect(referenceProposee("!!!", [])).toBe("REF");
  });

  test("une base déjà en forme de référence est gardée", () => {
    expect(referenceProposee("VAL-ABS", ["Cabine 55 cm", "Noir"])).toBe("VAL-ABS-CAB-NOI");
  });

  test("les valeurs vides ou illisibles sont ignorées", () => {
    expect(referenceProposee("Sac", ["", "  ", "—", "Noir"])).toBe("SAC-NOI");
  });

  test("la référence ne dépasse jamais 60 caractères", () => {
    const r = referenceProposee("x".repeat(40), Array(20).fill("Graphite"));
    expect(r.length).toBe(60);
    expect(r.startsWith("X".repeat(24))).toBe(true);
  });

  test("un nom tout en arabe donne REF : aucune lettre latine n'est inventée", () => {
    expect(referenceProposee("ساك", ["أسود"])).toBe("REF");
  });

  test("la même saisie donne toujours la même référence", () => {
    expect(referenceProposee("Valise", ["Noir"])).toBe(referenceProposee("Valise", ["Noir"]));
  });
});

describe("combinaisons : toutes les déclinaisons (produit cartésien)", () => {
  test("sans axe : une seule déclinaison, sans option", () => {
    expect(combinaisons([])).toEqual([{}]);
  });

  test("un axe : une déclinaison par valeur, dans l'ordre", () => {
    expect(combinaisons([{ cle: "taille", valeurs: ["S", "M", "L"] }])).toEqual([{ taille: "S" }, { taille: "M" }, { taille: "L" }]);
  });

  test("deux axes : le premier varie le moins vite", () => {
    expect(combinaisons([{ cle: "taille", valeurs: ["Cabine", "Soute"] }, { cle: "couleur", valeurs: ["Noir", "Bleu"] }])).toEqual([
      { taille: "Cabine", couleur: "Noir" },
      { taille: "Cabine", couleur: "Bleu" },
      { taille: "Soute", couleur: "Noir" },
      { taille: "Soute", couleur: "Bleu" },
    ]);
  });

  test("le nombre de déclinaisons est le produit des nombres de valeurs", () => {
    const axes = [{ cle: "a", valeurs: ["1", "2", "3"] }, { cle: "b", valeurs: ["1", "2"] }, { cle: "c", valeurs: ["1", "2", "3", "4"] }];
    expect(combinaisons(axes)).toHaveLength(24);
  });

  test("un axe sans valeur ne donne aucune déclinaison", () => {
    expect(combinaisons([{ cle: "taille", valeurs: ["S"] }, { cle: "couleur", valeurs: [] }])).toEqual([]);
  });
});

describe("messageCatalogue : les mots des refus", () => {
  test("chaque indice connu a sa phrase", () => {
    expect(messageCatalogue("role", "x")).toBe("Votre rôle dans l'équipe ne permet pas ce geste.");
    expect(messageCatalogue("change", "x")).toContain("modifiée entre-temps par un collègue");
    expect(messageCatalogue("produit", "x")).toBe("Ce produit n'existe pas dans cette boutique.");
  });

  test("un indice inconnu ou absent rend le message brut", () => {
    expect(messageCatalogue(undefined, "Brut")).toBe("Brut");
    expect(messageCatalogue("autre", "Brut")).toBe("Brut");
  });
});

describe("les listes de l'écran", () => {
  test("six filtres et six tris, aux clés uniques", () => {
    expect(FILTRES_CATALOGUE.map((f) => f.cle)).toEqual(["tous", "publies", "brouillons", "stock_bas", "rupture", "sans_poids"]);
    expect(new Set(TRIS_CATALOGUE.map((t) => t.cle)).size).toBe(6);
    expect(TRIS_CATALOGUE[0].cle).toBe("rayon");
  });

  test("chaque mouvement « Autre… » a son libellé de motif dans le journal", () => {
    for (const m of AUTRES_MOUVEMENTS) expect(LIBELLES_MOTIF[m.cle]).toBeDefined();
  });

  test("« Autre… » : une entrée, quatre sorties", () => {
    expect(AUTRES_MOUVEMENTS.filter((m) => m.sens === "+").map((m) => m.cle)).toEqual(["retour_client"]);
    expect(AUTRES_MOUVEMENTS.filter((m) => m.sens === "−")).toHaveLength(4);
  });

  test("les modes de stock : réception, inventaire, casse, autre", () => {
    expect(MODES_STOCK.map((m) => m.cle)).toEqual(["reception", "inventaire", "casse", "autre"]);
    expect(LIBELLES_MOTIF.reception).toBe(MODES_STOCK[0].libelle);
    expect(LIBELLES_MOTIF.correction).toBe(MODES_STOCK[1].libelle);
    expect(LIBELLES_MOTIF.casse).toBe(MODES_STOCK[2].libelle);
  });

  test("la fiche et les prix : propriétaire et administrateur ; le stock : la préparation et le magasin en plus", () => {
    expect(PEUT_MODIFIER).toEqual(["proprietaire", "admin"]);
    expect(PEUT_STOCKER).toEqual(["proprietaire", "admin", "preparateur", "vendeur"]);
    for (const r of PEUT_MODIFIER) expect(PEUT_STOCKER).toContain(r);
  });
});
