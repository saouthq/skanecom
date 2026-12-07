import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* La page d'arrivée du backoffice (réglage backoffice.accueil, un choix :
   « commandes » par défaut, ou « aujourdhui ») — c'est la route d'entrée
   (app/_console/gestion/[slug]/entree) qui la décide, après la connexion ou
   le choix de la boutique. L'accès de l'équipe et la session sont simulés,
   puis rendus à la fin : chaque valeur du réglage est essayée, et ce qui
   passe avant lui (une boutique en préparation, un site vitrine). */

const vraieSession = { ...(await import("@/lib/console/session")) };

type Membre = { boutique_id: string; slug: string; nom: string; statut: string; role: string; support_jusqu_a: null; support_motif: null };
let membre: Membre;
let reglage: { valeur: unknown } | null = null;
let demandes: { actif: boolean; site_vitrine: boolean; total: number } | null = null;
let lu: { table: string; filtres: [string, unknown][] } | null = null;

mock.module("@/lib/console/session", () => ({
  ...vraieSession,
  accesEquipe: async () => ({ etat: "ok", user: { id: "u-1" }, boutiques: [membre] }),
  versConnexion: async () => "/connexion",
  clientSession: async () => ({
    rpc: async (fn: string) => ({ data: fn === "gestion_demandes_etat" ? demandes : null, error: null }),
    from: (table: string) => {
      lu = { table, filtres: [] };
      const requete = {
        select: () => requete,
        eq: (colonne: string, valeur: unknown) => (lu!.filtres.push([colonne, valeur]), requete),
        maybeSingle: async () => ({ data: reglage, error: null }),
      };
      return requete;
    },
  }),
}));

const { NextRequest } = await import("next/server");
const { GET } = await import("@/app/%5Fconsole/gestion/[slug]/entree/route");

afterAll(() => {
  mock.module("@/lib/console/session", () => vraieSession);
});

beforeEach(() => {
  membre = { boutique_id: "b-maymar", slug: "maymar", nom: "Maymar", statut: "active", role: "proprietaire", support_jusqu_a: null, support_motif: null };
  reglage = null;
  demandes = { actif: false, site_vitrine: false, total: 0 };
  lu = null;
});

/** Où l'entrée mène : le chemin de la redirection (303). */
async function arrivee(): Promise<string> {
  const r = await GET(new NextRequest("https://gestion.skanecom.com/gestion/maymar/entree"), { params: Promise.resolve({ slug: "maymar" }) });
  expect(r.status).toBe(303);
  return new URL(r.headers.get("location") ?? "").pathname;
}

describe("backoffice.accueil — la page d'arrivée du backoffice, chaque valeur", () => {
  test("backoffice.accueil absent (défaut « commandes ») : les commandes", async () => {
    expect(await arrivee()).toBe("/gestion/maymar");
    expect(lu).toEqual({ table: "reglages", filtres: [["boutique_id", "b-maymar"], ["cle", "backoffice.accueil"]] });
  });

  test("backoffice.accueil = commandes : les commandes", async () => {
    reglage = { valeur: "commandes" };
    expect(await arrivee()).toBe("/gestion/maymar");
  });

  test("backoffice.accueil = aujourdhui : le travail du jour", async () => {
    reglage = { valeur: "aujourdhui" };
    expect(await arrivee()).toBe("/gestion/maymar/aujourdhui");
  });

  test("une valeur inconnue ne mène nulle part d'inattendu : les commandes", async () => {
    reglage = { valeur: "tableau" };
    expect(await arrivee()).toBe("/gestion/maymar");
  });
});

describe("backoffice.accueil — ce qui passe avant le réglage", () => {
  test("une boutique en préparation arrive sur Aujourd'hui (ses premiers pas), sans lire le réglage", async () => {
    membre.statut = "en_preparation";
    expect(await arrivee()).toBe("/gestion/maymar/aujourdhui");
    expect(lu).toBeNull();
  });

  test("un site vitrine arrive sur ses demandes, même réglé sur « commandes »", async () => {
    reglage = { valeur: "commandes" };
    demandes = { actif: true, site_vitrine: true, total: 0 };
    expect(await arrivee()).toBe("/gestion/maymar/demandes");
  });
});
