import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { cleDeCommande, codeGarde, commandeADire, commandePasseeRecente, envoiSansReponse, gardeCode, noteEnvoi } from "@/lib/commande";
import { rangeCommandePassee, retrouveAvantDeDire, retrouveCommande } from "@/lib/commande-retrouvee";
import { ajouteAuPanier } from "@/lib/panier";

/* La page fermée juste après « Confirmer » : le panier restait plein, rien ne disait que la commande était passée,
   et la cliente commandait deux fois (alpha, clients N058). Le navigateur, réduit à ses deux stockages. */
const stockage = () => {
  const d = new Map<string, string>();
  return { getItem: (k: string) => d.get(k) ?? null, setItem: (k: string, v: string) => void d.set(k, String(v)), removeItem: (k: string) => void d.delete(k) };
};
const g = globalThis as unknown as { window?: unknown; document?: unknown; fetch: unknown };
const avant = { window: Object.getOwnPropertyDescriptor(globalThis, "window"), document: Object.getOwnPropertyDescriptor(globalThis, "document"), fetch: g.fetch };
let appareil = stockage();
const ongletNeuf = () => { g.window = Object.assign(new EventTarget(), { localStorage: appareil, sessionStorage: stockage() }); };
const articles = () => (JSON.parse(appareil.getItem("skanecom.panier.maison.v1") ?? '{"lignes":[]}') as { lignes: unknown[] }).lignes.length;
const demandes: unknown[] = [];
const repond = (statut: number, corps: unknown) => { g.fetch = async (_: string, o: { body: string }) => { demandes.push(JSON.parse(o.body)); return Response.json(corps, { status: statut }); }; };

beforeEach(() => {
  appareil = stockage();
  ongletNeuf();
  g.document = { documentElement: { dataset: { boutique: "maison" } } };
  demandes.length = 0;
  ajouteAuPanier({ varianteId: "v1", produitSlug: "blazer", sku: "B-40", libelle: "Blazer · 40", quantite: 1, prixMillimesAjout: 25500 }, 5);
});
afterAll(() => {
  for (const nom of ["window", "document"] as const) {
    if (avant[nom]) Object.defineProperty(globalThis, nom, avant[nom]!);
    else delete g[nom];
  }
  g.fetch = avant.fetch;
});

describe("la réponse est arrivée, la page se ferme avant la page de fin", () => {
  test("le panier est vide, la commande se dit dans un onglet neuf, et une nouvelle commande aura sa propre clé", () => {
    const cle = cleDeCommande("maison", "panier d'Amira");
    noteEnvoi("maison", cle, false);
    gardeCode("maison", "ETE");
    expect(articles()).toBe(1);
    rangeCommandePassee("maison", "CHE-2027-00032", false);
    expect(codeGarde("maison")).toBeNull();
    // La page de fin ne s'est jamais ouverte.
    ongletNeuf();
    expect(articles()).toBe(0);
    expect(commandeADire("maison")).toBe("CHE-2027-00032");
    expect(commandePasseeRecente("maison")).toBe("CHE-2027-00032");
    expect(envoiSansReponse("maison")).toBeNull();
    expect(cleDeCommande("maison", "panier d'Amira")).not.toBe(cle);
  });
  test("un achat express : dit aussi, le panier intact", () => {
    rangeCommandePassee("maison", "CHE-2027-00034", true);
    expect(articles()).toBe(1);
    expect(commandeADire("maison")).toBe("CHE-2027-00034");
    expect(commandePasseeRecente("maison")).toBeNull();
  });
});

describe("la réponse s'est perdue : la clé de l'envoi retrouve la commande", () => {
  const envoie = (express = false) => noteEnvoi("maison", `cmd-${"0123456789abcdef".repeat(2)}`, express);
  test("passée : rangée comme si la réponse était arrivée", async () => {
    envoie();
    repond(200, { ok: true, numero: "CHE-2027-00032" });
    expect(await retrouveCommande("maison")).toEqual({ numero: "CHE-2027-00032" });
    expect(demandes).toEqual([{ cle: `cmd-${"0123456789abcdef".repeat(2)}`, express: false }]);
    expect([articles(), commandeADire("maison"), envoiSansReponse("maison")]).toEqual([0, "CHE-2027-00032", null]);
  });
  test("express : le panier ne bouge pas", async () => {
    envoie(true);
    repond(200, { ok: true, numero: "CHE-2027-00032" });
    await retrouveCommande("maison");
    expect(articles()).toBe(1);
  });
  test("rien d'envoyé, rien de passé, serveur muet ou réseau coupé : le panier reste, l'envoi se cherchera encore", async () => {
    expect(await retrouveCommande("maison")).toBe("rien");
    envoie();
    repond(200, { ok: false });
    expect(await retrouveCommande("maison")).toBe("rien");
    repond(503, {});
    expect(await retrouveCommande("maison")).toBe("injoignable");
    g.fetch = async () => { throw new Error("coupé"); };
    expect(await retrouveCommande("maison")).toBe("injoignable");
    expect([articles(), envoiSansReponse("maison") !== null]).toEqual([1, true]);
  });
  test("la boutique a fermé avant qu'elle réessaie : jamais « Rien n'a été commandé » sans l'avoir vérifié", async () => {
    const phrase = "Maison ne prend plus de commandes. Rien n'a été commandé.";
    // Aucun envoi resté sans réponse : la phrase est vraie, on ne demande rien.
    expect(await retrouveAvantDeDire("maison", phrase)).toEqual({ phrase });
    envoie();
    repond(200, { ok: false });
    expect(await retrouveAvantDeDire("maison", phrase)).toEqual({ phrase });
    repond(503, {});
    const doute = await retrouveAvantDeDire("maison", phrase);
    expect("phrase" in doute && doute.phrase).toContain("Votre premier envoi est peut-être arrivé");
    expect(JSON.stringify(doute)).not.toContain("Rien n'a été commandé");
    repond(200, { ok: true, numero: "CHE-2027-00032" });
    expect(await retrouveAvantDeDire("maison", phrase)).toEqual({ numero: "CHE-2027-00032" });
  });
});
