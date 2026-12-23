import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* La session de la console et du backoffice (lib/console/session.ts) : par
   quelle porte la requête est entrée, qui entre dans la console (un
   administrateur, double authentification comprise), qui entre dans le
   backoffice d'une boutique (un membre, ou l'accès support), et où l'on
   renvoie les autres. Tout ce qui sort du module est simulé, puis rendu à la
   fin : les en-têtes et cookies de la requête (next/headers), les renvois
   (next/navigation), la session GoTrue (@supabase/ssr), le client de service
   et les portes (l'hôte de la console). */

const vraisEntetes = { ...(await import("next/headers")) };
const vraieNavigation = { ...(await import("next/navigation")) };
const vraiSsr = { ...(await import("@supabase/ssr")) };
const vraiService = { ...(await import("@/lib/console/service")) };
const vraiesPortes = { ...(await import("@/lib/console/portes")) };

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));

/* ---- l'état simulé ---- */

type Utilisateur = { id: string; email: string; app_metadata?: Record<string, unknown> };
type Niveau = { currentLevel: string | null; nextLevel: string | null; currentAuthenticationMethods?: unknown[] } | null;
type Ligne = {
  boutique_id: string; slug: string; nom: string; statut: string; role: string;
  support_jusqu_a: string | null; support_motif: string | null;
};

let entetes = new Headers();
let cookiesLus: { name: string; value: string }[] = [];
let cookiesPoses: { name: string; value: string; options: unknown }[] = [];
let ecritureInterdite = false;
let utilisateur: Utilisateur | null = null;
let niveau: Niveau = null;
let administrateurs: Record<string, string | null> = {};
let exigeePlateforme: boolean | null = null;
let lignesAcces: Ligne[] | null = [];
let exigeeBoutique: boolean | null = null;
let appelsService: { fn: string; args?: Record<string, unknown> }[] = [];
let appelsSession: string[] = [];
let optionsSession: { url: string; cle: string; options: { cookies: { getAll: () => unknown; setAll: (l: unknown[]) => void } } } | null = null;
let adresseDeLaConsole: string | null = "https://console.skanecom.com";

class Renvoi extends Error {
  constructor(public vers: string) { super(`renvoi vers ${vers}`); }
}
class Introuvable extends Error {
  constructor() { super("404"); }
}

mock.module("next/headers", () => ({
  ...vraisEntetes,
  headers: async () => entetes,
  cookies: async () => ({
    getAll: () => cookiesLus,
    get: (nom: string) => cookiesLus.find((c) => c.name === nom),
    set: (name: string, value: string, options: unknown) => {
      if (ecritureInterdite) throw new Error("Cookies can only be modified in a Server Action or Route Handler");
      cookiesPoses.push({ name, value, options });
    },
  }),
}));
mock.module("next/navigation", () => ({
  ...vraieNavigation,
  redirect: (vers: string) => { throw new Renvoi(vers); },
  notFound: () => { throw new Introuvable(); },
}));
mock.module("@supabase/ssr", () => ({
  ...vraiSsr,
  createServerClient: (url: string, cle: string, options: never) => {
    optionsSession = { url, cle, options };
    return {
      auth: {
        getUser: async () => {
          appelsSession.push("getUser");
          return { data: { user: utilisateur }, error: null };
        },
        mfa: {
          getAuthenticatorAssuranceLevel: async () => {
            appelsSession.push("aal");
            return { data: niveau, error: null };
          },
        },
      },
      rpc: async (fn: string) => {
        appelsSession.push(fn);
        if (fn === "mes_acces") return { data: lignesAcces, error: null };
        if (fn === "double_auth_exigee_pour_moi") return { data: exigeeBoutique, error: null };
        return { data: null, error: { message: `inconnue : ${fn}` } };
      },
    };
  },
}));
mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      appelsService.push({ fn, args });
      if (fn === "console_administrateur") return { data: administrateurs[String(args?.p_user_id)] ?? null, error: null };
      if (fn === "console_double_auth_exigee") return { data: exigeePlateforme, error: null };
      return { data: null, error: { message: `inconnue : ${fn}` } };
    },
  }),
}));

/** Les deux adresses séparées (console / backoffice), ou une porte commune. */
function portes(separees: boolean) {
  mock.module("@/lib/console/portes", () => ({ ...vraiesPortes, PORTES_SEPAREES: separees, adresseConsole: () => adresseDeLaConsole }));
}
portes(false);

const session = await import("@/lib/console/session");
const { ROLES_AAL2, acces, accesEquipe, clientSession, estAdministrateur, exigeAdmin, exigeMembre, porte, repriseMotDePasse, versConnexion, versLaConsole } = session;

afterAll(() => {
  mock.module("next/headers", () => vraisEntetes);
  mock.module("next/navigation", () => vraieNavigation);
  mock.module("@supabase/ssr", () => vraiSsr);
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/console/portes", () => vraiesPortes);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

const SKANDER: Utilisateur = { id: "u-admin", email: "skander@skanecom.tn" };
const SELMA: Utilisateur = { id: "u-selma", email: "selma@maymar.tn" };
// Comme GoTrue les écrit dans le jeton (amr) : une session ouverte par le mot de passe, puis le code de l'application.
const MDP = [{ method: "password", timestamp: 1 }];
const MDP_TOTP = [...MDP, { method: "totp", timestamp: 2 }];
const AAL1: Niveau = { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: MDP };
const AAL1_APPLI: Niveau = { currentLevel: "aal1", nextLevel: "aal2", currentAuthenticationMethods: MDP };
const AAL2: Niveau = { currentLevel: "aal2", nextLevel: "aal2", currentAuthenticationMethods: MDP_TOTP };
// Une session ouverte par un code (vitrine, lien d'accès) : la méthode « otp ».
const CODE: Niveau = { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: [{ method: "otp", timestamp: 1 }] };

const ligne = (slug: string, role: string, support: string | null = null): Ligne => ({
  boutique_id: `b-${slug}`, slug, nom: slug[0].toUpperCase() + slug.slice(1), statut: "ouverte", role,
  support_jusqu_a: support, support_motif: support ? "Vérifier une commande" : null,
});

beforeEach(() => {
  // Une nouvelle requête : la lecture par requête (lib/par-requete.ts) repart de zéro.
  entetes = new Headers();
  cookiesLus = [];
  cookiesPoses = [];
  ecritureInterdite = false;
  utilisateur = null;
  niveau = AAL1;
  administrateurs = { [SKANDER.id]: "super_admin" };
  exigeePlateforme = null;
  lignesAcces = [];
  exigeeBoutique = null;
  appelsService = [];
  appelsSession = [];
  optionsSession = null;
  adresseDeLaConsole = "https://console.skanecom.com";
  portes(false);
});

/** Ce qu'une fonction qui renvoie ailleurs a fait : son adresse, « 404 », ou sa valeur. */
async function issue<T>(p: Promise<T>): Promise<{ vers: string } | { introuvable: true } | { valeur: T }> {
  try {
    return { valeur: await p };
  } catch (e) {
    if (e instanceof Renvoi) return { vers: e.vers };
    if (e instanceof Introuvable) return { introuvable: true };
    throw e;
  }
}

describe("porte — par quelle adresse la requête est entrée", () => {
  test("une seule adresse : la porte est commune, quoi que dise l'en-tête", async () => {
    entetes.set("x-skanecom-porte", "gestion");
    expect(await porte()).toBe("commune");
  });

  test("deux adresses : l'en-tête « gestion » de la façade dit la porte des boutiques", async () => {
    portes(true);
    entetes.set("x-skanecom-porte", "gestion");
    expect(await porte()).toBe("gestion");
  });

  test("deux adresses : tout le reste est la porte de la console (en-tête absent ou autre)", async () => {
    portes(true);
    expect(await porte()).toBe("console");
    entetes = new Headers({ "x-skanecom-porte": "console" });
    expect(await porte()).toBe("console");
    entetes = new Headers({ "x-skanecom-porte": "GESTION" });
    expect(await porte()).toBe("console");
  });
});

describe("versLaConsole — une page de la console vue de l'une ou l'autre porte", () => {
  test("par la porte commune ou celle de la console : le chemin relatif", async () => {
    expect(await versLaConsole("/boutiques/maymar")).toBe("/boutiques/maymar");
    portes(true);
    expect(await versLaConsole("/boutiques/maymar")).toBe("/boutiques/maymar");
  });

  test("par la porte des boutiques : l'adresse entière de la console", async () => {
    portes(true);
    entetes.set("x-skanecom-porte", "gestion");
    expect(await versLaConsole("/boutiques/maymar/support?fin=1")).toBe("https://console.skanecom.com/boutiques/maymar/support?fin=1");
  });

  test("par la porte des boutiques, sans adresse de console réglée : le chemin relatif", async () => {
    portes(true);
    adresseDeLaConsole = null;
    entetes.set("x-skanecom-porte", "gestion");
    expect(await versLaConsole("/etat")).toBe("/etat");
  });
});

describe("clientSession — la session GoTrue, lue dans les cookies de la requête", () => {
  test("le client est créé avec l'adresse et la clé publique de Supabase", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-essai.invalid";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "cle-anon-de-test";
    await clientSession();
    expect(optionsSession?.url).toBe("http://base-essai.invalid");
    expect(optionsSession?.cle).toBe("cle-anon-de-test");
  });

  test("les cookies de la requête sont lus tels quels", async () => {
    cookiesLus = [{ name: "sb-access-token", value: "jeton" }];
    await clientSession();
    expect(optionsSession?.options.cookies.getAll()).toEqual(cookiesLus);
  });

  test("une session rafraîchie est écrite dans les cookies (gestionnaire POST)", async () => {
    await clientSession();
    optionsSession?.options.cookies.setAll([
      { name: "sb-a", value: "1", options: { path: "/" } },
      { name: "sb-b", value: "2", options: { httpOnly: true } },
    ]);
    expect(cookiesPoses).toEqual([
      { name: "sb-a", value: "1", options: { path: "/" } },
      { name: "sb-b", value: "2", options: { httpOnly: true } },
    ]);
  });

  test("un composant serveur ne peut pas écrire de cookie : c'est ignoré, sans lever", async () => {
    ecritureInterdite = true;
    await clientSession();
    expect(() => optionsSession?.options.cookies.setAll([{ name: "sb-a", value: "1", options: {} }])).not.toThrow();
    expect(cookiesPoses).toEqual([]);
  });
});

describe("acces — qui entre dans la console", () => {
  test("sans session : anonyme, sans rien demander d'autre", async () => {
    expect(await acces()).toEqual({ etat: "anonyme" });
    expect(appelsService).toEqual([]);
  });

  test("un compte qui n'est pas administrateur de la plateforme est refusé", async () => {
    utilisateur = SELMA;
    expect(await acces()).toEqual({ etat: "refuse", user: SELMA });
    expect(appelsService).toEqual([{ fn: "console_administrateur", args: { p_user_id: "u-selma" } }]);
  });

  test("par la porte des boutiques, la console ne s'ouvre pour personne, administrateur compris", async () => {
    portes(true);
    entetes.set("x-skanecom-porte", "gestion");
    utilisateur = SKANDER;
    expect(await acces()).toEqual({ etat: "refuse", user: SKANDER });
    expect(appelsService).toEqual([]);
  });

  test("un administrateur qui a donné son code (aal2) entre, avec son rôle", async () => {
    utilisateur = SKANDER;
    niveau = AAL2;
    expect(await acces()).toEqual({ etat: "ok", user: SKANDER, role: "super_admin" });
    expect(appelsService.map((a) => a.fn)).toEqual(["console_administrateur"]);
  });

  test("un administrateur qui a une application enregistrée doit donner son code, toujours", async () => {
    utilisateur = SKANDER;
    niveau = AAL1_APPLI;
    exigeePlateforme = false;
    expect(await acces()).toEqual({ etat: "aal1", user: SKANDER, role: "super_admin" });
    expect(appelsService.map((a) => a.fn)).toEqual(["console_administrateur"]);
  });

  test("sans application : la double authentification n'est due que si la plateforme l'exige", async () => {
    utilisateur = SKANDER;
    exigeePlateforme = true;
    expect(await acces()).toEqual({ etat: "aal1", user: SKANDER, role: "super_admin" });
    expect(appelsService.map((a) => a.fn)).toEqual(["console_administrateur", "console_double_auth_exigee"]);
  });

  test("sans application et sans exigence de la plateforme : l'administrateur entre", async () => {
    utilisateur = SKANDER;
    exigeePlateforme = false;
    expect((await acces()).etat).toBe("ok");
  });

  test("une exigence illisible (null) n'enferme personne dehors", async () => {
    utilisateur = SKANDER;
    exigeePlateforme = null;
    expect((await acces()).etat).toBe("ok");
  });

  test("un niveau d'authentification illisible : on ne sait pas comment la session s'est ouverte, elle ne vaut rien", async () => {
    utilisateur = SKANDER;
    niveau = null;
    exigeePlateforme = true;
    expect(await acces()).toEqual({ etat: "anonyme" });
    expect(appelsService).toEqual([]);
  });

  test("une session ouverte par un code de vitrine (otp) : comme sans session, administrateur compris", async () => {
    utilisateur = SKANDER;
    niveau = CODE;
    expect(await acces()).toEqual({ etat: "anonyme" });
    expect(appelsService).toEqual([]);
  });

  test("un code de vitrine puis le code de l'application (aal2) : toujours rien sans le mot de passe", async () => {
    utilisateur = SKANDER;
    niveau = { currentLevel: "aal2", nextLevel: "aal2", currentAuthenticationMethods: [{ method: "otp" }, { method: "totp" }] };
    expect(await acces()).toEqual({ etat: "anonyme" });
  });

  test("la forme courte des méthodes ([\"password\"]) vaut aussi", async () => {
    utilisateur = SKANDER;
    niveau = { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: ["password"] };
    exigeePlateforme = false;
    expect((await acces()).etat).toBe("ok");
  });

  test("aal2 sans le code de l'application dans le jeton : le code manque encore", async () => {
    utilisateur = SKANDER;
    niveau = { currentLevel: "aal2", nextLevel: "aal2", currentAuthenticationMethods: MDP };
    expect((await acces()).etat).toBe("aal1");
  });

  test("lue une fois par requête : le layout, le titre et la page partagent la même lecture", async () => {
    utilisateur = SKANDER;
    niveau = AAL2;
    const [a, b] = await Promise.all([acces(), acces()]);
    expect(a).toBe(b);
    await acces();
    expect(appelsSession.filter((x) => x === "getUser")).toHaveLength(1);
    // Une autre requête relit.
    entetes = new Headers();
    await acces();
    expect(appelsSession.filter((x) => x === "getUser")).toHaveLength(2);
  });
});

describe("exigeAdmin — les pages protégées de la console", () => {
  test("sans session : vers la connexion", async () => {
    expect(await issue(exigeAdmin())).toEqual({ vers: "/connexion" });
  });

  test("un administrateur entre : son compte et son rôle", async () => {
    utilisateur = SKANDER;
    niveau = AAL2;
    const r = await issue(exigeAdmin());
    expect("valeur" in r && r.valeur).toMatchObject({ user: SKANDER, role: "super_admin" });
  });

  test("un administrateur à qui manque le code : vers la double authentification", async () => {
    utilisateur = SKANDER;
    niveau = AAL1_APPLI;
    expect(await issue(exigeAdmin())).toEqual({ vers: "/double-authentification" });
  });

  test("pas administrateur mais membre d'une boutique : vers le backoffice", async () => {
    utilisateur = SELMA;
    lignesAcces = [ligne("maymar", "proprietaire")];
    exigeeBoutique = false;
    expect(await issue(exigeAdmin())).toEqual({ vers: "/gestion" });
  });

  test("pas administrateur, membre, mais son code manque : vers la double authentification", async () => {
    utilisateur = SELMA;
    lignesAcces = [ligne("maymar", "admin")];
    exigeeBoutique = true;
    expect(await issue(exigeAdmin())).toEqual({ vers: "/double-authentification" });
  });

  test("ni administrateur ni membre : refusé", async () => {
    utilisateur = SELMA;
    lignesAcces = [];
    expect(await issue(exigeAdmin())).toEqual({ vers: "/refuse" });
  });
});

describe("accesEquipe — qui entre dans le backoffice", () => {
  test("sans session : anonyme", async () => {
    expect(await accesEquipe()).toEqual({ etat: "anonyme" });
  });

  test("une session ouverte par un code de vitrine : comme sans session, sans demander ses boutiques", async () => {
    utilisateur = SELMA;
    niveau = CODE;
    lignesAcces = [ligne("maymar", "proprietaire")];
    expect(await accesEquipe()).toEqual({ etat: "anonyme" });
    expect(appelsSession).not.toContain("mes_acces");
  });

  test("membre d'aucune boutique : aucune", async () => {
    utilisateur = SELMA;
    expect(await accesEquipe()).toEqual({ etat: "aucune", user: SELMA });
    lignesAcces = null;
    entetes = new Headers();
    expect(await accesEquipe()).toEqual({ etat: "aucune", user: SELMA });
  });

  test("un membre qui a donné son code entre, avec toutes ses boutiques", async () => {
    utilisateur = SELMA;
    niveau = AAL2;
    lignesAcces = [ligne("maymar", "proprietaire"), ligne("dar-alia", "lecture")];
    expect(await accesEquipe()).toEqual({ etat: "ok", user: SELMA, boutiques: lignesAcces as never });
    expect(appelsSession).not.toContain("double_auth_exigee_pour_moi");
  });

  test("une application enregistrée : son code, toujours, quel que soit le rôle", async () => {
    utilisateur = SELMA;
    niveau = AAL1_APPLI;
    lignesAcces = [ligne("maymar", "lecture")];
    expect((await accesEquipe()).etat).toBe("aal1");
    expect(appelsSession).not.toContain("double_auth_exigee_pour_moi");
  });

  test("réinitialisé par SkanEcom : une nouvelle application avant d'entrer, quel que soit le rôle, sans rien demander à la base", async () => {
    utilisateur = { ...SELMA, app_metadata: { double_auth_a_refaire: "2026-12-28T09:00:00Z" } };
    lignesAcces = [ligne("maymar", "preparateur")];
    expect((await accesEquipe()).etat).toBe("aal1");
    expect(appelsSession).not.toContain("double_auth_exigee_pour_moi");
    // Une fois son code donné, il entre.
    entetes = new Headers();
    niveau = AAL2;
    expect((await accesEquipe()).etat).toBe("ok");
  });

  test("propriétaire ou administrateur sans application : dû si la boutique l'exige", async () => {
    utilisateur = SELMA;
    lignesAcces = [ligne("maymar", "proprietaire")];
    exigeeBoutique = true;
    expect((await accesEquipe()).etat).toBe("aal1");
    entetes = new Headers();
    exigeeBoutique = false;
    expect((await accesEquipe()).etat).toBe("ok");
    expect(appelsSession.filter((x) => x === "double_auth_exigee_pour_moi")).toHaveLength(2);
  });

  test("les rôles sans la main (confirmateur, préparateur, lecture) ne sont jamais tenus de l'avoir", async () => {
    utilisateur = SELMA;
    lignesAcces = [ligne("maymar", "confirmateur"), ligne("dar-alia", "preparateur"), ligne("phone-house", "lecture")];
    exigeeBoutique = true;
    expect((await accesEquipe()).etat).toBe("ok");
    expect(appelsSession).not.toContain("double_auth_exigee_pour_moi");
  });

  test("un accès support compte comme un rôle qui a la main : l'exigence est demandée", async () => {
    utilisateur = SKANDER;
    lignesAcces = [ligne("maymar", "lecture", "2026-12-05T15:00:00Z")];
    exigeeBoutique = true;
    expect((await accesEquipe()).etat).toBe("aal1");
  });

  test("par la porte de la console, un commerçant n'a pas de backoffice", async () => {
    portes(true);
    utilisateur = SELMA;
    lignesAcces = [ligne("maymar", "proprietaire")];
    expect(await accesEquipe()).toEqual({ etat: "aucune", user: SELMA });
    expect(appelsSession).not.toContain("mes_acces");
  });

  test("par la porte de la console, un administrateur garde ses accès support", async () => {
    portes(true);
    utilisateur = SKANDER;
    niveau = AAL2;
    lignesAcces = [ligne("maymar", "admin", "2026-12-05T15:00:00Z")];
    const r = await accesEquipe();
    expect(r.etat === "ok" && r.boutiques.map((b) => b.slug)).toEqual(["maymar"]);
  });

  test("par la porte des boutiques, l'accès support ne s'exerce jamais", async () => {
    portes(true);
    entetes.set("x-skanecom-porte", "gestion");
    utilisateur = SKANDER;
    niveau = AAL2;
    lignesAcces = [ligne("maymar", "admin", "2026-12-05T15:00:00Z"), ligne("skanecom-demo", "proprietaire")];
    const r = await accesEquipe();
    expect(r.etat === "ok" && r.boutiques.map((b) => b.slug)).toEqual(["skanecom-demo"]);
    // Un administrateur n'est pas vérifié par cette porte.
    expect(appelsService).toEqual([]);
  });

  test("par la porte des boutiques, un accès support seul : aucune boutique", async () => {
    portes(true);
    entetes.set("x-skanecom-porte", "gestion");
    utilisateur = SKANDER;
    lignesAcces = [ligne("maymar", "admin", "2026-12-05T15:00:00Z")];
    expect(await accesEquipe()).toEqual({ etat: "aucune", user: SKANDER });
  });

  test("porte commune : l'équipe et l'accès support ensemble", async () => {
    utilisateur = SKANDER;
    niveau = AAL2;
    lignesAcces = [ligne("maymar", "admin", "2026-12-05T15:00:00Z"), ligne("dar-alia", "proprietaire")];
    const r = await accesEquipe();
    expect(r.etat === "ok" && r.boutiques).toHaveLength(2);
  });
});

describe("versConnexion — la connexion, avec de quoi revenir", () => {
  test("sans page d'origine : la connexion seule", async () => {
    expect(await versConnexion()).toBe("/connexion");
  });

  test("depuis une page du backoffice : la suite est gardée dans l'adresse", async () => {
    entetes.set("x-skanecom-chemin", "/gestion/maymar/commandes?statut=nouvelle");
    expect(await versConnexion()).toBe("/connexion?suite=%2Fgestion%2Fmaymar%2Fcommandes%3Fstatut%3Dnouvelle");
  });

  test("un geste envoyé : la connexion dira qu'il n'a pas été enregistré", async () => {
    entetes.set("x-skanecom-chemin", "/gestion/maymar/commandes/12");
    entetes.set("x-skanecom-geste", "1");
    expect(await versConnexion()).toBe("/connexion?suite=%2Fgestion%2Fmaymar%2Fcommandes%2F12&geste=1");
  });

  test("une page hors du backoffice n'est pas une suite, même pour un geste", async () => {
    entetes.set("x-skanecom-chemin", "//exemple.com/gestion/maymar");
    entetes.set("x-skanecom-geste", "1");
    expect(await versConnexion()).toBe("/connexion");
  });
});

describe("exigeMembre — le backoffice d'une boutique", () => {
  test("sans session : vers la connexion, avec de quoi revenir", async () => {
    entetes.set("x-skanecom-chemin", "/gestion/maymar/stock");
    expect(await issue(exigeMembre("maymar"))).toEqual({ vers: "/connexion?suite=%2Fgestion%2Fmaymar%2Fstock" });
  });

  test("le code manque : vers la double authentification", async () => {
    utilisateur = SELMA;
    niveau = AAL1_APPLI;
    lignesAcces = [ligne("maymar", "proprietaire")];
    expect(await issue(exigeMembre("maymar"))).toEqual({ vers: "/double-authentification" });
  });

  test("un membre de la boutique entre : son compte, la boutique et toutes les siennes", async () => {
    utilisateur = SELMA;
    niveau = AAL2;
    lignesAcces = [ligne("maymar", "proprietaire"), ligne("dar-alia", "lecture")];
    const r = await issue(exigeMembre("dar-alia"));
    expect(r).toEqual({ valeur: { user: SELMA, boutique: lignesAcces[1] as never, boutiques: lignesAcces as never } });
  });

  test("sa page ouverte est notée (« vu à » de la page Équipe), une fois par minute au plus", async () => {
    utilisateur = SELMA;
    niveau = AAL2;
    lignesAcces = [ligne("vue-souvent", "proprietaire")];
    await issue(exigeMembre("vue-souvent"));
    await issue(exigeMembre("vue-souvent"));
    await new Promise((r) => setTimeout(r, 0));
    expect(appelsSession.filter((x) => x === "gestion_vu")).toHaveLength(1);
  });

  test("un accès du support n'est pas une activité de l'équipe", async () => {
    utilisateur = SELMA;
    niveau = AAL2;
    lignesAcces = [{ ...ligne("aidee", "admin"), support_jusqu_a: "2099-01-01T00:00:00Z" }];
    await issue(exigeMembre("aidee"));
    await new Promise((r) => setTimeout(r, 0));
    expect(appelsSession).not.toContain("gestion_vu");
  });

  test("après cinq cents noms, la mémoire repart de rien : la minute de chacun aussi", async () => {
    utilisateur = SELMA;
    niveau = AAL2;
    const slugs = Array.from({ length: 502 }, (_, i) => `b${i}`);
    lignesAcces = ["vue-souvent", ...slugs].map((x) => ligne(x, "proprietaire"));
    for (const slug of slugs) await issue(exigeMembre(slug));
    await new Promise((r) => setTimeout(r, 0));
    appelsSession = [];
    await issue(exigeMembre("vue-souvent"));
    await new Promise((r) => setTimeout(r, 0));
    expect(appelsSession).toContain("gestion_vu");
  });

  test("une boutique dont on n'est pas membre n'existe pas (404), comme pour un visiteur", async () => {
    utilisateur = SELMA;
    niveau = AAL2;
    lignesAcces = [ligne("maymar", "proprietaire")];
    expect(await issue(exigeMembre("dar-alia"))).toEqual({ introuvable: true });
  });

  test("membre d'aucune boutique : refusé", async () => {
    utilisateur = SELMA;
    expect(await issue(exigeMembre("maymar"))).toEqual({ vers: "/refuse" });
  });

  test("un administrateur dont l'accès support a pris fin retrouve la page Support dans la console", async () => {
    utilisateur = SKANDER;
    niveau = AAL2;
    lignesAcces = [];
    expect(await issue(exigeMembre("maymar"))).toEqual({ vers: "/boutiques/maymar/support?fin=1" });
  });

  test("l'identifiant de la boutique est encodé dans l'adresse de la console", async () => {
    utilisateur = SKANDER;
    niveau = AAL2;
    lignesAcces = [ligne("dar-alia", "proprietaire")];
    expect(await issue(exigeMembre("maymar/../x"))).toEqual({ vers: "/boutiques/maymar%2F..%2Fx/support?fin=1" });
  });

  test("par la porte des boutiques, l'administrateur est renvoyé à l'adresse entière de la console", async () => {
    portes(true);
    entetes.set("x-skanecom-porte", "gestion");
    utilisateur = SKANDER;
    niveau = AAL2;
    lignesAcces = [ligne("maymar", "admin", "2026-12-05T15:00:00Z")];
    expect(await issue(exigeMembre("maymar"))).toEqual({ vers: "https://console.skanecom.com/boutiques/maymar/support?fin=1" });
  });
});

describe("estAdministrateur — un administrateur de la plateforme", () => {
  test("un rôle rendu par la base : oui ; rien : non", async () => {
    expect(await estAdministrateur(SKANDER.id)).toBe(true);
    expect(await estAdministrateur(SELMA.id)).toBe(false);
    expect(appelsService).toEqual([
      { fn: "console_administrateur", args: { p_user_id: "u-admin" } },
      { fn: "console_administrateur", args: { p_user_id: "u-selma" } },
    ]);
  });

  test("lu une fois par requête et par compte", async () => {
    await estAdministrateur(SKANDER.id);
    await estAdministrateur(SKANDER.id);
    await estAdministrateur(SELMA.id);
    expect(appelsService).toHaveLength(2);
  });
});

describe("ROLES_AAL2 — à qui la double authentification est proposée", () => {
  test("le propriétaire et l'administrateur, eux seuls", () => {
    expect(ROLES_AAL2).toEqual(["proprietaire", "admin"]);
  });
});

describe("repriseMotDePasse — le code de l'application avant un nouveau mot de passe", () => {
  test("sans le cookie de la reprise : personne, et rien n'est lu", async () => {
    utilisateur = SELMA;
    niveau = CODE;
    expect(await repriseMotDePasse()).toBeNull();
    expect(appelsSession).toEqual([]);
  });

  test("le cookie, et la session du lien (un code) : elle donne le code de son application", async () => {
    cookiesLus = [{ name: "skanecom_reprise_mdp", value: "1" }];
    utilisateur = SELMA;
    niveau = { ...CODE!, nextLevel: "aal2" };
    expect(await repriseMotDePasse()).toEqual(SELMA as never);
  });

  test("le cookie, sans session : personne", async () => {
    cookiesLus = [{ name: "skanecom_reprise_mdp", value: "1" }];
    expect(await repriseMotDePasse()).toBeNull();
  });

  test("le cookie resté d'une reprise finie, en double authentification : plus rien à demander", async () => {
    cookiesLus = [{ name: "skanecom_reprise_mdp", value: "1" }];
    utilisateur = SELMA;
    niveau = AAL2;
    expect(await repriseMotDePasse()).toBeNull();
  });
});
