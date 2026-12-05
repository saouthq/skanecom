import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { estControle, estDepart, lieuDe, noterErreur, pileCourte, referenceDe, referenceLue, sansDetail, type ErreurANoter } from "@/lib/erreurs";

/* Le hachage de Next.js (paquet string-hash), réécrit ici pour comparer. */
function stringHash(str: string): number {
  let hash = 5381;
  let i = str.length;
  while (i) hash = (hash * 33) ^ str.charCodeAt(--i);
  return hash >>> 0;
}

describe("estDepart : le visiteur parti en cours de réponse", () => {
  test("le message exact du moteur", () => {
    expect(estDepart(new Error("Network connection lost."))).toBe(true);
    expect(estDepart({ message: "Network connection lost." })).toBe(true);
  });
  test("un autre message, sans point final, ou rien : non", () => {
    expect(estDepart(new Error("Network connection lost"))).toBe(false);
    expect(estDepart(new Error("Commandes illisibles : Network connection lost."))).toBe(false);
    expect(estDepart(null)).toBe(false);
    expect(estDepart(undefined)).toBe(false);
    expect(estDepart("Network connection lost.")).toBe(false);
  });
});

describe("estControle : ce que Next.js lance pour se diriger n'est pas une erreur", () => {
  test("une redirection ou une page introuvable, par leur digest", () => {
    expect(estControle({ digest: "NEXT_REDIRECT;replace;/connexion;307;" })).toBe(true);
    expect(estControle({ digest: "NEXT_NOT_FOUND" })).toBe(true);
    expect(estControle({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" })).toBe(true);
    expect(estControle({ digest: "DYNAMIC_SERVER_USAGE" })).toBe(true);
    expect(estControle({ digest: "BAILOUT_TO_CLIENT_SIDE_RENDERING" })).toBe(true);
  });
  test("ou par leur message", () => {
    expect(estControle(new Error("NEXT_REDIRECT"))).toBe(true);
    expect(estControle(new Error("NEXT_NOT_FOUND"))).toBe(true);
  });
  test("le mot doit ouvrir le digest ou le message", () => {
    expect(estControle(new Error("Échec avant NEXT_REDIRECT"))).toBe(false);
    expect(estControle({ digest: "x NEXT_NOT_FOUND" })).toBe(false);
  });
  test("une vraie erreur, un digest chiffré ou rien : non", () => {
    expect(estControle(new Error("Catalogue illisible"))).toBe(false);
    expect(estControle({ digest: "1234567890" })).toBe(false);
    expect(estControle({ digest: 42, message: 7 })).toBe(false);
    expect(estControle(null)).toBe(false);
    expect(estControle(undefined)).toBe(false);
  });
});

describe("lieuDe : la surface et la boutique d'une adresse", () => {
  test("la vitrine réécrite /_b/<boutique>/…", () => {
    expect(lieuDe("/_b/maison-selma/produit/valise")).toEqual({ surface: "vitrine", slug: "maison-selma" });
  });
  test("le backoffice tapé /gestion/<boutique>/… ou réécrit /_console/gestion/<boutique>/…", () => {
    expect(lieuDe("/gestion/maison-selma/commandes")).toEqual({ surface: "backoffice", slug: "maison-selma" });
    expect(lieuDe("/_console/gestion/maison-selma/commandes")).toEqual({ surface: "backoffice", slug: "maison-selma" });
  });
  test("la fiche d'une boutique dans la console", () => {
    expect(lieuDe("/_console/boutiques/maison-selma")).toEqual({ surface: "console", slug: "maison-selma" });
    expect(lieuDe("/boutiques/maison-selma/abonnement")).toEqual({ surface: "console", slug: "maison-selma" });
  });
  test("la requête et l'ancre de l'adresse ne comptent pas (et ne partent pas)", () => {
    expect(lieuDe("/_b/maison?tel=20123456#x")).toEqual({ surface: "vitrine", slug: "maison" });
    expect(lieuDe("/gestion/maison#onglet")).toEqual({ surface: "backoffice", slug: "maison" });
  });
  test("un nom de boutique encodé est décodé", () => {
    expect(lieuDe("/gestion/caf%C3%A9-tunis/")).toEqual({ surface: "backoffice", slug: "café-tunis" });
  });
  test("sans boutique dans le chemin, la route dit la surface", () => {
    expect(lieuDe("/", "/_b/[boutique]/page")).toEqual({ surface: "vitrine", slug: null });
    expect(lieuDe("/", "/_console/gestion/[slug]/page")).toEqual({ surface: "backoffice", slug: null });
    expect(lieuDe("/", "/_console/etat")).toEqual({ surface: "console", slug: null });
  });
  test("le reste est le serveur", () => {
    expect(lieuDe("/")).toEqual({ surface: "serveur", slug: null });
    expect(lieuDe("")).toEqual({ surface: "serveur", slug: null });
    expect(lieuDe("?x=1")).toEqual({ surface: "serveur", slug: null });
    expect(lieuDe("/api/sante", null)).toEqual({ surface: "serveur", slug: null });
    expect(lieuDe("/_consoleX/gestion/x")).toEqual({ surface: "serveur", slug: null });
  });
  test("la console seule (/_console) n'est pas le serveur quand la route le dit", () => {
    expect(lieuDe("/_console", "/_console")).toEqual({ surface: "console", slug: null });
  });
  test("un nom de boutique mal encodé (« /gestion/%E0/ ») ne fait pas lever lieuDe : il est gardé tel quel", () => {
    expect(() => lieuDe("/gestion/%E0/commandes")).not.toThrow();
    expect(lieuDe("/gestion/%E0/commandes")).toEqual({ surface: "backoffice", slug: "%E0" });
    expect(lieuDe("/_b/%E0/produit/x")).toEqual({ surface: "vitrine", slug: "%E0" });
    expect(lieuDe("/boutiques/%E0")).toEqual({ surface: "console", slug: "%E0" });
  });
});

describe("referenceDe : la référence que montre l'écran d'erreur", () => {
  test("le digest posé par le rendu est repris tel quel", () => {
    expect(referenceDe({ digest: "3141592653" })).toBe("3141592653");
  });
  test("sans digest, le même hachage que Next.js et vinext (message + pile)", () => {
    const e = new Error("Catalogue illisible");
    expect(referenceDe(e)).toBe(String(stringHash(e.message + (e.stack || ""))));
  });
  test("une erreur sans pile hache son seul message", () => {
    const e = new Error("boum");
    e.stack = undefined;
    expect(referenceDe(e)).toBe(String(stringHash("boum")));
  });
  test("une valeur lancée qui n'est pas une Error est hachée en texte", () => {
    expect(referenceDe("oups")).toBe(String(stringHash("oups")));
    expect(referenceDe(null)).toBe(String(stringHash("null")));
  });
  test("une référence n'est faite que de chiffres, et la même erreur donne la même", () => {
    const e = new Error("x");
    expect(referenceDe(e)).toMatch(/^\d{1,10}$/);
    expect(referenceDe(e)).toBe(referenceDe(e));
    expect(referenceDe("")).toBe("5381");
  });
  test("un digest vide est recalculé", () => {
    expect(referenceDe({ digest: "" })).toBe(String(stringHash("[object Object]")));
  });
  test("deux messages différents donnent deux références différentes", () => {
    expect(referenceDe("a")).not.toBe(referenceDe("b"));
  });
});

describe("referenceLue : une référence signalée par le navigateur", () => {
  test("des chiffres, vingt au plus", () => {
    expect(referenceLue("1234567890")).toBe("1234567890");
    expect(referenceLue("1".repeat(20))).toBe("1".repeat(20));
  });
  test("tout le reste est refusé", () => {
    expect(referenceLue("1".repeat(21))).toBeNull();
    expect(referenceLue("")).toBeNull();
    expect(referenceLue("12a")).toBeNull();
    expect(referenceLue(" 12")).toBeNull();
    expect(referenceLue(12)).toBeNull();
    expect(referenceLue(null)).toBeNull();
    expect(referenceLue("12\n")).toBeNull();
  });
});

describe("sansDetail et pileCourte", () => {
  test("le message d'une erreur signalée par le navigateur seul cite sa référence", () => {
    expect(sansDetail("42")).toBe("Erreur du serveur, signalée par le navigateur (référence 42) : le détail n'a pas pu être noté.");
  });
  test("la pile est coupée à ses dix premières lignes", () => {
    const pile = Array.from({ length: 15 }, (_, i) => `    at f${i} (fichier.ts:${i})`).join("\n");
    const courte = pileCourte(pile)!;
    expect(courte.split("\n")).toHaveLength(10);
    expect(courte.endsWith("at f9 (fichier.ts:9)")).toBe(true);
  });
  test("et à 1500 caractères au plus", () => {
    expect(pileCourte("x".repeat(5000))).toHaveLength(1500);
  });
  test("une pile courte reste entière", () => {
    expect(pileCourte("Error: a\n    at b")).toBe("Error: a\n    at b");
  });
  test("pas de pile (vide, absente, autre chose que du texte) : null", () => {
    expect(pileCourte("")).toBeNull();
    expect(pileCourte(undefined)).toBeNull();
    expect(pileCourte(null)).toBeNull();
    expect(pileCourte(["at x"])).toBeNull();
  });
});

describe("noterErreur : un appel direct à la base, qui n'aggrave jamais la panne", () => {
  const erreur: ErreurANoter = {
    surface: "vitrine", genre: "serveur", slug: "maison", hote: "maison.tn", route: "/_b/[boutique]/page",
    chemin: "/_b/maison", message: "Catalogue illisible", pile: "Error\n    at x", digest: "123",
  };
  const fetchAvant = globalThis.fetch;
  const envAvant = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, cle: process.env.SUPABASE_SERVICE_ROLE_KEY };
  let appels: { url: string; init: RequestInit }[] = [];

  beforeEach(() => {
    appels = [];
    globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
      appels.push({ url: String(url), init: init ?? {} });
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://base.exemple";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-de-service-factice";
  });
  afterEach(() => {
    globalThis.fetch = fetchAvant;
    if (envAvant.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = envAvant.url;
    if (envAvant.cle === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = envAvant.cle;
  });

  test("l'erreur part à public.erreurs_noter, en POST JSON, avec la clé de service", async () => {
    await noterErreur(erreur);
    expect(appels).toHaveLength(1);
    expect(appels[0].url).toBe("https://base.exemple/rest/v1/rpc/erreurs_noter");
    expect(appels[0].init.method).toBe("POST");
    expect(appels[0].init.headers).toEqual({
      apikey: "cle-de-service-factice",
      authorization: "Bearer cle-de-service-factice",
      "content-type": "application/json",
    });
    expect(appels[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(appels[0].init.body))).toEqual({
      p_surface: "vitrine", p_genre: "serveur", p_slug: "maison", p_hote: "maison.tn", p_route: "/_b/[boutique]/page",
      p_chemin: "/_b/maison", p_message: "Catalogue illisible", p_pile: "Error\n    at x", p_digest: "123",
    });
  });
  test("le message est coupé à 500 caractères", async () => {
    await noterErreur({ ...erreur, message: "é".repeat(900) });
    expect(JSON.parse(String(appels[0].init.body)).p_message).toHaveLength(500);
  });
  test("rien ne part sans message, sans adresse de base ou sans clé", async () => {
    await noterErreur({ ...erreur, message: "" });
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await noterErreur(erreur);
    process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    await noterErreur(erreur);
    expect(appels).toHaveLength(0);
  });
  test("une base qui ne répond pas ne fait remonter aucune exception", async () => {
    globalThis.fetch = mock(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(noterErreur(erreur)).resolves.toBeUndefined();
  });
});
