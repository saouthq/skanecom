import { describe, expect, test } from "bun:test";
import { adresseDouteuse, nomDouteux } from "@/lib/saisie-douteuse";

describe("nomDouteux — « C'est bien votre nom ? » (N006)", () => {
  test("un téléphone, un e-mail, des signes, une lettre répétée", () => {
    for (const n of ["98104566", "Amira 98", "a@b.tn", "---", "aaaa", "٩٨١٠"]) expect(nomDouteux(n)).toBe(true);
  });
  test("un vrai nom, court, composé ou en arabe : rien à demander ; vide, c'est un autre message", () => {
    for (const n of ["Hichem Trabelsi", "Bô", "M'hamed Ben-Salah", "أميرة بن صالح", ""]) expect(nomDouteux(n)).toBe(false);
  });
});

describe("adresseDouteuse — « Le livreur trouvera-t-il ? »", () => {
  const a = (ligne1: string, o: Partial<{ ligne2: string; ville: string; gouvernorat: string }> = {}) => ({ ligne1, ville: "Tunis", gouvernorat: "Tunis", ...o });
  test("la ville pour toute adresse, un numéro seul, un quartier sans rue", () => {
    expect(adresseDouteuse(a("Sfax", { ville: "rue de Rome" }), ["Sfax", "Tunis"])).toBe(true);
    for (const l of ["tunis", "12", "Menzah 6", "Ennasr"]) expect(adresseDouteuse(a(l))).toBe(true);
  });
  test("une rue, un repère, une adresse un peu longue, ou en arabe : rien à demander", () => {
    for (const l of ["12 rue de Marseille", "Cité Ennasr", "Km 4", "Menzah 6 près poste", "نهج مرسيليا", "Villa Yasmine"]) expect(adresseDouteuse(a(l))).toBe(false);
  });
  test("le complément donne le repère ; vide, c'est un autre message", () => {
    expect(adresseDouteuse(a("Menzah 6", { ligne2: "Immeuble Carthage, 2e étage" }))).toBe(false);
    expect(adresseDouteuse(a("Menzah 6", { ligne2: "derrière la pharmacie" }))).toBe(false);
    expect(adresseDouteuse({ ligne1: "  ", ville: "Tunis" })).toBe(false);
    expect(adresseDouteuse({ ligne1: "Ennasr", ville: "Ariana" })).toBe(true);
  });
});
