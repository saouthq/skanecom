import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

/* Côté serveur de l'équipe : la boutique par son identifiant d'adresse, son
   équipe, le jeton à usage unique demandé à GoTrue, le lien remis (tracé,
   puis déposé dans un cookie limité à la page de l'équipe) et l'e-mail qui
   le porte. La base et GoTrue sont un faux `fetch` ; les cookies, le cadre
   de la boutique et l'envoi d'e-mail sont simulés (et rendus à la fin). */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
const BASE = "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

// Importés après l'environnement (lib/supabase.ts le lit à l'import), et copiés :
// mock.module remplace les exports en place (l'espace de noms importé compris).
const vraisEntetes = { ...(await import("next/headers")) };
const vraieBoutique = { ...(await import("@/lib/boutique")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };

type CookiePose = { nom: string; valeur: string; options: Record<string, unknown> };
let cookiesPoses: CookiePose[] = [];
let cadreRendu: (slug: string) => Promise<unknown> = async () => { throw new Error("introuvable"); };
let courrielsEnvoyes: Record<string, unknown>[] = [];

mock.module("next/headers", () => ({
  ...vraisEntetes,
  cookies: async () => ({ set: (nom: string, valeur: string, options: Record<string, unknown>) => cookiesPoses.push({ nom, valeur, options }) }),
}));
mock.module("@/lib/boutique", () => ({ ...vraieBoutique, cadre: (slug: string) => cadreRendu(slug) }));
mock.module("@/lib/courriels/envoi", () => ({
  ...vraiEnvoi,
  envoyer: async (e: Record<string, unknown>) => {
    courrielsEnvoyes.push(e);
    return { ok: true };
  },
}));

const { boutiqueDe, envoyerAccesParCourriel, envoyerLienParCourriel, equipeDe, jetonAcces, modeRemise, offreInvitation, remettreLien } = await import("@/lib/console/equipe-serveur");
const { adresseGestion } = await import("@/lib/console/portes");
const { COOKIE_LIEN, DUREE_COOKIE_LIEN } = await import("@/lib/console/equipe");
const { MARQUE_PLATEFORME } = await import("@/lib/courriels/messages");

afterAll(() => {
  mock.module("next/headers", () => vraisEntetes);
  mock.module("@/lib/boutique", () => vraieBoutique);
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

type Envoi = { url: string; corps: Record<string, unknown>; entetes: Headers };
let envois: Envoi[] = [];
let reponses: Record<string, () => Response> = {};

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
  envois = [];
  reponses = {};
  cookiesPoses = [];
  courrielsEnvoyes = [];
  cadreRendu = async () => { throw new Error("introuvable"); };
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    envois.push({ url: u, corps: JSON.parse(String(init?.body ?? "{}")), entetes: new Headers(init?.headers) });
    const cle = Object.keys(reponses).find((c) => u.endsWith(c));
    return cle ? reponses[cle]() : Response.json(null);
  }) as unknown as typeof fetch;
});

const erreurBase = (message: string, status = 400) => () => Response.json({ code: "P0001", message, details: null, hint: null }, { status });
const BOUTIQUE = { id: "b1", slug: "maymar", nom: "Maymar" };

describe("boutiqueDe — la boutique par son identifiant d'adresse", () => {
  test("elle lit public.console_boutique et en rend la boutique", async () => {
    reponses["/rpc/console_boutique"] = () => Response.json({ boutique: BOUTIQUE, theme: {} });
    expect(await boutiqueDe("maymar")).toEqual(BOUTIQUE);
    expect(envois[0].url).toBe(`${BASE}/rest/v1/rpc/console_boutique`);
    expect(envois[0].corps).toEqual({ p_slug: "maymar" });
  });

  test("une boutique inconnue (ou une erreur) : null", async () => {
    expect(await boutiqueDe("inconnue")).toBeNull();
    reponses["/rpc/console_boutique"] = erreurBase("refusé", 403);
    expect(await boutiqueDe("maymar")).toBeNull();
  });
});

describe("equipeDe — l'équipe d'une boutique", () => {
  test("les membres rendus par public.console_equipe", async () => {
    const membre = { user_id: "u1", email: "sana@maymar.tn", telephone: null, role: "proprietaire", actif: true, depuis: "2026-10-01", derniere_connexion: null, en_attente: false, double_auth: true };
    reponses["/rpc/console_equipe"] = () => Response.json([membre]);
    expect(await equipeDe("b1")).toEqual([membre]);
    expect(envois[0].corps).toEqual({ p_boutique_id: "b1" });
  });

  test("aucun membre : une liste vide", async () => {
    expect(await equipeDe("b1")).toEqual([]);
  });

  test("une équipe illisible fait échouer la page, avec le message de la base", async () => {
    reponses["/rpc/console_equipe"] = erreurBase("accès refusé");
    await expect(equipeDe("b1")).rejects.toThrow("Équipe illisible : accès refusé");
  });
});

describe("jetonAcces — le jeton à usage unique demandé à GoTrue", () => {
  const lienGenere = (p: Record<string, unknown> = {}) => () => Response.json({
    id: "u-neuf", aud: "authenticated", email: "sana@maymar.tn",
    action_link: "http://base-essai.invalid/auth/v1/verify?token=x", email_otp: "123456", hashed_token: "jeton-haché", redirect_to: "", verification_type: "invite",
    ...p,
  });

  test("une invitation crée le compte au besoin et rend l'utilisateur et le jeton haché", async () => {
    reponses["/admin/generate_link"] = lienGenere();
    expect(await jetonAcces("197.2.1.4", "sana@maymar.tn", "invite")).toEqual({ ok: true, userId: "u-neuf", jeton: "jeton-haché" });
    expect(envois[0].url).toBe(`${BASE}/auth/v1/admin/generate_link`);
    expect(envois[0].corps).toMatchObject({ type: "invite", email: "sana@maymar.tn" });
  });

  test("un mot de passe à rechoisir demande un lien « recovery »", async () => {
    reponses["/admin/generate_link"] = lienGenere({ verification_type: "recovery" });
    expect((await jetonAcces(null, "sana@maymar.tn", "recovery")).ok).toBe(true);
    expect(envois[0].corps).toMatchObject({ type: "recovery", email: "sana@maymar.tn" });
  });

  test("l'IP de l'administrateur accompagne l'appel (journal d'audit)", async () => {
    reponses["/admin/generate_link"] = lienGenere();
    await jetonAcces("197.2.1.4", "sana@maymar.tn", "invite");
    expect(envois[0].entetes.get("x-console-ip")).toBe("197.2.1.4");
  });

  test("GoTrue refuse : un message à réessayer pour l'administrateur, le détail au journal du serveur", async () => {
    const journal = spyOn(console, "error").mockImplementation(() => {});
    try {
      reponses["/admin/generate_link"] = () => Response.json({ code: 422, error_code: "email_address_invalid", msg: "Email address is invalid" }, { status: 422 });
      expect(await jetonAcces(null, "pas-une-adresse", "invite")).toEqual({ ok: false, message: "Le serveur d'authentification n'a pas pu créer le lien : réessayez dans un instant." });
      expect(journal).toHaveBeenCalledTimes(1);
      expect(String(journal.mock.calls[0][0])).toStartWith("generateLink (invite) : 422");
    } finally {
      journal.mockRestore();
    }
  });

  test("une réponse sans jeton haché est incomplète : refusée de même", async () => {
    const journal = spyOn(console, "error").mockImplementation(() => {});
    try {
      reponses["/admin/generate_link"] = lienGenere({ hashed_token: undefined });
      expect((await jetonAcces(null, "sana@maymar.tn", "recovery")).ok).toBe(false);
      expect(String(journal.mock.calls[0][0])).toBe("generateLink (recovery) :  réponse incomplète");
    } finally {
      journal.mockRestore();
    }
  });
});

describe("remettreLien — tracé, puis déposé dans un cookie limité à la page de l'équipe", () => {
  const contexte = { acteur: "admin-1", ip: "197.2.1.4", boutique: BOUTIQUE, userId: "u-neuf", email: "sana@maymar.tn", jeton: "jeton-haché", type: "invite" as const };
  // Une origine locale : le seul repli permis quand l'adresse du backoffice n'est pas réglée (lib/origine.ts).
  const LOCALE = "http://console.localhost:4200";
  const requete = (origin = LOCALE) => new Request(`${origin}/boutiques/maymar/equipe/inviter`, { method: "POST", headers: { origin } });

  test("le lien est d'abord tracé (acteur, boutique, utilisateur)", async () => {
    await remettreLien(requete(), contexte);
    expect(envois[0].url).toEndWith("/rpc/console_tracer_lien");
    expect(envois[0].corps).toEqual({ p_acteur: "admin-1", p_boutique_id: "b1", p_user_id: "u-neuf" });
  });

  test("un traçage refusé : le message de la base, et aucun cookie", async () => {
    reponses["/rpc/console_tracer_lien"] = erreurBase("Seul un super-administrateur peut inviter.");
    expect(await remettreLien(requete(), contexte)).toBe("Seul un super-administrateur peut inviter.");
    expect(cookiesPoses).toEqual([]);
  });

  test("tracé : un cookie HttpOnly, strict, limité à la page de l'équipe, un quart d'heure", async () => {
    const avant = Date.now();
    expect(await remettreLien(requete(), contexte)).toBeNull();
    expect(cookiesPoses).toHaveLength(1);
    const c = cookiesPoses[0];
    const origine = adresseGestion() ?? LOCALE;
    expect(c.nom).toBe(COOKIE_LIEN);
    expect(c.options).toEqual({ httpOnly: true, sameSite: "strict", secure: origine.startsWith("https:"), path: "/boutiques/maymar/equipe", maxAge: DUREE_COOKIE_LIEN });
    const remis = JSON.parse(decodeURIComponent(c.valeur));
    expect(remis).toMatchObject({ email: "sana@maymar.tn", type: "invite", boutique: "Maymar", userId: "u-neuf" });
    expect(remis.lien).toBe(`${origine}/bienvenue?jeton=jeton-hach%C3%A9&type=invite&e=sana%40maymar.tn`);
    expect(Date.parse(remis.emis)).toBeGreaterThanOrEqual(avant - 1000);
  });

  test("le lien mène à la porte des boutiques si elle est réglée, sinon (en local) à l'origine de la requête ; en http, le cookie n'est pas « secure »", async () => {
    await remettreLien(requete(LOCALE), { ...contexte, type: "recovery" });
    const remis = JSON.parse(decodeURIComponent(cookiesPoses[0].valeur));
    const origine = adresseGestion() ?? LOCALE;
    expect(new URL(remis.lien).origin).toBe(new URL(origine).origin);
    expect(new URL(remis.lien).searchParams.get("type")).toBe("recovery");
    expect(cookiesPoses[0].options.secure).toBe(origine.startsWith("https:"));
  });

  test("l'en-tête Origin d'un vrai domaine ne fait jamais l'adresse du lien : la porte réglée, sinon aucun lien (ni tracé, ni cookie)", async () => {
    const echec = await remettreLien(requete("https://piege.exemple"), contexte);
    const porte = adresseGestion();
    if (porte) {
      expect(echec).toBeNull();
      expect(new URL(JSON.parse(decodeURIComponent(cookiesPoses[0].valeur)).lien).origin).toBe(porte);
    } else {
      expect(echec).toBe("L'adresse du backoffice n'est pas réglée : aucun lien ne peut être fabriqué.");
      expect(envois).toEqual([]);
      expect(cookiesPoses).toEqual([]);
    }
  });
});

describe("offreInvitation — ce que paiera le propriétaire", () => {
  test("lue pour le propriétaire seul, dite en une phrase", async () => {
    reponses["/rpc/console_offre"] = () => Response.json({ formule: "Essentiel", prix: 49000, prochaine_le: null, periode: null });
    expect(await offreInvitation("u1", "b1", "proprietaire")).toBe("Formule Essentiel, 49,000 TND HT par mois (58,310 TND avec la TVA), soit 59,310 TND à virer avec le timbre fiscal");
    expect(await offreInvitation("u1", "b1", "preparateur")).toBeNull();
  });
  test("aucun prix fixé : rien n'est dit", async () => {
    reponses["/rpc/console_offre"] = () => Response.json({ formule: "Pro", prix: null, prochaine_le: null, periode: null });
    expect(await offreInvitation("u1", "b1", "proprietaire")).toBeNull();
  });
});

describe("envoyerLienParCourriel — le lien, envoyé aussi par e-mail", () => {
  const brut = {
    boutique: { id: "b1", slug: "maymar", nom: "Maymar Valises", langue_defaut: "fr" as const, langues_actives: ["fr" as const], devise: "TND", hote_principal: "maymar.tn", nb_produits: 0 },
    configuration: { reglages: {}, modules: [] },
    theme: { code: "editorial" },
    categories: [],
    zones: [],
    tranches_poids: null,
  };

  test("pour l'équipe d'une boutique : au nom de la boutique, rattaché à elle, nature « equipe »", async () => {
    cadreRendu = async () => vraieBoutique.cadreDe(brut);
    expect(await envoyerLienParCourriel({ email: "sana@maymar.tn", lien: "https://app.skanecom.com/bienvenue?jeton=j", type: "invite" }, "maymar")).toEqual({ ok: true });
    expect(courrielsEnvoyes).toHaveLength(1);
    const e = courrielsEnvoyes[0];
    expect(e).toMatchObject({ a: "sana@maymar.tn", nom: "Maymar Valises", sujet: "Votre accès à Maymar Valises", boutique: "b1", nature: "equipe" });
    expect(String(e.html)).toContain("https://app.skanecom.com/bienvenue?jeton=j");
    expect(String(e.texte)).toContain("https://app.skanecom.com/bienvenue?jeton=j");
  });

  test("un mot de passe à rechoisir : l'e-mail du nouveau mot de passe", async () => {
    cadreRendu = async () => vraieBoutique.cadreDe(brut);
    await envoyerLienParCourriel({ email: "sana@maymar.tn", lien: "https://x/bienvenue", type: "recovery" }, "maymar");
    expect(courrielsEnvoyes[0].sujet).toBe("Nouveau mot de passe — Maymar Valises");
  });

  test("sans type, c'est une invitation", async () => {
    cadreRendu = async () => vraieBoutique.cadreDe(brut);
    await envoyerLienParCourriel({ email: "sana@maymar.tn", lien: "https://x/bienvenue" }, "maymar");
    expect(courrielsEnvoyes[0].sujet).toBe("Votre accès à Maymar Valises");
  });

  test("pour l'équipe SkanEcom (sans boutique) : au nom de la plateforme, sans boutique", async () => {
    await envoyerLienParCourriel({ email: "luna@skanecom.com", lien: "https://console.skanecom.com/bienvenue", type: "invite" });
    expect(courrielsEnvoyes[0]).toMatchObject({ a: "luna@skanecom.com", nom: MARQUE_PLATEFORME.nom, sujet: `Votre accès à ${MARQUE_PLATEFORME.nom}`, boutique: null, nature: "equipe" });
  });

  test("la boutique ne se lit pas du tout (la base refuse) : l'invitation part quand même, sans la nommer", async () => {
    cadreRendu = async () => { throw new Error("introuvable"); };
    reponses["/rpc/console_boutique"] = erreurBase("refusé", 403);
    await envoyerLienParCourriel({ email: "sana@maymar.tn", lien: "https://x/bienvenue", type: "invite" }, "maymar");
    expect(courrielsEnvoyes[0].sujet).toBe(`Votre accès à ${MARQUE_PLATEFORME.nom}`);
  });

  test("une boutique suspendue ou introuvable : la plateforme écrit à sa place", async () => {
    cadreRendu = async () => { throw new Error("Boutique maymar introuvable ou inactive"); };
    await envoyerLienParCourriel({ email: "sana@maymar.tn", lien: "https://x/bienvenue", type: "recovery" }, "maymar");
    expect(courrielsEnvoyes[0]).toMatchObject({ nom: MARQUE_PLATEFORME.nom, boutique: null, sujet: `Nouveau mot de passe — ${MARQUE_PLATEFORME.nom}` });
  });
});

/* ---- Audit de sécurité du 07/12 (migration …_comptes_et_codes) ---- */

describe("jetonAcces — un compte né d'une invitation, noté par la base", () => {
  const lienGenere = () => () => Response.json({ id: "u-neuf", aud: "authenticated", email: "sana@maymar.tn", hashed_token: "jeton-haché", verification_type: "invite" });

  test("une invitation pour une boutique : la naissance du compte est notée, avec la boutique", async () => {
    reponses["/admin/generate_link"] = lienGenere();
    reponses["/rpc/console_noter_invitation"] = () => Response.json(true);
    expect(await jetonAcces(null, "sana@maymar.tn", "invite", { boutique: "b1" })).toEqual({ ok: true, userId: "u-neuf", jeton: "jeton-haché" });
    expect(envois[1].url).toBe(`${BASE}/rest/v1/rpc/console_noter_invitation`);
    expect(envois[1].corps).toEqual({ p_user_id: "u-neuf", p_boutique_id: "b1" });
  });

  test("pour l'équipe SkanEcom : la boutique est nulle", async () => {
    reponses["/admin/generate_link"] = lienGenere();
    await jetonAcces(null, "recrue@skanecom.tn", "invite", { boutique: null });
    expect(envois[1].corps).toEqual({ p_user_id: "u-neuf", p_boutique_id: null });
  });

  test("la base refuse de la noter (un compte qui n'est pas neuf) : le jeton est rendu quand même, la règle se redit au lien", async () => {
    const erreur = spyOn(console, "error").mockImplementation(() => {});
    reponses["/admin/generate_link"] = lienGenere();
    reponses["/rpc/console_noter_invitation"] = erreurBase("refus");
    expect((await jetonAcces(null, "sana@maymar.tn", "invite", { boutique: "b1" })).ok).toBe(true);
    expect(erreur).toHaveBeenCalled();
    erreur.mockRestore();
  });

  test("sans naissance demandée, ou pour un mot de passe à rechoisir : rien n'est noté", async () => {
    reponses["/admin/generate_link"] = lienGenere();
    await jetonAcces(null, "sana@maymar.tn", "invite");
    await jetonAcces(null, "sana@maymar.tn", "recovery", { boutique: "b1" });
    expect(envois.map((e) => e.url).filter((u) => u.includes("console_noter_invitation"))).toEqual([]);
  });
});

describe("modeRemise — comment un lien d'accès arrive à la personne", () => {
  const avant = process.env.COURRIELS_ENVOI;
  const envoi = (v: string | undefined) => { if (v === undefined) delete process.env.COURRIELS_ENVOI; else process.env.COURRIELS_ENVOI = v; };

  test("le réglage de la plateforme allumé : le lien est montré à qui invite", async () => {
    reponses["/rpc/console_lien_affiche"] = () => Response.json(true);
    envoi(undefined);
    expect(await modeRemise()).toBe("afficher");
    envoi(avant);
  });

  test("éteint (par défaut), un fournisseur d'e-mails branché : par e-mail, à la personne seule", async () => {
    reponses["/rpc/console_lien_affiche"] = () => Response.json(false);
    for (const v of ["resend:re_x:equipe@skanecom.com", "brevo:cle:equipe@skanecom.com", "relais", "apercu"]) {
      envoi(v);
      expect(await modeRemise()).toBe("courriel");
    }
    envoi(avant);
  });

  test("éteint, sans fournisseur (ou mal réglé) : impossible", async () => {
    reponses["/rpc/console_lien_affiche"] = () => Response.json(false);
    for (const v of [undefined, "aucun", "resend:re_x", "brevo::"]) {
      envoi(v);
      expect(await modeRemise()).toBe("impossible");
    }
    envoi(avant);
  });

  test("un réglage illisible (la base répond une erreur) : le lien n'est pas montré", async () => {
    reponses["/rpc/console_lien_affiche"] = erreurBase("indisponible", 500);
    envoi("relais");
    expect(await modeRemise()).toBe("courriel");
    envoi(avant);
  });

  test("la base injoignable (la clé de service manque) : le lien n'est pas montré, rien ne casse", async () => {
    const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    reponses["/rpc/console_lien_affiche"] = () => Response.json(true);
    envoi("relais");
    try {
      expect(await modeRemise()).toBe("courriel");
    } finally {
      if (cle !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = cle;
      envoi(avant);
    }
  });
});

describe("envoyerAccesParCourriel — un compte existant, ajouté à une équipe", () => {
  test("l'e-mail dit l'accès, avec la page de connexion, sans aucun lien d'accès", async () => {
    expect(await envoyerAccesParCourriel("amel@exemple.tn", "https://app.skanecom.com/connexion")).toEqual({ ok: true });
    const e = courrielsEnvoyes[0] as { a: string; nom: string; texte: string; nature: string; boutique: string | null };
    expect(e).toMatchObject({ a: "amel@exemple.tn", nom: MARQUE_PLATEFORME.nom, nature: "equipe", boutique: null });
    expect(e.texte).toContain("https://app.skanecom.com/connexion");
    expect(e.texte).toContain("« Mot de passe oublié »");
    expect(e.texte).not.toContain("/bienvenue");
  });
});
