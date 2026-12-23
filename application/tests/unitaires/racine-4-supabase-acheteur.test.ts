import { afterAll, afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

/* Le client de la base avec la session de l'acheteur : `cookies()` de Next
   n'existe que dans une requête ; il est remplacé ici, le temps de ce fichier,
   par un bocal de cookies (puis le vrai module est remis en place). Le client
   lui-même est le vrai (@supabase/ssr) ; la base d'authentification est un
   faux `fetch`. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "cle-anon-de-test";

type Pose = { name: string; value: string; options: Record<string, unknown> };
const bocal = new Map<string, string>();
const poses: Pose[] = [];
let appelsCookies = 0;
const magasin = {
  getAll: () => [...bocal].map(([name, value]) => ({ name, value })),
  set: (name: string, value: string, options: Record<string, unknown>) => {
    poses.push({ name, value, options });
    if (options?.maxAge === 0) bocal.delete(name);
    else bocal.set(name, value);
  },
};

const vrai = { ...(await import("next/headers")) };
mock.module("next/headers", () => ({
  ...vrai,
  cookies: async () => {
    appelsCookies++;
    return magasin;
  },
}));
const { clientAcheteur } = await import("@/lib/supabase-acheteur");

type Envoi = { url: string; methode?: string; corps: unknown };
let envois: Envoi[] = [];

afterAll(() => {
  mock.module("next/headers", () => vrai);
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

/* ---- Une session de connexion par code SMS ----------------------------------- */

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const maintenant = () => Math.floor(Date.now() / 1000);
const jwt = (exp: number) =>
  `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ sub: "acheteur-1", exp, role: "authenticated", aud: "authenticated", phone: "21612345678" }))}.signature`;
const acheteur = { id: "acheteur-1", aud: "authenticated", role: "authenticated", phone: "21612345678", app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T10:00:00Z" };
const session = (expire: number, jeton: string) => ({
  access_token: jwt(expire), refresh_token: jeton, expires_in: 3600, expires_at: expire, token_type: "bearer", user: acheteur,
});
const COOKIE = "sb-127-auth-token";
const poserSession = (s: ReturnType<typeof session>) => bocal.set(COOKIE, `base64-${b64(JSON.stringify(s))}`);
const lireCookie = (v: string) => JSON.parse(Buffer.from(v.replace(/^base64-/, ""), "base64url").toString());
const attendre = () => new Promise((r) => setTimeout(r, 20));

// L'avertissement de @supabase/ssr sur getSession() côté serveur : sans objet ici.
let avertissement: ReturnType<typeof spyOn>;
afterEach(() => avertissement.mockRestore());

beforeEach(() => {
  avertissement = spyOn(console, "warn").mockImplementation(() => {});
  bocal.clear();
  poses.length = 0;
  envois = [];
  appelsCookies = 0;
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    envois.push({ url: String(url), methode: init?.method, corps: init?.body ? JSON.parse(String(init.body)) : null });
    return Response.json(session(maintenant() + 3600, "jeton-neuf"));
  }) as unknown as typeof fetch;
});

describe("clientAcheteur : le client de la base avec la session de l'acheteur", () => {
  test("il lit les cookies de la requête (cookies() de Next) à chaque création", async () => {
    await clientAcheteur();
    await clientAcheteur();
    expect(appelsCookies).toBe(2);
  });

  test("il vise la base et la clé anon de l'environnement, et se présente comme « skanecom-vitrine »", async () => {
    const c = (await clientAcheteur()) as unknown as { supabaseUrl: string; supabaseKey: string; headers: Record<string, string> };
    expect(c.supabaseUrl).toBe("http://127.0.0.1:54321");
    expect(c.supabaseKey).toBe("cle-anon-de-test");
    expect(c.headers["x-application-name"]).toBe("skanecom-vitrine");
  });

  test("sans cookie de session : anonyme, sans appel à la base", async () => {
    const c = await clientAcheteur();
    const { data } = await c.auth.getSession();
    expect(data.session).toBeNull();
    expect(envois).toEqual([]);
    expect(poses).toEqual([]);
  });

  test("la session de la connexion par code SMS est lue dans les cookies : la base sait qui demande", async () => {
    poserSession(session(maintenant() + 3600, "jeton-1"));
    const c = await clientAcheteur();
    const { data } = await c.auth.getSession();
    expect(data.session?.user.id).toBe("acheteur-1");
    expect(data.session?.user.phone).toBe("21612345678");
    expect(envois).toEqual([]);
  });

  test("une session expirée est rafraîchie au passage, et les nouveaux jetons repartent dans les cookies de la réponse", async () => {
    poserSession(session(maintenant() - 60, "jeton-1"));
    const c = await clientAcheteur();
    const { data } = await c.auth.getSession();
    await attendre();
    expect(envois).toHaveLength(1);
    expect(envois[0].url).toContain("/auth/v1/token?grant_type=refresh_token");
    expect(envois[0].corps).toEqual({ refresh_token: "jeton-1" });
    expect(data.session?.refresh_token).toBe("jeton-neuf");
    const pose = poses.find((p) => p.name === COOKIE);
    expect(pose).toBeDefined();
    expect(lireCookie(pose!.value).refresh_token).toBe("jeton-neuf");
    // Les options du cookie (chemin, durée…) sont transmises telles quelles.
    expect(pose!.options).toMatchObject({ path: "/" });
  });

  test("une session fermée ailleurs : la requête est refaite en visiteur, la page se lit", async () => {
    let fois = 0;
    globalThis.fetch = mock(async () => (++fois === 1 ? Response.json({ code: "PT401" }, { status: 401 }) : Response.json([]))) as unknown as typeof fetch;
    const c = await clientAcheteur();
    const { data, error } = await c.from("vitrine_produits").select("*");
    expect([data, error, fois]).toEqual([[], null, 2]);
  });

  test("à la déconnexion, le cookie de session est effacé de la réponse", async () => {
    poserSession(session(maintenant() + 3600, "jeton-1"));
    const c = await clientAcheteur();
    await c.auth.signOut({ scope: "local" });
    await attendre();
    const effacement = poses.find((p) => p.name === COOKIE);
    expect(effacement?.options.maxAge).toBe(0);
    expect(bocal.has(COOKIE)).toBe(false);
  });
});
