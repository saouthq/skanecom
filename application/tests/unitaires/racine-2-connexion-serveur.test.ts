import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";

/* lib/supabase.ts refuse de se charger sans configuration : une adresse
   factice (port fermé, rien n'est appelé), le temps de l'import ; rpc est
   ensuite remplacé, aucune requête ne part. */
const env = process.env;
const avant = { url: env.NEXT_PUBLIC_SUPABASE_URL, anon: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, sms: env.NEXT_PUBLIC_CODES_SMS };
env.NEXT_PUBLIC_SUPABASE_URL ||= "http://127.0.0.1:9";
env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "cle-anon-factice";
delete env.NEXT_PUBLIC_CODES_SMS;
const { supabase } = await import("@/lib/supabase");
const { verificationVitrine } = await import("@/lib/connexion-serveur");
const { SMS_BRANCHES } = await import("@/lib/connexion");
for (const [cle, valeur] of [["NEXT_PUBLIC_SUPABASE_URL", avant.url], ["NEXT_PUBLIC_SUPABASE_ANON_KEY", avant.anon], ["NEXT_PUBLIC_CODES_SMS", avant.sms]] as const) {
  if (valeur === undefined) delete env[cle];
  else env[cle] = valeur;
}

type Reponse = { data: unknown; error: unknown };
const rpc = spyOn(supabase, "rpc");
const repond = (r: Reponse | Error) =>
  rpc.mockImplementation((() => (r instanceof Error ? Promise.reject(r) : Promise.resolve(r))) as unknown as typeof supabase.rpc);

afterEach(() => rpc.mockClear());
afterAll(() => rpc.mockRestore());

const c = (reglages: Record<string, unknown>) => ({ boutique: { id: "b-123" }, reglages });

describe("verificationVitrine : le canal des codes tel que la page le propose", () => {
  test("(cet essai suppose les SMS branchés, NEXT_PUBLIC_CODES_SMS absent)", () => {
    expect(SMS_BRANCHES).toBe(true);
  });
  test("une boutique réglée sur l'e-mail : l'e-mail, sans interroger la base", async () => {
    repond({ data: false, error: null });
    expect(await verificationVitrine(c({ "compte.verification": "email" }))).toBe("email");
    expect(rpc).not.toHaveBeenCalled();
  });
  test("SMS du mois épuisés, codes par e-mail au dépassement : l'e-mail", async () => {
    repond({ data: true, error: null });
    expect(await verificationVitrine(c({ "compte.verification": "sms" }))).toBe("email");
    expect(await verificationVitrine(c({}))).toBe("email");
  });
  test("la base est interrogée pour cette boutique", async () => {
    repond({ data: false, error: null });
    await verificationVitrine(c({ "compte.verification": "sms" }));
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("vitrine_codes_par_email", { p_boutique_id: "b-123" });
  });
  test("SMS disponibles : le réglage tel quel", async () => {
    repond({ data: false, error: null });
    expect(await verificationVitrine(c({ "compte.verification": "sms" }))).toBe("sms");
    expect(await verificationVitrine(c({}))).toBe("les_deux");
  });
  test("une base qui répond une erreur laisse le réglage : un code part toujours", async () => {
    repond({ data: null, error: { message: "délai dépassé" } });
    expect(await verificationVitrine(c({ "compte.verification": "sms" }))).toBe("sms");
  });
  test("seul « true » fait passer à l'e-mail (pas « oui », pas 1)", async () => {
    repond({ data: "true", error: null });
    expect(await verificationVitrine(c({ "compte.verification": "sms" }))).toBe("sms");
    repond({ data: 1, error: null });
    expect(await verificationVitrine(c({ "compte.verification": "sms" }))).toBe("sms");
  });
});
