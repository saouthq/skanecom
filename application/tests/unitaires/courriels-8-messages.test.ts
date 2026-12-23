import { describe, expect, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import { contraste } from "@/lib/couleur";
import {
  MARQUE_PLATEFORME, courrielChangementEmail, courrielCode, courrielDemandeRecue, courrielInvitation, courrielLettre, courrielLettreDeja,
  courrielMotDePasse, marqueDeBoutique,
} from "@/lib/courriels/messages";
import type { Marque } from "@/lib/courriels/modele";
import { urlFichier } from "@/lib/photos";
import { themeDeLaBoutique } from "@/lib/theme";

/* Les e-mails, un par geste : la marque lue dans le thème de la boutique
   (couleurs, bouton, angles, capitales, logo, contact) et les messages du
   code, de l'invitation, du mot de passe, de la lettre, de la nouvelle adresse. */

/** Un cadre réduit à ce que la marque lit, le thème passé par le vrai themeDeLaBoutique. */
const cadre = (theme: Record<string, unknown> = {}, p: { reglages?: Record<string, unknown>; whatsapp?: string | null; nom?: string } = {}): Cadre =>
  ({
    boutique: { id: "b1", slug: "maymar", nom: p.nom ?? "Maymar", hote_principal: "maymar.tn" },
    reglages: p.reglages ?? {},
    whatsapp: p.whatsapp ?? null,
    theme: themeDeLaBoutique({ code: "editorial", ...theme }),
  }) as unknown as Cadre;

const maymar: Marque = marqueDeBoutique(cadre(), "https://maymar.tn");

describe("MARQUE_PLATEFORME — quand SkanEcom écrit", () => {
  test("au nom de SkanEcom, sans site ni contact, titres sans empattements", () => {
    expect(MARQUE_PLATEFORME).toMatchObject({ nom: "SkanEcom", site: null, contact: null, titres: "sans", capitales: false, angle: 10 });
  });
  test("le bouton est à l'encre, texte blanc", () => {
    expect(MARQUE_PLATEFORME.bouton).toEqual({ fond: "#1C1B19", texte: "#FFFFFF" });
  });
});

describe("marqueDeBoutique — la marque lue dans le thème", () => {
  test("le gabarit éditorial : ses couleurs, des titres à empattements, le bouton à l'encre, coins droits", () => {
    const m = marqueDeBoutique(cadre(), "https://maymar.tn");
    expect(m.nom).toBe("Maymar");
    expect(m.site).toBe("https://maymar.tn");
    expect(m.couleurs).toEqual({
      fond: "#FAF8F5", surface: "#FFFFFF", surface2: "#F2EEE8", filet: "#E7E2DA",
      encre: "#141414", encreDoux: "#5F5A53", accent: "#7A5A3A",
    });
    expect(m.bouton).toEqual({ fond: "#141414", texte: "#FFFFFF" });
    expect(m.titres).toBe("serif");
    expect(m.capitales).toBe(false);
    expect(m.angle).toBe(0);
    expect(m.logo).toBeNull();
    expect(m.contact).toBeNull();
  });
  test("le gabarit technique : titres sans empattements, nom en capitales, bouton jaune à texte encre", () => {
    const m = marqueDeBoutique(cadre({ code: "technique" }), null);
    expect(m.titres).toBe("sans");
    expect(m.capitales).toBe(true);
    expect(m.bouton).toEqual({ fond: "#FFB800", texte: "#111214" });
    expect(m.angle).toBe(4);
    expect(m.site).toBeNull();
  });
  test("un accent foncé en teinte « accent » : le texte du bouton prend la surface (le plus lisible)", () => {
    const m = marqueDeBoutique(cadre({ style: { teinte: "accent" }, couleurs: { accent: "#1E3A8A" } }), null);
    expect(m.bouton).toEqual({ fond: "#1E3A8A", texte: "#FFFFFF" });
  });
  test("les coins arrondis donnent un angle de 16 px", () => {
    expect(marqueDeBoutique(cadre({ style: { coins: "arrondis" } }), null).angle).toBe(16);
  });
  test("un angle illisible dans le thème vaut 0", () => {
    const c = cadre();
    const theme = { ...c.theme, angles: { ...c.theme.angles, carte: "large" } };
    expect(marqueDeBoutique({ ...c, theme } as Cadre, null).angle).toBe(0);
  });
  test("une boutique en mode sombre écrit des e-mails clairs : la palette claire du gabarit", () => {
    const m = marqueDeBoutique(cadre({
      style: { mode: "sombre" },
      couleurs: { fond: "#111111", surface: "#1A1A1A", surface_2: "#222222", encre: "#F5F5F5", encre_doux: "#BBBBBB", accent: "#C9A882" },
    }), null);
    expect(m.couleurs.fond).toBe("#FAF8F5");
    expect(m.couleurs.surface).toBe("#FFFFFF");
    expect(m.couleurs.encre).toBe("#141414");
    expect(m.bouton).toEqual({ fond: "#141414", texte: "#FFFFFF" });
  });
  test("en mode sombre, un accent clair est poussé jusqu'à se lire sur le blanc (3:1 au moins)", () => {
    expect(contraste("#C9A882", "#FFFFFF")).toBeLessThan(3);
    const m = marqueDeBoutique(cadre({ style: { mode: "sombre" }, couleurs: { accent: "#C9A882" } }), null);
    expect(m.couleurs.accent).not.toBe("#C9A882");
    expect(contraste(m.couleurs.accent, "#FFFFFF")).toBeGreaterThanOrEqual(3);
  });
  test("en mode sombre, un accent qui se lit déjà sur le blanc est gardé tel quel", () => {
    const m = marqueDeBoutique(cadre({ style: { mode: "sombre" }, couleurs: { accent: "#7A1F1F" } }), null);
    expect(m.couleurs.accent).toBe("#7A1F1F");
  });
  test("un logo PNG ou JPEG passe, avec sa proportion ; son adresse est celle des fichiers", () => {
    const png = marqueDeBoutique(cadre({ logo_chemin: "maymar/logo.png", logo_ratio: 4 }), null);
    expect(png.logo).toEqual({ url: urlFichier("maymar/logo.png"), ratio: 4 });
    expect(marqueDeBoutique(cadre({ logo_chemin: "maymar/logo.jpg", logo_ratio: 3 }), null).logo?.ratio).toBe(3);
    expect(marqueDeBoutique(cadre({ logo_chemin: "maymar/logo.jpeg" }), null).logo).not.toBeNull();
    expect(marqueDeBoutique(cadre({ logo_chemin: "maymar/logo.gif" }), null).logo).not.toBeNull();
  });
  test("un logo SVG ou WebP n'est pas pris (les messageries le bloquent) : le nom le remplace", () => {
    expect(marqueDeBoutique(cadre({ logo_chemin: "maymar/logo.svg" }), null).logo).toBeNull();
    expect(marqueDeBoutique(cadre({ logo_chemin: "maymar/logo.webp" }), null).logo).toBeNull();
  });
  test("le contact : le téléphone écrit à la tunisienne", () => {
    const m = marqueDeBoutique(cadre({}, { reglages: { "contact.telephone": "21671234567" } }), null);
    expect(m.contact).toBe("Téléphone +216 71 234 567");
  });
  test("le contact : WhatsApp seul", () => {
    expect(marqueDeBoutique(cadre({}, { whatsapp: "21620123456" }), null).contact).toBe("WhatsApp +216 20 123 456");
  });
  test("le contact : téléphone et WhatsApp différents, séparés d'un point médian", () => {
    const m = marqueDeBoutique(cadre({}, { reglages: { "contact.telephone": "21671234567" }, whatsapp: "21620123456" }), null);
    expect(m.contact).toBe("Téléphone +216 71 234 567 · WhatsApp +216 20 123 456");
  });
  test("le contact : un même numéro pour les deux n'est écrit qu'une fois", () => {
    const m = marqueDeBoutique(cadre({}, { reglages: { "contact.telephone": "21620123456" }, whatsapp: "21620123456" }), null);
    expect(m.contact).toBe("Téléphone +216 20 123 456");
  });
  test("le contact : un numéro étranger reste tel qu'écrit", () => {
    expect(marqueDeBoutique(cadre({}, { reglages: { "contact.telephone": "33612345678" } }), null).contact).toBe("Téléphone 33612345678");
  });
  test("un téléphone qui n'est pas du texte est ignoré", () => {
    expect(marqueDeBoutique(cadre({}, { reglages: { "contact.telephone": 71234567 } }), null).contact).toBeNull();
  });
});

describe("courrielCode — le code de connexion de l'acheteur", () => {
  test("au nom de la boutique : sujet, aperçu avec le code, code en grand et sa légende", () => {
    const c = courrielCode(maymar, "482913");
    expect(c.sujet).toBe("Votre code de connexion — Maymar");
    expect(c.html).toContain("482913 : votre code pour vous connecter.");
    expect(c.html).toContain(">482913</span>");
    expect(c.texte).toContain("482913\nÀ usage unique · ne le communiquez à personne\n");
    expect(c.texte).toContain("Voici le code pour vous connecter à Maymar et suivre vos commandes.");
    // Le nombre de chiffres n'y est plus : huit par e-mail depuis l'audit du 07/12 (mailer_otp_length).
    expect(c.texte).toContain("Tapez ce code sur la page où vous l'avez demandé.");
  });
  test("à l'acheteur : la raison dit son adresse saisie sur la boutique, et « propulsée par SkanEcom »", () => {
    const { texte } = courrielCode(maymar, "482913");
    expect(texte).toContain("Vous recevez cet e-mail parce que votre adresse a été saisie sur Maymar.");
    expect(texte.endsWith("Boutique propulsée par SkanEcom")).toBe(true);
  });
  test("à l'équipe : la raison dit l'accès ouvert", () => {
    expect(courrielCode(maymar, "482913", true).texte).toContain("parce qu'un accès à Maymar a été ouvert à votre adresse.");
  });
  test("au nom de SkanEcom : pas de « propulsée par » (elle se nommerait deux fois)", () => {
    const { texte, sujet } = courrielCode(MARQUE_PLATEFORME, "000111", true);
    expect(sujet).toBe("Votre code de connexion — SkanEcom");
    expect(texte).not.toContain("propulsée");
  });
});

describe("courrielInvitation et courrielMotDePasse — les liens de l'équipe", () => {
  const lien = "https://app.skanecom.tn/bienvenue?jeton=abc&type=invite&e=amel%40maymar.tn";
  test("l'invitation : le bouton « Choisir mon mot de passe », le lien en secours, à usage unique", () => {
    const c = courrielInvitation(MARQUE_PLATEFORME, lien);
    expect(c.sujet).toBe("Votre accès à SkanEcom");
    expect(c.texte).toContain(`Choisir mon mot de passe : ${lien}`);
    expect(c.html).toContain("Le bouton ne s&#39;ouvre pas ? Copiez cette adresse dans votre navigateur :");
    expect(c.texte).toContain("Ce lien sert une fois, pendant une heure.");
    expect(c.texte).toContain("parce qu'un accès à SkanEcom a été ouvert à votre adresse.");
    expect(c.texte).not.toContain("propulsée");
  });
  test("une boutique neuve, pas encore servie : SkanEcom écrit, et dit laquelle", () => {
    const c = courrielInvitation(MARQUE_PLATEFORME, lien, "Chez Nadia");
    expect(c.sujet).toBe("Votre boutique Chez Nadia est prête à monter");
    expect(c.texte).toContain("Chez Nadia vous attend");
    expect(c.texte).toContain("vous pouvez tout essayer");
  });

  test("le propriétaire lit ce que coûte sa boutique avant de choisir son mot de passe", () => {
    const c = courrielInvitation(MARQUE_PLATEFORME, lien, "Chez Nadia", "Formule Essentiel, 49,000 TND HT par mois (58,310 TND avec la TVA)");
    expect(c.texte).toContain("Votre abonnement : formule Essentiel, 49,000 TND HT par mois (58,310 TND avec la TVA).");
    expect(courrielInvitation(MARQUE_PLATEFORME, lien, "Chez Nadia").texte).not.toContain("Votre abonnement");
  });

  test("l'invitation au nom d'une boutique porte son nom dans le titre", () => {
    expect(courrielInvitation(maymar, lien).texte).toContain("\nVotre accès à Maymar\n");
  });
  test("le mot de passe : « Nouveau mot de passe — Maymar » et son bouton", () => {
    const c = courrielMotDePasse(maymar, "https://app.skanecom.tn/bienvenue?jeton=x&type=recovery");
    expect(c.sujet).toBe("Nouveau mot de passe — Maymar");
    expect(c.texte).toContain("Choisir un nouveau mot de passe : https://app.skanecom.tn/bienvenue?jeton=x&type=recovery");
    expect(c.texte).toContain("Ce lien ne sert qu'une fois.");
  });
  test("un lien qui n'est pas web ne donne aucun bouton (ni secours)", () => {
    const c = courrielMotDePasse(maymar, "javascript:alert(1)");
    expect(c.html).not.toContain("javascript:");
    expect(c.html).not.toContain("Copiez cette adresse");
  });
});

describe("courrielLettre et courrielLettreDeja — l'inscription à la lettre", () => {
  test("confirmer : le bouton, la validité de sept jours, le lien qui désinscrit aussi", () => {
    const c = courrielLettre(maymar, "https://maymar.tn/lettre?j=abc");
    expect(c.sujet).toBe("Confirmez votre inscription à la lettre — Maymar");
    expect(c.texte).toContain("Confirmer mon inscription : https://maymar.tn/lettre?j=abc");
    expect(c.texte).toContain("Ce lien vaut sept jours.");
    expect(c.texte).toContain("Ce même lien vous désinscrit, à tout moment.");
    expect(c.texte).toContain("parce que votre adresse a été inscrite à la lettre de Maymar.");
    expect(c.texte.endsWith("Boutique propulsée par SkanEcom")).toBe(true);
  });
  test("déjà inscrit : aucun lien, rien à faire", () => {
    const c = courrielLettreDeja(maymar);
    expect(c.sujet).toBe("Vous êtes déjà inscrit à la lettre — Maymar");
    expect(c.html).not.toContain("<a href=\"https://maymar.tn/lettre");
    expect(c.texte).toContain("Votre adresse reçoit déjà la lettre de Maymar");
    expect(c.texte).not.toContain(" : http");
  });
});

describe("courrielChangementEmail — confirmer la nouvelle adresse", () => {
  test("le code et sa légende, la raison de l'acheteur, « propulsée par » au nom d'une boutique", () => {
    const c = courrielChangementEmail(maymar, "246810");
    expect(c.sujet).toBe("Confirmez votre nouvelle adresse — Maymar");
    expect(c.html).toContain("246810 : le code pour confirmer votre nouvelle adresse.");
    expect(c.texte).toContain("246810\nÀ usage unique · ne le communiquez à personne\n");
    expect(c.texte).toContain("votre adresse a été saisie sur Maymar.");
    expect(c.texte.endsWith("Boutique propulsée par SkanEcom")).toBe(true);
  });
  test("pour l'équipe, au nom de SkanEcom : la raison de l'équipe, sans « propulsée par »", () => {
    const c = courrielChangementEmail(MARQUE_PLATEFORME, "246810", true);
    expect(c.texte).toContain("parce qu'un accès à SkanEcom a été ouvert à votre adresse.");
    expect(c.texte).not.toContain("propulsée");
  });
});

describe("courrielDemandeRecue — l'accusé d'une demande laissée sur le site", () => {
  const m = courrielDemandeRecue(MARQUE_PLATEFORME);
  test("il dit que la demande est arrivée, au nom de SkanEcom", () => {
    expect(m.sujet.length).toBeGreaterThan(5);
    expect(m.html).toContain("SkanEcom");
    expect(m.texte.length).toBeGreaterThan(80);
  });
  test("aucun lien à suivre ni bouton : rien à cliquer dans un message qu'on n'a peut-être pas demandé", () => {
    expect(m.texte).not.toContain("http");
  });
});
