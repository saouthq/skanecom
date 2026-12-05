import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { LIBELLES_STATUT_DOMAINE, adresseOuEtat, ceQuePart, domaineSuggere, quandLisible, type CourrielsBoutique } from "@/lib/console/courriels";
import { hotePlateforme } from "@/lib/console/domaines-cloudflare";

/* Les réglages d'envoi des e-mails vus de la console : le domaine proposé,
   l'adresse d'expédition, ce que voit le client, « il y a 3 min ». */

afterEach(() => setSystemTime());

const boutique = (p: Partial<CourrielsBoutique> = {}): CourrielsBoutique => ({
  id: "b1", slug: "maymar", nom: "Maymar", statut: "active", demonstration: false,
  email_boutique: "contact@maymar.tn", hote_principal: "maymar.tn",
  nom_expediteur: null, reponse_a: null, domaine: "maymar.tn", adresse_locale: "commandes",
  fournisseur: "resend", ref_fournisseur: "dom_1", statut_domaine: "verifie", enregistrements: [],
  ajoute_le: null, verifie_le: null, derniere_verif: null, domaine_actif: true,
  ...p,
});

describe("domaineSuggere — le domaine d'envoi proposé, celui de la vitrine", () => {
  test("« www.maymar.tn » propose « maymar.tn »", () => {
    expect(domaineSuggere("www.maymar.tn")).toBe("maymar.tn");
  });
  test("les majuscules tombent (« WWW.Maymar.TN » → « maymar.tn »)", () => {
    expect(domaineSuggere("WWW.Maymar.TN")).toBe("maymar.tn");
  });
  test("un sous-domaine autre que www est gardé tel quel", () => {
    expect(domaineSuggere("boutique.dar-alia.com.tn")).toBe("boutique.dar-alia.com.tn");
  });
  test("seul le « www. » de tête est retiré", () => {
    expect(domaineSuggere("maymar.www.tn")).toBe("maymar.www.tn");
  });
  test("un hôte local, un .workers.dev ou un nom sans point ne se propose pas", () => {
    expect(domaineSuggere("maymar.localhost")).toBe("");
    expect(domaineSuggere("maymar.skanecom.workers.dev")).toBe("");
    expect(domaineSuggere("localhost")).toBe("");
    expect(domaineSuggere("www.localhost")).toBe("");
  });
  test("sans hôte : rien à proposer", () => {
    expect(domaineSuggere(null)).toBe("");
    expect(domaineSuggere("")).toBe("");
    expect(domaineSuggere("www.")).toBe("");
  });

  test("l'adresse de la plateforme (maymar.skanecom.com) est proposée comme domaine d'envoi", () => {
    // Voulu : c'est l'administrateur de la plateforme qui pose le domaine d'envoi, et il tient la zone DNS
    // de skanecom.com ; hotePlateforme ne répond qu'au branchement de la vitrine (« rien à brancher »).
    const avant = process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES;
    process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = "skanecom.com";
    try {
      expect(hotePlateforme("maymar.skanecom.com")).toBe(true);
      expect(domaineSuggere("maymar.skanecom.com")).toBe("maymar.skanecom.com");
      expect(domaineSuggere("www.maymar.skanecom.com")).toBe("maymar.skanecom.com");
    } finally {
      if (avant === undefined) delete process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES;
      else process.env.NEXT_PUBLIC_DOMAINE_BOUTIQUES = avant;
    }
  });
});

describe("adresseOuEtat — l'adresse d'expédition, ou ce qui en tient lieu", () => {
  test("une adresse donnée est montrée telle quelle", () => {
    expect(adresseOuEtat("bonjour@skanecom.com", "resend")).toBe("bonjour@skanecom.com");
  });
  test("le relais local, l'aperçu et l'absence de fournisseur se disent en clair", () => {
    expect(adresseOuEtat(null, "relais")).toBe("le relais local");
    expect(adresseOuEtat(null, "apercu")).toBe("aperçu : rien ne part");
    expect(adresseOuEtat(null, "aucun")).toBe("aucun fournisseur : rien ne part");
    expect(adresseOuEtat("", "")).toBe("aucun fournisseur : rien ne part");
  });
  test("un fournisseur réel sans adresse ne prétend pas envoyer", () => {
    expect(adresseOuEtat(null, "resend")).toBe("aucun fournisseur : rien ne part");
  });
});

describe("ceQuePart — ce que voit le client : de qui, et où vont ses réponses", () => {
  test("domaine vérifié et actif : l'adresse locale sur le domaine de la boutique", () => {
    expect(ceQuePart(boutique(), "bonjour@skanecom.com")).toEqual({ nom: "Maymar", adresse: "commandes@maymar.tn", depuisDomaine: true, reponse: null });
  });
  test("domaine encore en attente ou refusé : l'adresse de la plateforme", () => {
    expect(ceQuePart(boutique({ statut_domaine: "en_attente" }), "bonjour@skanecom.com").adresse).toBe("bonjour@skanecom.com");
    expect(ceQuePart(boutique({ statut_domaine: "echec" }), "bonjour@skanecom.com").depuisDomaine).toBe(false);
  });
  test("domaine vérifié mais coupé : l'adresse de la plateforme", () => {
    const r = ceQuePart(boutique({ domaine_actif: false }), "bonjour@skanecom.com");
    expect(r).toMatchObject({ adresse: "bonjour@skanecom.com", depuisDomaine: false });
  });
  test("sans domaine, rien ne part « de » la boutique, même marqué vérifié", () => {
    expect(ceQuePart(boutique({ domaine: null }), null)).toMatchObject({ adresse: null, depuisDomaine: false });
  });
  test("le nom d'expéditeur réglé l'emporte ; vide, c'est le nom de la boutique", () => {
    expect(ceQuePart(boutique({ nom_expediteur: "Maymar Valises" }), null).nom).toBe("Maymar Valises");
    expect(ceQuePart(boutique({ nom_expediteur: "" }), null).nom).toBe("Maymar");
  });
  test("l'adresse de réponse réglée est transmise", () => {
    expect(ceQuePart(boutique({ reponse_a: "sav@maymar.tn" }), null).reponse).toBe("sav@maymar.tn");
  });
});

describe("quandLisible — « il y a 3 min », « le 5 oct. à 14:02 » (heure de Tunis)", () => {
  const MAINTENANT = new Date("2026-10-05T15:00:00Z"); // 16:00 à Tunis
  const avant = (ms: number) => new Date(MAINTENANT.getTime() - ms).toISOString();

  test("sans date : rien", () => {
    expect(quandLisible(null)).toBe("");
    expect(quandLisible("")).toBe("");
  });
  test("moins de 30 secondes : « à l'instant »", () => {
    setSystemTime(MAINTENANT);
    expect(quandLisible(avant(0))).toBe("à l'instant");
    expect(quandLisible(avant(29_000))).toBe("à l'instant");
  });
  test("une date un peu dans le futur (horloges décalées) se dit aussi « à l'instant »", () => {
    setSystemTime(MAINTENANT);
    expect(quandLisible(avant(-120_000))).toBe("à l'instant");
  });
  test("de 1 à 59 minutes : « il y a N min »", () => {
    setSystemTime(MAINTENANT);
    expect(quandLisible(avant(3 * 60_000))).toBe("il y a 3 min");
    expect(quandLisible(avant(59 * 60_000))).toBe("il y a 59 min");
  });
  test("au-delà d'une heure : le jour et l'heure de Tunis (UTC+1)", () => {
    setSystemTime(MAINTENANT);
    expect(quandLisible("2026-10-05T13:02:00Z")).toBe("le 5 oct. à 14:02");
  });
  test("23 h 30 UTC, c'est déjà le lendemain à Tunis", () => {
    setSystemTime(MAINTENANT);
    expect(quandLisible("2026-10-04T23:30:00Z")).toBe("le 5 oct. à 00:30");
  });
  test("les mois accentués s'abrègent à la française (« 3 févr. », « 14 août »)", () => {
    setSystemTime(new Date("2026-12-01T00:00:00Z"));
    expect(quandLisible("2026-02-03T08:05:00Z")).toBe("le 3 févr. à 09:05");
    expect(quandLisible("2026-08-14T08:05:00Z")).toBe("le 14 août à 09:05");
  });
});

describe("LIBELLES_STATUT_DOMAINE", () => {
  test("chaque statut de domaine a son libellé et sa pastille de couleur", () => {
    expect(LIBELLES_STATUT_DOMAINE.en_attente).toEqual({ libelle: "En attente des DNS", classe: "ui-etat ui-etat-point ui-etat-ambre" });
    expect(LIBELLES_STATUT_DOMAINE.verifie.libelle).toBe("Vérifié");
    expect(LIBELLES_STATUT_DOMAINE.verifie.classe).toContain("vert");
    expect(LIBELLES_STATUT_DOMAINE.echec.libelle).toBe("Refusé");
    expect(LIBELLES_STATUT_DOMAINE.echec.classe).toContain("rouge");
  });
});
