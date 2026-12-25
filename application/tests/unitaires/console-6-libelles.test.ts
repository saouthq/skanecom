import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import {
  LIBELLES_MODULES,
  LIBELLES_STATUT,
  LIBELLES_THEME,
  MOTIFS_SUSPENSION,
  adresseVitrine,
  dateJournal,
  deNom,
  jourCourt,
  jourTunis,
} from "@/lib/console/libelles";
import { STRUCTURES } from "@/lib/theme";

/* Les libellés de la console (lib/console/libelles.ts) : noms en mots,
   adresses des vitrines, élision, jours et heures à Tunis. */

afterEach(() => {
  setSystemTime();
});

describe("les libellés", () => {
  test("les statuts d'une boutique se disent en mots", () => {
    expect(LIBELLES_STATUT).toEqual({ en_preparation: "En préparation", active: "Ouverte", suspendue: "Suspendue", fermee: "Fermée" });
  });
  test("chaque motif de suspension a sa phrase", () => {
    expect(Object.keys(MOTIFS_SUSPENSION)).toEqual(["impaye", "demande", "commandes", "contenu", "securite", "autre"]);
  });
  test("chaque structure de vitrine a son nom", () => {
    for (const s of STRUCTURES) expect(LIBELLES_THEME[s]).toBeTruthy();
  });
  test("les modules sont nommés, jamais par leur code", () => {
    for (const [code, nom] of Object.entries(LIBELLES_MODULES)) expect(nom).not.toBe(code);
  });
});

describe("adresseVitrine", () => {
  test("un vrai domaine est en https, sans port", () => {
    expect(adresseVitrine("maymar.tn", "console.skanecom.com")).toBe("https://maymar.tn");
    expect(adresseVitrine("maymar.tn", "console.localhost:4200")).toBe("https://maymar.tn");
  });
  test("en local, la vitrine est en http, sur le port de la console", () => {
    expect(adresseVitrine("maymar.localhost", "console.localhost:4200")).toBe("http://maymar.localhost:4200");
    expect(adresseVitrine("localhost", "localhost:3000")).toBe("http://localhost:3000");
  });
  test("en local sans en-tête Host ou sans port : pas de port", () => {
    expect(adresseVitrine("maymar.localhost", null)).toBe("http://maymar.localhost");
    expect(adresseVitrine("maymar.localhost", "console.localhost")).toBe("http://maymar.localhost");
  });
  test("« monlocalhost.tn » n'est pas local", () => {
    expect(adresseVitrine("monlocalhost.tn", "x:4200")).toBe("https://monlocalhost.tn");
  });
});

describe("deNom — la préposition devant un nom de boutique", () => {
  test("« de Maymar », « d'Outillage Pro »", () => {
    expect(deNom("Maymar")).toBe("de Maymar");
    expect(deNom("Outillage Pro")).toBe("d'Outillage Pro");
  });
  test("élidée devant une voyelle accentuée, majuscule ou ligature", () => {
    expect(deNom("Élégance")).toBe("d'Élégance");
    expect(deNom("ATLAS")).toBe("d'ATLAS");
    expect(deNom("Œuvre d'art")).toBe("d'Œuvre d'art");
    expect(deNom("île de Djerba")).toBe("d'île de Djerba");
  });
  test("le h n'est pas élidé (h aspiré possible)", () => {
    expect(deNom("Hammam Lif")).toBe("de Hammam Lif");
  });
  test("le y devant une voyelle ne s'élide pas : « de Yosra », « d'Yves » (alpha, Nadia N102)", () => {
    expect(["Yosra Mejri", "Yasmine", "Youssef", "Yacine"].map(deNom)).toEqual(["de Yosra Mejri", "de Yasmine", "de Youssef", "de Yacine"]);
    expect([deNom("Yves"), deNom("Ines")]).toEqual(["d'Yves", "d'Ines"]);
  });
  test("une espace en tête ne trompe pas l'élision", () => {
    expect(deNom(" Atlas")).toMatch(/^d'/);
  });
  test("un nom qui commence par un chiffre : « de »", () => {
    expect(deNom("3 Étoiles")).toBe("de 3 Étoiles");
  });
});

describe("jourTunis", () => {
  test("le jour de Tunis, une heure d'avance sur UTC : 23 h 30 UTC est déjà le lendemain", () => {
    setSystemTime(new Date("2026-10-04T23:30:00Z"));
    expect(jourTunis()).toBe("2026-10-05");
  });
  test("décalé de quelques jours, en avant ou en arrière, même à travers un mois", () => {
    setSystemTime(new Date("2026-10-31T12:00:00Z"));
    expect(jourTunis(1)).toBe("2026-11-01");
    expect(jourTunis(-31)).toBe("2026-09-30");
    expect(jourTunis(0)).toBe("2026-10-31");
  });
  test("pas d'heure d'été en Tunisie : en juillet aussi, UTC+1", () => {
    setSystemTime(new Date("2026-07-15T22:59:00Z"));
    expect(jourTunis()).toBe("2026-07-15");
    setSystemTime(new Date("2026-07-15T23:00:00Z"));
    expect(jourTunis()).toBe("2026-07-16");
  });
});

describe("jourCourt", () => {
  test("« 2026-10-12 » se dit « 12 oct. »", () => {
    expect(jourCourt("2026-10-12")).toBe("12 oct.");
  });
  test("les mois courts du français : mai, juin, juil., déc.", () => {
    expect(jourCourt("2026-05-03")).toBe("3 mai");
    expect(jourCourt("2026-06-01")).toBe("1er juin");
    expect(jourCourt("2026-07-01")).toBe("1er juil.");
    expect(jourCourt("2026-12-31")).toBe("31 déc.");
  });
  test("une date avec heure garde son jour écrit, quel que soit le fuseau", () => {
    expect(jourCourt("2026-10-12T23:30:00Z")).toBe("12 oct.");
    expect(jourCourt("2026-10-12T00:10:00+01:00")).toBe("12 oct.");
  });
});

describe("dateJournal", () => {
  test("une date de journal à l'heure de Tunis, jour et heure courts", () => {
    expect(dateJournal("2026-10-04T23:30:00Z")).toBe("05/10/2026 00:30");
    expect(dateJournal("2026-01-15T08:05:00Z")).toBe("15/01/2026 09:05");
  });
});
