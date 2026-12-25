import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* L'envoi des SMS : un seul point de sortie, un fournisseur choisi par le
   secret SMS_ENVOI (« twilio:<compte>:<jeton>:<expéditeur> », « relais »,
   « aucun »), un texte court (un SMS, même accentué : 70 caractères), et le
   journal des envois — qui n'empêche jamais le SMS. Le réseau est un faux
   `fetch`, la base un faux client de service : rien ne sort. */

const ENV = ["SMS_ENVOI", "NEXT_PUBLIC_SUPABASE_URL"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const fetchAvant = globalThis.fetch;

const vraiService = { ...(await import("@/lib/console/service")) };

type Rpc = { nom: string; args: Record<string, unknown> };
let rpcs: Rpc[] = [];
let journalCasse: "aucun" | "leve" | "service" = "aucun";

mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => {
    if (journalCasse === "service") throw new Error("Console : SUPABASE_SERVICE_ROLE_KEY n'est pas configurée");
    return {
      rpc: async (nom: string, args: Record<string, unknown>) => {
        rpcs.push({ nom, args });
        if (journalCasse === "leve") throw new Error("base indisponible");
        return { data: null, error: null };
      },
    };
  },
}));

type Appel = { url: string; methode: string; entetes: Record<string, string>; corps: unknown };
let appels: Appel[] = [];
let repondre: (a: Appel) => Response | Promise<Response> = () => new Response("{}", { status: 201 });
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const b = init?.body;
  const a: Appel = {
    url: String(url),
    methode: init?.method ?? "GET",
    entetes: Object.fromEntries(new Headers(init?.headers).entries()),
    corps: b instanceof URLSearchParams ? Object.fromEntries(b.entries()) : typeof b === "string" ? JSON.parse(b) : null,
  };
  appels.push(a);
  return repondre(a);
}) as typeof fetch;

const { envoyerSms, envoyerTexteSms, lireSms } = await import("@/lib/sms/envoi");
const { texteSms } = await import("@/lib/sms/texte");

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
  journalCasse = "aucun";
  appels = [];
  repondre = () => new Response("{}", { status: 201 });
  process.env.SMS_ENVOI = "twilio:AC123:jeton-secret:+21670000000";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
});

const sms = { a: "+21620123456", code: "482913", nom: "Maymar", boutique: "b-maymar" };
const journal = () => rpcs.find((r) => r.nom === "console_noter_envoi")?.args;

describe("lireSms — le secret SMS_ENVOI", () => {
  test("« twilio:AC123:jeton:+21670000000 » : le fournisseur, puis ce qui suit", () => {
    expect(lireSms("twilio:AC123:jeton:+21670000000")).toEqual({ fournisseur: "twilio", parties: ["AC123", "jeton", "+21670000000"] });
  });
  test("« relais » seul : aucune partie", () => {
    expect(lireSms("relais")).toEqual({ fournisseur: "relais", parties: [] });
  });
  test("les espaces autour du secret sont ignorés", () => {
    expect(lireSms("  aucun \n")).toEqual({ fournisseur: "aucun", parties: [] });
  });
  test("un secret vide : pas de fournisseur", () => {
    expect(lireSms("")).toEqual({ fournisseur: "", parties: [] });
  });
});

describe("texteSms — le code de connexion, en un seul SMS", () => {
  /** L'alphabet d'un SMS ordinaire : 160 signes ; un seul signe en dehors, et c'est 70. */
  const ordinaire = (x: string) => /^[A-Za-z0-9 @£$¥èéùìòÇØøÅåÆæßÉÄÖÑÜ§¿äöñüà!"#%&'()*+,\-./:;<=>?¡]*$/.test(x);

  test("le nom de la boutique d'abord, puis le code et la consigne (N017, N048)", () => {
    expect(texteSms("Chez Nadia", "635700")).toBe("Chez Nadia : votre code est 635700. Ne le donnez à personne.");
    expect(ordinaire(texteSms("Chez Nadia", "635700"))).toBe(true);
  });
  test("les accents qui coûtent un second SMS partent, les autres restent", () => {
    expect(texteSms("Fête & Déco d’Été", "1")).toStartWith("Fete & Déco d'Été :");
    expect(texteSms("L'Œil « du » Kef – Sud", "1")).toStartWith("L'Oeil \" du \" Kef - Sud :");
    expect(ordinaire(texteSms("Bagagerie Élégance de Sidi Bou Saïd et de La Marsa", "999999"))).toBe(true);
  });
  test("un nom très long est coupé, sans espace avant le point : un seul SMS", () => {
    expect(texteSms("Bagagerie Élégance de Sidi Bou Saïd et de La Marsa", "999999")).toStartWith("Bagagerie Élégance de Sidi Bou Said et. :");
    expect(texteSms("x".repeat(200), "12345678").length).toBeLessThanOrEqual(160);
  });
  test("un nom en arabe reste en arabe, et le SMS tient en 70 signes", () => {
    const x = texteSms("عند نادية للملابس الجاهزة والأحذية", "999999");
    expect(x).toStartWith("عند نادية");
    expect(x.length).toBeLessThanOrEqual(70);
  });
});

describe("envoyerSms — Twilio", () => {
  test("l'envoi part chez Twilio, au compte, avec l'authentification Basic du compte et du jeton", async () => {
    const r = await envoyerSms(sms);
    expect(r).toEqual({ ok: true });
    expect(appels).toHaveLength(1);
    expect(appels[0].url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json");
    expect(appels[0].methode).toBe("POST");
    expect(appels[0].entetes.authorization).toBe(`Basic ${btoa("AC123:jeton-secret")}`);
    expect(appels[0].entetes["content-type"]).toBe("application/x-www-form-urlencoded");
  });

  test("un expéditeur en +… part en « From », avec le destinataire et le texte du code", async () => {
    await envoyerSms(sms);
    expect(appels[0].corps).toEqual({ To: "+21620123456", Body: "Maymar : votre code est 482913. Ne le donnez à personne.", From: "+21670000000" });
  });

  test("un service de messagerie Twilio (MG…) part en « MessagingServiceSid »", async () => {
    process.env.SMS_ENVOI = "twilio:AC123:jeton:MG0123456789";
    await envoyerSms(sms);
    expect(appels[0].corps).toMatchObject({ MessagingServiceSid: "MG0123456789" });
    expect(appels[0].corps).not.toHaveProperty("From");
  });

  test("le compte est encodé dans l'adresse", async () => {
    process.env.SMS_ENVOI = "twilio:AC 1/2:jeton:+21670000000";
    await envoyerSms(sms);
    expect(appels[0].url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC%201%2F2/Messages.json");
  });

  test.each([
    ["twilio", "sans rien"],
    ["twilio:AC123", "sans jeton"],
    ["twilio:AC123:jeton", "sans expéditeur"],
    ["twilio::jeton:+21670000000", "sans compte"],
  ])("un secret incomplet (%s, %s) : rien ne part, la raison dit le format attendu", async (secret) => {
    process.env.SMS_ENVOI = secret;
    const r = await envoyerSms(sms);
    expect(r).toEqual({ ok: false, raison: "Twilio : SMS_ENVOI attend « twilio:<compte>:<jeton>:<expéditeur> »" });
    expect(appels).toHaveLength(0);
  });

  test("Twilio refuse (HTTP 400) : l'échec porte le code HTTP", async () => {
    repondre = () => new Response("{}", { status: 400 });
    expect(await envoyerSms(sms)).toEqual({ ok: false, raison: "Twilio : HTTP 400" });
  });

  test("le réseau tombe : « Envoi impossible » et le message de l'erreur, sans lever", async () => {
    repondre = () => { throw new Error("connexion refusée"); };
    expect(await envoyerSms(sms)).toEqual({ ok: false, raison: "Envoi impossible : connexion refusée" });
  });

  test("une erreur qui n'est pas une Error est écrite telle quelle", async () => {
    repondre = () => { throw "délai dépassé"; };
    expect(await envoyerSms(sms)).toEqual({ ok: false, raison: "Envoi impossible : délai dépassé" });
  });
});

describe("envoyerSms — le relais local et l'absence de fournisseur", () => {
  test("« relais » : le SMS part au relais de l'API locale, avec le code (otp) et le numéro en chiffres seuls", async () => {
    process.env.SMS_ENVOI = "relais";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321//";
    const r = await envoyerSms({ ...sms, a: "+216 20 123 456" });
    expect(r).toEqual({ ok: true });
    expect(appels[0].url).toBe("http://127.0.0.1:54321/sms-dev");
    expect(appels[0].entetes["content-type"]).toBe("application/json");
    expect(appels[0].corps).toEqual({
      user: { phone: "21620123456" },
      sms: { otp: "482913" },
      texte: "Maymar : votre code est 482913. Ne le donnez à personne.",
    });
  });

  test("« relais » sans adresse de la base : rien ne part, la raison le dit", async () => {
    process.env.SMS_ENVOI = "relais";
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect(await envoyerSms(sms)).toEqual({ ok: false, raison: "Relais : NEXT_PUBLIC_SUPABASE_URL attendue" });
    expect(appels).toHaveLength(0);
  });

  test("le relais répond une erreur : « Relais : HTTP 500 »", async () => {
    process.env.SMS_ENVOI = "relais";
    repondre = () => new Response("", { status: 500 });
    expect(await envoyerSms(sms)).toEqual({ ok: false, raison: "Relais : HTTP 500" });
  });

  test.each(["aucun", "", "orange:cle"])("« %s » : aucun SMS ne part, la raison nomme SMS_ENVOI", async (secret) => {
    process.env.SMS_ENVOI = secret;
    expect(await envoyerSms(sms)).toEqual({ ok: false, raison: "Aucun fournisseur de SMS configuré (SMS_ENVOI)" });
    expect(appels).toHaveLength(0);
  });

  test("sans le secret du tout : aucun fournisseur", async () => {
    delete process.env.SMS_ENVOI;
    expect((await envoyerSms(sms)).ok).toBe(false);
    expect(journal()?.p_fournisseur).toBe("aucun");
  });
});

describe("envoyerSms — le journal des envois", () => {
  test("un envoi réussi est noté : canal sms, destinataire, boutique, fournisseur, nature « code »", async () => {
    await envoyerSms(sms);
    expect(journal()).toEqual({
      p_canal: "sms", p_destinataire: "+21620123456", p_expediteur: "Maymar", p_sujet: "Code de connexion",
      p_fournisseur: "twilio", p_ok: true, p_raison: null, p_boutique_id: "b-maymar", p_nature: "code",
    });
  });

  test("un envoi manqué est noté avec sa raison ; sans fournisseur, le journal dit « aucun »", async () => {
    process.env.SMS_ENVOI = "";
    await envoyerSms({ ...sms, boutique: null });
    expect(journal()).toMatchObject({ p_fournisseur: "aucun", p_ok: false, p_raison: "Aucun fournisseur de SMS configuré (SMS_ENVOI)", p_boutique_id: null });
  });

  test("un journal qui lève n'empêche pas le SMS : le résultat de l'envoi est rendu", async () => {
    journalCasse = "leve";
    expect(await envoyerSms(sms)).toEqual({ ok: true });
    expect(appels).toHaveLength(1);
  });

  test("une base sans clé de service n'empêche pas non plus le SMS", async () => {
    journalCasse = "service";
    expect(await envoyerSms(sms)).toEqual({ ok: true });
  });
});

describe("envoyerTexteSms — un SMS libre (messages de commande)", () => {
  const libre = { a: "+21620123456", texte: "Maymar : commande CMD-2026-00042 confirmée. Nous la préparons.", nom: "Maymar", boutique: "b-maymar", sujet: "Commande CMD-2026-00042 : confirmee" };

  test("le texte part tel quel chez Twilio", async () => {
    expect(await envoyerTexteSms(libre)).toEqual({ ok: true });
    expect(appels[0].corps).toMatchObject({ To: "+21620123456", Body: libre.texte });
  });

  test("au relais : pas d'otp, le texte libre", async () => {
    process.env.SMS_ENVOI = "relais";
    await envoyerTexteSms(libre);
    expect(appels[0].corps).toEqual({ user: { phone: "21620123456" }, sms: {}, texte: libre.texte });
  });

  test("le journal note le sujet donné et la nature « commande »", async () => {
    await envoyerTexteSms(libre);
    expect(journal()).toEqual({
      p_canal: "sms", p_destinataire: "+21620123456", p_expediteur: "Maymar", p_sujet: "Commande CMD-2026-00042 : confirmee",
      p_fournisseur: "twilio", p_ok: true, p_raison: null, p_boutique_id: "b-maymar", p_nature: "commande",
    });
  });

  test("un échec est rendu et noté ; un journal qui lève ne change rien", async () => {
    repondre = () => new Response("", { status: 429 });
    journalCasse = "leve";
    expect(await envoyerTexteSms(libre)).toEqual({ ok: false, raison: "Twilio : HTTP 429" });
    expect(journal()).toMatchObject({ p_ok: false, p_raison: "Twilio : HTTP 429" });
  });

  test("un message vide ne part pas : il devenait « votre code est . »", async () => {
    expect(await envoyerTexteSms({ ...libre, texte: "" })).toEqual({ ok: false, raison: "Message vide" });
    // (un événement que cette version ne connaît pas encore : la phrase manque)
    expect(await envoyerTexteSms({ ...libre, texte: undefined as unknown as string })).toMatchObject({ ok: false });
    expect(appels).toHaveLength(0);
  });

  test("sans fournisseur : le journal dit « aucun »", async () => {
    process.env.SMS_ENVOI = "aucun";
    await envoyerTexteSms({ ...libre, boutique: null });
    expect(journal()).toMatchObject({ p_fournisseur: "aucun", p_ok: false, p_boutique_id: null });
  });
});
