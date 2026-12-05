import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Cadre } from "@/lib/boutique";

/* L'e-mail d'essai de la console : un vrai modèle, aux couleurs de la
   boutique, le sujet précédé de « [Essai] », un code et une commande
   d'exemple (aux totaux justes, au millime). Le cadre de la boutique est
   simulé, et rendu à la fin. */

const ENV = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const envAvant = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://base-essai.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "cle-anon-de-test";

const vraieBoutique = { ...(await import("@/lib/boutique")) };
const { themeDeLaBoutique } = await import("@/lib/theme");

let cadresLus: string[] = [];
mock.module("@/lib/boutique", () => ({
  ...vraieBoutique,
  cadre: async (slug: string) => {
    cadresLus.push(slug);
    return {
      boutique: { id: `id-${slug}`, slug, nom: "Maymar", hote_principal: "maymar.tn" },
      reglages: { "contact.telephone": "21671234567" },
      whatsapp: null,
      theme: themeDeLaBoutique({ code: "technique" }),
    } as unknown as Cadre;
  },
}));

const { MODELES_ESSAI, commandeExemple, courrielDEssai } = await import("@/lib/courriels/essai");

afterAll(() => {
  mock.module("@/lib/boutique", () => vraieBoutique);
  for (const k of ENV) {
    if (envAvant[k] === undefined) delete process.env[k];
    else process.env[k] = envAvant[k];
  }
});

beforeEach(() => {
  cadresLus = [];
});

const maymar = { slug: "maymar", nom: "Maymar", hote: "maymar.tn" };

describe("MODELES_ESSAI — ce que la console propose", () => {
  test("trois modèles : le code, la commande (au nom de la boutique), l'invitation (au nom de SkanEcom)", () => {
    expect(MODELES_ESSAI.map((m) => [m.cle, m.boutique])).toEqual([["code", true], ["commande", true], ["invitation", false]]);
  });
  test("chaque modèle a un libellé", () => {
    for (const m of MODELES_ESSAI) expect(m.libelle.length).toBeGreaterThan(5);
  });
});

describe("commandeExemple — une commande d'exemple aux totaux justes", () => {
  const c = commandeExemple({ slug: "maymar", nom: "Maymar" }, "expediee");
  test("l'étape demandée est l'événement et le statut", () => {
    expect(c.evenement).toBe("expediee");
    expect(c.commande.statut).toBe("expediee");
  });
  test("la boutique est celle donnée", () => {
    expect(c.boutique).toEqual({ id: "", slug: "maymar", nom: "Maymar" });
  });
  test("le sous-total est la somme des lignes, au millime", () => {
    expect(c.lignes.reduce((s, l) => s + l.total_millimes, 0)).toBe(c.commande.sous_total_millimes);
  });
  test("le total est sous-total + livraison − remise : 274,000 TND", () => {
    const k = c.commande;
    expect(k.sous_total_millimes + k.frais_livraison_millimes - k.remise_millimes).toBe(k.total_millimes);
    expect(k.total_millimes).toBe(274000);
  });
  test("tous les montants sont des millimes entiers et positifs", () => {
    const k = c.commande;
    for (const m of [k.sous_total_millimes, k.frais_livraison_millimes, k.remise_millimes, k.total_millimes, ...c.lignes.map((l) => l.total_millimes)]) {
      expect(Number.isInteger(m)).toBe(true);
      expect(m).toBeGreaterThanOrEqual(0);
    }
  });
  test("un téléphone tunisien (+216 et huit chiffres) et une adresse à Tunis", () => {
    expect(c.commande.contact_telephone).toMatch(/^\+216\d{8}$/);
    expect(c.commande.livraison.gouvernorat).toBe("Tunis");
  });
  test("aucun destinataire : l'exemple ne part jamais de la file", () => {
    expect(c.a).toEqual([]);
  });
});

describe("courrielDEssai — rédiger l'essai", () => {
  test("le code, au nom de la boutique : son cadre, le code 482913, « [Essai] » devant le sujet", async () => {
    const e = await courrielDEssai("code", maymar);
    expect(cadresLus).toEqual(["maymar"]);
    expect(e.nom).toBe("Maymar");
    expect(e.auNomDeLaBoutique).toBe(true);
    expect(e.courriel.sujet).toBe("[Essai] Votre code de connexion — Maymar");
    expect(e.courriel.texte).toContain("482913");
    // Aux couleurs de la boutique : son gabarit technique (nom en capitales), son contact.
    expect(e.courriel.html).toContain(">MAYMAR</span>");
    expect(e.courriel.texte).toContain("Téléphone +216 71 234 567");
  });
  test("seul le sujet est préfixé : le titre de la balise <title> reste celui du modèle", async () => {
    const e = await courrielDEssai("code", maymar);
    expect(e.courriel.html).toContain("<title>Votre code de connexion — Maymar</title>");
  });
  test("la commande reçue d'exemple : le récapitulatif, le bouton vers le compte sur le domaine de la boutique", async () => {
    const e = await courrielDEssai("commande", maymar);
    expect(e.courriel.sujet).toBe("[Essai] Commande CMD-2026-00042 reçue — Maymar");
    expect(e.courriel.texte).toContain("2 × Un article du catalogue (Noir) — 178,000 TND");
    expect(e.courriel.texte).toContain("Total : 274,000 TND");
    expect(e.courriel.texte).toContain("Voir ma commande : https://maymar.tn/compte");
  });
  test("une boutique sans domaine : pas de bouton vers la vitrine", async () => {
    const e = await courrielDEssai("commande", { ...maymar, hote: null });
    expect(e.courriel.texte).not.toContain("Voir ma commande");
  });
  test("l'invitation part au nom de SkanEcom, même quand une boutique est choisie", async () => {
    const e = await courrielDEssai("invitation", maymar);
    expect(cadresLus).toEqual([]);
    expect(e.nom).toBe("SkanEcom");
    expect(e.auNomDeLaBoutique).toBe(false);
    expect(e.courriel.sujet).toBe("[Essai] Votre accès à SkanEcom");
    expect(e.courriel.texte).toContain("Choisir mon mot de passe : https://app.skanecom.tn/bienvenue?jeton=essai&type=invite");
  });
  test("sans boutique, l'invitation au nom de SkanEcom", async () => {
    const e = await courrielDEssai("invitation", null);
    expect(e).toMatchObject({ nom: "SkanEcom", auNomDeLaBoutique: false });
  });
  test("sans boutique, « Code de connexion » et « Commande reçue » envoient l'invitation de SkanEcom", async () => {
    // Voulu (MODELES_ESSAI, auNomDeLaBoutique) : le code et la commande sont des modèles de boutique ;
    // au nom de SkanEcom, l'essai ne prévoit que l'invitation de l'équipe.
    for (const modele of ["code", "commande"] as const) {
      const e = await courrielDEssai(modele, null);
      expect(e).toMatchObject({ nom: "SkanEcom", auNomDeLaBoutique: false });
      expect(e.courriel.sujet).toBe("[Essai] Votre accès à SkanEcom");
    }
    expect(cadresLus).toEqual([]);
  });
});
