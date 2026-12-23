import { describe, expect, test } from "bun:test";
import { fetchSessionVivante } from "@/lib/session-fermee";

/* Une session fermée depuis un autre appareil (lib/session-fermee.ts) : la base la refuse (PT401), la
   requête repart en visiteur, l'appareil l'oublie. Tout autre refus passe tel quel. */

const base = (reponses: Response[]) => {
  const envois: { adresse: string; autorisation: string | null; corps: unknown }[] = [];
  const envoie = (async (adresse: string, init?: RequestInit) => {
    envois.push({ adresse, autorisation: new Headers(init?.headers).get("authorization"), corps: init?.body });
    return reponses.shift()!;
  }) as unknown as typeof fetch;
  return { envois, envoie };
};

describe("fetchSessionVivante", () => {
  test("fermée ailleurs : refaite en visiteur, la même requête, et l'appareil oublie la session", async () => {
    let oubliee = 0;
    const b = base([Response.json({ code: "PT401", message: "Cette session est fermée" }, { status: 401 }), Response.json([1])]);
    const r = await fetchSessionVivante("cle-visiteur", () => { oubliee += 1; }, b.envoie)("https://base/rest/v1/x", { method: "POST", body: "{}", headers: { authorization: "Bearer jeton-ferme", apikey: "cle-visiteur" } });
    expect(await r.json()).toEqual([1]);
    expect(oubliee).toBe(1);
    expect(b.envois).toEqual([
      { adresse: "https://base/rest/v1/x", autorisation: "Bearer jeton-ferme", corps: "{}" },
      { adresse: "https://base/rest/v1/x", autorisation: "Bearer cle-visiteur", corps: "{}" },
    ]);
  });
  test("tout le reste passe tel quel : une réussite, un autre refus, une réponse illisible", async () => {
    for (const reponse of [Response.json({ ok: 1 }), Response.json({ code: "PGRST303" }, { status: 401 }), new Response("coupé", { status: 401 }), Response.json({ code: "PT401" }, { status: 403 })]) {
      const b = base([reponse]);
      const r = await fetchSessionVivante("cle", () => { throw new Error("oubliée à tort"); }, b.envoie)("https://base/x");
      expect(r).toBe(reponse);
      expect(b.envois).toHaveLength(1);
    }
  });
  test("sans envoi donné : celui du navigateur", async () => {
    const avant = globalThis.fetch;
    globalThis.fetch = (async () => Response.json({ a: 1 })) as unknown as typeof fetch;
    try {
      expect(await (await fetchSessionVivante("cle", () => {})("https://base/x")).json()).toEqual({ a: 1 });
    } finally { globalThis.fetch = avant; }
  });
});
