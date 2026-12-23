import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Les gestes de l'import (lib/console/import-serveur.ts) : une même suite d'étapes derrière deux portes, le
   backoffice du commerçant et la console. La session, la base et le cache de la vitrine sont simulés. */

import * as sessionModule from "@/lib/console/session";
import * as serviceModule from "@/lib/console/service";
import * as cacheModule from "@/lib/console/vitrine-cache";

// L'adresse de la base, lue au chargement des modules serveur : une adresse d'essai si l'environnement n'en a pas.
const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const avant = ENV.map((k) => process.env[k]);
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-essai";

const vrais = { session: { ...sessionModule }, service: { ...serviceModule }, cache: { ...cacheModule } };
type Appel = { nom: string; args: Record<string, unknown> };
let appels: Appel[] = [];
let reponses: Record<string, { data?: unknown; error?: { code?: string; message?: string; hint?: string } }> = {};
let equipe: unknown = { etat: "anonyme" };
let rafraichies: string[] = [];
const client = { rpc: async (nom: string, args: Record<string, unknown>) => { appels.push({ nom, args }); return { data: null, error: null, ...(reponses[nom] ?? {}) }; } };
mock.module("@/lib/console/session", () => ({ ...vrais.session, accesEquipe: async () => equipe, versConnexion: async () => "/connexion", clientSession: async () => client }));
mock.module("@/lib/console/service", () => ({ ...vrais.service, clientService: () => client }));
mock.module("@/lib/console/vitrine-cache", () => ({ ...vrais.cache, rafraichirVitrine: (s: string) => { rafraichies.push(s); } }));

const { annuler, appliquer, deposer, lisImport, parLaBoutique, parLaConsole, porteConsole, porteGestion, telechargerRefusees, verifier } = await import("@/lib/console/import-serveur");
afterAll(() => {
  mock.module("@/lib/console/session", () => vrais.session);
  mock.module("@/lib/console/service", () => vrais.service);
  mock.module("@/lib/console/vitrine-cache", () => vrais.cache);
  ENV.forEach((k, i) => { if (avant[i] === undefined) delete process.env[k]; else process.env[k] = avant[i]; });
});
beforeEach(() => { appels = []; reponses = {}; rafraichies = []; });

const ID = "11111111-2222-3333-4444-555555555555";
const TABLEAU = [["Réf", "Nom", "PV"], ["A1", "Vis", "4,500"], ["A2", "Clou", "?"]];
const IMPORT = { id: ID, fichier: "caisse.csv", statut: "colonnes", entete: 0, tete: TABLEAU, colonnes: [], options: {}, boutique: { id: "b-1", slug: "khelil", nom: "Khelil" }, contexte: { attributs: [], lieux: [] } };
const formulaire = (champs: Record<string, string | File>) => { const f = new FormData(); for (const [k, v] of Object.entries(champs)) f.set(k, v); return f; };
const fichier = (contenu: BlobPart, nom = "caisse.csv") => formulaire({ fichier: new File([contenu], nom) });
const vue = (r: Response) => { const u = new URL(r.headers.get("location")!, "http://x"); return { chemin: u.pathname, p: Object.fromEntries(u.searchParams) }; };
const porte = () => porteGestion("khelil", "b-1");

describe("les deux portes", () => {
  const passe = (req: Request) => parLaBoutique(req, "khelil", async (p) => new Response(p.base));
  const poste = (origine = "http://gestion.test") => new Request("http://gestion.test/x", { method: "POST", headers: { origin: origine, host: "gestion.test" } });
  test("le backoffice : même origine, équipe de la boutique, double authentification", async () => {
    expect((await passe(poste("http://ailleurs.test"))).status).toBe(403);
    for (const [etat, ou] of [["anonyme", "/connexion"], ["aucune", "/refuse"], ["aal1", "/double-authentification"]]) {
      equipe = { etat };
      expect((await passe(poste())).headers.get("location")).toBe(ou);
    }
    equipe = { etat: "ok", boutiques: [{ slug: "autre", boutique_id: "b-2" }] };
    expect((await passe(poste())).status).toBe(404);
    equipe = { etat: "ok", boutiques: [{ slug: "khelil", boutique_id: "b-1" }] };
    expect(await (await passe(new Request("http://gestion.test/x"))).text()).toBe("/gestion/khelil/produits/importer");
  });
  test("la console : au nom de l'administrateur, sur une boutique qui existe", async () => {
    expect((await parLaConsole("inconnue", "u-1", null, async () => new Response("non"))).headers.get("location")).toBe("/");
    reponses.console_boutique = { data: { boutique: { id: "b-1" } } };
    expect(await (await parLaConsole("khelil", "u-1", "1.2.3.4", async (p) => new Response(p.base))).text()).toBe("/boutiques/khelil/import");
    appels = [];
    const p = porteConsole("khelil", "u-1", "b-1");
    await p.deposer("f", [["a"]], 0); await p.lire(ID); await p.geste("tableau", ID);
    expect(appels.map((a) => a.nom)).toEqual(["console_import_deposer", "console_import", "console_import_tableau"]);
    expect(appels.every((a) => a.args.p_acteur === "u-1")).toBe(true);
  });
});

describe("déposer", () => {
  const erreur = async (f: FormData) => vue(await deposer(await porte(), f)).p.erreur;
  test("rien, trop lourd, illisible, vide, trop long : une phrase chacun, et rien n'est gardé", async () => {
    expect(await erreur(formulaire({}))).toBe("Choisissez un fichier.");
    expect(await erreur(fichier(new Uint8Array(5 * 1024 * 1024 + 1)))).toContain("5 Mo au plus");
    expect(await erreur(fichier(new Uint8Array([0x50, 0x4b, 1, 2, 3, 4])))).toBe("Fichier illisible. Enregistrez-le en .xlsx ou en .csv, puis redéposez-le.");
    expect(await erreur(fichier(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])))).toContain("ancien fichier Excel");
    expect(await erreur(fichier(";;\n;;\n"))).toContain("Ce fichier est vide");
    expect(await erreur(fichier(`Réf;Prix\n${"A;1\n".repeat(5001)}`))).toContain("Découpez-le en plusieurs fichiers");
    expect(appels).toEqual([]);
  });
  test("les cellules telles quelles, la ligne des noms, sans les lignes vides de la fin", async () => {
    reponses.gestion_import_deposer = { data: ID };
    const r = vue(await deposer(await porte(), fichier("Liste\nRéf;Nom;PV\nA1;Vis;4,500\n;;\n;;\n")));
    expect(r.chemin).toBe(`/gestion/khelil/produits/importer/${ID}`);
    expect(appels[0].args).toEqual({ p_boutique_id: "b-1", p_fichier: "caisse.csv", p_tableau: [["Liste"], ["Réf", "Nom", "PV"], ["A1", "Vis", "4,500"]], p_entete: 1 });
    reponses.gestion_import_deposer = { error: { hint: "role" } };
    expect(await erreur(fichier("Réf;PV\nA;1"))).toContain("Seuls le propriétaire");
  });
});

describe("lisImport", () => {
  test("celui de cette boutique, ou rien ; une panne se dit", async () => {
    const p = await porte();
    expect(await lisImport(p, "pas-un-id")).toBeNull();
    reponses.gestion_import = { error: { code: "P0002" } };
    expect(await lisImport(p, ID)).toBeNull();
    reponses.gestion_import = { data: { ...IMPORT, boutique: { slug: "autre" } } };
    expect(await lisImport(p, ID)).toBeNull();
    reponses.gestion_import = { error: { code: "XX000", message: "panne" } };
    await expect(lisImport(p, ID)).rejects.toThrow("panne");
  });
});

describe("vérifier", () => {
  const joue = async (champs: Record<string, string>) => vue(await verifier(await porte(), ID, formulaire(champs)));
  test("un import disparu, ou déjà fait, ne se vérifie plus", async () => {
    reponses.gestion_import = { error: { code: "P0002" } };
    expect((await joue({})).p.erreur).toContain("n'existe plus");
    reponses.gestion_import = { data: { ...IMPORT, statut: "applique" } };
    expect((await joue({})).p).toEqual({});
    expect(appels.map((a) => a.nom)).toEqual(["gestion_import", "gestion_import"]);
  });
  test("les colonnes choisies : chaque ligne lue, envoyée à la base", async () => {
    reponses.gestion_import = { data: IMPORT };
    reponses.gestion_import_tableau = { data: TABLEAU };
    expect((await joue({ entete: "0", "c.0": "reference", "c.1": "produit", "c.2": "prix" })).p).toEqual({});
    const v = appels.at(-1)!;
    expect(v.nom).toBe("gestion_import_verifier");
    expect((v.args.p_lignes as { reference: string; prix_millimes: number | null; erreurs: string[] }[]).map((l) => [l.reference, l.prix_millimes, l.erreurs.length])).toEqual([["A1", 4500, 0], ["A2", null, 1]]);
  });
  test("un choix refusé revient à l'écran tel quel ; de même ce que la base refuse", async () => {
    reponses.gestion_import = { data: IMPORT };
    const r = await joue({ entete: "99", "c.0": "produit", "c.1": "produit" });
    expect(r.p).toMatchObject({ etape: "colonnes", entete: "0", choix: "produit~produit~prix" });
    expect(r.p.erreur).toContain("gardez-en une");
    expect((await joue({})).p.erreur).toContain("n'est plus là");
    reponses.gestion_import_tableau = { data: [TABLEAU[0]] };
    expect((await joue({})).p.erreur).toContain("Aucun article");
    reponses.gestion_import_tableau = { data: TABLEAU };
    reponses.gestion_import_verifier = { error: { code: "57014" } };
    expect((await joue({})).p.erreur).toContain("Découpez-le en deux");
  });
});

describe("importer, annuler, télécharger les refusées", () => {
  test("importer : les choix partent, la vitrine se rafraîchit, le bilan se lit", async () => {
    reponses.gestion_import_appliquer = { data: { produits_nouveaux: 2, etat: "vitrine", refusees: 0 } };
    expect(vue(await appliquer(await porte(), ID, formulaire({ etat: "vitrine" }))).p.ok).toBe("C'est importé : 2 nouveaux articles en vitrine.");
    expect(appels[0].args.p_options).toMatchObject({ etat: "vitrine", rayons: "creer" });
    expect(rafraichies).toEqual(["khelil"]);
    reponses.gestion_import_appliquer = { error: { code: "23514", message: "Vérifiez d'abord le fichier" } };
    expect(vue(await appliquer(await porte(), ID, formulaire({}))).p.erreur).toBe("Vérifiez d'abord le fichier.");
  });
  test("annuler : ce qui est reparti, ou pourquoi rien ne repart", async () => {
    reponses.gestion_import_annuler = { data: { articles_retires: 2, gardes_total: 0 } };
    expect(vue(await annuler(await porte(), ID)).p.ok).toBe("Import annulé : 2 articles retirés.");
    expect(rafraichies).toEqual(["khelil"]);
    reponses.gestion_import_annuler = { error: { code: "23514", message: "Cet import est déjà annulé" } };
    expect(vue(await annuler(await porte(), ID)).p.erreur).toBe("Cet import est déjà annulé.");
  });
  test("les refusées en CSV ; aucune, ou un import d'ailleurs : dit", async () => {
    reponses.gestion_import = { data: IMPORT };
    expect(vue(await telechargerRefusees(await porte(), ID)).p.erreur).toContain("plus de ligne refusée");
    reponses.gestion_import_refus = { data: { fichier: "caisse.csv", entetes: TABLEAU[0], lignes: [{ cellules: TABLEAU[2], motifs: ["Prix illisible"] }] } };
    const r = await telechargerRefusees(await porte(), ID);
    expect(r.headers.get("content-disposition")).toContain("caisse-a-corriger.csv");
    expect(await r.text()).toContain("A2;Clou;?;Prix illisible");
    reponses.gestion_import = { data: null };
    expect((await telechargerRefusees(await porte(), ID)).status).toBe(404);
  });
});
