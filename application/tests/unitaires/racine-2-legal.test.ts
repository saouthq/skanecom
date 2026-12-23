import { describe, expect, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";
import {
  CHAMPS_LEGAUX,
  MODELE_LEGAL,
  PAGES_LEGALES,
  dateLisible,
  identiteLegale,
  lienTel,
  moyensDeContact,
  numeroFixe,
  numeroLisible,
  type IdentiteLegale,
} from "@/lib/legal";

const cadre = (reglages: Record<string, unknown>, whatsapp: string | null = null): Cadre =>
  ({ boutique: { nom: "Maison Selma" }, reglages, whatsapp }) as unknown as Cadre;

const identite = (x: Partial<IdentiteLegale>): IdentiteLegale => ({
  nom: "Maison Selma", raisonSociale: null, forme: null, adresse: null, rne: null, matriculeFiscal: null,
  email: null, telephone: null, whatsapp: null, formulaire: false, retractationJours: 10, retourOffert: false, inpdp: null, ...x,
});

describe("le modèle légal et ses pages", () => {
  test("la version du modèle est une date AAAA-MM-JJ", () => {
    expect(MODELE_LEGAL).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(Date.parse(MODELE_LEGAL))).toBe(false);
  });
  test("trois pages légales : conditions de vente, mentions légales, confidentialité", () => {
    expect(PAGES_LEGALES.map((p) => p.chemin)).toEqual(["/conditions-de-vente", "/mentions-legales", "/confidentialite"]);
  });
  test("les champs légaux attendus du backoffice ont tous un libellé", () => {
    expect(CHAMPS_LEGAUX.map((c) => c.cle)).toEqual(["legal.raison_sociale", "legal.adresse", "legal.identifiant_rne", "legal.matricule_fiscal", "legal.email"]);
    for (const c of CHAMPS_LEGAUX) expect(c.libelle.length).toBeGreaterThan(0);
  });
});

describe("identiteLegale : ce que les pages disent de la boutique", () => {
  test("une boutique sans réglage : son nom, dix jours de rétractation, retour à la charge du client", () => {
    expect(identiteLegale(cadre({}))).toEqual(identite({}));
  });
  test("chaque réglage legal.* et le téléphone sont repris, débarrassés des espaces", () => {
    const id = identiteLegale(cadre({
      "legal.raison_sociale": "  Selma SARL ",
      "legal.forme_juridique": "SARL",
      "legal.adresse": "12 rue de Marseille, Tunis",
      "legal.identifiant_rne": "1234567A",
      "legal.matricule_fiscal": "1234567/A/M/000",
      "legal.email": "contact@selma.tn",
      "contact.telephone": "21671234567",
      "legal.inpdp_reference": "INPDP-2026-12",
      "legal.retour_frais": "boutique",
      "legal.retractation_jours": 14,
    }, "21620123456"));
    expect(id).toEqual({
      nom: "Maison Selma", raisonSociale: "Selma SARL", forme: "SARL", adresse: "12 rue de Marseille, Tunis",
      rne: "1234567A", matriculeFiscal: "1234567/A/M/000", email: "contact@selma.tn", telephone: "21671234567",
      whatsapp: "21620123456", formulaire: false, retractationJours: 14, retourOffert: true, inpdp: "INPDP-2026-12",
    });
  });
  test("un réglage vide, d'espaces ou qui n'est pas du texte compte comme absent", () => {
    const id = identiteLegale(cadre({ "legal.raison_sociale": "   ", "legal.adresse": "", "legal.email": 42, "legal.forme_juridique": null }));
    expect([id.raisonSociale, id.adresse, id.email, id.forme]).toEqual([null, null, null, null]);
  });
  test("la rétractation ne descend jamais sous dix jours", () => {
    expect(identiteLegale(cadre({ "legal.retractation_jours": 7 })).retractationJours).toBe(10);
    expect(identiteLegale(cadre({ "legal.retractation_jours": 0 })).retractationJours).toBe(10);
    expect(identiteLegale(cadre({ "legal.retractation_jours": -30 })).retractationJours).toBe(10);
  });
  test("une durée illisible revient aux dix jours", () => {
    expect(identiteLegale(cadre({ "legal.retractation_jours": "beaucoup" })).retractationJours).toBe(10);
    expect(identiteLegale(cadre({ "legal.retractation_jours": "" })).retractationJours).toBe(10);
    expect(identiteLegale(cadre({ "legal.retractation_jours": null })).retractationJours).toBe(10);
  });
  test("une durée écrite en texte se lit (« 15 »)", () => {
    expect(identiteLegale(cadre({ "legal.retractation_jours": "15" })).retractationJours).toBe(15);
  });
  test("le retour n'est offert que si le réglage dit « boutique »", () => {
    expect(identiteLegale(cadre({ "legal.retour_frais": "client" })).retourOffert).toBe(false);
    expect(identiteLegale(cadre({ "legal.retour_frais": true })).retourOffert).toBe(false);
  });
});

describe("lienTel : le lien d'appel compose l'international", () => {
  test("« 21670000007 » (réglage) devient tel:+21670000007", () => {
    expect(lienTel("21670000007")).toBe("tel:+21670000007");
  });
  test("le « + » saisi est gardé, les espaces retirés", () => {
    expect(lienTel("+216 70 000 007")).toBe("tel:+21670000007");
  });
  test("« 00 » devient « + »", () => {
    expect(lienTel("0021670000007")).toBe("tel:+21670000007");
  });
  test("un numéro local de huit chiffres reste local", () => {
    expect(lienTel("71 234 567")).toBe("tel:71234567");
  });
  test("tirets, points et parenthèses sont retirés", () => {
    expect(lienTel("(216) 71-234.567")).toBe("tel:+21671234567");
  });
});

describe("numeroFixe : pas de WhatsApp sur un fixe", () => {
  test("71…79, avec ou sans indicatif ; un mobile ou un numéro étranger n'en est pas un", () => {
    for (const n of ["71 234 567", "+21671234567", "0021674000000".slice(2)]) expect(numeroFixe(n)).toBe(true);
    for (const n of ["20 123 456", "+21698123456", "+33170000000", ""]) expect(numeroFixe(n)).toBe(false);
  });
});

describe("numeroLisible : « +216 71 234 567 »", () => {
  test("indicatif compris ou non, le même affichage", () => {
    expect(numeroLisible("21671234567")).toBe("+216 71 234 567");
    expect(numeroLisible("+21671234567")).toBe("+216 71 234 567");
    expect(numeroLisible("71234567")).toBe("+216 71 234 567");
    expect(numeroLisible("71 234 567")).toBe("+216 71 234 567");
  });
  test("ce qui n'est pas un numéro tunisien est rendu tel quel", () => {
    expect(numeroLisible("+33 1 23 45 67 89")).toBe("+33 1 23 45 67 89");
    expect(numeroLisible("1234")).toBe("1234");
    expect(numeroLisible("")).toBe("");
  });
});

describe("moyensDeContact : les moyens de joindre la boutique, en une phrase", () => {
  test("aucun moyen : le formulaire s'il est là, sinon c'est dit — jamais un renvoi à elles-mêmes (Hajer H001)", () => {
    expect(moyensDeContact(identite({ formulaire: true }))).toBe("par le formulaire de la page Contact");
    expect(moyensDeContact(identite({}))).toBe("dès qu'elle aura publié son numéro ou son adresse e-mail");
  });
  test("un seul moyen : la phrase seule", () => {
    expect(moyensDeContact(identite({ email: "a@b.tn" }))).toBe("par courriel à a@b.tn");
    expect(moyensDeContact(identite({ whatsapp: "21620123456" }))).toBe("sur WhatsApp au +216 20 123 456");
  });
  test("deux moyens : reliés par « ou »", () => {
    expect(moyensDeContact(identite({ email: "a@b.tn", telephone: "21671234567" }))).toBe(
      "par courriel à a@b.tn ou par téléphone au +216 71 234 567",
    );
  });
  test("trois moyens : « …, … ou … », dans l'ordre courriel, téléphone, WhatsApp", () => {
    expect(moyensDeContact(identite({ email: "a@b.tn", telephone: "71234567", whatsapp: "21620123456" }))).toBe(
      "par courriel à a@b.tn, par téléphone au +216 71 234 567 ou sur WhatsApp au +216 20 123 456",
    );
  });
});

describe("dateLisible : « 29 septembre 2026 », à l'heure de Tunis", () => {
  test("la version du modèle s'écrit en toutes lettres", () => {
    expect(dateLisible("2026-09-29")).toBe("29 septembre 2026");
  });
  test("un instant de 23 h 30 UTC est déjà le lendemain à Tunis (UTC+1)", () => {
    expect(dateLisible("2026-09-28T23:30:00Z")).toBe("29 septembre 2026");
    expect(dateLisible("2026-12-30T23:30:00Z")).toBe("31 décembre 2026");
    expect(dateLisible("2026-12-31T22:59:59Z")).toBe("31 décembre 2026");
  });
  test("les mois s'écrivent en français, sans capitale", () => {
    expect(dateLisible("2026-02-14T12:00:00Z")).toBe("14 février 2026");
    expect(dateLisible("2026-08-15T12:00:00Z")).toBe("15 août 2026");
    expect(dateLisible("2026-12-25T12:00:00Z")).toBe("25 décembre 2026");
  });
  test("le premier du mois s'écrit « 1 octobre 2026 », comme les autres dates du site (seule la fenêtre de livraison écrit « 1er »)", () => {
    // Voulu : seule la fenêtre de livraison abrégée de lib/livraison.ts écrit « 1er » ; partout
    // ailleurs, le site écrit la sortie d'Intl, « 1 octobre ».
    expect(dateLisible("2026-10-01")).toBe("1 octobre 2026");
    expect(dateLisible("2027-03-01")).toBe("1 mars 2027");
  });
});
