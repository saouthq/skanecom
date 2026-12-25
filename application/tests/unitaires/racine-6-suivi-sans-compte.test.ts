import { describe, expect, test } from "bun:test";
import { effetDit, messageParti, ouLaReponse, phraseAnnulation, pourquoiPas, reponseFaite } from "@/lib/gestion/demandes-suivi";
import { t } from "@/lib/i18n";
import { contenuNotification } from "@/lib/notifications";
import { phraseDemande, type DemandeDite } from "@/lib/suites";

/* Un numéro de commande et un téléphone, d'autres les connaissent (clients N062) : au suivi, ce qui
   change la commande est une demande, que la boutique applique après avoir rappelé. */

const demande: DemandeDite = { genre: "a_corriger", message: null, cree_le: "2027-01-28T08:00:00Z", traitee_le: null, issue: null, reponse: null, piece: null, voulue: null, echange: null };

describe("ce que le client lit au suivi", () => {
  test("la demande attend l'appel de la boutique, puis elle est faite, ou classée sans un mot", () => {
    expect(phraseDemande(demande)).toBe("Le 28 janvier, une correction a été demandée. La boutique vous appelle au numéro de la commande avant de changer quoi que ce soit.");
    expect(phraseDemande({ ...demande, genre: "a_annuler" })).toStartWith("Le 28 janvier, l'annulation a été demandée. La boutique vous appelle");
    expect(phraseDemande({ ...demande, traitee_le: "2027-01-28T10:00:00Z", issue: "acceptee" })).toBe("Le 28 janvier, une correction a été demandée. C'est fait.");
    expect(phraseDemande({ ...demande, traitee_le: "2027-01-28T10:00:00Z" })).toBe("Le 28 janvier, une correction a été demandée.");
  });
  test("la commande d'un compte : se connecter, selon ce qui se peut encore", () => {
    expect(t.suivi.connexion(true, true)).toStartWith("Pour la corriger ou l'annuler, connectez-vous");
    expect(t.suivi.connexion(true, false)).toStartWith("Pour la corriger, connectez-vous");
    expect(t.suivi.connexion(false, true)).toStartWith("Pour l'annuler, connectez-vous");
  });
});

describe("ce que l'équipe en lit", () => {
  test("ce que la correction changerait, en une phrase", () => {
    expect(effetDit({ ok: true, total_avant_millimes: 195000, total_millimes: 197000 })).toBe("Le total passe de 195,000 TND à 197,000 TND.");
    expect(effetDit({ ok: true, total_avant_millimes: 195000, total_millimes: 195000 })).toBe("Le total ne change pas.");
    expect(effetDit({ ok: true })).toBe("Le total ne change pas.");
    expect(effetDit({ ok: true, inchangee: true, total_millimes: 195000 })).toBe("La commande porte déjà ce nom et cette adresse.");
    expect(effetDit({ ok: false, raison: "hors_zone" })).toBe("Vous ne livrez pas ce gouvernorat.");
    expect(effetDit({ ok: true, total_millimes: 7000 })).toBe("Le total passe de 0,000 TND à 7,000 TND.");
    expect(effetDit({ ok: true, total_avant_millimes: 7000 })).toBe("Le total passe de 7,000 TND à 0,000 TND.");
    expect(pourquoiPas(undefined)).toStartWith("Elle ne s'applique pas telle quelle");
  });
  test("relancée sans réponse : il annule lui-même, ou le demande s'il n'a pas de compte", () => {
    const relance = "2027-01-28T08:00:00Z";
    const [avant, apres] = [new Date("2027-01-28T12:00:00Z"), new Date("2027-01-29T08:00:00Z")];
    expect(phraseAnnulation(relance, true, avant)).toStartWith("Sans l'un ni l'autre, il pourra annuler lui-même ");
    expect(phraseAnnulation(relance, true, apres)).toBe("Il peut maintenant annuler lui-même.");
    expect(phraseAnnulation(relance, false, avant)).toStartWith("Sans l'un ni l'autre, il pourra demander l'annulation ");
    expect(phraseAnnulation(relance, false, apres)).toBe("Il peut maintenant demander l'annulation.");
  });
  test("où le client lira la réponse : jamais un écran ou un e-mail qu'il n'a pas", () => {
    expect(ouLaReponse({ compte: true, courriel: true })).toBe("Il la lit sur sa commande, et la reçoit par e-mail.");
    expect(ouLaReponse({ compte: true, courriel: false })).toStartWith("Il la lit sur sa commande. Il n'a pas donné");
    expect(ouLaReponse({ compte: false, courriel: true })).toBe("Il la reçoit par e-mail.");
    expect(ouLaReponse({ compte: false, courriel: false })).toContain("Appelez-le plutôt");
    // Le réglage « Votre réponse » est allumé : elle part sur son téléphone, seulement s'il n'a pas d'e-mail.
    expect(ouLaReponse({ compte: false, courriel: false, telephone: "sms" })).toBe("Il la reçoit par SMS.");
    expect(ouLaReponse({ compte: true, courriel: false, telephone: "whatsapp" }, true)).toBe("Il le lit sur sa commande, et le reçoit sur WhatsApp.");
    expect(ouLaReponse({ compte: false, courriel: true, telephone: "sms" })).toBe("Il la reçoit par e-mail.");
    expect([reponseFaite({ compte: false, telephone: "sms" }), messageParti({ compte: false, telephone: "sms" }), reponseFaite({ compte: false, courriel: true, telephone: "sms" })]).toEqual(["repondu-telephone", "ecrit-telephone", "repondu-par-courriel"]);
    expect([reponseFaite({ compte: true, courriel: true }), reponseFaite({ compte: true }), reponseFaite({ compte: false, courriel: true }), reponseFaite({ compte: false }), reponseFaite({})])
      .toEqual(["repondu-courriel", "repondu", "repondu-par-courriel", "repondu-a-appeler", "repondu"]);
  });
  test("la boutique écrit la première : où il la lit, et ce qui est parti", () => {
    expect(ouLaReponse({ compte: true, courriel: true }, true)).toBe("Il le lit sur sa commande, et le reçoit par e-mail.");
    expect(ouLaReponse({ compte: false, courriel: true }, true)).toBe("Il le reçoit par e-mail.");
    expect([messageParti({ compte: true, courriel: true }), messageParti({ compte: true, courriel: false }), messageParti({ compte: false, courriel: true })]).toEqual(["ecrit-courriel", "ecrit", "ecrit-par-courriel"]);
    expect(phraseDemande({ ...demande, genre: "boutique", message: null, reponse: "L'avez-vous reçu ?" })).toBe("Le 28 janvier, la boutique vous a écrit.");
  });
  test("la notification dit d'appeler avant", () => {
    const n = contenuNotification({ genre: "demande", boutique: { nom: "Chez Amira", slug: "amira" }, faits: { numero: "AMI-7", sujet: "a_corriger" } } as Parameters<typeof contenuNotification>[0]);
    expect(n.titre).toBe("Une correction demandée au suivi");
    expect(n.texte).toBe("Chez Amira · Appelez le client avant de l'appliquer · AMI-7");
  });
});
