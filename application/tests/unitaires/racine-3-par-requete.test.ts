import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* `headers()` de next/headers désigne la requête en cours. Il est remplacé
   ici par un double : `requete` est l'objet des en-têtes de la requête
   simulée (null : hors requête, headers() lève comme le vrai). Le vrai
   module est remis en place pour les fichiers suivants. */

const vrai = { ...(await import("next/headers")) };
let requete: object | null = null;
const double = () => ({
  ...vrai,
  headers: async () => {
    if (!requete) throw new Error("`headers` was called outside a request scope");
    return requete;
  },
});
mock.module("next/headers", double);
const { parRequete } = await import("@/lib/par-requete");

afterAll(() => {
  mock.module("next/headers", () => vrai);
});
beforeEach(() => {
  requete = null;
});

/** Une lecture comptée : chaque exécution réelle est notée. */
function lecture<A extends unknown[], T>(rend: (...a: A) => T | Promise<T>) {
  const appels: A[] = [];
  const f = async (...a: A) => {
    appels.push(a);
    return rend(...a);
  };
  return { f, appels };
}

describe("parRequete — une lecture par requête", () => {
  test("dans une même requête, le même appel ne s'exécute qu'une fois (l'essai et le rendu le partagent)", async () => {
    requete = {};
    const { f, appels } = lecture((slug: string) => ({ menu: slug }));
    const menu = parRequete("menu", f);
    const a = await menu("maymar");
    const b = await menu("maymar");
    expect(appels).toEqual([["maymar"]]);
    expect(b).toBe(a);
  });

  test("deux appels simultanés partagent la même lecture en cours", async () => {
    requete = {};
    const { f, appels } = lecture(async (n: number) => n * 2);
    const double2 = parRequete("double", f);
    expect(await Promise.all([double2(21), double2(21), double2(21)])).toEqual([42, 42, 42]);
    expect(appels).toHaveLength(1);
  });

  test("d'autres arguments font une autre lecture", async () => {
    requete = {};
    const { f, appels } = lecture((slug: string, page: number) => `${slug}:${page}`);
    const liste = parRequete("liste", f);
    await liste("maymar", 1);
    await liste("maymar", 2);
    await liste("dar-alia", 1);
    await liste("maymar", 1);
    expect(appels).toEqual([["maymar", 1], ["maymar", 2], ["dar-alia", 1]]);
  });

  test("des arguments objets de même contenu sont le même appel", async () => {
    requete = {};
    const { f, appels } = lecture((o: { slug: string }) => o.slug);
    const lit = parRequete("objet", f);
    await lit({ slug: "maymar" });
    await lit({ slug: "maymar" });
    expect(appels).toHaveLength(1);
  });

  test("deux fonctions de noms différents ne se mélangent pas, même avec les mêmes arguments", async () => {
    requete = {};
    const menu = lecture(() => "menu");
    const compteurs = lecture(() => "compteurs");
    expect(await parRequete("menu", menu.f)()).toBe("menu");
    expect(await parRequete("compteurs", compteurs.f)()).toBe("compteurs");
    expect(menu.appels).toHaveLength(1);
    expect(compteurs.appels).toHaveLength(1);
  });

  test("une autre requête relit (rien ne passe d'une requête à l'autre)", async () => {
    const { f, appels } = lecture(() => Math.random());
    const lit = parRequete("session", f);
    requete = {};
    const a = await lit();
    requete = {};
    const b = await lit();
    expect(appels).toHaveLength(2);
    expect(b).not.toBe(a);
  });

  test("une erreur ne reste pas en mémoire : la lecture suivante est retentée", async () => {
    requete = {};
    let n = 0;
    const lit = parRequete("fragile", async () => {
      n++;
      if (n === 1) throw new Error("base muette");
      return "ok";
    });
    await expect(lit()).rejects.toThrow("base muette");
    expect(await lit()).toBe("ok");
    expect(n).toBe(2);
  });

  test("hors requête (un script, une tâche planifiée), la fonction s'exécute simplement, à chaque appel", async () => {
    const { f, appels } = lecture((x: number) => x + 1);
    const lit = parRequete("hors", f);
    expect(await lit(1)).toBe(2);
    expect(await lit(1)).toBe(2);
    expect(appels).toHaveLength(2);
  });

  test("avec le vrai next/headers, hors d'un rendu Next : la fonction s'exécute, sans lever", async () => {
    mock.module("next/headers", () => vrai);
    try {
      const { f, appels } = lecture(() => "ok");
      const lit = parRequete("vrai", f);
      expect(await lit()).toBe("ok");
      expect(await lit()).toBe("ok");
      expect(appels).toHaveLength(2);
    } finally {
      mock.module("next/headers", double);
    }
  });

  test("hors requête, une erreur remonte telle quelle", async () => {
    const lit = parRequete("hors-erreur", async () => {
      throw new Error("refusé");
    });
    await expect(lit()).rejects.toThrow("refusé");
  });
});
