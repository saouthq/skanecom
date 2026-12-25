import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* La consigne d'une facture et son e-mail relu (console N124) : ce que la route garde quand la base refuse, quand l'e-mail
   ne part pas, et ce qu'elle refuse avant de faire écrire. La session, la boutique, la base et l'envoi sont simulés. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const vraieSession = { ...(await import("@/lib/console/session")) };
const vraiService = { ...(await import("@/lib/console/service")) };
const vraieEquipe = { ...(await import("@/lib/console/equipe-serveur")) };
const vraiDepart = { ...(await import("@/lib/console/depart-serveur")) };

let base: { data: unknown; error: unknown } = { data: null, error: null };
let gardes: Record<string, unknown>[] = [];
let envoi: { partis: string[]; phrase: string } = { partis: [], phrase: "" };
let envoyes = 0;
mock.module("@/lib/console/session", () => ({ ...vraieSession, acces: async () => ({ etat: "ok", user: { id: "u1" }, role: "super_admin" }) }));
mock.module("@/lib/console/service", () => ({ ...vraiService, clientService: () => ({ rpc: async (_: string, a: Record<string, unknown>) => { gardes.push(a); return base; } }) }));
mock.module("@/lib/console/equipe-serveur", () => ({ ...vraieEquipe, boutiqueDe: async () => ({ id: "b1", slug: "khelil", nom: "Khelil" }) }));
mock.module("@/lib/console/depart-serveur", () => ({ ...vraiDepart, ecrireAuxProprietaires: async () => { envoyes += 1; return envoi; } }));
const { POST } = await import("@/app/%5Fconsole/(protegee)/boutiques/[slug]/facturation/consigne/route");
afterAll(() => {
  for (const k of ENV) if (envAvant[k] === undefined) delete process.env[k]; else process.env[k] = envAvant[k];
  mock.module("@/lib/console/session", () => vraieSession);
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/console/equipe-serveur", () => vraieEquipe);
  mock.module("@/lib/console/depart-serveur", () => vraiDepart);
});
beforeEach(() => { base = { data: { courriels: ["patron@khelil.tn"] }, error: null }; gardes = []; envoyes = 0; envoi = { partis: ["patron@khelil.tn"], phrase: "Un e-mail est parti à patron@khelil.tn." }; });

const TEXTE = "Bonjour Mourad,\n\nLa facture FAC-1 : ne la payez pas.";
async function poste(champs: Record<string, string>): Promise<{ chemin: string; ancre: string; p: URLSearchParams }> {
  const r = await POST(new Request("https://console.skanecom.tn/boutiques/khelil/facturation/consigne", {
    method: "POST", headers: { origin: "https://console.skanecom.tn", host: "console.skanecom.tn" }, body: new URLSearchParams({ numero: "FAC-1", ...champs }),
  }), { params: Promise.resolve({ slug: "khelil" }) });
  expect(r.status).toBe(303);
  const u = new URL(r.headers.get("location")!, "https://console.skanecom.tn");
  return { chemin: u.pathname, ancre: u.hash, p: u.searchParams };
}

describe("la consigne et son e-mail, relu avant de partir", () => {
  test("« Relire » n'enregistre rien et n'envoie rien", async () => {
    const r = await poste({ etape: "relire", genre: "ne_pas_payer", mot: "En double." });
    expect(gardes).toEqual([]);
    expect(envoyes).toBe(0);
    expect(r).toMatchObject({ chemin: "/boutiques/khelil/facturation", ancre: "#suivi-FAC-1" });
    expect(Object.fromEntries(r.p)).toEqual({ relire: "FAC-1", genre: "ne_pas_payer", mot: "En double." });
  });

  test("une échéance passée se refuse avant d'écrire le message, pas après", async () => {
    for (const echeance of ["2020-01-31", "", "demain"]) {
      const r = await poste({ etape: "relire", genre: "repoussee", echeance });
      expect(r.p.get("erreur")).toBe("Choisissez la nouvelle échéance, à partir d'aujourd'hui.");
      expect(r.p.get("relire")).toBeNull();
    }
    expect((await poste({ etape: "relire", genre: "repoussee", echeance: "2099-01-31" })).p.get("echeance")).toBe("2099-01-31");
  });

  test("envoyé : la consigne est écrite, l'e-mail part, et la page le dit", async () => {
    const r = await poste({ etape: "envoyer", genre: "ne_pas_payer", mot: "En double.", sujet: "Ne payez pas FAC-1", texte: TEXTE });
    expect(gardes).toEqual([{ p_acteur: "u1", p_boutique_id: "b1", p_numero: "FAC-1", p_genre: "ne_pas_payer", p_echeance: null, p_mot: "En double." }]);
    expect(r.p.get("ok")).toContain("Un e-mail est parti à patron@khelil.tn.");
  });

  test("l'e-mail ne part pas : le message relu revient, et la page sait que la consigne, elle, est écrite", async () => {
    envoi = { partis: [], phrase: "L'e-mail n'est pas parti à patron@khelil.tn : prévenez-les par téléphone." };
    const r = await poste({ etape: "envoyer", genre: "ne_pas_payer", mot: "En double.", sujet: "Ne payez pas FAC-1", texte: TEXTE });
    expect(r.ancre).toBe("#suivi-FAC-1");
    expect(Object.fromEntries(r.p)).toMatchObject({ relire: "FAC-1", sujet: "Ne payez pas FAC-1", texte: TEXTE, enregistree: "1" });
    expect(r.p.get("erreur")).toContain("n'est pas parti");
  });

  test("la base refuse : rien n'est écrit, et le message relu n'est pas perdu", async () => {
    base = { data: null, error: { hint: "facture", message: "Cette facture n'est plus à payer : relisez SkanFact" } };
    const r = await poste({ etape: "envoyer", genre: "ne_pas_payer", mot: "", sujet: "Ne payez pas FAC-1", texte: TEXTE });
    expect(envoyes).toBe(0);
    expect(Object.fromEntries(r.p)).toMatchObject({ relire: "FAC-1", texte: TEXTE, erreur: "Cette facture n'est plus à payer : relisez SkanFact." });
    expect(r.p.get("enregistree")).toBeNull();
  });

  test("« Enregistrer sans écrire » n'écrit à personne", async () => {
    const r = await poste({ etape: "sans", genre: "", mot: "" });
    expect(envoyes).toBe(0);
    expect(r.p.get("ok")).toBe("FAC-1 est à payer, comme prévu. Aucun e-mail n'est parti.");
  });
});
