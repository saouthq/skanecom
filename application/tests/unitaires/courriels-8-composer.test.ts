import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import type { Resolution } from "@/lib/annuaire";

/* De l'événement de Supabase Auth à l'e-mail : qui écrit (la boutique du lien
   de retour, sinon SkanEcom), à qui, et quoi (le code, le lien d'accueil).
   L'annuaire (l'hôte → la boutique) et le cadre de la boutique sont simulés,
   et rendus à la fin : rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const vraiAnnuaire = { ...(await import("@/lib/annuaire")) };
const vraieBoutique = { ...(await import("@/lib/boutique")) };
const { themeDeLaBoutique } = await import("@/lib/theme");

let hotesDemandes: string[] = [];
let resolutions: Record<string, Resolution> = {};
let cadreRendu: (slug: string) => Promise<Cadre> = async (slug) => cadreDe(slug);

mock.module("@/lib/annuaire", () => ({
  ...vraiAnnuaire,
  resoudre: async (hote: string) => {
    hotesDemandes.push(hote);
    return resolutions[hote] ?? { etat: "inconnu" };
  },
}));
mock.module("@/lib/boutique", () => ({ ...vraieBoutique, cadre: (slug: string) => cadreRendu(slug) }));

const { composer } = await import("@/lib/courriels/composer");
type Evenement = Parameters<typeof composer>[0];

afterAll(() => {
  mock.module("@/lib/annuaire", () => vraiAnnuaire);
  mock.module("@/lib/boutique", () => vraieBoutique);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

function cadreDe(slug: string): Cadre {
  return {
    boutique: { id: `id-${slug}`, slug, nom: "Maymar", hote_principal: "maymar.tn" },
    reglages: {},
    whatsapp: null,
    theme: themeDeLaBoutique({ code: "editorial" }),
  } as unknown as Cadre;
}

beforeEach(() => {
  hotesDemandes = [];
  resolutions = { "maymar.tn": { etat: "boutique", slug: "maymar" }, "maymar.localhost": { etat: "boutique", slug: "maymar" } };
  cadreRendu = async (slug) => cadreDe(slug);
});

const ev = (type: string | undefined, d: Evenement["email_data"] = {}, user: Evenement["user"] = { email: "amel@exemple.tn" }): Evenement => ({
  user,
  email_data: { email_action_type: type, ...d },
});

/** Ce que composer rend quand tout va bien (le type n'est pas une union discriminée). */
async function pret(e: Evenement) {
  const r = await composer(e);
  if ("erreur" in r) throw new Error(`attendu un e-mail prêt, reçu : ${r.erreur}`);
  return r;
}

describe("composer — le code de connexion (signup, magiclink, email, reauthentication)", () => {
  test("demandé depuis la vitrine : au nom de la boutique, son id, le code, une connexion", async () => {
    const r = await pret(ev("magiclink", { token: "482913", redirect_to: "https://maymar.tn/compte" }));
    expect(r).toMatchObject({ a: "amel@exemple.tn", nom: "Maymar", code: "482913", boutique: "id-maymar", nature: "code", connexion: true });
    expect(r.courriel.sujet).toBe("Votre code de connexion — Maymar");
    expect(r.courriel.texte).toContain("482913");
    expect(r.courriel.texte).toContain("votre adresse a été saisie sur Maymar.");
    expect(r.courriel.texte).toContain("Boutique propulsée par SkanEcom");
  });
  test("le lien de retour donne aussi l'adresse de la boutique (son origine) au logo et au pied", async () => {
    const r = await pret(ev("email", { token: "111222", redirect_to: "https://maymar.tn/compte?retour=/panier" }));
    expect(r.courriel.html).toContain('<a href="https://maymar.tn/"');
  });
  test("l'hôte est lu sans port ni majuscules (hoteDe)", async () => {
    await pret(ev("signup", { token: "1", redirect_to: "http://Maymar.LOCALHOST:4200/compte" }));
    expect(hotesDemandes).toEqual(["maymar.localhost"]);
  });
  test("signup, magiclink et email sont des connexions ; la réauthentification non", async () => {
    for (const type of ["signup", "magiclink", "email"]) expect((await pret(ev(type, { token: "1" }))).connexion).toBe(true);
    expect((await pret(ev("reauthentication", { token: "1" }))).connexion).toBe(false);
  });
  test("sans lien de retour : SkanEcom écrit, avec la raison de l'équipe et sans « propulsée par »", async () => {
    const r = await pret(ev("magiclink", { token: "482913" }));
    expect(r).toMatchObject({ nom: "SkanEcom", boutique: null });
    expect(r.courriel.sujet).toBe("Votre code de connexion — SkanEcom");
    expect(r.courriel.texte).toContain("parce qu'un accès à SkanEcom a été ouvert à votre adresse.");
    expect(r.courriel.texte).not.toContain("propulsée");
    expect(hotesDemandes).toEqual([]);
  });
  test("un lien de retour illisible : SkanEcom écrit", async () => {
    const r = await pret(ev("magiclink", { token: "1", redirect_to: "pas une adresse" }));
    expect(r.boutique).toBeNull();
    expect(r.nom).toBe("SkanEcom");
  });
  test("un hôte inconnu, ou une boutique fermée : SkanEcom écrit", async () => {
    resolutions["fermee.tn"] = { etat: "fermee", statut: "suspendue", slug: "fermee" };
    expect((await pret(ev("magiclink", { token: "1", redirect_to: "https://inconnu.tn/" }))).boutique).toBeNull();
    expect((await pret(ev("magiclink", { token: "1", redirect_to: "https://fermee.tn/" }))).boutique).toBeNull();
  });
  test("une boutique dont le cadre ne se lit pas : SkanEcom écrit, sans erreur", async () => {
    cadreRendu = async () => { throw new Error("Boutique maymar introuvable ou inactive"); };
    const r = await pret(ev("magiclink", { token: "1", redirect_to: "https://maymar.tn/" }));
    expect(r).toMatchObject({ nom: "SkanEcom", boutique: null });
  });
  test("sans code, ou sans adresse : « code ou adresse absents »", async () => {
    expect(await composer(ev("magiclink", {}))).toEqual({ erreur: "code ou adresse absents" });
    expect(await composer(ev("magiclink", { token: "1" }, { email: "" }))).toEqual({ erreur: "code ou adresse absents" });
    expect(await composer(ev("signup", { token: "1" }, {}))).toEqual({ erreur: "code ou adresse absents" });
  });
});

describe("composer — l'invitation et le mot de passe de l'équipe", () => {
  test("une invitation : le lien d'accueil de la console, avec jeton, type et adresse", async () => {
    const r = await pret(ev("invite", { token_hash: "pkce_abc", site_url: "https://app.skanecom.tn" }, { email: "hela+bo@maymar.tn" }));
    expect(r).toMatchObject({ a: "hela+bo@maymar.tn", nom: "SkanEcom", code: null, boutique: null, nature: "equipe", connexion: false });
    expect(r.courriel.sujet).toBe("Votre accès à SkanEcom");
    expect(r.courriel.texte).toContain("Choisir mon mot de passe : https://app.skanecom.tn/bienvenue?jeton=pkce_abc&type=invite&e=hela%2Bbo%40maymar.tn");
  });
  test("les barres finales de l'adresse du site sont retirées", async () => {
    const r = await pret(ev("invite", { token_hash: "t", site_url: "https://app.skanecom.tn///" }));
    expect(r.courriel.texte).toContain("https://app.skanecom.tn/bienvenue?jeton=t&type=invite&e=amel%40exemple.tn");
  });
  test("une invitation incomplète (sans jeton, sans site ou sans adresse) est refusée", async () => {
    expect(await composer(ev("invite", { site_url: "https://app.skanecom.tn" }))).toEqual({ erreur: "invitation incomplète" });
    expect(await composer(ev("invite", { token_hash: "t" }))).toEqual({ erreur: "invitation incomplète" });
    expect(await composer(ev("invite", { token_hash: "t", site_url: "https://app.skanecom.tn" }, {}))).toEqual({ erreur: "invitation incomplète" });
  });
  test("le mot de passe oublié : « Nouveau mot de passe », le lien de type recovery", async () => {
    const r = await pret(ev("recovery", { token_hash: "rec_1", site_url: "https://app.skanecom.tn" }));
    expect(r).toMatchObject({ nature: "equipe", code: null, connexion: false });
    expect(r.courriel.sujet).toBe("Nouveau mot de passe — SkanEcom");
    expect(r.courriel.texte).toContain("https://app.skanecom.tn/bienvenue?jeton=rec_1&type=recovery&e=amel%40exemple.tn");
  });
  test("un lien de mot de passe incomplet est refusé", async () => {
    expect(await composer(ev("recovery", { site_url: "https://app.skanecom.tn" }))).toEqual({ erreur: "lien de mot de passe incomplet" });
  });
  test("une invitation demandée depuis le domaine d'une boutique est à ses couleurs et à son nom", async () => {
    const r = await pret(ev("invite", { token_hash: "t", site_url: "https://app.skanecom.tn", redirect_to: "https://maymar.tn/" }));
    expect(r.nom).toBe("Maymar");
    expect(r.boutique).toBe("id-maymar");
    expect(r.courriel.sujet).toBe("Votre accès à Maymar");
  });
});

describe("composer — le changement d'adresse", () => {
  test("la nouvelle adresse reçoit le code qui lui est propre (token_new)", async () => {
    const r = await pret(ev("email_change", { token: "111111", token_new: "222222" }, { email: "ancienne@exemple.tn", new_email: "nouvelle@exemple.tn" }));
    expect(r).toMatchObject({ a: "nouvelle@exemple.tn", code: "222222", nature: "code", connexion: false });
    expect(r.courriel.sujet).toBe("Confirmez votre nouvelle adresse — SkanEcom");
    expect(r.courriel.texte).toContain("222222");
  });
  test("sans token_new, la nouvelle adresse reçoit le code unique", async () => {
    const r = await pret(ev("email_change", { token: "333333" }, { email: "ancienne@exemple.tn", new_email: "nouvelle@exemple.tn" }));
    expect(r).toMatchObject({ a: "nouvelle@exemple.tn", code: "333333" });
  });
  test("sans nouvelle adresse dans l'événement : l'ancienne reçoit son code", async () => {
    const r = await pret(ev("email_change", { token: "444444", token_new: "555555" }, { email: "ancienne@exemple.tn" }));
    expect(r).toMatchObject({ a: "ancienne@exemple.tn", code: "444444" });
  });
  test("au nom de la boutique : la raison de l'acheteur", async () => {
    const r = await pret(ev("email_change", { token: "1", redirect_to: "https://maymar.tn/compte" }, { email: "a@b.tn", new_email: "c@d.tn" }));
    expect(r.boutique).toBe("id-maymar");
    expect(r.courriel.texte).toContain("votre adresse a été saisie sur Maymar.");
  });
  test("incomplet (ni adresse ni code) : refusé", async () => {
    expect(await composer(ev("email_change", {}, { email: "a@b.tn", new_email: "c@d.tn" }))).toEqual({ erreur: "changement d'adresse incomplet" });
    expect(await composer(ev("email_change", { token: "1" }, {}))).toEqual({ erreur: "changement d'adresse incomplet" });
  });
});

describe("composer — un type inconnu", () => {
  test("le type est dit dans l'erreur", async () => {
    expect(await composer(ev("phone_change", { token: "1" }))).toEqual({ erreur: "type d'e-mail inconnu : phone_change" });
  });
  test("sans type : « aucun »", async () => {
    expect(await composer(ev(undefined))).toEqual({ erreur: "type d'e-mail inconnu : aucun" });
  });
  test("un événement sans données ni utilisateur ne lève pas", async () => {
    expect(await composer({} as Evenement)).toEqual({ erreur: "type d'e-mail inconnu : aucun" });
  });
});
