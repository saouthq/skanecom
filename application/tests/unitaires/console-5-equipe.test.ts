import { describe, expect, test } from "bun:test";
import {
  COOKIE_LIEN,
  DUREE_COOKIE_LIEN,
  LONGUEUR_MOT_DE_PASSE,
  ROLES_EQUIPE,
  VALIDITE_LIEN,
  cheminEquipe,
  lienBienvenue,
  lienWhatsAppPartage,
  messageLien,
  nomEnregistre,
  nomEnvoye,
  type LienRemis,
} from "@/lib/console/equipe";

/* L'équipe d'une boutique : le lien d'accès vers /bienvenue, le message
   WhatsApp qui le porte, le lien de partage wa.me. */

const remis = (p: Partial<LienRemis> = {}): LienRemis => ({
  email: "sana@maymar.tn", lien: "https://app.skanecom.com/bienvenue?jeton=abc", type: "invite",
  boutique: "Maymar", userId: "u1", emis: "2026-10-05T13:00:00Z", ...p,
});

describe("lienBienvenue — le lien vers /bienvenue", () => {
  test("il porte le jeton, le type et l'adresse, dans cet ordre", () => {
    expect(lienBienvenue("https://app.skanecom.com", "pkce_123", "invite", "sana@maymar.tn"))
      .toBe("https://app.skanecom.com/bienvenue?jeton=pkce_123&type=invite&e=sana%40maymar.tn");
  });

  test("une adresse avec un « + » ou des accents est encodée et se relit à l'identique", () => {
    const l = new URL(lienBienvenue("https://app.skanecom.com", "j", "recovery", "sana+équipe@maymar.tn"));
    expect(l.searchParams.get("e")).toBe("sana+équipe@maymar.tn");
    expect(l.searchParams.get("type")).toBe("recovery");
    expect(l.pathname).toBe("/bienvenue");
  });

  test("un jeton qui contient « & » ou « = » ne casse pas l'adresse", () => {
    const l = new URL(lienBienvenue("http://gestion.localhost:4200", "a&b=c", "invite", "x@y.tn"));
    expect(l.searchParams.get("jeton")).toBe("a&b=c");
    expect(l.origin).toBe("http://gestion.localhost:4200");
  });
});

describe("cheminEquipe", () => {
  test("la page de l'équipe d'une boutique est /boutiques/<slug>/equipe", () => {
    expect(cheminEquipe("dar-alia")).toBe("/boutiques/dar-alia/equipe");
  });
});

describe("messageLien — le message WhatsApp, lien compris", () => {
  test("une invitation présente l'accès au backoffice de la boutique, le lien, puis l'identifiant", () => {
    expect(messageLien(remis())).toBe(
      "Bonjour, voici votre accès au backoffice de Maymar. Ouvrez-le pour choisir votre mot de passe (il sert une seule fois, pendant une heure) :\n"
      + "https://app.skanecom.com/bienvenue?jeton=abc\nVotre identifiant : sana@maymar.tn",
    );
  });

  test("un mot de passe à rechoisir le dit, et rappelle la durée de validité", () => {
    const m = messageLien(remis({ type: "recovery", boutique: "Dar Alia" }));
    expect(m).toStartWith("Bonjour, voici le lien pour choisir un nouveau mot de passe du backoffice de Dar Alia.");
    expect(m).toContain(`pendant ${VALIDITE_LIEN}`);
  });

  test("devant un nom qui commence par une voyelle, « de » s'élide", () => {
    expect(messageLien(remis({ boutique: "Escale Bagages" }))).toStartWith("Bonjour, voici votre accès au backoffice d'Escale Bagages.");
    expect(messageLien(remis({ type: "recovery", boutique: "Atelier Ocre" })))
      .toStartWith("Bonjour, voici le lien pour choisir un nouveau mot de passe du backoffice d'Atelier Ocre.");
  });

  test("le lien est seul sur sa ligne (WhatsApp le rend cliquable)", () => {
    expect(messageLien(remis()).split("\n")[1]).toBe(remis().lien);
  });
});

describe("messageLien — l'abonnement du propriétaire", () => {
  test("dit avec une invitation, jamais avec un mot de passe à rechoisir", () => {
    const offre = "Formule Pro, 99,000 TND HT par mois (117,810 TND avec la TVA)";
    expect(messageLien(remis({ type: "invite", offre }))).toEndWith(`\nVotre abonnement : ${offre}.`);
    expect(messageLien(remis({ type: "recovery", offre }))).not.toContain("Votre abonnement");
    expect(messageLien(remis({ type: "invite" }))).not.toContain("Votre abonnement");
  });
});

describe("lienWhatsAppPartage — le lien wa.me qui ouvre WhatsApp, message prêt", () => {
  test("le texte est encodé, retours à la ligne et accents compris, et se relit à l'identique", () => {
    const texte = messageLien(remis());
    const l = new URL(lienWhatsAppPartage(texte));
    expect(l.origin).toBe("https://wa.me");
    expect(l.pathname).toBe("/");
    expect(l.searchParams.get("text")).toBe(texte);
  });

  test("le numéro connu : la conversation s'ouvre avec la bonne personne", () => {
    expect(lienWhatsAppPartage("Bonjour", "+216 98 330 412")).toBe("https://wa.me/21698330412?text=Bonjour");
    expect(lienWhatsAppPartage("Bonjour", null)).toBe("https://wa.me/?text=Bonjour");
  });

  test("un texte vide donne un partage vide", () => {
    expect(lienWhatsAppPartage("")).toBe("https://wa.me/?text=");
  });
});

describe("les réglages de l'équipe", () => {
  test("sept rôles, du propriétaire à la lecture seule, chacun avec son aide", () => {
    expect(ROLES_EQUIPE.map((r) => r.code)).toEqual(["proprietaire", "admin", "confirmateur", "preparateur", "vendeur", "comptable", "lecture"]);
    for (const r of ROLES_EQUIPE) expect(r.aide.endsWith(".")).toBe(true);
  });
  test("le cookie du lien dure un quart d'heure (900 secondes)", () => {
    expect(COOKIE_LIEN).toBe("skanecom_lien_equipe");
    expect(DUREE_COOKIE_LIEN).toBe(900);
  });
  test("un lien vaut une heure, un mot de passe fait au moins 10 caractères", () => {
    expect(VALIDITE_LIEN).toBe("une heure");
    expect(LONGUEUR_MOT_DE_PASSE).toBe(10);
  });
});

describe("le nom qu'un patron donne à son employée (alpha, mourad N012)", () => {
  const envoye = (nom?: string) => { const f = new FormData(); if (nom !== undefined) f.set("nom", nom); return nomEnvoye(f); };

  test("rangé : espaces superflus retirés ; vide ou absent, pas de nom", () => {
    expect(envoye("  Rim   Trabelsi ")).toEqual({ nom: "Rim Trabelsi" });
    expect(envoye("   ")).toEqual({ nom: null });
    expect(envoye()).toEqual({ nom: null });
  });

  test("trop court, trop long, une adresse ou un lien : refusé, et dit", () => {
    for (const nom of ["R", "x".repeat(61)]) expect(envoye(nom)).toEqual({ erreur: "Son nom : entre 2 et 60 caractères." });
    for (const nom of ["rim@khelil.test", "<b>Rim</b>", "https://rim.tn"]) expect(envoye(nom)).toEqual({ erreur: "Son nom : des lettres seulement, pas d'adresse." });
  });

  test("ce que l'écran répond", () => {
    expect(nomEnregistre("rim@khelil.test", "Rim Trabelsi")).toBe("rim@khelil.test s'appelle désormais « Rim Trabelsi » dans le backoffice.");
    expect(nomEnregistre(null, null)).toBe("Cette personne n'a plus de nom : son adresse signe ses gestes.");
  });
});
