import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/* Audit de sécurité du 07/12 — la console et le backoffice ne s'ouvrent qu'à
   une session ouverte PAR LE MOT DE PASSE (lib/console/methodes.ts).
   · bienvenue/valider : la session du lien (invitation, mot de passe oublié)
     est ouverte par un code ; le mot de passe choisi, elle est refermée et
     rouverte avec lui. Un compte protégé par une application passe d'abord
     par son code (la reprise).
   · « Mon compte » → mot de passe : une session de plus d'un jour, et GoTrue
     veut une preuve récente (security_update_password_require_reauthentication) :
     la session est rouverte avec le mot de passe actuel, tout juste vérifié.
   La session GoTrue, les cookies et le client de service sont simulés. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const vraisEntetes = { ...(await import("next/headers")) };
const vraieSession = { ...(await import("@/lib/console/session")) };
const vraiCompte = { ...(await import("@/lib/console/compte")) };
const vraiService = { ...(await import("@/lib/console/service")) };
const vraiSupabase = { ...(await import("@supabase/supabase-js")) };

type Erreur = { code?: string; message: string } | null;
let appels: string[] = [];
let methodes: unknown[] = [{ method: "otp" }];
let majRefus: Erreur[] = [];
let connexionRefus: Erreur = null;
let cookiesPoses: string[] = [];

mock.module("next/headers", () => ({
  ...vraisEntetes,
  cookies: async () => ({ set: (nom: string) => cookiesPoses.push(nom), get: () => undefined, delete: () => {} }),
}));
const session = {
  auth: {
    verifyOtp: async (p: { type: string }) => { appels.push(`verifyOtp:${p.type}`); return { error: null }; },
    getUser: async () => { appels.push("getUser"); return { data: { user: { id: "u1", email: "sana@maymar.tn" } } }; },
    updateUser: async () => {
      appels.push("updateUser");
      const error = majRefus.shift() ?? null;
      return { data: { user: error ? null : { id: "u1", email: "sana@maymar.tn" } }, error };
    },
    mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: methodes } }) },
    signOut: async () => { appels.push("signOut"); return { error: null }; },
    signInWithPassword: async (p: { email: string; password: string }) => {
      appels.push(`signInWithPassword:${p.email}:${p.password}`);
      methodes = [{ method: "password" }];
      return { error: connexionRefus };
    },
  },
  rpc: async (fn: string) => { appels.push(fn); return { data: null, error: null }; },
};
mock.module("@/lib/console/session", () => ({ ...vraieSession, clientSession: async () => session }));
mock.module("@/lib/console/compte", () => ({
  ...vraiCompte,
  sessionCompte: async () => ({ id: "u1", email: "sana@maymar.tn", aal2: false, aFacteur: false, doitConfirmer: false }),
}));
mock.module("@/lib/console/service", () => ({
  ...vraiService,
  clientService: () => ({ rpc: async () => ({ data: 0, error: null }) }),
}));
// La vérification à part du mot de passe actuel (un client sans session) : toujours bonne ici.
mock.module("@supabase/supabase-js", () => ({
  ...vraiSupabase,
  createClient: () => ({ auth: { signInWithPassword: async () => ({ error: null }), signOut: async () => ({ error: null }) } }),
}));

const { POST: valider } = await import("@/app/%5Fconsole/bienvenue/valider/route");
const { POST: changer } = await import("@/app/%5Fconsole/(protegee)/compte/mot-de-passe/route");

afterAll(() => {
  mock.module("next/headers", () => vraisEntetes);
  mock.module("@/lib/console/session", () => vraieSession);
  mock.module("@/lib/console/compte", () => vraiCompte);
  mock.module("@/lib/console/service", () => vraiService);
  mock.module("@supabase/supabase-js", () => vraiSupabase);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  appels = [];
  methodes = [{ method: "otp" }];
  majRefus = [];
  connexionRefus = null;
  cookiesPoses = [];
});

const ORIGINE = "https://app.skanecom.com";
const formulaire = (champs: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return { method: "POST", body: f, headers: { origin: ORIGINE, host: "app.skanecom.com" } };
};
const lien = (extra: Record<string, string> = {}) =>
  valider(new Request(`${ORIGINE}/bienvenue/valider`, formulaire({ jeton: "jeton", type: "invite", e: "autre@exemple.tn", mot_de_passe: "le colis part demain", confirmation: "le colis part demain", ...extra })));
const ou = (r: Response) => r.headers.get("location") ?? "";

describe("bienvenue/valider — la session rouverte par le mot de passe choisi", () => {
  test("le lien sert, le mot de passe s'enregistre, la session du lien se ferme et se rouvre PAR LE MOT DE PASSE", async () => {
    const r = await lien();
    expect(ou(r)).toEndWith("/double-authentification");
    expect(appels).toEqual(["verifyOtp:invite", "updateUser", "signOut", "signInWithPassword:sana@maymar.tn:le colis part demain"]);
  });

  test("l'adresse est celle du compte (GoTrue), jamais celle du formulaire", async () => {
    await lien({ e: "intrus@exemple.tn" });
    expect(appels.at(-1)).toBe("signInWithPassword:sana@maymar.tn:le colis part demain");
  });

  test("un mot de passe oublié (recovery), de même", async () => {
    await lien({ type: "recovery" });
    expect(appels).toContain("signInWithPassword:sana@maymar.tn:le colis part demain");
  });

  test("la session rouverte refusée (rare) : le mot de passe est enregistré, on se connecte avec lui", async () => {
    connexionRefus = { message: "indisponible" };
    expect(ou(await lien())).toEndWith("/connexion?email=sana%40maymar.tn");
  });

  test("un compte protégé par une application : son code d'abord (la reprise), rien de rouvert", async () => {
    majRefus = [{ code: "insufficient_aal", message: "AAL2 required" }];
    const r = await lien();
    expect(ou(r)).toContain("/double-authentification?");
    expect(cookiesPoses).toEqual(["skanecom_reprise_mdp"]);
    expect(appels).not.toContain("signOut");
  });

  test("la reprise, après le code : le mot de passe s'enregistre, puis la session est rouverte par lui", async () => {
    methodes = [{ method: "otp" }, { method: "totp" }];
    const r = await valider(new Request(`${ORIGINE}/bienvenue/valider`, formulaire({ reprise: "1", mot_de_passe: "le colis part demain", confirmation: "le colis part demain" })));
    expect(ou(r)).toEndWith("/double-authentification");
    expect(appels).toEqual(["getUser", "updateUser", "signOut", "signInWithPassword:sana@maymar.tn:le colis part demain"]);
  });

  test("la reprise d'une session déjà ouverte par le mot de passe (« Mon compte ») : rien à rouvrir", async () => {
    methodes = [{ method: "password" }, { method: "totp" }];
    await valider(new Request(`${ORIGINE}/bienvenue/valider`, formulaire({ reprise: "1", mot_de_passe: "le colis part demain", confirmation: "le colis part demain" })));
    expect(appels).toEqual(["getUser", "updateUser"]);
  });
});

describe("Mon compte → mot de passe — une session de plus d'un jour", () => {
  const changement = () => changer(new Request(`${ORIGINE}/compte/mot-de-passe`, formulaire({ actuel: "ancien mot de passe", nouveau: "nouvelle phrase du jour", confirmation: "nouvelle phrase du jour" })));

  test("une session récente : le mot de passe change d'un coup, comme avant", async () => {
    expect(ou(await changement())).toContain("ok=");
    expect(appels).toEqual(["updateUser", "compte_tracer"]);
  });

  test("GoTrue veut une preuve récente : la session est rouverte avec le mot de passe actuel, puis le nouveau s'enregistre", async () => {
    majRefus = [{ code: "reauthentication_needed", message: "Password update requires reauthentication" }];
    expect(ou(await changement())).toContain("ok=");
    expect(appels).toEqual(["updateUser", "signInWithPassword:sana@maymar.tn:ancien mot de passe", "updateUser", "compte_tracer"]);
  });

  test("et pour un compte protégé par une application : son code d'abord, puis le nouveau mot de passe (la reprise)", async () => {
    majRefus = [{ code: "reauthentication_needed", message: "…" }, { code: "insufficient_aal", message: "…" }];
    const r = await changement();
    expect(ou(r)).toBe("/double-authentification?erreur=mot_de_passe");
    expect(cookiesPoses).toEqual(["skanecom_reprise_mdp"]);
  });
});
