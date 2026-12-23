import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { ReponsePro } from "@/lib/courriels/compte-pro";

/* La réponse à une demande de compte pro (N033) : par e-mail, par SMS, ou rien, selon ce que la boutique a réglé.
   La base, le cadre et les deux envois sont simulés, et rendus à la fin : rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const vraiService = { ...(await import("@/lib/console/service")) };
const vraieBoutique = { ...(await import("@/lib/boutique")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
const vraiSms = { ...(await import("@/lib/sms/envoi")) };
const { themeDeLaBoutique } = await import("@/lib/theme");
const { MARQUE_PLATEFORME } = await import("@/lib/courriels/messages");

let reponse: ReponsePro | null = null;
let panne: Error | null = null;
let ok = true;
let courriels: { a: string; sujet: string; texte: string }[] = [];
let sms: { a: string; texte: string }[] = [];
const demandes: unknown[] = [];

mock.module("@/lib/console/service", () => ({ ...vraiService, clientService: () => ({ rpc: async (nom: string, args: unknown) => { demandes.push([nom, args]); if (panne) throw panne; return { data: reponse, error: null }; } }) }));
mock.module("@/lib/boutique", () => ({ ...vraieBoutique, cadre: async (slug: string) => ({
  boutique: { id: "b", slug, nom: "Khelil Matériaux", hote_principal: "khelil.tn" }, reglages: {}, whatsapp: null, theme: themeDeLaBoutique({ code: "technique" }) }) as unknown as Cadre }));
mock.module("@/lib/courriels/envoi", () => ({ ...vraiEnvoi, envoyer: async (e: { a: string; sujet: string; texte: string }) => { courriels.push(e); return ok ? { ok: true } : { ok: false, raison: "x" }; } }));
mock.module("@/lib/sms/envoi", () => ({ ...vraiSms, envoyerTexteSms: async (m: { a: string; texte: string }) => { sms.push(m); return ok ? { ok: true } : { ok: false, raison: "x" }; } }));

const { courrielComptePro, repondreComptePro } = await import("@/lib/courriels/compte-pro");
const erreurs = spyOn(console, "error").mockImplementation(() => {});

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/boutique", () => vraieBoutique);
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  mock.module("@/lib/sms/envoi", () => vraiSms);
  erreurs.mockRestore();
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});
const r = (o: Partial<ReponsePro> = {}): ReponsePro => ({ statut: "valide", raison_sociale: "Bâtiplus SARL", motif: null, boutique: { id: "b", slug: "khelil", nom: "Khelil Matériaux" }, email: null, telephone: null, ...o });
beforeEach(() => { reponse = null; panne = null; ok = true; courriels = []; sms = []; });

describe("courrielComptePro", () => {
  test("ouvert : la bonne nouvelle, et le catalogue à ses prix", () => {
    const c = courrielComptePro({ ...MARQUE_PLATEFORME, nom: "Khelil Matériaux" }, r(), "https://khelil.tn");
    expect(c.sujet).toBe("Votre compte professionnel est ouvert — Khelil Matériaux");
    expect(c.texte).toContain("La demande de Bâtiplus SARL est acceptée.");
    expect(c.texte).toContain("https://khelil.tn/catalogue");
  });
  test("ouvert par la boutique, sans demande : ce que c'est, et comment se connecter", () => {
    const c = courrielComptePro({ ...MARQUE_PLATEFORME, nom: "Khelil Matériaux" }, r({ origine: "equipe" }), "https://khelil.tn");
    expect(c.sujet).toBe("Khelil Matériaux vous ouvre un compte professionnel");
    expect(c.texte).toContain("La boutique a ouvert un compte professionnel à Bâtiplus SARL.");
    expect(c.texte).toContain("https://khelil.tn/compte\n");
    expect(c.texte).toContain("parce que Khelil Matériaux vous a ouvert un compte professionnel");
  });
  test("refusé : le motif de la boutique, et sa demande ; sans domaine, pas de bouton", () => {
    const c = courrielComptePro({ ...MARQUE_PLATEFORME, nom: "Khelil Matériaux" }, r({ statut: "refuse", motif: "Réservé au bâtiment" }), null);
    expect(c.texte).toContain("La boutique précise : Réservé au bâtiment");
    expect(c.html).not.toContain("compte#pro");
    expect(courrielComptePro(MARQUE_PLATEFORME, r({ statut: "refuse" }), "https://khelil.tn").texte).toContain("https://khelil.tn/compte#pro");
  });
});

describe("repondreComptePro — par les moyens que la boutique a réglés", () => {
  test("par e-mail et par SMS : les deux partent, et l'écran le dit", async () => {
    reponse = r({ email: "achats@batiplus.test", telephone: "+21620000001" });
    expect(await repondreComptePro("b", "c")).toEqual(["e-mail", "SMS"]);
    expect(demandes.at(-1)).toEqual(["compte_pro_reponse", { p_boutique_id: "b", p_client_id: "c" }]);
    expect(courriels[0].a).toBe("achats@batiplus.test");
    expect(sms[0].texte).toBe("Khelil Matériaux : votre compte professionnel est ouvert. Connectez-vous : vos prix pro s'affichent.");
  });
  test("refusé, par SMS seul : la raison est dans le compte", async () => {
    reponse = r({ statut: "refuse", motif: "x", telephone: "+21620000001" });
    expect(await repondreComptePro("b", "c")).toEqual(["SMS"]);
    expect(courriels).toEqual([]);
    expect(sms[0].texte).toContain("n'est pas acceptée");
  });
  test("rien d'allumé, un envoi qui échoue, une base en panne : rien de parti, et jamais d'erreur", async () => {
    expect(await repondreComptePro("b", "c")).toEqual([]);
    reponse = r();
    expect(await repondreComptePro("b", "c")).toEqual([]);
    ok = false;
    reponse = r({ email: "achats@batiplus.test", telephone: "+21620000001" });
    expect(await repondreComptePro("b", "c")).toEqual([]);
    panne = new Error("base injoignable");
    expect(await repondreComptePro("b", "c")).toEqual([]);
  });
});

test("ouvert par la boutique : le SMS ne parle pas d'une demande", async () => {
  reponse = r({ origine: "equipe", telephone: "+21622333444" });
  expect(await repondreComptePro("b", "c")).toEqual(["SMS"]);
  expect(sms[0].texte).toContain("vous ouvre un compte professionnel");
});
