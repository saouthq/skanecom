import { afterAll, beforeEach, describe, expect, test } from "bun:test";

/* Le client Supabase du navigateur (connexion de l'acheteur par code SMS) :
   le vrai client de @supabase/ssr, créé sans réseau. L'environnement n'est
   posé qu'APRÈS l'import (avant chaque test) : le client n'est créé qu'à la
   première demande, quel que soit le test qui la fait (--randomize).
   Une instance propre à ce fichier (l'adresse du module suivie d'une
   question) : un autre fichier qui aurait déjà créé le client n'y change rien. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
afterAll(() => {
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

for (const k of ENV) delete process.env[k];
const CHEMIN = new URL("../../src/lib/supabase-navigateur.ts", import.meta.url).pathname;
const { supabaseNavigateur } = (await import(`${CHEMIN}?propre`)) as typeof import("@/lib/supabase-navigateur");

type Client = { supabaseUrl: string; supabaseKey: string; headers: Record<string, string> };

describe("supabaseNavigateur : un seul client, créé à la première demande", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "cle-anon-du-navigateur";
  });

  test("rien n'est créé à l'import : l'environnement posé ensuite est bien celui du client", () => {
    const c = supabaseNavigateur() as unknown as Client;
    expect(c.supabaseUrl).toBe("http://127.0.0.1:54321");
    expect(c.supabaseKey).toBe("cle-anon-du-navigateur");
  });

  test("il se présente comme « skanecom-vitrine »", () => {
    expect((supabaseNavigateur() as unknown as Client).headers["x-application-name"]).toBe("skanecom-vitrine");
  });

  test("toujours le même client (une seule session, une seule écoute des cookies)", () => {
    const a = supabaseNavigateur();
    const b = supabaseNavigateur();
    expect(a).toBe(b);
  });

  test("une fois créé, il ne change plus même si l'environnement change", () => {
    const a = supabaseNavigateur();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://autre.invalid";
    expect(supabaseNavigateur()).toBe(a);
    expect((supabaseNavigateur() as unknown as Client).supabaseUrl).toBe("http://127.0.0.1:54321");
  });
});

describe("la session fermée depuis un autre appareil", () => {
  test("celui-ci l'oublie aussi, une fois la requête en cours refaite en visiteur", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-du-navigateur";
    const c = supabaseNavigateur();
    const avant = globalThis.fetch;
    const sortir = c.auth.signOut;
    const sorties: unknown[] = [];
    c.auth.signOut = (async (o: unknown) => { sorties.push(o); throw new Error("sans réseau"); }) as unknown as typeof sortir;
    let fois = 0;
    globalThis.fetch = (async () => (++fois === 1 ? Response.json({ code: "PT401" }, { status: 401 }) : Response.json([]))) as unknown as typeof fetch;
    try {
      const { data, error } = await c.from("vitrine_produits").select("*");
      expect([data, error, fois]).toEqual([[], null, 2]);
      await new Promise((r) => setTimeout(r, 5));
      expect(sorties).toEqual([{ scope: "local" }]);
    } finally {
      globalThis.fetch = avant;
      c.auth.signOut = sortir;
    }
  });
});
