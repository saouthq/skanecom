import { describe, expect, test } from "bun:test";
import { courrielDemande, courrielReponse, type Demande } from "@/lib/courriels/demandes";
import { MARQUE_PLATEFORME } from "@/lib/courriels/messages";
import type { Marque } from "@/lib/courriels/modele";

/* L'e-mail d'une demande de contact, à l'équipe de la boutique : qui écrit,
   comment lui répondre (le numéro à la tunisienne), ce qu'il dit (une ligne
   par ligne du message), à propos de quel produit, et le bouton vers les
   demandes du backoffice. */

const maymar: Marque = { ...MARQUE_PLATEFORME, nom: "Maymar", site: "https://maymar.tn" };

const demande = (p: Partial<Demande> = {}): Demande => ({
  numero: "D-2026-0042",
  nom: "Amel Bouazizi",
  telephone: "+216 20 123 456",
  email: "amel@exemple.tn",
  sujet: "Un devis",
  message: "Bonjour,\nJe voudrais une valise cabine.\n\nMerci",
  produit: null,
  ...p,
});

describe("courrielDemande — le sujet, l'aperçu, le titre", () => {
  test("le sujet dit le numéro et le nom : « Nouvelle demande D-2026-0042 — Amel Bouazizi »", () => {
    expect(courrielDemande(maymar, demande(), null).sujet).toBe("Nouvelle demande D-2026-0042 — Amel Bouazizi");
  });
  test("l'aperçu reprend l'objet choisi : « Un devis : à rappeler. »", () => {
    expect(courrielDemande(maymar, demande(), null).html).toContain("Un devis : à rappeler.");
  });
  test("sans objet, l'aperçu dit « Une demande à rappeler. »", () => {
    expect(courrielDemande(maymar, demande({ sujet: null }), null).html).toContain("Une demande à rappeler.");
  });
  test("le paragraphe dit qui a écrit, depuis le formulaire de la vitrine", () => {
    expect(courrielDemande(maymar, demande(), null).texte).toContain("\nAmel Bouazizi a écrit depuis le formulaire de la vitrine.\n");
  });
  test("aux couleurs de la boutique, avec la raison du formulaire ouvert", () => {
    const { texte } = courrielDemande(maymar, demande(), null);
    expect(texte.startsWith("Maymar\n")).toBe(true);
    expect(texte).toContain("parce que le formulaire de contact de la boutique est ouvert.");
  });
});

describe("courrielDemande — l'encart « Pour répondre »", () => {
  test("le nom, le numéro écrit « +216 20 123 456 », l'adresse e-mail", () => {
    expect(courrielDemande(maymar, demande(), null).texte).toContain("Pour répondre :\nAmel Bouazizi\n+216 20 123 456\namel@exemple.tn\n\n");
  });
  test("un numéro à huit chiffres, sans indicatif, est écrit avec +216", () => {
    expect(courrielDemande(maymar, demande({ telephone: "98765432" }), null).texte).toContain("\n+216 98 765 432\n");
  });
  test("un numéro étranger reste tel qu'écrit", () => {
    expect(courrielDemande(maymar, demande({ telephone: "+33 6 12 34 56 78" }), null).texte).toContain("\n+33 6 12 34 56 78\n");
  });
  test("sans téléphone ni e-mail, seul le nom", () => {
    expect(courrielDemande(maymar, demande({ telephone: null, email: null }), null).texte).toContain("Pour répondre :\nAmel Bouazizi\n\n");
  });
  test("un téléphone vide n'écrit pas de ligne vide", () => {
    expect(courrielDemande(maymar, demande({ telephone: "", email: null }), null).texte).toContain("Pour répondre :\nAmel Bouazizi\n\n");
  });
});

describe("courrielDemande — l'encart « Le message »", () => {
  test("l'objet, puis une ligne par ligne du message ; les lignes vides tombent", () => {
    expect(courrielDemande(maymar, demande(), null).texte).toContain("Le message :\nUn devis\nBonjour,\nJe voudrais une valise cabine.\nMerci\n\n");
  });
  test("une ligne faite d'espaces seulement tombe aussi", () => {
    const { texte } = courrielDemande(maymar, demande({ sujet: null, message: "Ligne 1\n   \nLigne 2" }), null);
    expect(texte).toContain("Le message :\nLigne 1\nLigne 2\n\n");
  });
  test("à propos d'un produit : « À propos de : Valise cabine 55 cm », après l'objet", () => {
    const { texte } = courrielDemande(maymar, demande({ produit: "Valise cabine 55 cm" }), null);
    expect(texte).toContain("Le message :\nUn devis\nÀ propos de : Valise cabine 55 cm\nBonjour,");
  });
  test("le message est échappé dans le HTML", () => {
    const { html } = courrielDemande(maymar, demande({ message: "<img src=x onerror=alert(1)>" }), null);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});

describe("courrielDemande — le bouton vers les demandes", () => {
  test("avec le lien du backoffice : « Ouvrir les demandes »", () => {
    const lien = "https://app.skanecom.tn/gestion/maymar/demandes";
    expect(courrielDemande(maymar, demande(), lien).texte).toContain(`Ouvrir les demandes : ${lien}`);
  });
  test("sans lien, pas de bouton", () => {
    expect(courrielDemande(maymar, demande(), null).texte).not.toContain("Ouvrir les demandes");
  });
});

describe("courrielReponse — la boutique répond à qui lui a écrit (bêta, Slim S028)", () => {
  const r = { numero: "DEM-00002", nom: "Karim Ben Salah", message: "Travaillez-vous à distance ?", reponse: "Oui, en visio.\nJeudi à 10 h ?" };
  test("ses mots, ligne par ligne, puis le message d'origine", () => {
    const { sujet, texte } = courrielReponse(maymar, r, { repondre: true, contact: "https://maymar.tn/contact" });
    expect(sujet).toBe("Maymar vous répond (DEM-00002)");
    expect(texte).toContain("Bonjour Karim,");
    expect(texte.indexOf("Oui, en visio.")).toBeLessThan(texte.indexOf("Jeudi à 10 h ?"));
    expect(texte.indexOf("Jeudi à 10 h ?")).toBeLessThan(texte.indexOf("Travaillez-vous à distance ?"));
    expect(texte).toContain("L'équipe de Maymar");
  });
  test("une adresse où répondre : on répond à l'e-mail, pas de bouton", () => {
    const { texte, html } = courrielReponse(maymar, r, { repondre: true, contact: "https://maymar.tn/contact" });
    expect(texte).toContain("Répondez simplement à cet e-mail.");
    expect(html).not.toContain("https://maymar.tn/contact");
  });
  test("sans adresse, le bouton mène à la page Contact, et rien ne dit de répondre", () => {
    const { texte } = courrielReponse(maymar, r, { repondre: false, contact: "https://maymar.tn/contact" });
    expect(texte).toContain("https://maymar.tn/contact");
    expect(texte).not.toContain("Répondez simplement");
  });
  test("« L'équipe d'Atelier Ocre » : la préposition s'élide", () => {
    expect(courrielReponse({ ...maymar, nom: "Atelier Ocre" }, r, { repondre: true, contact: null }).texte).toContain("L'équipe d'Atelier Ocre");
  });
});
