import { afterAll, afterEach, describe, expect, mock, test } from "bun:test";
import { nomAppareil } from "@/lib/gestion/appareil";

const appels: { nom: string; args: Record<string, unknown> | undefined }[] = [];
let reponses: Record<string, (args?: Record<string, unknown>) => { data?: unknown; error?: { message: string } | null }> = {};
// Une copie : mock.module remplace les exports en place ; le vrai module est rendu à la fin.
const vraiService = { ...(await import("@/lib/console/service")) };
afterAll(() => { mock.module("@/lib/console/service", () => vraiService); });
mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (nom: string, args?: Record<string, unknown>) => { appels.push({ nom, args }); return { data: null, error: null, ...(reponses[nom]?.(args) ?? {}) }; },
  }),
}));
const { clesPlateforme, contenuNotification, tourNotifications } = await import("@/lib/notifications");
const { paireNeuve } = await import("@/lib/push");
const { previensEquipe } = await import("@/lib/prevenir-equipe");

const vraiFetch = globalThis.fetch;
const boutique = { slug: "chez-nadia", nom: "Chez Nadia" };
afterEach(() => { globalThis.fetch = vraiFetch; appels.length = 0; reponses = {}; });

describe("contenuNotification", () => {
  const de = (genre: Parameters<typeof contenuNotification>[0]["genre"], faits: Parameters<typeof contenuNotification>[0]["faits"]) => contenuNotification({ genre, boutique, faits });
  test("une commande : le montant d'abord, et rien de personnel", () => {
    const n = de("commande", { numero: "CHE-2026-00012", total_millimes: 189_000, pieces: 2, gouvernorat: "Sousse", retrait: false });
    expect(n.titre.replace(/\s/g, " ")).toBe("Nouvelle commande : 189,000 TND");
    expect(n.texte).toBe("Chez Nadia · 2 articles · Sousse · CHE-2026-00012");
    expect(n.chemin).toBe("/gestion/chez-nadia/commandes/CHE-2026-00012");
    expect(de("commande", { numero: "CHE-1", pieces: 1, retrait: true, gouvernorat: "Sousse" }).texte).toBe("Chez Nadia · 1 article · à retirer · CHE-1");
  });
  test("chaque autre genre a son titre et sa page", () => {
    expect(de("annulation", { numero: "CHE-1" })).toMatchObject({ titre: "Commande CHE-1 annulée", chemin: "/gestion/chez-nadia/commandes/CHE-1", etiquette: "commande-CHE-1" });
    expect(de("annulation", {}).titre).toBe("Commande  annulée");
    expect(de("contact", { numero: "D-3", sujet: null }).texte).toBe("Chez Nadia · D-3");
    expect(de("sav", { numero: "SAV-1", article: "Robe" })).toMatchObject({ chemin: "/gestion/chez-nadia/sav/SAV-1", texte: "Chez Nadia · Robe · SAV-1" });
    expect(de("devis", { numero: "DEV-1", pieces: 60 }).texte).toBe("Chez Nadia · 60 articles · DEV-1");
    expect(de("devis", {}).texte).toBe("Chez Nadia · 0 article");
    expect(de("compte_pro", { client_id: "c1", societe: "Bâtiplus" })).toMatchObject({ chemin: "/gestion/chez-nadia/clients/c1", texte: "Chez Nadia · Bâtiplus" });
    expect(de("demande", { numero: "CHE-1", sujet: "non_recue" })).toMatchObject({ titre: "Un client n'a pas reçu son colis", chemin: "/gestion/chez-nadia/commandes/CHE-1", texte: "Chez Nadia · Il attend votre réponse · CHE-1", etiquette: "demande-CHE-1" });
    expect(de("demande", {}).titre).toBe("Il attend votre réponse");
    expect(de("essai", {})).toMatchObject({ titre: "C'est branché", etiquette: "essai" });
    expect(de("commande", {}).texte).toBe("Chez Nadia · 0 article");
  });
});

describe("clesPlateforme", () => {
  test("celles gardées, sinon une paire neuve proposée à la base", async () => {
    reponses = { push_cles: () => ({ data: { publique: "P", privee: "S" } }) };
    expect(await clesPlateforme()).toEqual({ publique: "P", privee: "S" });
    reponses = { push_cles: (a) => ({ data: a ? { publique: a.p_publique, privee: a.p_privee } : null }) };
    expect((await clesPlateforme())!.publique.length).toBe(87);
    reponses = {};
    expect(await clesPlateforme()).toBeNull();
  });
});

describe("tourNotifications", () => {
  const appareil = (id: string, fin = "ok") => ({ id, endpoint: `https://fcm.googleapis.com/fcm/send/${fin}`, p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" });
  const due = (id: number, ...appareils: ReturnType<typeof appareil>[]) => ({ id, genre: "commande", boutique, faits: { numero: "CHE-1", total_millimes: 1000, pieces: 1 }, appareils });
  test("rien de dû, une file muette, des clés absentes", async () => {
    reponses = { push_file: () => ({ data: null }) };
    expect(await tourNotifications("b")).toEqual({ partis: 0, essayes: 0, raison: null, erreur: null });
    reponses = { push_file: () => ({ error: { message: "coupée" } }) };
    expect((await tourNotifications()).erreur).toContain("coupée");
    reponses = { push_file: () => ({ data: [due(1, appareil("a"))] }) };
    expect((await tourNotifications()).erreur).toContain("clés");
    reponses = { push_file: () => { throw new Error("réseau"); } };
    expect((await tourNotifications()).erreur).toContain("réseau");
  });
  test("un appareil joint suffit, un disparu s'oublie, un raté se retente", async () => {
    const cles = await paireNeuve();
    globalThis.fetch = (async (u: string) => new Response(null, { status: u.includes("ok") ? 201 : u.includes("disparu") ? 410 : 500 })) as unknown as typeof fetch;
    reponses = { push_cles: () => ({ data: cles }), push_file: () => ({ data: [due(1, appareil("a"), appareil("b", "disparu")), due(2, appareil("c", "rate")), due(3, appareil("d", "disparu"))] }) };
    const r = await tourNotifications("b");
    expect(r).toMatchObject({ partis: 2, essayes: 3, erreur: null });
    expect(r.raison).toBeTruthy();
    expect(appels.filter((x) => x.nom === "push_noter").map((x) => x.args)).toEqual([
      { p_id: 1, p_ok: true, p_disparus: ["b"] }, { p_id: 2, p_ok: false, p_disparus: [] }, { p_id: 3, p_ok: true, p_disparus: ["d"] }]);
  });
  test("en local, le relais reçoit", async () => {
    const [avant, url] = [process.env.COURRIELS_ENVOI, process.env.NEXT_PUBLIC_SUPABASE_URL];
    process.env.COURRIELS_ENVOI = "relais"; process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    const vus: string[] = [];
    globalThis.fetch = (async (u: string) => { vus.push(u); return new Response(null, { status: 201 }); }) as unknown as typeof fetch;
    const cles = await paireNeuve();
    reponses = { push_cles: () => ({ data: cles }), push_file: () => ({ data: [due(1, appareil("a"))] }) };
    expect((await tourNotifications()).raison).toBeNull();
    expect(vus[0]).toStartWith("http://127.0.0.1:54321/push-dev?vers=");
    if (avant === undefined) delete process.env.COURRIELS_ENVOI; else process.env.COURRIELS_ENVOI = avant;
    if (url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  });
});

test("nomAppareil : par son nom courant", () => {
  const cas: [string, string][] = [
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1", "iPhone"], ["Mozilla/5.0 (iPad; CPU OS 18)", "iPad"],
    ["Mozilla/5.0 (Linux; Android 16) Chrome/140.0 Mobile Safari/537.36", "Chrome sur téléphone Android"], ["Mozilla/5.0 (Linux; Android 16) SamsungBrowser/28 Chrome/130", "Samsung Internet sur téléphone Android"],
    ["Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537 Edg/140", "Edge sur Windows"], ["Mozilla/5.0 (Macintosh; Intel Mac OS X) Version/26 Safari/605", "Safari sur Mac"],
    ["Mozilla/5.0 (X11; Linux x86_64) Firefox/140", "Firefox sur Linux"], ["Mozilla/5.0 (X11; CrOS) Chrome/140", "Chrome sur Chromebook"], ["Mozilla/5.0 (Windows) Chrome/1 OPR/1", "Opera sur Windows"], ["autre", "Navigateur"],
  ];
  for (const [agent, nom] of cas) expect(nomAppareil(agent)).toBe(nom);
});

test("previensEquipe : un échec ne gêne personne", async () => {
  let vu = "";
  globalThis.fetch = (async (u: string) => { vu = u; throw new Error("hors ligne"); }) as unknown as typeof fetch;
  previensEquipe();
  await new Promise((r) => setTimeout(r, 5));
  expect(vu).toBe("/compte/prevenir");
});
