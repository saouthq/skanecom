import { afterEach, describe, expect, test } from "bun:test";
import { enFond } from "@/lib/en-fond";
import { previensEquipe } from "@/lib/prevenir-equipe";

/* Ce qui ne fait attendre personne : un travail en fond, et l'appel qui fait
   partir les e-mails d'une demande de compte pro ou de devis. */

const fetchAvant = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchAvant; });

describe("enFond", () => {
  test("hors d'une requête, le travail suit son cours ; un échec ne remonte pas", async () => {
    let fait = false;
    enFond(Promise.resolve().then(() => { fait = true; }));
    enFond(Promise.reject(new Error("raté")));
    await new Promise((r) => setTimeout(r, 0));
    expect(fait).toBe(true);
  });
});

describe("previensEquipe", () => {
  test("appelle /compte/prevenir, et tient même si la page se ferme", () => {
    const appels: [unknown, RequestInit | undefined][] = [];
    globalThis.fetch = (async (u: unknown, i?: RequestInit) => { appels.push([u, i]); return new Response(null, { status: 204 }); }) as typeof fetch;
    previensEquipe();
    expect(appels).toEqual([["/compte/prevenir", { method: "POST", keepalive: true }]]);
  });
  test("un réseau coupé ne dérange pas la personne", async () => {
    globalThis.fetch = (async () => { throw new TypeError("coupé"); }) as unknown as typeof fetch;
    previensEquipe();
    await new Promise((r) => setTimeout(r, 0));
  });
});
