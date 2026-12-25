import { describe, expect, test } from "bun:test";
import {
  ETAPES, LIBELLES_CANAL, LIBELLES_ORIGINE_NON_RETRAIT, LIBELLES_ORIGINE_REFUS, LIBELLES_RESULTAT, LIBELLES_ROLE, LIBELLES_STATUT, PEUT_CONFIRMER, PEUT_REPONDRE,
  age, libelleStatut, lienAppel, lienSms, lienWhatsApp, messageConfirmation, messagePrete, messageRefus, quand, telephoneLisible, messageDernierEssai, sansPoint, libelleMessage } from "@/lib/gestion/libelles";

/* Les mots du backoffice et ses petits outils : statuts, dates à l'heure de
   Tunis, âge d'une commande, téléphones tunisiens, messages WhatsApp. */

const NBSP = " ";

describe("les libellés du métier", () => {
  test("les sept rôles de l'équipe ont leur nom", () => {
    expect(LIBELLES_ROLE).toEqual({
      proprietaire: "Propriétaire", admin: "Administrateur", confirmateur: "Confirmation", preparateur: "Préparation",
      vendeur: "Magasin", comptable: "Comptabilité", lecture: "Lecture seule",
    });
  });

  test("seuls ceux qui appellent les clients confirment : ni la préparation, ni la lecture seule", () => {
    expect(PEUT_CONFIRMER).toEqual(["proprietaire", "admin", "confirmateur"]);
    // Le magasin ne confirme pas, mais répond au client qui lui écrit (N078).
    expect(PEUT_REPONDRE).toEqual(["proprietaire", "admin", "confirmateur", "vendeur"]);
  });

  test("une commande reçue est « À confirmer », une commande à arbitrer « À vérifier »", () => {
    expect(LIBELLES_STATUT.recue).toBe("À confirmer");
    expect(LIBELLES_STATUT.a_arbitrer).toBe("À vérifier");
    expect(Object.keys(LIBELLES_STATUT)).toEqual(["a_arbitrer", "recue", "confirmee", "expediee", "livree", "refusee", "annulee"]);
  });

  test("les origines d'un non-retrait sont celles d'un refus, sans le livreur", () => {
    expect(Object.keys(LIBELLES_ORIGINE_NON_RETRAIT).every((k) => k in LIBELLES_ORIGINE_REFUS)).toBe(true);
    expect(LIBELLES_ORIGINE_NON_RETRAIT).not.toHaveProperty("livreur");
    expect(LIBELLES_ORIGINE_REFUS.livreur).toBe("Problème du livreur");
  });

  test("résultats d'appel et canaux de contact", () => {
    expect(LIBELLES_RESULTAT.rappeler).toBe("À rappeler");
    expect(LIBELLES_RESULTAT.refus).toBe("Refus du client");
    expect(LIBELLES_CANAL).toEqual({ appel: "Appel", whatsapp: "WhatsApp", sms: "SMS" });
  });

  test("les étapes de la liste, dans l'ordre du travail, chacune avec son message vide", () => {
    expect(ETAPES.map((e) => e.cle)).toEqual(["a_confirmer", "a_preparer", "precommandes", "expediees", "cloturees", "toutes"]);
    for (const e of ETAPES) {
      expect(e.libelle.length).toBeGreaterThan(0);
      expect(e.vide.endsWith(".")).toBe(true);
    }
  });
});

describe("libelleStatut — le statut dit selon le mode de la commande", () => {
  test("à domicile : les mots de la livraison", () => {
    expect(libelleStatut("expediee")).toBe("Expédiée");
    expect(libelleStatut("livree", "domicile")).toBe("Livrée");
    expect(libelleStatut("refusee", null)).toBe("Refusée");
  });

  test("au retrait en magasin : prête au retrait, retirée, non retirée", () => {
    expect(libelleStatut("expediee", "retrait")).toBe("Prête au retrait");
    expect(libelleStatut("livree", "retrait")).toBe("Retirée");
    expect(libelleStatut("refusee", "retrait")).toBe("Non retirée");
  });

  test("au retrait, les autres étapes gardent leurs mots ordinaires", () => {
    expect(libelleStatut("recue", "retrait")).toBe("À confirmer");
    expect(libelleStatut("confirmee", "retrait")).toBe("Confirmée");
    expect(libelleStatut("annulee", "retrait")).toBe("Annulée");
  });

  test("un statut inconnu passe tel quel", () => {
    expect(libelleStatut("perdue")).toBe("perdue");
    expect(libelleStatut("perdue", "retrait")).toBe("perdue");
  });
});

describe("quand — la date d'un geste, à l'heure de Tunis", () => {
  const maintenant = new Date("2026-12-05T10:00:00Z"); // 11:00 à Tunis

  test("aujourd'hui : « aujourd'hui à 09:30 » (UTC+1)", () => {
    expect(quand("2026-12-05T08:30:00Z", maintenant)).toBe("aujourd'hui à 09:30");
  });

  test("23 h 30 UTC la veille, c'est déjà aujourd'hui à Tunis (00:30)", () => {
    expect(quand("2026-12-04T23:30:00Z", maintenant)).toBe("aujourd'hui à 00:30");
  });

  test("hier : « hier à 13:00 »", () => {
    expect(quand("2026-12-04T12:00:00Z", maintenant)).toBe("hier à 13:00");
  });

  test("avant-hier et plus tôt : le jour et le mois abrégé, « 27 sept. à 18:40 »", () => {
    expect(quand("2026-09-27T17:40:00Z", maintenant)).toBe("27 sept. à 18:40");
    expect(quand("2026-12-03T08:05:00Z", maintenant)).toBe("3 déc. à 09:05");
  });

  test("une autre année se lit : « 2 déc. 2025 à 11:00 » (sans elle, on croirait à une date à venir)", () => {
    expect(quand("2025-12-02T10:00:00Z", maintenant)).toBe("2 déc. 2025 à 11:00");
  });

  test("le 1er janvier à 00:30 à Tunis, une commande du 31 décembre est « hier »", () => {
    const nouvelAn = new Date("2026-12-31T23:30:00Z");
    expect(quand("2026-12-31T10:00:00Z", nouvelAn)).toBe("hier à 11:00");
    expect(quand("2026-12-30T10:00:00Z", nouvelAn)).toBe("30 déc. 2026 à 11:00");
  });

  test("sans `maintenant`, l'horloge réelle : un instant d'il y a une minute est d'aujourd'hui", () => {
    const ilYAUneMinute = new Date(Date.now() - 60_000).toISOString();
    expect(quand(ilYAUneMinute)).toMatch(/^(aujourd'hui|hier) à \d{2}:\d{2}$/);
  });
});

describe("age — depuis combien de temps une commande attend", () => {
  const maintenant = new Date("2026-12-05T10:00:00Z");
  const ilYA = (minutes: number) => new Date(maintenant.getTime() - minutes * 60_000).toISOString();

  test("moins d'une demi-minute : « à l'instant »", () => {
    expect(age(ilYA(0), maintenant)).toBe("à l'instant");
    expect(age(ilYA(0.4), maintenant)).toBe("à l'instant");
  });

  test("une date dans le futur (horloges décalées) se lit « à l'instant », jamais « il y a -3 min »", () => {
    expect(age(ilYA(-3), maintenant)).toBe("à l'instant");
  });

  test("en minutes jusqu'à l'heure : « il y a 12 min », « il y a 59 min »", () => {
    expect(age(ilYA(1), maintenant)).toBe("il y a 1 min");
    expect(age(ilYA(12), maintenant)).toBe("il y a 12 min");
    expect(age(ilYA(59), maintenant)).toBe("il y a 59 min");
  });

  test("en heures arrondies : 60 min → 1 h, 89 min → 1 h, 90 min → 2 h", () => {
    expect(age(ilYA(60), maintenant)).toBe("il y a 1 h");
    expect(age(ilYA(89), maintenant)).toBe("il y a 1 h");
    expect(age(ilYA(90), maintenant)).toBe("il y a 2 h");
    expect(age(ilYA(23 * 60), maintenant)).toBe("il y a 23 h");
  });

  test("en jours au-delà : « il y a 1 j », « il y a 3 j »", () => {
    expect(age(ilYA(24 * 60), maintenant)).toBe("il y a 1 j");
    expect(age(ilYA(3 * 24 * 60), maintenant)).toBe("il y a 3 j");
    expect(age(ilYA(30 * 24 * 60), maintenant)).toBe("il y a 30 j");
  });

  test("sans `maintenant`, l'horloge réelle", () => {
    expect(age(new Date(Date.now() - 5 * 60_000).toISOString())).toBe("il y a 5 min");
  });
});

describe("telephoneLisible — « +21655666777 » → « +216 55 666 777 »", () => {
  test("le format enregistré (+216 et huit chiffres)", () => {
    expect(telephoneLisible("+21655666777")).toBe("+216 55 666 777");
  });

  test("huit chiffres seuls : l'indicatif tunisien est ajouté", () => {
    expect(telephoneLisible("55666777")).toBe("+216 55 666 777");
    expect(telephoneLisible("71 234 567")).toBe("+216 71 234 567");
  });

  test("déjà espacé, ou avec des tirets : remis en forme", () => {
    expect(telephoneLisible("+216 55 666 777")).toBe("+216 55 666 777");
    expect(telephoneLisible("216-98-123-456")).toBe("+216 98 123 456");
  });

  test("un numéro étranger ou incomplet est laissé tel quel", () => {
    expect(telephoneLisible("+33612345678")).toBe("+33612345678");
    expect(telephoneLisible("5566677")).toBe("5566677");
    expect(telephoneLisible("")).toBe("");
  });

  test("un numéro tunisien commençant par 216 (huit chiffres) n'est pas amputé de son début", () => {
    expect(telephoneLisible("21612345")).toBe("+216 21 612 345");
  });
});

describe("lienAppel et lienWhatsApp — un geste au téléphone", () => {
  test("lienAppel garde le « + » et les chiffres seuls", () => {
    expect(lienAppel("+216 55 666 777")).toBe("tel:+21655666777");
    expect(lienAppel("(+216) 55-666-777")).toBe("tel:+21655666777");
  });

  test("lienSms : l'application Messages, le texte encodé (alpha, clients N063)", () => {
    expect(lienSms("+216 55 666 777", "Votre colis est parti & arrive")).toBe("sms:+21655666777?body=Votre%20colis%20est%20parti%20%26%20arrive");
  });
  test("lienWhatsApp : wa.me suivi des chiffres, le texte encodé", () => {
    expect(lienWhatsApp("+216 55 666 777", "Bonjour Amel, ici Maymar ? Merci & à bientôt"))
      .toBe("https://wa.me/21655666777?text=Bonjour%20Amel%2C%20ici%20Maymar%20%3F%20Merci%20%26%20%C3%A0%20bient%C3%B4t");
  });

  test("le texte WhatsApp se relit à l'identique une fois décodé", () => {
    const texte = "Commande SK-1042 : 189,000 TND\nÀ régler à la livraison.";
    const lien = new URL(lienWhatsApp("+21655666777", texte));
    expect(lien.searchParams.get("text")).toBe(texte);
  });
});

describe("messageConfirmation — le message WhatsApp de confirmation", () => {
  const base = { prenom: "Amel", boutique: "Maymar", numero: "SK-1042", totalMillimes: 189000, articles: 1, ville: "Sfax" };

  test("à domicile : le total en dinars, à régler à la livraison, et la ville", () => {
    expect(messageConfirmation(base)).toBe(
      "Bonjour Amel, ici Maymar. Nous avons bien reçu votre commande SK-1042 (1 article, 189,000 TND à régler à la livraison). " +
      "Pouvez-vous nous confirmer la livraison à Sfax ? Merci.",
    );
  });

  test("« 1 article » au singulier, « 3 articles » au pluriel", () => {
    expect(messageConfirmation({ ...base, articles: 3 })).toContain("(3 articles, ");
    expect(messageConfirmation({ ...base, articles: 1 })).toContain("(1 article, ");
  });

  test("les milliers du total sont séparés d'une espace insécable", () => {
    expect(messageConfirmation({ ...base, totalMillimes: 1249500 })).toContain(`1${NBSP}249,500 TND à régler`);
  });

  test("sans ville connue : « la livraison à votre adresse »", () => {
    expect(messageConfirmation({ ...base, ville: null })).toContain("confirmer la livraison à votre adresse ? Merci.");
  });

  test("au retrait : à régler au retrait, au magasin de la ville du magasin", () => {
    expect(messageConfirmation({ ...base, articles: 2, retraitA: "La Marsa" })).toBe(
      "Bonjour Amel, ici Maymar. Nous avons bien reçu votre commande SK-1042 (2 articles, 189,000 TND à régler au retrait). " +
      "Pouvez-vous nous confirmer que vous viendrez la retirer à notre magasin de La Marsa ? Merci.",
    );
  });

  test("rien à payer à la remise : payée en ligne, ou réglée plus tard (relecture de la facture simple)", () => {
    expect(messageConfirmation({ ...base, payee: true })).toContain("(1 article, déjà payée en ligne)");
    const plusTard = (reste_millimes: number, retraitA: string | null = null) => messageConfirmation({ ...base, retraitA, plusTard: { reste_millimes, comment: "par virement, 30 jours après la livraison" } });
    expect(plusTard(189_000)).toContain("(1 article, 189,000 TND à régler par virement, 30 jours après la livraison)");
    expect(plusTard(89_000, "La Marsa")).toContain("(1 article, 89,000 TND à régler par virement, 30 jours après la livraison)");
    expect(plusTard(0)).toContain("(1 article, rien à régler)");
  });

  test("« c'est moi qui paie » : le message prêt ne parle pas d'un paiement à la livraison ; déjà payée, plus rien", () => {
    expect(messageConfirmation({ ...base, jePaie: true })).toContain("(1 article, 189,000 TND à nous régler avant l'envoi)");
    expect(messageConfirmation({ ...base, jePaie: true, plusTard: { reste_millimes: 0, comment: "" } })).toContain("(1 article, rien à régler)");
  });

  test("un retrait sans ville (null) retombe sur le message de livraison", () => {
    expect(messageConfirmation({ ...base, retraitA: null })).toContain("à régler à la livraison");
  });
});

describe("messagePrete — « votre commande est prête » au magasin", () => {
  const base = { prenom: "Youssef", boutique: "Dar Alia", numero: "SK-77", totalMillimes: 45500, magasin: { adresse: "12 rue de Marseille", ville: "Tunis", horaires: null as string | null } };

  test("l'adresse et la ville du magasin, et le montant à régler en la retirant", () => {
    expect(messagePrete(base)).toBe(
      "Bonjour Youssef, ici Dar Alia. Votre commande SK-77 est prête : elle vous attend au magasin, 12 rue de Marseille, Tunis. " +
      "À régler en la retirant : 45,500 TND. À bientôt !",
    );
  });

  test("payée en ligne, ou réglée plus tard : on ne lui réclame rien au magasin", () => {
    const plusTard = { reste_millimes: 20_000, comptant: false, par: "par virement" };
    expect(messagePrete({ ...base, payee: true })).toContain("Rien à régler en la retirant. À bientôt !");
    expect(messagePrete({ ...base, plusTard })).toContain("Rien à régler en la retirant.");
    expect(messagePrete({ ...base, plusTard: { ...plusTard, comptant: true, par: "par chèque" } })).toContain("À régler en la retirant, par chèque : 20,000 TND.");
    expect(messagePrete({ ...base, plusTard: { reste_millimes: 0, comptant: true, par: "par chèque" } })).toContain("Rien à régler en la retirant.");
  });

  test("les horaires suivent, entre parenthèses, la majuscule baissée", () => {
    expect(messagePrete({ ...base, magasin: { ...base.magasin, horaires: "Du lundi au samedi, 9 h – 19 h" } }))
      .toContain("12 rue de Marseille, Tunis (du lundi au samedi, 9 h – 19 h). À régler");
  });

  test("des horaires vides ne laissent pas de parenthèses", () => {
    expect(messagePrete({ ...base, magasin: { ...base.magasin, horaires: "" } })).toContain("Tunis. À régler");
  });
});

describe("messageRefus — les refus de la base, dits pour l'équipe", () => {
  test("un rôle insuffisant", () => {
    expect(messageRefus("role", "x")).toBe("Votre rôle dans l'équipe ne permet pas ce geste.");
  });

  test("une commande qui a changé : un collègue vient d'agir", () => {
    expect(messageRefus("change", "Statut attendu : recue")).toContain("quelqu'un vient d'agir dessus");
  });

  test("une commande inconnue, une commande qui attend son arrivage", () => {
    expect(messageRefus("commande", "x")).toBe("Cette commande n'existe pas dans cette boutique.");
    expect(messageRefus("arrivage", "x")).toContain("Catalogue → Arrivages, Réceptionner");
  });

  test("un autre refus garde le message de la base", () => {
    expect(messageRefus("stock", "Stock insuffisant")).toBe("Stock insuffisant");
    expect(messageRefus(undefined, "Erreur")).toBe("Erreur");
  });
});

describe("trois appels sans réponse", () => {
  test("le dernier message dit les appels, la commande et le jour où ses articles retournent en vente", () => {
    const m = messageDernierEssai({ prenom: "Zohra", boutique: "Dar Ayadi", numero: "DAR-2027-00041", appels: 3, limite: new Date("2027-01-09T09:00:00Z") });
    expect(m).toContain("Bonjour Zohra, ici Dar Ayadi.");
    expect(m).toContain("3 fois pour votre commande DAR-2027-00041");
    expect(m).toContain("avant samedi 9 janvier");
  });

  test("une phrase reprise dans une autre perd son point, jamais ses points de suspension", () => {
    expect(sansPoint("Pas avant 17 h. ")).toBe("Pas avant 17 h");
    expect(sansPoint("À voir...")).toBe("À voir...");
    expect(sansPoint("Demain")).toBe("Demain");
  });

  test("l'historique dit chaque SMS avec des mots, jamais avec le nom de la base", () => {
    expect(libelleMessage("demande_suivi")).toBe("demande faite au suivi");
    for (const e of ["recue", "confirmee", "expediee", "livree", "annulee", "modifiee", "appel_manque", "retard", "refusee", "reponse", "demande_suivi"]) {
      expect(libelleMessage(e)).not.toContain("_");
    }
    expect([libelleMessage("expediee"), libelleMessage("expediee", true)]).toEqual(["remise au livreur", "prête au magasin"]);
    expect([libelleMessage("livree", true), libelleMessage("refusee", true), libelleMessage("retard", true)]).toEqual(["retirée", "pas retirée", "en retard"]);
    // Un message que cette version ne connaît pas encore (la base a de l'avance).
    expect(libelleMessage("nouveau")).toBe("nouveau");
  });
});
