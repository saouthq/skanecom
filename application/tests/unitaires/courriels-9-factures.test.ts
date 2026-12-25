import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { FactureAEcrire } from "@/lib/courriels/factures";

/* La facture envoyée à son client (bêta, Slim S026) : ce qu'elle porte, le timbre, le lien. La base, le cadre et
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

let donnees: FactureAEcrire | null = null;
let panne: unknown = null;
let ok = true;
let partis: { a: string; sujet: string; texte: string; nature?: string }[] = [];
const demandes: unknown[] = [];

mock.module("@/lib/console/service", () => ({ ...vraiService, clientService: () => ({ rpc: async (nom: string, args: unknown) => { demandes.push([nom, args]); return { data: donnees, error: null }; } }) }));
mock.module("@/lib/boutique", () => ({ ...vraieBoutique, cadre: async (slug: string) => {
  if (panne) throw panne;
  return { boutique: { id: "b", slug, nom: "Dar Ayadi", hote_principal: "dar.tn" }, reglages: {}, whatsapp: null, theme: themeDeLaBoutique({ code: "technique" }) } as unknown as Cadre;
} }));
mock.module("@/lib/courriels/envoi", () => ({ ...vraiEnvoi, envoyer: async (e: { a: string; sujet: string; texte: string }) => { partis.push(e); return ok ? { ok: true } : { ok: false, raison: "x" }; } }));

const { courrielFacture, envoyerFacture } = await import("@/lib/courriels/factures");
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

const JETON = "c".repeat(64);
const d = (o: Partial<FactureAEcrire> = {}): FactureAEcrire => ({
  numero: "FA-2026-0005", genre: "facture", emise_le: "2026-12-24T10:00:00Z", total_millimes: 66_000, ht_millimes: 55_462, timbre_millimes: 0, client: "Leïla Ayari", motif: null, jeton: JETON,
  annulee_par: null, facture: null, commande: "DAR-2026-00138", avoirs: [], jeton_facture: null, nom: "Leïla Ayari", email: "leila@exemple.tn",
  contenu: {
    vendeur: { nom: "Dar Ayadi", raison_sociale: "Dar Ayadi SUARL", adresse: "3 rue de Rome, Tunis", matricule_fiscal: "1234567A" },
    client: { societe: false, nom: "Leïla Ayari", matricule_fiscal: null, adresse: null, telephone: null },
    commande: { numero: "DAR-2026-00138", cree_le: "2026-12-20T10:00:00Z", livree_le: null, sur_place: false, mode_livraison: "domicile" },
    lignes: [{ genre: "article", nom: "Coffret de forets", detail: "19 pièces", quantite: 1, prix_millimes: 59_000, taux: 19, ht: 49_580, ttc: 59_000 }, { genre: "livraison", nom: "Livraison", quantite: 1, taux: 19, ht: 5_882, ttc: 7_000 }],
    taux: [{ taux: 19, ttc: 66_000, ht: 55_462 }],
  },
  boutique: { id: "b", slug: "dar", nom: "Dar Ayadi", ouverte: true }, ...o,
});
const espaces = (x: string) => x.replace(/[\u00a0\u202f]/g, " ");
beforeEach(() => { donnees = null; panne = null; ok = true; partis = []; });

describe("courrielFacture", () => {
  const marque = { ...MARQUE_PLATEFORME, nom: "Dar Ayadi" };
  test("le numéro, les articles, le total et le lien pour l'ouvrir", () => {
    const c = courrielFacture(marque, d(), "https://dar.tn/facture/x");
    const texte = espaces(c.texte);
    expect(c.sujet).toBe("Votre facture FA-2026-0005 — Dar Ayadi");
    expect(texte).toContain("Bonjour Leïla Ayari, voici la facture FA-2026-0005 de votre commande DAR-2026-00138.");
    expect(texte).toContain("1 × Coffret de forets (19 pièces) — 59,000 TND");
    expect(texte).toContain("Total TTC : 66,000 TND");
    expect(texte).not.toContain("Timbre");
    expect(texte).toContain("Ouvrir la facture : https://dar.tn/facture/x");
  });
  test("le timbre se lit, à la charge de la boutique : le client paie le total de sa commande", () => {
    const texte = espaces(courrielFacture(marque, d({ timbre_millimes: 1_000, regles: { timbre: "boutique" } }), null).texte);
    expect(texte).toContain("Timbre fiscal, à notre charge : 1,000 TND\nNet à payer : 66,000 TND");
    expect(texte).not.toContain("Ouvrir la facture");
  });
  test("une société n'a pas de prénom ; sans TVA, « Total » tout court ; un avoir se dit avoir", () => {
    const f = d();
    const texte = espaces(courrielFacture(marque, d({ genre: "avoir", numero: "AV-2026-0001", contenu: { ...f.contenu, client: { ...f.contenu.client, societe: true, nom: "Bâtiplus SARL" }, taux: [{ taux: null, ttc: 66_000, ht: 66_000 }] } }), "https://x").texte);
    expect(texte).toContain("Voici l'avoir AV-2026-0001");
    expect(texte).toContain("\nTotal : 66,000 TND");
    expect(texte).toContain("Ouvrir l'avoir : https://x");
  });
  test("un avoir partiel : la quantité ne se dit pas deux fois", () => {
    const c = courrielFacture(marque, d({ genre: "avoir", numero: "AV-2026-0002", contenu: { ...d().contenu, lignes: [{ genre: "avoir", nom: "3 × Disjoncteur (Gris)", taux: 19, ht: 37_815, ttc: 45_000 }] } }), "https://x");
    expect(espaces(c.texte)).toContain("3 × Disjoncteur (Gris) — 45,000 TND");
    expect(espaces(c.texte)).not.toContain("1 × 3 ×");
    expect(c.html).toContain("3 × Disjoncteur (Gris)</td>");
    expect(c.html).not.toContain("× 1<");
    // Une facture garde les siennes.
    expect(courrielFacture(marque, d(), "https://x").html).toContain("19 pièces · × 1<");
  });
});

describe("envoyerFacture", () => {
  test("à l'adresse tapée, avec son lien", async () => {
    donnees = d();
    expect(await envoyerFacture("b", "FA-2026-0005", "compta@batiplus.test")).toBe("parti");
    expect(partis[0]).toMatchObject({ a: "compta@batiplus.test", nature: "commande" });
    expect(partis[0].texte).toContain(`https://dar.tn/facture/${JETON}`);
    expect(demandes.at(-1)).toEqual(["facture_courriel", { p_boutique_id: "b", p_facture: "FA-2026-0005" }]);
  });
  test("pas d'une boutique encore fermée : le lien ne s'ouvrirait pas", async () => {
    donnees = d({ boutique: { id: "b", slug: "dar", nom: "Dar Ayadi", ouverte: false } });
    expect(await envoyerFacture("b", "FA-2026-0005", "x@y.tn")).toBe("fermee");
    expect(partis).toEqual([]);
  });
  test("introuvable, refusé, en panne : l'écran le dira, jamais d'erreur", async () => {
    expect(await envoyerFacture("b", "FA-2026-0009", "x@y.tn")).toBe("echec");
    donnees = d(); ok = false;
    expect(await envoyerFacture("b", "FA-2026-0005", "x@y.tn")).toBe("echec");
    panne = new Error("cadre illisible");
    expect(await envoyerFacture("b", "FA-2026-0005", "x@y.tn")).toBe("echec");
    panne = "texte";
    expect(await envoyerFacture("b", "FA-2026-0005", "x@y.tn")).toBe("echec");
  });
});
