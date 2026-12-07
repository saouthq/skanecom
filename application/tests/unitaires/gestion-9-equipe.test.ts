import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { LienRemis, MembreEquipe } from "@/lib/console/equipe";

/* L'équipe au backoffice : le chemin de sa page, le lien remis (déposé dans
   un cookie limité à cette page, relu, montré tant qu'il sert encore) et les
   mots des refus. Les cookies et l'adresse du backoffice sont simulés, puis
   rendus à la fin. */

// Copiés avant de simuler : mock.module remplace les exports en place.
const vraisEntetes = { ...(await import("next/headers")) };
const vraiesPortes = { ...(await import("@/lib/console/portes")) };

type CookiePose = { nom: string; valeur: string; options: Record<string, unknown> };
let cookiesPoses: CookiePose[] = [];
let adresse: string | null = null;

mock.module("next/headers", () => ({
  ...vraisEntetes,
  cookies: async () => ({ set: (nom: string, valeur: string, options: Record<string, unknown>) => cookiesPoses.push({ nom, valeur, options }) }),
}));
mock.module("@/lib/console/portes", () => ({ ...vraiesPortes, adresseGestion: () => adresse }));

const { cheminEquipeBoutique, deposerLien, lienEncoreUtile, lienRemis, messageEquipe } = await import("@/lib/gestion/equipe");
const { COOKIE_LIEN, DUREE_COOKIE_LIEN } = await import("@/lib/console/equipe");

afterAll(() => {
  mock.module("next/headers", () => vraisEntetes);
  mock.module("@/lib/console/portes", () => vraiesPortes);
});

beforeEach(() => {
  cookiesPoses = [];
  adresse = null;
});

const membre = (autres: Partial<MembreEquipe> = {}): MembreEquipe => ({
  user_id: "u-1", email: "amira@exemple.tn", telephone: "+21698123456", role: "confirmateur", actif: true,
  depuis: "2026-11-01T09:00:00Z", derniere_connexion: null, en_attente: false, double_auth: false, ...autres,
});
const lien = (autres: Partial<LienRemis> = {}): LienRemis => ({
  email: "amira@exemple.tn", lien: "https://app.skanecom.com/bienvenue?jeton=j", type: "invite", boutique: "dar-alia", userId: "u-1",
  emis: "2026-12-05T10:00:00Z", ...autres,
});

describe("cheminEquipeBoutique", () => {
  test("la page de l'équipe d'une boutique, sous /gestion", () => {
    expect(cheminEquipeBoutique("dar-alia")).toBe("/gestion/dar-alia/equipe");
  });
});

describe("deposerLien : le lien remis, dans un cookie limité à la page de l'équipe", () => {
  const contexte = { boutique: "Dar Alia", userId: "u-9", email: "sami+test@exemple.tn", jeton: "jeton-à-usage-unique", type: "invite" as const };

  test("à l'adresse du backoffice : un cookie HttpOnly, strict, sécurisé, limité à la page, un quart d'heure", async () => {
    adresse = "https://app.skanecom.com";
    const avant = Date.now();
    expect(await deposerLien(new Request("https://autre.exemple/x", { headers: { origin: "https://autre.exemple" } }), "dar-alia", contexte)).toBeNull();
    expect(cookiesPoses).toHaveLength(1);
    const c = cookiesPoses[0];
    expect(c.nom).toBe(COOKIE_LIEN);
    expect(c.options).toEqual({ httpOnly: true, sameSite: "strict", secure: true, path: "/gestion/dar-alia/equipe", maxAge: DUREE_COOKIE_LIEN });
    const relu = lienRemis(c.valeur)!;
    expect(relu).toMatchObject({ email: "sami+test@exemple.tn", type: "invite", boutique: "Dar Alia", userId: "u-9" });
    const url = new URL(relu.lien);
    expect(url.origin).toBe("https://app.skanecom.com");
    expect(url.pathname).toBe("/bienvenue");
    expect(url.searchParams.get("jeton")).toBe("jeton-à-usage-unique");
    expect(url.searchParams.get("type")).toBe("invite");
    expect(url.searchParams.get("e")).toBe("sami+test@exemple.tn");
    expect(Date.parse(relu.emis)).toBeGreaterThanOrEqual(avant - 1000);
  });

  test("sans adresse du backoffice réglée, un en-tête Origin qui n'est pas local : aucun lien, et le refus est dit", async () => {
    for (const origin of ["https://piege.exemple", "http://app.skanecom.com", "https://localhost.piege.exemple"]) {
      expect(await deposerLien(new Request(`${origin}/x`, { headers: { origin } }), "b", contexte))
        .toBe("L'adresse du backoffice n'est pas réglée : aucun lien ne peut être fabriqué.");
    }
    expect(await deposerLien(new Request("https://app.skanecom.com/x"), "b", contexte)).not.toBeNull();
    expect(cookiesPoses).toEqual([]);
  });

  test("sans adresse du backoffice réglée, en local : l'origine de la requête ; en http, le cookie n'est pas « secure »", async () => {
    await deposerLien(new Request("http://gestion.localhost:4200/x", { headers: { origin: "http://gestion.localhost:4200" } }), "b", { ...contexte, type: "recovery" });
    const c = cookiesPoses[0];
    expect(c.options.secure).toBe(false);
    expect(c.options.path).toBe("/gestion/b/equipe");
    expect(lienRemis(c.valeur)!.lien.startsWith("http://gestion.localhost:4200/bienvenue?")).toBe(true);
    expect(lienRemis(c.valeur)!.type).toBe("recovery");
  });

  test("la valeur du cookie est encodée : ni point-virgule, ni virgule, ni espace", async () => {
    adresse = "https://app.skanecom.com";
    await deposerLien(new Request("https://app.skanecom.com/x"), "b", { ...contexte, boutique: "Maison ; Fils, Tunis" });
    expect(cookiesPoses[0].valeur).not.toMatch(/[;, ]/);
    expect(lienRemis(cookiesPoses[0].valeur)!.boutique).toBe("Maison ; Fils, Tunis");
  });
});

describe("lienRemis : relire le cookie", () => {
  test("absent ou vide : null", () => {
    expect(lienRemis(undefined)).toBeNull();
    expect(lienRemis("")).toBeNull();
  });

  test("illisible (pas du JSON, encodage cassé) : null, jamais une exception", () => {
    expect(lienRemis("pas-du-json")).toBeNull();
    expect(lienRemis("%E0%A4%A")).toBeNull();
    expect(lienRemis(encodeURIComponent("null"))).toBeNull();
  });

  test("sans lien ou sans adresse e-mail textuels : null", () => {
    expect(lienRemis(encodeURIComponent(JSON.stringify({ email: "a@b.tn" })))).toBeNull();
    expect(lienRemis(encodeURIComponent(JSON.stringify({ lien: "https://x", email: 3 })))).toBeNull();
  });

  test("un lien bien formé revient tel quel", () => {
    const l = lien();
    expect(lienRemis(encodeURIComponent(JSON.stringify(l)))).toEqual(l);
  });
});

describe("lienEncoreUtile : le lien n'est plus montré une fois qu'il a servi", () => {
  test("pas de lien : rien", () => {
    expect(lienEncoreUtile(null, [membre()])).toBeNull();
  });

  test("le membre a disparu de l'équipe, ou son accès est retiré : rien", () => {
    expect(lienEncoreUtile(lien(), [])).toBeNull();
    expect(lienEncoreUtile(lien(), [membre({ user_id: "autre" })])).toBeNull();
    expect(lienEncoreUtile(lien(), [membre({ actif: false, en_attente: true })])).toBeNull();
  });

  test("une invitation se montre tant que la personne ne l'a pas acceptée", () => {
    const l = lien({ type: "invite" });
    expect(lienEncoreUtile(l, [membre({ en_attente: true })])).toBe(l);
    expect(lienEncoreUtile(l, [membre({ en_attente: false })])).toBeNull();
  });

  test("un lien de mot de passe se montre tant que la personne ne s'est pas connectée depuis son émission", () => {
    const l = lien({ type: "recovery", emis: "2026-12-05T10:00:00Z" });
    expect(lienEncoreUtile(l, [membre({ derniere_connexion: null })])).toBe(l);
    expect(lienEncoreUtile(l, [membre({ derniere_connexion: "2026-12-04T18:00:00Z" })])).toBe(l);
    expect(lienEncoreUtile(l, [membre({ derniere_connexion: "2026-12-05T10:00:00Z" })])).toBe(l);
    expect(lienEncoreUtile(l, [membre({ derniere_connexion: "2026-12-05T10:05:00Z" })])).toBeNull();
  });

  test("le bon membre est trouvé dans une équipe de plusieurs personnes", () => {
    const l = lien({ userId: "u-2" });
    expect(lienEncoreUtile(l, [membre({ user_id: "u-1", en_attente: false }), membre({ user_id: "u-2", en_attente: true })])).toBe(l);
  });
});

describe("messageEquipe : les mots des refus", () => {
  test("seul le propriétaire gère l'équipe", () => {
    expect(messageEquipe("role", "x")).toBe("Seul le propriétaire de la boutique gère son équipe.");
  });

  test("un compte déjà connecté, ou né ailleurs : aucun lien, et la marche à suivre (audit du 07/12)", () => {
    const m = messageEquipe("ailleurs", "x");
    expect(m).toContain("Aucun lien ne se fabrique pour ce compte");
    expect(m).toContain("il s'est déjà connecté, ou n'est pas né d'une invitation de votre boutique");
    expect(m).toContain("« Mot de passe oublié »");
    // SkanEcom n'en remet pas davantage : le message ne renvoie plus vers elle.
    expect(m).not.toContain("SkanEcom");
  });

  test("« membre » et « propriétaire » gardent le message précis de la base", () => {
    expect(messageEquipe("membre", "Cette personne est déjà dans l'équipe.")).toBe("Cette personne est déjà dans l'équipe.");
    expect(messageEquipe("proprietaire", "Le propriétaire ne se retire pas.")).toBe("Le propriétaire ne se retire pas.");
  });

  test("un rôle inconnu : « Choisissez un rôle. »", () => {
    expect(messageEquipe("role_inconnu", "x")).toBe("Choisissez un rôle.");
  });

  test("un indice inconnu ou absent rend le message brut", () => {
    expect(messageEquipe(undefined, "Brut")).toBe("Brut");
    expect(messageEquipe("autre", "Brut")).toBe("Brut");
  });
});
