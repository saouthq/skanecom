import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

/* Mon compte : les codes de secours, l'adresse de retour, et la session de
   la personne connectée (double authentification). La session Supabase est
   simulée (lib/console/session.ts lit les cookies de la requête). */

import * as sessionModule from "@/lib/console/session";

// Une copie : mock.module remplace les exports du module en place (l'espace de noms importé compris).
const vraieSession = { ...sessionModule };
type Niveau = { currentLevel: string | null; nextLevel: string | null; currentAuthenticationMethods?: unknown[] } | null;
// Comme GoTrue les écrit dans le jeton (amr) : le mot de passe, puis le code de l'application.
const MDP = [{ method: "password" }];
const MDP_TOTP = [{ method: "password" }, { method: "totp" }];
let utilisateur: { id: string; email?: string } | null = null;
let niveau: Niveau = null;
mock.module("@/lib/console/session", () => ({
  ...vraieSession,
  clientSession: async () => ({
    auth: {
      getUser: async () => ({ data: { user: utilisateur }, error: null }),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: niveau, error: null }) },
    },
  }),
}));

const { COOKIE_CODES, COOKIE_PLUS_TARD, DUREE_COOKIE_CODES, DUREE_PLUS_TARD, nouveauxCodes, retourCompte, sessionCompte } = await import("@/lib/console/compte");

afterAll(() => {
  mock.module("@/lib/console/session", () => vraieSession);
});

const FORME = /^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/;

describe("nouveauxCodes — dix codes de secours « K7Q2M-9XR4T »", () => {
  test("dix codes par défaut, au format cinq-tiret-cinq", () => {
    const codes = nouveauxCodes();
    expect(codes).toHaveLength(10);
    for (const c of codes) expect(c).toMatch(FORME);
  });

  test("jamais de I, L, O, 0 ni 1 : rien qui se confonde à la lecture", () => {
    const tout = nouveauxCodes(200).join("");
    expect(tout).not.toMatch(/[ILO01]/);
  });

  test("les codes d'une même série sont tous différents", () => {
    const codes = nouveauxCodes(50);
    expect(new Set(codes).size).toBe(50);
  });

  test("le nombre demandé est respecté, zéro compris", () => {
    expect(nouveauxCodes(3)).toHaveLength(3);
    expect(nouveauxCodes(0)).toEqual([]);
  });

  test("un code tiré deux fois n'est gardé qu'une fois : on retire jusqu'à en avoir assez", () => {
    const tirages = [0, 0, 1];
    let i = 0;
    const espion = spyOn(crypto, "getRandomValues").mockImplementation(((t: Uint8Array) => {
      t.fill(tirages[i++]);
      return t;
    }) as typeof crypto.getRandomValues);
    try {
      expect(nouveauxCodes(2)).toEqual(["AAAAA-AAAAA", "BBBBB-BBBBB"]);
      expect(espion).toHaveBeenCalledTimes(3);
    } finally {
      espion.mockRestore();
    }
  });

  test("chaque octet tiré se lit modulo 31 dans l'alphabet (30 → « 9 », 31 → « A »)", () => {
    const tirages = [30, 31];
    let i = 0;
    const espion = spyOn(crypto, "getRandomValues").mockImplementation(((t: Uint8Array) => {
      t.fill(tirages[i++]);
      return t;
    }) as typeof crypto.getRandomValues);
    try {
      expect(nouveauxCodes(2)).toEqual(["99999-99999", "AAAAA-AAAAA"]);
    } finally {
      espion.mockRestore();
    }
  });
});

describe("retourCompte — où revenir après un geste du compte", () => {
  test("le compte d'un membre d'une boutique : /gestion/<boutique>/compte", () => {
    expect(retourCompte("/gestion/maymar/compte")).toBe("/gestion/maymar/compte");
    expect(retourCompte("/gestion/dar-alia-2/compte")).toBe("/gestion/dar-alia-2/compte");
  });

  test("un identifiant de 48 caractères passe, 49 non", () => {
    expect(retourCompte(`/gestion/${"a".repeat(48)}/compte`)).toBe(`/gestion/${"a".repeat(48)}/compte`);
    expect(retourCompte(`/gestion/${"a".repeat(49)}/compte`)).toBe("/compte");
  });

  test("toute autre adresse ramène à /compte (jamais ailleurs)", () => {
    for (const v of [
      "https://pirate.example/gestion/maymar/compte", "//pirate.example", "/gestion/Maymar/compte", "/gestion/../compte",
      "/gestion/maymar/compte?x=1", "/gestion/maymar/compte/", "/gestion//compte", "/gestion/may mar/compte", "/console", "",
    ]) expect(retourCompte(v)).toBe("/compte");
  });

  test("une valeur absente ou d'un autre type ramène à /compte", () => {
    expect(retourCompte(null)).toBe("/compte");
    expect(retourCompte(undefined)).toBe("/compte");
    expect(retourCompte(42)).toBe("/compte");
    expect(retourCompte({ toString: () => "/gestion/maymar/compte" })).toBe("/gestion/maymar/compte");
  });
});

describe("les cookies du compte", () => {
  test("les codes de secours restent dix minutes (600 s)", () => {
    expect(COOKIE_CODES).toBe("skanecom_codes_secours");
    expect(DUREE_COOKIE_CODES).toBe(600);
  });
  test("« Plus tard » tait la double authentification trente jours", () => {
    expect(COOKIE_PLUS_TARD).toBe("skanecom_double_auth_plus_tard");
    expect(DUREE_PLUS_TARD).toBe(30 * 86_400);
  });
});

describe("sessionCompte — la personne connectée et sa double authentification", () => {
  beforeEach(() => {
    utilisateur = { id: "u1", email: "sana@maymar.tn" };
    niveau = { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: MDP };
  });
  afterEach(() => {
    utilisateur = null;
    niveau = null;
  });

  test("personne de connecté : null", async () => {
    utilisateur = null;
    expect(await sessionCompte()).toBeNull();
  });

  test("un compte sans adresse e-mail (téléphone seul) : null", async () => {
    utilisateur = { id: "u2" };
    expect(await sessionCompte()).toBeNull();
  });

  test("sans second facteur : rien à confirmer", async () => {
    expect(await sessionCompte()).toEqual({ id: "u1", email: "sana@maymar.tn", aal2: false, aFacteur: false, doitConfirmer: false });
  });

  test("un facteur enregistré, session aal1 : le second pas manque", async () => {
    niveau = { currentLevel: "aal1", nextLevel: "aal2", currentAuthenticationMethods: MDP };
    expect(await sessionCompte()).toMatchObject({ aal2: false, aFacteur: true, doitConfirmer: true });
  });

  test("un facteur enregistré, session aal2 : en double authentification, rien à confirmer", async () => {
    niveau = { currentLevel: "aal2", nextLevel: "aal2", currentAuthenticationMethods: MDP_TOTP };
    expect(await sessionCompte()).toMatchObject({ aal2: true, aFacteur: true, doitConfirmer: false });
  });

  test("aal2 sans le code de l'application dans le jeton : le second pas manque encore", async () => {
    niveau = { currentLevel: "aal2", nextLevel: "aal2", currentAuthenticationMethods: MDP };
    expect(await sessionCompte()).toMatchObject({ aal2: false, aFacteur: true, doitConfirmer: true });
  });

  test("une session ouverte par un code (vitrine, lien d'accès) n'est pas une session de « Mon compte » : null", async () => {
    niveau = { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: [{ method: "otp" }] };
    expect(await sessionCompte()).toBeNull();
    niveau = { currentLevel: "aal2", nextLevel: "aal2", currentAuthenticationMethods: [{ method: "otp" }, { method: "totp" }] };
    expect(await sessionCompte()).toBeNull();
  });

  test("un niveau illisible : on ne sait pas comment la session s'est ouverte, null", async () => {
    niveau = null;
    expect(await sessionCompte()).toBeNull();
  });
});
