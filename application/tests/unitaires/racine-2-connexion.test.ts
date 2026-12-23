import { describe, expect, test } from "bun:test";
import { t } from "@/lib/i18n";

/* SMS_BRANCHES se lit à l'import (NEXT_PUBLIC_CODES_SMS) : deux copies du
   module, l'une les SMS branchés, l'autre sans (la plateforme aujourd'hui). */
type Module = typeof import("@/lib/connexion");
const envAvant = process.env.NEXT_PUBLIC_CODES_SMS;
delete process.env.NEXT_PUBLIC_CODES_SMS;
const avecSms = (await import("@/lib/connexion?avec-sms")) as Module;
process.env.NEXT_PUBLIC_CODES_SMS = "non";
const sansSms = (await import("@/lib/connexion?sans-sms")) as Module;
if (envAvant === undefined) delete process.env.NEXT_PUBLIC_CODES_SMS;
else process.env.NEXT_PUBLIC_CODES_SMS = envAvant;

const { canauxDe, emailValide, sessionAcheteur, suggestionEmail } = avecSms;

describe("SMS_BRANCHES : la plateforme envoie-t-elle des SMS ?", () => {
  test("oui tant que NEXT_PUBLIC_CODES_SMS ne dit pas « non »", () => {
    expect(avecSms.SMS_BRANCHES).toBe(true);
  });
  test("non quand NEXT_PUBLIC_CODES_SMS=non", () => {
    expect(sansSms.SMS_BRANCHES).toBe(false);
  });
});

describe("verificationDe : le canal des codes selon le réglage compte.verification", () => {
  test("SMS branchés : « sms » et « email » sont repris tels quels", () => {
    expect(avecSms.verificationDe({ "compte.verification": "sms" })).toBe("sms");
    expect(avecSms.verificationDe({ "compte.verification": "email" })).toBe("email");
  });
  test("SMS branchés : par défaut, ou pour une valeur inconnue, les deux", () => {
    expect(avecSms.verificationDe({})).toBe("les_deux");
    expect(avecSms.verificationDe({ "compte.verification": "les_deux" })).toBe("les_deux");
    expect(avecSms.verificationDe({ "compte.verification": "SMS" })).toBe("les_deux");
    expect(avecSms.verificationDe({ "compte.verification": null })).toBe("les_deux");
  });
  test("sans SMS branchés, tout code part par e-mail, quel que soit le réglage", () => {
    for (const v of ["sms", "email", "les_deux", undefined]) {
      expect(sansSms.verificationDe({ "compte.verification": v })).toBe("email");
    }
  });
});

describe("canauxDe : les canaux proposés à l'acheteur", () => {
  test("sms : le SMS seul ; email : l'e-mail seul", () => {
    expect(canauxDe("sms")).toEqual(["sms"]);
    expect(canauxDe("email")).toEqual(["email"]);
  });
  test("les deux : le SMS proposé d'abord", () => {
    expect(canauxDe("les_deux")).toEqual(["sms", "email"]);
  });
});

describe("sessionAcheteur : la session supabase-js ramenée à ce que la vitrine lit", () => {
  test("pas de session : null", () => {
    expect(sessionAcheteur(null)).toBeNull();
    expect(sessionAcheteur(undefined)).toBeNull();
  });
  test("un compte SMS : le numéro au format +216…", () => {
    expect(sessionAcheteur({ phone: "21620123456", email: "" })).toEqual({ telephone: "+21620123456", email: null });
  });
  test("un numéro déjà préfixé ou espacé n'est pas doublé", () => {
    expect(sessionAcheteur({ phone: "+216 20 123 456" })).toEqual({ telephone: "+21620123456", email: null });
  });
  test("un compte e-mail : l'adresse, sans numéro", () => {
    expect(sessionAcheteur({ phone: "", email: "amel@gmail.com" })).toEqual({ telephone: null, email: "amel@gmail.com" });
    expect(sessionAcheteur({ phone: null, email: "amel@gmail.com" })).toEqual({ telephone: null, email: "amel@gmail.com" });
    expect(sessionAcheteur({ email: "amel@gmail.com" })).toEqual({ telephone: null, email: "amel@gmail.com" });
  });
  test("une session sans rien : ni numéro, ni adresse", () => {
    expect(sessionAcheteur({})).toEqual({ telephone: null, email: null });
  });
});

describe("emailValide : une adresse plausible", () => {
  test("une adresse ordinaire, espaces autour tolérés", () => {
    expect(emailValide("amel@gmail.com")).toBe(true);
    expect(emailValide("  amel.bensalah+boutique@topnet.tn ")).toBe(true);
  });
  test("sans @, sans point dans le domaine, extension d'une lettre : non", () => {
    expect(emailValide("amel.gmail.com")).toBe(false);
    expect(emailValide("amel@gmail")).toBe(false);
    expect(emailValide("amel@gmail.c")).toBe(false);
    expect(emailValide("@gmail.com")).toBe(false);
    expect(emailValide("amel@")).toBe(false);
  });
  test("un espace au milieu ou deux @ : non", () => {
    expect(emailValide("amel ben@gmail.com")).toBe(false);
    expect(emailValide("amel@@gmail.com")).toBe(false);
    expect(emailValide("a@b@gmail.com")).toBe(false);
  });
  test("254 caractères au plus", () => {
    const domaine = "@gmail.com";
    expect(emailValide("a".repeat(254 - domaine.length) + domaine)).toBe(true);
    expect(emailValide("a".repeat(255 - domaine.length) + domaine)).toBe(false);
  });
  test("vide : non", () => {
    expect(emailValide("")).toBe(false);
    expect(emailValide("   ")).toBe(false);
  });
});

describe("suggestionEmail : une faute dans le domaine, corrigée sans l'imposer", () => {
  test("les fautes courantes : lettres inversées, oubliée, en trop, remplacée", () => {
    expect(suggestionEmail("amel@gmial.com")).toBe("amel@gmail.com");
    expect(suggestionEmail("amel@hotmial.fr")).toBe("amel@hotmail.fr");
    expect(suggestionEmail("amel@gmail.con")).toBe("amel@gmail.com");
    expect(suggestionEmail("amel@gmai.com")).toBe("amel@gmail.com");
    expect(suggestionEmail("amel@gmaill.com")).toBe("amel@gmail.com");
    expect(suggestionEmail("amel@yaho.fr")).toBe("amel@yahoo.fr");
    expect(suggestionEmail("amel@outlok.fr")).toBe("amel@outlook.fr");
    expect(suggestionEmail("amel@topnt.tn")).toBe("amel@topnet.tn");
  });
  test("l'extension oubliée : « yahoo » → yahoo.fr, « gmail » → gmail.com", () => {
    expect(suggestionEmail("amel@yahoo")).toBe("amel@yahoo.fr");
    expect(suggestionEmail("amel@gmail")).toBe("amel@gmail.com");
    expect(suggestionEmail("amel@hotmail")).toBe("amel@hotmail.com");
    expect(suggestionEmail("amel@outlook")).toBe("amel@outlook.com");
  });
  test("un domaine sans point qu'on ne reconnaît pas : rien", () => {
    expect(suggestionEmail("amel@maison")).toBeNull();
  });
  test("le domaine le plus proche l'emporte : hotmail.co → hotmail.com (et non hotmail.fr)", () => {
    expect(suggestionEmail("amel@hotmail.co")).toBe("amel@hotmail.com");
  });
  test("un domaine connu n'est jamais « corrigé », même proche d'un autre", () => {
    for (const d of ["gmail.com", "yahoo.fr", "hotmail.fr", "topnet.tn", "gnet.tn", "planet.tn", "mail.com", "gmx.fr", "orange.fr", "me.com", "proton.me", "googlemail.com"]) {
      expect(suggestionEmail(`amel@${d}`)).toBeNull();
    }
  });
  test("un domaine trop éloigné (trois fautes ou plus) : rien", () => {
    expect(suggestionEmail("amel@entreprise.tn")).toBeNull();
    expect(suggestionEmail("amel@gmail.fr")).toBeNull();
  });
  test("majuscules et espaces autour : la suggestion est en minuscules", () => {
    expect(suggestionEmail("  Amel@GMIAL.COM ")).toBe("amel@gmail.com");
  });
  test("sans partie locale, sans domaine, sans @ ou domaine trop court : rien", () => {
    expect(suggestionEmail("@gmial.com")).toBeNull();
    expect(suggestionEmail("amel@")).toBeNull();
    expect(suggestionEmail("amel")).toBeNull();
    expect(suggestionEmail("amel@g.c")).toBeNull();
    expect(suggestionEmail("")).toBeNull();
  });
  test("le dernier @ sépare le domaine", () => {
    expect(suggestionEmail("a@b@gmial.com")).toBe("a@b@gmail.com");
  });
  test("un domaine hors de la liste, proche d'un domaine courant en Tunisie, reçoit une proposition (ymail.com → gmail.com, hotmail.it → hotmail.fr, yahoo.ca → yahoo.fr)", () => {
    // Voulu : la liste CONNUS est la liste blanche ; hors d'elle, ce n'est qu'une proposition, jamais
    // imposée (un toucher pour l'accepter ; renvoyer, c'est garder l'adresse saisie).
    expect(suggestionEmail("amel@ymail.com")).toBe("amel@gmail.com");
    expect(suggestionEmail("amel@hotmail.it")).toBe("amel@hotmail.fr");
    expect(suggestionEmail("amel@yahoo.ca")).toBe("amel@yahoo.fr");
  });
});

describe("refusDuCode : un code faux se compte, une panne ou un blocage non", () => {
  const { refusDuCode, ESSAIS_CODE } = avecSms;
  const faux = { status: 403, name: "AuthApiError" };
  test("cinq essais, comptés à rebours, puis il faut un nouveau code", () => {
    expect(ESSAIS_CODE).toBe(5);
    expect(refusDuCode(faux, 0)).toEqual({ raison: "faux", essais: 1, reste: 4 });
    expect(refusDuCode(faux, 3)).toEqual({ raison: "faux", essais: 4, reste: 1 });
    expect(refusDuCode(faux, 4)).toEqual({ raison: "faux", essais: 5, reste: 0 });
    expect(refusDuCode(faux, 9)).toEqual({ raison: "faux", essais: 10, reste: 0 });
  });
  test("le compte à rebours se lit, au pluriel comme au dernier", () => {
    expect(t.connexion.essaisRestants(3)).toBe("Encore 3 essais avec ce code.");
    expect(t.connexion.essaisRestants(1)).toBe("Dernier essai avec ce code.");
  });
  test("aucune erreur mais aucune session : un code faux aussi", () => {
    expect(refusDuCode(null, 0)).toEqual({ raison: "faux", essais: 1, reste: 4 });
    expect(refusDuCode({}, 0)).toEqual({ raison: "faux", essais: 1, reste: 4 });
  });
  test("la vérification fermée pour trop d'essais n'accuse pas le code", () => {
    expect(refusDuCode({ status: 429, name: "AuthApiError" }, 2)).toEqual({ raison: "trop", essais: 2 });
  });
  test("le réseau coupé ou le serveur en panne : l'essai n'est pas perdu", () => {
    expect(refusDuCode({ status: 0, name: "AuthRetryableFetchError" }, 2)).toEqual({ raison: "reseau", essais: 2 });
    expect(refusDuCode({ status: 0 }, 2)).toEqual({ raison: "reseau", essais: 2 });
    expect(refusDuCode({ status: 502, name: "AuthApiError" }, 2)).toEqual({ raison: "reseau", essais: 2 });
  });
});
