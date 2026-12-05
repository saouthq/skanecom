import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* L'envoi : un seul point de sortie, un fournisseur choisi par le secret
   COURRIELS_ENVOI (« resend:<clé>:<adresse> », « brevo:… », « apercu »,
   « relais »). Les réglages de la boutique (nom affiché, réponses, son
   domaine d'envoi) ; le repli sur l'adresse de la plateforme quand le
   fournisseur refuse le domaine de la boutique ; le journal, qui ne bloque
   jamais. Puis le lot d'une lettre (cent e-mails par appel chez Resend).
   Le réseau est un faux `fetch`, la base un faux client de service : rien ne sort. */

const ENV = ["COURRIELS_ENVOI", "COURRIELS_COPIE_APERCU", "NEXT_PUBLIC_SUPABASE_URL"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;

const vraiService = { ...(await import("@/lib/console/service")) };

type Rpc = { nom: string; args: Record<string, unknown> };
type Expediteur = { nom: string | null; reponse_a: string | null; adresse: string | null; reponse_plateforme: string | null } | null;
let rpcs: Rpc[] = [];
let expediteur: Expediteur = null;
let repondRpc: (nom: string, args: Record<string, unknown>) => { data: unknown; error: { message: string } | null } = (nom) =>
  ({ data: nom === "courriels_expediteur" ? expediteur : null, error: null });

mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({
    rpc: async (nom: string, args: Record<string, unknown>) => {
      rpcs.push({ nom, args });
      return repondRpc(nom, args);
    },
  }),
}));

type Appel = { url: string; methode: string; entetes: Record<string, string>; corps: unknown };
let appels: Appel[] = [];
let repondre: (a: Appel, rang: number) => Response | Promise<Response> = () => new Response("{}", { status: 200 });
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const a: Appel = {
    url: String(url),
    methode: init?.method ?? "GET",
    entetes: Object.fromEntries(new Headers(init?.headers).entries()),
    corps: init?.body ? JSON.parse(String(init.body)) : null,
  };
  appels.push(a);
  return repondre(a, appels.length);
}) as typeof fetch;

const { envoyer, envoyerLot, lireEnvoi } = await import("@/lib/courriels/envoi");
type Envoi = Parameters<typeof envoyer>[0];

afterAll(() => {
  mock.module("@/lib/console/service", () => vraiService);
  globalThis.fetch = fetchAvant;
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  rpcs = [];
  expediteur = null;
  repondRpc = (nom) => ({ data: nom === "courriels_expediteur" ? expediteur : null, error: null });
  appels = [];
  repondre = () => new Response("{}", { status: 200 });
  process.env.COURRIELS_ENVOI = "resend:re_test:bonjour@skanecom.tn";
  delete process.env.COURRIELS_COPIE_APERCU;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-essai.invalid";
});

const envoi = (p: Partial<Envoi> = {}): Envoi => ({
  a: "amel@exemple.tn", nom: "Maymar", sujet: "Commande CMD-2026-00042 reçue — Maymar", html: "<p>Merci</p>", texte: "Merci", ...p,
});
const boutiqueReglee: Expediteur = { nom: "Maymar Bagages", reponse_a: "contact@maymar.tn", adresse: "commandes@maymar.tn", reponse_plateforme: "support@skanecom.tn" };
const journal = () => rpcs.find((r) => r.nom === "console_noter_envoi")?.args;

describe("lireEnvoi — le secret COURRIELS_ENVOI", () => {
  test("« resend:re_123:bonjour@maymar.tn » : le fournisseur, sa clé, l'adresse d'expédition", () => {
    expect(lireEnvoi("resend:re_123:bonjour@maymar.tn")).toEqual({ fournisseur: "resend", cle: "re_123", expediteur: "bonjour@maymar.tn" });
  });
  test("« apercu » seul : ni clé ni adresse ; les espaces autour tombent", () => {
    expect(lireEnvoi("  apercu  ")).toEqual({ fournisseur: "apercu", cle: "", expediteur: "" });
  });
  test("vide : tout est vide", () => {
    expect(lireEnvoi("")).toEqual({ fournisseur: "", cle: "", expediteur: "" });
  });
  test("une adresse qui contient « : » est gardée entière", () => {
    expect(lireEnvoi("brevo:cle:Maymar <bonjour@maymar.tn>:x")).toEqual({ fournisseur: "brevo", cle: "cle", expediteur: "Maymar <bonjour@maymar.tn>:x" });
  });
  test("une clé vide entre deux deux-points (le relais local)", () => {
    expect(lireEnvoi("relais::")).toEqual({ fournisseur: "relais", cle: "", expediteur: "" });
  });
});

describe("envoyer — Resend", () => {
  test("au nom de SkanEcom : depuis l'adresse de la plateforme, les réponses à celle réglée pour la plateforme", async () => {
    expediteur = boutiqueReglee;
    const r = await envoyer(envoi({ nom: "SkanEcom" }));
    expect(r).toEqual({ ok: true });
    expect(rpcs[0]).toEqual({ nom: "courriels_expediteur", args: { p_boutique_id: null } });
    expect(appels).toHaveLength(1);
    expect(appels[0].url).toBe("https://api.resend.com/emails");
    expect(appels[0].methode).toBe("POST");
    expect(appels[0].entetes.authorization).toBe("Bearer re_test");
    expect(appels[0].corps).toEqual({
      from: '"SkanEcom" <bonjour@skanecom.tn>', to: ["amel@exemple.tn"], subject: "Commande CMD-2026-00042 reçue — Maymar",
      html: "<p>Merci</p>", text: "Merci", reply_to: "support@skanecom.tn",
    });
  });
  test("pour une boutique : son nom affiché, son domaine d'envoi, ses réponses", async () => {
    expediteur = boutiqueReglee;
    await envoyer(envoi({ boutique: "id-maymar", nature: "commande" }));
    expect(rpcs[0].args).toEqual({ p_boutique_id: "id-maymar" });
    expect(appels[0].corps).toMatchObject({ from: '"Maymar Bagages" <commandes@maymar.tn>', reply_to: "contact@maymar.tn" });
  });
  test("une boutique sans réglage : le nom de l'envoi, l'adresse de la plateforme, pas d'adresse de réponse", async () => {
    expediteur = { nom: null, reponse_a: null, adresse: null, reponse_plateforme: "support@skanecom.tn" };
    await envoyer(envoi({ boutique: "id-maymar" }));
    expect(appels[0].corps).toEqual({
      from: '"Maymar" <bonjour@skanecom.tn>', to: ["amel@exemple.tn"], subject: "Commande CMD-2026-00042 reçue — Maymar", html: "<p>Merci</p>", text: "Merci",
    });
  });
  test("le nom affiché ne peut pas casser l'en-tête From (guillemets, retours à la ligne retirés)", async () => {
    await envoyer(envoi({ nom: 'Dar "Alia"\r\nBcc: pirate@x.tn\\' }));
    expect((appels[0].corps as { from: string }).from).toBe('"Dar AliaBcc: pirate@x.tn" <bonjour@skanecom.tn>');
  });
  test("une lettre porte le lien de désinscription en en-tête List-Unsubscribe", async () => {
    await envoyer(envoi({ desinscription: "https://maymar.tn/lettre?j=abc&a=desinscrire" }));
    expect((appels[0].corps as { headers: unknown }).headers).toEqual({ "List-Unsubscribe": "<https://maymar.tn/lettre?j=abc&a=desinscrire>" });
  });
  test("le domaine de la boutique refusé : l'e-mail repart de l'adresse de la plateforme, la raison est notée", async () => {
    expediteur = boutiqueReglee;
    repondre = (a) => new Response("{}", { status: (a.corps as { from: string }).from.includes("maymar.tn") ? 403 : 200 });
    const r = await envoyer(envoi({ boutique: "id-maymar" }));
    expect(r).toEqual({ ok: true, note: "commandes@maymar.tn refusé (Resend : HTTP 403) : reparti de la plateforme" });
    expect(appels.map((a) => (a.corps as { from: string }).from)).toEqual(['"Maymar Bagages" <commandes@maymar.tn>', '"Maymar Bagages" <bonjour@skanecom.tn>']);
    expect(journal()).toMatchObject({ p_ok: true, p_raison: r.ok ? r.note : null, p_expediteur: "Maymar Bagages" });
  });
  test("refusé des deux adresses : la raison du dernier essai", async () => {
    expediteur = boutiqueReglee;
    repondre = (_a, rang) => new Response("{}", { status: rang === 1 ? 403 : 500 });
    expect(await envoyer(envoi({ boutique: "id-maymar" }))).toEqual({ ok: false, raison: "Resend : HTTP 500" });
    expect(appels).toHaveLength(2);
    expect(journal()).toMatchObject({ p_ok: false, p_raison: "Resend : HTTP 500" });
  });
  test("refusé depuis la plateforme (pas de domaine de boutique) : pas de second essai", async () => {
    repondre = () => new Response("{}", { status: 422 });
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Resend : HTTP 422" });
    expect(appels).toHaveLength(1);
  });
  test("sans clé, ou sans adresse d'expédition : rien ne part, la forme attendue est dite", async () => {
    for (const valeur of ["resend::bonjour@skanecom.tn", "resend:re_test:", "resend"]) {
      process.env.COURRIELS_ENVOI = valeur;
      expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Resend : COURRIELS_ENVOI attend « resend:<clé>:<adresse> »" });
    }
    expect(appels).toHaveLength(0);
  });
  test("sans adresse de plateforme, le domaine de la boutique suffit", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_test:";
    expediteur = boutiqueReglee;
    expect(await envoyer(envoi({ boutique: "id-maymar" }))).toEqual({ ok: true });
    expect((appels[0].corps as { from: string }).from).toBe('"Maymar Bagages" <commandes@maymar.tn>');
  });
  test("le réseau coupé : « Envoi impossible : … », sans lever", async () => {
    repondre = () => { throw new Error("réseau coupé"); };
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Envoi impossible : réseau coupé" });
    repondre = () => { throw "délai dépassé"; };
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Envoi impossible : délai dépassé" });
  });
});

describe("envoyer — Brevo", () => {
  beforeEach(() => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
  });
  test("l'API smtp/email : l'expéditeur, le destinataire, le HTML et le texte, les réponses, la désinscription", async () => {
    expediteur = boutiqueReglee;
    expect(await envoyer(envoi({ boutique: "id-maymar", desinscription: "https://maymar.tn/lettre?j=1" }))).toEqual({ ok: true });
    expect(appels[0].url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(appels[0].entetes["api-key"]).toBe("xkeysib-1");
    expect(appels[0].corps).toEqual({
      sender: { name: "Maymar Bagages", email: "commandes@maymar.tn" }, to: [{ email: "amel@exemple.tn" }],
      subject: "Commande CMD-2026-00042 reçue — Maymar", htmlContent: "<p>Merci</p>", textContent: "Merci",
      replyTo: { email: "contact@maymar.tn" }, headers: { "List-Unsubscribe": "<https://maymar.tn/lettre?j=1>" },
    });
  });
  test("sans adresse de réponse ni désinscription : ces champs n'existent pas", async () => {
    await envoyer(envoi());
    expect(Object.keys(appels[0].corps as object).sort()).toEqual(["htmlContent", "sender", "subject", "textContent", "to"]);
  });
  test("un refus de Brevo : « Brevo : HTTP 400 »", async () => {
    repondre = () => new Response("{}", { status: 400 });
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Brevo : HTTP 400" });
  });
  test("sans clé : la forme attendue est dite", async () => {
    process.env.COURRIELS_ENVOI = "brevo";
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Brevo : COURRIELS_ENVOI attend « brevo:<clé>:<adresse> »" });
  });
});

describe("envoyer — l'aperçu en ligne et le relais local", () => {
  test("l'aperçu n'envoie rien : l'e-mail rendu est gardé en base, avec son code", async () => {
    process.env.COURRIELS_ENVOI = "apercu";
    expect(await envoyer(envoi({ code: "482913", nature: "code" }))).toEqual({ ok: true });
    expect(appels).toHaveLength(0);
    expect(rpcs.find((r) => r.nom === "console_noter_courriel_apercu")?.args).toEqual({
      p_destinataire: "amel@exemple.tn", p_code: "482913", p_expediteur: "Maymar", p_sujet: "Commande CMD-2026-00042 reçue — Maymar", p_html: "<p>Merci</p>", p_texte: "Merci",
    });
    expect(journal()).toMatchObject({ p_fournisseur: "apercu", p_ok: true, p_nature: "code" });
  });
  test("l'aperçu sans code : un code vide ; une erreur de la base est dite", async () => {
    process.env.COURRIELS_ENVOI = "apercu";
    repondRpc = (nom) => ({ data: null, error: nom === "console_noter_courriel_apercu" ? { message: "table pleine" } : null });
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Aperçu : table pleine" });
    expect(rpcs.find((r) => r.nom === "console_noter_courriel_apercu")?.args.p_code).toBe("");
  });
  test("le relais local : l'e-mail prêt, posté à l'adresse de la base (barres finales retirées)", async () => {
    process.env.COURRIELS_ENVOI = "relais";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-essai.invalid//";
    expediteur = boutiqueReglee;
    expect(await envoyer(envoi({ boutique: "id-maymar" }))).toEqual({ ok: true });
    expect(appels[0].url).toBe("http://base-essai.invalid/email-dev/rendu");
    expect(appels[0].corps).toMatchObject({ a: "amel@exemple.tn", nom: "Maymar Bagages", de: "commandes@maymar.tn", reponse_a: "contact@maymar.tn" });
  });
  test("le relais sans adresse de base : il le dit", async () => {
    process.env.COURRIELS_ENVOI = "relais";
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Relais : NEXT_PUBLIC_SUPABASE_URL attendue" });
  });
  test("le relais qui refuse : « Relais : HTTP 502 »", async () => {
    process.env.COURRIELS_ENVOI = "relais";
    repondre = () => new Response("", { status: 502 });
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Relais : HTTP 502" });
  });
  test("aucun fournisseur, ou un fournisseur inconnu : rien ne part, le journal dit « aucun » ou le nom lu", async () => {
    process.env.COURRIELS_ENVOI = "";
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Aucun expéditeur d'e-mails configuré (COURRIELS_ENVOI)" });
    expect(journal()?.p_fournisseur).toBe("aucun");
    rpcs = [];
    process.env.COURRIELS_ENVOI = "smtp:cle:bonjour@skanecom.tn";
    expect(await envoyer(envoi())).toEqual({ ok: false, raison: "Aucun expéditeur d'e-mails configuré (COURRIELS_ENVOI)" });
    expect(journal()?.p_fournisseur).toBe("smtp");
    expect(appels).toHaveLength(0);
  });
});

describe("envoyer — le journal et la copie de l'aperçu ne bloquent jamais", () => {
  test("le journal note l'envoi : canal, destinataire, expéditeur, sujet, fournisseur, résultat, boutique, nature", async () => {
    expediteur = boutiqueReglee;
    await envoyer(envoi({ boutique: "id-maymar", nature: "commande" }));
    expect(journal()).toEqual({
      p_canal: "email", p_destinataire: "amel@exemple.tn", p_expediteur: "Maymar Bagages <commandes@maymar.tn>",
      p_sujet: "Commande CMD-2026-00042 reçue — Maymar", p_fournisseur: "resend", p_ok: true, p_raison: null,
      p_boutique_id: "id-maymar", p_nature: "commande",
    });
  });
  test("sans domaine de boutique, l'expéditeur noté est le nom seul", async () => {
    await envoyer(envoi());
    expect(journal()).toMatchObject({ p_expediteur: "Maymar", p_boutique_id: null, p_nature: null });
  });
  test("un journal qui lève n'empêche pas l'e-mail", async () => {
    repondRpc = (nom) => {
      if (nom === "console_noter_envoi") throw new Error("base indisponible");
      return { data: null, error: null };
    };
    expect(await envoyer(envoi())).toEqual({ ok: true });
  });
  test("des réglages illisibles (la lecture lève) : l'e-mail part comme avant", async () => {
    repondRpc = (nom) => {
      if (nom === "courriels_expediteur") throw new Error("base indisponible");
      return { data: null, error: null };
    };
    expect(await envoyer(envoi({ boutique: "id-maymar" }))).toEqual({ ok: true });
    expect((appels[0].corps as { from: string }).from).toBe('"Maymar" <bonjour@skanecom.tn>');
  });
  test("COURRIELS_COPIE_APERCU=1 avec un vrai fournisseur : une copie est gardée pour la console", async () => {
    process.env.COURRIELS_COPIE_APERCU = "1";
    expediteur = boutiqueReglee;
    await envoyer(envoi({ boutique: "id-maymar", code: "482913" }));
    expect(rpcs.filter((r) => r.nom === "console_noter_courriel_apercu").map((r) => r.args)).toEqual([{
      p_destinataire: "amel@exemple.tn", p_code: "482913", p_expediteur: "Maymar Bagages", p_sujet: "Commande CMD-2026-00042 reçue — Maymar", p_html: "<p>Merci</p>", p_texte: "Merci",
    }]);
  });
  test("la copie ne se fait pas sans le réglage, ni en double avec le fournisseur « apercu »", async () => {
    await envoyer(envoi());
    expect(rpcs.filter((r) => r.nom === "console_noter_courriel_apercu")).toHaveLength(0);
    process.env.COURRIELS_COPIE_APERCU = "1";
    process.env.COURRIELS_ENVOI = "apercu";
    await envoyer(envoi());
    expect(rpcs.filter((r) => r.nom === "console_noter_courriel_apercu")).toHaveLength(1);
  });
  test("une copie qui lève n'empêche rien", async () => {
    process.env.COURRIELS_COPIE_APERCU = "1";
    repondRpc = (nom) => {
      if (nom === "console_noter_courriel_apercu") throw new Error("base indisponible");
      return { data: null, error: null };
    };
    expect(await envoyer(envoi())).toEqual({ ok: true });
  });
});

const lot = (n: number) => Array.from({ length: n }, (_, i) => envoi({
  a: `inscrit${i + 1}@exemple.tn`, sujet: "Les soldes d'hiver", nature: "lettre", boutique: "id-maymar",
  desinscription: `https://maymar.tn/lettre?j=jeton-${i + 1}&a=desinscrire`,
}));
const lettreReglee: Expediteur = { nom: null, reponse_a: "contact@maymar.tn", adresse: "lettre@maymar.tn", reponse_plateforme: null };

describe("envoyerLot — la lettre, chez Resend : un appel pour tout le lot", () => {
  test("un lot vide : rien ne part", async () => {
    expect(await envoyerLot("id-maymar", [])).toEqual({ resultats: [], expediteur: "", fournisseur: "resend", lot: false });
    expect(appels).toHaveLength(0);
    process.env.COURRIELS_ENVOI = "";
    expect((await envoyerLot("id-maymar", [])).fournisseur).toBe("aucun");
  });
  test("les réglages de la boutique sont lus une fois ; le lot part en un appel à /emails/batch", async () => {
    expediteur = lettreReglee;
    const r = await envoyerLot("id-maymar", lot(3));
    expect(rpcs.filter((x) => x.nom === "courriels_expediteur")).toEqual([{ nom: "courriels_expediteur", args: { p_boutique_id: "id-maymar" } }]);
    expect(appels).toHaveLength(1);
    expect(appels[0].url).toBe("https://api.resend.com/emails/batch");
    const corps = appels[0].corps as Record<string, unknown>[];
    expect(corps).toHaveLength(3);
    expect(corps[0]).toEqual({
      from: '"Maymar" <lettre@maymar.tn>', to: ["inscrit1@exemple.tn"], subject: "Les soldes d'hiver", html: "<p>Merci</p>", text: "Merci",
      reply_to: "contact@maymar.tn", headers: { "List-Unsubscribe": "<https://maymar.tn/lettre?j=jeton-1&a=desinscrire>" },
    });
    expect(r).toEqual({ resultats: [{ ok: true }, { ok: true }, { ok: true }], expediteur: "Maymar <lettre@maymar.tn>", fournisseur: "resend", lot: false });
  });
  test("le nom affiché réglé pour la boutique remplace celui de l'envoi", async () => {
    expediteur = { ...lettreReglee, nom: "Maymar Bagages" };
    const r = await envoyerLot("id-maymar", lot(1));
    expect((appels[0].corps as { from: string }[])[0].from).toBe('"Maymar Bagages" <lettre@maymar.tn>');
    expect(r.expediteur).toBe("Maymar Bagages <lettre@maymar.tn>");
  });
  test("sans domaine de boutique : depuis l'adresse de la plateforme, l'expéditeur noté est le nom seul", async () => {
    const r = await envoyerLot("id-maymar", lot(2));
    expect((appels[0].corps as { from: string; reply_to?: string }[])[0]).toMatchObject({ from: '"Maymar" <bonjour@skanecom.tn>' });
    expect((appels[0].corps as { reply_to?: string }[])[0].reply_to).toBeUndefined();
    expect(r.expediteur).toBe("Maymar");
  });
  test("le domaine de la boutique refusé : le lot repart de la plateforme, et c'est ce qui est noté", async () => {
    expediteur = lettreReglee;
    repondre = (_a, rang) => new Response("{}", { status: rang === 1 ? 403 : 200 });
    const r = await envoyerLot("id-maymar", lot(2));
    expect(appels).toHaveLength(2);
    expect((appels[1].corps as { from: string }[])[0].from).toBe('"Maymar" <bonjour@skanecom.tn>');
    expect(r).toEqual({ resultats: [{ ok: true }, { ok: true }], expediteur: "Maymar", fournisseur: "resend", lot: false });
  });
  test("refusé partout : chaque e-mail porte la raison, et c'est le lot entier qui est refusé", async () => {
    expediteur = lettreReglee;
    repondre = () => new Response("{}", { status: 500 });
    const r = await envoyerLot("id-maymar", lot(2));
    expect(r).toEqual({
      resultats: [{ ok: false, raison: "Resend : HTTP 500" }, { ok: false, raison: "Resend : HTTP 500" }],
      expediteur: "Maymar", fournisseur: "resend", lot: true,
    });
  });
  test("le domaine de la boutique refusé, sans adresse de plateforme : pas de second essai", async () => {
    process.env.COURRIELS_ENVOI = "resend:re_test:";
    expediteur = lettreReglee;
    repondre = () => new Response("{}", { status: 403 });
    const r = await envoyerLot("id-maymar", lot(1));
    expect(appels).toHaveLength(1);
    expect(r).toMatchObject({ expediteur: "Maymar <lettre@maymar.tn>", lot: true });
  });
  test("cent e-mails au plus par appel : le cent-unième est refusé, dit tel", async () => {
    const r = await envoyerLot("id-maymar", lot(101));
    expect((appels[0].corps as unknown[]).length).toBe(100);
    expect(r.resultats.slice(0, 100).every((x) => x.ok)).toBe(true);
    expect(r.resultats[100]).toEqual({ ok: false, raison: "Lot trop grand : cent e-mails au plus" });
  });
  test("le réseau coupé : tous refusés, « Envoi impossible : … », c'est le lot", async () => {
    expediteur = lettreReglee;
    repondre = () => { throw new Error("réseau coupé"); };
    const r = await envoyerLot("id-maymar", lot(2));
    expect(r).toEqual({
      resultats: [{ ok: false, raison: "Envoi impossible : réseau coupé" }, { ok: false, raison: "Envoi impossible : réseau coupé" }],
      expediteur: "Maymar <lettre@maymar.tn>", fournisseur: "resend", lot: true,
    });
  });
  test("Resend sans clé : un par un, chacun refusé avec la forme attendue (pas le lot)", async () => {
    process.env.COURRIELS_ENVOI = "resend::bonjour@skanecom.tn";
    const r = await envoyerLot("id-maymar", lot(2));
    expect(appels).toHaveLength(0);
    expect(r.lot).toBe(false);
    expect(r.resultats).toEqual([
      { ok: false, raison: "Resend : COURRIELS_ENVOI attend « resend:<clé>:<adresse> »" },
      { ok: false, raison: "Resend : COURRIELS_ENVOI attend « resend:<clé>:<adresse> »" },
    ]);
  });
});

describe("envoyerLot — ailleurs que chez Resend : un par un", () => {
  test("Brevo : un appel par e-mail, les résultats dans l'ordre", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    repondre = (a) => new Response("{}", { status: (a.corps as { to: { email: string }[] }).to[0].email === "inscrit2@exemple.tn" ? 400 : 201 });
    const r = await envoyerLot("id-maymar", lot(3));
    expect(appels).toHaveLength(3);
    expect(r).toEqual({ resultats: [{ ok: true }, { ok: false, raison: "Brevo : HTTP 400" }, { ok: true }], expediteur: "Maymar", fournisseur: "brevo", lot: false });
  });
  test("Brevo : le domaine de la boutique refusé, chaque e-mail repart de la plateforme", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    expediteur = lettreReglee;
    repondre = (a) => new Response("{}", { status: (a.corps as { sender: { email: string } }).sender.email === "lettre@maymar.tn" ? 400 : 201 });
    const r = await envoyerLot("id-maymar", lot(2));
    expect(appels.map((a) => (a.corps as { sender: { email: string } }).sender.email)).toEqual([
      "lettre@maymar.tn", "bonjour@skanecom.tn", "lettre@maymar.tn", "bonjour@skanecom.tn",
    ]);
    expect(r.resultats).toEqual([{ ok: true }, { ok: true }]);
  });
  test("Brevo, domaine de la boutique refusé puis reparti de la plateforme : l'expéditeur noté est la plateforme, comme chez Resend", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    expediteur = lettreReglee;
    repondre = (a) => new Response("{}", { status: (a.corps as { sender: { email: string } }).sender.email === "lettre@maymar.tn" ? 400 : 201 });
    const r = await envoyerLot("id-maymar", lot(2));
    expect(r.expediteur).toBe("Maymar");
  });
  test("Brevo, domaine de la boutique accepté : l'expéditeur noté reste la boutique", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    expediteur = lettreReglee;
    const r = await envoyerLot("id-maymar", lot(2));
    expect(appels.map((a) => (a.corps as { sender: { email: string } }).sender.email)).toEqual(["lettre@maymar.tn", "lettre@maymar.tn"]);
    expect(r.expediteur).toBe("Maymar <lettre@maymar.tn>");
  });
  test("Brevo, refusé des deux adresses : rien n'est reparti de la plateforme, l'expéditeur noté reste la boutique", async () => {
    process.env.COURRIELS_ENVOI = "brevo:xkeysib-1:bonjour@skanecom.tn";
    expediteur = lettreReglee;
    repondre = () => new Response("{}", { status: 400 });
    const r = await envoyerLot("id-maymar", lot(1));
    expect(appels).toHaveLength(2);
    expect(r).toEqual({ resultats: [{ ok: false, raison: "Brevo : HTTP 400" }], expediteur: "Maymar <lettre@maymar.tn>", fournisseur: "brevo", lot: false });
  });
  test("l'aperçu : chaque e-mail est gardé en base, aucun appel réseau", async () => {
    process.env.COURRIELS_ENVOI = "apercu";
    const r = await envoyerLot("id-maymar", lot(2));
    expect(appels).toHaveLength(0);
    expect(rpcs.filter((x) => x.nom === "console_noter_courriel_apercu").map((x) => x.args.p_destinataire)).toEqual(["inscrit1@exemple.tn", "inscrit2@exemple.tn"]);
    expect(r).toEqual({ resultats: [{ ok: true }, { ok: true }], expediteur: "Maymar", fournisseur: "apercu", lot: false });
  });
  test("aucun fournisseur : chacun refusé, fournisseur « aucun »", async () => {
    process.env.COURRIELS_ENVOI = "";
    const r = await envoyerLot("id-maymar", lot(1));
    expect(r).toEqual({ resultats: [{ ok: false, raison: "Aucun expéditeur d'e-mails configuré (COURRIELS_ENVOI)" }], expediteur: "Maymar", fournisseur: "aucun", lot: false });
  });
});
