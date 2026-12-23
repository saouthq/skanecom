import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* L'accueil côté serveur : onze lectures de la base (public.console_*), une
   seule requête. La base est un faux `fetch` (le client de service est le
   vrai, pointé vers une adresse qui n'existe pas) ; hors requête,
   parRequete exécute simplement la fonction. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SKANFACT_URL", "SKANFACT_ENTREPRISE", "SKANFACT_CLE"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-essai.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-service-de-test";
for (const k of ["SKANFACT_URL", "SKANFACT_ENTREPRISE", "SKANFACT_CLE"]) delete process.env[k];

const { chargeAccueil } = await import("@/lib/console/accueil-serveur");
const { MOT_OUVERTURE } = await import("@/lib/maintenance");
const { GROUPES_INFO_COURT } = await import("@/lib/console/accueil");
import type { LignePilotage } from "@/lib/console/pilotage";

type Appel = { fonction: string; args: Record<string, unknown> };
let appels: Appel[] = [];
let reponses: Record<string, { statut?: number; corps: unknown }> = {};

beforeEach(() => {
  appels = [];
  reponses = {};
  for (const k of ["SKANFACT_URL", "SKANFACT_ENTREPRISE", "SKANFACT_CLE"]) delete process.env[k];
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    const fonction = u.pathname.replace("/rest/v1/rpc/", "");
    appels.push({ fonction, args: JSON.parse(String(init?.body ?? "{}")) });
    const r = reponses[fonction] ?? { corps: null };
    return new Response(JSON.stringify(r.corps), { status: r.statut ?? 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

function ligne(p: Partial<LignePilotage> & { id: string; nom: string }): LignePilotage {
  return {
    slug: p.id, statut: "active", demonstration: false, creee_le: "2026-10-01T09:00:00Z", hote: null,
    marque: { code: null, couleurs: {}, logo_chemin: null, logo_mode: null, logo_ratio: null, monogramme_chemin: null, image: null },
    mise_en_place: { faites: 10, total: 10, prochaine: null },
    commandes: { a_confirmer: 0, attente_depuis: null, semaine: 0, encaisse_semaine: 0 },
    jours: [0, 0, 0, 0, 0, 0, 0], produits: 3, publies: 3, equipe: 1, support: null, facturation: null,
    ...p,
  };
}

const ilYaHeures = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe("chargeAccueil — l'état de la plateforme pour l'accueil et la navigation", () => {
  test("les quatorze lectures partent ensemble, chacune avec l'acteur (sauf le pilotage, les départs, le contact et le RIB)", async () => {
    await chargeAccueil("acteur-1");
    expect(appels.map((a) => a.fonction).sort()).toEqual([
      "console_conditions_etat", "console_departs", "console_envois", "console_erreurs_etat", "console_formules", "console_maintenance",
      "console_pilotage", "console_quotas", "console_rappels", "console_sante", "console_surveillance", "console_vigilances_reportees",
      "contact_skanecom", "paiement_skanecom",
    ]);
    for (const a of appels) {
      if (a.fonction === "console_pilotage" || ["console_departs", "contact_skanecom", "paiement_skanecom"].includes(a.fonction)) expect(a.args.p_acteur).toBeUndefined();
      else expect(a.args.p_acteur).toBe("acteur-1");
    }
  });

  test("des envois, on ne lit qu'une ligne d'échecs (seule la semaine compte)", async () => {
    await chargeAccueil("acteur-1");
    expect(appels.find((a) => a.fonction === "console_envois")!.args).toEqual({ p_acteur: "acteur-1", p_echecs: true, p_limite: 1 });
  });

  test("le pilotage illisible fait échouer l'accueil, avec le message de la base", async () => {
    reponses.console_pilotage = { statut: 400, corps: { code: "42501", message: "accès refusé", details: null, hint: null } };
    await expect(chargeAccueil("acteur-1")).rejects.toThrow("Boutiques illisibles : accès refusé");
  });

  test("une boutique partie se dit effacée une fois ses données parties, et sa date se rappelle avant", async () => {
    const depart = { slug: "x", nom: "X", demonstration: false, fermee_le: ilYaHeures(2400), effacer_avant: "2027-01-01", jours: 3, effacable: true, export_le: null, efface_le: null, fichiers_restent: false };
    reponses.console_pilotage = { statut: 200, corps: [ligne({ id: "a", nom: "A", statut: "fermee" }), ligne({ id: "b", nom: "B", statut: "fermee" })] };
    reponses.console_departs = { statut: 200, corps: [{ ...depart, id: "a" }, { ...depart, id: "b", efface_le: ilYaHeures(1) }] };
    const r = await chargeAccueil("acteur-1");
    expect(r.boutiques.map((b) => b.effacee ?? false)).toEqual([false, true]);
    expect(r.pressants.map((v) => v.cle)).toEqual(["a:depart"]);
  });

  test("une base qui ne rend rien donne un accueil vide, sans planter", async () => {
    const avant = Date.now();
    const r = await chargeAccueil("acteur-1");
    expect(r.boutiques).toEqual([]);
    expect(r.formules).toEqual({ formules: [], droits: [], boutiques: [] });
    expect(r.signaux).toEqual([]);
    expect(r.pressants).toEqual([]);
    expect(r.infos).toEqual([]);
    expect(r.reportes).toEqual([]);
    expect(r.maintenant).toBeGreaterThanOrEqual(avant);
    expect(r.maintenant).toBeLessThanOrEqual(Date.now());
  });

  test("des commandes à confirmer depuis plus d'un jour sont urgentes, et passent devant", async () => {
    reponses.console_pilotage = { corps: [
      ligne({ id: "maymar", nom: "Maymar", commandes: { a_confirmer: 2, attente_depuis: ilYaHeures(30), semaine: 2, encaisse_semaine: 189_000 } }),
      ligne({ id: "dar", nom: "Dar Alia", statut: "en_preparation", mise_en_place: { faites: 3, total: 10, prochaine: null } }),
    ] };
    const r = await chargeAccueil("acteur-1");
    expect(r.boutiques).toHaveLength(2);
    expect(r.pressants.map((v) => v.cle)).toEqual(["maymar:attente"]);
    expect(r.pressants[0].niveau).toBe("urgent");
    expect(r.pressants[0].texte).toStartWith("2 commandes à confirmer");
    expect(r.infos).toEqual([{ type: "preparation", titre: "En préparation", signaux: [r.signaux.find((v) => v.cle === "dar:preparation")!] }]);
  });

  test("les e-mails refusés de la semaine deviennent un signal de la plateforme", async () => {
    reponses.console_envois = { corps: { semaine: { refuses: 3 }, envois: [] } };
    const r = await chargeAccueil("acteur-1");
    expect(r.pressants.map((v) => v.cle)).toEqual(["plateforme:envois"]);
    expect(r.pressants[0].texte).toStartWith("3 e-mails refusés sur 7 jours");
  });

  test("des envois sans semaine comptent zéro refus", async () => {
    reponses.console_envois = { corps: { envois: [] } };
    expect((await chargeAccueil("acteur-1")).signaux).toEqual([]);
  });

  test("un signal reporté se tait jusqu'à sa date : il passe dans « reportés »", async () => {
    reponses.console_pilotage = { corps: [ligne({ id: "maymar", nom: "Maymar", commandes: { a_confirmer: 1, attente_depuis: ilYaHeures(5), semaine: 1, encaisse_semaine: 0 } })] };
    reponses.console_vigilances_reportees = { corps: [{ cle: "maymar:attente", niveau: "attention", jusqua: "2026-12-31", par: "luna" }] };
    const r = await chargeAccueil("acteur-1");
    expect(r.pressants).toEqual([]);
    expect(r.reportes.map((v) => [v.cle, v.jusqua, v.par])).toEqual([["maymar:attente", "2026-12-31", "luna"]]);
  });

  test("des reports ou des erreurs qui ne sont pas des listes sont ignorés", async () => {
    reponses.console_pilotage = { corps: [ligne({ id: "maymar", nom: "Maymar", commandes: { a_confirmer: 1, attente_depuis: ilYaHeures(5), semaine: 1, encaisse_semaine: 0 } })] };
    reponses.console_vigilances_reportees = { corps: { cle: "maymar:attente" } };
    reponses.console_erreurs_etat = { corps: { boutique_id: null } };
    const r = await chargeAccueil("acteur-1");
    expect(r.pressants.map((v) => v.cle)).toEqual(["maymar:attente"]);
    expect(r.reportes).toEqual([]);
  });

  test("SkanFact branché : une boutique cliente ouverte sans client SkanFact est signalée (information)", async () => {
    process.env.SKANFACT_URL = "https://skanfact.essai.invalid";
    process.env.SKANFACT_ENTREPRISE = "skanecom";
    process.env.SKANFACT_CLE = "cle";
    reponses.console_pilotage = { corps: [ligne({ id: "maymar", nom: "Maymar" }), ligne({ id: "demo", nom: "Démo", demonstration: true })] };
    const r = await chargeAccueil("acteur-1");
    expect(r.infos.map((g) => [g.type, g.signaux.map((v) => v.cle)])).toEqual([["sans-client", ["maymar:sans-client"]]]);
  });

  test("SkanFact non branché : rien n'est dit des clients SkanFact", async () => {
    reponses.console_pilotage = { corps: [ligne({ id: "maymar", nom: "Maymar" })] };
    expect((await chargeAccueil("acteur-1")).infos).toEqual([]);
  });

  test("les erreurs de l'application, lues en liste, deviennent un signal", async () => {
    reponses.console_erreurs_etat = { corps: [{ boutique_id: null, erreurs: 1, fois: 4, derniere_le: ilYaHeures(1), surface: "serveur" }] };
    const r = await chargeAccueil("acteur-1");
    expect(r.pressants.map((v) => v.cle)).toEqual(["plateforme:erreurs"]);
  });

  test("toute la plateforme en maintenance : un signal urgent", async () => {
    reponses.console_maintenance = { corps: { plateforme: { message: null, depuis: ilYaHeures(2) }, boutiques: [] } };
    const r = await chargeAccueil("acteur-1");
    expect(compte(r.pressants, "urgent")).toBe(1);
  });

  test("une boutique « ouverte pour son équipe seulement » (information de genre « maintenance ») a son titre de groupe et son résumé court", async () => {
    reponses.console_pilotage = { corps: [ligne({ id: "maymar", nom: "Maymar" }), ligne({ id: "selma", nom: "Selma" })] };
    reponses.console_maintenance = { corps: { plateforme: null, boutiques: [
      { id: "maymar", depuis: ilYaHeures(30), message: MOT_OUVERTURE },
      { id: "selma", depuis: ilYaHeures(50), message: MOT_OUVERTURE },
    ] } };
    const r = await chargeAccueil("acteur-1");
    const groupe = r.infos.find((g) => g.type === "maintenance")!;
    expect(groupe.signaux.map((v) => v.cle)).toEqual(["maymar:maintenance", "selma:maintenance"]);
    // Un titre de groupe comme les autres genres, qui ne porte la durée d'aucune boutique.
    expect(groupe.titre).toBe("Ouvertes pour leur équipe seulement : leurs visiteurs voient « Ouverture prochaine »");
    // Le résumé replié ne dit pas « maintenance » : ce n'est pas une panne.
    expect(GROUPES_INFO_COURT[groupe.type]).toBe("ouvertes pour l'équipe");
  });
});

function compte(liste: { niveau: string }[], niveau: string) {
  return liste.filter((v) => v.niveau === niveau).length;
}
