import { afterAll, describe, expect, test } from "bun:test";
import { avecMethode, enDoubleAuthentification, ouverteParMotDePasse } from "@/lib/console/methodes";
import { ALLUMER_LIEN, SANS_LIEN, texteInvitation, texteLienEnvoye, texteLienImpossible, texteSansCourriel } from "@/lib/console/equipe";
import { CHIFFRES_CODE } from "@/lib/connexion";
import { fr } from "@/lib/i18n/fr";

/* Audit de sécurité du 07/12 — les comptes et les codes (migration
   …_comptes_et_codes, test pgTAP 218) : ce qui, côté application, se lit sans
   base ni réseau (le composeur des e-mails, sans lien de retour, ne demande
   rien à l'annuaire). */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";
const { composer } = await import("@/lib/courriels/composer");
const { MARQUE_PLATEFORME, courrielAcces } = await import("@/lib/courriels/messages");
afterAll(() => {
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

describe("methodes — comment la session s'est ouverte (amr du jeton)", () => {
  const MDP = [{ method: "password", timestamp: 1 }];

  test("le mot de passe, dans la forme de GoTrue ou la forme courte", () => {
    expect(ouverteParMotDePasse(MDP)).toBe(true);
    expect(ouverteParMotDePasse(["password"])).toBe(true);
    expect(ouverteParMotDePasse([{ method: "otp" }, { method: "password" }])).toBe(true);
  });

  test("un code de vitrine, un lien magique, rien, ou n'importe quoi : pas le mot de passe", () => {
    for (const m of [[{ method: "otp" }], [{ method: "magiclink" }], ["otp"], [], null, undefined, "password", { method: "password" }, [null, 3, { methode: "password" }]]) {
      expect(ouverteParMotDePasse(m)).toBe(false);
    }
  });

  test("avecMethode cherche une méthode précise", () => {
    expect(avecMethode([{ method: "password" }, { method: "totp" }], "totp")).toBe(true);
    expect(avecMethode([{ method: "password" }], "totp")).toBe(false);
  });

  test("en double authentification : aal2 ET le code de l'application dans le jeton", () => {
    expect(enDoubleAuthentification({ currentLevel: "aal2", currentAuthenticationMethods: [...MDP, { method: "totp" }] })).toBe(true);
    expect(enDoubleAuthentification({ currentLevel: "aal2", currentAuthenticationMethods: MDP })).toBe(false);
    expect(enDoubleAuthentification({ currentLevel: "aal1", currentAuthenticationMethods: [...MDP, { method: "totp" }] })).toBe(false);
    expect(enDoubleAuthentification(null)).toBe(false);
  });
});

describe("les codes des vitrines : six chiffres par SMS, huit par e-mail", () => {
  test("le nombre de chiffres de chaque canal", () => {
    expect(CHIFFRES_CODE).toEqual({ sms: 6, email: 8 });
  });

  test("le message d'un code incomplet dit combien de chiffres", () => {
    expect(fr.commande.codeAttendu(6)).toBe("Saisissez les 6 chiffres du code.");
    expect(fr.commande.codeAttendu(8)).toBe("Saisissez les 8 chiffres du code.");
  });

  test("« Connexion et sécurité » dit six chiffres par SMS, huit par e-mail", () => {
    expect(fr.compte.espace.parCode(true, "+216 20 123 456")).toContain("six chiffres");
    expect(fr.compte.espace.parCode(false, "amel@exemple.tn")).toContain("huit chiffres");
  });

  test("une connexion de plus d'un jour : le mot de passe de la vitrine demande de se reconnecter", () => {
    expect(fr.compte.espace.mdpReconnexion).toContain("reconnectez-vous d'abord avec un code");
  });
});

describe("composer — ce que le crochet des e-mails garde", () => {
  const ev = (type: string, d: Record<string, string> = {}) =>
    ({ user: { email: "leila@exemple.tn" }, email_data: { email_action_type: type, token: "12345678", token_hash: "h", site_url: "https://console.skanecom.com", ...d } });

  test("un code de connexion de vitrine (magiclink, email, signup) : gardé par l'annonce, aucun lien", async () => {
    for (const type of ["magiclink", "email", "signup"]) {
      expect(await composer(ev(type))).toMatchObject({ connexion: true, lien: null, code: "12345678" });
    }
  });

  test("une preuve récente ou un changement d'adresse (session ouverte) : ni l'un ni l'autre", async () => {
    expect(await composer(ev("reauthentication"))).toMatchObject({ connexion: false, lien: null });
    expect(await composer(ev("email_change"))).toMatchObject({ connexion: false, lien: null });
  });

  test("une invitation, un mot de passe : des liens que GoTrue envoie lui-même, à annoncer", async () => {
    expect(await composer(ev("invite"))).toMatchObject({ connexion: false, lien: "invite" });
    expect(await composer(ev("recovery"))).toMatchObject({ connexion: false, lien: "recovery" });
  });
});

describe("courrielAcces — un compte existant, ajouté à une équipe", () => {
  test("la page de connexion, « Mot de passe oublié », et aucun lien d'accès", () => {
    const c = courrielAcces(MARQUE_PLATEFORME, "https://app.skanecom.com/connexion");
    expect(c.sujet).toBe(`Votre accès à ${MARQUE_PLATEFORME.nom}`);
    expect(c.texte).toContain("https://app.skanecom.com/connexion");
    expect(c.texte).toContain("« Mot de passe oublié »");
    expect(c.html).toContain("https://app.skanecom.com/connexion");
  });
});

describe("texteInvitation — ce que l'écran de l'équipe dit après « Inviter »", () => {
  const base = { email: "sana@maymar.tn", libelle: "Préparation" };

  test("le lien montré (réglage allumé) : comme avant", () => {
    expect(texteInvitation({ ...base, remise: "afficher", lien: true })).toEqual({ ok: "Invitation prête pour sana@maymar.tn (Préparation) : envoyez-lui le lien ci-dessous." });
    expect((texteInvitation({ ...base, remise: "afficher", lien: false }) as { ok: string }).ok).toContain("se connecte avec son mot de passe. Si elle n");
  });

  test("par e-mail : la même phrase qu'un compte existe déjà ou non — l'écran n'apprend rien à qui invite", () => {
    const neuf = texteInvitation({ ...base, remise: "courriel", lien: true, envoi: { ok: true } });
    const existant = texteInvitation({ ...base, remise: "courriel", lien: false, envoi: { ok: true } });
    expect(neuf).toEqual(existant);
    expect(neuf).toEqual({ ok: "Invitation envoyée par e-mail à sana@maymar.tn (Préparation) : elle y trouvera de quoi entrer." });
  });

  test("l'e-mail refusé par le fournisseur : l'invitation est enregistrée, l'écran le dit en erreur", () => {
    expect(texteInvitation({ ...base, remise: "courriel", lien: true, envoi: { ok: false, raison: "Resend : HTTP 500" } }))
      .toEqual({ erreur: "Invitation enregistrée pour sana@maymar.tn (Préparation), mais l'e-mail n'est pas parti (Resend : HTTP 500) : réessayez avec « Nouvelle invitation »." });
  });

  test("sans fournisseur d'e-mails : enregistrée, elle partira quand l'envoi sera branché ; la console propose d'allumer le réglage", () => {
    const backoffice = texteInvitation({ ...base, remise: "impossible", lien: true }) as { ok: string };
    expect(backoffice.ok).toBe(texteSansCourriel("Invitation enregistrée pour sana@maymar.tn (Préparation)."));
    expect(backoffice.ok).toContain("elle partira quand l'envoi des e-mails sera branché");
    expect(backoffice.ok).not.toContain(ALLUMER_LIEN);
    expect((texteInvitation({ ...base, remise: "impossible", lien: true, console: true }) as { ok: string }).ok).toContain(ALLUMER_LIEN);
  });
});

describe("les liens remis à un membre", () => {
  test("envoyés par e-mail : invitation ou mot de passe", () => {
    expect(texteLienEnvoye("invite", "sana@maymar.tn")).toBe("Nouvelle invitation envoyée par e-mail à sana@maymar.tn : l'ancien lien ne marche plus.");
    expect(texteLienEnvoye("recovery", "sana@maymar.tn")).toContain("envoyé par e-mail à sana@maymar.tn");
  });

  test("sans e-mails ni lien montré : rien ne se fabrique, la console sait où allumer le réglage", () => {
    expect(texteLienImpossible()).toContain("ce lien ne peut pas être envoyé");
    expect(texteLienImpossible()).not.toContain(ALLUMER_LIEN);
    expect(texteLienImpossible(true)).toContain(ALLUMER_LIEN);
  });

  test("la liste dit pourquoi elle ne propose pas de lien", () => {
    expect(SANS_LIEN).toContain("« Mot de passe oublié »");
  });
});
