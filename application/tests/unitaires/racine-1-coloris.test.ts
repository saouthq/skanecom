import { describe, expect, test } from "bun:test";
import { colorisConnu, couleurDeColoris } from "@/lib/coloris";

const NEUTRE = "#C9BCA6";

describe("couleurDeColoris — la pastille d'un coloris saisi au backoffice", () => {
  test("un coloris connu rend son hexadécimal : noir de valise", () => {
    expect(couleurDeColoris("noir")).toBe("#1B1B1D");
  });

  test("la casse ne compte pas : « Bleu Marine » et « BLEU MARINE » donnent le même bleu", () => {
    expect(couleurDeColoris("Bleu Marine")).toBe("#1F3A5F");
    expect(couleurDeColoris("BLEU MARINE")).toBe("#1F3A5F");
  });

  test("les espaces autour et répétés ne comptent pas", () => {
    expect(couleurDeColoris("   bleu    nuit  ")).toBe("#1C2841");
  });

  test("un nom plus précis que la carte garde sa teinte de base : « bleu nuit mat » → bleu nuit", () => {
    expect(couleurDeColoris("bleu nuit mat")).toBe("#1C2841");
  });

  test("le nom le plus long reconnu l'emporte : « gris anthracite » n'est pas « gris »", () => {
    expect(couleurDeColoris("gris anthracite")).toBe("#3C4046");
    expect(couleurDeColoris("gris")).toBe("#8A8D91");
  });

  test("à défaut d'une teinte composée, le premier mot donne la teinte : « bleu canard délavé » → bleu canard, « bleu électrique » → bleu", () => {
    expect(couleurDeColoris("bleu canard délavé")).toBe("#1F5F6B");
    expect(couleurDeColoris("bleu électrique")).toBe("#2C5C8A");
  });

  test("les accents de la carte sont reconnus, majuscule accentuée comprise : « ÉCRU » → écru", () => {
    expect(couleurDeColoris("écru")).toBe("#EEE7D7");
    expect(couleurDeColoris("ÉCRU")).toBe("#EEE7D7");
    expect(couleurDeColoris("Vert émeraude")).toBe("#1F6B4F");
    expect(couleurDeColoris("bleu pétrole")).toBe("#1D4E5A");
  });

  test("le conducteur de terre « vert-jaune » a son propre aplat, pas celui du vert", () => {
    expect(couleurDeColoris("Vert-Jaune")).toBe("#7FA82E");
    expect(couleurDeColoris("vert")).toBe("#3E6B4B");
  });

  test("« rose gold » et « or rose » sont la même teinte", () => {
    expect(couleurDeColoris("Rose Gold")).toBe(couleurDeColoris("or rose"));
  });

  test("« anthracite » seul et « gris anthracite » sont la même teinte", () => {
    expect(couleurDeColoris("anthracite")).toBe(couleurDeColoris("gris anthracite"));
  });

  test("deux couleurs saisies d'un trait : la première donne la pastille", () => {
    expect(couleurDeColoris("Blanc/bleu")).toBe("#F4F1EA");
    expect(couleurDeColoris("Noir & blanc")).toBe("#1B1B1D");
    expect(couleurDeColoris("Vert-jaune")).toBe("#7FA82E");
  });

  test("les noms de la mode et des bagages : indigo n'est pas beige", () => {
    for (const nom of ["Indigo", "Ivoire", "Olive", "Off white", "Lavender bleu", "Doré", "Noire"]) expect(couleurDeColoris(nom)).not.toBe(NEUTRE);
  });

  test("un coloris inconnu rend la pastille neutre, jamais un aplat criard", () => {
    expect(couleurDeColoris("arc-en-ciel")).toBe(NEUTRE);
    expect(couleurDeColoris("zébré")).toBe(NEUTRE);
  });

  test("un nom vide ou fait d'espaces rend la pastille neutre", () => {
    expect(couleurDeColoris("")).toBe(NEUTRE);
    expect(couleurDeColoris("   ")).toBe(NEUTRE);
  });

  test("chaque coloris rend un hexadécimal #RRGGBB", () => {
    for (const nom of ["noir", "blanc", "camel", "cognac", "transparent", "titane", "inconnu"]) {
      expect(couleurDeColoris(nom)).toMatch(/^#[0-9A-F]{6}$/);
    }
  });
});

describe("colorisConnu — afficher une pastille ou seulement le nom", () => {
  test("un coloris cartographié est connu", () => {
    expect(colorisConnu("Bordeaux")).toBe(true);
    expect(colorisConnu("rose poudré")).toBe(true);
  });

  test("un coloris dont seul le début est cartographié est connu (« noir fleuri brillant »)", () => {
    expect(colorisConnu("noir fleuri brillant")).toBe(true);
  });

  test("un coloris inconnu, vide ou fait d'espaces n'est pas connu", () => {
    expect(colorisConnu("zébré")).toBe(false);
    expect(colorisConnu("")).toBe(false);
    expect(colorisConnu("  ")).toBe(false);
  });

  test("connu et pastille s'accordent : un coloris inconnu a la pastille neutre, un connu non", () => {
    for (const nom of ["noir", "kaki", "lavande", "zébré", "", "multicolore"]) {
      expect(colorisConnu(nom)).toBe(couleurDeColoris(nom) !== NEUTRE);
    }
  });
});
