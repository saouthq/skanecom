import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";

/* Les e-mails de l'assistance, au nom de SkanEcom : à l'équipe quand une
   boutique ouvre un ticket, le rouvre ou y répond ; à la boutique quand
   SkanEcom répond. L'envoi part en fond (vers douze adresses au plus), le
   lien mène à la console ou au backoffice. L'envoi et les adresses des deux
   portes sont simulés (et rendus à la fin) ; rien ne sort. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
// lib/supabase.ts lit l'environnement à l'import (lib/gestion/skanfact → lib/boutique) : une base qui n'existe pas.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

// Des copies : mock.module remplace les exports en place.
const vraiEnvoi = { ...(await import("@/lib/courriels/envoi")) };
const vraiesPortes = { ...(await import("@/lib/console/portes")) };

type Envoye = { a: string; nom: string; sujet: string; html: string; texte: string; nature?: string; boutique?: string | null };
let envoyes: Envoye[] = [];
let reponse: (a: string) => Promise<{ ok: true } | { ok: false; raison: string }> = async () => ({ ok: true });
let baseConsole: string | null = "https://console.skanecom.tn";
let baseGestion: string | null = "https://app.skanecom.tn";

mock.module("@/lib/courriels/envoi", () => ({
  ...vraiEnvoi,
  envoyer: (e: Envoye) => {
    envoyes.push(e);
    return reponse(e.a);
  },
}));
mock.module("@/lib/console/portes", () => ({ ...vraiesPortes, adresseConsole: () => baseConsole, adresseGestion: () => baseGestion }));

const { annoncerALaBoutique, annoncerASkanEcom, courrielTicketBoutique, courrielTicketSkanEcom } = await import("@/lib/courriels/tickets");

afterAll(() => {
  mock.module("@/lib/courriels/envoi", () => vraiEnvoi);
  mock.module("@/lib/console/portes", () => vraiesPortes);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  envoyes = [];
  reponse = async () => ({ ok: true });
  baseConsole = "https://console.skanecom.tn";
  baseGestion = "https://app.skanecom.tn";
});

/** L'envoi part en fond : on laisse la file des promesses se vider. */
const fond = () => new Promise((r) => setTimeout(r, 5));

const boutique = { slug: "maymar", nom: "Maymar" };
const deLaBoutique = (p: Partial<Parameters<typeof courrielTicketBoutique>[0]> = {}): Parameters<typeof courrielTicketBoutique>[0] => ({
  numero: 42, sujet: "Les photos ne s'affichent plus", boutique, auteur: "Hela Mansour",
  texte: "Bonjour,\nDepuis ce matin, plus aucune photo.\n\nMerci", bloquant: false, nouveau: true, capture: false, ...p,
});
const deSkanEcom = (p: Partial<Parameters<typeof courrielTicketSkanEcom>[0]> = {}): Parameters<typeof courrielTicketSkanEcom>[0] => ({
  numero: 42, sujet: "Les photos ne s'affichent plus", boutique, texte: "C'est réparé.", etat: "en_cours", nouveau: false, capture: false, ...p,
});

describe("courrielTicketBoutique — à SkanEcom : une boutique a écrit", () => {
  test("un nouveau ticket : sujet « Ticket n° 42 · Maymar : … », titre et paragraphe d'ouverture", () => {
    const c = courrielTicketBoutique(deLaBoutique(), null);
    expect(c.sujet).toBe("Ticket n° 42 · Maymar : Les photos ne s'affichent plus");
    expect(c.html).toContain("Nouveau ticket, par Hela Mansour");
    expect(c.texte).toContain("\nNouveau ticket · n° 42\n");
    expect(c.texte).toContain("Maymar (Hela Mansour) a ouvert un ticket : « Les photos ne s'affichent plus ».");
  });
  test("un ticket bloquant : « [Bloquant] » en tête du sujet, et la phrase qui le dit", () => {
    const c = courrielTicketBoutique(deLaBoutique({ bloquant: true }), null);
    expect(c.sujet).toBe("[Bloquant] Ticket n° 42 · Maymar : Les photos ne s'affichent plus");
    expect(c.texte).toContain("La boutique dit que ce problème l'empêche de travailler.");
  });
  test("un ticket non bloquant ne le dit pas", () => {
    expect(courrielTicketBoutique(deLaBoutique(), null).texte).not.toContain("l'empêche de travailler");
  });
  test("une réponse de la boutique : « Réponse de la boutique », « a répondu »", () => {
    const c = courrielTicketBoutique(deLaBoutique({ nouveau: false }), null);
    expect(c.texte).toContain("\nRéponse de la boutique · n° 42\n");
    expect(c.texte).toContain("Maymar (Hela Mansour) a répondu : « Les photos ne s'affichent plus ».");
  });
  test("un ticket rouvert : « Ticket rouvert », « a rouvert un ticket résolu »", () => {
    const c = courrielTicketBoutique(deLaBoutique({ nouveau: false, rouvert: true }), null);
    expect(c.texte).toContain("\nTicket rouvert · n° 42\n");
    expect(c.texte).toContain("Maymar (Hela Mansour) a rouvert un ticket résolu");
  });
  test("sans auteur connu : ni parenthèses ni « par »", () => {
    const c = courrielTicketBoutique(deLaBoutique({ auteur: null }), null);
    expect(c.texte).toContain("\nMaymar a ouvert un ticket : ");
    expect(c.html).not.toContain(", par ");
  });
  test("son message, une ligne par ligne, les lignes vides et les espaces de bord retirés", () => {
    const c = courrielTicketBoutique(deLaBoutique({ texte: "  Bonjour,  \n\n  Plus de photos.\n   \nMerci  " }), null);
    expect(c.texte).toContain("Son message :\nBonjour,\nPlus de photos.\nMerci\n\n");
  });
  test("un message de plus de quarante lignes est coupé à quarante", () => {
    const texte = Array.from({ length: 50 }, (_, i) => `Ligne ${i + 1}`).join("\n");
    const c = courrielTicketBoutique(deLaBoutique({ texte }), null);
    expect(c.texte).toContain("Ligne 40\n");
    expect(c.texte).not.toContain("Ligne 41");
  });
  test("une capture jointe est signalée ; sans texte, seule la mention reste", () => {
    const c = courrielTicketBoutique(deLaBoutique({ texte: null, capture: true }), null);
    expect(c.texte).toContain("Son message :\n(une capture d'écran est jointe au ticket)\n\n");
  });
  test("le bouton « Ouvrir le ticket » quand le lien est connu", () => {
    expect(courrielTicketBoutique(deLaBoutique(), "https://console.skanecom.tn/assistance/42").texte)
      .toContain("Ouvrir le ticket : https://console.skanecom.tn/assistance/42");
    expect(courrielTicketBoutique(deLaBoutique(), null).texte).not.toContain("Ouvrir le ticket");
  });
  test("au nom de SkanEcom, à l'équipe SkanEcom", () => {
    const { texte } = courrielTicketBoutique(deLaBoutique(), null);
    expect(texte.startsWith("SkanEcom\n")).toBe(true);
    expect(texte).toContain("parce que vous êtes de l'équipe SkanEcom.");
  });
  test("le sujet du ticket est échappé dans le HTML", () => {
    expect(courrielTicketBoutique(deLaBoutique({ sujet: "<b>urgent</b>" }), null).html).toContain("&lt;b&gt;urgent&lt;/b&gt;");
  });
});

describe("courrielTicketSkanEcom — à la boutique : SkanEcom a écrit", () => {
  test("une réponse : « Réponse à votre ticket n° 42 : … » et « SkanEcom vous a répondu »", () => {
    const c = courrielTicketSkanEcom(deSkanEcom(), null);
    expect(c.sujet).toBe("Réponse à votre ticket n° 42 : Les photos ne s'affichent plus");
    expect(c.html).toContain("SkanEcom vous a répondu");
    expect(c.texte).toContain("\nSkanEcom vous a répondu · n° 42\n");
    expect(c.texte).toContain("Voici notre réponse à votre ticket « Les photos ne s'affichent plus ».");
    expect(c.texte).toContain("Notre message :\nC'est réparé.\n\n");
  });
  test("un ticket ouvert par SkanEcom pour la boutique : « Ticket n° 42 ouvert pour Maymar : … »", () => {
    const c = courrielTicketSkanEcom(deSkanEcom({ nouveau: true }), null);
    expect(c.sujet).toBe("Ticket n° 42 ouvert pour Maymar : Les photos ne s'affichent plus");
    expect(c.html).toContain("SkanEcom a ouvert un ticket pour votre boutique");
    expect(c.texte).toContain("\nUn ticket ouvert pour vous · n° 42\n");
    expect(c.texte).toContain("Nous avons ouvert un ticket pour Maymar, pour garder la trace");
  });
  test("la suite selon l'état : résolu, en attente, ou en cours", () => {
    expect(courrielTicketSkanEcom(deSkanEcom({ etat: "resolu" }), null).texte).toContain("Le ticket est marqué résolu : si ce n'est pas réglé, répondez-y, il se rouvre.");
    expect(courrielTicketSkanEcom(deSkanEcom({ etat: "attente" }), null).texte).toContain("Nous attendons votre réponse pour continuer.");
    expect(courrielTicketSkanEcom(deSkanEcom({ etat: "en_cours" }), null).texte).toContain("Nous nous en occupons et revenons vers vous.");
  });
  test("le bouton « Lire et répondre », et la raison : répondre depuis le backoffice", () => {
    const c = courrielTicketSkanEcom(deSkanEcom(), "https://app.skanecom.tn/gestion/maymar/assistance/42");
    expect(c.texte).toContain("Lire et répondre : https://app.skanecom.tn/gestion/maymar/assistance/42");
    expect(c.texte).toContain("parce que vous suivez ce ticket pour Maymar. Répondez depuis le backoffice, pas à cet e-mail.");
  });
  test("une capture jointe est signalée après le message", () => {
    expect(courrielTicketSkanEcom(deSkanEcom({ capture: true }), null).texte)
      .toContain("Notre message :\nC'est réparé.\n(une capture d'écran est jointe au ticket)\n\n");
  });
});

describe("annoncerASkanEcom — prévenir l'équipe, en fond", () => {
  test("un e-mail par adresse, au nom de SkanEcom, nature « equipe », le lien vers la console", async () => {
    annoncerASkanEcom(["a@skanecom.tn", "b@skanecom.tn"], deLaBoutique());
    await fond();
    expect(envoyes.map((e) => e.a)).toEqual(["a@skanecom.tn", "b@skanecom.tn"]);
    expect(envoyes[0]).toMatchObject({ nom: "SkanEcom", nature: "equipe", sujet: "Ticket n° 42 · Maymar : Les photos ne s'affichent plus" });
    expect(envoyes[0].texte).toContain("Ouvrir le ticket : https://console.skanecom.tn/assistance/42");
  });
  test("ne rend rien et n'attend pas l'envoi", () => {
    expect(annoncerASkanEcom(["a@skanecom.tn"], deLaBoutique())).toBeUndefined();
  });
  test("sans adresse de console réglée, l'e-mail part sans bouton", async () => {
    baseConsole = null;
    annoncerASkanEcom(["a@skanecom.tn"], deLaBoutique());
    await fond();
    expect(envoyes).toHaveLength(1);
    expect(envoyes[0].texte).not.toContain("Ouvrir le ticket");
  });
  test("seules les adresses (du texte avec « @ ») sont prises", async () => {
    annoncerASkanEcom(["a@skanecom.tn", "", "pas-une-adresse", 42, null, { a: "x@y.tn" }, "b@skanecom.tn"], deLaBoutique());
    await fond();
    expect(envoyes.map((e) => e.a)).toEqual(["a@skanecom.tn", "b@skanecom.tn"]);
  });
  test("douze adresses au plus", async () => {
    annoncerASkanEcom(Array.from({ length: 20 }, (_, i) => `membre${i}@skanecom.tn`), deLaBoutique());
    await fond();
    expect(envoyes).toHaveLength(12);
    expect(envoyes[11].a).toBe("membre11@skanecom.tn");
  });
  test("pas une liste (null, un texte) : rien ne part", async () => {
    annoncerASkanEcom(null, deLaBoutique());
    annoncerASkanEcom("a@skanecom.tn", deLaBoutique());
    annoncerASkanEcom([], deLaBoutique());
    await fond();
    expect(envoyes).toHaveLength(0);
  });
  test("un envoi refusé ou qui lève est noté en console, sans adresse, et n'empêche pas les autres", async () => {
    const erreurs = spyOn(console, "error").mockImplementation(() => undefined);
    try {
      reponse = async (a) => {
        if (a.startsWith("refus")) return { ok: false, raison: "Resend : HTTP 422" };
        if (a.startsWith("panne")) throw new Error("réseau");
        return { ok: true };
      };
      annoncerASkanEcom(["refus@skanecom.tn", "panne@skanecom.tn", "ok@skanecom.tn"], deLaBoutique());
      await fond();
      expect(envoyes).toHaveLength(3);
      expect(erreurs).toHaveBeenCalledTimes(2);
      expect(erreurs.mock.calls.map((c) => c[0])).toEqual(["ticket 42 : e-mail non parti", "ticket 42 : e-mail non parti"]);
    } finally {
      erreurs.mockRestore();
    }
  });
});

describe("annoncerALaBoutique — prévenir la boutique, en fond", () => {
  test("le lien mène au ticket dans le backoffice de la boutique", async () => {
    annoncerALaBoutique(["hela@maymar.tn"], deSkanEcom());
    await fond();
    expect(envoyes).toHaveLength(1);
    expect(envoyes[0]).toMatchObject({ a: "hela@maymar.tn", nom: "SkanEcom", nature: "equipe", sujet: "Réponse à votre ticket n° 42 : Les photos ne s'affichent plus" });
    expect(envoyes[0].texte).toContain("Lire et répondre : https://app.skanecom.tn/gestion/maymar/assistance/42");
  });
  test("sans adresse du backoffice, pas de bouton", async () => {
    baseGestion = null;
    annoncerALaBoutique(["hela@maymar.tn"], deSkanEcom());
    await fond();
    expect(envoyes[0].texte).not.toContain("Lire et répondre");
  });
  test("aucune adresse valable : rien ne part", async () => {
    annoncerALaBoutique(["", "hela"], deSkanEcom());
    await fond();
    expect(envoyes).toHaveLength(0);
  });
});
