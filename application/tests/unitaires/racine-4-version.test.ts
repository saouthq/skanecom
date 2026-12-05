import { afterAll, describe, expect, test } from "bun:test";
import { noterVersion, VERSION, type Version } from "@/lib/version";

/* La version de l'application est posée à la construction (vite.config.ts,
   __SKANECOM_VERSION__). Sous bun test, rien n'est posé : « inconnue ». Pour
   la version d'une vraie construction, le module est rechargé (une seconde
   instance, par l'adresse du fichier suivie d'une question) après avoir posé
   la constante globale. */

type Appel = { fn: string; args: Record<string, unknown> };
const service = (repond: (a: Appel) => Promise<{ error: { message: string } | null }>) => {
  const appels: Appel[] = [];
  return {
    appels,
    rpc(fn: string, args: Record<string, unknown>) {
      const a = { fn, args };
      appels.push(a);
      return repond(a);
    },
  };
};

const g = globalThis as unknown as { __SKANECOM_VERSION__?: Version };
const CHEMIN = new URL("../../src/lib/version.ts", import.meta.url).pathname;
let instance = 0;
async function versionConstruite(v: Version) {
  g.__SKANECOM_VERSION__ = v;
  try {
    return (await import(`${CHEMIN}?construite=${++instance}`)) as typeof import("@/lib/version");
  } finally {
    delete g.__SKANECOM_VERSION__;
  }
}
afterAll(() => {
  delete g.__SKANECOM_VERSION__;
});

describe("VERSION hors construction", () => {
  test("sans constante posée, la version est « inconnue », sans titre, date ni migration", () => {
    expect(VERSION).toEqual({ version: "inconnue", titre: "", construite_le: null, migration: null });
  });

  test("une version inconnue n'est jamais notée en base (aucun appel)", async () => {
    const s = service(async () => ({ error: null }));
    await noterVersion(s);
    expect(s.appels).toEqual([]);
  });
});

describe("noterVersion d'une vraie construction", () => {
  const construite: Version = { version: "a1b2c3d", titre: "Lot 92 : couverture", construite_le: "2026-12-05T09:00:00Z", migration: "20261204120000_x" };

  test("la constante de construction devient VERSION", async () => {
    const m = await versionConstruite(construite);
    expect(m.VERSION).toEqual(construite);
  });

  test("la version est notée par public.versions_noter, avec son commit, son titre, son heure et sa migration", async () => {
    const m = await versionConstruite(construite);
    const s = service(async () => ({ error: null }));
    await m.noterVersion(s);
    expect(s.appels).toEqual([{
      fn: "versions_noter",
      args: { p_version: "a1b2c3d", p_titre: "Lot 92 : couverture", p_construite_le: "2026-12-05T09:00:00Z", p_migration: "20261204120000_x" },
    }]);
  });

  test("un titre vide part en null (pas une chaîne vide en base)", async () => {
    const m = await versionConstruite({ ...construite, titre: "" });
    const s = service(async () => ({ error: null }));
    await m.noterVersion(s);
    expect(s.appels[0].args.p_titre).toBeNull();
  });

  test("jamais bloquant : une erreur rendue par la base ne lève rien", async () => {
    const m = await versionConstruite(construite);
    const s = service(async () => ({ error: { message: "permission denied" } }));
    await expect(m.noterVersion(s)).resolves.toBeUndefined();
    expect(s.appels).toHaveLength(1);
  });

  test("jamais bloquant : une base injoignable (promesse rejetée) ne lève rien", async () => {
    const m = await versionConstruite(construite);
    const s = service(async () => {
      throw new Error("fetch failed");
    });
    await expect(m.noterVersion(s)).resolves.toBeUndefined();
  });

  test("jamais bloquant : un client qui lève tout de suite ne lève rien non plus", async () => {
    const m = await versionConstruite(construite);
    const s = {
      rpc(): never {
        throw new Error("client non configuré");
      },
    };
    await expect(m.noterVersion(s)).resolves.toBeUndefined();
  });
});
