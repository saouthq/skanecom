import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Le rapport mensuel de Google au propriétaire (lib/courriels/rapport-google.ts,
   réglage seo.rapport_mensuel) : les chiffres du mois écoulé, comparés au mois
   d'avant quand il a été relevé, au nom de SkanEcom ; puis le tour qui envoie
   les rapports dus et note chacun. La base, l'adresse du backoffice et l'envoi
   sont simulés (et rendus à la fin) : rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const vraiService = { ...(await import("@/lib/console/service")) };
const vraiesPortes = { ...(await import("@/lib/console/portes")) };
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
type Envoi = Parameters<typeof vraiEnvoi.envoyer>[0];

let rpcs: { nom: string; args: Record<string, unknown> }[] = [];
let repondRpc: (nom: string) => { data: unknown; error: { message: string } | null } = () => ({ data: [], error: null });
let envois: Envoi[] = [];
let resultat: (e: Envoi) => { ok: true } | { ok: false; raison: string } = () => ({ ok: true });
let console_: string | null = "https://app.skanecom.test";

mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({ rpc: async (nom: string, args: Record<string, unknown>) => { rpcs.push({ nom, args }); return repondRpc(nom); } }),
}));
mock.module("@/lib/console/portes", () => ({ ...vraiesPortes, adresseGestion: () => console_ }));
mock.module("@/lib/courriels/envoi", () => ({ ...vraiEnvoi, envoyer: async (e: Envoi) => { envois.push(e); return resultat(e); } }));

const vrais = await import("@/lib/courriels/rapport-google");
const { tourRapportsGoogle } = vrais;
/* Les espaces insécables des nombres français (« 2 400 », « 5,0 % ») deviennent des espaces : le texte se lit tel quel ici. */
const courrielRapportGoogle = (...a: Parameters<typeof vrais.courrielRapportGoogle>) => {
  const c = vrais.courrielRapportGoogle(...a);
  return { ...c, texte: c.texte.replace(/[\u202f\u00a0]/g, " ") };
};
type RapportDu = Parameters<typeof vrais.courrielRapportGoogle>[0];

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@/lib/console/portes", () => vraiesPortes);
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  rpcs = [];
  envois = [];
  repondRpc = () => ({ data: [], error: null });
  resultat = () => ({ ok: true });
  console_ = "https://app.skanecom.test";
});

const chiffres = (s: Partial<RapportDu["chiffres"]> = {}): RapportDu["chiffres"] => ({
  du: "2026-11-01", au: "2026-11-30", jours: 30, clics: 120, apparitions: 2400, position: 7.4, nom_clics: 80, nom_apparitions: 150, nom_position: 1.3, ...s,
});
const rapport = (s: Partial<RapportDu> = {}): RapportDu => ({
  boutique: { id: "b-maymar", slug: "maymar", nom: "Maymar", hote: "maymar.tn" },
  mois: "2026-11-01", suivi_depuis: "2025-08-14", propriete: "sc-domain:maymar.tn", a: ["gerant@maymar.test"],
  chiffres: chiffres(), precedent: chiffres({ du: "2026-10-01", au: "2026-10-31", clics: 100, apparitions: 2400, position: 8.6, nom_position: 1.3 }), ...s,
});

describe("courrielRapportGoogle — le mois écoulé, tel que Google l'a compté", () => {
  test("le sujet, les chiffres comparés au mois d'avant, le bouton vers le détail", () => {
    const c = courrielRapportGoogle(rapport(), "https://app.skanecom.test");
    expect(c.sujet).toBe("Maymar dans Google : novembre 2026");
    for (const ligne of [
      "Voici ce que Google a compté pour Maymar (maymar.tn) en novembre 2026",
      "Les chiffres d'octobre, entre parenthèses, permettent de comparer.",
      "Apparitions dans Google :", "2 400 (stable par rapport à octobre)",
      "Clics vers la boutique :", "120 (+20 % par rapport à octobre)",
      "Taux de clic :", "5,0 % (4,2 % en octobre)",
      "Position moyenne :", "7,4 (1,2 place de mieux qu'en octobre)",
      "Sur le nom « Maymar » :", "Position 1,3 (stable par rapport à octobre)", "150 apparitions, 80 clics",
      "Voir le détail : recherches, pages, indexation : https://app.skanecom.test/gestion/maymar/google",
      "Ces chiffres viennent de Google Search Console, tels quels.",
      "le rapport mensuel de Google est allumé pour Maymar (Réglages → Référencement, où il se coupe)",
    ]) expect(c.texte).toContain(ligne);
    expect(c.html).toContain("Maymar dans Google, novembre 2026");
  });

  test("un mois en baisse, et un taux de clic stable", () => {
    const c = courrielRapportGoogle(rapport({
      chiffres: chiffres({ clics: 50, apparitions: 1000, position: 9.9 }),
      precedent: chiffres({ du: "2026-10-01", clics: 100, apparitions: 2000, position: 8.6, nom_position: 1.0 }),
    }), null);
    expect(c.texte).toContain("1 000 (−50 % par rapport à octobre)");
    expect(c.texte).toContain("5,0 % (stable par rapport à octobre)");
    expect(c.texte).toContain("9,9 (1,3 place de moins bien qu'en octobre)");
    expect(c.texte).toContain("Position 1,3 (0,3 place de moins bien qu'en octobre)");
    expect(c.texte).not.toContain("Voir le détail");
    const d = courrielRapportGoogle(rapport({ mois: "2026-12-01", chiffres: chiffres({ du: "2026-12-01", au: "2026-12-31" }), precedent: chiffres() }), null);
    expect(d.texte).toContain("Les chiffres de novembre, entre parenthèses");
  });

  test("sans mois d'avant relevé : aucune comparaison inventée, et le suivi qui commence se dit", () => {
    const c = courrielRapportGoogle(rapport({ precedent: null, suivi_depuis: "2026-11-12" }), "https://app.skanecom.test");
    expect(c.texte).toContain("du 12 novembre au 30 novembre, depuis le début du suivi");
    expect(c.texte).toContain("Le mois prochain, ces chiffres seront comparés à ceux-ci.");
    expect(c.texte).not.toContain("par rapport à");
    expect(c.texte).toContain("5,0 %\n");
  });

  test("aucune apparition, ni position, ni recherche du nom : on le dit, sans chiffre inventé", () => {
    const c = courrielRapportGoogle(rapport({
      chiffres: chiffres({ clics: 0, apparitions: 0, position: null, nom_clics: null, nom_apparitions: null, nom_position: null }),
      precedent: chiffres({ du: "2026-10-01", clics: 0, apparitions: 0, position: null }),
    }), null);
    expect(c.texte).toContain("aucune apparition, aucun clic");
    expect(c.texte).not.toContain("Position moyenne");
    expect(c.texte).not.toContain("Sur le nom");
    expect(c.texte).toContain("Apparitions dans Google :\n0\n");
  });

  test("une seule apparition sur le nom, un seul clic : au singulier", () => {
    const c = courrielRapportGoogle(rapport({ chiffres: chiffres({ nom_apparitions: 1, nom_clics: 1 }), precedent: null }), null);
    expect(c.texte).toContain("1 apparition, 1 clic");
    const d = courrielRapportGoogle(rapport({ chiffres: chiffres({ nom_apparitions: 2, nom_clics: null }), precedent: null }), null);
    expect(d.texte).toContain("2 apparitions, 0 clic");
  });
});

describe("tourRapportsGoogle — les rapports dus, envoyés et notés", () => {
  test("rien de dû : rien ne part", async () => {
    expect(await tourRapportsGoogle()).toEqual({ faits: 0, echecs: 0, raison: null });
    expect(rpcs).toEqual([{ nom: "search_console_rapports_dus", args: { p_limite: 3 } }]);
    repondRpc = () => ({ data: null, error: null });
    expect(await tourRapportsGoogle()).toEqual({ faits: 0, echecs: 0, raison: null });
  });

  test("à chaque propriétaire, au nom de SkanEcom, compté à SkanEcom ; noté pour le mois", async () => {
    repondRpc = (nom) => (nom === "search_console_rapports_dus" ? { data: [rapport({ a: ["a@maymar.test", "b@maymar.test"] })], error: null } : { data: null, error: null });
    expect(await tourRapportsGoogle()).toEqual({ faits: 1, echecs: 0, raison: null });
    expect(envois.map((e) => [e.a, e.nom, e.boutique, e.nature, e.sujet])).toEqual([
      ["a@maymar.test", "SkanEcom", null, "equipe", "Maymar dans Google : novembre 2026"],
      ["b@maymar.test", "SkanEcom", null, "equipe", "Maymar dans Google : novembre 2026"],
    ]);
    expect(rpcs[1]).toEqual({ nom: "search_console_rapport_noter", args: { p_boutique_id: "b-maymar", p_mois: "2026-11-01", p_envoyes: 2, p_erreur: null } });
  });

  test("un envoi refusé : noté avec sa raison (retenté au tour suivant) ; un autre parti compte", async () => {
    repondRpc = (nom) => (nom === "search_console_rapports_dus" ? { data: [rapport({ a: ["a@maymar.test", "b@maymar.test"] })], error: null } : { data: null, error: null });
    resultat = (e) => (e.a.startsWith("a") ? { ok: false, raison: "adresse refusée" } : { ok: true });
    expect(await tourRapportsGoogle()).toEqual({ faits: 1, echecs: 0, raison: null });
    expect(rpcs[1].args).toMatchObject({ p_envoyes: 1, p_erreur: "adresse refusée" });
  });

  test("tout refusé, ou personne à qui écrire : un échec, et pourquoi", async () => {
    repondRpc = (nom) => (nom === "search_console_rapports_dus" ? { data: [rapport(), rapport({ a: [], boutique: { id: "b2", slug: "dar", nom: "Dar Alia", hote: "dar.tn" } })], error: null } : { data: null, error: null });
    resultat = () => ({ ok: false, raison: "le fournisseur refuse" });
    expect(await tourRapportsGoogle()).toEqual({ faits: 0, echecs: 2, raison: "Le rapport mensuel de Dar Alia n'est pas parti : aucune adresse de propriétaire" });
    expect(rpcs.filter((r) => r.nom === "search_console_rapport_noter").map((r) => r.args.p_erreur)).toEqual(["le fournisseur refuse", "aucune adresse de propriétaire"]);
  });

  test("la liste illisible : un échec dit en clair, sans lever", async () => {
    repondRpc = () => ({ data: null, error: { message: "permission denied" } });
    expect(await tourRapportsGoogle()).toEqual({ faits: 0, echecs: 1, raison: "Les rapports mensuels ne se lisent pas : permission denied" });
  });
});
