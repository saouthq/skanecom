import { afterAll, afterEach, describe, expect, test } from "bun:test";

/* Les deux portes (lib/console/portes.ts) : la console et le backoffice
   n'entrent pas par la même adresse. Les hôtes sont lus à l'import, dans
   l'environnement : chaque configuration est importée à neuf (?n=…), et
   l'environnement d'origine est remis après. */

const CLES = ["NEXT_PUBLIC_CONSOLE_HOTE", "NEXT_PUBLIC_GESTION_HOTE", "PORT"] as const;
const origine = Object.fromEntries(CLES.map((k) => [k, process.env[k]]));
const remettre = () => {
  for (const k of CLES) {
    if (origine[k] === undefined) delete process.env[k];
    else process.env[k] = origine[k];
  }
};
afterEach(remettre);
afterAll(remettre);

let n = 0;
async function portes(env: Partial<Record<(typeof CLES)[number], string>>) {
  for (const k of CLES) delete process.env[k];
  Object.assign(process.env, env);
  return (await import(`@/lib/console/portes?n=${++n}`)) as typeof import("@/lib/console/portes");
}

describe("les hôtes lus dans l'environnement", () => {
  test("sans rien de réglé : pas d'adresse, une porte commune", async () => {
    const p = await portes({});
    expect(p.HOTE_CONSOLE).toBe("");
    expect(p.HOTE_GESTION).toBe("");
    expect(p.PORTES_SEPAREES).toBe(false);
    expect(p.adresseConsole()).toBeNull();
    expect(p.adresseGestion()).toBeNull();
  });

  test("les hôtes sont nettoyés : espaces ôtés, minuscules", async () => {
    const p = await portes({ NEXT_PUBLIC_CONSOLE_HOTE: "  Console.SkanEcom.com ", NEXT_PUBLIC_GESTION_HOTE: " APP.skanecom.com" });
    expect(p.HOTE_CONSOLE).toBe("console.skanecom.com");
    expect(p.HOTE_GESTION).toBe("app.skanecom.com");
  });

  test("deux hôtes distincts : deux portes, en https", async () => {
    const p = await portes({ NEXT_PUBLIC_CONSOLE_HOTE: "console.skanecom.com", NEXT_PUBLIC_GESTION_HOTE: "app.skanecom.com" });
    expect(p.PORTES_SEPAREES).toBe(true);
    expect(p.adresseConsole()).toBe("https://console.skanecom.com");
    expect(p.adresseGestion()).toBe("https://app.skanecom.com");
  });

  test("sans hôte du backoffice, il prend celui de la console : porte commune", async () => {
    const p = await portes({ NEXT_PUBLIC_CONSOLE_HOTE: "console.skanecom.com" });
    expect(p.HOTE_GESTION).toBe("console.skanecom.com");
    expect(p.PORTES_SEPAREES).toBe(false);
    expect(p.adresseGestion()).toBe("https://console.skanecom.com");
  });

  test("le même hôte écrit autrement des deux côtés : porte commune", async () => {
    const p = await portes({ NEXT_PUBLIC_CONSOLE_HOTE: "console.skanecom.com", NEXT_PUBLIC_GESTION_HOTE: " CONSOLE.skanecom.com " });
    expect(p.PORTES_SEPAREES).toBe(false);
  });

  test("un hôte du backoffice sans hôte de console ne sépare rien", async () => {
    const p = await portes({ NEXT_PUBLIC_GESTION_HOTE: "app.skanecom.com" });
    expect(p.PORTES_SEPAREES).toBe(false);
    expect(p.adresseConsole()).toBeNull();
    expect(p.adresseGestion()).toBe("https://app.skanecom.com");
  });

  test("en local : http, sur le port de l'application (4200 par défaut, PORT sinon)", async () => {
    const p = await portes({ NEXT_PUBLIC_CONSOLE_HOTE: "console.localhost", NEXT_PUBLIC_GESTION_HOTE: "localhost" });
    expect(p.adresseConsole()).toBe("http://console.localhost:4200");
    expect(p.adresseGestion()).toBe("http://localhost:4200");
    process.env.PORT = "3000";
    expect(p.adresseConsole()).toBe("http://console.localhost:3000");
  });

  test("un hôte qui porte autre chose qu'un nom (chemin, port, schéma) ne fait pas d'adresse", async () => {
    for (const hote of ["console.skanecom.com/x", "console.skanecom.com:8443", "https://console.skanecom.com", "con sole.tn"]) {
      const p = await portes({ NEXT_PUBLIC_CONSOLE_HOTE: hote });
      expect({ hote, adresse: p.adresseConsole() }).toEqual({ hote, adresse: null });
    }
  });
});

describe("cheminDeGestion — ce que sert la porte des boutiques", () => {
  test("le backoffice, la connexion, le second facteur, les gestes de « Mon compte »", async () => {
    const { cheminDeGestion } = await portes({});
    for (const c of [
      "/gestion", "/gestion/maymar/commandes", "/connexion", "/session/fin", "/double-authentification", "/mot-de-passe-oublie",
      "/bienvenue", "/refuse", "/compte/mot-de-passe", "/compte/nom", "/compte/codes-secours", "/compte/deconnexion",
      "/skanfact/retour", "/erreur", "/favicon.ico",
    ]) {
      expect({ c, gestion: cheminDeGestion(c) }).toEqual({ c, gestion: true });
    }
  });

  test("tout le reste est la console : accueil, journal, autres pages de « Mon compte »", async () => {
    const { cheminDeGestion } = await portes({});
    for (const c of ["/", "/journal", "/boutiques/maymar", "/compte", "/compte/securite", "/conditions", ""]) {
      expect({ c, gestion: cheminDeGestion(c) }).toEqual({ c, gestion: false });
    }
  });

  test("un préfixe ne suffit pas : « /gestionnaire », « /connexions » ne sont pas des chemins du backoffice", async () => {
    const { cheminDeGestion } = await portes({});
    expect(cheminDeGestion("/gestionnaire")).toBe(false);
    expect(cheminDeGestion("/connexions")).toBe(false);
    expect(cheminDeGestion("/favicon.ico.bak")).toBe(false);
  });

  test("l'en-tête posé par la façade", async () => {
    const { EN_TETE_PORTE } = await portes({});
    expect(EN_TETE_PORTE).toBe("x-skanecom-porte");
  });
});
