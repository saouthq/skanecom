import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { DevisAEcrire } from "@/lib/courriels/devis";

/* Le devis envoyé à son client (N029, N044) : la liste, les prix, le lien et sa date. La base, le cadre et
   l'envoi sont simulés, et rendus à la fin : rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const vraiService = { ...(await import("@/lib/console/service")) };
const vraieBoutique = { ...(await import("@/lib/boutique")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
const { themeDeLaBoutique } = await import("@/lib/theme");
const { MARQUE_PLATEFORME } = await import("@/lib/courriels/messages");

let donnees: DevisAEcrire | null = null;
let panne: unknown = null;
let ok = true;
let partis: { a: string; sujet: string; texte: string; nature?: string }[] = [];
const demandes: unknown[] = [];

mock.module("@/lib/console/service", () => ({ ...vraiService, clientService: () => ({ rpc: async (nom: string, args: unknown) => { demandes.push([nom, args]); return { data: donnees, error: null }; } }) }));
mock.module("@/lib/boutique", () => ({ ...vraieBoutique, cadre: async (slug: string) => {
  if (panne) throw panne;
  return { boutique: { id: "b", slug, nom: "Khelil Matériaux", hote_principal: "khelil.tn" }, reglages: {}, whatsapp: null, theme: themeDeLaBoutique({ code: "technique" }) } as unknown as Cadre;
} }));
mock.module("@/lib/courriels/envoi", () => ({ ...vraiEnvoi, envoyer: async (e: { a: string; sujet: string; texte: string }) => { partis.push(e); return ok ? { ok: true } : { ok: false, raison: "x" }; } }));

const { courrielDevis, envoyerDevis } = await import("@/lib/courriels/devis");
const erreurs = spyOn(console, "error").mockImplementation(() => {});

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/boutique", () => vraieBoutique);
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  erreurs.mockRestore();
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

const JETON = "a".repeat(64);
const d = (o: Partial<DevisAEcrire> = {}): DevisAEcrire => ({
  numero: "DEV-00001", jeton: JETON, valide_jusqu_au: "2027-01-07", note: "10 en stock à Sfax.\n\nLes 50 autres arrivent en janvier.", articles_millimes: 3_330_000, frais_millimes: 60_000,
  nom: "Walid Hamdi", raison_sociale: "Bâtiplus SARL", telephone: "+21622333444", email: "achats@batiplus.test",
  lignes: [{ nom: "Gaine 25 mm", detail: "Couronne 100 m", quantite: 60, prix_millimes: 55_500 }, { nom: "Pince", detail: null, quantite: 1, prix_millimes: 1_000 }],
  boutique: { id: "b", slug: "khelil", nom: "Khelil Matériaux", ouverte: true }, ...o,
});
const espaces = (x: string) => x.replace(/[\u00a0\u202f]/g, " ");
beforeEach(() => { donnees = null; panne = null; ok = true; partis = []; });

describe("courrielDevis", () => {
  const marque = { ...MARQUE_PLATEFORME, nom: "Khelil Matériaux" };
  test("le total, la date de fin, la liste, le mot, et le lien pour répondre sans compte (N044)", () => {
    const c = courrielDevis(marque, d(), "https://khelil.tn/devis/x");
    const texte = espaces(c.texte);
    expect(c.sujet).toBe("Votre devis DEV-00001 — Khelil Matériaux");
    expect(espaces(c.html)).toContain("3 390,000 TND, valable jusqu&#39;au 7 janvier 2027.");
    expect(texte).toContain("Bonjour Walid Hamdi, voici les prix de votre liste.");
    expect(texte).toContain("60 × Gaine 25 mm (Couronne 100 m · 55,500 TND l'unité) — 3 330,000 TND");
    expect(texte).toContain("1 × Pince — 1,000 TND");
    expect(texte).toContain("Livraison : 60,000 TND\nTotal TTC : 3 390,000 TND");
    expect(texte).toContain("Le mot de la boutique :\n10 en stock à Sfax.\nLes 50 autres arrivent en janvier.");
    expect(texte).toContain("https://khelil.tn/devis/x");
    expect(texte).toContain("Ces prix valent jusqu'au 7 janvier 2027");
  });
  test("sans nom, sans mot, sans lien ; la livraison offerte ou selon la région", () => {
    const c = courrielDevis(marque, d({ nom: null, note: null, frais_millimes: 0 }), null);
    expect(c.texte).toContain("Voici les prix de votre liste.");
    expect(c.texte).toContain("Livraison : Offerte");
    expect(c.texte).not.toContain("Lire le devis");
    expect(courrielDevis(marque, d({ frais_millimes: null }), null).texte).toContain("Livraison : Selon le gouvernorat\nTotal TTC, hors livraison");
  });
});

describe("envoyerDevis", () => {
  test("à l'adresse du client, avec son lien", async () => {
    donnees = d();
    expect(await envoyerDevis("b", "DEV-00001")).toEqual({ envoi: "parti", email: "achats@batiplus.test" });
    expect(partis[0]).toMatchObject({ a: "achats@batiplus.test", nature: "commande" });
    expect(partis[0].texte).toContain(`https://khelil.tn/devis/${JETON}`);
    expect(demandes.at(-1)).toEqual(["devis_courriel", { p_boutique_id: "b", p_numero: "DEV-00001" }]);
  });
  test("rien ne part sans adresse, ni d'une boutique pas encore ouverte : l'écran le dira", async () => {
    donnees = d({ email: null });
    expect(await envoyerDevis("b", "DEV-00001")).toEqual({ envoi: "sans_adresse", email: null });
    donnees = d({ boutique: { id: "b", slug: "khelil", nom: "Khelil", ouverte: false } });
    expect(await envoyerDevis("b", "DEV-00001")).toEqual({ envoi: "fermee", email: null });
    donnees = null;
    expect((await envoyerDevis("b", "DEV-00001")).envoi).toBe("sans_adresse");
    expect(partis).toEqual([]);
  });
  test("un envoi refusé, une panne : le devis reste prêt, jamais d'erreur", async () => {
    donnees = d(); ok = false;
    expect(await envoyerDevis("b", "DEV-00001")).toEqual({ envoi: "echec", email: "achats@batiplus.test" });
    panne = new Error("cadre illisible");
    expect((await envoyerDevis("b", "DEV-00001")).envoi).toBe("echec");
    panne = "texte";
    expect((await envoyerDevis("b", "DEV-00001")).envoi).toBe("echec");
  });
});
